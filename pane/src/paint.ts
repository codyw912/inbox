import { earlierLineText } from '../../hooks/earlier-answers'
import { foldGlyph } from '../../hooks/fold-chevron'
import { DARK_TONES, LIGHT_TONES } from '../../hooks/tones'
import { selection } from './field'
import type { Field } from './field'
import type { PaneButton, PaneLine, PaneScreen, RowType, Tone } from './screen'
import type { Background } from './theme'

/**
 * The terminal app's drawing: the plain-data screen as lines of ANSI text for a terminal `columns` wide and `rows`
 * high. A known background draws in the inbox's own tones from `hooks/tones.ts`, an unknown one in the terminal's own
 * ANSI colors.
 */

type Style = Tone | 'bold' | 'key' | 'count' | 'picked' | RowType | 'plain'
type Palette = Record<Style, string>
/** A piece of a line in one style. */
type Seg = [text: string, style: Style]
type Line = Seg[]

const rgb = (hex: string) => `38;2;${[1, 3, 5].map(n => parseInt(hex.slice(n, n + 2), 16)).join(';')}`

function paletteOf(bg: Background | null): Palette {
  const plain = { plain: '', bold: '1', muted: '2', picked: '7' }
  if (bg === null)
    return { ...plain, good: '32', bad: '31', key: '36', count: '33', question: '33', task: '35', finding: '34' }
  const t = bg === 'dark' ? DARK_TONES : LIGHT_TONES

  return {
    ...plain,
    good: rgb(t.success),
    bad: rgb(t.error),
    key: rgb(t.key),
    count: rgb(t.needsYou),
    question: rgb(t.needsYou),
    task: rgb(t.tasks),
    finding: rgb(t.findings),
  }
}

const WIDE =
  /[\u1100-\u115f\u2e80-\u303e\u3041-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1f64f}\u{1f900}-\u{1f9ff}\u{20000}-\u{3fffd}]/u
const ZERO_WIDTH = /[\p{M}\u200b-\u200f\ufe0f]/u

/** How many cells a character takes. */
const cells = (char: string) => (ZERO_WIDTH.test(char) ? 0 : WIDE.test(char) ? 2 : 1)
const widthOf = (text: string) => [...text].reduce((n, c) => n + cells(c), 0)

/** `line` cut to `width` cells, with an ellipsis where it was cut. */
function clipped(line: Line, width: number): Line {
  const total = line.reduce((n, [text]) => n + widthOf(text), 0)
  if (total <= width) return line
  const out: Line = []
  let room = width - 1
  for (const [text, style] of line) {
    let kept = ''
    for (const c of text) {
      if (cells(c) > room) break
      kept += c
      room -= cells(c)
    }
    out.push([kept, style])
    if (kept.length < text.length) break
  }

  return [...out, ['…', 'muted']]
}

/** `text` in lines of at most `width` cells, broken at spaces where it can be. */
function wrapped(text: string, width: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.replace(/\s+/g, ' ').trim().split(' ')) {
    const joined = line ? `${line} ${word}` : word
    if (widthOf(joined) <= width) line = joined
    else {
      if (line) lines.push(line)
      line = word
      while (widthOf(line) > width) {
        const cut = [...line].slice(0, width).join('')
        lines.push(cut)
        line = line.slice(cut.length)
      }
    }
  }

  return line || lines.length === 0 ? [...lines, line] : lines
}

const INDENT = '    '

/** A button as `[a] Yes`, the picked one drawn inverted, one whose press is out dimmed. */
function buttonSegs(b: PaneButton, isPicked: boolean): Line {
  const style: Style = isPicked ? 'picked' : b.isOut ? 'muted' : b.emphasis === 'primary' ? 'bold' : 'plain'
  const key: Seg[] = b.hotkey ? [[`[${b.hotkey}] `, isPicked ? 'picked' : 'key']] : []

  return [...key, [b.label, style]]
}

/** The buttons, filling each line before the next. */
function buttonLines(buttons: readonly PaneButton[], picked: number, width: number): Line[] {
  const lines: Line[] = []
  let line: Line = []
  let used = 0
  buttons.forEach((b, n) => {
    const segs = buttonSegs(b, n === picked)
    const size = segs.reduce((sum, [text]) => sum + widthOf(text), 0)
    if (used > 0 && used + 2 + size > width) {
      lines.push(line)
      line = []
      used = 0
    }
    line = [...line, ...(used > 0 ? [['  ', 'plain'] as Seg] : []), ...segs]
    used += (used > 0 ? 2 : 0) + size
  })

  return line.length > 0 ? [...lines, line] : lines
}

/** The reply field as `› text`, its caret or selection inverted, its hint after the caret while it is empty. */
function fieldLine(f: Field, width: number): Line {
  const text = f.text.replace(/\n/g, ' ')
  const room = Math.max(1, width - 2)
  const start = Math.max(0, f.cursor - room + 1)
  const [from, to] = selection(f)
  const lit = from < to ? text.slice(Math.max(from, start), to) : (text[f.cursor] ?? ' ')
  const end = from < to ? to : f.cursor + 1
  const hint: Seg[] = text === '' ? [[f.hint, 'muted']] : []

  return [
    ['› ', 'key'],
    [text.slice(start, Math.max(from, start)), 'plain'],
    [lit, 'picked'],
    [text.slice(end), 'plain'],
    ...hint,
  ]
}

const ROW_MARK: Record<RowType, string> = { question: '?', task: '□', finding: '◆' }

/** The body's lines for one screen line, and whether they are the selection's. */
function linesOf(l: PaneLine, width: number): { lines: Line[]; isSelected: boolean } {
  const lead = (isSelected: boolean): Seg => [isSelected ? '▌ ' : '  ', 'key']
  switch (l.is) {
    case 'group': {
      const count: Seg[] = l.count > 0 ? [[`  ${l.count} waiting`, 'count']] : []
      const about = l.about ? wrapped(l.about, width - 2).map((t): Line => [[t, 'muted']]) : []
      return {
        lines: [[], [[l.label, l.isRunning ? 'bold' : 'muted'], [`  ${l.host}`, 'muted'], ...count], ...about],
        isSelected: false,
      }
    }
    case 'note':
      return {
        lines: wrapped(l.text, width - 2).map(t => [
          ['  ', 'plain'],
          [t, 'muted'],
        ]),
        isSelected: false,
      }
    case 'fold':
      return {
        lines: [[], [lead(l.isSelected), [`${foldGlyph(l.isOpen)} ${l.text}`, 'bold']]],
        isSelected: l.isSelected,
      }
    case 'row': {
      const mark: Seg = [`${ROW_MARK[l.type]} `, l.type]
      const status: Line[] = l.status
        ? [
            [
              [INDENT, 'plain'],
              [l.status.text, l.status.tone],
            ],
          ]
        : []
      if (!l.isSelected) {
        const age = l.age ?? ''
        const room = Math.max(1, width - 5 - widthOf(age))
        const head = clipped([[l.title, 'plain'], ...(l.rec ? [[`  → ${l.rec}`, 'muted'] as Seg] : [])], room)
        const gap = ' '.repeat(Math.max(1, room + 1 - head.reduce((n, [t]) => n + widthOf(t), 0)))
        return { lines: [[lead(false), mark, ...head, [gap, 'plain'], [age, 'muted']], ...status], isSelected: false }
      }
      const room = width - INDENT.length
      const sub = (text: string, style: Style, pre = ''): Line[] =>
        wrapped(text, room - pre.length).map((t): Line => [lead(true), ['  ', 'plain'], [pre, 'muted'], [t, style]])
      const title = wrapped(l.title, room).map((t, n): Line =>
        n === 0 ? [lead(true), mark, [t, 'bold']] : [lead(true), ['  ', 'plain'], [t, 'bold']],
      )
      const b = l.body
      const why = b?.why ? sub(b.why.text, 'muted', b.why.isQuoted ? '│ ' : '') : []
      const isClamped = !!b?.why && !b.why.isOpen && why.length > WHY_LINES
      const whyShown = isClamped ? [...why.slice(0, WHY_LINES), ...sub('… Space more', 'key', '  ')] : why
      const options = (b?.options ?? []).flatMap(o => [
        ...sub(`${o.isRec ? '★' : '•'} ${o.label}`, o.isRec ? 'bold' : 'plain'),
        ...(o.note ? sub(o.note, 'muted', '  ') : []),
        ...(o.reason ? sub(`Recommended: ${o.reason}`, 'muted', '  ') : []),
      ])
      const body = [
        ...whyShown,
        ...(b?.detail ? sub(b.detail, 'muted') : []),
        ...options,
        ...(b?.earlier ? sub(earlierLineText(b.earlier), 'muted') : []),
        ...(b?.holdsUp ? sub(b.holdsUp, 'muted') : []),
      ]
      const buttons = buttonLines(l.buttons, l.picked, room).map((x): Line => [lead(true), ['  ', 'plain'], ...x])
      const field = l.field ? [[lead(true), ['  ', 'plain'], ...fieldLine(l.field, room)] as Line] : []
      const marked = status.map((s): Line => [lead(true), ['  ', 'plain'], ...s.slice(1)])

      return { lines: [...title, ...body, ...marked, ...buttons, ...field], isSelected: true }
    }
  }
}

/** How many lines of why a row was asked show until the person opens the rest. */
const WHY_LINES = 4
const HELP = 'j k move · ← → pick · Enter or a letter press · Space more · q quit'
const FIELD_HELP = 'Enter send · Esc cancel · ← → move the caret'

/** Escape sequences (CSI, OSC and two-byte ones) and other control bytes, which a terminal would act on. */
const CONTROLS = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[@-_])|[\x00-\x08\x0b-\x1f\x7f-\x9f]/g

/**
 * The frame for `screen`: its title and count, the body scrolled from `top` so the selection shows, and the keys at the
 * bottom. Returns the lines and the body's top line, which the next frame scrolls from.
 */
export function paint(
  screen: PaneScreen,
  size: { columns: number; rows: number },
  bg: Background | null,
  top: number,
): { lines: string[]; top: number } {
  const palette = paletteOf(bg)
  const { columns: width } = size
  // The selected row's footer actions sit above the key hints, so the body is that much shorter.
  const footer = buttonLines(screen.footer, -1, width)
  const height = Math.max(1, size.rows - 3 - footer.length)
  const count: Seg[] = screen.count > 0 ? [[`  ${screen.count} waiting`, 'count']] : []
  const head: Line[] = [[[screen.title, 'bold'], ...count], [['─'.repeat(width), 'muted']]]
  const body: Line[] = []
  let selection: [number, number] | null = null
  if (screen.empty)
    body.push(
      [],
      [
        ['  ', 'plain'],
        [screen.empty.title, 'bold'],
      ],
      ...wrapped(screen.empty.hint, width - 2).map((t): Line => [
        ['  ', 'plain'],
        [t, 'muted'],
      ]),
    )
  for (const l of screen.lines) {
    const { lines, isSelected } = linesOf(l, width)
    const first = body.length === 0 && lines[0]?.length === 0 ? lines.slice(1) : lines
    if (isSelected) selection = [body.length + (first[0]?.length === 0 ? 1 : 0), body.length + first.length - 1]
    body.push(...first)
  }
  let start = Math.max(0, Math.min(top, body.length - height))
  if (selection) {
    const [from, to] = selection
    if (to >= start + height) start = to - height + 1
    if (from < start) start = from
  }
  const shown = body.slice(start, start + height)
  const help: Line = [[screen.field ? FIELD_HELP : HELP, 'muted']]
  const frame = [...head, ...shown, ...Array.from({ length: height - shown.length }, (): Line => []), ...footer, help]
  // Text comes from other processes' files, so an escape or control byte in it is shown as nothing, never run.
  const safe = (line: Line): Line =>
    line.map(([text, style]) => [text.replace(CONTROLS, '').replace(/\s/g, ' '), style])
  const ansi = (line: Line) =>
    clipped(safe(line), width)
      .map(([text, style]) => (palette[style] ? `\x1b[${palette[style]}m${text}\x1b[0m` : text))
      .join('')

  return { lines: frame.map(ansi), top: start }
}
