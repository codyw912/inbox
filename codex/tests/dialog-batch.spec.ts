import assert from 'node:assert/strict'
import { test } from 'node:test'
import { press, wakeAfterSettle } from '../../hooks/host-press'
import { recorded } from '../../hooks/session-presses'
import { NO_HOLDS } from '../../hooks/timing'
import { TOOL_FIELDS } from '../../hooks/tool-schemas'
import { fakeHost } from '../../tests/session-fake-host'
import { answerMessage, joinAnswers } from '../src/dialogs'
import { CODEX } from '../src/texts'

/** Questions `asks` open in a Codex session, the first `dialogs` of them copying one open dialog's questions. */
async function dialogHost(asks: string[], dialogs: number) {
  let now = 1_000_000
  const sent: string[] = []
  const host = {
    ...fakeHost(async () => null).host,
    now: () => now,
    answerMessage,
    joinAnswers,
    answers: async () => ({ answers: 'together' as const, undoMs: 5000 }),
    deliver: async (_s: unknown, text: string) => {
      sent.push(text)
      return { state: 'accepted' as const, queuedId: null }
    },
  }
  for (const ask of asks)
    await host.update(
      s => recorded(CODEX, s, 'record', { kind: 'question', ask, options: ['A', 'B'] }, now, TOOL_FIELDS).state,
    )
  await host.update(s => ({
    ...s,
    ledger: {
      ...s.ledger,
      items: s.ledger.items.map((item, index) =>
        index < dialogs ? { ...item, dialog: { callId: 'call1', index, question: item.ask } } : item,
      ),
    },
  }))
  const ids = (await host.read()).ledger.items.map(i => i.id)
  const answerAll = async () => {
    for (const id of ids) await press(host, { action: 'answer', id, option: 'A' }, false, NO_HOLDS)
    now += 5000
    await wakeAfterSettle(host)
  }

  return { sent, answerAll }
}

const REPLY = /^<send_user_message_question_reply>\n(.*)\n<\/send_user_message_question_reply>$/s

test('two answers to one Codex dialog go in one batch as one dialog reply that carries both', async () => {
  const { sent, answerAll } = await dialogHost(['Which cache?', 'Which queue?'], 2)
  await answerAll()
  assert.equal(sent.length, 1)
  const entries = JSON.parse(REPLY.exec(sent[0]!)![1]!) as { question: string; answer: string }[]
  assert.deepEqual(
    entries.map(e => [e.question, e.answer]),
    [
      ['Which cache?', 'A'],
      ['Which queue?', 'A'],
    ],
  )
})

test('a batch with dialog and plain answers sends the dialog reply whole, and the plain answers as their own message', async () => {
  const { sent, answerAll } = await dialogHost(['Which cache?', 'Which queue?', 'Which region?'], 2)
  await answerAll()
  assert.equal(sent.length, 2)
  assert.match(sent[0]!, REPLY)
  assert.equal(JSON.parse(REPLY.exec(sent[0]!)![1]!).length, 2)
  assert.match(sent[1]!, /Which region\?/)
  assert.doesNotMatch(sent[1]!, /send_user_message_question_reply/)
})
