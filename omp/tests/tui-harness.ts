import { makeCtx, spansText } from './host-harness'
import type { DrawnNode } from './host-harness'

export const theme = {
  dark: true,
  bold: (s: string) => s,
  inverse: (s: string) => s,
  underline: (s: string) => s,
  fg: (_color: string, s: string) => s,
}

/** Presses keys on a pi-tui node, as omp names them. */
export function press(node: DrawnNode, ...ids: string[]) {
  for (const id of ids) node.handlers.onKey?.({ id, kind: 'press', raw: id, ...(id.length === 1 ? { text: id } : {}) })
}

/** The text of the review's lines. */
export const shownText = (node: DrawnNode): string => node.children().map(spansText).join(' ')

/** The rows a canvas node paints at `width`. */
export function painted(node: DrawnNode, width: number): string {
  const { paint } = node.props()
  return typeof paint === 'function' ? paint(width).join('\n') : ''
}

/** Replaces all the text of an editor node, as omp's field asks when the person types. */
export function typeInto(editor: DrawnNode, text: string) {
  const before = String(editor.props().text ?? '')
  editor.handlers.onEdit?.({ type: 'edit', from: 0, to: before.length, text, cursor: text.length, len: before.length })
}

/** A terminal session's context, which records the widgets it sets and the views `custom` shows. */
export function tuiCtx() {
  const widgets: { key: string; content: unknown; options: unknown }[] = []
  const components: any[] = []
  const renders = { count: 0 }
  const base = makeCtx() as any
  const ctx = {
    ...base,
    mode: 'tui',
    setInterval: () => 0,
    clearTimer: () => {},
    ui: {
      ...base.ui,
      setWidget: (key: string, content: unknown, options: unknown) => widgets.push({ key, content, options }),
      custom: (factory: any) =>
        new Promise(resolve => {
          const ui = { requestRender: () => renders.count++, size: () => ({ columns: 32, rows: 40 }) }
          Promise.resolve(factory(ui, theme, {}, resolve)).then(component => components.push(component))
        }),
    },
  }

  return { ctx, widgets, components, renders }
}

export const tick = () => new Promise(resolve => setTimeout(resolve, 5))
export const until = async (isReady: () => boolean) => {
  for (let n = 0; n < 400 && !isReady(); n++) await tick()
}
