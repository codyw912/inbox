import { afterEach, beforeEach, expect, test } from 'bun:test'

import { createInbox } from '../src/host'
import { call, deps, endWorld, pi, record, spansText, startWorld, state, w } from './host-harness'
import type { DrawnNode } from './host-harness'
import { painted, press, tuiCtx, until } from './tui-harness'

beforeEach(startWorld)
afterEach(endWorld)

/** The click target of the first span node whose text has `label`, among the panel's line nodes. */
function targetOf(panel: DrawnNode, label: string): string {
  for (const line of panel.children())
    for (const span of line.children()) {
      const { actions } = span.props() as { actions?: { click?: string } }
      if (actions?.click && spansText(span).includes(label)) return actions.click
    }
  throw new Error(`No clickable span reads ${label}`)
}

test('in Tern, a click on a tab shows it and a click on a button presses it, and the text is the terminal text', async () => {
  createInbox(pi(), { ...deps(), isTern: true })
  const { ctx, components } = tuiCtx(100)
  await record({ kind: 'task', ask: 'Try the CLI by hand' }, ctx)
  await record({ kind: 'finding', title: 'The cache never expires', finding_kind: 'issue' }, ctx)
  const opened = w.commands.get('inbox').handler('full', ctx)
  await until(() => components.length > 0)
  const panel: DrawnNode = components[0]
  await until(() => painted(panel).includes('Try the CLI by hand'))
  expect(painted(panel)).not.toMatch(/\x1b/)
  // Tern draws one token per span, so the shown tab, inverse in a terminal, has to read as marked.
  const spans = panel
    .children()
    .flatMap(line => line.children())
    .flatMap(node => (node.props().spans ?? []) as { t: string; s?: string }[])
  expect(spans.find(s => s.t.includes('Asks'))?.s).toBe('mark')

  panel.handlers.onAction?.(targetOf(panel, 'Finds'))
  await until(() => painted(panel).includes('The cache never expires'))
  panel.handlers.onAction?.(targetOf(panel, 'Asks'))
  await until(() => painted(panel).includes('Try the CLI by hand'))
  panel.handlers.onAction?.(targetOf(panel, 'Done'))
  await until(() => state().ledger.closed.length > 0)
  expect(state().ledger.closed.map((c: { ask: string }) => c.ask)).toEqual(['Try the CLI by hand'])
  press(panel, 'escape')
  await opened
})

test('in a terminal, the panel paints rows that carry no click marks', async () => {
  createInbox(pi(), deps())
  const { ctx, components } = tuiCtx(100)
  await record({ kind: 'task', ask: 'Try the CLI by hand' }, ctx)
  const opened = w.commands.get('inbox').handler('full', ctx)
  await until(() => components.length > 0)
  const panel: DrawnNode = components[0]
  await until(() => painted(panel).includes('Try the CLI by hand'))
  expect(painted(panel)).not.toContain('\x1b]8;')
  press(panel, 'escape')
  await opened
})

test('in Tern, the band leads with the questions and an Answer button that opens review', async () => {
  createInbox(pi(), { ...deps(), isTern: true })
  const { ctx, widgets } = tuiCtx(100)
  const asked: unknown[] = []
  ctx.ui.askDialog = async (questions: unknown[]) => void asked.push(questions)
  await call('session_start', {}, ctx)
  const band: DrawnNode = (widgets[0]!.content as any)(
    { requestRender() {}, size: () => ({ columns: 100, rows: 40 }) },
    {},
  )
  await until(() => painted(band).includes('Nothing needed'))
  await record({ kind: 'question', ask: 'Pick a store?', options: ['SQLite', 'JSON'], rec: 'SQLite' }, ctx)
  await until(() => painted(band).includes('Pick a store?'))
  const [asks] = band.children()
  expect(asks!.props().role).toBe('inbox.band.asks')
  expect(asks!.children().map(c => c.props().text ?? spansText(c))).toEqual(['1 question', 'Pick a store?', 'Answer'])
  expect(painted(band)).not.toMatch(/\x1b/)
  asks!.handlers.onAction?.('click')
  await until(() => asked.length > 0)
  expect(asked).toHaveLength(1)
})
