import { CLIENT_NAMES } from './client-names'
import { emptyTab } from './empty-tab'
import type { EmptyTab } from './empty-tab'
import {
  isEndedOpen,
  moveOthers,
  openOthersSession,
  OTHERS_ENDED_FOLD,
  othersAt,
  othersCollapsed,
  othersRows,
  pressOthersTitle,
  setEndedOpen,
} from './mod-others'
import type { OthersEngine } from './mod-others'
import { OPEN_SESSION } from './others-presses'
import type { OthersGroup, OthersRow, OthersTab } from './others-tab'
import { paneAskRows } from './pane-asks'
import type { PaneBase, PaneHandlers, Row } from './pane-context'
import type { KeyAction } from './pane-keys'
import { childPos, type PaneRowLines } from './pane-row-lines'
import type { PaneRowParts } from './pane-row-parts'
import { paneRows } from './pane-rows'
import { ROW_COLUMNS, TREE_LINE_AT } from './pane-sizes'
import { DOT, waitingCount } from './rows'
import type { RowView } from './rows'

/**
 * The Others tab in the terminal and desktop looks: each other session's group, headed by its label, its rows drawn by
 * the pane's own row drawer with their plan's buttons, and the ended sessions' fold, closed at first. A row's presses
 * carry its Others id, so the press runner sends them to the session that owns the row.
 */
export function paneOthers(
  rowsBase: Parameters<typeof paneRows>[0],
  {
    view,
    terminalText,
    inlineText,
    divided,
    emptyState,
    section,
    sections,
    groupTitle,
    titleGap,
    foldRow,
  }: Pick<PaneBase, 'view' | 'terminalText' | 'inlineText'> &
    Pick<PaneRowLines, 'divided'> &
    Pick<PaneRowParts, 'section' | 'sections' | 'groupTitle' | 'titleGap' | 'foldRow'> & {
      emptyState: (empty: EmptyTab) => JSX.Element
    },
  handlers: PaneHandlers,
  engine: OthersEngine,
  tab: OthersTab,
) {
  const { now, look, Text, pal, optionsShown, Box, blankLine, desktopFrame } = rowsBase
  const ids = othersRows(tab).map(r => r.id)
  const changed = (change: () => void) => {
    change()
    void engine.redraw()
  }
  const { listRow } = paneRows(
    { ...rowsBase, indexOf: new Map(ids.map((id, n) => [id, n])), at: othersAt(ids), collapsed: othersCollapsed() },
    { ...handlers, pressTitle: async id => changed(() => pressOthersTitle(ids, id)) },
  )
  const { itemRow, findingRow } = paneAskRows(
    { now, look, Text, pal, optionsShown, Box, blankLine, terminalText, inlineText },
    handlers,
  )
  /** The row with its presses named by its Others id, as the press runner reads them. */
  const pressedHere = ({ id, row }: OthersRow): RowView => {
    const { feedback } = row
    const retry =
      feedback?.is === 'notSent' && feedback.retry ? { ...feedback, retry: { ...feedback.retry, id } } : null

    return {
      ...row,
      actions: row.actions.map(a => ({ ...a, press: { ...a.press, id } })),
      ...(retry ? { feedback: retry } : {}),
    }
  }
  const rowOf = (o: OthersRow): Row => {
    const view = pressedHere(o)
    const row = view.finding ? findingRow(view) : itemRow(view)
    if (!o.openSession) return row
    const open: KeyAction = {
      key: `open-session-${o.id}`,
      ...OPEN_SESSION,
      kind: 'local',
      onPress: press => openOthersSession(engine, o.id, press.surface),
    }

    return { ...row, moreKeys: () => [...(row.moreKeys?.() ?? []), open] }
  }
  const rows = new Map(othersRows(tab).map(o => [o.id, rowOf(o)]))
  const group = (g: OthersGroup) =>
    section([
      groupTitle(g.label, waitingCount(g.rows.map(r => r.row)), undefined, false, CLIENT_NAMES[g.host]),
      ...titleGap(),
      ...divided(
        g.rows.map((r, n) => listRow(rows.get(r.id)!, childPos(n, g.rows.length))),
        `others-${g.id}`,
        ROW_COLUMNS.tree.handleAt,
      ),
    ])
  const endedFold = () => {
    if (!tab.ended) return []
    const isOpen = isEndedOpen()
    const hint = <Text color={pal.muted}>{tab.ended.hint}</Text>
    return [
      section([
        foldRow(OTHERS_ENDED_FOLD, `${tab.ended.title}${DOT}${tab.ended.count}`, isOpen, () =>
          changed(() => setEndedOpen(!isOpen)),
        ),
        ...(isOpen
          ? [
              look === 'desktop' ? (
                desktopFrame({ key: 'others-ended-hint', padY: 0, markCells: 0, children: hint })
              ) : (
                <Box key="others-ended-hint" paddingLeft={TREE_LINE_AT} marginBottom={blankLine}>
                  {hint}
                </Box>
              ),
              ...tab.ended.groups.map(group),
            ]
          : []),
      ]),
    ]
  }
  const othersView = () => {
    const empty = emptyTab(view, { tab: 'others', drawn: tab.running.length + (tab.ended ? 1 : 0) })

    return empty ? emptyState(empty) : sections([...tab.running.map(group), ...endedFold()])
  }
  const cursorId = ids[othersAt(ids)]

  return {
    othersView,
    selected: cursorId === undefined || othersCollapsed().has(cursorId) ? undefined : rows.get(cursorId),
    move: (step: number) => changed(() => moveOthers(ids, step)),
    collapse: () => changed(() => pressOthersTitle(ids, null)),
  }
}
