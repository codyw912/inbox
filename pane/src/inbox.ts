import { sendPress } from '../../hooks/all-sessions'
import type { SessionRef } from '../../hooks/all-sessions'
import type { HerdrEnvelope } from '../../hooks/herdr'
import type { PublishFiles } from '../../hooks/herdr-app'
import { openSessionElsewhere } from '../../hooks/others-open'
import { failOthers, openSessionResult, pressOthers, settleOthers } from '../../hooks/others-presses'
import type { OthersPress } from '../../hooks/others-presses'
import { othersTab } from '../../hooks/others-tab'
import type { OthersRow, OthersTab } from '../../hooks/others-tab'
import type { RowPress } from '../../hooks/presses'
import { actionLabel } from '../../hooks/rows'
import { SETTLED_MS } from '../../hooks/timing'
import type { LocalResult, PressKind } from '../../types'

/** How long Open session's result stays on its row. */
const OPENED_SHOWN_MS = 60_000

/** What the inbox needs of the machine, so the tests run it on a folder of their own and a clock they set. */
export type InboxIo = {
  /** The calls `hooks/all-sessions.ts:sendPress` writes a press with. */
  files: Pick<PublishFiles, 'write' | 'move' | 'remove'>
  isAlive: (pid: number) => boolean
  /**
   * Opens an ended session elsewhere: copies the command that resumes it, or, where the front end can reach the
   * session's own pane, focuses that pane instead.
   */
  open: (request: OpenRequest) => Promise<Opened>
  now: () => number
  random: () => number
}

/** Open session's request: the command that resumes the session, and the session, by which a front end finds its pane. */
export type OpenRequest = { command: string; folder: string | null; sessionId: string; file: string | null }

/** How Open session went: the command copied or the session's pane focused, else why neither. */
export type Opened = 'copied' | 'focused' | { error: string }

/** A button's press on another session's row, as `pressOthers` takes it. */
export type RowAction = { press: RowPress; label: string; kind: PressKind }

/**
 * A press id that sorts by time, since a host applies its folder's presses oldest first, and stays unique between two
 * presses in the same millisecond.
 */
const pressId = (now: number, random: number) => `${now.toString(36)}-${Math.floor(random * 36 ** 6).toString(36)}`

/**
 * The all-sessions inbox's state: the sessions of the shared inbox at `home` as last read, the presses made here until
 * their result has shown, and Open session's results. `changed` runs whenever something the screen shows changed
 * outside a key, as a press file that could not be written or a copy that ended.
 */
export class PaneInbox {
  private envelopes: readonly HerdrEnvelope[] = []
  private pending: OthersPress[] = []
  private opened: Record<string, LocalResult> = {}
  /** The rows of the tab last built, by Others row id, which the presses act on. */
  private rows = new Map<string, OthersRow>()

  constructor(
    private home: string,
    private io: InboxIo,
    private changed: () => void,
  ) {}

  /** Takes a read of the shared sessions, which settles the presses their hosts recorded. */
  read(envelopes: readonly HerdrEnvelope[]): void {
    this.envelopes = envelopes
    this.pending = settleOthers(this.pending, envelopes, this.io.now())
    this.changed()
  }

  /** Every session's open items as they stand now, with the presses made here, and no session left out. */
  tab(): OthersTab {
    const now = this.io.now()
    this.pending = settleOthers(this.pending, this.envelopes, now)
    this.opened = Object.fromEntries(Object.entries(this.opened).filter(([, r]) => now - r.at < OPENED_SHOWN_MS))
    const tab = othersTab({
      envelopes: this.envelopes,
      thisSession: null,
      isAlive: this.io.isAlive,
      now,
      settleWindowMs: SETTLED_MS,
      presses: this.pending,
      opened: this.opened,
    })
    const groups = [...tab.running, ...(tab.ended?.groups ?? [])]
    this.rows = new Map(groups.flatMap(g => g.rows.map(r => [r.id, r] as const)))

    return tab
  }

  /** The agent a session names, for its reply field's hint. */
  agentOf(ref: SessionRef): string {
    return this.envelopeOf(ref)?.agent ?? ''
  }

  private envelopeOf(ref: SessionRef): HerdrEnvelope | undefined {
    return this.envelopes.find(e => e.host === ref.host && e.sessionId === ref.sessionId)
  }

  /**
   * Sends `action` on the row `rowId` as a press file into its session's press folder. The row reads "Sending…" at
   * once. A file that could not be written reads as not sent, with why, and its button takes a press again at once.
   * False for a row that is gone, or a button whose press is still out.
   */
  press(rowId: string, action: RowAction): boolean {
    const row = this.rows.get(rowId)
    if (!row) return false
    const now = this.io.now()
    const made = pressOthers(this.pending, row, action, now, pressId(now, this.io.random()))
    if (!made) return false
    this.pending = made.pending
    sendPress(this.io.files, this.home, row, made.file)
      .catch((err: unknown) => {
        const why = err instanceof Error ? err.message : String(err)
        this.pending = failOthers(this.pending, made.file.id, why, this.io.now())
      })
      .finally(this.changed)

    return true
  }

  /** Sends a reply typed in the row's field. False when the row offers no reply now. */
  reply(rowId: string, text: string): boolean {
    const action = this.rows.get(rowId)?.row.actions.find(a => a.press.action === 'type')
    if (!action) return false

    return this.press(rowId, {
      press: { action: 'type', id: rowId, text },
      label: actionLabel(action),
      kind: action.kind,
    })
  }

  /**
   * Open session on an ended session's row: copies the command that resumes it, as `openSessionElsewhere` gives it,
   * since this program cannot switch a host to another session, or focuses the session's pane where the front end finds
   * one. The row reads the result. False for a row with no Open session.
   */
  open(rowId: string): boolean {
    const row = this.rows.get(rowId)
    const e = row?.openSession ? this.envelopeOf(row) : undefined
    const effect = e ? openSessionElsewhere(e) : null
    if (!e || effect?.is !== 'copy') return false
    this.opened[rowId] = openSessionResult(effect, this.io.now())
    const file = e.reopen?.kind === 'omp-session' ? e.reopen.file : null
    this.io
      .open({ command: effect.text, folder: e.projectFolder ?? null, sessionId: e.sessionId, file })
      .catch((err: unknown): Opened => ({ error: err instanceof Error ? err.message : String(err) }))
      .then(how => {
        const now = this.io.now()
        this.opened[rowId] =
          how === 'focused'
            ? openSessionResult({ is: 'switch', file: file ?? '' }, now, null)
            : openSessionResult(effect, now, how === 'copied' ? null : how.error)
        this.changed()
      })

    return true
  }
}
