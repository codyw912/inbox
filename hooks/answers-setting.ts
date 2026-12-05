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
 * The answer settings in the settings file's text, or the defaults when there is no file. `answers` reads together
 * unless it is `"each"`. `undoSeconds` reads 0 unless it is a number from 0 to 30.
 */
function answerSettingsIn(text: string | null): AnswerSettings {
  if (text === null) return DEFAULT_ANSWER_SETTINGS
  try {
    const parsed: unknown = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object') return DEFAULT_ANSWER_SETTINGS
    const { answers, undoSeconds } = parsed as Record<string, unknown>
    const isUndoSet = typeof undoSeconds === 'number' && undoSeconds >= 0 && undoSeconds <= MAX_UNDO_SECONDS

    return { answers: answers === 'each' ? 'each' : 'together', undoMs: isUndoSet ? Math.round(undoSeconds * 1000) : 0 }
  } catch {
    return DEFAULT_ANSWER_SETTINGS
  }
}

/** The answer settings from the file `settingsPath` names, read with the host's own `read`. A missing or unreadable file reads the defaults. */
export async function readAnswerSettings(
  env: Readonly<Record<string, string | undefined>>,
  read: (path: string) => Promise<string>,
): Promise<AnswerSettings> {
  const path = settingsPath(env)

  return answerSettingsIn(path === null ? null : await read(path).catch(() => null))
}
