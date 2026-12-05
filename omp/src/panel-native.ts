// The inbox panel as plain node descriptions, which `host-views.ts` draws in Tern as Tern's own controls: the
// tab bar, the notices, the Status page, the rows of Asks, Finds and PRs, Help, and the footer's keys. It
// imports no omp package, so tests assert it as data. A terminal paints `panel.ts:drawPanel`'s lines instead.
import type { Tab } from '../../types'
import { DEMO_NOTICE, bannerOf, tabBarBanners } from '../../hooks/banners'
import { SETTLED_MS } from '../../hooks/timing'
import { isRowTab, shownTabs, tabBadge } from '../../hooks/tabs'
import type { ShownTab } from '../../hooks/tabs'
import { footerError } from '../../hooks/view'
import { entriesOf } from './panel-entries'
import { CLOSE_TARGET, footerTarget, resolveSelected, tabTarget } from './panel-keys'
import { linesOf } from './panel-lines'
import { pageBlocksOf } from './panel-native-page'
import { BANNER_TONES, blocksOf } from './panel-native-rows'
import type { NativeBlock, NativeButton, NativeTone } from './panel-native-rows'
import { TONE_TOKENS } from './panel-spans'
import { footerHints, modelText, shownFooter } from './panel-tabs'
import type { PanelScreen, PanelUi } from './panel'

/** A tab: its name, the count after it in its tone's token, and what a click on it reaches. */
type NativeTab = { id: ShownTab; label: string; count: string | null; countTone: string | null; target: string }
/** A notice under the tab bar: its lead sentence, drawn strong, then the rest. */
type NativeBanner = { tone: NativeTone; lead: string; body: string | null }
/** A footer hint: its keys as keycaps, then what they do. */
type NativeHint = { keys: string[]; label: string }

export type NativePanel = {
  tabs: NativeTab[]
  active: ShownTab
  /** Closes the panel, as Esc does. Null while Help shows, where Esc closes Help. */
  close: NativeButton | null
  banners: NativeBanner[]
  body: NativeBlock[]
  /** The selected row's footer actions, before the hints: each presses that row, as its key does. */
  actions: NativeButton[]
  hints: NativeHint[]
  /** The model that runs the inbox update. */
  model: string
  /** The Status subjects the page shows, which count as seen. */
  subjects: string[]
}

/** A hint's key as keycaps: "←→" as two, "j k" as two, and a named key as one. */
const keycaps = (key: string) => (key.includes(' ') ? key.split(' ') : /^[←→↑↓]+$/u.test(key) ? [...key] : [key])

/**
 * About how many terminal rows Tern's tab bar and footer take, and each notice's card: more than their text, as their
 * pills, keycaps and insets stand taller.
 */
const CHROME_ROWS = 4
const BANNER_ROWS = 2

/**
 * The panel as Tern draws it, `size` the cells across and terminal rows down it has, or null while they are unknown.
 * Only the Status subjects that fit in its first screenful count as seen, and none while its size is unknown.
 */
export function describePanel(
  screen: PanelScreen,
  ui: PanelUi,
  now: number,
  size: { width: number; height: number } | null,
): NativePanel {
  const { view } = screen
  const counts: Record<Tab, number> = {
    needsYou: view.needsYou.count,
    findings: view.findings.count,
    prs: view.prs.count,
  }
  const tabs = shownTabs().map(t => ({
    id: t.id,
    label: t.label,
    count: tabBadge(t.id, counts),
    countTone: isRowTab(t.id) ? TONE_TOKENS[t.id] : null,
    target: tabTarget(t.hotkey),
  }))
  const error = footerError(ui.tab, view.status, view.statusPage.error)
  const notice = ui.notice !== null && now - ui.notice.at < SETTLED_MS ? ui.notice : null
  const host = screen.herdrModFailure ? [bannerOf('herdr-mod-failed', screen.herdrModFailure)] : []
  const banners = [...(screen.isDemo ? [bannerOf('demo', DEMO_NOTICE)] : []), ...tabBarBanners(host, error, notice)]
  const entries = entriesOf(screen, ui, ui.tab, now)
  const room = size && { width: size.width, rows: size.height - CHROME_ROWS - BANNER_ROWS * banners.length }
  const page = ui.tab === 'overview' && !ui.isHelpShown ? pageBlocksOf(entries, screen, ui, now, room) : null
  const selected = page ? null : resolveSelected(linesOf(entries), ui.selectedId)
  const actions = selected
    ? shownFooter(selected, ui).map((b, n): NativeButton => ({
        label: b.label,
        keys: b.key ? [b.key] : [],
        variant: b.isQuiet ? 'quiet' : 'default',
        isFocused: false,
        isOut: b.isOut === true,
        target: footerTarget(selected.id, n),
      }))
    : []

  return {
    tabs,
    active: ui.tab,
    close: ui.isHelpShown
      ? null
      : { label: 'Close', keys: ['esc'], variant: 'quiet', isFocused: false, isOut: false, target: CLOSE_TARGET },
    banners: banners.map(b => ({ tone: BANNER_TONES[b.tone], lead: b.lead, body: b.body })),
    body: page ? page.blocks : blocksOf(entries, { screen, ui, now }),
    actions,
    hints: footerHints(screen, ui, false).map(h => ({
      keys: keycaps(h.key),
      label: h.label,
    })),
    model: modelText(screen),
    subjects: page?.subjects ?? [],
  }
}
