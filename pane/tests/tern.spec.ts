import { afterEach, expect, test } from 'bun:test'

import { ternEvent } from '../src/tern'
import type { TernEvent } from '../src/tern'
import { footerAct, pressAct, ternView } from '../src/tern-view'
import type { TernNode } from '../src/tern-view'
import { NOW, THREE_SESSIONS, envelope, harness, question, settled } from './fixtures'

let stop = () => undefined as void
afterEach(() => stop())

function shown() {
  const h = harness('/state')
  stop = h.pane.stop
  h.show(THREE_SESSIONS())
  const send = (ev: TernEvent) => ternEvent(h.pane, ev)
  return { ...h, send, view: () => ternView(h.screen()) }
}

/** Every node of the tree, depth first. */
const nodes = (n: TernNode): TernNode[] => [n, ...(n.c ?? []).flatMap(nodes)]
const cardOf = (view: TernNode, rowId: string) => nodes(view).find(n => n.k === 'card' && n.p?.key === rowId)!
const buttonsOf = (card: TernNode) => nodes(card).filter(n => n.k === 'button')
const footerOf = (view: TernNode) => nodes(view).find(n => n.k === 'row' && n.p?.key === 'footer')

test("only the selected row's card opens, its buttons in plan order with their keys; a click on another card's head selects it", () => {
  const h = shown()
  const web = cardOf(h.view(), 'omp:web/q2')
  expect([buttonsOf(web), web.p?.actions, web.p?.meta]).toEqual([[], { click: 'select:omp:web/q2' }, '→ Keep it · 1m'])
  const selected = buttonsOf(cardOf(h.view(), 'omp:api/q1'))
  expect(selected.map(b => b.p?.keys)).toEqual([['a'], ['b']])
  h.send({ ev: 'action', act: 'select:omp:web/q2' })
  expect(buttonsOf(cardOf(h.view(), 'omp:web/q2')).map(b => [b.p?.text, b.p?.actions])).toEqual([
    ['Keep it (recommended)', { click: pressAct(0, 'omp:web/q2') }],
    ['Swap it', { click: pressAct(1, 'omp:web/q2') }],
  ])
  expect(buttonsOf(footerOf(h.view())!).map(b => [b.p?.text, b.p?.keys, b.p?.actions])).toEqual([
    ['Reply', ['t'], { click: footerAct(0, 'omp:web/q2') }],
    ['Explain', ['e'], { click: footerAct(1, 'omp:web/q2') }],
    ['Dismiss', ['x'], { click: footerAct(2, 'omp:web/q2') }],
  ])
  expect(nodes(h.view()).find(n => n.k === 'text' && JSON.stringify(n.p?.spans).includes('web · main'))).toBeDefined()
})

test('a click presses that row and button at once, and the ended sessions fold as a section', async () => {
  const h = shown()
  h.send({ ev: 'action', act: pressAct(1, 'omp:web/q2') })
  expect(h.screen().selected).toBe('omp:web/q2')
  const card = cardOf(h.view(), 'omp:web/q2')
  expect(nodes(card).some(n => JSON.stringify(n.p?.spans ?? '').includes('Sending…'))).toBe(true)
  expect(buttonsOf(card)[1]?.p?.disabled).toBe('Sending…')
  const ended = () => cardOf(h.view(), 'omp:old/q3')
  expect(ended()).toBeUndefined()
  h.send({ ev: 'action', act: 'fold:ended sessions' })
  h.send({ ev: 'action', act: 'select:omp:old/q3' })
  expect(buttonsOf(ended()).map(b => b.p?.text)).toEqual(['Open session'])
  expect(buttonsOf(footerOf(h.view())!).map(b => b.p?.text)).toEqual(['Dismiss'])
  await settled()
})

test('a footer click presses that action on the selected row at once, and one for a row no longer selected does nothing', async () => {
  const writes: string[] = []
  const h = harness('/state', {
    files: { write: async (_, t) => void writes.push(t), move: async () => undefined, remove: async () => undefined },
  })
  stop = h.pane.stop
  h.show(THREE_SESSIONS())
  ternEvent(h.pane, { ev: 'action', act: footerAct(1, 'omp:web/q2') })
  await settled()
  expect([h.screen().selected, writes]).toEqual(['omp:api/q1', []])
  ternEvent(h.pane, { ev: 'action', act: 'select:omp:web/q2' })
  ternEvent(h.pane, { ev: 'action', act: footerAct(1, 'omp:web/q2') })
  const view = ternView(h.screen())
  expect(nodes(cardOf(view, 'omp:web/q2')).some(n => JSON.stringify(n.p?.spans ?? '').includes('Sending…'))).toBe(true)
  expect(buttonsOf(footerOf(view)!)[1]?.p).toMatchObject({ text: 'Explain', disabled: 'Sending…' })
  await settled()
  expect(writes.map(w => JSON.parse(w).press)).toEqual([{ action: 'explain', id: 'q2' }])
})

test('the reply field is an editor whose clicks, keys and selection edit the reply that is sent', () => {
  const sent: string[] = []
  const h = harness('/state', {
    files: {
      write: async (_path, text) => void sent.push(text),
      move: async () => undefined,
      remove: async () => undefined,
    },
  })
  stop = h.pane.stop
  h.show(THREE_SESSIONS())
  const send = (ev: TernEvent) => ternEvent(h.pane, ev)
  const editor = () => nodes(ternView(h.screen())).find(n => n.k === 'editor')
  send({ ev: 'action', act: footerAct(0, 'omp:api/q1') })
  expect(editor()?.p).toMatchObject({ id: 'field', text: '', ghost: expect.any(String) })
  expect(footerOf(ternView(h.screen()))).toBeUndefined()
  for (const c of 'Use JSON now') send({ ev: 'key', key: { name: c === ' ' ? 'space' : c.toLowerCase(), text: c } })
  send({ ev: 'edit', id: 'main.field', from: 8, to: 8, text: '', cursor: 8, len: 12 })
  for (const c of ' files') send({ ev: 'key', key: { name: c === ' ' ? 'space' : c, text: c } })
  for (let n = 0; n < 5; n++) send({ ev: 'key', key: { name: 'left', shift: true } })
  expect(editor()?.p).toMatchObject({ text: 'Use JSON files now', cursor: 9, anchor: 14 })
  expect(editor()?.p?.ghost).toBeUndefined()
  send({ ev: 'key', key: { name: 'd', text: 'd' } })
  send({ ev: 'key', key: { name: 'w', text: 'w', meta: true } })
  send({ ev: 'action', act: 'send' })
  expect(editor()).toBeUndefined()
  expect(sent.join('')).toContain('"text":"Use JSON d now"')
})

test("a session's findings wait in a fold under its questions, which a click opens", () => {
  const h = harness('/state')
  stop = h.pane.stop
  const e = envelope('api', [question('q1', 'Ship the API today?')], '/w/api')
  const finding = {
    id: 'f1',
    kind: 'issue' as const,
    title: 'The cache never expires',
    detail: 'Entries live forever.',
    path: null,
    at: NOW - 30_000,
  }
  h.show([{ ...e, session: { ...e.session, ledger: { ...e.session.ledger, findings: [finding] } } }])
  const view = () => ternView(h.screen())
  const fold = () => nodes(view()).find(n => (n.p?.actions as { click?: string })?.click === 'fold:findings:omp:api')
  expect(h.screen().selected).toBe('omp:api/q1')
  expect([cardOf(view(), 'omp:api/f1'), JSON.stringify(fold()?.c)]).toEqual([
    undefined,
    expect.stringContaining('Findings (1)'),
  ])
  ternEvent(h.pane, { ev: 'action', act: 'fold:findings:omp:api' })
  expect(cardOf(view(), 'omp:api/f1')).toBeDefined()
})

test('a click on a fold selects it, so Enter next shuts the fold; the draft left behind comes back with its row', async () => {
  const writes: string[] = []
  const h = harness('/state', {
    files: { write: async (_, t) => void writes.push(t), move: async () => undefined, remove: async () => undefined },
  })
  stop = h.pane.stop
  h.show(THREE_SESSIONS())
  expect(h.screen().selected).toBe('omp:api/q1')
  h.keys('t', 'N', 'o')
  ternEvent(h.pane, { ev: 'action', act: 'fold:ended sessions' })
  expect([h.screen().selected, h.screen().field]).toEqual(['ended sessions', null])
  h.keys('enter')
  await settled()
  expect([writes, h.screen().lines.some(l => l.is === 'fold' && l.isOpen)]).toEqual([[], false])
  ternEvent(h.pane, { ev: 'action', act: 'select:omp:api/q1' })
  expect([h.screen().field?.text, writes]).toEqual(['No', []])
  ternEvent(h.pane, { ev: 'action', act: 'fold:ended sessions' })
  h.keys('up', 'k')
  expect([h.screen().selected, h.screen().field?.text, writes]).toEqual(['omp:api/q1', 'No', []])
})
