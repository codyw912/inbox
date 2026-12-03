import { appendFile, chmod, mkdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { isPrFetchRunning, isProcessRunning, statePath, readState, tryWithLock, updateState, withLock } from './state'
import type { SessionState } from './state'
import { viewOf } from './core'
import { CODEX } from './texts'
import type { Run } from '../../hooks/gh'
import { NEXT_BUILD_MARK } from '../../hooks/banners'
import { sharedHome } from '../../hooks/all-sessions'
import { herdrReporter, herdrReportKey, herdrTarget, herdrTokens } from '../../hooks/herdr'
import type { EnvelopeSource } from '../../hooks/herdr'
import { publishedSession } from '../../hooks/herdr-app'
import type { PublishFiles } from '../../hooks/herdr-app'
import type { SessionHost } from '../../hooks/session-host'

/** Reports each state written to the session's Herdr pane, from `herdrOnWrite`. */
export type OnWrite = (s: SessionState) => Promise<void>

/**
 * The members that read and change one session's file. The update lock is a `.updating` file beside it. With `onWrite`,
 * each change sets the state's `writtenAt` for the report, even a change that changes nothing else. Without it, a
 * change that changes nothing writes nothing.
 */
export function codexStore(
  dir: string,
  sessionId: string,
  now: () => number,
  onWrite?: OnWrite,
): Pick<SessionHost<SessionState>, 'now' | 'read' | 'update' | 'exclusive'> {
  return {
    now,
    read: () => readState(dir, sessionId),
    update: async change => {
      const s = await updateState(
        dir,
        sessionId,
        onWrite
          ? async current => ({ ...(await change(current)), writtenAt: Math.max(now(), (current.writtenAt ?? 0) + 1) })
          : change,
      )
      await onWrite?.(s)

      return s
    },
    exclusive: fn => tryWithLock(`${statePath(dir, sessionId)}.updating`, fn),
  }
}

/** Node's file calls for publishing a session. The move is a rename, which replaces the file in one step. */
const publishFiles: PublishFiles = {
  write: async (path, text) => {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, text)
  },
  move: (from, to) => rename(from, to),
  remove: path => rm(path, { force: true }),
  removeFolder: path => rm(path, { recursive: true, force: true }),
}

/**
 * Makes `folder` in the shared inbox under `home` owner-only, 0700, with each folder from `<home>/inbox` down to it,
 * since `mkdir` sets the mode only on the folders it makes.
 */
export async function privateFolder(home: string, folder: string): Promise<void> {
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const inbox = join(home, 'inbox')
  for (let f = folder; f.startsWith(inbox); f = dirname(f)) await chmod(f, 0o700)
}

/** As `publishFiles`, for the shared inbox under `home`, which only its owner reads: folders 0700 and files 0600. */
const sharedFiles = (home: string): PublishFiles => ({
  ...publishFiles,
  write: async (path, text) => {
    await privateFolder(home, dirname(path))
    await writeFile(path, text, { mode: 0o600 })
  },
})

/** The most `herdr.log` holds before the next line starts it over. */
const HERDR_LOG_BYTES = 64 * 1024

/**
 * Appends a line to `herdr.log` in the data folder, which says why Herdr's labels or published file did not change, as
 * when no `hc` started. Over `HERDR_LOG_BYTES`, the line starts the file over.
 */
export function herdrLog(dir: string): (text: string) => void {
  const path = join(dir, 'herdr.log')

  return text =>
    void (async () => {
      const size = await stat(path).then(
        s => s.size,
        () => 0,
      )
      const line = `${new Date().toISOString()} ${text}\n`
      await mkdir(dir, { recursive: true })
      await (size > HERDR_LOG_BYTES ? writeFile(path, line) : appendFile(path, line))
    })().catch(() => undefined)
}

/** Who publishes the chat `id`, as the Herdr look and the shared inbox read it. */
function codexSource(id: string, s: SessionState, terminal: string, writtenAt: number): EnvelopeSource {
  return {
    host: 'codex',
    agent: CODEX.agent,
    sessionId: id,
    terminal,
    writtenAt,
    projectFolder: s.root,
    isFetchingPrs: isPrFetchRunning(s),
    version: VERSION,
    isNextBuild: existsSync(join(dirname(dirname(fileURLToPath(import.meta.url))), NEXT_BUILD_MARK)),
  }
}

/**
 * Reports each written state to the Herdr pane or app terminal in `env`, or is undefined when `env` names neither.
 * Codex runs a hook with its own environment, so the hooks of a Codex CLI in Herdr, and the update a hook starts, know
 * where they run. The MCP server gets the app terminal's variables from `.mcp.json`, so it reports there too, but never
 * to a pane. Problems go to `log`.
 *
 * Hooks and updates run in separate processes, so each report runs under the session's Herdr lock and reads the newest
 * saved state, never the state its own write left. Reports then go out in the order they run, which `hc label` needs
 * since it takes no `seq`. A pane report also carries the state's `writtenAt` as `seq`. In an app terminal, the report
 * first publishes the session for the Herdr look. The session keeps the newest report Herdr took, and a report that
 * would match it sends none. A report that fails to send is not kept, so the next write sends it again.
 */
export function herdrOnWrite(
  env: NodeJS.ProcessEnv,
  run: Run,
  dir: string,
  now: () => number,
  log = herdrLog(dir),
): OnWrite | undefined {
  const target = herdrTarget(env)
  if (!target) return undefined
  const report = herdrReporter(log)

  return async written => {
    const id = written.sessionId
    await withLock(`${statePath(dir, id)}.herdr`, async () => {
      const s = await readState(dir, id)
      const at = now()
      const seq = s.writtenAt ?? at
      const isPublished =
        target.kind === 'terminal' &&
        (await publishedSession(publishFiles, target.appHome, codexSource(id, s, target.terminal, seq), s, log))
      const tokens = herdrTokens(s.ledger, s.stop, viewOf(s, at), [])
      const r = { target, tokens, session: isPublished ? id : null, seq }
      const key = herdrReportKey(r)
      if (key === s.herdrReport?.key) return
      if (!(await report(run, async () => r))) return
      await updateState(dir, id, saved => ({ ...saved, herdrReport: { key, seq } }))
    }).catch(() => undefined)
  }
}

/**
 * Publishes each written state to the shared inbox `env` places, or is undefined when `env` places none. A chat is
 * published once a server owns it, as its `ownerPid` says, and the file names that server while it runs: hooks and
 * updates run in their own short-lived processes, and only the server applies presses and delivers their messages.
 * Once the server quit, the file names no process, so the chat reads as ended, and `codex resume` opens it again. As
 * for Herdr, each publish runs under a lock and reads the newest saved state. Problems go to `log`.
 */
function sharedOnWrite(env: NodeJS.ProcessEnv, dir: string, now: () => number, log: (text: string) => void) {
  const home = sharedHome(env)
  if (!home) return undefined

  return async (written: SessionState) => {
    const id = written.sessionId
    await withLock(`${statePath(dir, id)}.shared`, async () => {
      const s = await readState(dir, id)
      const { ownerPid } = s
      if (ownerPid === undefined) return
      const source: EnvelopeSource = {
        ...codexSource(id, s, '', s.writtenAt ?? now()),
        ...(isProcessRunning(ownerPid) && { pid: ownerPid }),
        reopen: { kind: 'command', argv: ['codex', 'resume', id] },
      }
      await publishedSession(sharedFiles(home), home, source, s, log)
    }).catch(() => undefined)
  }
}

/** Each written state's reports: to Herdr, as `herdrOnWrite` says, and to the shared inbox. Undefined for neither. */
export function codexOnWrite(
  env: NodeJS.ProcessEnv,
  run: Run,
  dir: string,
  now: () => number,
  log = herdrLog(dir),
): OnWrite | undefined {
  const writes = [herdrOnWrite(env, run, dir, now, log), sharedOnWrite(env, dir, now, log)].filter(w => w !== undefined)
  if (writes.length === 0) return undefined

  return async s => void (await Promise.all(writes.map(write => write(s))))
}
