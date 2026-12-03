import { rowKeyPlan } from '../../hooks/action-plan'
import type { RowPress } from '../../hooks/presses'
import type { RowView } from '../../hooks/rows'
import type { DecisionSession, Question, WriteTarget } from './decision-session'
import { wrapText } from './panel-text'

/**
 * One line of the composer review. `action` makes it clickable, `lines` lets it wrap to that many rows, and `indent`
 * sets it in by that many cells.
 */
type Line = { text: string; tone?: 'muted' | 'strong' | 'accent'; action?: string; lines?: number; indent?: number }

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
  return `${count}${staged} · ${hint} · ${clean((review.current ?? review.questions[0])?.ask ?? '')}`
}

/** What a written reply goes to, and the keys of the composer while the person writes it. */
export function writingLines(target: WriteTarget): { title: string; hint: string } {
  return 'question' in target
    ? { title: target.question.ask, hint: 'Esc keep · Ctrl+G cancel · Enter new line' }
    : { title: target.row.title, hint: 'Esc send · Ctrl+G cancel · Enter new line' }
}

const keys = [
  'j/k or ↓/↑   Move between choices',
  'h/l or ←/→   Previous / next item',
  'Space or 1–9   Stage a choice',
  'Enter   Send the current reply, or press the action',
  'i   Write a reply · x   Clear',
  'v   Read the full text',
  's or Shift+Enter   Send staged replies',
  'q or Esc   Return to prompt',
]

const KIND_NAMES = { question: 'Question', task: 'Task', finding: 'Finding' } as const

/** A row's actions in the order its shared plan lists them, each with the label and press it shows. */
function rowActions(row: RowView): { label: string; press: RowPress; isOut: boolean }[] {
  const { keys, more } = rowKeyPlan(row, true)
  return [...keys, ...more].flatMap(k =>
    k.slot === 'retry'
      ? [{ label: k.label, press: k.press, isOut: false }]
      : k.slot === 'allOptions'
        ? []
        : [{ label: k.action.label, press: k.action.press, isOut: k.action.isOut }],
  )
}

/**
 * The composer review: the lines it shows at a width, what a key does, and what a click on a choice does. `done`
 * leaves review, with what to write a reply to when the person asked to write one.
 */
export function answerView(review: DecisionSession, done: (write?: WriteTarget) => void) {
  let detail: { id: string; offset: number } | undefined
  let help = false

  function questionLines(q: Question, width: number): Line[] {
    const rows: Line[] = [{ text: q.ask, tone: 'strong', lines: 3 }]
    if (q.context) rows.push({ text: q.context, tone: 'muted', lines: 2 })
    const draft = review.drafts.get(q.id)
    q.options.forEach((option, i) => {
      const staged = draft?.kind === 'choice' && draft.value === option
      rows.push({
        text: `${i === review.choice ? '›' : '·'} ${i + 1} ${staged ? '✓ ' : ''}${option}${option === q.rec ? ' ★' : ''}`,
        tone: i === review.choice ? 'accent' : undefined,
        action: `stage-${q.revision}-${i}`,
      })
      const notes = [q.descriptions?.[option], option === q.rec && q.reason ? `Recommended: ${q.reason}` : null]
      const note = notes.filter(Boolean).join(' · ')
      if (note) rows.push({ text: note, tone: 'muted', lines: 2, indent: 4 })
    })
    if (draft?.kind === 'text') rows.push({ text: `✓ Reply: ${draft.value}`, tone: 'accent', lines: 2 })
    rows.push({
      text:
        width < 70
          ? 'Space stage · i write · s send staged · ? keys'
          : 'j/k pick · Space stage · i write · Enter send · s send staged · ? keys',
      tone: 'muted',
    })
    return rows
  }

  function rowLines(row: RowView, width: number): Line[] {
    const rows: Line[] = [{ text: row.title, tone: 'strong', lines: 3 }]
    for (const text of [row.detail, row.fileName, row.holdsUpLine])
      if (text) rows.push({ text, tone: 'muted', lines: 3 })
    rowActions(row).forEach(({ label, isOut }, i) =>
      rows.push({
        text: `${i === review.choice ? '›' : '·'} ${label}${isOut ? '…' : ''}`,
        tone: i === review.choice ? 'accent' : isOut ? 'muted' : undefined,
        action: `press-${row.id}-${i}`,
      }),
    )
    rows.push({
      text: width < 70 ? 'Enter press · i write · ? keys' : 'j/k pick · Enter press · i write · h/l next · ? keys',
      tone: 'muted',
    })
    return rows
  }

  function lines(width: number): Line[] {
    const q = review.current
    const row = review.currentRow
    if (help) return [...keys, '?   Close help'].map(text => ({ text }))
    const shownId = q?.revision ?? row?.id
    if (detail && detail.id !== shownId) detail = undefined
    if (detail) {
      const paragraphs = q
        ? [
            q.ask,
            q.context,
            ...q.options.flatMap((opt, i) => [`${i + 1}. ${opt}${opt === q.rec ? ' ★' : ''}`, q.descriptions?.[opt]]),
            q.reason,
          ]
        : [row?.title, row?.detail, row?.fileName, row?.holdsUpLine]
      const full = paragraphs.filter((p): p is string => !!p).flatMap(p => wrapText(clean(p), Math.max(1, width)))
      const page = 8
      detail.offset = Math.max(0, Math.min(detail.offset, full.length - page))
      return [
        ...full.slice(detail.offset, detail.offset + page).map(text => ({ text })),
        { text: 'j/k scroll · v back', tone: 'muted' },
      ]
    }
    const kind = q ? 'question' : row?.type
    const rows: Line[] = kind
      ? [
          {
            text: `${review.index + 1}/${review.count} · ${KIND_NAMES[kind]}${review.drafts.size ? ` · ${review.drafts.size} staged` : ''}`,
            tone: 'muted',
          },
          ...(q ? questionLines(q, width) : rowLines(row!, width)),
        ]
      : [{ text: 'Nothing waits on you.' }, { text: 'Esc back · /inbox full for all items', tone: 'muted' }]
    if (review.notice) rows.push({ text: review.notice, tone: 'accent', lines: 2 })
    return rows
  }

  function choose(q: Question, i: number) {
    if (review.busy || !q.options[i]) return
    review.choice = i
    review.stage(q, 'choice', q.options[i]!)
  }

  function pressRow(row: RowView, i: number) {
    const action = rowActions(row)[i]
    if (!action || action.isOut || review.busy) return
    review.choice = i
    if (action.press.action === 'type') done({ row })
    else void review.press(action.press, action.label)
  }

  /** Applies one key, named as omp names keys: `enter`, `shift+enter`, `escape`, `down`, `j`, `?`. */
  function handleKey(key: string) {
    if (review.lifetime.signal.aborted) return
    const q = review.current
    const row = review.currentRow
    if (detail) {
      if (key === 'j' || key === 'down' || key === 'k' || key === 'up')
        detail.offset += key === 'j' || key === 'down' ? 1 : -1
      else if (key === 'v' || key === 'escape') detail = undefined
      else if (key === 'q') done()
    } else if (help) {
      help = false
    } else if (key === 'escape' || key === 'q' || key === 'ctrl+alt+i') done()
    else if (key === '?') help = true
    else if (key === 'l' || key === 'right' || key === 'tab') review.move(1)
    else if (key === 'h' || key === 'left' || key === 'shift+tab') review.move(-1)
    else if (key === 'j' || key === 'down') review.pick(1)
    else if (key === 'k' || key === 'up') review.pick(-1)
    else if (key === 's' || key === 'shift+enter') void review.send(true)
    else if (key === 'v' && (q || row)) detail = { id: q?.revision ?? row!.id, offset: 0 }
    else if (row) {
      if (key === 'enter' || key === 'space') pressRow(row, review.choice)
      else if (key === 'i' && rowActions(row).some(a => a.press.action === 'type') && !review.busy) done({ row })
    } else if (key === 'enter') void review.send(false)
    else if (q && !review.busy) {
      if (key === 'space') choose(q, review.choice)
      else if (/^[1-9]$/.test(key)) choose(q, Number(key) - 1)
      else if (key === 'x') review.stage(q, 'text', '')
      else if (key === 'i') done({ question: q })
    }
  }

  /** A click on a choice stages it, and a click on an action presses it, while its item is still the shown one. */
  function act(action: string) {
    if (help || detail || review.lifetime.signal.aborted) return
    const q = review.current
    const row = review.currentRow
    const stage = /^stage-([a-f0-9]+)-(\d+)$/.exec(action)
    if (q && stage?.[1] === q.revision) choose(q, Number(stage[2]))
    const press = /^press-(.+)-(\d+)$/.exec(action)
    if (row && press?.[1] === row.id) pressRow(row, Number(press[2]))
  }

  return { lines, handleKey, act }
}
