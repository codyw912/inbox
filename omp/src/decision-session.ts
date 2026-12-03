import type { SessionRef } from '../../hooks/all-sessions'
import type { SessionGroup } from '../../hooks/all-sessions-view'
import type { RowPress } from '../../hooks/presses'
import type { RowView } from '../../hooks/rows'
import { isUnattended, sessionIdOf, type OmpContext } from './host-context'
import { questionsOf, sendReplies, type Reply, type ReplyHost } from './decision-replies'
import type { OmpState } from './state'

export type Question = ReturnType<typeof questionsOf>[number]

/** The other sessions of the shared inbox, which review shows after this session's items and sends presses to. */
export type SharedReview = {
  /** Shows the other running sessions but `id` that have open items, at once and on each change, until `signal` aborts. */
  follow(id: string, show: (others: SessionGroup[]) => void, signal: AbortSignal): void
  /** Writes `press` for the omp, Claude Code or Codex that runs `session`, which applies it. */
  send(session: SessionRef, press: RowPress): Promise<void>
  /**
   * Reads the other sessions again, and resolves why an answer to item `itemId` of `session` can no longer be sent
   * there, or null while it can.
   */
  whyClosed(): Promise<(session: SessionRef, itemId: string) => string | null>
}

/** What review needs beyond the questions: the tasks and findings, and their presses. */
export type ReviewHost = ReplyHost & {
  /** The open tasks, then the open findings, of a saved state, as the panel draws their rows. */
  rows(s: OmpState): RowView[]
  /** Presses a task's or finding's action. Resolves with why it failed, or null. */
  press(p: RowPress): Promise<string | null>
  /** The shared inbox's other sessions. Without a shared inbox, review shows only this session. */
  shared?: SharedReview
}

/**
 * What the person answered in review: the replies to questions, sent together, the presses on rows, and the presses
 * for other sessions' items, in order, with where each goes.
 */
export type Answers = {
  replies: Reply[]
  presses: { press: RowPress; label: string }[]
  sent: { session: SessionRef; place: string; press: RowPress }[]
}

/** The open questions, tasks and findings of the current omp session. Only answering writes to its ledger. */
export class DecisionSession {
  questions: Question[] = []
  /** The open tasks, then the open findings. Review shows them after the questions. */
  rows: RowView[] = []
  /** The other running sessions with open items. Review shows them after this session's. */
  others: SessionGroup[] = []
  busy = false
  open = false
  private listeners = new Set<() => void>()
  readonly lifetime = new AbortController()

  constructor(private host: ReviewHost) {}

  subscribe(fn: () => void) {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  redraw() {
    for (const fn of this.listeners) fn()
  }

  /** Whether anything waits on the person here or in another session, which the band's summary line counts. */
  get isWaiting() {
    return this.questions.length > 0 || this.others.length > 0
  }

  showOthers(others: SessionGroup[]) {
    this.others = others
    this.redraw()
  }

  saved(state: OmpState) {
    this.questions = questionsOf(state)
    this.rows = this.host.rows(state)
    this.redraw()
  }

  /**
   * Sends the replies as one message, then runs the presses in order. Resolves with what to tell the person: what was
   * sent and done, or why something was not.
   */
  async answer({ replies, presses, sent }: Answers): Promise<string> {
    if (this.busy || this.lifetime.signal.aborted) return ''
    this.busy = true
    const said: string[] = []
    try {
      if (replies.length > 0) {
        try {
          await sendReplies(this.host, replies)
          said.push(replies.length === 1 ? 'Sent your reply.' : `Sent ${replies.length} replies together.`)
        } catch (error) {
          said.push(error instanceof Error ? error.message : String(error))
        }
      }
      for (const { press, label } of presses) {
        const error = await this.host.press(press).catch((e: unknown) => (e instanceof Error ? e.message : String(e)))
        said.push(error ?? `✓ ${label}`)
      }
      said.push(...(await this.send(sent)))
    } finally {
      this.busy = false
      this.redraw()
    }
    return said.join(' · ')
  }

  /**
   * Writes the presses for other sessions, in order, and says where each session's went. The sessions are read again
   * first, as the card may have stayed open while an item was answered elsewhere or its session ended: a press for an
   * item no longer open in a running session is not sent, and says why. Once one for a session fails, the rest for it
   * are not sent: a note must not reach an item whose answer did not.
   */
  private async send(sent: Answers['sent']): Promise<string[]> {
    if (sent.length === 0) return []
    const whyClosed = await this.host.shared!.whyClosed()
    const said = new Map<string, { text: string; isFailed: boolean }>()
    for (const { session, place, press } of sent) {
      const key = `${session.host}:${session.sessionId}`
      if (said.get(key)?.isFailed) continue
      const closed = whyClosed(session, press.id)
      if (closed) {
        said.set(`${key}:${press.id}`, { text: `Not sent to ${place}: ${closed}`, isFailed: true })
        continue
      }
      try {
        await this.host.shared!.send(session, press)
        if (!said.has(key)) said.set(key, { text: `Sent to ${place}`, isFailed: false })
      } catch (error) {
        const why = error instanceof Error ? error.message : String(error)
        said.set(key, { text: `Not sent to ${place}: ${why}`, isFailed: true })
      }
    }
    return [...said.values()].map(s => s.text)
  }
}

export function decisionSessions(hostFor: (ctx: OmpContext) => ReviewHost) {
  let active: { id: string; review: DecisionSession; sawSave: boolean } | undefined
  function start(ctx: OmpContext & { mode: string }) {
    if (ctx.mode !== 'tui' || isUnattended(ctx)) return
    const id = sessionIdOf(ctx)
    if (active?.id === id) return active.review
    active?.review.lifetime.abort()
    const host = hostFor(ctx)
    const isActive = () => active?.review === review && sessionIdOf(ctx) === id
    const review: DecisionSession = new DecisionSession({
      ...host,
      deliver: (s, text, key) =>
        isActive()
          ? host.deliver(s, text, key)
          : Promise.resolve({ state: 'rejected', reason: 'The omp session changed.' }),
      press: p => (isActive() ? host.press(p) : Promise.resolve('The omp session changed.')),
    })
    active = { id, review, sawSave: false }
    host.shared?.follow(id, others => review.showOthers(others), review.lifetime.signal)
    void host
      .read()
      .then(s => {
        if (active?.review === review && !active.sawSave) review.saved(s)
      })
      .catch(() => {})
    return review
  }
  return {
    start,
    get(ctx: OmpContext) {
      return active?.id === sessionIdOf(ctx) ? active.review : undefined
    },
    saved(id: string, s: OmpState) {
      if (active?.id !== id) return
      active.sawSave = true
      active.review.saved(s)
    },
    stop(ctx: OmpContext) {
      if (isUnattended(ctx) || active?.id !== sessionIdOf(ctx)) return
      active.review.lifetime.abort()
      active = undefined
    },
  }
}
