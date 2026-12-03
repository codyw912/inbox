import type { LocalResult, PressKind } from '../types'
import { isSameSession } from './all-sessions'
import type { SessionRef } from './all-sessions'
import type { Feedback } from './feedback'
import { doneLabel } from './feedback'
import { HERDR_FORMAT } from './herdr'
import type { HerdrEnvelope } from './herdr'
import type { PressFile } from './herdr-press-file'
import { actionId } from './press-labels'
import type { RowPress } from './presses'
import type { RowView } from './rows'
import { NO_HOLDS, SETTLED_MS } from './timing'

/**
 * Presses the Others tab makes on another session's rows. The look sends each with `hooks/all-sessions.ts:sendPress`
 * to that session's press folder, and its row answers at once while the session's host applies it.
 */

/** How long a press to a running session waits for its host to record it before its row says it may not have arrived. */
export const OTHERS_PRESS_WAIT_MS = 60_000

/** What a press to a running session reads until its host records it. */
const SENDING_TEXT = 'Sending…'

/** What a press reads once it waited `OTHERS_PRESS_WAIT_MS` with no word from its session. */
const NOT_DELIVERED_TEXT = 'Not delivered yet: that session may be busy'

/**
 * The press's outcome as its session's file records it, `passed` when it records a later press and not this one, or
 * `failed` when its file could not be written, so no host can apply it.
 */
type OthersOutcome = { is: 'applied' | 'stale' | 'passed'; at: number } | { is: 'failed'; why: string; at: number }

/** A press made in the Others tab, from when it was pressed until its outcome has shown for `SETTLED_MS`. */
export type OthersPress = SessionRef & {
  pressId: string
  /** The Others row's id, unique across sessions. */
  rowId: string
  /** The item's own id in its session, which the press file carries. */
  itemId: string
  /** The pressed button's `actionId`, so that button draws out. */
  action: string
  /** The pressed button's label. */
  label: string
  kind: PressKind
  /** Whether a process ran the session when pressed. A press to an ended session waits for it to open again. */
  isRunning: boolean
  at: number
  /** The row as drawn when pressed, which stays in place with the press's result once its session closes the row. */
  row: RowView
  outcome: OthersOutcome | null
}

/** A row of the Others tab, as far as a press on it needs. */
type PressedRow = SessionRef & { id: string; itemId: string; isRunning: boolean; row: RowView }

/**
 * The button of an Others row that `p` presses, as every look sends it: an answer by its option and a step by its
 * number, since each option and step is its own button, and a reply whatever its text.
 */
export function pressedAction<A extends { press: RowPress }>(actions: readonly A[], p: RowPress): A | undefined {
  return actions.find(({ press: a }) => {
    if (a.action !== p.action) return false
    if (a.action === 'answer' && p.action === 'answer') return a.option === p.option
    if (a.action === 'step' && p.action === 'step') return a.step === p.step

    return true
  })
}

/**
 * The press of `action` on an Others row: the file to send to the row's session, and the presses pending with it. Null
 * while the same button's press is still out there, which the press ignores. `pressId` sorts by `now`, as the Herdr
 * look's press ids do, since a host applies its folder's presses oldest first.
 */
export function pressOthers(
  pending: readonly OthersPress[],
  target: PressedRow,
  action: { press: RowPress; label: string; kind: PressKind },
  now: number,
  pressId: string,
): { file: PressFile; pending: OthersPress[] } | null {
  const id = actionId(action.press)
  if (pending.some(p => p.rowId === target.id && p.action === id && p.outcome === null)) return null
  const press: OthersPress = {
    pressId,
    host: target.host,
    sessionId: target.sessionId,
    rowId: target.id,
    itemId: target.itemId,
    action: id,
    label: action.label,
    kind: action.kind,
    isRunning: target.isRunning,
    at: now,
    row: target.row,
    outcome: null,
  }
  const sent: RowPress = { ...action.press, id: target.itemId }
  const file: PressFile = { format: HERDR_FORMAT, id: pressId, pressedAt: now, press: sent, holds: NO_HOLDS }

  return { file, pending: [...pending, press] }
}

/**
 * The pending presses after a read of the shared sessions. A session's `lastPress` names the press its host applied
 * last, or found stale. A host applies presses oldest first, so one that names a later press passed this one without
 * saying how it went. A press's result shows for `SETTLED_MS`, then the row reads its session's own state. A press to a
 * session whose file is gone ends.
 */
export function settleOthers(
  pending: readonly OthersPress[],
  envelopes: readonly Pick<HerdrEnvelope, 'host' | 'sessionId' | 'lastPress'>[],
  now: number,
): OthersPress[] {
  return pending.flatMap(p => {
    if (p.outcome) return now - p.outcome.at > SETTLED_MS ? [] : [p]
    const e = envelopes.find(x => isSameSession(x, p))
    if (!e) return []
    const last = e.lastPress
    if (last?.id === p.pressId) return [{ ...p, outcome: { is: last.outcome, at: now } }]
    if (last && last.id > p.pressId) return [{ ...p, outcome: { is: 'passed' as const, at: now } }]

    return [p]
  })
}

/**
 * The pending presses once the file of the press `pressId` could not be written, as for a full disk: its row reads why
 * in red for `SETTLED_MS`, as `settleOthers` keeps any outcome, and its button can be pressed again at once, since no
 * host will apply it.
 */
export function failOthers(pending: readonly OthersPress[], pressId: string, why: string, now: number): OthersPress[] {
  return pending.map(p => (p.pressId === pressId ? { ...p, outcome: { is: 'failed', why, at: now } } : p))
}

const done = (p: OthersPress) => doneLabel({ action: p.action, text: p.label })

/**
 * What a pressed row reads. Until its session records the press: "Sending…", then after `OTHERS_PRESS_WAIT_MS` that it
 * may not have arrived, or, for an ended session, that it applies once the session opens again. Once recorded: the
 * row's own feedback from its session, which reads each kind of press as there, as "Explaining…" for Talk, else "✓"
 * and the done label. A stale press reads the shared stale note, a passed one as not confirmed, and one whose file
 * could not be written as not sent, with why.
 */
export function othersFeedback(p: OthersPress, own: Feedback | null, now: number): Feedback {
  const { outcome } = p
  if (!outcome) {
    if (!p.isRunning) return { is: 'queued', label: `${done(p)} once that session opens again`, at: p.at }
    return now - p.at < OTHERS_PRESS_WAIT_MS
      ? { is: 'sending', label: SENDING_TEXT, at: p.at }
      : { is: 'unconfirmed', label: NOT_DELIVERED_TEXT, at: p.at }
  }
  if (outcome.is === 'failed') return { is: 'notSent', reason: outcome.why, retry: null }
  if (outcome.is === 'stale') return { is: 'note', note: 'stale', at: outcome.at }
  if (outcome.is === 'passed') return { is: 'unconfirmed', label: `Not confirmed: ${p.label}`, at: outcome.at }

  return own ?? { is: 'done', label: done(p), at: outcome.at }
}

/**
 * How to open an ended session again, from its file's `reopen`: omp switches to its session file, and other hosts copy
 * the command that resumes it, run in its project folder.
 */
export type OpenSessionEffect = { is: 'switch'; file: string } | { is: 'copy'; text: string }

/** The Open session button, which runs `openSessionEffect` on this machine. */
export const OPEN_SESSION = { label: 'Open session', hotkey: 'o' } as const

const shellWord = (word: string) => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`)

/** What Open session does for a session, or null when its host left no way to open it again. */
export function openSessionEffect(e: Pick<HerdrEnvelope, 'reopen' | 'projectFolder'>): OpenSessionEffect | null {
  const { reopen } = e
  if (!reopen) return null
  if (reopen.kind === 'omp-session') return { is: 'switch', file: reopen.file }
  const command = reopen.argv.map(shellWord).join(' ')

  return { is: 'copy', text: e.projectFolder ? `cd ${shellWord(e.projectFolder)} && ${command}` : command }
}

/**
 * Open session's result as a Local press reads it: "Opening the session…" while pending, then "✓ Opened the session",
 * or "✓ Copied the command that opens it" with where to run it. `error` is undefined while it runs, null once it
 * worked, else why it could not.
 */
export function openSessionResult(effect: OpenSessionEffect, at: number, error?: string | null): LocalResult {
  const part =
    effect.is === 'switch'
      ? { kind: 'open' as const, name: 'the session', isCommand: false }
      : { kind: 'copy' as const, name: 'the command that opens it', isCommand: true }
  const state = error === undefined ? 'pending' : error === null ? 'done' : 'failed'

  return { state, parts: [{ ...part, error: error ?? null }], at }
}
