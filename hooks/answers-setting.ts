import type { OpenFiles } from './open-targets'

/**
 * How the person's answers and Fixes go to the agent: `together` waits for the session's other answers and sends them
 * as one message, `each` sends each one alone once its Undo ends.
 */
export type AnswersSetting = 'each' | 'together'

/**
 * The person's answer settings: how their answers go, and `undoMs`, how long Undo can take an answer back before it
 * may leave, from `undoSeconds`. 0 sends an answer at its press, with no Undo.
 */
export type AnswerSettings = { answers: AnswersSetting; undoMs: number }

/** The settings with no settings file: answers go together, at their press. */
export const DEFAULT_ANSWER_SETTINGS: AnswerSettings = { answers: 'together', undoMs: 0 }

/** The longest `undoSeconds` reads as set. A longer one reads as unset. */
const MAX_UNDO_SECONDS = 30

/** The person's inbox settings file: `$XDG_CONFIG_HOME/inbox/config.json`, else `~/.config/inbox/config.json`. Null with neither. */
function settingsPath(env: Readonly<Record<string, string | undefined>>): string | null {
  const config = env.XDG_CONFIG_HOME?.trim() || (env.HOME?.trim() ? `${env.HOME.trim()}/.config` : '')

  return config ? `${config.replace(/\/+$/, '')}/inbox/config.json` : null
}

/**
 * The settings in the file `settingsPath` names, read with the host's own `read`, or null when the file is missing,
 * unreadable or holds no JSON object.
 */
async function settingsIn(
  env: Readonly<Record<string, string | undefined>>,
  read: (path: string) => Promise<string>,
): Promise<Record<string, unknown> | null> {
  const path = settingsPath(env)
  const text = path === null ? null : await read(path).catch(() => null)
  if (text === null) return null
  try {
    const parsed: unknown = JSON.parse(text)

    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/**
 * The answer settings in the settings file, or the defaults without one. `answers` reads together unless it is
 * `"each"`. `undoSeconds` reads 0 unless it is a number from 0 to 30.
 */
export async function readAnswerSettings(
  env: Readonly<Record<string, string | undefined>>,
  read: (path: string) => Promise<string>,
): Promise<AnswerSettings> {
  const settings = await settingsIn(env, read)
  if (settings === null) return DEFAULT_ANSWER_SETTINGS
  const { answers, undoSeconds } = settings
  const isUndoSet = typeof undoSeconds === 'number' && undoSeconds >= 0 && undoSeconds <= MAX_UNDO_SECONDS

  return { answers: answers === 'each' ? 'each' : 'together', undoMs: isUndoSet ? Math.round(undoSeconds * 1000) : 0 }
}

const OPEN_FILES: readonly OpenFiles[] = ['auto', 'tern', 'editor', 'system']

/** How Open steps open files, `openFiles` in the settings file. A missing file or value, or any other value, reads `auto`. */
export async function readOpenFiles(
  env: Readonly<Record<string, string | undefined>>,
  read: (path: string) => Promise<string>,
): Promise<OpenFiles> {
  const value = (await settingsIn(env, read))?.openFiles

  return OPEN_FILES.find(name => name === value) ?? 'auto'
}
