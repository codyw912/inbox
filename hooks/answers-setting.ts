/**
 * How the person's answers and Fixes go to the agent: `together` waits for the session's other answers and sends them
 * as one message, `each` sends each one alone once its Undo ends.
 */
export type AnswersSetting = 'each' | 'together'

/** The person's inbox settings file: `$XDG_CONFIG_HOME/inbox/config.json`, else `~/.config/inbox/config.json`. Null with neither. */
function settingsPath(env: Readonly<Record<string, string | undefined>>): string | null {
  const config = env.XDG_CONFIG_HOME?.trim() || (env.HOME?.trim() ? `${env.HOME.trim()}/.config` : '')

  return config ? `${config.replace(/\/+$/, '')}/inbox/config.json` : null
}

/** The `answers` setting in the settings file's text, or null when there is no file. Anything but `"each"` reads together. */
function answersSettingIn(text: string | null): AnswersSetting {
  if (text === null) return 'together'
  try {
    const parsed: unknown = JSON.parse(text)
    return parsed && typeof parsed === 'object' && 'answers' in parsed && parsed.answers === 'each'
      ? 'each'
      : 'together'
  } catch {
    return 'together'
  }
}

/** The `answers` setting from the file `settingsPath` names, read with the host's own `read`. A missing or unreadable file reads together. */
export async function readAnswersSetting(
  env: Readonly<Record<string, string | undefined>>,
  read: (path: string) => Promise<string>,
): Promise<AnswersSetting> {
  const path = settingsPath(env)

  return answersSettingIn(path === null ? null : await read(path).catch(() => null))
}
