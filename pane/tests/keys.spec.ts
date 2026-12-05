import { afterEach, expect, test } from 'bun:test'

import { fieldEdit, fieldKey } from '../src/field'
import type { Field } from '../src/field'
import { parseKeys } from '../src/input'
import { ENDED_FOLD } from '../src/screen'
import { backgroundOfColorFgBg, backgroundOfRgb } from '../src/theme'
import { THREE_SESSIONS, envelope, harness, question, settled, textOf } from './fixtures'

let stop = () => undefined as void
afterEach(() => stop())

function shown() {
  const h = harness('/state')
  stop = h.pane.stop
  h.show(THREE_SESSIONS())
  return h
}

test('j, k and the up and down arrows move the selection through the rows and the ended fold', () => {
  const h = shown()
  const selected = () => h.screen().selected
  expect(selected()).toBe('omp:api/q1')
  h.keys('j')
  expect(selected()).toBe('omp:web/q2')
  h.keys('down', 'down')
  expect(selected()).toBe(ENDED_FOLD)
  h.keys('k', 'up', 'up')
  expect(selected()).toBe('omp:api/q1')
})

test('the arrows pick a button, h and l too while no button has them, and Enter presses the picked one', () => {
  const h = shown()
  h.keys('right', 'l', 'h', 'right')
  expect(h.screen().picked).toBe(1)
  expect(h.screen().buttons[1]?.label).toBe('No')
  h.keys('enter')
  expect(h.screen().buttons[1]?.isOut).toBe(true)
})

test("a footer action's letter presses it on the selected row, and t opens the reply field", () => {
  const h = shown()
  h.keys('j', 'e')
  const row = h.screen().lines.find(l => l.is === 'row' && l.id === 'omp:web/q2')
  expect([row?.is === 'row' && row.status?.text, h.screen().footer[1]]).toEqual([
    'Sending…',
    expect.objectContaining({ label: 'Explain', isOut: true }),
  ])
  h.keys('t')
  expect(h.screen().field).toMatchObject({ rowId: 'omp:web/q2', text: '', hint: 'Your answer' })
})

test("a button's letter presses it, and the row reads its press at once", () => {
  const h = shown()
  h.keys('j', 'b')
  const row = h.screen().lines.find(l => l.is === 'row' && l.id === 'omp:web/q2')
  expect(row?.is === 'row' && row.status?.text).toBe('Sending…')
  expect(row?.is === 'row' && row.buttons.find(b => b.label === 'Swap it')?.isOut).toBe(true)
})

test('the reply field takes every key, Esc closes it, and q quits only once it is closed', () => {
  const h = shown()
  h.keys('t', 'q', 'j')
  expect(h.screen().field?.text).toBe('qj')
  expect(h.quits()).toBe(0)
  h.keys('escape')
  expect(h.screen().field).toBeNull()
  expect(h.screen().selected).toBe('omp:api/q1')
  h.keys('q')
  expect(h.quits()).toBe(1)
})

test('the reply field edits at its caret', () => {
  let f: Field = { rowId: 'r', text: '', cursor: 0, anchor: 0, hint: '' }
  const key = (name: string, more: Partial<Parameters<typeof fieldKey>[1]> = {}) =>
    (f = fieldKey(f, { name, ...more }) ?? f)
  key('paste', { text: 'helo world' })
  key('left', { alt: true })
  key('left', { alt: true })
  key('right')
  key('right')
  key('right')
  key('l', { text: 'l' })
  expect([f.text, f.cursor]).toEqual(['hello world', 4])
  key('end')
  key('w', { ctrl: true })
  expect([f.text, f.cursor]).toEqual(['hello ', 6])
  key('home')
  key('backspace')
  key('delete')
  expect([f.text, f.cursor]).toEqual(['ello ', 0])
  key('right', { shift: true })
  key('right', { shift: true })
  key('a', { text: 'A' })
  expect([f.text, f.cursor, f.anchor]).toEqual(['Alo ', 1, 1])
  expect(fieldKey(f, { name: 'enter' })).toBeNull()
  expect(fieldEdit(f, { from: 0, to: 0, text: 'h', cursor: 1, len: 4 })).toMatchObject({ text: 'hAlo ', cursor: 1 })
  expect(fieldEdit(f, { from: 0, to: 0, text: 'h', cursor: 1, len: 9 })).toBe(f)
})

test('the terminal keys read as their names, with modifiers, Ctrl letters and a paste as one piece', () => {
  expect(parseKeys('j\x1b[B\x1b[1;3D\x1bb\r\x7f\x17\x1b')).toEqual([
    { name: 'j', text: 'j' },
    { name: 'down', shift: false, alt: false, ctrl: false },
    { name: 'left', shift: false, alt: true, ctrl: false },
    { name: 'left', alt: true },
    { name: 'enter' },
    { name: 'backspace' },
    { name: 'w', ctrl: true },
    { name: 'escape' },
  ])
  expect(parseKeys('\x1b[200~a\r\nb\x1b[201~é')).toEqual([
    { name: 'paste', text: 'a\nb' },
    { name: 'é', text: 'é' },
  ])
})

test('the background reads from the OSC 11 answer, else COLORFGBG', () => {
  expect(backgroundOfRgb('\x1b]11;rgb:ffff/ffff/f0f0\x1b\\')).toBe('light')
  expect(backgroundOfRgb('\x1b]11;rgb:1e/1e/2e\x07')).toBe('dark')
  expect(backgroundOfRgb('\x1b[?62;c')).toBeNull()
  expect(backgroundOfColorFgBg('0;15')).toBe('light')
  expect(backgroundOfColorFgBg('15;default;0')).toBe('dark')
  expect(backgroundOfColorFgBg(undefined)).toBeNull()
})

test('Space shows the rest of the why and sends nothing, even on a row whose ninth choice has the key m', async () => {
  const writes: string[] = []
  const h = harness('/state', {
    files: {
      write: async (_, text) => void writes.push(text),
      move: async () => undefined,
      remove: async () => undefined,
    },
  })
  stop = h.pane.stop
  const options = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']
  const said = Array.from({ length: 40 }, (_, i) => `Line ${i} of what the agent said before it asked.`).join(' ')
  h.show([envelope('api', [{ ...question('q1', 'Which one?', options), said }], '/w/api')])
  h.keys('right', 'right', 'right', 'right', 'enter')
  expect(h.screen().buttons.find(b => b.label === 'Nine')?.hotkey).toBe('m')
  const clamped = () => textOf(h.screen()).some(l => l.includes('… Space more'))
  expect(clamped()).toBe(true)
  h.keys(' ')
  await settled()
  expect([clamped(), writes]).toEqual([false, []])
})
