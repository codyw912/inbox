import { afterEach, expect, test } from 'bun:test'

import { ternEvent } from '../src/tern'
import type { TernEvent } from '../src/tern'
import { pressAct, ternView } from '../src/tern-view'
import type { TernNode } from '../src/tern-view'
import { THREE_SESSIONS, harness, settled } from './fixtures'

let stop = () => undefined as void
afterEach(() => stop())

function shown() {
  const h = harness('/state')
  stop = h.pane.stop
  h.show(THREE_SESSIONS())
  const send = (ev: TernEvent) => ternEvent(h.pane, h.screen(), ev)
  return { ...h, send, view: () => ternView(h.screen()) }
}

/** Every node of the tree, depth first. */
const nodes = (n: TernNode): TernNode[] => [n, ...(n.c ?? []).flatMap(nodes)]
const cardOf = (view: TernNode, rowId: string) => nodes(view).find(n => n.k === 'card' && n.p?.key === rowId)!
const buttonsOf = (card: TernNode) => nodes(card).filter(n => n.k === 'button')

test("only the selected row's card opens, its buttons in plan order with their keys; a click on another card's head selects it", () => {
  const h = shown()
  const web = cardOf(h.view(), 'omp:web/q2')
  expect([buttonsOf(web), web.p?.actions, web.p?.meta]).toEqual([[], { click: 'select:omp:web/q2' }, '→ Keep it · 1m'])
  const selected = buttonsOf(cardOf(h.view(), 'omp:api/q1'))
  expect(selected.map(b => b.p?.keys)).toEqual([['a'], ['b'], ['t'], ['e'], ['x']])
  h.send({ ev: 'action', act: 'select:omp:web/q2' })
  expect(buttonsOf(cardOf(h.view(), 'omp:web/q2')).map(b => [b.p?.text, b.p?.actions])).toEqual([
    ['Keep it (recommended)', { click: pressAct(0, 'omp:web/q2') }],
    ['Swap it', { click: pressAct(1, 'omp:web/q2') }],
    ['Reply', { click: pressAct(2, 'omp:web/q2') }],
    ['Explain', { click: pressAct(3, 'omp:web/q2') }],
    ['Dismiss', { click: pressAct(4, 'omp:web/q2') }],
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
  const fold = () => nodes(h.view()).find(n => n.k === 'section')!
  expect([fold().p?.collapsed, fold().c]).toEqual([true, []])
  h.send({ ev: 'toggle', id: 'main.fold', collapsed: false })
  expect(fold().p?.collapsed).toBe(false)
  h.send({ ev: 'action', act: 'select:omp:old/q3' })
  expect(buttonsOf(cardOf(fold(), 'omp:old/q3')).map(b => b.p?.text)).toEqual(['Dismiss', 'Open session'])
  await settled()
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
  const send = (ev: TernEvent) => ternEvent(h.pane, h.screen(), ev)
  const editor = () => nodes(ternView(h.screen())).find(n => n.k === 'editor')
  send({ ev: 'action', act: pressAct(2, 'omp:api/q1') })
  expect(editor()?.p).toMatchObject({ id: 'field', text: '', ghost: expect.any(String) })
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
