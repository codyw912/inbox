import {
  envelopeIn,
  isSameSession,
  isSharedFile,
  sendPress,
  sharedHome,
  sharedSessions,
} from '../../hooks/all-sessions'
import type { SessionRef } from '../../hooks/all-sessions'
import type { HerdrEnvelope } from '../../hooks/herdr'
import { openSessionElsewhere } from '../../hooks/others-open'
import { failOthers, openSessionResult, pressOthers, settleOthers } from '../../hooks/others-presses'
import type { OthersPress } from '../../hooks/others-presses'
import { othersTab } from '../../hooks/others-tab'
import type { OthersRow, OthersTab } from '../../hooks/others-tab'
import { actionLabel } from '../../hooks/rows'
import { SETTLED_MS } from '../../hooks/timing'
import type { LocalResult } from '../../types'
import type { Does } from './blocks'
import type { OthersScreen } from './draw-others'
import type { OthersIo } from './others-io'
import { newPressId } from './press-file'
import { publishedSessionsFolder } from '../../hooks/publish-home'

/** How often the tab reads the shared inbox again, for new sessions and processes that stopped, as omp's card does. */
export const OTHERS_POLL_MS = 10_000

/** How long Open session's result stays on its row. */
const OPENED_SHOWN_MS = 60_000

type OthersDoes = Extract<Does, { is: 'others' | 'open-session' }>

/** What a press needs of Herdr's context: the clipboard, and a task that draws again once the send ends. */
type PressCx = {
  write_to_clipboard(text: string): void
  spawn(run: (cx: { notify(): void }) => Promise<void>): unknown
}

/** What the reading needs of Herdr's context: tasks that sleep and draw again, and a repeating timer. */
type LoopCx = { notify(): void; sleep(ms: number): Promise<unknown> }
type StartCx = {
  spawn(run: (cx: LoopCx) => Promise<void>): unknown
  timer: { every(ms: number, run: (cx: StartCx) => void): unknown }
}

/**
 * The Others tab's state: the shared inbox's sessions as last read, which of their processes run, the presses made
 * here and Open session's results. It reads each changed file again when Herdr's watch reports it, and every
 * `OTHERS_POLL_MS` the folder's new files and which processes run. Where Herdr cannot watch the folder, the poll reads
 * every file. The tab is off, and `screen` null, until the shared inbox's home is known, and stays off without one.
 */
export class OthersLook {
  home: string | null = null
  pending: OthersPress[] = []
  isWatched = false
  /** The sessions read, by their file's name. */
  private envelopes = new Map<string, HerdrEnvelope>()
  private alive = new Set<number>()
  private opened: Record<string, LocalResult> = {}
  private last: OthersTab | null = null
  private reading: Promise<void> = Promise.resolve()

  constructor(private io: OthersIo) {}

  /** Starts reading: at once, on each change Herdr's watch reports, and every `OTHERS_POLL_MS`. */
  start(cx: StartCx): void {
    cx.spawn(async cx => {
      if (!(await this.begin())) return
      cx.notify()
      for (;;) {
        await this.watched()
        if (!this.isWatched) await cx.sleep(OTHERS_POLL_MS)
        cx.notify()
      }
    })
    cx.timer.every(OTHERS_POLL_MS, cx =>
      cx.spawn(async cx => {
        await this.refresh(this.isWatched ? [] : 'all')
        cx.notify()
      }),
    )
  }
  /** Finds the shared inbox's home and reads it. Resolves with false where the shared inbox is off. */
  async begin(): Promise<boolean> {
    this.home = sharedHome(await this.io.stateEnv())
    if (this.home !== null) await this.refresh('all')
    return this.home !== null
  }

  /** Waits for Herdr to report a change in the sessions folder, then reads the changed files. */
  async watched(): Promise<void> {
    if (this.home === null) return
    const changed = await this.io.watch(publishedSessionsFolder(this.home)).catch(() => null)
    this.isWatched = changed !== null
    if (changed) await this.refresh(changed)
  }

  /** Reads after the read already running: the folder's new files, those in `changed`, or with `all` every file. */
  refresh(changed: 'all' | readonly string[]): Promise<void> {
    this.reading = this.reading.then(() => this.readOnce(changed)).catch(() => undefined)
    return this.reading
  }

  private async readOnce(changed: 'all' | readonly string[]): Promise<void> {
    const home = this.home
    if (home === null) return
    const folder = publishedSessionsFolder(home)
    const names = (await this.io.list(folder).catch(() => [])).filter(isSharedFile)
    const named = changed === 'all' ? [] : changed
    const isWhole = changed === 'all' || named.some(p => p === folder || p === `${folder}/`)
    const stale = names.filter(n => isWhole || !this.envelopes.has(n) || named.includes(`${folder}/${n}`))
    const read = await sharedSessions({ list: async () => stale, read: this.io.read }, home)
    const listed = new Set(names)
    for (const name of this.envelopes.keys()) if (!listed.has(name)) this.envelopes.delete(name)
    for (const name of stale) {
      const e = envelopeIn(read, name)
      if (e) this.envelopes.set(name, e)
      else this.envelopes.delete(name)
    }
    const pids = [...this.envelopes.values()].flatMap(e => (e.pid === undefined ? [] : [e.pid]))
    this.alive = await this.io.alive(pids).catch(() => this.alive)
    this.pending = settleOthers(this.pending, [...this.envelopes.values()], Date.now())
  }

  /** The session `ref` as last read, or undefined. */
  private envelopeOf(ref: SessionRef): HerdrEnvelope | undefined {
    return [...this.envelopes.values()].find(e => isSameSession(e, ref))
  }

  /** The tab as it stands at `now`, for the session the look follows, or null while the shared inbox is off. */
  screen(thisSession: SessionRef | null, now: number): OthersScreen | null {
    if (this.home === null) return null
    this.opened = Object.fromEntries(Object.entries(this.opened).filter(([, r]) => now - r.at < OPENED_SHOWN_MS))
    this.last = othersTab({
      envelopes: [...this.envelopes.values()],
      thisSession,
      isAlive: pid => this.alive.has(pid),
      now,
      settleWindowMs: SETTLED_MS,
      presses: this.pending,
      opened: this.opened,
    })

    return { tab: this.last, agentOf: ref => this.envelopeOf(ref)?.agent ?? '' }
  }

  private rowOf(id: string): OthersRow | null {
    const groups = [...(this.last?.running ?? []), ...(this.last?.ended?.groups ?? [])]
    return groups.flatMap(g => g.rows).find(r => r.id === id) ?? null
  }

  /**
   * Runs a press on an Others row: Open session, or a press written as a file into the owning session's press folder.
   * The row reads "Sending…" at once. A write that fails reads as not sent, with why, and the button takes a press
   * again at once. Whether the press went: false for a row that is gone, or a button whose press is still out.
   */
  press(d: OthersDoes, cx: PressCx): boolean {
    const row = this.rowOf(d.rowId)
    const home = this.home
    if (row === null || home === null) return false
    if (d.is === 'open-session') return this.open(row, cx)
    const now = Date.now()
    const made = pressOthers(this.pending, row, d, now, newPressId(now, Math.random()))
    if (made === null) return false
    this.pending = made.pending
    cx.spawn(async cx => {
      await sendPress(this.io.files(home), home, row, made.file).catch((err: unknown) => {
        const why = err instanceof Error ? err.message : String(err)
        this.pending = failOthers(this.pending, made.file.id, why, Date.now())
      })
      cx.notify()
    })

    return true
  }

  /** Sends a reply typed in an Others row's field. Whether it went: false when the row offers no reply now. */
  reply(rowId: string, text: string, cx: PressCx): boolean {
    const action = this.rowOf(rowId)?.row.actions.find(a => a.press.action === 'type')
    if (!action) return false
    const press = { action: 'type' as const, id: rowId, text }

    return this.press({ is: 'others', rowId, press, label: actionLabel(action), kind: action.kind }, cx)
  }

  /**
   * Open session: focuses the session's terminal when it is one of this Herdr app's, else copies the command that
   * opens the session again, as `openSessionElsewhere` gives it.
   */
  private open(row: OthersRow, cx: PressCx): boolean {
    const e = this.envelopeOf(row)
    if (!e) return false
    const at = Date.now()
    if (e.terminal && this.io.focus(e.terminal)) {
      this.opened[row.id] = openSessionResult({ is: 'switch', file: e.terminal }, at, null)
      return true
    }
    const effect = openSessionElsewhere(e)
    if (effect?.is !== 'copy') return false
    cx.write_to_clipboard(effect.text)
    this.opened[row.id] = openSessionResult(effect, at, null)

    return true
  }
}
