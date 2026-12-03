import type { ClientId } from './clients'
import { HERDR_FORMAT } from './herdr'
import type { HerdrEnvelope } from './herdr'
import type { PublishFiles } from './herdr-app'
import { fileTime, isRecord, pressFile } from './herdr-press-file'
import type { PressFile } from './herdr-press-file'
import type { SweepFiles } from './herdr-sweep'
import { stateFolder } from './question-history'
import { isSessionFile, upgradeSession } from './session-files'
import type { SavedSession } from './session-files'
import { pressFolder, publishedSessionsFolder, SHARED_HOSTS } from './publish-home'
import type { PublishHome, SharedHome } from './publish-home'

/**
 * The shared inbox, where every session's open items show together. Each host publishes the sessions it runs under
 * `<home>/inbox/sessions/<host>-<id>.json` and applies the presses written for them under
 * `<home>/inbox/presses/<host>-<id>/`, with the Herdr look's file formats and calls, given this home as a `SharedHome`.
 */

/** How long a session stays in the shared inbox after its host ended it. */
export const ENDED_KEPT_MS = 7 * 24 * 60 * 60 * 1000

/**
 * The shared inbox's home: the state folder the question history uses, `$XDG_STATE_HOME`, else `~/.local/state`.
 * Null unless it is an absolute path, since processes in different folders must find the same files.
 */
export function sharedHome(env: Readonly<Record<string, string | undefined>>): string | null {
  const folder = stateFolder(env)

  return folder?.startsWith('/') ? folder : null
}

/** Whether a process runs the session now: its file names one, which is alive. */
export const isRunning = (envelope: Pick<HerdrEnvelope, 'pid'>, isAlive: (pid: number) => boolean): boolean =>
  envelope.pid !== undefined && isAlive(envelope.pid)

/** One session in the shared inbox: two hosts may each run a session with the same id. */
export type SessionRef = { host: ClientId; sessionId: string }

/** Whether `a` and `b` are the same session: the same host's, with the same id. */
export const isSameSession = (a: SessionRef, b: SessionRef | null): boolean =>
  b !== null && a.host === b.host && a.sessionId === b.sessionId

/** The shared inbox at `home`, as `host` writes and reads its sessions' files there. */
export const sharedHomeOf = (home: string, host: ClientId): SharedHome => ({ shared: home, host })

/**
 * The envelope `text` holds for `ref`, checked, with any session field an older host left out filled in. Null when it is
 * not one, or names no live process in a field `pid` that is not a positive whole number.
 */
function sharedEnvelope(text: string, ref: SessionRef): HerdrEnvelope | null {
  try {
    const e: unknown = JSON.parse(text)
    if (!isRecord(e) || e.format !== HERDR_FORMAT || e.sessionId !== ref.sessionId || e.host !== ref.host) return null
    if (typeof e.agent !== 'string') return null
    if (typeof e.writtenAt !== 'number' || !Number.isFinite(e.writtenAt) || !isRecord(e.session)) return null
    const { pid, ...rest } = e as HerdrEnvelope & Record<string, unknown>
    const session = upgradeSession(e.session as SavedSession)

    return { ...rest, ...(Number.isSafeInteger(pid) && pid! > 0 && { pid }), session }
  } catch {
    return null
  }
}

/** The session a file in the shared inbox's sessions folder is for, from its name `<host>-<id>.json`, or null. */
export function sharedFileSession(name: string): SessionRef | null {
  const host = SHARED_HOSTS.find(h => name.startsWith(`${h}-`))
  const rest = host && name.slice(host.length + 1)

  return host && rest && isSessionFile(rest) ? { host, sessionId: rest.slice(0, -'.json'.length) } : null
}

/** Whether `name` is a session's file in the shared inbox's sessions folder, named `<host>-<id>.json`. */
export const isSharedFile = (name: string): boolean => sharedFileSession(name) !== null

/** The envelope in `read` from the session file `name`, or null when `read` holds none from it. */
export function envelopeIn(read: readonly HerdrEnvelope[], name: string): HerdrEnvelope | null {
  const ref = sharedFileSession(name)

  return (ref && read.find(e => isSameSession(e, ref))) ?? null
}

/**
 * A session's file in the shared inbox, read and checked: `legacy` when it is named by its id alone, as before the
 * names held the host, which only the sweep reads, to remove it once it ended.
 */
type SharedFile = { envelope: HerdrEnvelope; path: string; presses: string; legacy: boolean }

async function sharedFiles(files: Pick<SweepFiles, 'list' | 'read'>, home: string): Promise<SharedFile[]> {
  const folder = publishedSessionsFolder(home)
  const names = await files.list(folder).catch(() => [])
  const read = await Promise.all(
    names.map(async name => {
      const ref = sharedFileSession(name)
      const legacy = isSessionFile(name) ? name.slice(0, -'.json'.length) : null
      if (!ref && legacy === null) return null
      const text = await files.read(`${folder}/${name}`).catch(() => null)
      if (text === null) return null
      const envelope =
        (ref && sharedEnvelope(text, ref)) ||
        (legacy !== null && SHARED_HOSTS.map(host => sharedEnvelope(text, { host, sessionId: legacy })).find(Boolean))
      if (!envelope) return null
      const isLegacy = !ref || envelope.sessionId !== ref.sessionId || envelope.host !== ref.host
      const at: PublishHome = isLegacy ? home : sharedHomeOf(home, envelope.host)

      return {
        envelope,
        path: `${folder}/${name}`,
        presses: pressFolder(at, envelope.sessionId),
        legacy: isLegacy,
      }
    }),
  )

  return read.filter(f => f !== null)
}

/** Every session the shared inbox holds, read and checked. A file that is not a session's envelope is left out. */
export async function sharedSessions(files: Pick<SweepFiles, 'list' | 'read'>, home: string): Promise<HerdrEnvelope[]> {
  return (await sharedFiles(files, home)).flatMap(f => (f.legacy ? [] : [f.envelope]))
}

/** The file calls the sweep takes: it removes single files, and a press folder only once it is empty. */
export type SharedSweepFiles = Pick<SweepFiles, 'list' | 'read' | 'remove'> & {
  /** When the file last changed, or null when that cannot be read. */
  modifiedAt(path: string): Promise<number | null>
  /** Removes the folder if it is empty. A folder that holds files, or is gone, stays as it is. */
  removeEmptyFolder(path: string): Promise<void>
}

/** When a press file was made: the time it holds, else when it was last changed. Null when neither can be read. */
async function pressTime(files: SharedSweepFiles, path: string): Promise<number | null> {
  const read = await files.read(path).then(pressFile, () => null)

  return read?.ok ? fileTime(read.file) : files.modifiedAt(path)
}

/**
 * Removes each session whose host ended it over `ENDED_KEPT_MS` before `now`, with the presses for it made as long
 * ago. A session ends when its host writes its file without a process, or the process named stops, so its last write
 * is when it ended or earlier. A host may take the session up again while the sweep runs, so the sweep reads each file
 * again just before it removes it, and keeps it when a live process now runs it or it was written since. It keeps a
 * newer press too, and the press folder while it holds one. Resolves with the ids it removed.
 */
export async function sweepShared(
  files: SharedSweepFiles,
  home: string,
  isAlive: (pid: number) => boolean,
  now: number,
): Promise<string[]> {
  const isOld = (time: number | null) => time !== null && now - time > ENDED_KEPT_MS
  const ended = (await sharedFiles(files, home)).filter(
    f => !isRunning(f.envelope, isAlive) && isOld(f.envelope.writtenAt),
  )
  const removed: string[] = []
  for (const { envelope, path, presses } of ended) {
    const again = await files.read(path).then(
      text => sharedEnvelope(text, envelope),
      () => null,
    )
    if (!again || isRunning(again, isAlive) || again.writtenAt !== envelope.writtenAt) continue
    await files.remove(path)
    removed.push(path.slice(path.lastIndexOf('/') + 1, -'.json'.length))
    for (const name of await files.list(presses).catch(() => [])) {
      if (isOld(await pressTime(files, `${presses}/${name}`))) await files.remove(`${presses}/${name}`)
    }
    await files.removeEmptyFolder(presses)
  }

  return removed
}

/**
 * Writes a press for the session `ref`, as the Herdr look does: beside the session's press folder's files under a name no
 * host reads, then moved in, so its host never reads half a file. A failed write removes the temporary file and rejects.
 */
export async function sendPress(
  files: Pick<PublishFiles, 'write' | 'move' | 'remove'>,
  home: string,
  ref: SessionRef,
  file: PressFile,
): Promise<void> {
  const path = `${pressFolder(sharedHomeOf(home, ref.host), ref.sessionId)}/${file.id}.json`
  const temporary = `${path}.tmp`
  try {
    await files.write(temporary, JSON.stringify(file))
    await files.move(temporary, path)
  } catch (err) {
    await files.remove(temporary).catch(() => undefined)
    throw err
  }
}
