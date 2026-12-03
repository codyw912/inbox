import type { ClientId } from './clients'
import { sessionFile } from './session-files'

/**
 * Where hosts keep each session's published file and press folder, in the Herdr app's home and in the shared inbox.
 */

/**
 * A home hosts publish sessions to: the Herdr app's home folder, which names a session's files by its id, or the shared
 * inbox's folder as one host writes there, which names them by host and id, since two hosts can run sessions with one
 * id: omp opens a session under a chosen id, and takes up Codex and Claude Code sessions under theirs.
 */
export type PublishHome = string | SharedHome

/** The shared inbox's folder, as the host `host` writes and reads its sessions' files there. */
export type SharedHome = { shared: string; host: ClientId }

/** The hosts whose sessions the shared inbox holds. */
export const SHARED_HOSTS: readonly ClientId[] = ['claude-code', 'codex', 'omp']

/** The name, without `.json`, of a session's files in `home`. Throws for an unsafe id or an unknown host. */
function sessionKey(home: PublishHome, sessionId: string): string {
  sessionFile(sessionId)
  if (typeof home === 'string') return sessionId
  if (!SHARED_HOSTS.includes(home.host)) throw new Error(`Not a host: ${home.host}`)

  return `${home.host}-${sessionId}`
}

const folderOf = (home: PublishHome) => (typeof home === 'string' ? home : home.shared)

/** The folder hosts publish their sessions to, under the app's settings folder or the shared inbox's. */
export function publishedSessionsFolder(home: PublishHome): string {
  return `${folderOf(home)}/inbox/sessions`
}

/** Where a host publishes a session. Throws for an unsafe id. */
export function publishedSessionPath(home: PublishHome, sessionId: string): string {
  return `${publishedSessionsFolder(home)}/${sessionKey(home, sessionId)}.json`
}

/** The folder a session's presses are written to. Throws for an unsafe id. */
export function pressFolder(home: PublishHome, sessionId: string): string {
  return `${folderOf(home)}/inbox/presses/${sessionKey(home, sessionId)}`
}
