import { afterEach, beforeEach, expect, test } from 'bun:test'

import { createInbox } from '../src/host'
import { call, deps, endWorld, pi, record, spansText, startWorld, state, w } from './host-harness'
import type { DrawnNode } from './host-harness'
import { clickTarget, painted, press, selectTab, tick, tuiCtx, until } from './tui-harness'

beforeEach(startWorld)
afterEach(endWorld)

test('in Tern, the panel draws native tabs, a click on a tab shows it, and a click on a button presses it', async () => {
  createInbox(pi(), { ...deps(), isTern: true })
  const { ctx, components } = tuiCtx(100)
  await record({ kind: 'task', ask: 'Try the CLI by hand' }, ctx)
  await record({ kind: 'finding', title: 'The cache never expires', finding_kind: 'issue' }, ctx)
  const opened = w.commands.get('inbox').handler('', ctx)
  await until(() => components.length > 0)
  const panel: DrawnNode = components[0]
  await until(() => painted(panel).includes('Try the CLI by hand'))
  expect(painted(panel)).not.toMatch(/\x1b/)
  // The panel wears the composer's surface, so the transcript scrolled under it does not show through.
  expect(panel.props().role).toBe('omp.editor.inbox')
  const [bar] = panel.children()[0]!.children()[0]!.children()
  expect(bar!.children()[0]!.props().active).toBe('needsYou')

  selectTab(panel, 'findings')
  await until(() => painted(panel).includes('The cache never expires'))
  selectTab(panel, 'needsYou')
  await until(() => painted(panel).includes('Try the CLI by hand'))
  panel.handlers.onAction?.(clickTarget(panel, 'Done'))
  await until(() => state().ledger.closed.length > 0)
  expect(state().ledger.closed.map((c: { ask: string }) => c.ask)).toEqual(['Try the CLI by hand'])
  panel.handlers.onAction?.(clickTarget(panel, 'Close'))
  await opened
})

test("in Tern, a long reply's label is cut beside its row's title, so the title keeps its width", async () => {
  createInbox(pi(), { ...deps(), isTern: true })
  const { ctx, components } = tuiCtx(100)
  await record({ kind: 'task', ask: 'Water the plants on the balcony before the weekend' }, ctx)
  const opened = w.commands.get('inbox').handler('', ctx)
  await until(() => components.length > 0)
  const panel: DrawnNode = components[0]
  await until(() => painted(panel).includes('Water the plants'))
  const reply = 'The ferns need less water than the basil, so give them half and check the soil after two days'
  press(panel, 't', ...reply.split(''), 'enter')
  const all = (n: DrawnNode): DrawnNode[] => [n, ...n.children().flatMap(all)]
  const head = () => all(panel).find(n => n.children().some(c => /repl(?:y|ied):/i.test(spansText(c))))
  await until(() => head() !== undefined)
  const [title, tail] = head()!.children()
  expect(spansText(title!)).toContain('Water the plants')
  expect(tail!.props()).toMatchObject({ wrap: 'none', truncate: 'end', shrink: 1, max: { w: '40ch' } })
  expect(tail!.props().title).toContain(reply)
  expect(title!.props().min).toEqual({ w: '24ch' })
  press(panel, 'escape')
  await opened
})

test('in a terminal, the panel paints rows that carry no click marks', async () => {
  createInbox(pi(), deps())
  const { ctx, components } = tuiCtx(100)
  await record({ kind: 'task', ask: 'Try the CLI by hand' }, ctx)
  const opened = w.commands.get('inbox').handler('', ctx)
  await until(() => components.length > 0)
  const panel: DrawnNode = components[0]
  await until(() => painted(panel).includes('Try the CLI by hand'))
  expect(painted(panel)).not.toContain('\x1b]8;')
  press(panel, 'escape')
  await opened
})

/** A Tern session whose panel timers are kept, so a test can run the one the settle window sets. */
function ternSession() {
  createInbox(pi(), { ...deps(), isTern: true })
  const { ctx, widgets, components } = tuiCtx(100)
  const timers: { fn: () => void; ms: number; isStopped: boolean }[] = []
  ctx.setInterval = (fn: () => void, ms: number) => timers.push({ fn, ms, isStopped: false }) - 1
  ctx.clearTimer = (handle: number) => void (timers[handle]!.isStopped = true)
  /** Opens the panel with Ctrl+Alt+I. `closing.isClosed` turns true once the panel closes. */
  const open = async () => {
    const at = components.length
    const closing = { isClosed: false }
    void w.commands
      .get('ctrl+alt+i')
      .handler(ctx)
      .then(() => (closing.isClosed = true))
    await until(() => components.length > at)
    const panel: DrawnNode = components[at]
    const body = () => panel.children()[0]?.children()[0]
    await until(() => (body()?.children().length ?? 0) > 0)

    return { panel, closing, tab: () => body()!.children()[0]!.children()[0]!.props().active }
  }
  /** Runs the live timers that wait the settle window, as if it passed. */
  const settleWindowPasses = () => {
    for (const t of timers.filter(t => t.ms === deps().settleWindowMs && !t.isStopped)) t.fn()
  }

  return { ctx, widgets, open, settleWindowPasses }
}

test('in Tern, the band draws nothing while nothing waits, then the counts and an Open button that opens the panel on Asks', async () => {
  const { ctx, widgets, open } = ternSession()
  await call('session_start', {}, ctx)
  const band: DrawnNode = (widgets[0]!.content as any)(
    { requestRender() {}, size: () => ({ columns: 100, rows: 40 }) },
    {},
  )
  await tick()
  expect(band.children()).toEqual([])
  await record({ kind: 'question', ask: 'Pick a store?', options: ['SQLite', 'JSON'], rec: 'SQLite' }, ctx)
  await until(() => painted(band).includes('Asks 1'))
  const [line] = band.children()
  expect(line!.props().role).toBe('inbox.band.open')
  expect(line!.children().map(c => c.props().text ?? spansText(c).trim())).toEqual(['Asks 1', 'Open'])
  expect(painted(band)).not.toMatch(/\x1b/)
  const { panel, tab } = await open()
  expect(tab()).toBe('needsYou')
  panel.handlers.onAction?.(clickTarget(panel, 'Close'))
})

test('Ctrl+Alt+I opens the panel on the first tab with something waiting, else on the Status', async () => {
  const { ctx, open } = ternSession()
  const empty = await open()
  expect(empty.tab()).toBe('overview')
  empty.panel.handlers.onAction?.(clickTarget(empty.panel, 'Close'))
  await record({ kind: 'finding', title: 'The cache never expires', detail: 'It keeps every entry.' }, ctx)
  const found = await open()
  expect(found.tab()).toBe('findings')
  found.panel.handlers.onAction?.(clickTarget(found.panel, 'Close'))
})

test('a panel opened on waiting asks closes itself once the settle window after the last answer passes', async () => {
  const { ctx, open, settleWindowPasses } = ternSession()
  await record({ kind: 'task', ask: 'Try the CLI by hand' }, ctx)
  await record({ kind: 'finding', title: 'The cache never expires', detail: 'It keeps every entry.' }, ctx)
  const { panel, closing } = await open()
  await until(() => painted(panel).includes('Try the CLI by hand'))
  panel.handlers.onAction?.(clickTarget(panel, 'Done'))
  await until(() => state().ledger.closed.length > 0)
  await tick()
  expect(closing.isClosed).toBe(false)
  settleWindowPasses()
  await until(() => closing.isClosed)
  expect(closing.isClosed).toBe(true)
})

test('a panel opened on waiting asks stays open after the last answer once the person turned to another tab', async () => {
  const { ctx, open, settleWindowPasses } = ternSession()
  await record({ kind: 'task', ask: 'Try the CLI by hand' }, ctx)
  await record({ kind: 'finding', title: 'The cache never expires', detail: 'It keeps every entry.' }, ctx)
  const { panel, closing } = await open()
  selectTab(panel, 'findings')
  await until(() => painted(panel).includes('The cache never expires'))
  selectTab(panel, 'needsYou')
  await until(() => painted(panel).includes('Try the CLI by hand'))
  panel.handlers.onAction?.(clickTarget(panel, 'Done'))
  await until(() => state().ledger.closed.length > 0)
  await tick()
  settleWindowPasses()
  await tick()
  expect(closing.isClosed).toBe(false)
  panel.handlers.onAction?.(clickTarget(panel, 'Close'))
  await until(() => closing.isClosed)
})
