import { expect } from 'claude-code/testing'
import { test } from './test-with-timeout'

import { CLAUDE_CODE } from '../hooks/model-text'
import { recorded } from '../hooks/session-presses'
import { sessionView } from '../hooks/session-view'
import { press, wakeAfterSettle } from '../hooks/host-press'
import { notePrompt, startContext } from '../hooks/session-turns'
import type { AnswersSetting } from '../hooks/answers-setting'
import { settledLabel } from '../hooks/rows'
import { NO_HOLDS } from '../hooks/timing'
import { fakeHost } from './session-fake-host'
import { TOOL_FIELDS } from '../hooks/tool-schemas'

const MINUTES = 10 * 60_000
const TASK = 'Rotate the staging keys'

/** A session with the questions `asks` and one task open, a clock the test moves, and every delivery it makes. */
async function taskHost(asks: string[], answers: AnswersSetting = 'together') {
  const clock = { now: 1_000_000 }
  const sent: string[] = []
  const host = {
    ...fakeHost(async () => null).host,
    now: () => clock.now,
    answers: async () => ({ answers, undoMs: 1000 }),
    deliver: async (_s: unknown, text: string) => {
      sent.push(text)
      return { state: 'accepted' as const, queuedId: null }
    },
  }
  const entries = [
    ...asks.map(ask => ({ kind: 'question' as const, ask, options: ['A', 'B'] })),
    { kind: 'task' as const, ask: TASK },
  ]
  for (const entry of entries)
    await host.update(s => recorded(CLAUDE_CODE, s, 'record', entry, clock.now, TOOL_FIELDS).state)
  const ids = (await host.read()).ledger.items.map(i => i.id)
  const taskId = ids.at(-1)!
  const reply = (id: string, text: string) => press(host, { action: 'type', id, text }, false, NO_HOLDS)
  const heldMessage = async (id: string) => {
    const d = (await host.read()).lastActions[id]?.delivery
    return d?.state === 'held' ? d.message : null
  }
  const taskRow = async () =>
    sessionView(await host.read(), clock.now, host.settleWindowMs, { ...NO_HOLDS, shownSince: 0 }).needsYou.tasks.find(
      r => r.id === taskId,
    )!

  return { host, clock, sent, ids, taskId, reply, heldMessage, taskRow }
}

test('a typed reply to a question and one to a task go as one message, in press order, once Undo ends', async () => {
  const { host, clock, sent, ids, taskId, reply, heldMessage } = await taskHost(['Which cache?'])
  await reply(ids[0]!, 'Use Valkey')
  await reply(taskId, 'Rotate them tonight')
  const messages = [await heldMessage(ids[0]!), await heldMessage(taskId)]
  expect(messages[1]).toContain('Rotate them tonight')
  expect(sent).toEqual([])

  clock.now += host.settleWindowMs
  await wakeAfterSettle(host)
  expect(sent).toEqual([messages.join('\n\n')])
  expect((await host.read()).ledger.items.map(i => i.id)).toEqual([taskId])
})

test('a held task reply waits while a question has nothing held, and answering it sends all three together', async () => {
  const { host, clock, sent, ids, taskId, reply, heldMessage, taskRow } = await taskHost([
    'Which cache?',
    'Which queue?',
  ])
  await reply(ids[0]!, 'Use Valkey')
  await reply(taskId, 'Rotate them tonight')
  const held = [await heldMessage(ids[0]!), await heldMessage(taskId)]
  for (const step of [host.settleWindowMs, MINUTES]) {
    clock.now += step
    expect(await wakeAfterSettle(host)).toBeNull()
  }
  expect(sent).toEqual([])
  const row = await taskRow()
  expect(row.state.is === 'settled' ? settledLabel(row.state.label, row.state.delivery, row.state.reply) : '').toBe(
    'Sends with your other answers: Rotate them tonight',
  )

  await press(host, { action: 'answer', id: ids[1]!, option: 'B' }, false, NO_HOLDS)
  const last = await heldMessage(ids[1]!)
  clock.now += host.settleWindowMs
  await wakeAfterSettle(host)
  expect(sent).toEqual([[...held, last].join('\n\n')])
})

test('a task reply with nothing else open goes alone once its Undo ends, and Undo before then sends nothing', async () => {
  const { host, clock, sent, taskId, reply, taskRow } = await taskHost([])
  const replied = await reply(taskId, 'Rotate them tonight')
  expect(replied.wakeAt).not.toBeNull()
  expect(sent).toEqual([])
  expect((await taskRow()).state).toMatchObject({ is: 'settled', canUndo: true, undoMs: 1000 })

  clock.now += replied.wakeAt! - clock.now - 1
  await wakeAfterSettle(host)
  expect(sent).toEqual([])
  clock.now += 1
  await wakeAfterSettle(host)
  expect(sent).toHaveLength(1)
  expect(sent[0]).toContain('Rotate them tonight')

  await reply(taskId, 'Also the prod ones')
  await press(host, { action: 'undo', id: taskId }, false, NO_HOLDS)
  clock.now += host.settleWindowMs
  await wakeAfterSettle(host)
  expect(sent).toHaveLength(1)
  expect((await host.read()).ledger.items.map(i => i.id)).toEqual([taskId])
})

test('with answers set to each, a task reply goes at its press', async () => {
  const { host, sent, ids, taskId, reply } = await taskHost(['Which cache?'], 'each')
  await reply(taskId, 'Rotate them tonight')
  expect(sent).toHaveLength(1)
  expect(sent[0]).toContain('Rotate them tonight')
  expect((await host.read()).lastActions[taskId]!.delivery?.state).not.toBe('held')
  expect((await host.read()).ledger.items.map(i => i.id)).toEqual([ids[0], taskId])
})

test('a question back on a task goes at once while the answers wait', async () => {
  const { host, sent, ids, taskId, reply } = await taskHost(['Which cache?'])
  await reply(ids[0]!, 'Use Valkey')
  await reply(taskId, 'Why tonight?')
  expect(sent).toHaveLength(1)
  expect(sent[0]).toContain('Why tonight?')
  expect((await host.read()).lastActions[ids[0]!]!.delivery).toMatchObject({ state: 'held', isBatched: true })
})

test('Send edits on a task joins the batch, and its edits count as read once the batch is accepted', async () => {
  const { host, clock, sent, ids, taskId } = await taskHost(['Which cache?'])
  const file = { path: '/repo/keys.md', name: 'keys.md', mtimeMs: 5_000 }
  await host.update(s => ({ ...s, openedFiles: { [taskId]: [{ ...file, editedMs: 9_000 }] } }))
  await press(host, { action: 'send-edits', id: taskId }, false, NO_HOLDS)
  expect(sent).toEqual([])
  expect((await host.read()).lastActions[taskId]!.delivery).toMatchObject({ state: 'held', isBatched: true })

  await press(host, { action: 'answer', id: ids[0]!, option: 'A' }, false, NO_HOLDS)
  clock.now += host.settleWindowMs
  await wakeAfterSettle(host)
  expect(sent).toHaveLength(1)
  expect(sent[0]).toContain('`/repo/keys.md`')
  expect(sent[0]).toContain('Which cache?')
  expect((await host.read()).openedFiles[taskId]).toEqual([{ ...file, mtimeMs: 9_000 }])
})

test('the note beside a typed message and the resume summary leave out a held task reply', async () => {
  const { host, taskId, reply } = await taskHost(['Which cache?'])
  await reply(taskId, 'Rotate them tonight')
  let notes: string[] = []
  await host.update(s => {
    const r = notePrompt(CLAUDE_CODE, s, 'Also add a README', false)
    notes = r.notes
    return r.state
  })
  expect(notes.join('\n')).not.toContain('Rotate them tonight')
  expect(startContext(CLAUDE_CODE, await host.read(), 'resume') ?? '').not.toContain('Rotate them tonight')
})
