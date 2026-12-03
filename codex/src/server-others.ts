import { randomBytes } from 'node:crypto'
import { watch } from 'node:fs'
import type { FSWatcher } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'

import { envelopeIn, isSameSession, isSharedFile, sendPress, sharedSessions } from '../../hooks/all-sessions'
import type { HerdrEnvelope } from '../../hooks/herdr'
import { openSessionElsewhere } from '../../hooks/others-open'
import { failOthers, openSessionResult, pressOthers, settleOthers } from '../../hooks/others-presses'
import type { OthersPress } from '../../hooks/others-presses'
import { othersTab } from '../../hooks/others-tab'
import type { OthersRow, OthersTab } from '../../hooks/others-tab'
import type { RowPress } from '../../hooks/presses'
import { SETTLED_MS } from '../../hooks/timing'
import type { LocalResult } from '../../types'
import { privateFolder, sharedFiles } from './host'
import { SETTLE_WINDOW_MS } from './settle'
import { isProcessRunning } from './state'
import { publishedSessionsFolder } from '../../hooks/publish-home'

/** How often the other sessions are read again, in case the folder's watcher missed a change. */
const OTHERS_POLL_MS = 10_000

/** A press on an Others row: one of its buttons, or Open session with the tab's copy's error, null once it copied. */
export type OthersAsk = { press: RowPress } | { openSession: string | null }

/**
 * The shared inbox's other sessions, as the Codex server follows them for the tab's Others tab, and the presses the tab
 * makes on their rows. `tab` is the Others tab of chat `thisId`; `press` sends a press and resolves with why it could
 * not, or null.
 */
export type CodexOthers = {
  tab(thisId: string): Promise<OthersTab>
  press(thisId: string, rowId: string, ask: OthersAsk): Promise<string | null>
  stop(): void
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

/** The rows of an Others tab, the running sessions' and the ended ones'. */
export const othersRows = (t: OthersTab): OthersRow[] => [...t.running, ...(t.ended?.groups ?? [])].flatMap(g => g.rows)

/** Whether the press `p` is the press of the row button `a`, as the tab sends it: a reply carries its text. */
function isPressOf(a: RowPress, p: RowPress): boolean {
  if (a.action !== p.action) return false
  if (a.action === 'answer' && p.action === 'answer') return a.option === p.option
  if (a.action === 'step' && p.action === 'step') return a.step === p.step

  return true
}

/**
 * Follows the sessions under the shared inbox's `home` by a watcher on its sessions folder and a read every
 * `OTHERS_POLL_MS`, reading again only the files that changed, and keeps the presses made on them in memory until
 * `settleOthers` drops them.
 */
export function followOthers(home: string, now: () => number, log: (text: string) => void): CodexOthers {
  const folder = publishedSessionsFolder(home)
  const files = sharedFiles(home)
  /** Each session file read, by name, with when it last changed and what it held. */
  const known = new Map<string, { changedAt: number; envelope: HerdrEnvelope | null }>()
  let pending: OthersPress[] = []
  const opened = new Map<string, LocalResult>()
  /** When the last press was made, so presses made together apply in the order they were made. */
  let lastPressedAt = 0
  let isStopped = false
  let reading: Promise<void> | null = null
  let isAgain = false

  async function readOnce() {
    const names = (await readdir(folder).catch(() => [])).filter(isSharedFile)
    const times = await Promise.all(
      names.map(n =>
        stat(`${folder}/${n}`).then(
          s => s.mtimeMs,
          () => null,
        ),
      ),
    )
    for (const name of known.keys()) if (!names.includes(name)) known.delete(name)
    const changed = names.filter((n, i) => times[i] !== null && known.get(n)?.changedAt !== times[i])
    const read = await sharedSessions({ list: async () => changed, read: path => readFile(path, 'utf8') }, home)
    for (const name of changed) {
      const envelope = envelopeIn(read, name)
      known.set(name, { changedAt: times[names.indexOf(name)]!, envelope })
    }
  }

  /** Reads again, once more after a read already running, so a change during it is not missed. */
  function wake(): Promise<void> {
    if (reading) {
      isAgain = true
      return reading
    }
    reading = readOnce()
      .catch(err => log(`Other sessions not read: ${message(err)}`))
      .finally(() => {
        reading = null
        if (isAgain && !isStopped) {
          isAgain = false
          void wake()
        }
      })
    return reading
  }

  let watcher: FSWatcher | null = null
  void privateFolder(home, folder)
    .then(() => {
      if (isStopped) return
      watcher = watch(folder, () => void wake())
      watcher.on('error', err => log(`Other sessions not watched: ${message(err)}`))
    })
    .catch((err: unknown) => log(`Other sessions not watched: ${message(err)}`))
  const timer = setInterval(() => void wake(), OTHERS_POLL_MS)
  timer.unref()
  const first = wake()

  /** The Others tab now, after the presses whose sessions recorded them settle. */
  async function tab(thisId: string): Promise<OthersTab> {
    await first
    const at = now()
    const all = [...known.values()].flatMap(k => (k.envelope ? [k.envelope] : []))
    pending = settleOthers(pending, all, at)
    for (const [id, r] of opened) if (at - r.at > SETTLED_MS) opened.delete(id)
    const drawn = othersTab({
      envelopes: all,
      thisSession: { host: 'codex', sessionId: thisId },
      isAlive: isProcessRunning,
      now: at,
      settleWindowMs: SETTLE_WINDOW_MS,
      presses: pending,
      opened: Object.fromEntries(opened),
    })
    // Codex cannot switch omp to a session, so an omp session's Open session copies the command that resumes it.
    const here = (r: OthersRow): OthersRow => {
      const e = r.openSession && all.find(x => isSameSession(x, r))
      return e ? { ...r, openSession: openSessionElsewhere(e) } : r
    }
    const groups = (gs: OthersTab['running']) => gs.map(g => ({ ...g, rows: g.rows.map(here) }))

    return {
      ...drawn,
      running: groups(drawn.running),
      ended: drawn.ended && { ...drawn.ended, groups: groups(drawn.ended.groups) },
    }
  }

  async function press(thisId: string, rowId: string, ask: OthersAsk): Promise<string | null> {
    const row = othersRows(await tab(thisId)).find(r => r.id === rowId)
    if (!row) return 'Not sent: that item is no longer open.'
    if ('openSession' in ask) {
      if (!row.openSession) return 'Not opened: that session left no way to open it again.'
      opened.set(rowId, openSessionResult(row.openSession, now(), ask.openSession))
      return null
    }
    const action = row.row.actions.find(a => isPressOf(a.press, ask.press))
    if (!action) return 'Not sent: that button is no longer offered.'
    const pressedAt = Math.max(now(), lastPressedAt + 1)
    lastPressedAt = pressedAt
    const pressId = `${pressedAt.toString(36)}-${randomBytes(4).toString('hex')}`
    const made = pressOthers(pending, row, { ...action, press: ask.press }, pressedAt, pressId)
    if (!made) return null
    pending = made.pending
    try {
      await sendPress(files, home, row, made.file)
      return null
    } catch (err) {
      pending = failOthers(pending, pressId, message(err), now())
      return `Not sent: ${message(err)}`
    }
  }

  return {
    tab,
    press,
    stop: () => {
      isStopped = true
      clearInterval(timer)
      watcher?.close()
    },
  }
}
