// The panel's style in Tern's native view, and how a drawn line becomes the styled spans Tern draws. Tern colors text
// by its theme's tones, not by the inbox's own colors, so each panel tone draws as the Tern tone nearest its meaning.
import type { BannerTone } from '../../hooks/tones'
import type { Style, Tone } from './panel'
import { clickMark } from './panel-text'

/** The Tern tones a span can take. A tone is carried in a drawn line as a 256-color code from `FIRST_CODE` on. */
const TOKENS = ['accent', 'muted', 'info', 'success', 'warning', 'error', 'user'] as const
type Token = (typeof TOKENS)[number]
const FIRST_CODE = 240

export const TONE_TOKENS: Record<Tone, Token | null> = {
  needsYou: 'warning',
  issue: 'error',
  findings: 'user',
  tasks: 'user',
  prs: 'info',
  done: 'info',
  success: 'success',
  opportunity: 'success',
  working: null,
  error: 'error',
  key: 'accent',
  accent: 'accent',
  sep: 'muted',
}

const BANNER_TOKENS: Record<BannerTone, Token> = { error: 'error', warning: 'warning', notice: 'accent', ask: 'accent' }

const ESC = '\x1b['
const colored = (token: Token | null, text: string) =>
  token === null ? text : `${ESC}38;5;${FIRST_CODE + TOKENS.indexOf(token)}m${text}${ESC}39m`

/** The panel's style for Tern: attributes as SGR, tones as Tern tones, and clicks marked for `host-views.ts`. */
export const ternStyle: Style = {
  bold: text => `${ESC}1m${text}${ESC}22m`,
  dim: text => `${ESC}2m${text}${ESC}22m`,
  inverse: text => `${ESC}7m${text}${ESC}27m`,
  underline: text => `${ESC}4m${text}${ESC}24m`,
  tone: (name, text) => colored(TONE_TOKENS[name], text),
  banner: (tone, part, text) => (part === 'line' ? colored(BANNER_TOKENS[tone], text) : text),
  tint: (tone, share, text) => colored(share >= 0.5 ? TONE_TOKENS[tone === 'muted' ? 'sep' : tone] : null, text),
  click: clickMark,
}

const ATTRIBUTES = new Set([1, 2, 4, 7])
const ATTRIBUTE_OFF: Record<number, number[]> = { 22: [1, 2], 24: [4], 27: [7] }

/**
 * The one token Tern draws a span with: a span takes a single token there. Inverse, as a focused button or the shown
 * tab, draws marked; then a tone; then bold as strong, underline, and dim as muted.
 */
function tokenOf(token: Token | null, on: Set<number>): string {
  if (on.has(7)) return 'mark'
  if (token) return token
  if (on.has(1)) return 'strong'
  if (on.has(4)) return 'underline'
  return on.has(2) ? 'muted' : ''
}

/** A line `ternStyle` drew, as spans: each run of text with the Tern token it draws with. */
export function lineSpans(line: string): { t: string; s?: string }[] {
  const spans: { t: string; s?: string }[] = []
  const on = new Set<number>()
  let token: Token | null = null
  for (const part of line.split(/(\x1b\[[0-9;]*m)/)) {
    if (!part.startsWith(ESC)) {
      if (!part) continue
      const s = tokenOf(token, on)
      const last = spans.at(-1)
      if (last && (last.s ?? '') === s) last.t += part
      else spans.push(s ? { t: part, s } : { t: part })
      continue
    }
    const codes = part.slice(2, -1).split(';').map(Number)
    for (let i = 0; i < codes.length; i++) {
      const code = codes[i]!
      if (code === 38 && codes[i + 1] === 5) {
        token = TOKENS[codes[i + 2]! - FIRST_CODE] ?? null
        i += 2
      } else if (code === 39) token = null
      else if (code === 0) {
        on.clear()
        token = null
      } else if (ATTRIBUTES.has(code)) on.add(code)
      else for (const off of ATTRIBUTE_OFF[code] ?? []) on.delete(off)
    }
  }

  return spans
}
