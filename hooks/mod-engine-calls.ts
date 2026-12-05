import { readOpenFiles } from './answers-setting'
import { pathProbe, runOf, sessionFolder, type CommandCalls } from './mod-commands'
import { openTarget } from './open-targets'
import type { Owner } from './mod-sessions'
import type { RecordFiles, StatusRecords } from './status-records'

/** The engine calls the mod's commands and its Status call records need, which `register.tsx` binds from `$`. */
export type EngineCalls = CommandCalls & {
  write: (path: string, text: string) => Promise<void>
  list: (folder: string) => Promise<{ name: string }[]>
  home: () => Promise<string | null | undefined>
  configDir: () => Promise<string | null | undefined>
  /** `XDG_CONFIG_HOME`, which places the person's inbox settings file. */
  configHome: () => Promise<string | null | undefined>
  read: (path: string) => Promise<string>
  /** `TERN_PANE`, `TERN_WINDOW_PANE`, `TMUX`, `VISUAL` and `EDITOR` in Claude Code's environment, which place its session. */
  openEnv: () => Promise<(string | null | undefined)[]>
}

/** The engine has no call that removes a file, so removing runs `rm` and `rmdir`. */
function recordFiles(calls: EngineCalls): RecordFiles {
  return {
    write: calls.write,
    list: async folder => (await calls.list(folder).catch(() => [])).map(entry => entry.name),
    removeFiles: async paths => void (await calls.run(['rm', '-f', '--', ...paths], { cwd: '/' })),
    removeFolder: async path => void (await calls.run(['rmdir', '--', path], { cwd: '/' })),
  }
}

/** Claude Code's configuration folder: `CLAUDE_CONFIG_DIR`, else `~/.claude`. */
export async function configFolder(calls: EngineCalls): Promise<string | null> {
  const home = await calls.home()

  return (await calls.configDir()) || (home ? `${home}/.claude` : null)
}

/** The folder a next build keeps its Status call records in, under Claude Code's configuration folder. */
export async function recordsFolder(calls: EngineCalls): Promise<string | null> {
  const config = await configFolder(calls)

  return config ? `${config}/plugins/data/inbox/overview-calls` : null
}

export function statusRecords(calls: EngineCalls, folder: string, owner: Owner): StatusRecords {
  return { host: 'claude-code', folder, session: owner.id, files: recordFiles(calls) }
}

/**
 * Opens a link, or a path from the session's folder, as `openTarget` decides for Claude Code's environment and the
 * person's `openFiles`. Returns why it could not, or null.
 */
export async function openIn(calls: EngineCalls, target: string): Promise<string | null> {
  const [home, folder, XDG_CONFIG_HOME, [TERN_PANE, TERN_WINDOW_PANE, TMUX, VISUAL, EDITOR]] = await Promise.all([
    calls.home(),
    sessionFolder(calls),
    calls.configHome(),
    calls.openEnv(),
  ])
  const settingsEnv = { XDG_CONFIG_HOME: XDG_CONFIG_HOME ?? undefined, HOME: home ?? undefined }
  const env = { TERN_PANE, TERN_WINDOW_PANE, TMUX, VISUAL, EDITOR }
  const openFiles = await readOpenFiles(settingsEnv, calls.read)

  return openTarget(runOf(calls), pathProbe(calls), target, folder ?? '', home ?? '', { env, openFiles })
}
