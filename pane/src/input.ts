import type { PaneKey } from './field'

/** The keys the terminal sends as escape sequences after `ESC [` or `ESC O`, by their final part. */
const CSI_KEYS: Record<string, string> = {
  A: 'up',
  B: 'down',
  C: 'right',
  D: 'left',
  H: 'home',
  F: 'end',
  '1~': 'home',
  '7~': 'home',
  '4~': 'end',
  '8~': 'end',
  '3~': 'delete',
}

const PASTE_START = '\x1b[200~'
const PASTE_END = '\x1b[201~'

/**
 * A modifier parameter, as the 3 of `ESC [ 1 ; 3 D`, is 1 plus a sum of bits: 1 Shift, 2 Alt, 4 Ctrl. Alt+arrow and
 * Ctrl+arrow move the reply field's caret by words.
 */
function withModifier(name: string, modifier: number): PaneKey {
  const bits = modifier - 1

  return { name, shift: (bits & 1) !== 0, alt: (bits & 2) !== 0, ctrl: (bits & 4) !== 0 }
}

/** The key one control byte, Enter, Tab, Backspace or a Ctrl letter, stands for, as Ctrl+A for 0x01. */
function controlKey(code: number): PaneKey {
  if (code === 13 || code === 10) return { name: 'enter' }
  if (code === 9) return { name: 'tab' }
  if (code === 127 || code === 8) return { name: 'backspace' }

  return { name: String.fromCharCode(code + 96), ctrl: true }
}

/**
 * The keys in one read of a terminal in raw mode: arrows, Home, End and Delete with their modifiers, Enter, Backspace,
 * Esc, Ctrl letters, Alt with a letter or Backspace as macOS terminals send Alt+arrows, a bracketed paste as one piece
 * of text, and typed characters.
 */
export function parseKeys(input: string): PaneKey[] {
  const keys: PaneKey[] = []
  let i = 0
  while (i < input.length) {
    if (input.startsWith(PASTE_START, i)) {
      const end = input.indexOf(PASTE_END, i)
      const text = input.slice(i + PASTE_START.length, end < 0 ? input.length : end)
      keys.push({ name: 'paste', text: text.replace(/\r\n?/g, '\n') })
      i = end < 0 ? input.length : end + PASTE_END.length
      continue
    }
    const char = input[i]!
    if (char === '\x1b') {
      const sequence = /^\x1b[[O](?:(\d+)(?:;(\d+))?)?([A-Za-z~])/.exec(input.slice(i))
      if (sequence) {
        const [all, first, modifier, final] = sequence
        const name = CSI_KEYS[final === '~' ? `${first}~` : final!]
        if (name) keys.push(withModifier(name, Number(modifier ?? 1)))
        i += all.length
        continue
      }
      const next = input[i + 1]
      if (next === undefined || next === '\x1b') {
        keys.push({ name: 'escape' })
        i += 1
        continue
      }
      if (next === 'b' || next === 'f') keys.push({ name: next === 'b' ? 'left' : 'right', alt: true })
      else if (next === '\x7f') keys.push({ name: 'backspace', alt: true })
      else keys.push({ name: next, text: next, alt: true })
      i += 2
      continue
    }
    const code = char.charCodeAt(0)
    if (code < 32 || code === 127) {
      keys.push(controlKey(code))
      i += 1
      continue
    }
    const typed = String.fromCodePoint(input.codePointAt(i)!)
    keys.push({ name: typed, text: typed })
    i += typed.length
  }

  return keys
}
