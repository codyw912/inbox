import type { Panel } from './controller'
import type { DecisionSession } from './decision-session'
import { answersOf, askOf, waitingCounts } from './decision-view'
import type { AskAnswer, AskQuestion } from './decision-view'
import { clickSpans, fit } from './panel-text'
import { lineSpans } from './panel-spans'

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

/**
 * The `/inbox full` panel under a root that takes the keys with omp's key names, as the panel's `handleKey` reads them.
 * `open` builds the panel with the redraw it calls. A terminal paints its lines as a canvas. In Tern each line is a
 * text node of styled spans, which Tern draws natively, and a line with marked spans is a row of them, so a click on
 * a tab, a row's title or a button reaches the panel.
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
  const node = tui.jsx('col', {
    ...keys,
    role: 'inbox.panel',
    onAction: (target: string) => {
      panel.click(target)
      redraw()
    },
    children: () => {
      frame()
      const width = ternColumns(columns())
      return ternLines(tui, panel.render(width), width)
    },
  })

  return { node, panel }
}
