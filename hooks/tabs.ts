import type { Tab, PageTab } from '../types'
import type { ScreenTab } from './inbox-text'
import type { ListedTab } from './arrivals'

/** Any tab a look can show: a row tab or a page tab. */
export type ShownTab = Tab | PageTab

/** The band and the inbox model always read a tab's words. A look draws its symbol in their place where the words do not fit. */
type TabName = { id: ShownTab; label: string; symbol: string }

/** A tab a build draws, with the number key that shows it. */
type DrawnTab = TabName & { hotkey: string }

/**
 * Every tab, in order. Others lists other sessions' open items, and shows only where the host has the shared inbox on.
 * It is a page tab: its rows come from other sessions' files, not from this session's view, so a look draws it with
 * its own drawer from `hooks/others-tab.ts:othersTab`.
 */
const TAB_NAMES: readonly TabName[] = [
  { id: 'overview', label: 'Status', symbol: '\u{1F9ED}' },
  { id: 'needsYou', label: 'Asks', symbol: '\u{1F64B}' },
  { id: 'findings', label: 'Finds', symbol: '\u{1F50D}' },
  { id: 'prs', label: 'PRs', symbol: '\u{1F500}' },
  { id: 'others', label: 'Others', symbol: '\u{1F465}' },
]

const numbered = (tabs: readonly TabName[]): readonly DrawnTab[] =>
  tabs.map((t, n) => ({ ...t, hotkey: String(n + 1) }))

const SHOWN_TABS = numbered(TAB_NAMES.filter(t => t.id !== 'others'))
const SHOWN_TABS_WITH_OTHERS = numbered(TAB_NAMES)

/**
 * The tabs a look draws, in order, each keyed by its place. `isOthersShown` is whether the host has the shared inbox
 * on, which adds Others after PRs.
 */
export function shownTabs(isOthersShown = false): readonly DrawnTab[] {
  return isOthersShown ? SHOWN_TABS_WITH_OTHERS : SHOWN_TABS
}

/** The `/inbox` command's description: what the tabs show. */
export const INBOX_COMMAND_TEXT = 'Show where this session stands and what waits on you'

/** How a look names its tabs: by their words, or by their symbols. */
export type TabNaming = 'words' | 'symbols'

/** The namings a look tries, in order: the words wherever they fit, and the symbols only where they do not. */
const TAB_NAMINGS: readonly TabNaming[] = ['words', 'symbols']

export function tabName(tab: { label: string; symbol: string }, naming: TabNaming): string {
  return naming === 'words' ? tab.label : tab.symbol
}

/**
 * The naming and layout a look draws its tabs in: the words at the first of the look's layouts, roomiest first, where
 * they fit on one line, else the symbols at the first layout where those fit. When neither fits, the symbols at the
 * tightest layout, which the look wraps or cuts.
 */
export function fitTabs<L>(
  layouts: readonly L[],
  fits: (naming: TabNaming, layout: L) => boolean,
): {
  naming: TabNaming
  layout: L
} {
  for (const naming of TAB_NAMINGS) for (const layout of layouts) if (fits(naming, layout)) return { naming, layout }

  return { naming: 'symbols', layout: layouts.at(-1)! }
}
/**
 * What a tab draws after its name: a row tab's count when it has one, and on Others what waits in other running
 * sessions, `hooks/others-tab.ts:othersTab`'s count. Null draws nothing.
 */
export function tabBadge(id: ShownTab, counts: Readonly<Record<Tab, number>> & { others?: number }): string | null {
  const count = id === 'overview' ? 0 : id === 'others' ? (counts.others ?? 0) : counts[id]

  return count > 0 ? String(count) : null
}

/** Whether a shown tab lists rows you answer or close: Asks and Finds. */
export function isListedTab(tab: ShownTab): tab is ListedTab {
  return tab === 'needsYou' || tab === 'findings'
}

/** Whether a shown tab is a row tab, which lists this session's rows with a count and a cursor: Asks, Finds and PRs. */
export function isRowTab(tab: ShownTab): tab is Tab {
  return tab === 'needsYou' || tab === 'findings' || tab === 'prs'
}

/**
 * Whether a saved or sent value names a tab this host draws. Others is one only while `isOthersShown`, so a tab saved
 * where the shared inbox was on reads as none where it is off, and a save from before Others reads as it did.
 */
export function isShownTab(raw: unknown, isOthersShown = false): raw is ShownTab {
  return shownTabs(isOthersShown).some(t => t.id === raw)
}

/** The tab a look shows, as the inbox model is told. */
export function screenTabOf(tab: ShownTab): ScreenTab {
  return { label: TAB_NAMES.find(t => t.id === tab)?.label ?? tab, isPage: !isRowTab(tab) }
}

/** The tabs that list rows: Asks, Finds and PRs. */
export const ROW_TABS = TAB_NAMES.filter((t): t is TabName & { id: Tab } => isRowTab(t.id))

export const LISTED_TABS = TAB_NAMES.filter((t): t is TabName & { id: ListedTab } => isListedTab(t.id))
