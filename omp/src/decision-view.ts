import { rowKeyPlan } from '../../hooks/action-plan'
import { openCount } from '../../hooks/all-sessions-view'
import { CLIENT_NAMES } from '../../hooks/client-names'
import type { RowPress } from '../../hooks/presses'
import type { RowView } from '../../hooks/rows'
import type { SessionGroup } from '../../hooks/all-sessions-view'
import type { Answers, DecisionSession, Question } from './decision-session'

const clean = (text: string) =>
  text
    .replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/**
 * What waits, as the band counts it: this session's questions, then the open items of other sessions, each when there
 * are any. Narrow bands take the short words.
 */
export function waitingCounts(review: DecisionSession, width: number): string[] {
  const n = review.questions.length
  const elsewhere = openCount(review.others)
  const isShort = width < 45
  return [
    ...(n > 0 ? [isShort ? `${n} ask${n === 1 ? '' : 's'}` : `${n} question${n === 1 ? '' : 's'}`] : []),
    ...(elsewhere > 0 ? [isShort ? `${elsewhere} elsewhere` : `${elsewhere} in other sessions`] : []),
  ]
}

export function summaryLine(review: DecisionSession, width: number): string {
  const hint = width < 60 ? '/inbox' : 'Ctrl+Alt+I'
  const first = review.questions[0]
  return [...waitingCounts(review, width), hint, ...(first ? [clean(first.ask)] : [])].join(' · ')
}

/** A question as omp's ask dialog takes it. */
export type AskQuestion = {
  id: string
  header?: string
  question: string
  options: { label: string; description?: string }[]
  recommended?: number
}

/** An answer as omp's ask dialog gives it back. */
export type AskAnswer = { id: string; selectedOptions: string[]; customInput?: string; note?: string }

/** What review asked: the items as they were when it opened, which the answers refer to. */
type Asked = { questions: Question[]; rows: RowView[]; others: SessionGroup[] }

const KIND_NAMES = { task: 'Task', issue: 'Issue', opportunity: 'Opportunity' } as const

/** The first choice on a task or finding, which leaves it as it is. */
const NOT_NOW = 'Not now'

/**
 * A header for the open item: the session it belongs to when it is another's, then what it says beyond its title,
 * those it has.
 */
function header(text: string | null | undefined, label?: string) {
  const said = [label, text].filter(Boolean).join(' — ')
  return said ? { header: clean(said) } : {}
}

/**
 * A row's actions in the order its shared plan lists them, with the label and press each shows. Reply is left out:
 * the dialog's own typed answer is the reply.
 */
function rowActions(row: RowView): { label: string; press: RowPress }[] {
  const { keys, more } = rowKeyPlan(row, true)
  return [...keys, ...more].flatMap(k =>
    k.slot === 'retry'
      ? [{ label: k.label, press: k.press }]
      : k.slot === 'allOptions' || k.action.isOut || k.action.press.action === 'type'
        ? []
        : [{ label: k.action.label, press: k.action.press }],
  )
}

type QuestionText = Pick<Question, 'ask' | 'options' | 'rec' | 'reason' | 'context' | 'descriptions'>

function questionAsk(id: string, q: QuestionText, label?: string): AskQuestion {
  const rec = q.rec ? q.options.indexOf(q.rec) : -1
  return {
    id,
    ...header(q.context, label),
    question: q.ask,
    options: q.options.map(option => {
      const notes = [q.descriptions?.[option], option === q.rec && q.reason ? `Why: ${q.reason}` : null]
      const description = notes.filter(Boolean).join(' · ')
      return description ? { label: option, description } : { label: option }
    }),
    ...(rec >= 0 ? { recommended: rec } : {}),
  }
}

const rowAsk = (id: string, row: RowView, label?: string): AskQuestion => ({
  id,
  ...header(row.detail, label),
  question: `${row.type === 'task' ? KIND_NAMES.task : KIND_NAMES[row.finding?.kind ?? 'issue']}: ${row.title}`,
  // Enter picks the highlighted choice and moves on, so the first one does nothing: running through the card never
  // hands work to the agent or closes a row by accident.
  options: [
    { label: NOT_NOW, description: 'Leave it in the inbox' },
    ...rowActions(row).map(a => ({ label: a.label })),
  ],
})

/** The card ids of another session's question and row, which name the session so they never meet this session's. */
const otherQuestionId = (g: SessionGroup, id: string) => `o:${g.host}:${g.sessionId}:q:${id}`
const otherRowId = (g: SessionGroup, id: string) => `o:${g.host}:${g.sessionId}:r:${id}`

/**
 * The open questions, then tasks, then findings, as omp's ask dialog questions, and after them each other session's
 * questions, then its tasks and findings, with the session's label and host in their headers. A question's header says
 * why it was asked, and each choice carries its note, the recommended one also its reason. A task or finding reads as
 * the inbox's own lines do, as "Task: …", with its detail as the header, and offers its actions as choices. A typed
 * answer replies.
 */
export function askOf({ questions, rows, others }: Asked): AskQuestion[] {
  return [
    ...questions.map(q => questionAsk(`q:${q.id}`, q)),
    ...rows.map(row => rowAsk(`r:${row.id}`, row)),
    ...others.flatMap(g => othersAsks(g, `${g.label} · ${CLIENT_NAMES[g.host]}`)),
  ]
}

/** Another session's questions, then its tasks and findings, each headed by `label`. */
function othersAsks(g: SessionGroup, label: string): AskQuestion[] {
  return [
    ...g.questions.map(i =>
      questionAsk(
        otherQuestionId(g, i.id),
        {
          ask: i.ask,
          options: i.options,
          rec: i.rec,
          reason: i.recReason,
          context: i.context,
          descriptions: i.optionDescriptions,
        },
        label,
      ),
    ),
    ...g.rows.map(row => rowAsk(otherRowId(g, row.id), row, label)),
  ]
}

/**
 * The presses an answer to another session's item makes there, the same its own look would make: a choice answers a
 * question, then its note replies to it, and a typed answer replies; on a task or finding a choice presses that
 * action, and a typed answer and a note reply.
 */
function otherPresses(others: SessionGroup[], a: AskAnswer, typed: string): Answers['sent'] {
  const option = a.selectedOptions[0]
  for (const g of others) {
    const session = { host: g.host, sessionId: g.sessionId }
    const to = (press: RowPress) => ({ session, place: `${CLIENT_NAMES[g.host]} in ${g.place}`, press })
    const q = g.questions.find(x => otherQuestionId(g, x.id) === a.id)
    if (q) {
      if (a.customInput?.trim()) return [to({ action: 'type', id: q.id, text: typed })]
      if (!option) return []
      const note = a.note?.trim() ? [to({ action: 'type', id: q.id, text: a.note })] : []
      return [to({ action: 'answer', id: q.id, option }), ...note]
    }
    const row = g.rows.find(x => otherRowId(g, x.id) === a.id)
    if (row) {
      const action = rowActions(row).find(x => x.label === option)
      return [
        ...(action ? [to(action.press)] : []),
        ...(typed ? [to({ action: 'type', id: row.id, text: typed })] : []),
      ]
    }
  }
  return []
}

/**
 * The answers as replies and presses. A choice answers a question, with its note when it has one, and a typed answer
 * replies to it, followed by its note. On a task or finding a choice presses that action, and a typed answer and a
 * note reply. Answers to other sessions' items become presses for them. Questions left unanswered are left as they
 * are.
 */
export function answersOf({ questions, rows, others }: Asked, answers: AskAnswer[]): Answers {
  const result: Answers = { replies: [], presses: [], sent: [] }
  for (const a of answers) {
    const option = a.selectedOptions[0]
    const typed = [a.customInput, a.note].filter(t => t?.trim()).join('\n\n')
    const q = questions.find(x => `q:${x.id}` === a.id)
    if (q) {
      const reply = { id: q.id, revision: q.revision }
      if (a.customInput?.trim()) result.replies.push({ ...reply, kind: 'text', value: typed })
      else if (option)
        result.replies.push({ ...reply, kind: 'choice', value: option, ...(a.note?.trim() ? { note: a.note } : {}) })
      continue
    }
    const row = rows.find(x => `r:${x.id}` === a.id)
    if (!row) {
      result.sent.push(...otherPresses(others, a, typed))
      continue
    }
    const action = rowActions(row).find(x => x.label === option)
    if (action) result.presses.push(action)
    if (typed) result.presses.push({ press: { action: 'type', id: row.id, text: typed }, label: 'Sent your reply' })
  }
  return result
}
