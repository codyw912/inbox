/** Whether the terminal draws on a light or a dark background, which picks the pane's colors. */
export type Background = 'light' | 'dark'

/** How long the terminal has to answer the background query before the pane goes on without it. */
const QUERY_MS = 300

/**
 * The background from the color OSC 11 reports, as `rgb:1e1e/1e1e/2e2e`, each part 1 to 4 hex digits: light when its
 * luminance passes half.
 */
export function backgroundOfRgb(reply: string): Background | null {
  const rgb = /\x1b\]11;rgb:([0-9a-f]{1,4})\/([0-9a-f]{1,4})\/([0-9a-f]{1,4})/i.exec(reply)
  if (!rgb) return null
  const [r, g, b] = rgb.slice(1).map(hex => parseInt(hex, 16) / (16 ** hex.length - 1)) as [number, number, number]

  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5 ? 'light' : 'dark'
}

/** The background `COLORFGBG` names, as `15;0`: its last part is the background's color number, light for 7 and 9 to 15. */
export function backgroundOfColorFgBg(value: string | undefined): Background | null {
  const bg = Number(value?.split(';').at(-1) ?? 'none')
  if (!Number.isInteger(bg)) return null

  return bg === 7 || (bg >= 9 && bg <= 15) ? 'light' : 'dark'
}

type Input = Pick<NodeJS.ReadStream, 'on' | 'off'>

/**
 * Asks the terminal for its background with OSC 11, then for its attributes, which every terminal answers, so a
 * terminal that does not answer OSC 11 is known at once. Resolves with null when neither answers in `QUERY_MS`. The
 * input must be in raw mode.
 */
function queryBackground(input: Input, output: Pick<NodeJS.WriteStream, 'write'>): Promise<Background | null> {
  const { promise, resolve } = Promise.withResolvers<Background | null>()
  let replies = ''
  const done = (bg: Background | null) => {
    clearTimeout(timer)
    input.off('data', heard)
    resolve(bg)
  }
  const heard = (chunk: Buffer | string) => {
    replies += chunk.toString()
    const bg = backgroundOfRgb(replies)
    if (bg) done(bg)
    else if (/\x1b\[\?[\d;]*c/.test(replies)) done(null)
  }
  const timer = setTimeout(() => done(null), QUERY_MS)
  input.on('data', heard)
  output.write('\x1b]11;?\x1b\\\x1b[c')

  return promise
}

/** The terminal's background: what it answers to OSC 11, else what `COLORFGBG` says, else unknown. */
export async function terminalBackground(
  input: Input,
  output: Pick<NodeJS.WriteStream, 'write'>,
  env: Readonly<Record<string, string | undefined>>,
): Promise<Background | null> {
  return (await queryBackground(input, output)) ?? backgroundOfColorFgBg(env.COLORFGBG)
}
