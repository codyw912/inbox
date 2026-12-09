import type { Closed, LastAction, Ledger, LocalResult, OpenedFile, Press } from '../types'
import { stepEffects, stepsOf } from './help-steps'
import type { HelpStep } from './help-steps'
import { closeFinding, closeItem, reopenFinding, reopenItem } from './ledger-close'
import { actionId, pressText } from './press-labels'
import { messages } from './press-messages'
import type { AnswerMessage, PressTexts } from './press-messages'
import type { Effect, PressResult } from './press-reducer'
import type { RowPress } from './presses'
import { isQuestionBack } from './ask-match'
import { goalPressed } from './goal-press'
import { GOAL_KEYS_ID } from './status-keys'

export function offersUndo(c: Pick<Closed, 'how'>): boolean {
  return c.how === 'done' || c.how === 'dismissed'
}

export function isUndoable(c: Pick<Closed, 'how' | 'isSentToAgent'>): boolean {
  return offersUndo(c) && !c.isSentToAgent
}

export function pendingResult(effects: Effect[], at: number, pressId?: string): LocalResult {
  return {
    state: 'pending',
    parts: effects.flatMap(e =>
      e.kind === 'send'
        ? []
        : [{ kind: e.kind, name: e.name, isCommand: e.kind === 'copy' && e.isCommand, error: null }],
    ),
    at,
    ...(pressId ? { pressId } : {}),
  }
}

export function localLast(
  last: LastAction | undefined,
  pressed: Pick<LastAction, 'action' | 'text'>,
  pending: LocalResult,
): LastAction {
  const result = { ...pending, action: pressed.action }

  return last && last.kind !== 'local' ? { ...last, result } : { kind: 'local', ...pressed, at: result.at, result }
}

export function retryOf(id: string, last: LastAction): RowPress | null {
  if (!/^[if]\d+$/.test(id)) return null
  const step = /^step-(\d+)$/.exec(last.action)
  if (step) return { action: 'step', id, step: Number(step[1]), label: last.text }
  switch (last.action) {
    case 'answer':
      return { action: 'answer', id, option: last.text }
    case 'explain':
    case 'compare':
    case 'address':
    case 'issue':
    case 'discuss':
      return { action: last.action, id }
    default:
      return null
  }
}

export function withLasts(
  lastActions: Record<string, LastAction>,
  lasts: Record<string, LastAction>,
  drop: string[],
  pressOrder?: number,
): Record<string, LastAction> {
  const merged = { ...lastActions }
  for (const [id, last] of Object.entries(lasts)) {
    const current = merged[id]
    if (pressOrder !== undefined && current?.pressOrder !== undefined && current.pressOrder > pressOrder) continue
    merged[id] = last
  }
  for (const id of drop) {
    const current = merged[id]
    if (pressOrder !== undefined && current?.pressOrder !== undefined && current.pressOrder > pressOrder) continue
    delete merged[id]
  }
  return merged
}

/** Whether `last` pressed this action and did not fail, so a press of it now repeats it. */
export function isRepeatOf(last: LastAction | undefined, action: string): boolean {
  return last?.action === action && last.kind !== 'local' && last.delivery?.state !== 'failed'
}

/** `previous` is the row's last press before this one. */
export function recordPress(
  kind: LastAction['kind'],
  action: string,
  text: string,
  ctx: { now: number; turnsStarted: number },
  previous?: LastAction,
): LastAction {
  return {
    kind,
    action,
    text,
    at: ctx.now,
    turnsStarted: ctx.turnsStarted,
    ...(isRepeatOf(previous, action) ? { isRepeat: true as const } : {}),
  }
}

/** `holdMs` is how long a Fix waits before it sends, so Undo can take it back: the settle window. */
export type PressContext = PressTexts & {
  now: number
  turnsStarted: number
  extraSteps: HelpStep[]
  holdMs: number
  /** How an answer waits before it sends, from the person's settings. Absent, it waits as a Fix does. */
  answerHold?: AnswerHold
  localPressId?: string
  /** The pressed row's files the person edited since they opened them, which Send edits names. */
  edited?: readonly OpenedFile[]
}

/** How long Undo can take an answer back, from the person's `undoSeconds`, and how long its message waits to leave. */
export type AnswerHold = { undoMs: number; holdMs: number }

/**
 * `last` with its message held for `holdMs`, until Undo ends. Nothing leaves until the host releases it. An answer
 * keeps how long its Undo lasts, which its delivery no longer says once it leaves. A task's Send edits keeps the
 * `edits` it names, which count as read once it reaches the agent.
 */
function held(
  last: LastAction,
  message: string,
  by: Press | null,
  now: number,
  hold: { holdMs: number; undoMs?: number },
  edits?: readonly OpenedFile[],
): LastAction {
  const undo = hold.undoMs === undefined ? {} : { undoMs: hold.undoMs }
  const named = edits === undefined ? {} : { edits: [...edits] }

  return { ...last, ...undo, delivery: { state: 'held', message, until: now + hold.holdMs, by, ...named } }
}

/** How the question that asked for a finding closes when the person presses the finding's Fix. */
const fixSentOutcome = (findingId: string) => `fix sent for ${findingId}`

export function isHeldSend(last: LastAction | undefined): boolean {
  return last?.delivery?.state === 'held'
}

/** Whether row `last`'s answer waits to go with the session's other answers as one message. */
export function isBatchedHeld(last: LastAction | undefined): boolean {
  return last?.delivery?.state === 'held' && last.delivery.isBatched === true
}

/**
 * Whether a second press on row `last` takes its message's place in the batch, as Undo and then that press would: an
 * answer to a question's does. A task's held reply does not: it stays in the batch, as `batchedReplyOf` keeps it.
 */
export function isReplacedInBatch(last: LastAction | undefined): boolean {
  return isBatchedHeld(last) && last?.kind === 'mark'
}

/**
 * Row `last`'s task reply waiting to go with the session's other answers: the press itself, or the reply it parked
 * when it sent its own message. Undefined when the row's last press holds no task reply in the batch.
 */
export function batchedReplyOf(last: LastAction | undefined): LastAction | undefined {
  if (last?.parked) return last.parked

  return isBatchedHeld(last) && last?.kind !== 'mark' ? last : undefined
}

/** Whether row `last` has a message waiting to go with the session's other answers, its own or a parked reply. */
export function isInBatch(last: LastAction | undefined): boolean {
  return isBatchedHeld(last) || last?.parked !== undefined
}

/** How many answers wait to go together, which the band and the Send answers button count. */
export function heldAnswerCount(lastActions: Record<string, LastAction>): number {
  return Object.values(lastActions).filter(isInBatch).length
}

export function pressed(ledger: Ledger, last: LastAction | undefined, p: RowPress, ctx: PressContext): PressResult {
  const stale = { stale: true as const }
  const answerMessage = ctx.answerMessage ?? messages.answer
  const record = (kind: LastAction['kind']): LastAction => ({
    ...recordPress(kind, actionId(p), pressText(p), ctx, last),
    ...(p.action === 'type' ? { reply: p.text.trim() } : {}),
  })
  const unchanged = { ledger, last: null, effects: [] }
  if (p.id === GOAL_KEYS_ID) return goalPressed(ledger, p, record, ctx.now)

  if (p.action === 'undo') {
    const isOpenFinding = ledger.findings.some(f => f.id === p.id)
    if (isOpenFinding && last?.action === 'address' && isHeldSend(last)) {
      const asker = ledger.closed.findLast(c => c.outcome === fixSentOutcome(p.id) && c.at === last.at)

      if (!asker) return { ...unchanged, dropLast: true }

      return { ...unchanged, ledger: reopenItem(ledger, asker.id), reopenedId: asker.id, dropLast: true }
    }
    if (isOpenFinding && last?.action === 'address' && !last.isKept)
      return { ...unchanged, last: { ...last, isKept: true } }
    // A task's reply held to go with the answers leaves the task open, so its Undo drops only the reply.
    const isOpenItem = ledger.items.some(i => i.id === p.id)
    if (isOpenItem && isHeldSend(last)) return { ...unchanged, dropLast: true }
    if (isOpenItem || isOpenFinding) return stale
    const closed = ledger.closed.findLast(c => c.id === p.id)
    const isHeldAnswer = closed?.how === 'answered' && isHeldSend(last) && last?.at === closed.at
    if (closed?.item && isHeldAnswer)
      return { ...unchanged, ledger: reopenItem(ledger, p.id), reopenedId: p.id, dropLast: true }
    if (closed?.item && isUndoable(closed)) return { ...unchanged, ledger: reopenItem(ledger, p.id), reopenedId: p.id }
    const closedFinding = ledger.closedFindings.findLast(f => f.id === p.id)
    if (closedFinding && isUndoable(closedFinding))
      return { ...unchanged, ledger: reopenFinding(ledger, p.id), reopenedId: p.id }
    return stale
  }

  const finding = ledger.findings.find(f => f.id === p.id)
  if (finding) {
    const sendFinding = (kind: 'talk' | 'handoff', text: string) => ({
      ledger,
      last: record(kind),
      effects: [{ kind: 'send' as const, text, by: null }],
    })
    switch (p.action) {
      case 'address': {
        const text = messages.finding(finding, 'address')
        const sent = { ledger, last: held(record('handoff'), text, null, ctx.now, ctx), effects: [] }
        const asker = ledger.items.find(i => i.id === finding.askedAs)

        return asker
          ? {
              ...sent,
              ledger: closeItem(ledger, asker.id, { how: 'update', outcome: fixSentOutcome(finding.id) }, ctx.now),
            }
          : sent
      }
      case 'issue':
        return sendFinding('handoff', messages.finding(finding, 'issue'))
      case 'explain':
        return sendFinding('talk', messages.finding(finding, 'explain'))
      case 'discuss':
        return sendFinding('talk', messages.finding(finding, 'discuss'))
      case 'type': {
        const words = p.text.trim()
        return words ? sendFinding('handoff', messages.finding(finding, 'typed', words)) : unchanged
      }
      case 'dismiss':
        return {
          ledger: closeFinding(ledger, p.id, { how: 'dismissed', outcome: 'dismissed' }, ctx.now),
          last: null,
          effects: [],
        }
      default:
        return stale
    }
  }

  const item = ledger.items.find(i => i.id === p.id)
  if (!item) return p.action === 'type' ? replyToClosed(ledger, p, record('handoff'), answerMessage) : stale
  const answered = (outcome: string, message = answerMessage(item, outcome), text?: string): PressResult => ({
    ledger: closeItem(ledger, item.id, { how: 'answered', outcome }, ctx.now),
    last: held(
      text === undefined ? record('mark') : { ...record('mark'), text },
      message,
      { id: item.id, action: 'answer' },
      ctx.now,
      ctx.answerHold ?? ctx,
    ),
    effects: [],
  })
  // In the together mode a reply to a task, and its Send edits, wait with the person's answers. The task stays open.
  const heldReply = (message: string, label?: string, edits?: readonly OpenedFile[]): PressResult => ({
    ledger,
    last: held(
      label === undefined ? record('handoff') : { ...record('handoff'), text: label },
      message,
      null,
      ctx.now,
      ctx.answerHold ?? ctx,
      edits,
    ),
    effects: [],
  })
  switch (p.action) {
    case 'answer':
      return item.options.includes(p.option) ? answered(p.option) : stale
    case 'type': {
      const words = p.text.trim()
      if (!words) return unchanged
      // A typed answer to a question waits with the person's other answers, as a pressed one does, and so does a reply
      // to a task. A question back goes at once.
      if (ctx.holdsTypedAnswers && !isQuestionBack(words, item.options))
        return item.kind === 'question' ? answered(words) : heldReply(messages.taskReply(item, words))
      const text = item.kind === 'question' ? answerMessage(item, words) : messages.taskReply(item, words)
      return { ledger, last: record('handoff'), effects: [{ kind: 'send', text, by: null }] }
    }
    case 'explain':
      return {
        ledger,
        last: record('talk'),
        effects: [{ kind: 'send', text: messages.explain(item), by: { id: item.id, action: 'explain' } }],
      }
    case 'compare':
      return {
        ledger,
        last: record('talk'),
        effects: [{ kind: 'send', text: messages.compare(item, ctx), by: { id: item.id, action: 'compare' } }],
      }
    case 'send-edits': {
      const edited = ctx.edited ?? []
      if (edited.length === 0) return stale
      const words = messages.edits(
        item,
        edited.map(f => f.path),
      )
      // Edits answer a question, so they wait with the person's other answers. A task stays open for the agent to close.
      const outcome = `Edited ${edited.map(f => f.name).join(', ')}`
      if (item.kind === 'question') return answered(outcome, answerMessage(item, words), outcome)
      const text = messages.taskReply(item, words)
      if (ctx.holdsTypedAnswers) return heldReply(text, outcome, edited)
      return { ledger, last: record('handoff'), effects: [{ kind: 'send', text, by: null }] }
    }
    case 'done':
      return { ledger: closeItem(ledger, item.id, { how: 'done', outcome: 'done' }, ctx.now), last: null, effects: [] }
    case 'dismiss':
      return {
        ledger: closeItem(ledger, item.id, { how: 'dismissed', outcome: 'dismissed' }, ctx.now),
        last: null,
        effects: [],
      }
    case 'step': {
      const step = stepsOf(item, ctx.extraSteps)[p.step]
      if (!step || step.label !== p.label) return stale
      const effects = stepEffects(item, step)
      if (effects.some(e => e.kind === 'send')) return { ledger, last: record('handoff'), effects }
      return {
        ledger,
        last: localLast(
          last,
          { action: actionId(p), text: pressText(p) },
          pendingResult(effects, ctx.now, ctx.localPressId),
        ),
        effects,
      }
    }
    default:
      return stale
  }
}

/** Only a held row's field sends a typed reply to a closed row. The ledger stays as it is. */
function replyToClosed(
  ledger: Ledger,
  p: Extract<RowPress, { action: 'type' }>,
  last: LastAction,
  answerMessage: AnswerMessage,
): PressResult {
  const words = p.text.trim()
  const closed = ledger.closed.findLast(c => c.id === p.id)?.item
  const record = ledger.closedFindings.findLast(f => f.id === p.id)
  const text = closed
    ? closed.kind === 'question'
      ? answerMessage(closed, words)
      : messages.taskReply(closed, words)
    : record
      ? messages.finding(record, 'typed', words)
      : null
  if (text === null) return { stale: true }
  if (!words) return { ledger, last: null, effects: [] }

  return { ledger, last, effects: [{ kind: 'send', text, by: null }] }
}
