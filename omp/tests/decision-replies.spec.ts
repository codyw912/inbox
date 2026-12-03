import { DecisionSession } from '../src/decision-session'
import type { ReviewHost } from '../src/decision-session'
import { answersOf } from '../src/decision-view'
import { afterEach, beforeEach, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { readState, updateState } from '../src/state'
import { questionsOf, sendReplies } from '../src/decision-replies'
import type { OmpState } from '../src/state'
import { notePrompt } from '../../hooks/session-turns'
import { OMP } from '../src/texts'
import { endWorld, startWorld, w } from './host-harness'

beforeEach(startWorld)
afterEach(endWorld)

async function fixture() {
  const read = () => readState(w.dir, 'test')
  const update = (fn: (s: OmpState) => OmpState | Promise<OmpState>) => updateState(w.dir, 'test', fn)
  const initial = await update(s => ({
    ...s,
    ledger: {
      ...s.ledger,
      items: ['Use Rust?', 'Use SQLite?'].map((ask, i) => ({
        id: 'i' + i,
        kind: 'question',
        ask,
        options: ['Yes', 'No'],
        rec: 'Yes',
        at: 1,
        from: 'record',
        turn: 1,
        helps: [],
        label: null,
      })),
    },
  }))
  const calls: string[] = []
  const host = {
    read,
    update,
    now: () => ++w.clock,
    newId: randomUUID,
    comparePage: '',
    compareInBackground: false,
    deliver: async (_s: OmpState, text: string) => {
      calls.push(text)
      return { state: 'accepted', queuedId: null }
    },
    rows: () => [],
    press: async () => null,
  } satisfies ReviewHost
  const replies = questionsOf(initial).map(q => ({
    id: q.id,
    revision: q.revision,
    kind: 'choice',
    value: 'Yes',
  }))
  return { host, replies, calls, initial }
}

test('two answers enter one omp turn and arrival settles both rows', async () => {
  const { host, replies, calls } = await fixture()
  await Promise.allSettled([sendReplies(host, replies), sendReplies(host, replies)])
  expect(calls).toEqual(['Re "Use Rust?": Yes\n\nRe "Use SQLite?": Yes'])
  const before = await host.read()
  expect(before.sent).toHaveLength(1)
  expect(before.ledger.closed).toHaveLength(2)
  const { state } = notePrompt(OMP, before, calls[0]!, false)
  expect(state.sent).toHaveLength(0)
  for (const r of replies) expect(state.lastActions[r.id]?.delivery?.state).toBe('arrived')
})

test('a changed question rejects the entire set before saving or sending', async () => {
  const { host, replies, calls } = await fixture()
  await host.update(s => ({
    ...s,
    ledger: { ...s.ledger, items: s.ledger.items.map((q, i) => (i ? { ...q, ask: 'Use Postgres?' } : q)) },
  }))
  await expect(sendReplies(host, replies)).rejects.toThrow('changed')
  expect(calls).toEqual([])
  expect((await host.read()).ledger.items).toHaveLength(2)
})

test('refusal restores the selected choices and a single retry leaves the other open', async () => {
  const { host, replies, calls } = await fixture()
  await expect(
    sendReplies({ ...host, deliver: async () => ({ state: 'rejected', reason: 'cost cap' }) }, replies),
  ).rejects.toThrow('cost cap')
  const failed = await host.read()
  expect(failed.ledger.items).toHaveLength(2)
  expect(failed.sent).toHaveLength(0)
  await sendReplies(host, [replies[0]])
  expect(calls).toEqual(['Re "Use Rust?": Yes'])
  expect((await host.read()).ledger.items).toHaveLength(1)
})

test('a typed follow-up keeps the question open and the original submission cannot replay', async () => {
  const { host, replies, calls } = await fixture()
  const typed = { ...replies[0], kind: 'text', value: 'How big is the binary?' }
  await sendReplies(host, [typed])
  await expect(sendReplies(host, [typed])).rejects.toThrow('changed')
  expect(calls[0]).toContain('How big is the binary?')
  expect((await host.read()).ledger.items).toHaveLength(2)
})

test('answers to a question that changed while the card was open are refused, and none of the batch is sent', async () => {
  const { host, initial, calls } = await fixture()
  const review = new DecisionSession(host)
  review.saved(initial)
  const asked = { questions: review.questions, rows: review.rows, others: [] }
  const changed = await host.update(s => ({ ...s, ledger: { ...s.ledger, items: s.ledger.items.slice(1) } }))
  review.saved(changed)
  const answers = asked.questions.map(q => ({ id: `q:${q.id}`, selectedOptions: ['Yes'] }))

  expect(await review.answer(answersOf(asked, answers))).toBe(
    'A question changed. Review your selections and send again.',
  )
  expect(calls).toEqual([])
})

test('a rejected batch says why, and a second answer while one is sending sends nothing', async () => {
  const { host, initial } = await fixture()
  const reply = Promise.withResolvers<void>()
  let attempts = 0
  const review = new DecisionSession({
    ...host,
    update: async fn => {
      const s = await host.update(fn)
      review.saved(s)
      return s
    },
    deliver: async () => {
      attempts++
      await reply.promise
      return { state: 'rejected', reason: 'agent stopped' }
    },
  })
  review.saved(initial)
  const asked = { questions: review.questions, rows: review.rows, others: [] }
  const answers = answersOf(
    asked,
    asked.questions.map(q => ({ id: `q:${q.id}`, selectedOptions: ['Yes'] })),
  )
  const sending = review.answer(answers)
  expect(await review.answer(answers)).toBe('')
  reply.resolve()
  expect(await sending).toBe('agent stopped')
  expect(attempts).toBe(1)
  expect(review.questions.length).toBe(2)
})
