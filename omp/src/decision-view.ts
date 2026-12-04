import { rowKeyPlan } from '../../hooks/action-plan'
import type { RowPress } from '../../hooks/presses'
import type { RowView } from '../../hooks/rows'
import type { Answers, DecisionSession, Question } from './decision-session'

const clean = (text: string) =>
  text
    .replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

export function summaryLine(review: DecisionSession, width: number): string {
  const n = review.questions.length
  const count = width < 45 ? `${n} ask${n === 1 ? '' : 's'}` : `${n} question${n === 1 ? '' : 's'}`
  const hint = width < 60 ? '/inbox' : 'Ctrl+Alt+I'
  return `${count} · ${hint} · ${clean(review.questions[0]?.ask ?? '')}`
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

/** What review asked: the questions and rows as they were when it opened, which the answers refer to. */
type Asked = { questions: Question[]; rows: RowView[] }

const KIND_NAMES = { task: 'Task', issue: 'Issue', opportunity: 'Opportunity' } as const

/** The first choice on a task or finding, which leaves it as it is. */
const NOT_NOW = 'Not now'

/** A header for the open item: what it says beyond its title, or none. */
const header = (text: string | null | undefined) => (text ? { header: clean(text) } : {})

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

/**
 * The open questions, then tasks, then findings, as omp's ask dialog questions. A question's header says why it was
 * asked, and each choice carries its note, the recommended one also its reason. A task or finding reads as the inbox's
 * own lines do, as "Task: …", with its detail as the header, and offers its actions as choices. A typed answer replies.
 */
export function askOf({ questions, rows }: Asked): AskQuestion[] {
  const asks = questions.map(q => {
    const rec = q.rec ? q.options.indexOf(q.rec) : -1
    return {
      id: `q:${q.id}`,
      ...header(q.context),
      question: q.ask,
      options: q.options.map(option => {
        const notes = [q.descriptions?.[option], option === q.rec && q.reason ? `Why: ${q.reason}` : null]
        const description = notes.filter(Boolean).join(' · ')
        return description ? { label: option, description } : { label: option }
      }),
      ...(rec >= 0 ? { recommended: rec } : {}),
    }
  })
  const actions = rows.map(row => ({
    id: `r:${row.id}`,
    ...header(row.detail),
    question: `${row.type === 'task' ? KIND_NAMES.task : KIND_NAMES[row.finding?.kind ?? 'issue']}: ${row.title}`,
    // Enter picks the highlighted choice and moves on, so the first one does nothing: running through the card never
    // hands work to the agent or closes a row by accident.
    options: [
      { label: NOT_NOW, description: 'Leave it in the inbox' },
      ...rowActions(row).map(a => ({ label: a.label })),
    ],
  }))
  return [...asks, ...actions]
}

/**
 * The answers as replies and presses. A choice answers a question, with its note when it has one, and a typed answer
 * replies to it, followed by its note. On a task or finding a choice presses that action, and a typed answer and a
 * note reply. Questions left unanswered are left as they are.
 */
export function answersOf({ questions, rows }: Asked, answers: AskAnswer[]): Answers {
  const result: Answers = { replies: [], presses: [] }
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
    if (!row) continue
    const action = rowActions(row).find(x => x.label === option)
    if (action) result.presses.push(action)
    if (typed) result.presses.push({ press: { action: 'type', id: row.id, text: typed }, label: 'Sent your reply' })
  }
  return result
}
