import { fieldKey } from './field'
import type { PaneKey } from './field'
import type { RowAction } from './inbox'
import { foldToggled, selectedAt } from './screen'
import type { PaneButton, PaneScreen, PaneUi } from './screen'

/** What a key asks of the inbox beyond the screen: a press, a reply, Open session, or to quit. */
export type Effect =
  | { is: 'press'; rowId: string; action: RowAction }
  | { is: 'reply'; rowId: string; text: string }
  | { is: 'open'; rowId: string }
  | { is: 'quit' }

type KeyResult = { ui: PaneUi; effect: Effect | null }

/** Pressing a button: a press or Open session goes to the inbox, while Reply and All options change only the screen. */
function pressed(ui: PaneUi, rowId: string, b: PaneButton): KeyResult {
  const { does } = b
  switch (does.is) {
    case 'press':
      return { ui, effect: { is: 'press', rowId, action: does } }
    case 'open':
      return { ui, effect: { is: 'open', rowId } }
    case 'reply':
      return { ui: { ...ui, field: { rowId, text: '', cursor: 0, anchor: 0, hint: does.hint } }, effect: null }
    case 'all-options':
      return { ui: { ...ui, optionsShown: [...ui.optionsShown, rowId] }, effect: null }
  }
}

/** The key with the open reply field: Enter sends its text, Esc closes it, and every other key edits it. */
function fieldKeyResult(ui: PaneUi, key: PaneKey): KeyResult {
  const field = ui.field!
  if (key.name === 'escape') return { ui: { ...ui, field: null }, effect: null }
  if (key.name === 'enter') {
    const text = field.text.trim()
    return text
      ? { ui: { ...ui, field: null }, effect: { is: 'reply', rowId: field.rowId, text } }
      : { ui, effect: null }
  }

  return { ui: { ...ui, field: fieldKey(field, key) ?? field }, effect: null }
}

/**
 * What a key does, for both front ends. j and k or the up and down arrows move the selection, and the left and right
 * arrows pick a button on the selected row. h and l pick too, unless a button on that row has the key, since the answer
 * keys include them. A button's own letter presses it, as a footer action's does, and Enter presses the picked one or opens and shuts the ended
 * fold. Reply's `t` opens the row's field, which then takes every key. m shows the whole of why the selected row was
 * asked, or its first lines again. q and Ctrl+C quit.
 */
export function paneKey(ui: PaneUi, screen: PaneScreen, key: PaneKey): KeyResult {
  if (key.ctrl && key.name === 'c') return { ui, effect: { is: 'quit' } }
  const at = screen.selected === null ? 0 : screen.order.indexOf(screen.selected)
  const now: PaneUi = { ...ui, selected: screen.selected, at, picked: screen.picked, field: screen.field }
  if (now.field) return fieldKeyResult(now, key)
  if (key.ctrl || key.alt) return { ui: now, effect: null }
  const { buttons, selected } = screen
  const moved = (step: number): KeyResult => {
    const next = Math.max(0, Math.min(screen.order.length - 1, at + step))
    const id = screen.order[next]
    return { ui: id === undefined ? now : selectedAt(now, id, next), effect: null }
  }
  const picked = (step: number): KeyResult => ({
    ui: { ...now, picked: Math.max(0, Math.min(buttons.length - 1, now.picked + step)) },
    effect: null,
  })
  const footerKeyed = key.text === key.name ? screen.footer.find(b => b.hotkey === key.text) : undefined
  if (selected !== null && footerKeyed) return pressed(now, selected, footerKeyed)
  const hotkeyed = key.text === key.name ? buttons.findIndex(b => b.hotkey === key.text) : -1
  if (selected !== null && hotkeyed >= 0) return pressed({ ...now, picked: hotkeyed }, selected, buttons[hotkeyed]!)
  switch (key.name) {
    case 'q':
      return { ui: now, effect: { is: 'quit' } }
    case 'down':
    case 'j':
      return moved(1)
    case 'up':
    case 'k':
      return moved(-1)
    case 'left':
    case 'h':
      return picked(-1)
    case 'right':
    case 'l':
      return picked(1)
    // Space, not a letter: an Asks row's ninth choice has the key m, and reading on must never answer.
    case ' ':
    case 'space':
      return { ui: whyToggled(now, selected), effect: null }
    case 'enter': {
      if (screen.lines.some(l => l.is === 'fold' && l.id === selected))
        return { ui: foldToggled(now, selected!), effect: null }
      const b = buttons[now.picked]
      return selected !== null && b ? pressed(now, selected, b) : { ui: now, effect: null }
    }
  }

  return { ui: now, effect: null }
}

/** `ui` with the whole of why row `rowId` was asked shown, or only its first lines again. */
export function whyToggled(ui: PaneUi, rowId: string | null): PaneUi {
  if (rowId === null) return ui
  const isShown = ui.whyShown.includes(rowId)

  return { ...ui, whyShown: isShown ? ui.whyShown.filter(id => id !== rowId) : [...ui.whyShown, rowId] }
}

/**
 * Pressing button `index` of row `rowId` by a click, which selects the row and picks the button first, as its letter
 * would. Nothing changes for a row or button the screen no longer has.
 */
export function buttonPress(ui: PaneUi, screen: PaneScreen, rowId: string, index: number, isFooter = false): KeyResult {
  const line = screen.lines.find(l => l.is === 'row' && l.id === rowId)
  const own = line?.is === 'row' ? line.buttons : []
  const b = isFooter ? (rowId === screen.selected ? screen.footer[index] : undefined) : own[index]
  if (!b) return { ui, effect: null }
  const at = screen.order.indexOf(rowId)

  return pressed({ ...ui, selected: rowId, at, picked: isFooter ? ui.picked : index, field: screen.field }, rowId, b)
}
