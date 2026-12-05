import type { ActionEmphasis } from '../../hooks/rows'
import { ENDED_FOLD } from './screen'
import type { PaneButton, PaneLine, PaneScreen, RowType, Tone } from './screen'

/**
 * The screen as Tern's view nodes, the `{k, p, c}` trees a plugin block's `view` returns, which the plugin's host half
 * draws as they come. Each row is a card with every button it has, the selected row's with their keys; each session is
 * headed by its label and host; the ended sessions sit in one section that folds; the open reply field is an editor.
 */

export type TernNode = { k: string; p?: Record<string, unknown>; c?: TernNode[] }

type Span = { t: string; s?: string }

/** The editor's id: Tern reports its focus and edits as `main.field`. */
const FIELD_ID = 'field'
/** What starts a fold's click action, before the fold's id: the click opens or shuts it. */
export const FOLD_ACT = 'fold:'
/** What starts a closed row card's click action, before the row's id: the click selects that row. */
export const SELECT_ACT = 'select:'

const ROW_KIND: Record<RowType, string> = { question: 'Question', task: 'Task', finding: 'Finding' }
const TONE: Record<Tone, string> = { muted: 'muted', good: 'success', bad: 'error' }
const VARIANT: Record<ActionEmphasis, string> = { primary: 'primary', normal: 'default', quiet: 'quiet' }

const span = (t: string, s?: string): Span => (s ? { t, s } : { t })
const text = (...spans: Span[]): TernNode => ({ k: 'text', p: { spans } })
const node = (k: string, p: Record<string, unknown>, c?: TernNode[]): TernNode => (c ? { k, p, c } : { k, p })

/** What a click on button `index` of row `rowId` sends, which `ternEvent` reads back. */
export const pressAct = (index: number, rowId: string) => `press:${index}:${rowId}`
/** What a click on footer action `index` of the selected row `rowId` sends. */
export const footerAct = (index: number, rowId: string) => `footer:${index}:${rowId}`

function button(b: PaneButton, index: number, click: string, isPicked: boolean): TernNode {
  return node('button', {
    key: `b${index}`,
    text: b.label,
    size: 'sm',
    variant: VARIANT[b.emphasis],
    ...(b.hotkey && { keys: [b.hotkey] }),
    ...(isPicked && { on: true }),
    ...(b.isOut && { disabled: 'Sending…' }),
    actions: { click },
  })
}

/** The reply field: its editor, with the hint as its ghost only while it is empty, then Send and Cancel. */
function field(f: { text: string; cursor: number; anchor: number; hint: string }): TernNode[] {
  const editor = node('editor', {
    key: FIELD_ID,
    id: FIELD_ID,
    text: f.text,
    cursor: f.cursor,
    anchor: f.anchor,
    maxLines: 6,
    ...(f.text === '' && { ghost: f.hint }),
  })
  const send = node('button', {
    key: 'send',
    text: 'Send',
    size: 'sm',
    variant: 'primary',
    keys: ['Enter'],
    actions: { click: 'send' },
  })
  const cancel = node('button', {
    key: 'cancel',
    text: 'Cancel',
    size: 'sm',
    variant: 'quiet',
    keys: ['Esc'],
    actions: { click: 'cancel' },
  })

  return [editor, node('row', { key: 'field-buttons', gap: 'sm' }, [send, cancel])]
}

/** How many characters of why a row was asked show until the person opens the rest. */
const WHY_CHARS = 320

const line = (key: string, ...spans: Span[]) => node('text', { key, spans })

function rowBody(l: Extract<PaneLine, { is: 'row' }>): TernNode[] {
  const b = l.body
  if (!b) return []
  const why = b.why
  const isClamped = !!why && !why.isOpen && why.text.length > WHY_CHARS
  const whyText = why && isClamped ? `${why.text.slice(0, why.text.lastIndexOf(' ', WHY_CHARS))}…` : why?.text
  const more = node('button', {
    key: 'more',
    text: why?.isOpen ? 'Less' : 'More',
    size: 'sm',
    variant: 'quiet',
    keys: ['space'],
    actions: { click: `more:${l.id}` },
  })
  const options = b.options.map((o, i) =>
    line(
      `o${i}`,
      span(`${o.isRec ? '★' : '•'} ${o.label}`, o.isRec ? 'strong' : undefined),
      ...(o.note ? [span(` — ${o.note}`, 'muted')] : []),
      ...(o.reason ? [span(` · Recommended: ${o.reason}`, 'muted')] : []),
    ),
  )

  return [
    ...(why && whyText ? [line('why', span(why.isQuoted ? `“${whyText}”` : whyText, 'muted'))] : []),
    ...(why && (isClamped || why.isOpen) && why.text.length > WHY_CHARS ? [more] : []),
    ...(b.detail ? [line('detail', span(b.detail, 'muted'))] : []),
    ...(options.length > 0 ? [node('col', { key: 'options', gap: 'xs' }, options)] : []),
    ...(b.earlier
      ? [
          line(
            'earlier',
            span(b.earlier.lead, 'muted'),
            span(b.earlier.answer, 'strong'),
            span(b.earlier.rest, 'muted'),
          ),
        ]
      : []),
    ...(b.holdsUp ? [line('holds-up', span(b.holdsUp, 'muted'))] : []),
  ]
}

/** A row's card: one line until it is selected, then its body, buttons and reply field. A click on its head selects it. */
function rowCard(l: Extract<PaneLine, { is: 'row' }>): TernNode {
  const status = l.status ? [node('text', { key: 'status', spans: [span(l.status.text, TONE[l.status.tone])] })] : []
  const meta = [l.rec ? `→ ${l.rec}` : ROW_KIND[l.type], l.age].filter(Boolean).join(' · ')
  // A collapsible card opens on a click by itself, without telling the block, so the closed card is a plain one whose
  // click asks the program to select the row, which then sends it open with its body.
  if (!l.isSelected)
    return node('card', {
      key: l.id,
      head: [span(l.title)],
      meta,
      title: 'Open',
      actions: { click: `${SELECT_ACT}${l.id}` },
    })
  const body: TernNode[] = [
    ...rowBody(l),
    ...status,
    node(
      'row',
      { key: 'buttons', gap: 'sm', wrap: true },
      l.buttons.map((b, i) => button(b, i, pressAct(i, l.id), i === l.picked)),
    ),
    ...(l.field ? field(l.field) : []),
  ]

  return node('card', { key: l.id, head: [span(l.title, 'strong')], meta, tone: 'accent' }, body)
}

function groupHead(l: Extract<PaneLine, { is: 'group' }>): TernNode {
  const count = l.count > 0 ? [span(`  ${l.count} waiting`, 'muted')] : []
  const head = line(`head:${l.id}`, span(l.label, 'strong'), span(`  ${l.host}`, 'muted'), ...count)
  return l.about
    ? node('col', { key: `heads:${l.id}`, gap: 'xs' }, [head, line(`about:${l.id}`, span(l.about, 'muted'))])
    : head
}

/**
 * A fold's line: its chevron and text, which a click opens or shuts. It is a plain row, not a collapsible section,
 * since a section opens on a click by itself without telling the block.
 */
function foldLine(l: Extract<PaneLine, { is: 'fold' }>): TernNode {
  return node(
    'row',
    {
      key: l.id,
      gap: 'xs',
      align: 'center',
      title: l.isOpen ? 'Close' : 'Open',
      actions: { click: `${FOLD_ACT}${l.id}` },
      ...(l.isSelected && { tone: 'accent' }),
    },
    [node('icon', { name: l.isOpen ? 'chev' : 'chev-r' }), text(span(l.text, l.isSelected ? 'strong' : 'muted'))],
  )
}

/**
 * The lines as nodes: each group's head, its cards and its findings' fold in a column of its own. The ended sessions'
 * fold starts a new top-level stretch, which their own groups follow.
 */
function linesOf(lines: readonly PaneLine[]): TernNode[] {
  const out: TernNode[] = []
  let group: TernNode[] | null = null
  for (const l of lines) {
    if (l.is === 'group') {
      group = [groupHead(l)]
      out.push(node('col', { key: l.id, gap: 'sm' }, group))
    } else if (l.is === 'row') (group ?? out).push(rowCard(l))
    else if (l.is === 'fold' && l.id === ENDED_FOLD) {
      group = null
      out.push(foldLine(l))
    } else if (l.is === 'fold') (group ?? out).push(foldLine(l))
    else out.push(node('text', { key: 'ended-note', spans: [span(l.text, 'muted')] }))
  }

  return out
}

/**
 * The screen as one column: the title and its count, then the running sessions, each with its findings folded, then
 * the ended ones under a fold, or the empty text when nothing waits.
 */
export function ternView(screen: PaneScreen): TernNode {
  const count =
    screen.count > 0 ? [node('badge', { key: 'count', text: `${screen.count} waiting`, tone: 'accent' })] : []
  const head = node('row', { key: 'title', gap: 'md' }, [text(span(screen.title, 'strong')), ...count])
  if (screen.empty)
    return node('col', { gap: 'md' }, [
      head,
      node('col', { key: 'empty', gap: 'xs' }, [
        text(span(screen.empty.title, 'strong')),
        text(span(screen.empty.hint, 'muted')),
      ]),
    ])

  const selected = screen.selected
  const footer =
    selected && screen.footer.length > 0
      ? [
          node(
            'row',
            { key: 'footer', gap: 'sm', wrap: true },
            screen.footer.map((b, i) => button(b, i, footerAct(i, selected), false)),
          ),
        ]
      : []

  return node('col', { gap: 'md' }, [head, ...linesOf(screen.lines), ...footer])
}
