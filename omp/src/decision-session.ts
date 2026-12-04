import type { RowPress } from '../../hooks/presses'
import type { RowView } from '../../hooks/rows'
import { isUnattended, sessionIdOf, type OmpContext } from './host-context'
import { questionsOf, sendReplies, type Reply, type ReplyHost } from './decision-replies'
import type { OmpState } from './state'

export type Question = ReturnType<typeof questionsOf>[number]

/** What review needs beyond the questions: the tasks and findings, and their presses. */
export type ReviewHost = ReplyHost & {
  /** The open tasks, then the open findings, of a saved state, as the panel draws their rows. */
  rows(s: OmpState): RowView[]
  /** Presses a task's or finding's action. Resolves with why it failed, or null. */
  press(p: RowPress): Promise<string | null>
}

/** What the person answered in review: the replies to questions, sent together, and the presses on rows. */
export type Answers = { replies: Reply[]; presses: { press: RowPress; label: string }[] }

/** The open questions, tasks and findings of the current omp session. Only answering writes to its ledger. */
export class DecisionSession {
  questions: Question[] = []
  /** The open tasks, then the open findings. Review shows them after the questions. */
  rows: RowView[] = []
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

  saved(state: OmpState) {
    this.questions = questionsOf(state)
    this.rows = this.host.rows(state)
    this.redraw()
  }

  /**
   * Sends the replies as one message, then runs the presses in order. Resolves with what to tell the person: what was
   * sent and done, or why something was not.
   */
  async answer({ replies, presses }: Answers): Promise<string> {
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
    } finally {
      this.busy = false
      this.redraw()
    }
    return said.join(' · ')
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
