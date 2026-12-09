import type { Delivery, LastAction, OpenedFile, Session } from '../types'
import type { AnswersSetting } from './answers-setting'
import { isHandedOff } from './last-actions'
import { batchedReplyOf, isBatchedHeld, isInBatch } from './pressed'
import { withEditsSent } from './opened-files'
import { reopenOnFailure, withFailure, withUnconfirmed } from './press-reducer'
import { completedAttempt } from './session-presses'
import type { SendOutcome } from './session-presses'
import type { SessionHost } from './session-host'
import { earliestOf } from './timing'

type ReleaseHost<S extends Session> = Pick<
  SessionHost<S>,
  'now' | 'read' | 'update' | 'deliver' | 'prepare' | 'newId' | 'isDeliveryHeldUntilRun' | 'joinAnswers'
>

type Held = Extract<Delivery, { state: 'held' }>
/**
 * A row's held message: when it was pressed, and the task reply `parked` on the row when a later press on the task took
 * its place as the row's last press.
 */
type HeldRow = { id: string; at: number; held: Held; parked?: LastAction }

function heldRows(s: Session): HeldRow[] {
  return Object.entries(s.lastActions).flatMap(([id, last]) => {
    const { parked } = last
    if (parked?.delivery?.state === 'held') return [{ id, at: parked.at, held: parked.delivery, parked }]

    return last.delivery?.state === 'held' ? [{ id, at: last.at, held: last.delivery }] : []
  })
}

/** The rows held to go together as one message, in the order the person pressed them. */
function batchRows(s: Session): HeldRow[] {
  return heldRows(s)
    .filter(r => r.held.isBatched === true)
    .sort((a, b) => a.at - b.at)
}

/**
 * Whether the session's batch goes now: every Undo in it has ended, and no open question or task waits on the person.
 * One whose reply or answer waits in the batch counts as answered, and one handed off to the agent does not wait on
 * the person either. Only the person's Send answers sends it sooner.
 */
function isBatchDue(s: Session, now: number): boolean {
  const rows = batchRows(s)
  if (rows.length === 0 || rows.some(r => r.held.until > now)) return false

  return s.ledger.items.every(i => isInBatch(s.lastActions[i.id]) || isHandedOff(s.lastActions[i.id], s.presence))
}

/**
 * When a held message can next come due, so a host wakes then: a row held alone when its Undo ends, the batch when
 * every Undo in it has ended. Null when nothing is held, or the batch waits only on the person.
 */
export function nextHeldWakeAt(s: Session, now: number): number | null {
  const times = heldRows(s)
    .filter(r => r.held.isBatched !== true)
    .map(r => r.held.until)
  const batch = batchRows(s)
  if (batch.length > 0) times.push(Math.max(...batch.map(r => r.held.until)))

  return earliestOf(times.filter(t => t > now))
}

/**
 * `lasts` with each message a press just held set to go with the session's other answers, unless the setting is
 * `each`: an answer, and a reply or Send edits on a task. A Fix still goes alone.
 */
export function withBatch(lasts: Record<string, LastAction>, setting: AnswersSetting): Record<string, LastAction> {
  if (setting === 'each') return lasts

  return Object.fromEntries(
    Object.entries(lasts).map(([id, last]) => [
      id,
      last.delivery?.state === 'held' &&
      (last.delivery.by?.action === 'answer' || last.action === 'type' || last.action === 'send-edits')
        ? { ...last, delivery: { ...last.delivery, isBatched: true as const } }
        : last,
    ]),
  )
}

/**
 * `lasts` with row `id`'s task reply that waited in the batch before its press, `before`, still in it. A second reply
 * held for the batch joins it, the earlier message first with a blank line between, so nothing typed is lost. The
 * joined reply keeps the first reply's time, so it goes in the batch where the row was first answered. A press that
 * sends its own message, as Explain, parks it on the new last press. A press that keeps the row's last press, as Open
 * file, keeps it as it was.
 */
export function withBatchedReplyKept(
  lasts: Record<string, LastAction>,
  id: string,
  before: LastAction | undefined,
): Record<string, LastAction> {
  const next = lasts[id]
  const reply = batchedReplyOf(before)
  if (!next || reply?.delivery?.state !== 'held' || next.parked) return lasts
  const held = next.delivery
  if (held?.state !== 'held') return { ...lasts, [id]: { ...next, parked: reply } }
  if (next.at === reply.at && held.message === reply.delivery.message && held.until === reply.delivery.until)
    return lasts
  const joined = (a: string | undefined, b: string | undefined) =>
    a === undefined ? b : b === undefined ? a : `${a}\n\n${b}`
  const edits = [...new Map([...(reply.delivery.edits ?? []), ...(held.edits ?? [])].map(f => [f.path, f])).values()]
  const words = joined(reply.reply, next.reply)

  return {
    ...lasts,
    [id]: {
      ...next,
      at: reply.at,
      ...(words === undefined ? {} : { reply: words }),
      delivery: {
        ...held,
        message: `${reply.delivery.message}\n\n${held.message}`,
        ...(edits.length > 0 ? { edits } : {}),
      },
    },
  }
}

/** How each row a release sent went, by row id. */
type Released = Record<string, SendOutcome>

/**
 * Sends each answer and Fix whose Undo window has passed, as its press would have sent it: one that goes alone by
 * itself, and the batch as one message once it is due. Undo drops a held press before this runs, so it sends nothing.
 * A refused answer reopens its question, as a refused press does. Returns how each row it sent went.
 */
export async function releaseHeldSends<S extends Session>(host: ReleaseHost<S>, current?: S): Promise<Released> {
  const s = current ?? (await host.read())
  const now = await host.now()
  const dueAlone = heldRows(s).filter(r => r.held.isBatched !== true && r.held.until <= now)
  let released: Released = {}
  for (const { id } of dueAlone) released = { ...released, ...(await releaseOne(host, id, false)) }

  return isBatchDue(s, now) ? { ...released, ...(await releaseBatch(host, false)) } : released
}

/**
 * Sends row `id`'s message, held alone, now, before Undo's window ends. A second press on the row replaces its last
 * press, so the held message goes first or it would never go. A message held for the batch stays: a second press on a
 * question's answer replaces it, and one on a task keeps its reply in the batch, as `withBatchedReplyKept` says.
 */
export async function releaseHeldSendEarly<S extends Session>(host: ReleaseHost<S>, id: string): Promise<void> {
  if (!isBatchedHeld((await host.read()).lastActions[id])) await releaseOne(host, id, true)
}

/** The person's Send answers: the session's batch goes now, whatever still waits on them and whatever Undo is left. */
export async function sendHeldAnswers<S extends Session>(host: ReleaseHost<S>): Promise<void> {
  await releaseBatch(host, true)
}

/**
 * Marks a held row Not sent with `reason`, and reopens an answer it closed, as a refused send does. A parked task reply
 * takes the row back, so the row reads that its reply was not sent.
 */
function refusedHeld<S extends Session>(s: S, id: string, reason: string): S {
  const last = s.lastActions[id]
  const held = last?.parked ?? last
  if (held?.delivery?.state !== 'held') return s

  return {
    ...s,
    lastActions: { ...s.lastActions, [id]: { ...held, delivery: { state: 'failed', reason } } },
    ledger: held.kind === 'mark' ? reopenOnFailure(s.ledger, id, held.at) : s.ledger,
  }
}

/**
 * A held send that left: its delivery id, its text, and each of its rows with when it was pressed, the edits a task's
 * Send edits named, and the task reply it sent from where a later press parked it.
 */
type Attempt = {
  deliveryId: string
  text: string
  rows: { id: string; at: number; edits?: OpenedFile[]; parked?: LastAction }[]
}

/** The batch's held messages as one message, a blank line between, unless the host words them its own way. */
const joinedAnswers = (messages: string[]) => [{ text: messages.join('\n\n'), indexes: messages.map((_m, n) => n) }]

async function releaseOne<S extends Session>(host: ReleaseHost<S>, id: string, isEarly: boolean): Promise<Released> {
  return release(host, [id], async s => {
    const held = s.lastActions[id]?.delivery
    const now = await host.now()

    return held?.state === 'held' && (held.until <= now || isEarly) ? heldRows(s).filter(r => r.id === id) : []
  })
}

async function releaseBatch<S extends Session>(host: ReleaseHost<S>, isEarly: boolean): Promise<Released> {
  const ids = batchRows(await host.read()).map(r => r.id)
  return release(host, ids, async s => (isEarly || isBatchDue(s, await host.now()) ? batchRows(s) : []))
}

/**
 * Sends the rows `pick` finds held in the saved session: their held messages in press order, each one as its press
 * made it, joined as the host's `joinAnswers` says, by default as one message with a blank line between. The rows of a
 * message share its delivery, so a refusal marks each one Not sent. `ids` are the rows a refusal before anything
 * leaves marks. Returns how each row it sent went.
 */
async function release<S extends Session>(
  host: ReleaseHost<S>,
  ids: string[],
  pick: (s: S) => Promise<HeldRow[]>,
): Promise<Released> {
  let attempts: Attempt[] = []
  const started = host.update(async s => {
    // A host may run the change again on a newer session, where Undo or another release already took the rows.
    attempts = []
    const rows = await pick(s)
    if (rows.length === 0) return s
    await host.prepare?.(s)
    const now = await host.now()
    const state = host.isDeliveryHeldUntilRun ? ('queued' as const) : ('unconfirmed' as const)
    const parts = (host.joinAnswers ?? joinedAnswers)(rows.map(r => r.held.message))
    attempts = parts.map(part => {
      const of = part.indexes.map(n => rows[n]!)
      return {
        deliveryId: host.newId(),
        text: part.text,
        rows: of.map(r => ({
          id: r.id,
          at: r.at,
          ...(r.held.edits ? { edits: r.held.edits } : {}),
          ...(r.parked ? { parked: r.parked } : {}),
        })),
      }
    })
    // A parked reply leaves the row's last press as it is: the press that parked it keeps its own delivery.
    const sending = attempts.flatMap(a =>
      a.rows.map(({ id, parked }) => {
        const { parked: _sent, ...last } = s.lastActions[id]!
        return [id, parked ? last : { ...last, delivery: { state, message: a.text, id: a.deliveryId } }] as const
      }),
    )
    const sent = attempts.map(a => {
      const first = rows.find(r => r.id === a.rows[0]!.id)!
      return {
        text: a.text,
        press: a.rows.length === 1 ? first.held.by : null,
        at: now,
        row: first.id,
        queuedId: null,
        pressedAt: first.at,
        deliveryId: a.deliveryId,
        phase: 'attempting' as const,
      }
    })

    return { ...s, lastActions: { ...s.lastActions, ...Object.fromEntries(sending) }, sent: [...s.sent, ...sent] }
  })
  // A host that cannot prepare the send, as a Codex with no CLI to run, refuses it before anything leaves.
  const why = await started.then(
    () => null,
    (err: unknown) => (err instanceof Error ? err.message : String(err)),
  )
  if (why !== null) {
    await host.update(s => ids.reduce((next, id) => refusedHeld(next, id, why), s))
    return Object.fromEntries(ids.map(id => [id, { state: 'rejected', reason: why }]))
  }
  const released: Released = {}
  for (const sending of attempts) {
    const outcome = await deliverAttempt(host, sending)
    for (const { id } of sending.rows) released[id] = outcome
  }

  return released
}

/** Delivers one message a release made, records how it went on each of its rows, and returns how it went. */
async function deliverAttempt<S extends Session>(host: ReleaseHost<S>, sending: Attempt): Promise<SendOutcome> {
  const outcome: SendOutcome = await host
    .deliver(await host.read(), sending.text, sending.deliveryId)
    .catch((err: unknown) => ({ state: 'unconfirmed', reason: err instanceof Error ? err.message : String(err) }))
  await host.update(s => {
    const after = completedAttempt(s, sending.deliveryId, outcome)
    if (outcome.state === 'unconfirmed')
      return { ...after, lastActions: withUnconfirmed(after.lastActions, sending.text, undefined, sending.deliveryId) }
    // A task's edits count as read once they reached the agent.
    if (outcome.state !== 'rejected')
      return sending.rows.reduce((next, { id, edits }) => (edits ? withEditsSent(next, id, edits) : next), after)

    return sending.rows.reduce((next, { id, at, parked }) => {
      // A refused parked reply takes its row back, so it reads Not sent, unless the row holds a newer message.
      if (parked) {
        const current = next.lastActions[id]
        if (isInBatch(current) || current?.delivery?.state === 'held') return next
        const failed = { state: 'failed' as const, reason: outcome.reason, id: sending.deliveryId }

        return { ...next, lastActions: { ...next.lastActions, [id]: { ...parked, delivery: failed } } }
      }
      const lastActions = withFailure(next.lastActions, [id], at, outcome.reason, sending.deliveryId)
      const last = lastActions[id]
      const isRowFailed = last?.delivery?.state === 'failed' && last.delivery.id === sending.deliveryId

      return {
        ...next,
        lastActions,
        ledger: isRowFailed && last.kind === 'mark' ? reopenOnFailure(next.ledger, id, at) : next.ledger,
      }
    }, after)
  })

  return outcome
}
