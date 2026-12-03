// The `/inbox full` panel as plain node descriptions, which `host-views.ts` draws in Tern as Tern's own controls: the
// tab bar, the notices, the rows of Asks, Finds and Others, and the footer's keys. It imports no omp package, so tests
// assert it as data. A terminal paints `panel.ts:drawPanel`'s lines instead.
import type { Tab } from '../../types'
import { DEMO_NOTICE, bannerOf, tabBarBanners } from '../../hooks/banners'
import { SETTLED_MS } from '../../hooks/timing'
import { isRowTab, shownTabs, tabBadge } from '../../hooks/tabs'
import type { ShownTab } from '../../hooks/tabs'
import { footerError } from '../../hooks/view'
import { entriesOf } from './panel-entries'
import { CLOSE_TARGET, tabTarget } from './panel-keys'
import { BANNER_TONES, blocksOf } from './panel-native-rows'
import type { NativeBlock, NativeButton, NativeTone } from './panel-native-rows'
import { isListedTab } from './panel-others'
import { TONE_TOKENS } from './panel-spans'
import { footerHints, modelText } from './panel-tabs'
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
  hints: NativeHint[]
  /** The model that runs the inbox update. */
  model: string
}

/** The body `drawPanel` painted for a tab that does not draw natively yet, and whether it scrolls. */
type PaintedBody = { body: string[]; isPageScrolling: boolean }

/** Whether the shown tab draws natively: Asks, Finds and Others. The Status page, PRs and Help draw painted lines. */
export const isNativeTab = (ui: PanelUi) => !ui.isHelpShown && isListedTab(ui.tab) && ui.tab !== 'prs'

/** A hint's key as keycaps: "←→" as two, "j k" as two, and a named key as one. */
const keycaps = (key: string) => (key.includes(' ') ? key.split(' ') : /^[←→↑↓]+$/u.test(key) ? [...key] : [key])

/** The panel as Tern draws it. `painted` is the body for a tab `isNativeTab` leaves painted, else null. */
export function describePanel(screen: PanelScreen, ui: PanelUi, now: number, painted: PaintedBody | null): NativePanel {
  const { view } = screen
  const counts: Record<Tab, number> = {
    needsYou: view.needsYou.count,
    findings: view.findings.count,
    prs: view.prs.count,
  }
  const tabs = shownTabs(screen.others != null).map(t => ({
    id: t.id,
    label: t.label,
    count: tabBadge(t.id, { ...counts, others: screen.others?.count ?? 0 }),
    countTone: isRowTab(t.id) ? TONE_TOKENS[t.id] : null,
    target: tabTarget(t.hotkey),
  }))
  const error = footerError(ui.tab, view.status, view.statusPage.error)
  const notice = ui.notice !== null && now - ui.notice.at < SETTLED_MS ? ui.notice : null
  const host = screen.herdrModFailure ? [bannerOf('herdr-mod-failed', screen.herdrModFailure)] : []
  const banners = [...(screen.isDemo ? [bannerOf('demo', DEMO_NOTICE)] : []), ...tabBarBanners(host, error, notice)]

  return {
    tabs,
    active: ui.tab,
    close: ui.isHelpShown
      ? null
      : { label: 'Close', keys: ['esc'], variant: 'quiet', isFocused: false, isOut: false, target: CLOSE_TARGET },
    banners: banners.map(b => ({ tone: BANNER_TONES[b.tone], lead: b.lead, body: b.body })),
    body: painted
      ? [{ kind: 'lines', lines: painted.body }]
      : blocksOf(entriesOf(screen, ui, ui.tab, now), { screen, ui, now }),
    hints: footerHints(screen, ui, painted?.isPageScrolling ?? false).map(h => ({
      keys: keycaps(h.key),
      label: h.label,
    })),
    model: modelText(screen),
  }
}
