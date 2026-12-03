import type { Panel } from './controller'
import type { DecisionSession, WriteTarget } from './decision-session'
import { answerView, clean } from './decision-view'
import { fit } from './panel-text'

type Signal<T> = { (): T; set(value: T): void; peek(): T }

/** The pi-tui calls the views use. `host.ts` passes omp's own, so this file imports no omp package. */
type Tui<Node> = {
  jsx(kind: string, props: Record<string, unknown>): Node
  signal<T>(value: T): Signal<T>
}

/** A key as omp decodes it: `id` names it (`enter`, `shift+tab`, `j`), and `text` is the printable text it types. */
type Key = { id: string; text?: string; kind: 'press' | 'repeat' | 'release' }

/** An edit omp's editor field asks for: `text` replaces `from` to `to`, the caret goes to `cursor`. */
type TextEdit = { from: number; to: number; text: string; cursor: number; len: number }

/** A counter a node reads while it draws, and the redraw that bumps it. */
function frames<Node>(tui: Tui<Node>) {
  const frame = tui.signal(0)
  return { frame, redraw: () => frame.set(frame.peek() + 1) }
}

/** The calls review makes on omp's `ctx.ui`, whose views are the nodes `Node` that `tui` builds. */
type ReviewUi<Node> = {
  custom<T>(
    factory: (ui: { size(): { columns: number } }, theme: unknown, keys: unknown, done: (result: T) => void) => Node,
    options: { signal: AbortSignal },
  ): Promise<T>
  notify(message: string, type: 'warning'): void
}

/**
 * Runs composer review until the person leaves it. Writing a reply swaps review for an editor field in the composer's
 * place, with what it answers shown above it, and review comes back once the field closes.
 */
export async function runReview<Node>(tui: Tui<Node>, ui: ReviewUi<Node>, review: DecisionSession) {
  if (review.open) return
  review.open = true
  review.notice = ''
  review.redraw()
  const { signal: aborted } = review.lifetime
  try {
    for (;;) {
      let stop = () => {}
      const target = await ui
        .custom<WriteTarget | null>(
          (host, _theme, _keys, done) => {
            const view = reviewNode(
              tui,
              review,
              () => host.size().columns,
              w => done(w ?? null),
            )
            stop = view.stop
            return view.node
          },
          { signal: aborted },
        )
        .finally(() => stop())
      if (!target || aborted.aborted) return
      const draft = 'question' in target ? review.drafts.get(target.question.id) : undefined
      const initial = draft?.kind === 'text' ? draft.value : ''
      review.writing = target
      review.notice = ''
      review.redraw()
      await ui
        .custom<null>(
          (_host, _theme, _keys, done) =>
            writeNode(
              tui,
              initial,
              text => review.keep(target, text, initial),
              () => done(null),
            ),
          { signal: aborted },
        )
        .finally(() => {
          review.writing = null
          review.redraw()
        })
    }
  } catch (error) {
    if (!aborted.aborted) ui.notify(error instanceof Error ? error.message : String(error), 'warning')
  } finally {
    review.open = false
    review.redraw()
  }
}

/**
 * The composer review as pi-tui nodes, which omp paints in a terminal and Tern draws natively. The root takes the keys,
 * and a click on a choice or action reaches it as an action. `stop` ends its redraws on the review's changes.
 */
function reviewNode<Node>(
  tui: Tui<Node>,
  review: DecisionSession,
  columns: () => number,
  done: (write?: WriteTarget) => void,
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
          spans: [{ t: ' '.repeat(line.indent ?? 0) + clean(line.text), s: line.tone }],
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
 * omp's editor field in the composer's place, holding the reply the person writes. It takes the keys, so omp edits
 * its text as it edits the prompt, and Tern draws it natively. Esc calls `keep`, which closes it once the reply is
 * kept; Ctrl+G calls `cancel`. Enter starts a new line, so a reply can hold several.
 */
function writeNode<Node>(tui: Tui<Node>, initial: string, keep: (text: string) => Promise<boolean>, close: () => void) {
  const text = tui.signal(initial)
  const cursor = tui.signal(initial.length)
  const undos: { text: string; cursor: number }[] = []
  let isKeeping = false
  const apply = (edit: TextEdit) => {
    const now = text.peek()
    if (edit.len !== now.length) return
    undos.push({ text: now, cursor: cursor.peek() })
    text.set(now.slice(0, edit.from) + edit.text + now.slice(edit.to))
    cursor.set(edit.cursor)
  }

  return tui.jsx('editor', {
    role: 'inbox.reply',
    text,
    cursor,
    placeholder: 'Write a reply',
    maxLines: 8,
    onEdit: apply,
    onUndo: () => {
      const last = undos.pop()
      if (!last) return
      text.set(last.text)
      cursor.set(last.cursor)
    },
    onKey: (key: Key) => {
      if (key.kind === 'release') return false
      if (key.id === 'ctrl+g') close()
      else if (key.id === 'escape') {
        if (isKeeping) return true
        isKeeping = true
        void keep(text.peek()).then(isKept => {
          isKeeping = false
          if (isKept) close()
        })
      } else if (key.id === 'enter') {
        const at = cursor.peek()
        apply({ from: at, to: at, text: '\n', cursor: at + 1, len: text.peek().length })
      } else return false
      return true
    },
  })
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
