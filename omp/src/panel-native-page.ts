// The Status page as plain node descriptions, which `host-views.ts` draws as Tern's own controls: the goal, each
// milestone and each Status row a card with its mark, name, lines and buttons, nested by its depth; the Later and
// Other work rules as headings; and other work's counts as a line. A click on a card selects its target, and on a
// button presses it, as `panel-keys.ts:handleClick` reads them. A terminal paints `panel-page.ts`'s lines instead.
import { foldGlyph } from '../../hooks/fold-chevron'
import type { StatusTone } from '../../hooks/help'
import { textMark } from '../../hooks/marks'
import { GOAL_FIELD, GOAL_KEYS_ID, statusKeyRows, statusSelected } from '../../hooks/status-keys'
import type { StatusKey } from '../../hooks/status-keys'
import { isParentCollapsed, parentChevron } from '../../hooks/status-folds'
import type { IsCollapsed } from '../../hooks/status-folds'
import { NO_GOAL_TEXT, suggestedGoalOffer } from '../../hooks/status-goal-page'
import { STALL_GAP, STATUS_TEXT_LINES, WAS_PREFIX, mergedLine, seenSubjectIds } from '../../hooks/status-page'
import type { StatusRow } from '../../hooks/status-page'
import { LATER_TEXT } from '../../hooks/status-path'
import { runningMark } from '../../hooks/timing'
import type { GoalPart } from './panel-goal'
import { buttonTarget, drawnKeys, pageFocus, rowTarget } from './panel-keys'
import type { Entry } from './panel-lines'
import { noteBlock, span, token } from './panel-native-rows'
import type { NativeBlock, NativeButton, NativeRow, NativeSpan, NativeText } from './panel-native-rows'
import { collapsedIn } from './panel-text'
import type { PanelScreen, PanelUi } from './panel'

type PageDraw = {
  ui: PanelUi
  now: number
  /** The target whose keys work, or null while a field takes the keys. */
  selected: string | null
  /** Each Status target's keys, by its id. */
  targets: Map<string, StatusKey[]>
  isCollapsed: IsCollapsed
}

const dim = (text: string): NativeText => ({ spans: [span(text, 'muted')], max: STATUS_TEXT_LINES })

/** A Status mark in its tone, or muted without one. A running mark draws the frame at `now`. */
const markSpan = (m: { mark: string; tone: StatusTone; isRunning: boolean }, now: number): NativeSpan =>
  span(`${m.isRunning ? runningMark(now) : textMark(m.mark)} `, m.tone ? token(m.tone) : 'muted')

/** A parent's fold chevron after its name, in the accent while it is selected. */
const parentSpan = (p: { id: string; foldCount: number }, d: PageDraw): NativeSpan[] =>
  p.foldCount === 0
    ? []
    : [
        span(
          ` ${parentChevron(isParentCollapsed(p, d.isCollapsed), p.foldCount)}`,
          p.id === d.selected ? 'accent' : 'muted',
        ),
      ]

/** A fold's chevron after its words, as a done fold and a milestone folded to its name draw. */
const foldSpan = (id: string, foldId: string, d: PageDraw): NativeSpan =>
  span(` ${foldGlyph(d.ui.statusUnfolded.includes(foldId))}`, id === d.selected ? 'accent' : 'muted')

/**
 * A target's buttons in its plan's order, a click on each pressing it. Only the selected target's take their keys, so
 * only it draws them with keycaps and focused. A target whose only key folds draws none: a click on it folds it.
 */
function buttonsOf(id: string, d: PageDraw): NativeButton[] {
  const keys = drawnKeys({ id, keys: d.targets.get(id) ?? [] })
  if (d.ui.typing !== null || keys.every(k => k.press.action === 'toggle-fold')) return []
  const isSelected = id === d.selected
  const focus = isSelected ? pageFocus({ id, keys }, d.ui) : -1

  return keys.map((k, i) => ({
    label: k.label,
    keys: isSelected ? [k.hotkey] : [],
    variant: k.emphasis === 'quiet' ? 'quiet' : 'default',
    isFocused: i === focus,
    isOut: false,
    target: buttonTarget(id, i),
  }))
}

function card(id: string, depth: number, head: NativeSpan[], lines: NativeText[], d: PageDraw): NativeRow {
  const isSelected = id === d.selected

  return {
    kind: 'row',
    id,
    target: d.targets.has(id) ? rowTarget(id) : null,
    tone: null,
    depth,
    isSelected,
    isOpen: isSelected,
    head,
    tail: [],
    age: null,
    lines,
    buttons: buttonsOf(id, d),
    field: null,
    status: null,
    undo: null,
  }
}

function statusBlocks(row: StatusRow, d: PageDraw): NativeBlock[] {
  const at = (head: NativeSpan[], lines: NativeText[] = []) => [card(row.id, row.depth, head, lines, d)]
  if (row.kind === 'subject')
    return at(
      [
        markSpan(row, d.now),
        span(row.name, row.id === d.selected ? 'strong' : null),
        ...(row.stall ? [span(`${STALL_GAP}${row.stall.text}`, 'muted')] : []),
        ...parentSpan(row, d),
      ],
      [
        ...(row.waitsOn ? [{ spans: [span(row.waitsOn, token('needsYou'))], max: STATUS_TEXT_LINES }] : []),
        ...(row.text ? [dim(row.text)] : []),
        ...(row.merged ? [dim(mergedLine(row.merged, () => true))] : []),
        ...(row.was ? [dim(`${WAS_PREFIX}${row.was}`)] : []),
      ],
    )
  if (row.kind === 'child') return at([markSpan(row, d.now), span(row.name, 'muted')])
  if (row.kind === 'fold') return at([markSpan({ ...row, isRunning: false }, d.now), span(row.text, 'muted')])
  if (row.kind === 'more') return at([span(row.text, 'muted')])
  if (row.kind === 'done-fold')
    return at([span(row.text, row.id === d.selected ? 'strong' : 'muted'), foldSpan(row.id, row.id, d)])
  if (row.kind === 'part')
    return [
      {
        kind: 'heading',
        id: row.id,
        depth: 0,
        head: [span(row.text, row.isTitle ? 'strong' : 'muted')],
        count: null,
        aside: null,
      },
      ...(row.description ? [{ kind: 'note' as const, text: dim(row.description) }] : []),
    ]
  const counts = row.counts.flatMap((c, n) => [
    ...(n > 0 ? [span(STALL_GAP, 'muted')] : []),
    span(c.mark, c.tone ? token(c.tone) : 'muted'),
    span(` ${c.text}`, 'muted'),
  ])

  return [{ kind: 'note', text: { spans: counts } }]
}

/** The goal's card, made on its first part: its heading, or on the empty page its New button or field. */
function goalCard(out: NativeBlock[], d: PageDraw): NativeRow {
  const last = out.at(-1)
  if (last?.kind === 'row' && last.id === GOAL_KEYS_ID) return last
  const goal = card(GOAL_KEYS_ID, 0, [], [], d)
  out.push(goal)

  return goal
}

/**
 * The goal's parts: its heading and text as one card, with the goal's buttons, the suggested goal's offer or the field
 * the person types a goal in; a met goal's milestones fold; each milestone a card; and Later as a heading. The path
 * between milestones draws as the gap between their cards.
 */
function goalBlocks(part: GoalPart, d: PageDraw, out: NativeBlock[]): void {
  const field = { hint: GOAL_FIELD.placeholder, text: d.ui.drafts[GOAL_KEYS_ID]?.text ?? '' }
  if (part.is === 'heading') {
    const { mark } = part
    const goal = goalCard(out, d)
    goal.head = [
      ...(mark ? [markSpan({ ...mark, isRunning: false }, d.now)] : []),
      span(part.text, mark ? token(mark.tone) : 'muted'),
    ]
  } else if (part.is === 'title') {
    const goal = goalCard(out, d)
    const g = part.suggestion === null ? part.goal : null
    if (part.isTyping) goal.field = field
    else if (part.suggestion) goal.lines.push(dim(suggestedGoalOffer(part.suggestion.text)))
    else goal.lines.push(g ? { spans: [span(g.text, 'strong')] } : dim(NO_GOAL_TEXT))
    if (g?.was) goal.lines.push(dim(`${WAS_PREFIX}${g.was}`))
    if (g?.now) goal.lines.push(dim(g.now))
    if (g?.awaiting) goal.lines.push(dim(g.awaiting))
  } else if (part.is === 'keys') goalCard(out, d)
  else if (part.is === 'suggestion') goalCard(out, d).lines.push(dim(suggestedGoalOffer(part.offer.text)))
  else if (part.is === 'field') goalCard(out, d).field = field
  else if (part.is === 'fold') {
    const { id, text } = part.fold
    out.push(card(id, 0, [span(text, id === d.selected ? 'strong' : 'muted'), foldSpan(id, id, d)], [], d))
  } else if (part.is === 'milestone') {
    const m = part.row
    const isBold = m.isChanged || m.id === d.selected
    const name = span(m.name, m.isMuted ? 'muted' : isBold ? 'strong' : null)
    const chevron = m.foldId === null ? parentSpan(m, d) : [foldSpan(m.id, m.foldId, d)]
    const lines =
      m.foldId === null ? [...(m.text ? [dim(m.text)] : []), ...(m.was ? [dim(`${WAS_PREFIX}${m.was}`)] : [])] : []
    out.push(card(m.id, 0, [markSpan({ ...m, isRunning: false }, d.now), name, ...chevron], lines, d))
  } else if (part.is === 'later')
    out.push({ kind: 'heading', id: 'later', depth: 0, head: [span(LATER_TEXT, 'muted')], count: null, aside: null })
}

/** The Status page's blocks, and the subjects they show, which count as seen. */
export function pageBlocksOf(
  entries: Entry[],
  screen: PanelScreen,
  ui: PanelUi,
  now: number,
): { blocks: NativeBlock[]; subjects: string[] } {
  const page = screen.view.statusPage
  const isUnfolded = (id: string) => ui.statusUnfolded.includes(id)
  const isCollapsed = collapsedIn(screen.view)
  const targets = new Map(statusKeyRows(page, isUnfolded, isCollapsed).map(t => [t.id, t.keys]))
  const selected =
    ui.typing === null ? (statusSelected(page, ui.selectedId, isUnfolded, isCollapsed)?.id ?? null) : null
  const d: PageDraw = { ui, now, selected, targets, isCollapsed }
  const blocks: NativeBlock[] = []
  const subjects: string[] = []
  for (const e of entries) {
    if (e.kind === 'goal') goalBlocks(e.part, d, blocks)
    else if (e.kind === 'page') {
      subjects.push(...seenSubjectIds(e.row))
      blocks.push(...statusBlocks(e.row, d))
    } else if (e.kind === 'note' && e.text !== '') blocks.push(noteBlock(e))
  }

  return { blocks, subjects }
}
