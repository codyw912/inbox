import { firstWaiting, rowKeyPlan } from '../../hooks/action-plan'
import type { RowWait } from '../../hooks/action-plan'
import type { SessionRef } from '../../hooks/all-sessions'
import { CLIENT_NAMES } from '../../hooks/client-names'
import { emptyTab } from '../../hooks/empty-tab'
import { OPEN_SESSION } from '../../hooks/others-presses'
import type { OthersGroup, OthersRow, OthersTab } from '../../hooks/others-tab'
import { actionLabel, isWaitingRow, replyHint, waitingCount } from '../../hooks/rows'
import type { RowView } from '../../hooks/rows'
import type { SessionView } from '../../hooks/session-view'
import { button, emptyBlock } from './blocks'
import type { Block, Button, RowBlock } from './blocks'

/** What the Others tab draws from: the shared tab, and the agent each session names, for a reply field's hint. */
export type OthersScreen = { tab: OthersTab; agentOf: (session: SessionRef) => string }

/** The id the ended sessions' fold keeps in `LookUi.statusUnfolded` while it is open. It starts folded. */
export const ENDED_FOLD = 'others ended'

/** The Others rows in the order the tab draws them: the running sessions', then the ended ones' while their fold is open. */
function drawnRows(tab: OthersTab, unfolded: readonly string[]): OthersRow[] {
  const ended = tab.ended && unfolded.includes(ENDED_FOLD) ? tab.ended.groups : []

  return [...tab.running, ...ended].flatMap(g => g.rows)
}

/** The rows the Others tab lists, in order, and whether each waits on the person. No Others row collapses. */
export const othersWaits = (others: OthersScreen | null, unfolded: readonly string[]): RowWait[] =>
  others
    ? drawnRows(others.tab, unfolded).map(r => ({ id: r.id, isWaiting: isWaitingRow(r.row), isCollapsed: false }))
    : []

/**
 * An Others row's buttons in the plan's order, then Open session on an ended session's row. Every press goes to the
 * session that owns the row. A reply opens the row's field, whose Send goes there too.
 */
function othersButtons(r: OthersRow, isAllShown: boolean, agent: string): Button[] {
  const row = r.row
  const { keys, more } = rowKeyPlan(row, isAllShown)
  const planned = [...keys, ...more].map((k, n): Button => {
    const id = `${row.id} ${n}`
    if (k.slot === 'allOptions') return button(id, k.label, k.emphasis, { is: 'view', change: { showOptions: row.id } })
    if (k.slot === 'retry')
      return button(id, k.label, k.emphasis, {
        is: 'others',
        rowId: r.id,
        press: k.press,
        label: k.label,
        kind: k.kind,
      })
    const { action } = k
    const { press } = action
    const label = actionLabel(action)
    const does =
      press.action === 'type'
        ? { is: 'type' as const, rowId: r.id, text: '', hint: replyHint(row, agent) }
        : press.action === 'discard'
          ? { is: 'leave' as const, rowId: r.id, isDiscard: true }
          : { is: 'others' as const, rowId: r.id, press, label, kind: action.kind }

    return { ...button(id, label, action.emphasis, does, k.hotkey ?? null), isOut: action.isOut }
  })
  const open = r.openSession
    ? [button(`${row.id} open`, OPEN_SESSION.label, 'normal', { is: 'open-session', rowId: r.id }, OPEN_SESSION.hotkey)]
    : []

  return [...planned, ...open]
}

/** A row's block as the look's row tabs draw it, given the row and the row that is selected. */
type RowOf = (row: RowView, selected: string | null) => RowBlock

function groupBlocks(g: OthersGroup, selected: string | null, others: OthersScreen, rowOf: RowOf, shown: string[]) {
  const count = g.isRunning ? waitingCount(g.rows.map(r => r.row)) : 0
  const heading: Block = {
    kind: 'heading',
    id: `others ${g.id}`,
    text: g.label,
    count: count > 0 ? count : null,
    mark: null,
    buttons: [],
    isLabel: false,
    aside: CLIENT_NAMES[g.host],
  }
  const rows = g.rows.map((r): Block => {
    const block = rowOf(r.row, selected)
    const isOpen = block.isSelected && block.field === null

    return { ...block, buttons: isOpen ? othersButtons(r, shown.includes(r.id), others.agentOf(r)) : [] }
  })

  return [heading, ...rows]
}

/**
 * The Others tab: each other running session under a heading with its label and host, newest wait first, its rows
 * drawn as the row tabs draw them with the plan's buttons, then the ended sessions in one fold that starts folded.
 */
export function othersBlocks(
  view: SessionView,
  others: OthersScreen,
  ui: { selected: string | null; statusUnfolded: string[]; optionsShown: string[] },
  rowOf: RowOf,
): Block[] {
  const { tab } = others
  const empty = emptyTab(view, { tab: 'others', drawn: tab.running.length + (tab.ended?.groups.length ?? 0) })
  if (empty) return [emptyBlock('others', empty)]
  const waits = othersWaits(others, ui.statusUnfolded)
  const selected = waits.some(w => w.id === ui.selected) ? ui.selected : firstWaiting(waits)
  const groupsOf = (g: OthersGroup) => groupBlocks(g, selected, others, rowOf, ui.optionsShown)
  const out: Block[] = tab.running.flatMap((g, n): Block[] => [
    ...(n > 0 ? [{ kind: 'rule', id: `rule others ${g.id}`, text: null } as const] : []),
    ...groupsOf(g),
  ])
  const { ended } = tab
  if (!ended) return out
  const isOpen = ui.statusUnfolded.includes(ENDED_FOLD)
  if (out.length > 0) out.push({ kind: 'rule', id: 'rule others ended', text: null })
  out.push({
    kind: 'fold',
    id: 'fold others ended',
    depth: 0,
    text: `${ended.title} (${ended.count})`,
    isOpen,
    change: { toggleFold: ENDED_FOLD },
  })
  if (!isOpen) return out
  out.push({
    kind: 'note',
    id: 'others ended hint',
    text: ended.hint,
    tone: 'muted',
    isHead: false,
    isAtEdge: false,
    isStrong: false,
    depth: 0,
  })

  return [...out, ...ended.groups.flatMap(groupsOf)]
}
