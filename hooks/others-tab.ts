import type { LocalResult } from '../types'
import { isRunning, isSameSession } from './all-sessions'
import type { SessionRef } from './all-sessions'
import { placeLabel, sessionAbout, sessionLabel } from './all-sessions-view'
import type { HerdrEnvelope } from './herdr'
import { othersFeedback, openSessionEffect } from './others-presses'
import type { OpenSessionEffect, OthersPress } from './others-presses'
import { actionId } from './press-labels'
import type { RowView } from './rows'
import { sessionView } from './session-view'

/** A row of the Others tab: another session's open question, task or finding, as that session's own look builds it. */
export type OthersRow = SessionRef & {
  /**
   * Unique across sessions, as `<host>:<session id>/<item id>`. The row's `row.id` is the same, and its buttons' presses
   * carry `itemId`.
   */
  id: string
  itemId: string
  isRunning: boolean
  /**
   * The row with its buttons in their order and labels, which a look plans with `hooks/action-plan.ts:rowKeyPlan`, and
   * the feedback of a press made here. An ended session's row offers Dismiss alone.
   */
  row: RowView
  /** What Open session does on an ended session's row, drawn after its buttons as `OPEN_SESSION`, or null. */
  openSession: OpenSessionEffect | null
}

/** One other session in the Others tab, headed by its label. */
export type OthersGroup = SessionRef & {
  /** Unique across sessions, as `<host>:<session id>`. */
  id: string
  /** As "inbox · tern-inbox · Inbox plugin". */
  label: string
  /** As "inbox · tern-inbox", which says where a press went. */
  place: string
  /** What it works on, from its Status head, as `sessionAbout` writes it, or null. */
  about: string | null
  isRunning: boolean
  /** When its newest open item arrived, else when its host last wrote it. */
  at: number
  rows: OthersRow[]
}

/** The ended sessions' fold, which a look draws folded until the person opens it. */
type EndedFold = { title: string; hint: string; count: number; groups: OthersGroup[] }

export type OthersTab = {
  /** Other running sessions, newest wait first. */
  running: OthersGroup[]
  /** Sessions whose host ended them within `hooks/all-sessions.ts:ENDED_KEPT_MS`, newest first, or null when none. */
  ended: EndedFold | null
  /** The running sessions' open items, which the tab's badge and the band count. */
  count: number
}

const ENDED_TITLE = 'Ended sessions'
const ENDED_HINT = 'No agent runs these now, so only Dismiss is sent. Open session to answer there.'

/** An Others group's id, unique across sessions: its host's, then its session's. */
const othersGroupId = (s: SessionRef) => `${s.host}:${s.sessionId}`

const TYPE_ORDER: readonly RowView['type'][] = ['question', 'task', 'finding']

/** `rows` with each of `kept` placed after the last row of its type or an earlier one, so it stays in its block. */
function withKept(rows: OthersRow[], kept: OthersRow[]): OthersRow[] {
  const out = [...rows]
  for (const k of kept) {
    const rank = TYPE_ORDER.indexOf(k.row.type)
    out.splice(out.findLastIndex(x => TYPE_ORDER.indexOf(x.row.type) <= rank) + 1, 0, k)
  }

  return out
}

type OthersInput = {
  envelopes: readonly HerdrEnvelope[]
  /** The session the look shows, which the tab leaves out, or null. */
  thisSession: SessionRef | null
  isAlive: (pid: number) => boolean
  now: number
  settleWindowMs: number
  /** The presses made in the Others tab, from `pressOthers` and `settleOthers`. */
  presses: readonly OthersPress[]
  /** Open session's results, from `openSessionResult`, by Others row id. */
  opened?: Readonly<Record<string, LocalResult>>
}

function groupOf(e: HerdrEnvelope, input: OthersInput): { group: OthersGroup; open: number } | null {
  const { now, opened = {} } = input
  const running = isRunning(e, input.isAlive)
  const view = sessionView(e.session, now, input.settleWindowMs)
  const own = [...view.needsYou.questions, ...view.needsYou.tasks, ...view.findings.rows].filter(
    r => r.state.is !== 'settled',
  )
  const presses = input.presses.filter(p => isSameSession(p, e)).toSorted((a, b) => a.at - b.at)
  const groupId = othersGroupId(e)
  const openSession = running ? null : openSessionEffect(e)
  const othersRow = (id: string, itemId: string, row: RowView): OthersRow => ({
    id,
    host: e.host,
    sessionId: e.sessionId,
    itemId,
    isRunning: running,
    row: { ...row, id },
    openSession,
  })
  const rows = own.map(r => {
    const o = othersRow(`${groupId}/${r.id}`, r.id, r)
    const onRow = presses.filter(p => p.rowId === o.id)
    const last = onRow.at(-1)
    const actions = (running ? r.actions : r.actions.filter(a => a.press.action === 'dismiss')).map(a => ({
      ...a,
      isOut: a.isOut || onRow.some(p => p.outcome === null && p.action === actionId(a.press)),
    }))
    const feedback = last ? othersFeedback(last, r.feedback, now) : r.feedback

    return { ...o, row: { ...o.row, feedback, actions, optionDescriptions: running ? r.optionDescriptions : [] } }
  })
  const latest = new Map(presses.filter(p => !rows.some(r => r.id === p.rowId)).map(p => [p.rowId, p]))
  const kept = [...latest.values()].map(p => {
    const o = othersRow(p.rowId, p.itemId, p.row)
    return { ...o, row: { ...o.row, feedback: othersFeedback(p, null, now), actions: [], optionDescriptions: [] } }
  })
  const all = withKept(rows, kept).map(r =>
    opened[r.id] ? { ...r, row: { ...r.row, feedback: { is: 'local' as const, result: opened[r.id]! } } } : r,
  )
  if (all.length === 0) return null
  const at = Math.max(0, ...own.map(r => r.at ?? 0)) || e.writtenAt
  const group = {
    id: groupId,
    host: e.host,
    sessionId: e.sessionId,
    label: sessionLabel(e),
    place: placeLabel(e),
    about: sessionAbout(e),
    isRunning: running,
    at,
  }

  return { group: { ...group, rows: all }, open: own.length }
}

/**
 * The Others tab: the open questions, tasks and findings of every session in the shared inbox but `thisSession`, grouped by
 * session, each row built as that session's own look builds it, with the feedback of the presses made here. Running
 * sessions come first, newest wait first, then the ended ones in one fold, newest first. A row a press here closed
 * stays in place with its result until `settleOthers` drops the press.
 */
export function othersTab(input: OthersInput): OthersTab {
  const built = input.envelopes.filter(e => !isSameSession(e, input.thisSession)).flatMap(e => groupOf(e, input) ?? [])
  const running = built.filter(b => b.group.isRunning).toSorted((a, b) => b.group.at - a.group.at)
  const ended = input.envelopes
    .filter(e => built.some(b => !b.group.isRunning && isSameSession(b.group, e)))
    .toSorted((a, b) => b.writtenAt - a.writtenAt)
    .map(e => built.find(b => isSameSession(b.group, e))!.group)

  return {
    running: running.map(b => b.group),
    ended:
      ended.length > 0
        ? { title: ENDED_TITLE, hint: ENDED_HINT, count: ended.reduce((n, g) => n + g.rows.length, 0), groups: ended }
        : null,
    count: running.reduce((n, b) => n + b.open, 0),
  }
}
