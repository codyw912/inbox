// The rows of a listed tab as plain node descriptions, which `host-views.ts` draws as Tern's own controls: each row a
// card, its buttons Tern buttons in the shared plan's order, and each Closed or Others fold a collapsible section.
import type { BannerTone } from '../../hooks/tones'
import { ago } from '../../hooks/text'
import { closedTitleClock, newRowIn, steppedTitleTint } from '../../hooks/arrivals'
import { isStatusUnderActions } from '../../hooks/feedback'
import { foldGlyph } from '../../hooks/fold-chevron'
import { UNDO_KEY } from '../../hooks/help'
import { optionBody, optionReasonLine, replyHint, shownOptionDescriptions } from '../../hooks/rows'
import { stopBanner } from '../../hooks/banners'
import { resultGlyph, runningMark } from '../../hooks/timing'
import { textMark } from '../../hooks/marks'
import { buttonTarget, focusOf, resolveSelected, rowTarget, undoTarget } from './panel-keys'
import { AGENT, HERDR_ASK_ID, STOP_ID, isSelectable, isShut, linesOf } from './panel-lines'
import type { Button, Entry, Line } from './panel-lines'
import { TONE_TOKENS } from './panel-spans'
import type { PanelScreen, PanelUi, Tone } from './panel'

/** A run of text in one Tern span token: `muted`, `strong`, a tone such as `accent` or `warning`, or none. */
export type NativeSpan = { t: string; s?: string }
/** A line of spans. `max` clamps it to that many wrapped lines, as the terminal clamps a detail. */
export type NativeText = { spans: NativeSpan[]; max?: number }
/** The tone of a card or banner. */
export type NativeTone = 'error' | 'warning' | 'accent'

export type NativeButton = {
  label: string
  /** The key that presses it, drawn as keycaps. */
  keys: string[]
  /** `primary` for the recommended choice, `quiet` for a follow-up or a button that holds nothing up. */
  variant: 'primary' | 'default' | 'quiet'
  /** The button Enter presses on the selected row. */
  isFocused: boolean
  /** Its press is out, so it is inert. */
  isOut: boolean
  title?: string
  /** What a click reaches, as `panel-keys.ts:handleClick` reads it. */
  target: string
}

export type NativeRow = {
  kind: 'row'
  id: string
  /** What a click on the row reaches: selecting it, or opening it as Enter does. Null for a row the selection skips. */
  target: string | null
  /** The stop and the install question, which the terminal draws as banners. */
  tone: NativeTone | null
  depth: number
  isSelected: boolean
  /** Selected and not collapsed: it shows its context, buttons and field. */
  isOpen: boolean
  /** Its lead mark, title and status words. */
  head: NativeSpan[]
  /** The press result or settled label after the title, which stays on its line: the title gives way to it. */
  tail: NativeSpan[]
  age: string | null
  /** The lines under the head: an open ask's context and options, a comment, the detail, the file. */
  lines: NativeText[]
  buttons: NativeButton[]
  /** The reply field while it is open: its hint and the draft. Enter sends and Esc cancels, through the panel's keys. */
  field: { hint: string; text: string } | null
  /** A press status the row shows under its buttons. */
  status: NativeSpan[] | null
  /** A settled row's Undo, while it can be undone. */
  undo: NativeButton | null
  /** A Status fold after the head, as Tern's chevron icon: open or shut, and how many rows a shut parent hides. */
  fold: { isOpen: boolean; count: number | null } | null
}

/** A Closed fold or the Others tab's ended sessions: shut until the person opens it, with the rows it holds. */
export type NativeFold = {
  kind: 'fold'
  id: string
  target: string
  head: NativeSpan[]
  isOpen: boolean
  isSelected: boolean
  children: NativeBlock[]
}

type NativeHeading = {
  kind: 'heading'
  id: string
  /** The steps it sits in, as a PR's thread and check groups sit under the PR. */
  depth: number
  head: NativeSpan[]
  count: number | null
  aside: string | null
}
type NativeNote = { kind: 'note'; text: NativeText }
/** A notice in the body, as the PRs tab's GitHub notice. */
type NativeBanner = { kind: 'banner'; tone: NativeTone; lead: string; body: string | null }
/** A key Help lists, its keys in a column `column` cells wide, and what it does. */
type NativeKey = { kind: 'key'; keys: string; does: string; column: number }
/** A mark Help lists, and what it means. */
type NativeLegend = { kind: 'legend'; mark: NativeSpan; words: string }
export type NativeBlock = NativeRow | NativeFold | NativeHeading | NativeNote | NativeBanner | NativeKey | NativeLegend

export const BANNER_TONES: Record<BannerTone, NativeTone> = {
  error: 'error',
  warning: 'warning',
  notice: 'accent',
  ask: 'accent',
}

type NativeDraw = { screen: PanelScreen; ui: PanelUi; now: number }

export const span = (t: string, s?: string | null): NativeSpan => (s ? { t, s } : { t })
export const token = (tone: Tone | 'dim' | null | undefined) =>
  tone === 'dim' ? 'muted' : tone ? TONE_TOKENS[tone] : null
const muted = (tone: Tone | null | undefined) => token(tone) ?? 'muted'

/** The most lines a comment and a detail take, as in the terminal. */
const BODY_LINES = 8
const DETAIL_LINES = 4

function buttonOf(b: Button, isFocused: boolean, target: string): NativeButton {
  return {
    label: b.label,
    keys: b.key ? [b.key] : [],
    variant: b.isRecommended ? 'primary' : b.isFollowUp || b.isQuiet ? 'quiet' : 'default',
    isFocused,
    isOut: b.isOut === true,
    ...(b.isRecommended ? { title: 'Recommended' } : {}),
    target,
  }
}

/** An open ask's context, its earlier answer, its options with their notes and reasons, and what it holds up. */
function askLines(line: Line, isAllShown: boolean): NativeText[] {
  const row = line.row
  if (!row || row.state.is !== 'open') return []
  const out: NativeText[] = []
  if (row.contextLine) out.push({ spans: [span(row.contextLine, 'muted')] })
  const earlier = row.earlierLine
  if (earlier)
    out.push({ spans: [span(earlier.lead, 'muted'), span(earlier.answer, 'strong'), span(earlier.rest, 'muted')] })
  for (const o of shownOptionDescriptions(row, isAllShown)) {
    const body = optionBody(o)
    const reason = optionReasonLine(o)
    out.push({ spans: [span(`· ${o.label}`), ...(body === null ? [] : [span(`: ${body}`, 'muted')])] })
    if (reason) out.push({ spans: [span(`  ${reason}`, 'muted')] })
  }
  if (row.holdsUpLine) out.push({ spans: [span(row.holdsUpLine, 'muted')] })

  return out
}

function rowOf(line: Line, isSelected: boolean, d: NativeDraw): NativeRow {
  const { screen, ui, now } = d
  const isOpen = isSelected && line.isCollapsed !== true
  const isClosedUp = line.settled !== null || isShut(line, ui)
  const statusUnder =
    line.feedback && !isClosedUp && isStatusUnderActions(line.feedback.source, isOpen) ? line.feedback : null
  const clock = line.settled
    ? closedTitleClock(ui.closedSeen, line.id, line.settled.at, now)
    : line.isPrHead
      ? undefined
      : newRowIn(ui.newRows, line.id, ui.tab)
  // As `ternStyle` tints: a row's title takes its tint's tone while the tint is at least half its strength.
  const tintTone = line.settled ? line.settled.tint : 'key'
  const tint =
    tintTone && steppedTitleTint(clock, now) >= 0.5 ? TONE_TOKENS[tintTone === 'muted' ? 'sep' : tintTone] : null
  const mark = line.mark
    ? span(`${resultGlyph(line.mark, now)} `, (line.settled ? tint : null) ?? muted(line.mark.tone))
    : null
  const head: NativeSpan[] = []
  if (line.lead?.text) head.push(span(`${line.lead.text} `, tint ?? token(line.lead.tone)))
  const titleToken = line.isDim ? 'muted' : line.titleTone ? token(line.titleTone) : isOpen ? 'strong' : null
  head.push(span(line.title, tint ?? titleToken))
  if (line.status) head.push(span(`  ${line.status.text}`, muted(line.status.tone)), span(line.status.rest, 'muted'))
  const tail: NativeSpan[] = line.settled
    ? [...(mark ? [mark] : []), span(line.settled.label, line.settled.tone === 'done' ? token('done') : 'muted')]
    : line.feedback && !statusUnder
      ? [...(mark ? [mark] : []), span(line.feedback.text, muted(line.feedback.tone))]
      : []
  const lines: NativeText[] = []
  if (!isClosedUp) {
    const tree = isOpen ? askLines(line, ui.optionsShown.includes(line.id)) : []
    if (tree.length > 0) lines.push(...tree)
    else if (line.row?.holdsUpLine) lines.push({ spans: [span(line.row.holdsUpLine, 'muted')] })
    if (line.body && isOpen) lines.push({ spans: [span(line.body)], max: BODY_LINES })
    if (line.detail && (isOpen || line.isDetailShown))
      lines.push({ spans: [span(line.detail, 'muted')], max: DETAIL_LINES })
    if (line.file && isOpen) lines.push({ spans: [span(line.file, 'accent')] })
  }
  const isTyping = ui.typing === line.id
  const focused = focusOf(line, ui)
  const stopTone = line.id === STOP_ID && screen.stop ? BANNER_TONES[stopBanner(screen.stop).tone] : null

  return {
    kind: 'row',
    id: line.id,
    target: isSelectable(line) ? rowTarget(line.id) : null,
    tone: line.id === HERDR_ASK_ID ? 'accent' : stopTone,
    depth: line.depth,
    isSelected,
    isOpen,
    head,
    tail,
    age: line.age !== null && line.settled === null ? ago(now - line.age) : null,
    lines,
    buttons:
      line.isTabButtons || (isOpen && !isClosedUp && !isTyping)
        ? line.buttons.map((b, i) => buttonOf(b, isSelected && i === focused, buttonTarget(line.id, i)))
        : [],
    field:
      isOpen && isTyping
        ? { hint: line.row ? replyHint(line.row, AGENT) : 'Your reply', text: ui.drafts[line.id]?.text ?? '' }
        : null,
    status: statusUnder ? [...(mark ? [mark] : []), span(statusUnder.text, muted(statusUnder.tone))] : null,
    undo: line.settled?.undo
      ? {
          label: 'Undo',
          keys: [UNDO_KEY],
          variant: 'quiet',
          isFocused: false,
          isOut: false,
          target: undoTarget(line.id),
        }
      : null,
    fold: null,
  }
}

/** A fold's words without the chevron the terminal draws, since a Tern section draws its own. */
function foldOf(line: Line, isOpen: boolean, isSelected: boolean): NativeFold {
  const chevron = ` ${foldGlyph(isOpen)}`
  const text = line.title.endsWith(chevron) ? line.title.slice(0, -chevron.length) : line.title

  return {
    kind: 'fold',
    id: line.id,
    target: rowTarget(line.id),
    head: [span(text, 'muted')],
    isOpen,
    isSelected,
    children: [],
  }
}

/**
 * A listed tab's entries as blocks. The Closed lines and the "Show earlier" line under a group's fold go inside it, up
 * to the next heading or top-level row, and everything after the Others tab's ended fold goes inside that.
 */
export function blocksOf(entries: Entry[], d: NativeDraw): NativeBlock[] {
  const { ui } = d
  const selected = resolveSelected(linesOf(entries), ui.selectedId)
  const out: NativeBlock[] = []
  let fold: { block: NativeFold; isEnded: boolean } | null = null
  /** Whether the entries are a PR's thread and check groups, under the PR's own line. */
  let isUnderPr = false
  for (const e of entries) {
    const endsFold = e.kind === 'heading' || (e.kind === 'row' && e.line.depth === 0)
    if (fold && !fold.isEnded && endsFold) fold = null
    const into = fold ? fold.block.children : out
    if (e.kind === 'row' && e.line.depth === 0) isUnderPr = e.line.isPrHead === true
    else if (e.kind === 'note') isUnderPr = false
    if (e.kind === 'heading') {
      const head = [...(e.mark ? [span(`${e.mark.text} `, token(e.mark.tone))] : []), span(e.text, 'strong')]
      into.push({
        kind: 'heading',
        id: `heading ${e.text} ${e.aside ?? ''}`,
        depth: isUnderPr ? 1 : 0,
        head,
        count: e.count || null,
        aside: e.aside ?? null,
      })
    } else if (e.kind === 'banner')
      into.push({ kind: 'banner', tone: BANNER_TONES[e.banner.tone], lead: e.banner.lead, body: e.banner.body })
    else if (e.kind === 'key') into.push({ kind: 'key', keys: e.key.keys, does: e.key.does, column: e.column })
    else if (e.kind === 'legend') {
      const { entry } = e
      const glyph = entry.isRunning ? runningMark(d.now) : textMark(entry.mark)
      into.push({ kind: 'legend', mark: span(glyph, muted(entry.tone)), words: entry.words })
    } else if (e.kind === 'note') into.push(noteBlock(e))
    else if (e.kind === 'row') {
      const { line } = e
      const isSelected = line.id === selected?.id
      if (line.fold !== null || line.isOthersFold) {
        const isOpen = line.isOthersFold ? ui.isEndedShown : ui.unfolded.includes(line.fold!)
        const block = foldOf(line, isOpen, isSelected)
        out.push(block)
        fold = { block, isEnded: line.isOthersFold === true }
      } else into.push(rowOf(line, isSelected, d))
    }
  }

  return out
}

/** A note's line, strong, plain or muted, clamped to 3 lines unless it is the page's whole content. */
export const noteBlock = (e: Entry & { kind: 'note' }): NativeBlock => ({
  kind: 'note',
  text: {
    spans: [span(e.text, e.isStrong ? 'strong' : e.isPlain ? null : 'muted')],
    ...(e.isWhole ? {} : { max: 3 }),
  },
})
