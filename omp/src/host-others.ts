import { watch } from 'node:fs'
import type { FSWatcher } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'

import { sendPress, sharedSessions } from '../../hooks/all-sessions'
import { otherSessions } from '../../hooks/all-sessions-view'
import { HERDR_FORMAT, publishedSessionsFolder } from '../../hooks/herdr'
import type { HerdrEnvelope } from '../../hooks/herdr'
import { isSessionFile } from '../../hooks/session-files'
import { NO_HOLDS } from '../../hooks/timing'
import type { SharedReview } from './decision-session'
import { privateFiles, privateFolder } from './host-presses'
import type { SharedInbox } from './host-shared'

/** How often the other sessions are read again, in case the folder's watcher missed a change. */
const OTHERS_POLL_MS = 10_000

/** The calls review makes on the shared inbox, from what omp's host knows. */
type OthersDeps = { shared?: SharedInbox | null; now(): number; settleWindowMs: number }

/**
 * Review's calls on the shared inbox, when omp has one: following the other running sessions, and writing presses for
 * them. Without one, none, and review shows this session alone.
 */
export function sharedReview({ shared, now, settleWindowMs }: OthersDeps): { shared?: SharedReview } {
  if (!shared) return {}
  const { home, isAlive } = shared
  const files = privateFiles(home)
  const folder = publishedSessionsFolder(home)
  /** When the last press was made, so presses made together apply in the order they were made. */
  let lastPressedAt = 0

  function follow(id: string, show: Parameters<SharedReview['follow']>[1], signal: AbortSignal) {
    /** Each session file read, by name, with when it was last changed and what it held. */
    const known = new Map<string, { changedAt: number; envelope: HerdrEnvelope | null }>()
    let shown = ''
    let reading: Promise<void> | null = null
    let isAgain = false

    /** Reads the files changed since the last read, and shows the other sessions when what they hold changed. */
    async function readOnce() {
      const names = (await readdir(folder).catch(() => [])).filter(isSessionFile)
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
        const envelope = read.find(e => `${e.sessionId}.json` === name) ?? null
        known.set(name, { changedAt: times[names.indexOf(name)]!, envelope })
      }
      if (signal.aborted) return
      const envelopes = [...known.values()].flatMap(k => (k.envelope ? [k.envelope] : []))
      const others = otherSessions(envelopes, id, isAlive, now(), settleWindowMs)
      const text = JSON.stringify(others)
      if (text === shown) return
      shown = text
      show(others)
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

    let watcher: FSWatcher | null = null
    void privateFolder(home, folder)
      .then(() => {
        if (signal.aborted) return
        watcher = watch(folder, () => wake())
        watcher.on('error', () => undefined)
      })
      .catch(() => undefined)
    const timer = setInterval(wake, OTHERS_POLL_MS)
    timer.unref()
    signal.addEventListener('abort', () => {
      clearInterval(timer)
      watcher?.close()
    })
    wake()
  }

  return {
    shared: {
      follow,
      send: (sessionId, press) => {
        const pressedAt = Math.max(now(), lastPressedAt + 1)
        lastPressedAt = pressedAt
        const id = `${pressedAt.toString(36)}-${randomBytes(4).toString('hex')}`
        return sendPress(files, home, sessionId, { format: HERDR_FORMAT, id, pressedAt, press, holds: NO_HOLDS })
      },
    },
  }
}
