import { expect, test } from 'bun:test'

import { fieldKey } from '../src/field-keys'
import type { FieldCaret } from '../src/field-keys'
import type { Panel } from '../src/controller'
import { panelNode } from '../src/host-views'

/** `text` with its caret at the end after each key in turn, a key's typed text after a colon ("t:abc"). */
function typed(text: string, keys: string[]): FieldCaret {
  let field: FieldCaret = { text, cursor: text.length, anchor: null }
  for (const k of keys) {
    const [key, chars] = k.startsWith('t:') ? ['', k.slice(2)] : [k, undefined]
    field = fieldKey(field, key, chars) ?? field
  }
  return field
}

test('typing after Left lands at the caret, not at the end', () => {
  expect(typed('', ['t:abc', 'left', 'left', 't:X']).text).toBe('aXbc')
})

test('a Shift selection is replaced by what is typed, and Backspace deletes it', () => {
  const left = Array<string>(7).fill('left')
  const select = Array<string>(4).fill('shift+left')
  expect(typed('Bring it back slowly', [...left, ...select, 't:forward']).text).toBe('Bring it forward slowly')
  expect(typed('Bring it back slowly', [...left, ...select, 'backspace']).text).toBe('Bring it  slowly')
})

test('Backspace and Delete remove the character before and after the caret, and Home and End move it', () => {
  expect(typed('abc', ['left', 'backspace']).text).toBe('ac')
  expect(typed('abc', ['home', 'delete']).text).toBe('bc')
  expect(typed('abc', ['home', 'end', 't:d']).text).toBe('abcd')
})

test('a key that does not edit leaves the field to the panel', () => {
  expect(fieldKey({ text: 'a', cursor: 1, anchor: null }, 'tab', undefined)).toBeNull()
})

test('in Tern every key reaches the root, which edits the field once at the caret a click in the editor set', () => {
  type Node = { kind: string; props: Record<string, any> }
  const signal = <T>(value: T) => Object.assign(() => value, { set: (v: T) => void (value = v), peek: () => value })
  let draft = ''
  const panel = {
    draft: () => draft,
    edit: (text: string) => void (draft = text),
    handleInput: () => {},
  } as unknown as Panel
  const nodes: Node[] = []
  const jsx = (kind: string, props: Record<string, any>): Node => nodes[nodes.push({ kind, props }) - 1]!
  const { node } = panelNode(
    { jsx, signal, onCleanup: () => {} },
    true,
    () => 80,
    () => panel,
  )
  const editor = nodes.find(n => n.kind === 'editor')!
  expect(editor.props.onKey).toBeUndefined()
  const key = (id: string, text?: string) => node.props.onKey({ id, text, kind: 'press' })
  for (const ch of 'Bring it back slowly') key(ch, ch)
  // A click in the editor's text moves its caret to just after "back".
  editor.props.onEdit({ from: 20, to: 20, text: '', cursor: 13, len: 20 })
  for (let n = 0; n < 4; n++) key('shift+left')
  key('', 'forward')
  expect(draft).toBe('Bring it forward slowly')
})
