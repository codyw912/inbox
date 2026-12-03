import { sharedHome, sharedHomeOf } from './all-sessions'
import { followPresses, isPublishedHere, pressDrainer, publishedSession } from './herdr-app'
import type { ApplyPress, PublishFiles } from './herdr-app'
import { herdrFiles } from './mod-herdr'
import type { DrawnForHerdr, HerdrCalls } from './mod-herdr'
import { CLAUDE_CODE } from './model-text'
import { mod } from './mod-state'
import { ownPid } from './running-sessions'

/**
 * The engine calls the mod's part in the shared inbox makes, beyond its Herdr calls: the two variables that place the
 * shared inbox, and Claude Code's configuration folder and conversation id, which find the pid of the process that runs
 * the conversation.
 */
export type SharedCalls = HerdrCalls & {
  stateEnv: () => Promise<{ XDG_STATE_HOME: string | undefined; HOME: string | undefined }>
  configFolder: () => Promise<string | null>
  sessionId: () => Promise<string>
}

/** Where this process publishes, once both are known. The process runs every conversation it switches to. */
let place: { home: string; pid: number } | null = null

/** Where this process publishes in the shared inbox, or null while the shared inbox or the pid is not known. */
export async function placeOf(calls: SharedCalls) {
  if (place) return place
  const home = sharedHome(await calls.stateEnv())
  const pid = home ? await ownPid(calls).catch(() => null) : null
  if (home && pid) place = { home, pid }

  return place
}

const FILE_TIMEOUT_MS = 5000

/**
 * The file calls a publish makes, keeping the shared inbox to its owner: the engine's write sets no mode, so `mkdir`
 * and `chmod` make the inbox's folders 0700 and each file 0600, set while it still has its temporary name.
 */
export function privateFiles(calls: SharedCalls, home: string): PublishFiles {
  const run = async (argv: string[]) => {
    const r = await calls.run(argv, { cwd: '/', timeoutMs: FILE_TIMEOUT_MS })
    if (r.code !== 0) throw new Error(`${argv[0]} exited ${r.code}: ${r.stderr.trim()}`)
  }
  const files = herdrFiles(calls)

  return {
    ...files,
    write: async (path, text) => {
      const folder = path.slice(0, path.lastIndexOf('/'))
      await run(['mkdir', '-p', '-m', '700', '--', folder])
      // BSD chmod ends its options at the mode, so `--` must come before it.
      await run(['chmod', '--', '700', `${home}/inbox`, folder])
      await calls.write(path, text)
      await run(['chmod', '--', '600', path])
    },
  }
}

let publishing: Promise<unknown> = Promise.resolve()

/**
 * Publishes the drawn conversation to the shared inbox, naming this Claude Code process as its owner, after the
 * publishes before it, so the files land in the order of the changes. The process applies the presses other sessions
 * write for it and sends their messages as the person's prompt. With `isEnding`, it writes the conversation once more,
 * as `drawn` holds it when called, naming no process, so it reads as ended until `claude --resume` opens it again. Does
 * nothing until both the shared inbox and the pid are known. A failure goes to the log.
 */
export function publishShared(calls: SharedCalls, isEnding: boolean, drawn: () => Promise<DrawnForHerdr>) {
  const ending = isEnding ? drawn() : null
  ending?.catch(() => undefined)
  const turn = publishing.then(async () => {
    const at = await placeOf(calls)
    if (!at) return
    const [{ id, root, session }, now] = await Promise.all([ending ?? drawn(), calls.now()])
    const source = {
      host: 'claude-code' as const,
      agent: CLAUDE_CODE.agent,
      sessionId: id,
      terminal: '',
      writtenAt: now,
      projectFolder: root,
      isFetchingPrs: session.prViews.isFetching,
      ...(mod.version ? { version: mod.version, isNextBuild: mod.isNextBuild } : {}),
      ...(!isEnding && { pid: at.pid }),
      reopen: { kind: 'command' as const, argv: ['claude', '--resume', id] },
    }
    await publishedSession(
      privateFiles(calls, at.home),
      sharedHomeOf(at.home, 'claude-code'),
      source,
      session,
      calls.log,
    )
  })
  publishing = turn.catch(() => undefined)

  return publishing
}

/**
 * Applies with `apply` the presses other sessions write in the shared inbox for the conversation `sessionId` names,
 * while its published file names this process. It reads the press folder at once and every `PRESS_POLL_MS`, since the
 * engine has no call that watches a folder. Returns how to stop.
 */
export function listenForSharedPresses(calls: SharedCalls, sessionId: () => string, apply: ApplyPress): () => void {
  const owns = async (id: string) => {
    const at = await placeOf(calls)
    const home = at && sharedHomeOf(at.home, 'claude-code')
    return home !== null && isPublishedHere(calls.read, home, id, { host: 'claude-code', pid: at!.pid })
  }
  const drain = pressDrainer(herdrFiles(calls), owns, apply, calls.log)

  return followPresses(
    async () => {
      const at = await placeOf(calls)
      if (at) await drain(sharedHomeOf(at.home, 'claude-code'), sessionId())
    },
    () => () => undefined,
    (ms, fn) => {
      const timer = calls.every(ms, fn)
      return () => timer.cancel()
    },
    calls.log,
  )
}
