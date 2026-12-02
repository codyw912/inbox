import type { Panel } from './controller'
import type { DecisionSession, Question } from './decision-session'
import { answerView, clean } from './decision-view'
import { fit } from './panel-text'

/**
 * Writes a reply to `q` in omp's reply editor. `edit` opens it with a text and resolves with what the person kept, or
 * undefined on Esc. A reply the review cannot stage, such as one over the length limit, opens the editor again with
 * the rejected text, while `q` is still the current question, so the person can correct it.
 */
export async function writeReply(
  review: DecisionSession,
  q: Question,
  edit: (prefill: string) => Promise<string | undefined>,
  warn: (note: string) => void,
) {
  const draft = review.drafts.get(q.id)
  const initial = draft?.kind === 'text' ? draft.value : ''
  let prefill = initial
  for (;;) {
    const value = await edit(prefill)
    if (value === undefined || value === initial || review.stage(q, 'text', value)) return
    if (review.lifetime.signal.aborted || q.revision !== review.current?.revision) return
    if (review.notice) warn(review.notice)
    prefill = value
  }
}

/** The pi-tui calls the views use. `host.ts` passes omp's own, so this file imports no omp package. */
type Tui<Node> = {
  jsx(kind: string, props: Record<string, unknown>): Node
  signal(value: number): { (): number; update(fn: (value: number) => number): void }
}

/** A key as omp decodes it: `id` names it (`enter`, `shift+tab`, `j`), and `text` is the printable text it types. */
type Key = { id: string; text?: string; kind: 'press' | 'repeat' | 'release' }

/** A counter a node reads while it draws, and the redraw that bumps it. */
function frames<Node>(tui: Tui<Node>) {
  const frame = tui.signal(0)
  return { frame, redraw: () => frame.update(n => n + 1) }
}

/**
 * The composer review as pi-tui nodes, which omp paints in a terminal and Tern draws natively. The root takes the keys,
 * and a click on a choice reaches it as an action. `stop` ends its redraws on the review's changes.
 */
export function reviewNode<Node>(
  tui: Tui<Node>,
  review: DecisionSession,
  columns: () => number,
  done: (write?: Question) => void,
) {
  const view = answerView(review, done)
  const { frame, redraw } = frames(tui)
  const node = tui.jsx('col', {
    role: 'inbox.questions',
    onKey: (key: Key) => {
      if (key.kind !== 'release') view.handleKey(key.id)
      redraw()
      return true
    },
    onAction: (act: string) => {
      view.act(act)
      redraw()
    },
    children: () => {
      frame()
      return view.lines(columns()).map(line =>
        tui.jsx('text', {
          key: line.action,
          spans: [{ t: clean(line.text), s: line.tone }],
          lines: line.lines ?? 1,
          wrap: line.lines ? 'word' : 'none',
          truncate: 'end',
          ...(line.action && { actions: { click: line.action } }),
        }),
      )
    },
  })

  return { node, stop: review.subscribe(redraw) }
}

/**
 * The `/inbox full` panel as a canvas root, which takes the keys with omp's key names, as the panel's `handleKey` reads
 * them. `open` builds the panel with the redraw it calls.
 */
export function panelNode<Node>(tui: Tui<Node>, open: (redraw: () => void) => Panel) {
  const { frame, redraw } = frames(tui)
  const panel = open(redraw)
  const input = (key: string, text: string) => {
    panel.handleInput(key, text)
    return true
  }
  const node = tui.jsx('canvas', {
    paint: (width: number) => {
      frame()
      return panel.render(width).map(line => fit(line, width))
    },
    onKey: (key: Key) => key.kind === 'release' || input(key.id, key.text ?? ''),
    onPaste: (paste: { text: string }) => input('', paste.text),
  })

  return { node, panel }
}
