import { footerActions, rowKeyPlan } from '../../hooks/action-plan'
import type { PlannedKey } from '../../hooks/action-plan'
import type { SessionRef } from '../../hooks/all-sessions'
import { CLIENT_NAMES } from '../../hooks/client-names'
import type { EarlierLine } from '../../hooks/earlier-answers'
import { isFailure, rowFeedbackText } from '../../hooks/feedback'
import { OPEN_SESSION } from '../../hooks/others-presses'
import type { OthersGroup, OthersRow, OthersTab } from '../../hooks/others-tab'
import { actionLabel, replyHint, waitingCount } from '../../hooks/rows'
import type { ActionEmphasis, RowView } from '../../hooks/rows'
import { duration } from '../../hooks/text'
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

/** An answer as the open row lists it: what picking it does, and for the recommended one the agent's reason. */
type PaneOption = { label: string; note: string | null; isRec: boolean; reason: string | null }

/** What the selected row shows under its title, each part only when it has one. */
type RowBody = {
  /**
   * Why it was asked: the record's context, else the agent's own words that asked it, which a front end quotes. Until
   * the person opens it, a front end shows only its first lines.
   */
  why: { text: string; isQuoted: boolean; isOpen: boolean } | null
  /** A task's or finding's detail. */
  detail: string | null
  options: PaneOption[]
  /** The person's answer to a similar question before. */
  earlier: EarlierLine | null
  /** "Holds up" and the subjects it holds up. */
  holdsUp: string | null
}

export type PaneLine =
  | { is: 'group'; id: string; label: string; host: string; about: string | null; count: number; isRunning: boolean }
  | {
      is: 'row'
      id: string
      type: RowType
      title: string
      /** The answer the agent recommends, which a row that is not selected shows after its title. */
      rec: string | null
      /** How long it has waited, as "5m". */
      age: string | null
      /** The selected row's body; null on every other row, which shows one line. */
      body: RowBody | null
      status: { text: string; tone: Tone } | null
      isSelected: boolean
      /** The row's buttons, which a front end draws on the selected row only. */
      buttons: PaneButton[]
      /** The picked button's index on the selected row. */
      picked: number
      /** The row's reply field while it is open. */
      field: Field | null
    }
  | { is: 'fold'; id: string; text: string; isOpen: boolean; isSelected: boolean }
  | { is: 'note'; text: string }

/**
 * What the person changed in the screen: the selection, the picked button, the open folds (the ended sessions', and
 * each session's findings), the reply field, which rows show every option and which show the whole of why they were
 * asked.
 */
export type PaneUi = {
  selected: string | null
  /** The selection's place in the order, which picks the next selection once the selected row leaves. */
  at: number
  picked: number
  /** The folds the person opened, by id: `ENDED_FOLD` and `findingsFold` ids. Every fold starts shut. */
  openFolds: string[]
  field: Field | null
  /** Reply fields the person left by selecting something else, each kept until they come back to its row. */
  drafts: Field[]
  optionsShown: string[]
  whyShown: string[]
}

export const NEW_UI: PaneUi = {
  selected: null,
  at: 0,
  picked: 0,
  openFolds: [],
  field: null,
  drafts: [],
  optionsShown: [],
  whyShown: [],
}

/** The fold holding a session's findings, which can wait, so its questions and tasks stay on top. */
const findingsFold = (groupId: string) => `findings:${groupId}`

/** `ui` with the fold `id` opened when it was shut, or shut when it was open. */
/**
 * `ui` with `id` selected at `at`. A reply field open on another row is kept as a draft rather than sent or lost, so
 * Enter never sends text out of sight, and a draft the row had comes back open.
 */
export function selectedAt(ui: PaneUi, id: string, at: number): PaneUi {
  const left = ui.field && ui.field.rowId !== id ? ui.field : null
  const drafts = left ? [...ui.drafts.filter(d => d.rowId !== left.rowId), left] : ui.drafts
  const field = ui.field?.rowId === id ? ui.field : (drafts.find(d => d.rowId === id) ?? null)

  return { ...ui, selected: id, at, picked: 0, field, drafts: drafts.filter(d => d.rowId !== id) }
}

export function foldToggled(ui: PaneUi, id: string): PaneUi {
  const isOpen = ui.openFolds.includes(id)

  return { ...ui, openFolds: isOpen ? ui.openFolds.filter(f => f !== id) : [...ui.openFolds, id] }
}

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
  /** The selected row's footer actions, which a front end draws in its footer, not on the row: none while a field is open. */
  footer: PaneButton[]
}

/** A planned key as a pane button. */
function plannedButton(row: RowView, k: PlannedKey, agent: string): PaneButton {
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

  return { label: actionLabel(action), hotkey: k.hotkey ?? null, emphasis: action.emphasis, isOut: action.isOut, does }
}

/** A row's own buttons in `rowKeyPlan`'s order, then Open session on an ended session's row. */
function buttonsOf(r: OthersRow, isAllShown: boolean, agent: string): PaneButton[] {
  const planned = rowKeyPlan(r.row, isAllShown).map(k => plannedButton(r.row, k, agent))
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

/** The open row's body: why it was asked, its detail, every answer with its note, the earlier answer and Holds up. */
function bodyOf(row: RowView, isWhyOpen: boolean): RowBody {
  const item = row.item
  const isOpen = row.state.is === 'open'
  // The buttons already name each answer, so the list shows only when an answer has a note or a reason.
  const hasNotes = !!item?.recReason || Object.keys(item?.optionDescriptions ?? {}).length > 0
  const options = isOpen && item && row.type === 'question' && hasNotes ? item.options : []

  return {
    why: row.contextLine ? { text: row.contextLine, isQuoted: !item?.context, isOpen: isWhyOpen } : null,
    detail: row.detail,
    options: options.map(label => {
      const isRec = item!.rec === label

      return {
        label,
        note: item!.optionDescriptions?.[label] ?? null,
        isRec,
        reason: isRec ? (item!.recReason ?? null) : null,
      }
    }),
    earlier: row.earlierLine,
    holdsUp: row.holdsUpLine,
  }
}

function statusOf(row: RowView): { text: string; tone: Tone } | null {
  const text = rowFeedbackText(row, 'terminal')
  const f = row.feedback
  if (text === null || f === null) return null
  const isGood = f.is === 'done' || (f.is === 'local' && f.result.state === 'done')

  return { text, tone: isFailure(f) ? 'bad' : isGood ? 'good' : 'muted' }
}

/**
 * The selection after a change of rows: the row still selected, else the one now in its place, else the last. Before
 * the person moved it, the first row still waiting, so the pane opens on a question it can show whole.
 */
function selectionIn(order: readonly string[], ui: PaneUi, firstWaiting: string | undefined): string | null {
  if (ui.selected !== null && order.includes(ui.selected)) return ui.selected
  if (ui.selected === null && firstWaiting !== undefined) return firstWaiting

  return order[Math.min(ui.at, order.length - 1)] ?? null
}

/**
 * The screen for the tab at `now`: each running session under its place, host and what it works on, newest wait first,
 * its questions and tasks, then its findings in a fold that starts shut; then the ended sessions in one fold that starts
 * shut. Every row shows one line but the selected one, which opens to its body and buttons.
 */
export function paneScreen(tab: OthersTab, ui: PaneUi, agentOf: (ref: SessionRef) => string, now: number): PaneScreen {
  const isOpen = (id: string) => ui.openFolds.includes(id)
  const isEndedOpen = isOpen(ENDED_FOLD)
  const ended = tab.ended && isEndedOpen ? tab.ended.groups : []
  const split = (g: OthersGroup) => ({
    asks: g.rows.filter(r => r.row.type !== 'finding'),
    finds: g.rows.filter(r => r.row.type === 'finding'),
  })
  const orderOf = (groups: readonly OthersGroup[]) =>
    groups.flatMap(g => {
      const { asks, finds } = split(g)
      const fold = findingsFold(g.id)
      return [...asks.map(r => r.id), ...(finds.length ? [fold] : []), ...(isOpen(fold) ? finds.map(r => r.id) : [])]
    })
  const order = [...orderOf(tab.running), ...(tab.ended ? [ENDED_FOLD] : []), ...orderOf(ended)]
  const firstWaiting = tab.running.flatMap(g => split(g).asks).find(r => r.row.state.is === 'open')?.id
  const selected = selectionIn(order, ui, firstWaiting)
  let buttons: PaneButton[] = []
  let footer: PaneButton[] = []
  const lines: PaneLine[] = []
  const addRow = (r: OthersRow) => {
    const isSelected = r.id === selected
    const rowButtons = buttonsOf(r, ui.optionsShown.includes(r.id), agentOf(r))
    if (isSelected) {
      buttons = rowButtons
      footer = footerActions(r.row).map(k => plannedButton(r.row, k, agentOf(r)))
    }
    const { row } = r
    lines.push({
      is: 'row',
      id: r.id,
      type: row.type,
      title: row.title,
      rec: row.state.is === 'open' ? (row.item?.rec ?? null) : null,
      age: row.at === null ? null : duration(now - row.at),
      body: isSelected ? bodyOf(row, ui.whyShown.includes(r.id)) : null,
      status: statusOf(row),
      isSelected,
      buttons: rowButtons,
      picked: Math.max(0, Math.min(ui.picked, rowButtons.length - 1)),
      field: ui.field?.rowId === r.id ? ui.field : null,
    })
  }
  const add = (g: OthersGroup) => {
    const count = g.isRunning ? waitingCount(g.rows.map(r => r.row)) : 0
    const host = CLIENT_NAMES[g.host]
    lines.push({ is: 'group', id: g.id, label: g.place, host, about: g.about, count, isRunning: g.isRunning })
    const { asks, finds } = split(g)
    asks.forEach(addRow)
    if (finds.length === 0) return
    const id = findingsFold(g.id)
    const text = `Findings (${finds.length})`
    lines.push({ is: 'fold', id, text, isOpen: isOpen(id), isSelected: selected === id })
    if (isOpen(id)) finds.forEach(addRow)
  }
  tab.running.forEach(add)
  if (tab.ended) {
    const text = `${tab.ended.title} (${tab.ended.count})`
    lines.push({ is: 'fold', id: ENDED_FOLD, text, isOpen: isEndedOpen, isSelected: selected === ENDED_FOLD })
    if (isEndedOpen) lines.push({ is: 'note', text: tab.ended.hint })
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
    footer: field ? [] : footer,
  }
}
