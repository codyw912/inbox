import type { ClientId } from './clients'
import { HERDR_FORMAT, pressFolder, publishedSessionsFolder } from './herdr'
import type { HerdrEnvelope } from './herdr'
import { unpublishSession } from './herdr-app'
import type { PublishFiles } from './herdr-app'
import { isRecord } from './herdr-press-file'
import type { PressFile } from './herdr-press-file'
import type { SweepFiles } from './herdr-sweep'
import { stateFolder } from './question-history'
import { isSessionFile, upgradeSession } from './session-files'
import type { SavedSession } from './session-files'

/**
 * The shared inbox, where every session's open items show together. Each host publishes the sessions it runs under
 * `<home>/inbox/sessions/<id>.json` and applies the presses written for them under `<home>/inbox/presses/<id>/`, with
 * the Herdr look's file formats and calls, given this home as the app home.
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

const HOSTS: readonly ClientId[] = ['claude-code', 'codex', 'omp']

/**
 * The envelope `text` holds for `sessionId`, checked, with any session field an older host left out filled in. Null
 * when it is not one, or names no live process in a field `pid` that is not a positive whole number.
 */
function sharedEnvelope(text: string, sessionId: string): HerdrEnvelope | null {
  try {
    const e: unknown = JSON.parse(text)
    if (!isRecord(e) || e.format !== HERDR_FORMAT || e.sessionId !== sessionId) return null
    if (!HOSTS.includes(e.host as ClientId) || typeof e.agent !== 'string') return null
    if (typeof e.writtenAt !== 'number' || !Number.isFinite(e.writtenAt) || !isRecord(e.session)) return null
    const { pid, ...rest } = e as HerdrEnvelope & Record<string, unknown>
    const session = upgradeSession(e.session as SavedSession)

    return { ...rest, ...(Number.isSafeInteger(pid) && pid! > 0 && { pid }), session }
  } catch {
    return null
  }
}

/** Every session the shared inbox holds, read and checked. A file that is not a session's envelope is left out. */
export async function sharedSessions(files: Pick<SweepFiles, 'list' | 'read'>, home: string): Promise<HerdrEnvelope[]> {
  const folder = publishedSessionsFolder(home)
  const names = (await files.list(folder).catch(() => [])).filter(isSessionFile)
  const read = await Promise.all(
    names.map(async name => {
      const text = await files.read(`${folder}/${name}`).catch(() => null)

      return text === null ? null : sharedEnvelope(text, name.slice(0, -'.json'.length))
    }),
  )

  return read.filter(e => e !== null)
}

/**
 * Removes each session whose host ended it over `ENDED_KEPT_MS` before `now`, with its press folder. A session ends
 * when its host writes its file without a process, or the process named stops, so its last write is when it ended or
 * earlier. Resolves with the ids it removed.
 */
export async function sweepShared(
  files: SweepFiles,
  home: string,
  isAlive: (pid: number) => boolean,
  now: number,
): Promise<string[]> {
  const ended = (await sharedSessions(files, home)).filter(
    e => !isRunning(e, isAlive) && now - e.writtenAt > ENDED_KEPT_MS,
  )
  for (const e of ended) await unpublishSession(files, home, e.sessionId)

  return ended.map(e => e.sessionId)
}

/**
 * Writes a press for the host that runs `sessionId`, as the Herdr look does: beside the session's press folder's files
 * under a name no host reads, then moved in, so its host never reads half a file. A failed write removes the temporary
 * file and rejects.
 */
export async function sendPress(
  files: Pick<PublishFiles, 'write' | 'move' | 'remove'>,
  home: string,
  sessionId: string,
  file: PressFile,
): Promise<void> {
  const path = `${pressFolder(home, sessionId)}/${file.id}.json`
  const temporary = `${path}.tmp`
  try {
    await files.write(temporary, JSON.stringify(file))
    await files.move(temporary, path)
  } catch (err) {
    await files.remove(temporary).catch(() => undefined)
    throw err
  }
}
