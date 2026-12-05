import type { Session } from '../types'
import type { ClientId } from './clients'
import { herdrEnvelope } from './herdr'
import type { EnvelopeSource } from './herdr'
import { fileTime, isLookFile, isPressFile, pressFile } from './herdr-press-file'
import { withCollapse } from './collapse'
import type { HerdrFile } from './herdr-press-file'
import { press } from './host-press'
import type { PressHost, PressOutcome } from './host-press'
import { lookReportedOn } from './session-status'
import { rowsInPlace } from './session-presses'
import { clipLabel } from './text'
import { pressFolder, publishedSessionPath } from './publish-home'
import type { PublishHome } from './publish-home'

/**
 * The file calls a host publishes with. `move` replaces `to` in one step, so the Herdr look never reads half a file.
 * `remove` and `removeFolder` resolve when there was nothing to remove.
 */
export type PublishFiles = {
  write: (path: string, text: string) => Promise<void>
  move: (from: string, to: string) => Promise<void>
  remove: (path: string) => Promise<void>
  removeFolder: (path: string) => Promise<void>
}

/**
 * The file calls a host reads presses with. `list` gives a folder's file names, and rejects for a missing folder. `move`
 * rejects when `from` is gone, as when another process took the file first.
 */
export type PressFiles = Pick<PublishFiles, 'move' | 'remove'> & {
  list: (folder: string) => Promise<readonly string[]>
  read: (path: string) => Promise<string>
}

/** The largest press file a host reads. The look's press files are well under 1 KiB. */
const PRESS_FILE_LIMIT_BYTES = 64 * 1024

/** Why a host does not read the file `stat` describes as a press, or null when it may. */
export function pressFileProblem(info: { isFile(): boolean; size: number }): string | null {
  if (!info.isFile()) return 'not a file'

  return info.size > PRESS_FILE_LIMIT_BYTES ? `over ${PRESS_FILE_LIMIT_BYTES} bytes` : null
}

/**
 * Who runs a published session: the host, and the Herdr terminal it publishes from or, in the shared inbox, its
 * process.
 */
type Owner = { host: ClientId } & ({ terminal: string } | { pid: number })

/** Whether the session's published file names `owner`. False when it is missing or not JSON. */
export async function isPublishedHere(
  read: (path: string) => Promise<string>,
  appHome: PublishHome,
  sessionId: string,
  owner: Owner,
): Promise<boolean> {
  try {
    const envelope = JSON.parse(await read(publishedSessionPath(appHome, sessionId))) as Record<string, unknown> | null

    return Object.entries(owner).every(([field, value]) => envelope?.[field] === value)
  } catch {
    return false
  }
}

/** The most a published file may hold, since Herdr's `readTextFile` reads at most 1 MiB. */
export const PUBLISH_LIMIT_BYTES = 1024 * 1024

function utf8Bytes(text: string): number {
  let bytes = 0
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
  }

  return bytes
}

const isOverLimit = (text: string) => text.length * 3 > PUBLISH_LIMIT_BYTES && utf8Bytes(text) > PUBLISH_LIMIT_BYTES

/** `s` without the closed items and findings that no row draws in place, which the look folds under its closed count. */
function withoutFoldedClosed(s: Session): Session {
  const inPlace = rowsInPlace(s)
  const { closed, closedFindings } = s.ledger

  return {
    ...s,
    ledger: {
      ...s.ledger,
      closed: closed.filter(c => inPlace.has(c.id)),
      closedFindings: closedFindings.filter(f => inPlace.has(f.id)),
    },
  }
}

/**
 * The text of the session's envelope. Over `PUBLISH_LIMIT_BYTES`, it leaves out the folded closed items, as `trimmed`.
 * When that is still over, the text goes out whole and `log` says so, since open items are never left out.
 */
export function publishedText(source: EnvelopeSource, session: Session, log: (text: string) => void): string {
  const text = JSON.stringify(herdrEnvelope(source, session))
  if (!isOverLimit(text)) return text
  const trimmed = JSON.stringify(herdrEnvelope(source, withoutFoldedClosed(session), true))
  if (isOverLimit(trimmed))
    log(`Herdr publish is over ${PUBLISH_LIMIT_BYTES} bytes after trimming, so the look cannot read it`)

  return trimmed
}

/**
 * Writes the session's envelope beside its file, then moves it over the file. A temporary name never ends in `.json`.
 * A failed write or move removes the temporary file and rejects.
 */
export async function publishSession(
  files: PublishFiles,
  appHome: PublishHome,
  source: EnvelopeSource,
  session: Session,
  log: (text: string) => void,
): Promise<void> {
  const path = publishedSessionPath(appHome, source.sessionId)
  const temporary = `${path}.${source.writtenAt}-${Math.random().toString(36).slice(2)}.tmp`
  try {
    await files.write(temporary, publishedText(source, session, log))
    await files.move(temporary, path)
  } catch (err) {
    await files.remove(temporary).catch(() => undefined)
    throw err
  }
}

/**
 * Publishes the session when there is an app home, and resolves whether its file now holds it. A host labels its
 * terminal with the session only then, so the labels never name a file that was not written. A failure goes to `log`,
 * named by its home: the Herdr app's or the shared inbox.
 */
export function publishedSession(
  files: PublishFiles,
  appHome: PublishHome | null,
  source: EnvelopeSource,
  session: Session,
  log: (text: string) => void,
): Promise<boolean> {
  if (!appHome) return Promise.resolve(false)

  return publishSession(files, appHome, source, session, log).then(
    () => true,
    (err: unknown) => {
      const target = typeof appHome === 'string' ? 'Herdr app' : 'Shared inbox'
      log(`${target} publish failed: ${err instanceof Error ? err.message : String(err)}`)
      return false
    },
  )
}

/**
 * Removes the session's published file and its press folder, as when the session ends or the host moves to another.
 * No host applies a press for that session after this.
 */
export async function unpublishSession(
  files: Pick<PublishFiles, 'remove' | 'removeFolder'>,
  appHome: string,
  sessionId: string,
): Promise<void> {
  await Promise.all([
    files.remove(publishedSessionPath(appHome, sessionId)),
    files.removeFolder(pressFolder(appHome, sessionId)),
  ])
}

/**
 * Applies one press file for `sessionId`: a press, or a look at the Status. False leaves the file for later, as when the
 * host no longer runs that session. A rejection is logged, and the file is removed as for an applied press.
 */
export type ApplyPress = (sessionId: string, file: HerdrFile) => Promise<boolean>

/** The most characters of a name or reason from a press file that a log line holds. */
const LOGGED_CHARS = 100

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))
const logged = (text: string) => clipLabel(text, LOGGED_CHARS)

/**
 * Returns a drain: it applies each press file waiting for a session, oldest first by `fileTime`, and removes the file. It
 * reads a folder only when `owns` says this process runs the session there. It takes each file first by moving it to a
 * name only this process uses and no list keeps, so of two processes draining one folder only one applies a press. A
 * file `pressFile` refuses or that cannot be read is logged and removed. One drain of a folder runs at a time, and a
 * drain asked for while one runs runs once more after it, so a press that lands mid-drain is not missed.
 */
export function pressDrainer(
  files: PressFiles,
  owns: (sessionId: string) => Promise<boolean>,
  apply: ApplyPress,
  log: (text: string) => void,
): (appHome: PublishHome, sessionId: string) => Promise<void> {
  const takenMark = `.${Math.random().toString(36).slice(2)}.taken`
  const draining = new Map<string, { again: boolean; done: Promise<void> }>()

  const drainOnce = async (folder: string, sessionId: string) => {
    const names = [...(await files.list(folder).catch(() => []))].filter(name => name.endsWith('.json')).sort()
    if (names.length === 0 || !(await owns(sessionId).catch(() => false))) return
    const waiting: { path: string; taken: string; file: HerdrFile }[] = []
    for (const name of names) {
      const path = `${folder}/${name}`
      const taken = `${path}${takenMark}`
      if (
        !(await files.move(path, taken).then(
          () => true,
          () => false,
        ))
      )
        continue
      const read = await files.read(taken).then(pressFile, (err: unknown) => ({
        ok: false as const,
        reason: `not read: ${message(err)}`,
      }))
      if (read.ok) waiting.push({ path, taken, file: read.file })
      else {
        log(`Herdr press ${logged(name)} refused: ${logged(read.reason)}`)
        await files.remove(taken).catch(() => undefined)
      }
    }
    for (const { path, taken, file } of waiting.sort((a, b) => fileTime(a.file) - fileTime(b.file))) {
      const isTaken = await apply(sessionId, file).catch((err: unknown) => {
        log(`Herdr press ${logged(file.id)} failed: ${message(err)}`)
        return true
      })
      if (isTaken) {
        await files
          .remove(taken)
          .catch((err: unknown) => log(`Herdr press ${logged(file.id)} not removed: ${message(err)}`))
      } else {
        await files
          .move(taken, path)
          .catch((err: unknown) => log(`Herdr press ${logged(file.id)} not put back: ${message(err)}`))
      }
    }
  }

  return async (appHome, sessionId) => {
    const folder = pressFolder(appHome, sessionId)
    const running = draining.get(folder)
    if (running) {
      running.again = true
      return running.done
    }
    const entry = { again: false, done: Promise.resolve() }
    draining.set(folder, entry)
    entry.done = (async () => {
      try {
        do {
          entry.again = false
          await drainOnce(folder, sessionId)
        } while (entry.again)
      } finally {
        draining.delete(folder)
      }
    })()

    return entry.done
  }
}

/** How often a host reads its press folders when no wake came, in case it missed one. */
export const PRESS_POLL_MS = 10_000

/**
 * Applies presses until stopped: `drain` runs at once, at each wake that `wakes` gives, and every `PRESS_POLL_MS`.
 * `wakes` starts what wakes it, such as a file watcher, and returns how to stop that. A failed drain goes to `log`.
 */
export function followPresses(
  drain: () => Promise<void>,
  wakes: (wake: () => void) => () => void,
  every: (ms: number, fn: () => void) => () => void,
  log: (text: string) => void,
): () => void {
  const wake = () => void drain().catch((err: unknown) => log(`Herdr presses not read: ${message(err)}`))
  wake()
  const stopPoll = every(PRESS_POLL_MS, wake)
  const stopWakes = wakes(wake)

  return () => {
    stopPoll()
    stopWakes()
  }
}

/**
 * How long after a folder watcher starts it may still report nothing: macOS starts reporting a folder's changes a
 * moment after the watch call returns, tens of milliseconds when the machine is busy, so a file written then raises no
 * change.
 */
const WATCH_START_MS = 1000

/**
 * Wakes for the changes to a folder: makes it with `make`, starts `watch` on it, and wakes at once and again
 * `WATCH_START_MS` later, so a file written before the watcher reports is read then. A failure to make or watch the
 * folder goes to `log`. Returns how to start it with a wake, which returns how to stop.
 */
export function folderWakes(
  make: () => Promise<unknown>,
  watch: (wake: () => void) => () => void,
  after: (ms: number, fn: () => void) => () => void,
  log: (err: unknown) => void,
): (wake: () => void) => () => void {
  return wake => {
    let isStopped = false
    let stopWatch = () => {}
    let stopStart = () => {}
    void make()
      .then(() => {
        if (isStopped) return
        stopWatch = watch(wake)
        wake()
        stopStart = after(WATCH_START_MS, wake)
      })
      .catch(log)

    return () => {
      isStopped = true
      stopWatch()
      stopStart()
    }
  }
}

/** What a look or collapse file comes to as a press outcome: nothing to show, copy or wait for. */
const LOOK_OUTCOME: PressOutcome = {
  copy: null,
  error: null,
  note: null,
  isUnconfirmed: false,
  isRowFailed: false,
  wakeAt: null,
}

/**
 * Applies a file the Herdr look wrote. A look at the Status counts as `lookReportedOn` counts it, and a collapse is
 * saved as `withCollapse` saves it. A press is applied,
 * then saved as the session's `lastHerdrPress`, so the next publish tells the look the outcome even when the press
 * changed nothing. When the look ran the press's opens and copies, `perform` answers with their result instead of
 * running them again.
 */
export async function applyHerdrFile<S extends Session>(host: PressHost<S>, file: HerdrFile): Promise<PressOutcome> {
  if (isLookFile(file)) {
    await host.update(s => lookReportedOn(s, file.look))
    return LOOK_OUTCOME
  }
  if (!isPressFile(file)) {
    const { row, isCollapsed, at } = file.collapse
    await host.update(s => withCollapse(s, row, isCollapsed, at))
    return LOOK_OUTCOME
  }
  const { result } = file
  // The look opened the files when it was pressed, so a file saved between that press and now counts as edited. A
  // time outside that window, such as a file dated ahead, is the file's own and stays its baseline.
  const stamp = host.stamp
  const openedAt = file.pressedAt
  const ranHere = result && {
    perform: async () => result.error,
    ...(stamp && {
      stamp: async (s: S, target: string) => {
        const [f, now] = await Promise.all([stamp(s, target), host.now()])
        const isSavedSince = f !== null && f.mtimeMs > openedAt && f.mtimeMs <= now
        return f && (isSavedSince ? { ...f, mtimeMs: openedAt } : f)
      },
    }),
  }
  const outcome = await press(ranHere ? { ...host, ...ranHere } : host, file.press, false, file.holds)
  const lastHerdrPress = { id: file.id, outcome: outcome.note === 'stale' ? 'stale' : 'applied' } as const
  await host.update(s => ({ ...s, lastHerdrPress }))

  return outcome
}
