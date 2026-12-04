/** The reply field's text and its caret, as a count of UTF-16 units before it. */
export type Field = { rowId: string; text: string; cursor: number; hint: string }

/** A key as both front ends report it: a named key, or the text a key types. */
export type PaneKey = {
  name: string
  text?: string
  ctrl?: boolean
  alt?: boolean
  shift?: boolean
}

const clamp = (n: number, text: string) => Math.max(0, Math.min(text.length, n))

/** Where the word before `at` starts, past any spaces before it. */
function wordStart(text: string, at: number): number {
  let n = at
  while (n > 0 && /\s/.test(text[n - 1]!)) n--
  while (n > 0 && !/\s/.test(text[n - 1]!)) n--
  return n
}

/** Where the word after `at` ends, past any spaces after it. */
function wordEnd(text: string, at: number): number {
  let n = at
  while (n < text.length && /\s/.test(text[n]!)) n++
  while (n < text.length && !/\s/.test(text[n]!)) n++
  return n
}

const at = (f: Field, cursor: number): Field => ({ ...f, cursor: clamp(cursor, f.text) })
const replaced = (f: Field, from: number, to: number, text: string): Field => ({
  ...f,
  text: f.text.slice(0, from) + text + f.text.slice(to),
  cursor: from + text.length,
})

/**
 * The field after `key` edits it at its caret: arrows, Home and End, Alt or Ctrl with an arrow by words, Ctrl+A and
 * Ctrl+E to the ends, Backspace and Delete, Ctrl+W and Alt+Backspace a word back, Ctrl+U back to the start, Ctrl+K on to
 * the end, and typed text or a paste at the caret. Null for a key that edits nothing, as Enter and Esc, which the
 * field's owner reads.
 */
export function fieldKey(f: Field, key: PaneKey): Field | null {
  const { text, cursor } = f
  const isWord = key.alt === true || key.ctrl === true
  switch (key.name) {
    case 'left':
      return at(f, isWord ? wordStart(text, cursor) : cursor - 1)
    case 'right':
      return at(f, isWord ? wordEnd(text, cursor) : cursor + 1)
    case 'home':
      return at(f, 0)
    case 'end':
      return at(f, text.length)
    case 'backspace':
      if (key.alt) return replaced(f, wordStart(text, cursor), cursor, '')
      return cursor > 0 ? replaced(f, cursor - 1, cursor, '') : f
    case 'delete':
      return cursor < text.length ? { ...f, text: text.slice(0, cursor) + text.slice(cursor + 1) } : f
  }
  if (key.ctrl) {
    if (key.name === 'a') return at(f, 0)
    if (key.name === 'e') return at(f, text.length)
    if (key.name === 'w') return replaced(f, wordStart(text, cursor), cursor, '')
    if (key.name === 'u') return replaced(f, 0, cursor, '')
    if (key.name === 'k') return { ...f, text: text.slice(0, cursor) }
    return null
  }
  if (key.text !== undefined && key.text !== '' && !key.alt) return replaced(f, cursor, cursor, key.text)

  return null
}

/**
 * An edit Tern's editor reports: the text from `from` to `to` replaced by `text`, the caret then at `cursor`, made on
 * text `len` long. An edit made on other text than the field's is out of step with it and changes nothing.
 */
type TextEdit = { from: number; to: number; text?: string; cursor: number; len: number }

export function fieldEdit(f: Field, edit: TextEdit): Field {
  if (edit.len !== f.text.length) return f
  const from = clamp(edit.from, f.text)
  const to = Math.max(from, clamp(edit.to, f.text))
  const text = f.text.slice(0, from) + (edit.text ?? '') + f.text.slice(to)

  return { ...f, text, cursor: clamp(edit.cursor, text) }
}
