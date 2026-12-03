import { expect, test } from 'bun:test'

import { fieldKey } from '../src/field-keys'
import type { FieldCaret } from '../src/field-keys'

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
