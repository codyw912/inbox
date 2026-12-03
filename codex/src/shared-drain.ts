import { sharedHome, sharedHomeOf } from '../../hooks/all-sessions'
import type { Run } from '../../hooks/gh'
import { pressDrainer } from '../../hooks/herdr-app'
import { wakeAfterSettle } from '../../hooks/host-press'
import { makeBackground } from './background'
import { findCli, queueResumeCheck } from './cli'
import type { OnWrite } from './host'
import { hasState, pressFiles } from './server-herdr'
import { makeSessionHost } from './server-host'
import { isProcessRunning, readState } from './state'

type DrainDeps = { run: Run; now: () => number; onWrite?: OnWrite; comparePage: string; log: (text: string) => void }

/**
 * In a hook or an update: applies once the presses other sessions wrote in the shared inbox `env` places for chat `id`,
 * then sends what waited for its settle window, through the same calls as the MCP server, so the agent hears an answer
 * with no inbox tab or tool in use. An answer waits for Undo, so the run that applies it holds it, and the first run
 * after its settle window sends it. Nothing runs while a server that served the chat runs, since that server applies
 * presses as they land and can put a message into a running turn.
 */
export async function drainSharedOnce(env: NodeJS.ProcessEnv, dir: string, id: string, deps: DrainDeps) {
  const home = sharedHome(env)
  if (!home || !(await hasState(dir, id))) return
  const { ownerPid } = await readState(dir, id)
  if (ownerPid !== undefined && isProcessRunning(ownerPid)) return
  const { run, now, onWrite, comparePage, log } = deps
  const { onHerdrFile, hostFor } = makeSessionHost(
    {
      dir,
      now,
      exec: run,
      tabHtml: '',
      comparePage,
      fallbackCli: () => findCli(env, run, process.ppid),
      queueResumes: queueResumeCheck(run),
      ...(onWrite && { onWrite }),
    },
    new Map(),
    () => null,
    async () => '',
    makeBackground(),
  )
  const drain = pressDrainer(
    pressFiles,
    sessionId => hasState(dir, sessionId),
    async (sessionId, file) => {
      await onHerdrFile(sessionId, file)
      return true
    },
    log,
  )
  await drain(sharedHomeOf(home, 'codex'), id)
  await wakeAfterSettle(hostFor(id))
}
