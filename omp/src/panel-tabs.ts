import type { Tab } from '../../types'
import {
  ARRIVAL_TABS,
  closedGroups,
  followTo,
  isPrsTabEmpty,
  isTabEmpty,
  listedRowIds,
  openRowIds,
  prRowIds,
  addNewRows,
  recordRows,
} from '../../hooks/arrivals'
import type { RowRecord } from '../../hooks/arrivals'
import type { ToneName } from '../../hooks/tones'
import { ROW_COPY } from '../../hooks/rows'
import { shownTabs, tabBadge, fitTabs, tabName, isRowTab } from '../../hooks/tabs'
import { openOnArrival } from '../../hooks/action-plan'
import { GOAL_KEYS_ID, goalSubmitLabel, statusKeyRows, statusSelected } from '../../hooks/status-keys'
import type { IsCollapsed } from '../../hooks/status-folds'
import type { StatusPage } from '../../hooks/status-page'
import type { ShownTab, TabNaming } from '../../hooks/tabs'
import { faceLines } from './panel-draw'
import type { Draw } from './panel-draw'
import { entriesOf } from './panel-entries'
import { drawnKeys, footerOf, footerTarget, tabTarget, withTab } from './panel-keys'
import { linesOf, waitsOf } from './panel-lines'
import type { Button, Line } from './panel-lines'
import { collapsedIn, fit, spread, visibleLength } from './panel-text'
import type { PanelScreen, PanelUi, Style } from './panel'

export type SeenRows = RowRecord<Tab>

/** Each tab's row ids: every row it lists, and the open rows a freshly opened panel moves for. PRs are null while they load. */
function tabRows(screen: PanelScreen): { listed: Record<Tab, string[] | null>; open: Record<Tab, string[]> } {
  const { view } = screen

  return {
    listed: { ...listedRowIds(view), prs: screen.isFetchingPrs ? null : prRowIds(view.prs.drawn) },
    open: { ...openRowIds(view), prs: [] },
  }
}

function isShownEmpty(screen: PanelScreen, ui: PanelUi, tab: Tab): boolean {
  const { view } = screen
  if (tab === 'prs') return isPrsTabEmpty(view.prs.drawn.length, screen.isFetchingPrs)
  const rows = tab === 'needsYou' ? [...view.needsYou.questions, ...view.needsYou.tasks] : view.findings.rows
  return isTabEmpty({
    rows,
    settled: new Set(rows.filter(r => r.state.is === 'settled').map(r => r.id)),
    closed: closedGroups(view, tab, kind => ui.unfolded.includes(kind)),
    hasBlocker: tab === 'needsYou' && screen.stop !== null,
  })
}

/**
 * Records which rows are new since `seen`, and where the panel moves for them. While the shown tab is empty, it moves
 * to the first other tab with new rows, or as the panel opens, with open rows. A default selection stays on the row it
 * was on when new rows arrive above it.
 */
export function followRows(
  screen: PanelScreen,
  ui: PanelUi,
  seen: SeenRows,
  isOpening: boolean,
  now: number,
): { ui: PanelUi; seen: SeenRows } {
  const { listed, open } = tabRows(screen)
  const recorded = recordRows(seen, listed)
  ui = { ...ui, newRows: addNewRows(ui.newRows, recorded.added) }
  const { tab } = ui
  if (!isRowTab(tab)) return { ui, seen: recorded.seen }
  const to = followTo(ARRIVAL_TABS, tab, isShownEmpty(screen, ui, tab), isOpening ? open : recorded.added)
  if (to) return { ui: withTab(ui, to, now), seen: recorded.seen }
  const arrived = recorded.added[tab]
  const kept = openOnArrival(waitsOf(linesOf(entriesOf(screen, ui, tab, now))), ui.selectedId, arrived)

  return { ui: kept === null ? ui : { ...ui, selectedId: kept }, seen: recorded.seen }
}

type TabCell = {
  id: ShownTab
  hotkey: string
  label: string
  symbol: string
  tone: ToneName | null
  /** What follows the name: a row tab's count. */
  badge: string | null
  isShown: boolean
}

/** One layout of the tab line. Each later layout is narrower. */
type TabForm = { isBracketed: boolean }

const TAB_FORMS: readonly TabForm[] = [{ isBracketed: true }, { isBracketed: false }]

function tabCell(t: TabCell, name: string, form: TabForm, s: Style): string {
  const key = form.isBracketed ? `[${t.hotkey}]` : t.hotkey
  const { badge } = t
  if (t.isShown) return s.inverse(s.bold(` ${key} ${name}${badge === null ? '' : ` ${badge}`} `))
  const badgeText = badge === null ? '' : ` ${t.tone ? s.tone(t.tone, badge) : badge}`

  return s.click(tabTarget(t.hotkey), ` ${s.dim(`${key} ${name}`)}${badgeText} `)
}

/**
 * The tab line. As the panel narrows, it drops the `[n]` brackets, then names the tabs by their symbols, with and then
 * without brackets. Narrower still, the final `fit()` in `drawPanel` cuts the line's end.
 */
export function tabBar(d: Draw): string {
  const { screen, ui, width, style: s } = d
  const counts: Record<Tab, number> = {
    needsYou: screen.view.needsYou.count,
    findings: screen.view.findings.count,
    prs: screen.view.prs.count,
  }
  const tabs: TabCell[] = shownTabs().map(t => ({
    ...t,
    tone: isRowTab(t.id) ? t.id : null,
    badge: tabBadge(t.id, counts),
    isShown: t.id === ui.tab,
  }))
  const lineOf = (naming: TabNaming, form: TabForm) =>
    ` ${tabs.map(t => tabCell(t, tabName(t, naming), form, s)).join(' ')}`
  const { naming, layout } = fitTabs(TAB_FORMS, (naming, form) => visibleLength(lineOf(naming, form)) <= width)

  return spread(lineOf(naming, layout), ui.isHelpShown ? '' : s.dim('esc to close '), width)
}

/** A footer hint: the key, then what it does, as "↵ press". */
type Hint = { key: string; label: string }

/** The footer's key hints for what the panel shows now. */
export function footerHints(screen: PanelScreen, ui: PanelUi, isPageScrolling: boolean): Hint[] {
  const texts =
    ui.typing !== null
      ? [
          `↵ ${ui.typing === GOAL_KEYS_ID ? goalSubmitLabel(screen.view.statusPage) : ROW_COPY.send}`,
          `esc ${ROW_COPY.cancel}`,
        ]
      : ui.isHelpShown
        ? [...(isPageScrolling ? ['↑↓ scroll'] : []), 'esc close help']
        : isRowTab(ui.tab)
          ? ['←→ pick', '↵ press', '↑↓ move', 'tab switch', '? help']
          : [
              ...statusHints(
                screen.view.statusPage,
                ui.selectedId,
                id => ui.statusUnfolded.includes(id),
                collapsedIn(screen.view),
              ),
              ...(isPageScrolling ? ['↑↓ scroll'] : []),
              'tab switch',
              '? help',
            ]

  return texts.map(text => {
    const [, key = '', label = ''] = /^(j k|\S+) (.*)$/.exec(text) ?? []
    return { key, label }
  })
}

/** The model that runs the inbox update, as the footer names it. */
export const modelText = (screen: PanelScreen) =>
  screen.modelName ? `inbox model ${screen.modelName}` : 'no inbox model: set @inbox'

/** The selected row's footer actions while the footer shows them: not while a field takes the keys or Help shows. */
export const shownFooter = (selected: Line | null, ui: PanelUi): Button[] =>
  ui.typing === null && !ui.isHelpShown && isRowTab(ui.tab) ? footerOf(selected, ui) : []

/**
 * The footer: a rule, then the selected row's footer actions, the key hints and the model's name. They share one line
 * when they fit. Else the actions take lines of their own above the hints, and the model sits at the end of the hints'
 * line, else of the actions' last line, else on a line of its own.
 */
export function footer(d: Draw, isPageScrolling: boolean, selected: Line | null): string[] {
  const { screen, ui, width, style: s } = d
  const actions = shownFooter(selected, ui)
  const hints = footerHints(screen, ui, isPageScrolling).map(h => `${h.key} ${h.label}`)
  const model = `${modelText(screen)} `
  const hintText = hints.map(h => s.dim(h)).join(` ${s.tone('sep', '·')} `)
  const actionLines =
    selected && actions.length > 0 ? faceLines(actions, -1, 0, width, s, '', i => footerTarget(selected.id, i)) : []
  const isOneLine = actionLines.length === 1 && visibleLength(`${actionLines[0]} ${hintText} ${model}`) + 2 <= width
  const lines = isOneLine ? [`${actionLines[0]}${s.tone('sep', '│')} ${hintText}`] : [...actionLines, ` ${hintText}`]
  const room = lines.map(l => width - visibleLength(l) - visibleLength(model) >= 2)
  const at = room.at(-1) ? lines.length - 1 : room.at(-2) ? lines.length - 2 : -1
  const shown = lines.map((l, n) => (n === at ? spread(l, s.dim(model), width) : fit(l, width)))

  return [s.dim('─'.repeat(width)), ...shown, ...(at < 0 ? [fit(` ${s.dim(model.trimEnd())}`, width)] : [])]
}

/** The lines of a page `lines` long that `pageWindow` shows, from `start` up to `end`. */
export function pageWindowLines(lines: number, top: number, room: number): { start: number; end: number } {
  const end = Math.min(lines, room - 1 + top)
  const start = end - (room - (top > 0 ? 1 : 0) - (lines - end > 0 ? 1 : 0))

  return { start, end }
}

const moreLines = (arrow: string, n: number, s: Style) => s.dim(`  ${arrow} ${n} more line${n === 1 ? '' : 's'}`)

/**
 * `room` lines of the page, `top` presses past its first screen. Each press shows one more line at the bottom, so the
 * first press also hides the line the "↑" line takes, and the press before the end leaves "↓ 1 more line".
 */
export function pageWindow(body: string[], top: number, room: number, s: Style): string[] {
  const { start, end } = pageWindowLines(body.length, top, room)
  const below = body.length - end

  return [
    ...(top > 0 ? [moreLines('↑', start, s)] : []),
    ...body.slice(start, end),
    ...(below > 0 ? [moreLines('↓', below, s)] : []),
  ]
}

export function scrolled(body: string[], selectedAt: number[], room: number, s: Style): string[] {
  const [first = 0, last = 0] = selectedAt
  let start = Math.min(Math.max(0, first - 1), body.length - room)
  if (last > start + room - 2) start = Math.min(Math.max(first, last - room + 2), body.length - room)
  const end = start + room
  const clip = body.slice(start, end)
  if (start > 0) clip[0] = s.dim(`  ↑ ${start} more lines`)
  if (end < body.length) clip[clip.length - 1] = s.dim(`  ↓ ${body.length - end} more lines`)

  return clip
}

/** The Status's key hints: j and k while a target has buttons, and ←→ while the selected one has more than one. */
function statusHints(
  page: StatusPage,
  selectedId: string | null,
  isUnfolded: (id: string) => boolean,
  isCollapsed: IsCollapsed,
): string[] {
  if (statusKeyRows(page, isUnfolded, isCollapsed).length === 0) return []
  const selected = statusSelected(page, selectedId, isUnfolded, isCollapsed)
  const fold = selected?.keys.find(k => k.press.action === 'toggle-collapse')
  const isPicking = (selected ? drawnKeys(selected).length : 0) > 1

  return [
    'j k select',
    ...(isPicking ? ['←→ pick'] : []),
    '↵ press',
    ...(fold ? [`${fold.hotkey} ${fold.label.toLowerCase()}`] : []),
  ]
}
