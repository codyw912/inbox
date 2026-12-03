// The keys that edit the open reply or goal field at its caret while Tern's editor does not hold the keys, as before
// the person clicks into it: the caret moves, Shift extends a selection, and typing or Backspace replaces it.

/** A field's text, its caret, and where a Shift selection started, or null without one. */
export type FieldCaret = { text: string; cursor: number; anchor: number | null }

/** `field` after `key`, `typed` the printable text the key types, or null for a key that does not edit a field. */
export function fieldKey(field: FieldCaret, key: string, typed: string | undefined): FieldCaret | null {
  const { text, cursor, anchor } = field
  const isShift = key.startsWith('shift+')
  const move = isShift ? key.slice('shift+'.length) : key
  const to =
    move === 'left'
      ? cursor - 1
      : move === 'right'
        ? cursor + 1
        : move === 'home' || move === 'up'
          ? 0
          : move === 'end' || move === 'down'
            ? text.length
            : null
  if (to !== null) {
    const caret = Math.max(0, Math.min(text.length, to))
    if (!isShift && anchor !== null && anchor !== cursor && (move === 'left' || move === 'right'))
      return { text, cursor: move === 'left' ? Math.min(anchor, cursor) : Math.max(anchor, cursor), anchor: null }
    const start = isShift ? (anchor ?? cursor) : null

    return { text, cursor: caret, anchor: start === caret ? null : start }
  }
  const [from, end] =
    anchor === null || anchor === cursor ? [cursor, cursor] : [Math.min(anchor, cursor), Math.max(anchor, cursor)]
  const replace = (a: number, b: number, insert: string): FieldCaret => ({
    text: text.slice(0, a) + insert + text.slice(b),
    cursor: a + insert.length,
    anchor: null,
  })
  if (key === 'backspace') return from < end ? replace(from, end, '') : replace(Math.max(0, cursor - 1), cursor, '')
  if (key === 'delete')
    return from < end ? replace(from, end, '') : replace(cursor, Math.min(text.length, cursor + 1), '')
  if (typed !== undefined && typed !== '') return replace(from, end, typed.replace(/[\r\n]+/g, ' '))

  return null
}
