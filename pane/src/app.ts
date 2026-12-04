import type { HerdrEnvelope } from '../../hooks/herdr'
import type { PaneKey } from './field'
import { PaneInbox } from './inbox'
import type { InboxIo } from './inbox'
import { paneKey } from './keys'
import type { Effect } from './keys'
import { NEW_UI, paneScreen } from './screen'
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

/** The running pane, which its front end feeds keys and asks to draw again, as after a resize. */
type Pane = { key: (key: PaneKey) => void; redraw: () => void; stop: () => void }

/**
 * Starts the all-sessions inbox for the shared inbox at `home`: follows its sessions, builds the screen on each change,
 * each key and each tick, and hands it to `front`. Every press draws its row's answer at once.
 */
export function startPane(home: string, io: PaneIo, front: FrontEnd): Pane {
  let ui: PaneUi = NEW_UI
  let screen: PaneScreen
  const redraw = () => {
    screen = paneScreen(inbox.tab(), ui, ref => inbox.agentOf(ref))
    front.draw(screen)
  }
  const inbox = new PaneInbox(home, io, redraw)
  const run = (effect: Effect) => {
    if (effect.is === 'press') inbox.press(effect.rowId, effect.action)
    else if (effect.is === 'reply') inbox.reply(effect.rowId, effect.text)
    else if (effect.is === 'open') inbox.open(effect.rowId)
    else front.quit()
  }
  redraw()
  const stopFollowing = io.follow(envelopes => inbox.read(envelopes))
  const tick = setInterval(redraw, TICK_MS)

  return {
    key(key) {
      const result = paneKey(ui, screen, key)
      ui = result.ui
      if (result.effect) run(result.effect)
      redraw()
    },
    redraw,
    stop() {
      clearInterval(tick)
      stopFollowing()
    },
  }
}
