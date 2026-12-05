import type { UiPressArgument } from 'claude-code'
import type { Session } from '../types'
import { ghIn } from './gh'
import { isGhUnstartable, runOf, sessionFolder } from './mod-commands'
import type { EngineCalls } from './mod-engine-calls'
import { comparePagePath } from './mod-plugin-files'
import { prSharedStore } from './mod-pr-shared'
import { readSettled, type SaveEngine } from './mod-saves'
import { isCurrent, updating, type ModSession, type Owner } from './mod-sessions'
import { fileStamp } from './open-targets'
import { COPY_FAILURES } from './pane-keys'
import { isCompareInBackground } from './press-messages'
import type { Effect } from './press-reducer'
import { emptySession, upgradeSession } from './session-files'
import type { Ask, SessionHost } from './session-host'
import type { SendOutcome } from './session-presses'
import { SETTLED_MS } from './timing'
import { readAnswerSettings } from './answers-setting'

/** The engine calls the mod's SessionHost makes for one conversation, which `register.tsx` binds from `$`. */
type HostEngine = {
  calls: EngineCalls
  saves: SaveEngine
  pluginRoot: string
  /** The drawn session, which the conversation `register.tsx` shows keeps. */
  drawn: () => Promise<ModSession>
  ask: (prompt: string, system: string, report: Parameters<Ask>[3]) => Promise<string | null>
  deliver: (text: string, deliveryId: string) => Promise<SendOutcome>
  perform: (
    effect: Extract<Effect, { kind: 'open' | 'copy' }>,
    surface: UiPressArgument['surface'],
  ) => Promise<string | null>
  /** Changes the session, with what the drawing does after each write. */
  update: SessionHost<Session>['update']
  /** Fetches the session's PRs, and resolves once that fetch ends. */
  refreshPrs: () => Promise<void>
}

/** The mod's SessionHost for the conversation `owner`, with copies going to `surface`. */
export function sessionHost(
  engine: HostEngine,
  owner: Owner,
  surface: UiPressArgument['surface'] | undefined,
): SessionHost<Session> {
  const { calls } = engine
  // gh is taken to start until a run fails. Then `find` asks it for its version, which only an unstartable gh refuses.
  let ghFound: string | null | undefined = 'gh'

  return {
    now: () => calls.now(),
    read: async () => {
      if (isCurrent(owner)) return upgradeSession(await engine.drawn())
      const saved = await readSettled(engine.saves, owner.id)
      return saved?.session ? upgradeSession(saved.session) : emptySession()
    },
    update: engine.update,
    exclusive: fn => updating.run(owner.id, fn),
    ask: (prompt, system, _kind, report) => engine.ask(prompt, system, report),
    deliver: (_s, text, deliveryId) => engine.deliver(text, deliveryId),
    isDeliveryHeldUntilRun: true,
    perform: async (_s, effect) => (surface ? engine.perform(effect, surface) : COPY_FAILURES['no-surface']),
    stamp: async (_s, target) => {
      const [folder, home] = await Promise.all([sessionFolder(calls), calls.home()])
      const stat = async (path: string) => {
        const info = await calls.stat(path)
        return { isFile: () => info.kind === 'file', mtimeMs: info.mtimeMs }
      }

      return fileStamp(stat, target, folder ?? '', home ?? '')
    },
    refreshPrs: engine.refreshPrs,
    gh: {
      shared: prSharedStore(engine.saves),
      find: async () => {
        if (ghFound === undefined) ghFound = (await isGhUnstartable(calls)) ? null : 'gh'
        return ghFound
      },
      forget: () => {
        ghFound = undefined
      },
      run: (_s, _bin, onUnstartable) => async args =>
        ghIn(runOf(calls), 'gh', (await sessionFolder(calls)) ?? '', onUnstartable)(args),
      noteMissing: isGhMissing =>
        void engine
          .update(s => (s.prViews.isGhMissing === isGhMissing ? s : { ...s, prViews: { ...s.prViews, isGhMissing } }))
          .catch(() => undefined),
    },
    settleWindowMs: SETTLED_MS,
    answers: async () =>
      readAnswerSettings(
        { XDG_CONFIG_HOME: (await calls.configHome()) ?? undefined, HOME: (await calls.home()) ?? undefined },
        calls.read,
      ),
    comparePage: comparePagePath(engine.pluginRoot),
    compareInBackground: isCompareInBackground('claude-code'),
    newId: () => crypto.randomUUID(),
  }
}
