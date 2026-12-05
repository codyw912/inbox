import type { HerdrEnvelope } from '../../hooks/herdr'
import { fieldEdit } from './field'
import type { PaneKey, TextEdit } from './field'
import { PaneInbox } from './inbox'
import type { InboxIo } from './inbox'
import { buttonPress, paneKey, whyToggled } from './keys'
import type { Effect } from './keys'
import { NEW_UI, foldToggled, paneScreen, selectedAt } from './screen'
import type { PaneScreen, PaneUi } from './screen'

/** How often the screen is built again on its own, so "Sending…" turns to its wait note and a result fades on time. */
const TICK_MS = 1000

/** The inbox's calls on the machine, and following the shared sessions until the returned stop. */
export type PaneIo = InboxIo & { follow: (show: (envelopes: HerdrEnvelope[]) => void) => () => void }

/**
 * A front end: draws each screen in its own controls, and ends the program on quit. The terminal app is one; the Tern
 * block, which draws the same screen as Tern's nodes, is the other.
 */
type FrontEnd = { draw: (screen: PaneScreen) => void; quit: () => void }

/**
 * The running pane, which its front end feeds keys, clicks and edits, and asks to draw again, as after a resize. A click
 * presses button `index` of row `rowId`, selects a row, shows the whole of why a row was asked, or opens or shuts the
 * ended fold; an edit changes the open reply field.
 */
export type Pane = {
  key: (key: PaneKey) => void
  press: (rowId: string, index: number, isFooter?: boolean) => void
  select: (rowId: string) => void
  toggleWhy: (rowId: string) => void
  fold: (id: string) => void
  edit: (edit: TextEdit) => void
  redraw: () => void
  stop: () => void
}

/**
 * Starts the all-sessions inbox for the shared inbox at `home`: follows its sessions, builds the screen on each change,
 * each key and each tick, and hands it to `front`. Every press draws its row's answer at once.
 */
export function startPane(home: string, io: PaneIo, front: FrontEnd): Pane {
  let ui: PaneUi = NEW_UI
  let screen: PaneScreen
  const redraw = () => {
    screen = paneScreen(inbox.tab(), ui, ref => inbox.agentOf(ref), io.now())
    front.draw(screen)
  }
  const inbox = new PaneInbox(home, io, redraw)
  const run = (effect: Effect) => {
    if (effect.is === 'press') inbox.press(effect.rowId, effect.action)
    else if (effect.is === 'reply') inbox.reply(effect.rowId, effect.text)
    else if (effect.is === 'open') inbox.open(effect.rowId)
    else front.quit()
  }
  const apply = (result: { ui: PaneUi; effect: Effect | null }) => {
    ui = result.ui
    if (result.effect) run(result.effect)
    redraw()
  }
  redraw()
  const stopFollowing = io.follow(envelopes => inbox.read(envelopes))
  const tick = setInterval(redraw, TICK_MS)

  return {
    key: key => apply(paneKey(ui, screen, key)),
    press: (rowId, index, isFooter) => apply(buttonPress(ui, screen, rowId, index, isFooter)),
    select(rowId) {
      const at = screen.order.indexOf(rowId)
      if (at >= 0) apply({ ui: selectedAt({ ...ui, field: screen.field }, rowId, at), effect: null })
    },
    toggleWhy: rowId => apply({ ui: whyToggled(ui, rowId), effect: null }),
    // A clicked fold becomes the selection, so Enter next opens or shuts it rather than pressing the row selected before.
    fold(id) {
      const at = screen.order.indexOf(id)
      const toggled = foldToggled(ui, id)
      apply({ ui: at >= 0 ? selectedAt({ ...toggled, field: screen.field }, id, at) : toggled, effect: null })
    },
    edit(edit) {
      if (screen.field) apply({ ui: { ...ui, field: fieldEdit(screen.field, edit) }, effect: null })
    },
    redraw,
    stop() {
      clearInterval(tick)
      stopFollowing()
    },
  }
}
