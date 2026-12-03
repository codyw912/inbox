import { readdir, readFile, stat } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'

import type { LocalResult } from '../../types'
import { envelopeIn, isRunning, isSharedFile, sendPress, sharedSessions } from '../../hooks/all-sessions'
import { otherSessions, whyNotOpen } from '../../hooks/all-sessions-view'
import { feedbackText } from '../../hooks/feedback'
import { HERDR_FORMAT } from '../../hooks/herdr'
import type { HerdrEnvelope } from '../../hooks/herdr'
import { othersTab } from '../../hooks/others-tab'
import type { OthersRow, OthersTab } from '../../hooks/others-tab'
import {
  failOthers,
  OTHERS_PRESS_WAIT_MS,
  openSessionResult,
  pressedAction,
  pressOthers,
  settleOthers,
} from '../../hooks/others-presses'
import type { OthersPress } from '../../hooks/others-presses'
import type { RowPress } from '../../hooks/presses'
import { NO_HOLDS, SETTLED_MS } from '../../hooks/timing'
import type { SharedReview } from './decision-session'
import { privateFiles, privateFolder, watchedFolder } from './host-presses'
import type { SharedInbox } from './host-shared'
import { publishedSessionsFolder } from '../../hooks/publish-home'

/** How often the other sessions are read again, in case the folder's watcher missed a change. */
const OTHERS_POLL_MS = 10_000

/** The calls review makes on the shared inbox, from what omp's host knows. */
type OthersDeps = { shared?: SharedInbox | null; now(): number; settleWindowMs: number }

/** When the last press was made, so presses made together apply in the order they were made. */
let lastPressedAt = 0

/** A press's id, which sorts by when it was made, as a host applies its folder's presses oldest first. */
function pressStamp(now: number): { id: string; pressedAt: number } {
  const pressedAt = Math.max(now, lastPressedAt + 1)
  lastPressedAt = pressedAt
  return { id: `${pressedAt.toString(36)}-${randomBytes(4).toString('hex')}`, pressedAt }
}

/**
 * Follows the shared inbox's session files while `signal` lives: a watcher on their folder, which reads once it starts
 * and a moment after, and a read each `OTHERS_POLL_MS` in case it missed a change. Each read reads only the files
 * changed since the last, and passes every session read to `show`.
 */
function followEnvelopes(home: string, signal: AbortSignal, show: (envelopes: HerdrEnvelope[]) => void) {
  const folder = publishedSessionsFolder(home)
  /** Each session file read, by name, with when it was last changed and what it held. */
  const known = new Map<string, { changedAt: number; envelope: HerdrEnvelope | null }>()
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
    if (!signal.aborted) show([...known.values()].flatMap(k => (k.envelope ? [k.envelope] : [])))
  }

  /** Reads again, once more after a read already running, so a change during it is not missed. */
  function wake() {
    if (reading) {
      isAgain = true
      return
    }
    reading = readOnce()
      .catch(() => undefined)
      .finally(() => {
        reading = null
        if (isAgain && !signal.aborted) {
          isAgain = false
          wake()
        }
      })
  }

  const stopWatch = watchedFolder(
    folder,
    () => privateFolder(home, folder),
    () => undefined,
  )(wake)
  const timer = setInterval(wake, OTHERS_POLL_MS)
  timer.unref()
  signal.addEventListener('abort', () => {
    clearInterval(timer)
    stopWatch()
  })
  wake()
}

/**
 * Review's calls on the shared inbox, when omp has one: following the other running sessions, reading them again to
 * check an answer still has somewhere to go, and writing presses for them. Without one, none, and review shows this
 * session alone.
 */
export function sharedReview({ shared, now, settleWindowMs }: OthersDeps): { shared?: SharedReview } {
  if (!shared) return {}
  const { home, isAlive } = shared
  const files = privateFiles(home)

  return {
    shared: {
      follow: (id, show, signal) => {
        let shown = ''
        followEnvelopes(home, signal, envelopes => {
          const others = otherSessions(envelopes, { host: 'omp', sessionId: id }, isAlive, now(), settleWindowMs)
          const text = JSON.stringify(others)
          if (text === shown) return
          shown = text
          show(others)
        })
      },
      whyClosed: async () => {
        const read = { list: (folder: string) => readdir(folder), read: (path: string) => readFile(path, 'utf8') }
        const envelopes = await sharedSessions(read, home)
        const at = now()
        return (session, itemId) => whyNotOpen(envelopes, session, itemId, isAlive, at, settleWindowMs)
      },
      send: (session, press) => {
        const { id, pressedAt } = pressStamp(now())
        return sendPress(files, home, session, { format: HERDR_FORMAT, id, pressedAt, press, holds: NO_HOLDS })
      },
    },
  }
}

/** The Others tab's reads and presses, which the panel's source makes for the session `thisId` it shows. */
type OthersPanel = {
  /** Follows the shared sessions while `signal` lives, and calls `changed` when what the tab draws may have changed. */
  follow(changed: () => void, signal: AbortSignal): void
  /** The tab now, and whether a press or an Open session on it still changes with the clock. */
  tab(thisId: string): { others: OthersTab; isMoving: boolean }
  /** Sends `p` to the session of the Others row `p.id`. Null when no Others row has that id. */
  press(thisId: string, p: RowPress): Promise<string | null> | null
  /**
   * Runs Open session on the Others row `id`, which reads "Opening the session…" at once. A copy runs here, and calls
   * `changed` with its result. A switch returns its omp session's file, for the host to switch to once the panel
   * closed, and `switched` then takes its outcome.
   */
  open(thisId: string, id: string, changed: () => void): { file: string; switched(error: string | null): string } | null
}

/**
 * The Others tab's calls, when omp has a shared inbox. They keep the presses made on it, and Open session's results,
 * in memory across panels, so a press still out reads so when the panel opens again.
 */
export function othersPanel(
  { shared, now, settleWindowMs }: OthersDeps,
  copy: (text: string) => Promise<string | null>,
): OthersPanel | null {
  if (!shared) return null
  const { home, isAlive } = shared
  const files = privateFiles(home)
  let envelopes: HerdrEnvelope[] = []
  let pending: OthersPress[] = []
  let opened: Record<string, LocalResult> = {}

  const tab = (thisId: string): { others: OthersTab; isMoving: boolean } => {
    const at = now()
    pending = settleOthers(pending, envelopes, at)
    opened = Object.fromEntries(
      Object.entries(opened).filter(([, r]) => r.state === 'pending' || at - r.at <= SETTLED_MS),
    )
    const thisSession = { host: 'omp' as const, sessionId: thisId }
    const others = othersTab({ envelopes, thisSession, isAlive, now: at, settleWindowMs, presses: pending, opened })

    // A press out to an ended session, or past its wait, reads the same until its session answers.
    const isMoving =
      pending.some(p => p.outcome !== null || (p.isRunning && at - p.at < OTHERS_PRESS_WAIT_MS)) ||
      Object.keys(opened).length > 0

    return { others, isMoving }
  }
  const rowOf = (thisId: string, id: string): OthersRow | undefined => {
    const { running, ended } = tab(thisId).others
    return [...running, ...(ended?.groups ?? [])].flatMap(g => g.rows).find(r => r.id === id)
  }

  return {
    follow: (changed, signal) => {
      let shown = ''
      followEnvelopes(home, signal, read => {
        envelopes = read
        pending = settleOthers(pending, read, now())
        const text = JSON.stringify(read.map(e => [e.host, e.sessionId, e.writtenAt, isRunning(e, isAlive)]))
        if (text === shown) return
        shown = text
        changed()
      })
    },
    tab,
    press: (thisId, p) => {
      const row = rowOf(thisId, p.id)
      if (!row) return null
      const action = pressedAction(row.row.actions, p)
      const { id, pressedAt } = pressStamp(now())
      const made = pressOthers(
        pending,
        row,
        { press: p, label: action?.label ?? '', kind: action?.kind ?? 'talk' },
        pressedAt,
        id,
      )
      if (!made) return Promise.resolve(null)
      pending = made.pending
      return sendPress(files, home, row, made.file).then(
        () => null,
        (err: unknown) => {
          const why = err instanceof Error ? err.message : String(err)
          pending = failOthers(pending, id, why, now())
          return why
        },
      )
    },
    open: (thisId, id, changed) => {
      const effect = rowOf(thisId, id)?.openSession
      if (!effect) return null
      const result = (error: string | null) => {
        opened = { ...opened, [id]: openSessionResult(effect, now(), error) }
        return feedbackText({ is: 'local', result: opened[id]! }, 'omp')
      }
      opened = { ...opened, [id]: openSessionResult(effect, now()) }
      if (effect.is === 'switch') return { file: effect.file, switched: result }
      void copy(effect.text)
        .catch((err: unknown) => (err instanceof Error ? err.message : String(err)))
        .then(error => {
          result(error)
          changed()
        })
      return null
    },
  }
}
