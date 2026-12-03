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

/** The panel's lines: a canvas's rows at `width`, or the text of Tern's line nodes, a row of them joined. */
export function painted(node: DrawnNode, width = 100): string {
  const { paint } = node.props()
  if (typeof paint === 'function') return paint(width).join('\n')
  return node.children().map(textOf).join('\n')
}

/** A Tern node's text: its spans, a button's label, or its children's text. */
function textOf(n: DrawnNode): string {
  const { spans, text } = n.props()
  if (spans) return spansText(n)
  return typeof text === 'string' ? text : n.children().map(textOf).join('')
}

/** The click target of the innermost node under `node` that reads `label` and that a click reaches. */
export function clickTarget(node: DrawnNode, label: string): string {
  const find = (n: DrawnNode): string | undefined => {
    for (const c of n.children()) {
      const found = find(c)
      if (found) return found
    }
    const { actions } = n.props() as { actions?: { click?: string } }
    return actions?.click && textOf(n).includes(label) ? actions.click : undefined
  }
  const target = find(node)
  if (!target) throw new Error(`No clickable node reads ${label}`)
  return target
}

/** Clicks the tab `id` on Tern's tab bar, which sends its id as a select. */
export function selectTab(node: DrawnNode, id: string) {
  const find = (n: DrawnNode): DrawnNode | undefined =>
    n.props().items ? n : n.children().reduce<DrawnNode | undefined>((hit, c) => hit ?? find(c), undefined)
  find(node)!.handlers.onSelect!(id)
}

/** A terminal session's context, `columns` wide, which records the widgets it sets and the views `custom` shows. */
export function tuiCtx(columns = 32) {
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
          const ui = { requestRender: () => renders.count++, size: () => ({ columns, rows: 40 }) }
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
