import type { Panel } from './controller'
import type { DecisionSession } from './decision-session'
import { answersOf, askOf, waitingCounts } from './decision-view'
import type { AskAnswer, AskQuestion } from './decision-view'
import { clickSpans, fit } from './panel-text'
import { lineSpans } from './panel-spans'
import type { NativePanel } from './panel-native'
import type { NativeBlock, NativeButton, NativeRow, NativeText } from './panel-native-rows'

type Signal<T> = { (): T; set(value: T): void; peek(): T }

/** The pi-tui calls the views use. `host.ts` passes omp's own, so this file imports no omp package. */
type Tui<Node> = {
  jsx(kind: string, props: Record<string, unknown>): Node
  signal<T>(value: T): Signal<T>
  /** Runs `fn` when the node being built is dropped. */
  onCleanup(fn: () => void): void
}

/** A key as omp decodes it: `id` names it (`enter`, `shift+tab`, `j`), and `text` is the printable text it types. */
type Key = { id: string; text?: string; kind: 'press' | 'repeat' | 'release' }

/** A counter a node reads while it draws, and the redraw that bumps it. */
function frames<Node>(tui: Tui<Node>) {
  const frame = tui.signal(0)
  return { frame, redraw: () => frame.set(frame.peek() + 1) }
}

/** The calls review makes on omp's `ctx.ui`. */
type ReviewUi = {
  askDialog?(
    questions: AskQuestion[],
    options: { signal: AbortSignal },
  ): Promise<{ kind: 'submit'; results: AskAnswer[] } | { kind: 'chat' } | undefined>
  notify(message: string, type: 'info' | 'warning'): void
}

/**
 * Review in omp's own ask dialog, the card omp's ask tool shows: the open questions, then the tasks and findings. Once
 * the person answers the last one, or presses Submit, the card closes, review sends the replies and runs the presses,
 * and the composer has the keys again. Esc hands the keys to the composer and leaves the card, as the ask tool does.
 */
export async function runReview(ui: ReviewUi, review: DecisionSession) {
  if (review.open) return
  const asked = { questions: review.questions, rows: review.rows, others: review.others }
  const questions = askOf(asked)
  if (questions.length === 0) return ui.notify('Nothing waits on you. /inbox full shows the closed items.', 'info')
  if (!ui.askDialog) return ui.notify('This omp cannot show questions here. /inbox full shows them.', 'warning')
  review.open = true
  review.redraw()
  const { signal } = review.lifetime
  try {
    const result = await ui.askDialog(questions, { signal })
    if (result?.kind !== 'submit' || signal.aborted) return
    const said = await review.answer(answersOf(asked, result.results))
    if (said) ui.notify(said, 'info')
  } catch (error) {
    if (!signal.aborted) ui.notify(error instanceof Error ? error.message : String(error), 'warning')
  } finally {
    review.open = false
    review.redraw()
  }
}

/**
 * The cells of the column Tern draws the composer's place and its widgets in. Tern 0.9.30 sets it 32px narrower than
 * the window, and at most 720px, with 7.8125px cells, and a terminal cell is 8px, so it is about 4 cells narrower than
 * the terminal omp runs in, and at most 92. omp reports only the terminal's size, so the lines are drawn to fit this.
 */
const ternColumns = (columns: number) => Math.max(20, Math.min(columns - 4, 92))

/**
 * Lines drawn with `ternStyle`, as Tern text nodes of styled spans at `width`. A line with click marks is a row of
 * nodes, each marked span one a click reaches.
 */
function ternLines<Node>(tui: Tui<Node>, lines: string[], width: number): Node[] {
  const text = (line: string, target: string | null) =>
    tui.jsx('text', {
      spans: line ? lineSpans(line) : [{ t: ' ' }],
      wrap: 'none',
      shrink: 0,
      ...(target && { actions: { click: target } }),
    })
  return lines.map(line => {
    const spans = clickSpans(fit(line, width))
    return spans.some(s => s.target)
      ? tui.jsx('row', { children: spans.map(s => text(s.text, s.target)) })
      : text(spans.map(s => s.text).join(''), null)
  })
}

/**
 * The band in Tern: its lines as text nodes, which Tern draws natively. `open` builds the band's rows with the redraw
 * they call, and they are disposed when omp drops the widget. While anything waits here or in another session, the
 * band leads with it: how many, this session's first question, and an Answer button that opens review, as Ctrl+Alt+I
 * does.
 */
export function bandNode<Node>(
  tui: Tui<Node>,
  columns: () => number,
  open: (redraw: () => void) => { render(width: number, isSummaryDrawn: boolean): string[]; dispose(): void },
  review: DecisionSession | undefined,
  answer: () => void,
) {
  const { frame, redraw } = frames(tui)
  const band = open(redraw)
  tui.onCleanup(() => band.dispose())
  const summary = (r: DecisionSession) => {
    return tui.jsx('row', {
      role: 'inbox.band.asks',
      gap: 'sm',
      align: 'center',
      onAction: answer,
      children: [
        tui.jsx('text', { spans: [{ t: waitingCounts(r, Infinity).join(' · '), s: 'warning' }], shrink: 0 }),
        tui.jsx('text', {
          spans: [{ t: r.questions[0]?.ask ?? '', s: 'muted' }],
          wrap: 'none',
          truncate: 'end',
          grow: 1,
        }),
        tui.jsx('button', { text: 'Answer', keys: ['ctrl', 'alt', 'i'], variant: 'primary', size: 'sm', shrink: 0 }),
      ],
    })
  }
  return tui.jsx('col', {
    role: 'inbox.band',
    children: () => {
      frame()
      const width = ternColumns(columns())
      // omp draws the context meter over the line just above the composer, so the band ends with a blank one.
      const lines = ternLines(tui, [...band.render(width, false), ''], width)
      return review?.isWaiting && !review.open ? [summary(review), ...lines] : lines
    },
  })
}

/** A native button: the shared plan's label, its key as a keycap, and the click target `handleClick` reads. */
function buttonNode<Node>(tui: Tui<Node>, b: NativeButton, key: string): Node {
  return tui.jsx('button', {
    key,
    text: b.label,
    keys: b.keys,
    variant: b.variant,
    size: 'sm',
    shrink: 0,
    on: b.isFocused || undefined,
    disabled: b.isOut || undefined,
    title: b.title,
    actions: { click: b.target },
  })
}

const textNode = <Node>(tui: Tui<Node>, key: string | undefined, t: NativeText) =>
  tui.jsx('text', { key, spans: t.spans.length > 0 ? t.spans : [{ t: ' ' }], wrap: 'word', lines: t.max })

/**
 * A row as a card: its head and age, then while it is open its lines, its buttons in the plan's order, its reply
 * field and the status under its buttons. A row that is not selected draws bare, so the selected one stands out.
 */
function rowNode<Node>(tui: Tui<Node>, r: NativeRow): Node {
  const { jsx } = tui
  const head = jsx('row', {
    key: 'head',
    gap: 'sm',
    align: 'baseline',
    children: [
      jsx('text', { key: 'title', spans: r.head, wrap: 'word', grow: 1 }),
      ...(r.undo ? [buttonNode(tui, r.undo, 'undo')] : []),
      ...(r.age ? [jsx('text', { key: 'age', spans: [{ t: r.age, s: 'muted' }], shrink: 0 })] : []),
    ],
  })
  const field = r.field && [
    jsx('col', {
      key: 'field',
      role: 'inbox.panel.field',
      children: [
        jsx('text', { spans: [{ t: `${r.field.hint}:`, s: 'muted' }] }),
        jsx('text', { spans: [{ t: r.field.text }, { t: ' ', s: 'mark' }], wrap: 'word' }),
      ],
    }),
  ]
  const buttons = r.buttons.map((b, i) => buttonNode(tui, b, `b${i}`))

  return jsx('card', {
    key: r.id,
    motionKey: r.id,
    role: 'inbox.panel.row',
    selected: r.isSelected,
    variant: r.isSelected || r.tone ? undefined : 'bare',
    tone: r.tone ?? undefined,
    actions: r.target ? { click: r.target } : undefined,
    children: [
      head,
      ...r.lines.map((t, n) => textNode(tui, `l${n}`, t)),
      ...(buttons.length > 0 ? [jsx('row', { key: 'buttons', gap: 'xs', wrap: true, children: buttons })] : []),
      ...(field ?? []),
      ...(r.status ? [textNode(tui, 'status', { spans: r.status })] : []),
    ],
  })
}

function blockNode<Node>(tui: Tui<Node>, b: NativeBlock, width: number, click: (target: string) => void): Node {
  const { jsx } = tui
  if (b.kind === 'row') return rowNode(tui, b)
  if (b.kind === 'note') return textNode(tui, undefined, b.text)
  if (b.kind === 'lines') return jsx('col', { key: 'painted', children: ternLines(tui, b.lines, width) })
  if (b.kind === 'banner')
    return jsx('card', {
      tone: b.tone,
      role: 'inbox.panel.notice',
      children: [
        jsx('text', { spans: [{ t: b.lead, s: 'strong' }, ...(b.body ? [{ t: ` ${b.body}` }] : [])], wrap: 'word' }),
      ],
    })
  if (b.kind === 'key' || b.kind === 'legend')
    return jsx('row', {
      role: `inbox.panel.${b.kind}`,
      gap: 'sm',
      align: 'baseline',
      children: [
        jsx('text', {
          spans: b.kind === 'key' ? [{ t: b.keys, s: 'strong' }] : [b.mark],
          shrink: 0,
          min: { w: `${b.kind === 'key' ? b.column : 2}ch` },
        }),
        jsx('text', { spans: [{ t: b.kind === 'key' ? b.does : b.words, s: 'muted' }], wrap: 'word', grow: 1 }),
      ],
    })
  if (b.kind === 'heading')
    return jsx('row', {
      key: b.id,
      motionKey: b.id,
      role: 'inbox.panel.heading',
      gap: 'sm',
      align: 'center',
      children: [
        jsx('text', { key: 'head', spans: b.head, shrink: 0 }),
        ...(b.count ? [jsx('badge', { key: 'count', text: String(b.count) })] : []),
        jsx('spacer', { key: 'gap', grow: 1 }),
        ...(b.aside ? [jsx('text', { key: 'aside', spans: [{ t: b.aside, s: 'muted' }], shrink: 0 })] : []),
      ],
    })

  return jsx('section', {
    key: b.id,
    motionKey: b.id,
    role: 'inbox.panel.fold',
    head: b.isSelected ? [{ t: '❯ ', s: 'accent' }, ...b.head] : b.head,
    collapsible: true,
    collapsed: !b.isOpen,
    onToggle: () => click(b.target),
    children: b.isOpen ? b.children.map(c => blockNode(tui, c, width, click)) : [],
  })
}

/** The panel's description as Tern's own controls: the tabs and Close, the notices, the body, and the footer's keys. */
function nativeNodes<Node>(tui: Tui<Node>, view: NativePanel, width: number, click: (target: string) => void): Node[] {
  const { jsx } = tui
  const pick = (id: string) => {
    const tab = view.tabs.find(t => t.id === id)
    if (tab) click(tab.target)
  }
  const tabs = jsx('tabs', {
    key: 'tabs',
    items: view.tabs.map(t => ({
      id: t.id,
      label: t.count ? [{ t: `${t.label} ` }, { t: t.count, s: t.countTone ?? 'muted' }] : t.label,
    })),
    active: view.active,
    grow: 1,
    onSelect: pick,
    onActivate: pick,
  })
  const hints = view.hints.map((h, n) =>
    jsx('row', {
      key: `hint${n}`,
      gap: 'xs',
      align: 'center',
      shrink: 0,
      children: [jsx('kbd', { keys: h.keys }), jsx('text', { spans: [{ t: h.label, s: 'muted' }] })],
    }),
  )

  return [
    jsx('row', {
      key: 'bar',
      align: 'center',
      gap: 'sm',
      children: [tabs, ...(view.close ? [buttonNode(tui, view.close, 'close')] : [])],
    }),
    ...view.banners.map((b, n) =>
      jsx('card', {
        key: `banner${n}`,
        tone: b.tone,
        role: 'inbox.panel.notice',
        children: [
          jsx('text', { spans: [{ t: b.lead, s: 'strong' }, ...(b.body ? [{ t: ` ${b.body}` }] : [])], wrap: 'word' }),
        ],
      }),
    ),
    jsx('col', {
      key: 'body',
      role: 'inbox.panel.body',
      gap: 'xs',
      transition: 'layout',
      children: view.body.map(b => blockNode(tui, b, width, click)),
    }),
    jsx('row', {
      key: 'footer',
      role: 'inbox.panel.footer',
      gap: 'md',
      align: 'center',
      wrap: true,
      children: [
        ...hints,
        jsx('spacer', { key: 'gap', grow: 1 }),
        jsx('text', { key: 'model', spans: [{ t: view.model, s: 'muted' }], truncate: 'end' }),
      ],
    }),
  ]
}

/**
 * The `/inbox full` panel under a root that takes the keys with omp's key names, as the panel's `handleKey` reads them.
 * `open` builds the panel with the redraw it calls. A terminal paints its lines as a canvas. Tern draws the panel's
 * description as its own controls: native tabs, rows as cards with Tern buttons, folds as sections, and the footer's
 * keys as keycaps. Each click reaches the target `handleClick` reads, so a click does what the key does. The tabs that
 * do not draw natively yet draw their painted lines as text nodes of styled spans, a marked span a click reaches.
 */
export function panelNode<Node>(
  tui: Tui<Node>,
  isTern: boolean,
  columns: () => number,
  open: (redraw: () => void) => Panel,
) {
  const { frame, redraw } = frames(tui)
  const panel = open(redraw)
  const input = (key: string, text: string) => {
    panel.handleInput(key, text)
    return true
  }
  const keys = {
    onKey: (key: Key) => key.kind === 'release' || input(key.id, key.text ?? ''),
    onPaste: (paste: { text: string }) => input('', paste.text),
  }
  if (!isTern) {
    const node = tui.jsx('canvas', {
      ...keys,
      paint: (width: number) => {
        frame()
        return panel.render(width).map(line => fit(line, width))
      },
    })
    return { node, panel }
  }
  const click = (target: string) => {
    panel.click(target)
    redraw()
  }
  const node = tui.jsx('col', {
    ...keys,
    role: 'inbox.panel',
    gap: 'sm',
    onAction: click,
    children: () => {
      frame()
      const width = ternColumns(columns())
      const view = panel.describe(width)
      return view ? nativeNodes(tui, view, width, click) : ternLines(tui, panel.render(width), width)
    },
  })

  return { node, panel }
}
