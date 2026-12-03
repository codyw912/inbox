import type { Item } from '../types'
import { isRunning, isSameSession } from './all-sessions'
import type { SessionRef } from './all-sessions'
import type { HerdrEnvelope } from './herdr'
import type { RowView } from './rows'
import { sessionView } from './session-view'

/** Another running session's open items, as the shared inbox shows them. */
export type SessionGroup = SessionRef & {
  /** Where it runs and what it is for, as "inbox · tern-inbox · Inbox plugin". */
  label: string
  /** Where it runs, as "inbox · tern-inbox", which says where an answer went. */
  place: string
  /** Its open questions. */
  questions: Item[]
  /** Its open tasks, then its open findings, as its own look draws their rows. */
  rows: RowView[]
}

const oneLine = (text: string) =>
  text
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/**
 * Where the session runs, from what its host knows: the name of the folder it started in and its branch, those it
 * has. Empty when it has neither.
 */
function placeParts(e: HerdrEnvelope): string[] {
  const folder = e.session.place?.folder || e.projectFolder || ''
  const folderName = folder.split('/').filter(Boolean).at(-1) ?? ''

  return [folderName, e.session.place?.branch ?? ''].map(oneLine).filter(Boolean)
}

/**
 * The session's label: its folder's name, its branch and its Status title, those it has, joined by " · ". A session
 * with none of them is named by its agent, as "omp session".
 */
export function sessionLabel(e: HerdrEnvelope): string {
  const title = oneLine(e.session.ledger.overview?.head?.title ?? '')
  const parts = [...placeParts(e), title].filter(Boolean)

  return parts.length > 0 ? parts.join(' · ') : `${e.agent} session`
}

/** Where the session runs, as `sessionLabel` names it without its title, or the whole label when it has no place. */
export function placeLabel(e: HerdrEnvelope): string {
  const parts = placeParts(e)

  return parts.length > 0 ? parts.join(' · ') : sessionLabel(e)
}

/**
 * The open questions, tasks and findings of every session in `envelopes` but `thisSession` that a process runs, newest
 * write first, each with its label. A session with nothing open, or whose host ended it, is left out: no agent is
 * there to hear an answer to an ended one.
 */
export function otherSessions(
  envelopes: readonly HerdrEnvelope[],
  thisSession: SessionRef | null,
  isAlive: (pid: number) => boolean,
  now: number,
  settleWindowMs: number,
): SessionGroup[] {
  return envelopes
    .filter(e => !isSameSession(e, thisSession) && isRunning(e, isAlive))
    .toSorted((a, b) => b.writtenAt - a.writtenAt)
    .flatMap(e => {
      const { needsYou, findings } = sessionView(e.session, now, settleWindowMs)
      const questions = e.session.ledger.items.filter(i => i.kind === 'question')
      const rows = [...needsYou.tasks, ...findings.rows].filter(r => r.state.is !== 'settled')
      if (questions.length === 0 && rows.length === 0) return []

      return [{ host: e.host, sessionId: e.sessionId, label: sessionLabel(e), place: placeLabel(e), questions, rows }]
    })
}

/**
 * Why an answer to item `itemId` of `session` can no longer be sent, from the shared inbox's sessions as just read:
 * that session ended, or the item is no longer open there, as `otherSessions` shows it. Null while it waits there.
 */
export function whyNotOpen(
  envelopes: readonly HerdrEnvelope[],
  session: SessionRef,
  itemId: string,
  isAlive: (pid: number) => boolean,
  now: number,
  settleWindowMs: number,
): string | null {
  const e = envelopes.find(x => isSameSession(x, session))
  if (!e || !isRunning(e, isAlive)) return 'that session ended'
  const [g] = otherSessions([e], null, isAlive, now, settleWindowMs)
  const isOpen = g !== undefined && (g.questions.some(i => i.id === itemId) || g.rows.some(r => r.id === itemId))

  return isOpen ? null : 'that item is no longer open there'
}

/** How many open items the groups hold, which the band counts as waiting in other sessions. */
export const openCount = (groups: readonly SessionGroup[]): number =>
  groups.reduce((n, g) => n + g.questions.length + g.rows.length, 0)
