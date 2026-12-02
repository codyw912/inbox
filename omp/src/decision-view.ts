import type { DecisionSession, Question } from './decision-session'
import { wrapText } from './panel-text'

/** One line of the composer review. `action` makes it clickable, `lines` lets it wrap to that many rows. */
type Line = { text: string; tone?: 'muted' | 'strong' | 'accent'; action?: string; lines?: number }

export const clean = (text: string) =>
  text
    .replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

export function summaryLine(review: DecisionSession, width: number): string {
  const n = review.questions.length
  const count = width < 45 ? `${n} ask${n === 1 ? '' : 's'}` : `${n} question${n === 1 ? '' : 's'}`
  const staged = review.drafts.size ? ` · ${review.drafts.size} staged` : ''
  const hint = width < 60 ? '/inbox' : 'Ctrl+Alt+I'
  return `${count}${staged} · ${hint} · ${clean(review.current?.ask ?? '')}`
}

const keys = [
  'j/k   Next / previous question',
  'h/l   Move between choices',
  'Space or 1–9   Stage choice',
  'i   Write reply · x   Clear',
  'v   Read the full question and choices',
  'Enter   Send current reply',
  's or Shift+Enter   Send staged',
  'q or Esc   Return to prompt',
]

/**
 * The composer review: the lines it shows at a width, what a key does, and what a click on a choice does. `done`
 * leaves review, with the question to write a reply to when the person pressed `i`.
 */
export function answerView(review: DecisionSession, done: (write?: Question) => void) {
  let detail: { revision: string; offset: number } | undefined
  let help = false

  function lines(width: number): Line[] {
    const q = review.current
    if (help) return [...keys, '?   Close help'].map(text => ({ text }))
    if (detail && detail.revision !== q?.revision) detail = undefined
    if (q && detail) {
      const paragraphs = [
        q.ask,
        q.context,
        ...q.options.flatMap((opt, i) => [`${i + 1}. ${opt}${opt === q.rec ? ' ★' : ''}`, q.descriptions?.[opt]]),
        q.reason,
      ]
      const full = paragraphs.filter((p): p is string => !!p).flatMap(p => wrapText(clean(p), Math.max(1, width)))
      const page = 5
      detail.offset = Math.max(0, Math.min(detail.offset, full.length - page))
      return [
        ...full.slice(detail.offset, detail.offset + page).map(text => ({ text })),
        { text: 'j/k scroll · v back', tone: 'muted' },
      ]
    }
    const rows: Line[] = []
    if (q) {
      rows.push({
        text: `Question ${review.index + 1}/${review.questions.length} · ${review.drafts.size} staged`,
        tone: 'muted',
      })
      rows.push({ text: q.ask, tone: 'strong', lines: 3 })
      const draft = review.drafts.get(q.id)
      const first = Math.max(0, Math.min(review.choice - 1, q.options.length - 3))
      for (let i = first; i < Math.min(q.options.length, first + 3); i++) {
        const option = q.options[i]!
        const staged = draft?.kind === 'choice' && draft.value === option
        rows.push({
          text: `${i === review.choice ? '›' : '·'} ${i + 1} ${staged ? '✓ ' : ''}${option}${option === q.rec ? ' ★' : ''}`,
          tone: i === review.choice ? 'accent' : undefined,
          action: `stage-${q.revision}-${i}`,
        })
      }
      const selected = q.options[review.choice]
      const detail =
        draft?.kind === 'text'
          ? `✓ ${draft.value}`
          : (selected && q.descriptions?.[selected]) || (selected === q.rec && q.reason) || q.context
      if (detail) rows.push({ text: detail, tone: 'muted', lines: 2 })
      rows.push({
        text:
          width < 45 ? 'i write · s send staged · ? keys' : '1–9 stage · i write · Enter send · s send staged · ? keys',
        tone: 'muted',
      })
    } else {
      rows.push({ text: 'No open questions.' }, { text: 'Esc back · /inbox full for all items', tone: 'muted' })
    }
    if (review.notice) rows.push({ text: review.notice, tone: 'accent', lines: 2 })
    return rows
  }

  function choose(q: Question, i: number) {
    if (review.busy || !q.options[i]) return
    review.choice = i
    review.stage(q, 'choice', q.options[i]!)
  }

  /** Applies one key, named as omp names keys: `enter`, `shift+enter`, `escape`, `j`, `?`. */
  function handleKey(key: string) {
    if (review.lifetime.signal.aborted) return
    if (detail && detail.revision === review.current?.revision) {
      if (key === 'j' || key === 'k') detail.offset += key === 'j' ? 1 : -1
      else if (key === 'v' || key === 'escape') detail = undefined
      else if (key === 'q') done()
    } else if (help) {
      help = false
    } else if (key === 'escape' || key === 'q' || key === 'ctrl+alt+i') done()
    else if (key === '?') help = true
    else if (key === 'j' || key === 'k') review.move(key === 'j' ? 1 : -1)
    else if (key === 'enter' || key === 's' || key === 'shift+enter') void review.send(key !== 'enter')
    else if (review.current && !review.busy) {
      const q = review.current
      if (key === 'v') detail = { revision: q.revision, offset: 0 }
      else if (key === 'h' || key === 'l')
        review.choice = Math.max(0, Math.min(q.options.length - 1, review.choice + (key === 'l' ? 1 : -1)))
      else if (key === 'space') choose(q, review.choice)
      else if (/^[1-9]$/.test(key)) choose(q, Number(key) - 1)
      else if (key === 'x') review.stage(q, 'text', '')
      else if (key === 'i') done(q)
    }
  }

  /** A click on a choice line stages that choice, while the current question still has that revision. */
  function act(action: string) {
    if (!review.current || help || detail || review.lifetime.signal.aborted) return
    const match = /^stage-([a-f0-9]+)-(\d+)$/.exec(action)
    if (match?.[1] === review.current.revision) choose(review.current, Number(match[2]))
  }

  return { lines, handleKey, act }
}
