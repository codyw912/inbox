import { afterEach, beforeEach, expect, test } from 'bun:test'

import type { AskAnswer, AskQuestion } from '../src/decision-view'
import { createInbox } from '../src/host'
import { call, deps, endWorld, pi, record, settle, startWorld, state, w } from './host-harness'
import { theme, tuiCtx, until } from './tui-harness'

beforeEach(startWorld)
afterEach(endWorld)

/** A terminal session whose ask dialog records what it was asked and answers with `answer`. */
function askingCtx(answer: (questions: AskQuestion[]) => AskAnswer[] | undefined) {
  const tui = tuiCtx()
  const asked: AskQuestion[][] = []
  tui.ctx.ui.askDialog = async (questions: AskQuestion[]) => {
    asked.push(questions)
    const results = answer(questions)
    return results && { kind: 'submit', results }
  }
  return { ...tui, asked }
}

test("the shortcut opens omp's ask dialog on the questions, and answering them sends one message and says so", async () => {
  createInbox(pi(), deps())
  let isOpenWhileAsked = false
  const { ctx, widgets, asked } = askingCtx(questions => {
    isOpenWhileAsked = band.render(80).every((l: string) => !l.includes('Pick a store?'))
    return [
      { id: questions[0]!.id, selectedOptions: ['JSON'] },
      { id: questions[1]!.id, selectedOptions: [], customInput: 'After the deploy' },
    ]
  })
  await call('session_start', {}, ctx)
  const band = (widgets[0]!.content as any)({ requestRender() {} }, theme)
  await record(
    {
      kind: 'question',
      ask: 'Pick a store?',
      context: 'The cache needs to survive restarts.',
      options: ['SQLite', 'JSON'],
      option_notes: ['One file', 'Plain text'],
      rec: 'SQLite',
      why: 'no new service',
    },
    ctx,
  )
  await record({ kind: 'question', ask: 'When to refresh?', options: ['Now', 'Later'], rec: 'Now' }, ctx)
  expect(band.render(80)[0]).toContain('2 questions · Ctrl+Alt+I · Pick a store?')

  await w.commands.get('ctrl+alt+i').handler(ctx)

  expect(asked[0]![0]).toMatchObject({
    header: 'The cache needs to survive restarts.',
    question: 'Pick a store?',
    options: [
      { label: 'SQLite', description: 'One file · Why: no new service' },
      { label: 'JSON', description: 'Plain text' },
    ],
    recommended: 0,
  })
  expect(isOpenWhileAsked).toBe(true)
  expect(w.sent.map(m => m.text)).toEqual(['Re "Pick a store?": JSON\n\nRe "When to refresh?": After the deploy'])
  expect(w.notices.at(-1)).toBe('Sent 2 replies together.')
  band.dispose()
  await settle()
})

test('tasks and findings follow the questions with their actions, and a choice presses one while a typed answer replies', async () => {
  createInbox(pi(), deps())
  const { ctx, asked } = askingCtx(questions => [
    { id: questions[0]!.id, selectedOptions: ['Done'] },
    { id: questions[1]!.id, selectedOptions: [], customInput: 'Set a one-hour expiry' },
  ])
  await call('session_start', {}, ctx)
  await record({ kind: 'task', ask: 'Sign in to the registry', steps: ['npm login'] }, ctx)
  await record(
    { kind: 'finding', title: 'The cache never expires', detail: 'Entries live forever.', finding_kind: 'issue' },
    ctx,
  )
  await settle()

  await w.commands.get('ctrl+alt+i').handler(ctx)

  expect(asked[0]!.map(q => [q.header, q.question])).toEqual([
    [undefined, 'Task: Sign in to the registry'],
    ['Entries live forever.', 'Issue: The cache never expires'],
  ])
  expect(asked[0]![0]!.options.map(o => o.label)).toEqual(['Not now', 'Copy npm login', 'Done', 'Explain', 'Dismiss'])
  await until(() => state().ledger.closed.length > 0)
  expect(state().ledger.closed.map((c: { ask: string }) => c.ask)).toEqual(['Sign in to the registry'])
  expect(w.sent.map(m => m.text).join('\n')).toContain('Set a one-hour expiry')
  expect(w.notices.at(-1)).toBe('✓ Done · ✓ Sent your reply')
})

test('a note goes with a choice, which still closes its question, and with a typed answer', async () => {
  createInbox(pi(), deps())
  const { ctx } = askingCtx(questions => [
    { id: questions[0]!.id, selectedOptions: ['JSON'], note: 'Keep it diffable' },
    { id: questions[1]!.id, selectedOptions: [], customInput: 'After the deploy', note: 'Ask ops first' },
    { id: questions[2]!.id, selectedOptions: [], customInput: 'Set a one-hour expiry', note: 'Log each eviction' },
  ])
  await call('session_start', {}, ctx)
  await record({ kind: 'question', ask: 'Pick a store?', options: ['SQLite', 'JSON'], rec: 'SQLite' }, ctx)
  await record({ kind: 'question', ask: 'When to refresh?', options: ['Now', 'Later'], rec: 'Now' }, ctx)
  await record(
    { kind: 'finding', title: 'The cache never expires', detail: 'Entries live forever.', finding_kind: 'issue' },
    ctx,
  )
  await settle()

  await w.commands.get('ctrl+alt+i').handler(ctx)

  await until(() => w.sent.length > 1)
  expect(state().ledger.closed.map((c: { ask: string; outcome: string }) => [c.ask, c.outcome])).toEqual([
    ['Pick a store?', 'JSON'],
  ])
  expect(w.sent[0]!.text).toBe(
    'Re "Pick a store?": JSON\nNote: Keep it diffable\n\nRe "When to refresh?": After the deploy\n\nAsk ops first',
  )
  expect(w.sent[1]!.text).toContain('Set a one-hour expiry\n\nLog each eviction')
})

test('running through the card with Enter leaves tasks and findings as they are', async () => {
  createInbox(pi(), deps())
  const { ctx } = askingCtx(questions =>
    questions.map(q => ({ id: q.id, selectedOptions: [q.options[q.recommended ?? 0]!.label] })),
  )
  await call('session_start', {}, ctx)
  await record({ kind: 'task', ask: 'Sign in to the registry', steps: ['npm login'] }, ctx)
  await record(
    { kind: 'finding', title: 'The cache never expires', detail: 'Entries live forever.', finding_kind: 'issue' },
    ctx,
  )
  await settle()
  const before = w.notices.length

  await w.commands.get('ctrl+alt+i').handler(ctx)
  expect(w.notices.slice(before)).toEqual([])

  expect(state().ledger.items.map((i: { ask: string }) => i.ask)).toEqual(['Sign in to the registry'])
  expect(state().ledger.findings).toHaveLength(1)
  expect(w.sent).toEqual([])
})

test('leaving the card without submitting sends nothing, and with nothing waiting no card opens', async () => {
  createInbox(pi(), deps())
  const { ctx, asked } = askingCtx(() => undefined)
  await call('session_start', {}, ctx)
  await w.commands.get('ctrl+alt+i').handler(ctx)
  expect(asked).toHaveLength(0)
  expect(w.notices.at(-1)).toBe('Nothing waits on you. /inbox full shows the closed items.')

  await record({ kind: 'question', ask: 'Pick a store?', options: ['SQLite', 'JSON'], rec: 'SQLite' }, ctx)
  await w.commands.get('inbox').handler('', ctx)
  expect(asked).toHaveLength(1)
  expect(w.sent).toEqual([])
})
