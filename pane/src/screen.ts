import { rowKeyPlan } from '../../hooks/action-plan'
import type { SessionRef } from '../../hooks/all-sessions'
import { CLIENT_NAMES } from '../../hooks/client-names'
import { isFailure, rowFeedbackText } from '../../hooks/feedback'
import { OPEN_SESSION } from '../../hooks/others-presses'
import type { OthersGroup, OthersRow, OthersTab } from '../../hooks/others-tab'
import { actionLabel, optionBody, replyHint, waitingCount } from '../../hooks/rows'
import type { ActionEmphasis, RowView } from '../../hooks/rows'
import type { Field } from './field'
import type { RowAction } from './inbox'

/**
 * The screen as plain data, which each front end draws in its own controls: the terminal app in ANSI text, and the Tern
 * block as Tern's nodes. It decides what shows, in what order, with which buttons; a front end decides only how.
 */

/** The selection id of the ended sessions' fold, which starts folded. */
export const ENDED_FOLD = 'ended sessions'

const TITLE = 'Inbox · all sessions'
const EMPTY = {
  title: 'Nothing waits in your sessions',
  hint: 'The open questions, tasks and findings of every running session show here, grouped by session.',
}

/** What a button does: send a press to the row's session, open the row's reply field, open the session, or show every option. */
type Does = ({ is: 'press' } & RowAction) | { is: 'reply'; hint: string } | { is: 'open' } | { is: 'all-options' }

export type PaneButton = { label: string; hotkey: string | null; emphasis: ActionEmphasis; isOut: boolean; does: Does }

export type Tone = 'muted' | 'good' | 'bad'

export type RowType = RowView['type']

export type PaneLine =
  | { is: 'group'; id: string; label: string; host: string; count: number; isRunning: boolean }
  | {
      is: 'row'
      id: string
      type: RowType
      title: string
      /** What the selected row adds under its title: why it was asked, its detail and its options' descriptions. */
      notes: string[]
      status: { text: string; tone: Tone } | null
      isSelected: boolean
      /** The row's buttons. The terminal app draws only the selected row's; the Tern block draws every row's. */
      buttons: PaneButton[]
      /** The picked button's index on the selected row. */
      picked: number
      /** The row's reply field while it is open. */
      field: Field | null
    }
  | { is: 'fold'; id: string; text: string; isOpen: boolean; isSelected: boolean }
  | { is: 'note'; text: string }

/** What the person changed in the screen: the selection, the picked button, the ended fold, the reply field and which rows show every option. */
export type PaneUi = {
  selected: string | null
  /** The selection's place in the order, which picks the next selection once the selected row leaves. */
  at: number
  picked: number
  isEndedOpen: boolean
  field: Field | null
  optionsShown: string[]
}

export const NEW_UI: PaneUi = { selected: null, at: 0, picked: 0, isEndedOpen: false, field: null, optionsShown: [] }

export type PaneScreen = {
  title: string
  /** The running sessions' open items. */
  count: number
  lines: PaneLine[]
  empty: { title: string; hint: string } | null
  /** What the selection moves through, in order: the rows and the ended fold. */
  order: string[]
  selected: string | null
  /** The selected row's buttons, with the picked one clamped to them. */
  buttons: PaneButton[]
  picked: number
  /** The open reply field, or null once its row is gone. */
  field: Field | null
}

/** A row's buttons in `rowKeyPlan`'s order, then Open session on an ended session's row. */
function buttonsOf(r: OthersRow, isAllShown: boolean, agent: string): PaneButton[] {
  const { row } = r
  const { keys, more } = rowKeyPlan(row, isAllShown)
  const planned = [...keys, ...more].map((k): PaneButton => {
    if (k.slot === 'allOptions')
      return { label: k.label, hotkey: null, emphasis: k.emphasis, isOut: false, does: { is: 'all-options' } }
    if (k.slot === 'retry')
      return {
        label: k.label,
        hotkey: null,
        emphasis: k.emphasis,
        isOut: false,
        does: { is: 'press', press: k.press, label: k.label, kind: k.kind },
      }
    const { action } = k
    const does: Does =
      action.press.action === 'type'
        ? { is: 'reply', hint: replyHint(row, agent) }
        : { is: 'press', press: action.press, label: action.label, kind: action.kind }

    return {
      label: actionLabel(action),
      hotkey: k.hotkey ?? null,
      emphasis: action.emphasis,
      isOut: action.isOut,
      does,
    }
  })
  const open: PaneButton[] = r.openSession
    ? [
        {
          label: OPEN_SESSION.label,
          hotkey: OPEN_SESSION.hotkey,
          emphasis: 'normal',
          isOut: false,
          does: { is: 'open' },
        },
      ]
    : []

  return [...planned, ...open]
}

function notesOf(row: RowView, isAllShown: boolean): string[] {
  const options = row.optionDescriptions
    .filter(o => isAllShown || !o.isFolded)
    .flatMap(o => {
      const body = optionBody(o) ?? o.reason
      return body ? [`${o.label}: ${body}`] : []
    })

  return [row.contextLine, row.detail, row.holdsUpLine, ...options].filter(n => n !== null)
}

function statusOf(row: RowView): { text: string; tone: Tone } | null {
  const text = rowFeedbackText(row, 'terminal')
  const f = row.feedback
  if (text === null || f === null) return null
  const isGood = f.is === 'done' || (f.is === 'local' && f.result.state === 'done')

  return { text, tone: isFailure(f) ? 'bad' : isGood ? 'good' : 'muted' }
}

/** The selection after a change of rows: the row still selected, else the one now in its place, else the last. */
function selectionIn(order: readonly string[], ui: PaneUi): string | null {
  if (ui.selected !== null && order.includes(ui.selected)) return ui.selected
  return order[Math.min(ui.at, order.length - 1)] ?? null
}

/**
 * The screen for the tab: each running session under its label and host, newest wait first, then the ended sessions in
 * one fold that starts folded. Only the selected row shows its notes and buttons.
 */
export function paneScreen(tab: OthersTab, ui: PaneUi, agentOf: (ref: SessionRef) => string): PaneScreen {
  const ended = tab.ended && ui.isEndedOpen ? tab.ended.groups : []
  const rowsOf = (groups: readonly OthersGroup[]) => groups.flatMap(g => g.rows.map(r => r.id))
  const order = [...rowsOf(tab.running), ...(tab.ended ? [ENDED_FOLD] : []), ...rowsOf(ended)]
  const selected = selectionIn(order, ui)
  let buttons: PaneButton[] = []
  const lines: PaneLine[] = []
  const add = (g: OthersGroup) => {
    const count = g.isRunning ? waitingCount(g.rows.map(r => r.row)) : 0
    lines.push({ is: 'group', id: g.id, label: g.label, host: CLIENT_NAMES[g.host], count, isRunning: g.isRunning })
    for (const r of g.rows) {
      const isSelected = r.id === selected
      const isAllShown = ui.optionsShown.includes(r.id)
      const rowButtons = buttonsOf(r, isAllShown, agentOf(r))
      if (isSelected) buttons = rowButtons
      lines.push({
        is: 'row',
        id: r.id,
        type: r.row.type,
        title: r.row.title,
        notes: isSelected ? notesOf(r.row, isAllShown) : [],
        status: statusOf(r.row),
        isSelected,
        buttons: rowButtons,
        picked: Math.max(0, Math.min(ui.picked, rowButtons.length - 1)),
        field: ui.field?.rowId === r.id ? ui.field : null,
      })
    }
  }
  tab.running.forEach(add)
  if (tab.ended) {
    const text = `${tab.ended.title} (${tab.ended.count})`
    lines.push({ is: 'fold', id: ENDED_FOLD, text, isOpen: ui.isEndedOpen, isSelected: selected === ENDED_FOLD })
    if (ui.isEndedOpen) lines.push({ is: 'note', text: tab.ended.hint })
    ended.forEach(add)
  }
  const field = ui.field && order.includes(ui.field.rowId) ? ui.field : null

  return {
    title: TITLE,
    count: tab.count,
    lines,
    empty: order.length === 0 ? EMPTY : null,
    order,
    selected,
    buttons,
    picked: Math.max(0, Math.min(ui.picked, buttons.length - 1)),
    field,
  }
}
