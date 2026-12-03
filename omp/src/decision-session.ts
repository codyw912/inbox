import type { RowPress } from '../../hooks/presses'
import type { RowView } from '../../hooks/rows'
import { isUnattended, sessionIdOf, type OmpContext } from './host-context'
import { questionsOf, sendReplies, type Reply, type ReplyHost } from './decision-replies'
import type { OmpState } from './state'

export type Question = ReturnType<typeof questionsOf>[number]

/** What review writes a reply to: a question, whose reply it stages, or a task or finding, whose reply it sends. */
export type WriteTarget = { question: Question } | { row: RowView }

/** What review needs beyond the questions: the tasks and findings, and their presses. */
export type ReviewHost = ReplyHost & {
  /** The open tasks, then the open findings, of a saved state, as the panel draws their rows. */
  rows(s: OmpState): RowView[]
  /** Presses a task's or finding's action. Resolves with why it failed, or null. */
  press(p: RowPress): Promise<string | null>
}

/** Rows that read the same draw the same, so a save that changed none of them leaves review as it is. */
const rowsKey = (rows: RowView[]) =>
  JSON.stringify(rows.map(r => [r.id, r.title, r.detail, r.state.is, r.actions.map(a => [a.label, a.isOut])]))

/** Review state belongs to the current omp session. Only sending and pressing write to its ledger. */
export class DecisionSession {
  questions: Question[] = []
  /** The open tasks, then the open findings. Review shows them after the questions. */
  rows: RowView[] = []
  /** The shown item: a question while under `questions.length`, after that a row. */
  index = 0
  /** The selected choice of a question, or the selected action of a row. */
  choice = 0
  drafts = new Map<string, Reply>()
  busy = false
  open = false
  /** What omp's composer holds a reply to while the person writes one, shown above it. */
  writing: WriteTarget | null = null
  notice = ''
  private changedDraft = false
  private listeners = new Set<() => void>()
  readonly lifetime = new AbortController()

  constructor(private host: ReviewHost) {}

  /** The shown question, or undefined when a task or finding is shown. */
  get current(): Question | undefined {
    return this.questions[this.index]
  }

  /** The shown task or finding, or undefined when a question is shown. */
  get currentRow(): RowView | undefined {
    return this.index < this.questions.length ? undefined : this.rows[this.index - this.questions.length]
  }

  get count() {
    return this.questions.length + this.rows.length
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }

  redraw() {
    for (const fn of this.listeners) fn()
  }

  saved(state: OmpState) {
    const questions = questionsOf(state)
    const rows = this.host.rows(state)
    const isSameQuestions =
      questions.length === this.questions.length &&
      questions.every((q, i) => q.revision === this.questions[i]?.revision)
    if (isSameQuestions && rowsKey(rows) === rowsKey(this.rows)) return
    const previous = this.current ?? this.currentRow
    const previousRevision = this.current?.revision
    this.questions = questions
    this.rows = rows
    const ids = [...questions.map(q => q.id), ...rows.map(r => r.id)]
    const retained = ids.indexOf(previous?.id ?? '')
    this.index = retained >= 0 ? retained : Math.max(0, Math.min(this.index, ids.length - 1))
    if (this.current ? this.current.revision !== previousRevision : retained < 0) this.choice = 0
    this.choice = Math.min(this.choice, Math.max(0, this.choiceCount - 1))
    if (!this.busy && this.prune()) this.notice = 'A staged question changed. Review remaining replies.'
    this.redraw()
  }

  /** How many choices the shown question has, or actions the shown row has. */
  get choiceCount() {
    return this.current?.options.length ?? this.currentRow?.actions.length ?? 0
  }

  private prune() {
    let removed = false
    for (const [id, draft] of this.drafts) {
      if (this.questions.some(q => q.id === id && q.revision === draft.revision)) continue
      this.drafts.delete(id)
      this.changedDraft = true
      removed = true
    }
    return removed
  }

  /** Shows the next item, or with a negative `by` an earlier one, wrapping around. */
  move(by: number) {
    if (!this.count) return
    this.index = (this.index + by + this.count) % this.count
    const q = this.current
    const draft = q && this.drafts.get(q.id)
    this.choice = Math.max(0, q && draft?.kind === 'choice' ? q.options.indexOf(draft.value) : 0)
    this.redraw()
  }

  /** Selects the next choice or action, or with a negative `by` an earlier one, stopping at either end. */
  pick(by: number) {
    this.choice = Math.max(0, Math.min(this.choiceCount - 1, this.choice + by))
    this.redraw()
  }

  stage(q: Question, kind: Reply['kind'], value: string) {
    if (this.busy) return false
    if (this.current?.revision !== q.revision) {
      this.notice = 'Question changed. Review it before answering.'
    } else if (value.length > 16000) {
      this.notice = 'Reply exceeds 16,000 characters.'
    } else {
      if (value.trim()) this.drafts.set(q.id, { id: q.id, revision: q.revision, kind, value })
      else this.drafts.delete(q.id)
      this.notice = ''
      this.redraw()
      return true
    }
    this.redraw()
    return false
  }

  /** Presses a row's action. The row leaves review once the save that closes it arrives. */
  async press(p: RowPress, label: string) {
    if (this.busy || this.lifetime.signal.aborted) return false
    this.busy = true
    this.notice = `${label}…`
    this.redraw()
    try {
      const error = await this.host.press(p)
      this.notice = error ?? `✓ ${label}`
      return error === null
    } catch (error) {
      this.notice = error instanceof Error ? error.message : String(error)
      return false
    } finally {
      this.busy = false
      this.redraw()
    }
  }

  /**
   * Keeps what the person wrote for `target`: stages it on a question, unless it is unchanged, or sends it on a task
   * or finding, unless it is empty. Resolves with whether the editor can close. A reply that could not be kept leaves
   * it open, with the reason as the notice. A question that changed meanwhile closes it, as its reply no longer applies.
   */
  async keep(target: WriteTarget, text: string, initial: string) {
    if (text === initial) return true
    if ('question' in target)
      return this.stage(target.question, 'text', text) || target.question.revision !== this.current?.revision
    if (!text.trim()) return true
    if (text.length > 16000) {
      this.notice = 'Reply exceeds 16,000 characters.'
      this.redraw()
      return false
    }
    return this.press({ action: 'type', id: target.row.id, text }, 'Sent reply')
  }

  async send(all: boolean) {
    if (this.busy || this.lifetime.signal.aborted) return
    const selected = (all ? this.questions : this.current ? [this.current] : []).flatMap(
      q => this.drafts.get(q.id) ?? [],
    )
    if (all && this.changedDraft) {
      this.changedDraft = false
      this.notice = 'Staged set changed. Review, then send again.'
    } else if (!selected.length) {
      this.notice = 'Stage a reply first.'
    } else {
      this.busy = true
      this.notice = 'Sending…'
      this.redraw()
      try {
        await sendReplies(this.host, selected)
        for (const r of selected) this.drafts.delete(r.id)
        this.notice = selected.length === 1 ? 'Sent reply.' : `Sent ${selected.length} replies together.`
      } catch (error) {
        this.notice = error instanceof Error ? error.message : String(error)
      } finally {
        this.busy = false
        this.prune()
      }
    }
    this.redraw()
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
