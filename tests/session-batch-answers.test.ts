import { expect } from 'claude-code/testing'
import { test } from './test-with-timeout'

import { CLAUDE_CODE } from '../hooks/model-text'
import { recorded } from '../hooks/session-presses'
import { sessionView } from '../hooks/session-view'
import { press, wakeAfterSettle } from '../hooks/host-press'
import { footerActions, rowKeyPlan } from '../hooks/action-plan'
import { heldAnswersText } from '../hooks/band'
import { messageTyped, notePrompt, startContext } from '../hooks/session-turns'
import { readAnswerSettings } from '../hooks/answers-setting'
import type { AnswersSetting } from '../hooks/answers-setting'
import { settledLabel } from '../hooks/rows'
import { NO_HOLDS } from '../hooks/timing'
import { fakeHost } from './session-fake-host'
import { TOOL_FIELDS } from '../hooks/tool-schemas'

const ASKS = ['Which cache?', 'Which queue?', 'Which region?']

/** A session with `asks` open, a clock the test moves, and every delivery it makes. */
async function batchHost(asks: string[], answers: AnswersSetting = 'together', refuse = false, undoMs = 1000) {
  const clock = { now: 1_000_000 }
  const sent: { text: string; deliveryId: string }[] = []
  const host = {
    ...fakeHost(async () => null).host,
    now: () => clock.now,
    answers: async () => ({ answers, undoMs }),
    deliver: async (_s: unknown, text: string, deliveryId: string) => {
      sent.push({ text, deliveryId })
      return refuse
        ? { state: 'rejected' as const, reason: 'queue refused' }
        : { state: 'accepted' as const, queuedId: null }
    },
  }
  for (const ask of asks)
    await host.update(
      s =>
        recorded(CLAUDE_CODE, s, 'record', { kind: 'question', ask, options: ['A', 'B'] }, clock.now, TOOL_FIELDS)
          .state,
    )
  const ids = (await host.read()).ledger.items.map(i => i.id)
  const answer = (i: number, option = 'A') => press(host, { action: 'answer', id: ids[i]!, option }, false, NO_HOLDS)
  const view = async () =>
    sessionView(await host.read(), clock.now, host.settleWindowMs, { ...NO_HOLDS, shownSince: 0 })

  return { host, clock, sent, ids, answer, view }
}

const MINUTES = 10 * 60_000

test('two answers wait for minutes while a third question is open, then go as one message once it is answered', async () => {
  const { host, clock, sent, ids, answer, view } = await batchHost(ASKS)
  await answer(0)
  clock.now += 3000
  await answer(1)
  const held = (await host.read()).lastActions
  const messages = ids.slice(0, 2).map(id => {
    const d = held[id]!.delivery
    return d?.state === 'held' ? d.message : null
  })
  for (const step of [host.settleWindowMs, MINUTES, MINUTES]) {
    clock.now += step
    expect(await wakeAfterSettle(host)).toBeNull()
  }
  expect(sent).toEqual([])
  const v = await view()
  const waiting = v.needsYou.questions.filter(r => r.state.is === 'settled')
  expect(waiting.map(r => (r.state.is === 'settled' ? settledLabel(r.state.label, r.state.delivery) : ''))).toEqual([
    'Sends with your other answers: A',
    'Sends with your other answers: A',
  ])
  expect(heldAnswersText(v)).toBe('2 answers to send')
  const open = v.needsYou.questions.find(r => r.id === ids[2])!
  expect(footerActions(open).flatMap(k => [[k.action.label, k.hotkey]])).toContainEqual(['Send answers', 's'])
  expect(rowKeyPlan(open, false).flatMap(k => (k.slot === 'action' ? [k.action.label] : []))).not.toContain(
    'Send answers',
  )

  await answer(2)
  clock.now += host.settleWindowMs
  expect(await wakeAfterSettle(host)).toBeNull()
  const s = await host.read()
  expect(sent).toHaveLength(1)
  expect(s.sent.filter(x => x.deliveryId === sent[0]!.deliveryId)).toHaveLength(1)
  expect(sent[0]!.text.split('\n\n').slice(0, 2)).toEqual(messages)
  expect(sent[0]!.text.split('\n\n')).toHaveLength(3)
  for (const id of ids)
    expect(s.lastActions[id]!.delivery).toMatchObject({ message: sent[0]!.text, id: sent[0]!.deliveryId })
  expect(heldAnswersText(await view())).toBeNull()
})

test('Send answers sends the held answers at once, with a question still open and Undo not yet over', async () => {
  const { host, sent, ids, answer } = await batchHost(ASKS)
  await answer(0)
  await answer(1)
  await press(host, { action: 'send-answers', id: ids[2]! }, false, NO_HOLDS)
  expect(sent).toHaveLength(1)
  expect(sent[0]!.text.split('\n\n')).toHaveLength(2)
  const s = await host.read()
  expect(s.lastActions[ids[2]!]).toBeUndefined()
  expect(s.ledger.items.map(i => i.id)).toEqual([ids[2]])
})

test('nothing sends the batch on its own while a question is open: no timer is due, and a typed message sends none of it', async () => {
  const { host, clock, sent, answer } = await batchHost(ASKS)
  await answer(0)
  await answer(1)
  clock.now += host.settleWindowMs
  expect(await wakeAfterSettle(host)).toBeNull()
  await host.update(s => messageTyped(s, clock.now))
  clock.now += MINUTES
  await wakeAfterSettle(host)
  expect(sent).toEqual([])
})

test('another option pressed on a held answer replaces it in the batch and sends nothing', async () => {
  const { host, clock, sent, ids, answer } = await batchHost(ASKS.slice(0, 2))
  await answer(0)
  const first = (await host.read()).lastActions[ids[0]!]!.delivery
  await answer(0, 'B')
  clock.now += host.settleWindowMs
  await wakeAfterSettle(host)
  expect(sent).toEqual([])
  const s = await host.read()
  const held = s.lastActions[ids[0]!]!.delivery
  expect(
    held?.state === 'held' && held.isBatched && held.message !== (first?.state === 'held' ? first.message : ''),
  ).toBe(true)
  expect(Object.values(s.lastActions).filter(a => a.delivery?.state === 'held')).toHaveLength(1)
  await answer(1)
  clock.now += host.settleWindowMs
  await wakeAfterSettle(host)
  expect(sent).toHaveLength(1)
  expect(sent[0]!.text.startsWith(held?.state === 'held' ? held.message : '?')).toBe(true)
})

test('Undo of one answer leaves the other in the batch', async () => {
  const { host, sent, ids, answer } = await batchHost(ASKS)
  await answer(0)
  await answer(1)
  await press(host, { action: 'undo', id: ids[0]! }, false, NO_HOLDS)
  const s = await host.read()
  expect(s.lastActions[ids[0]!]).toBeUndefined()
  expect(s.lastActions[ids[1]!]!.delivery).toMatchObject({ state: 'held', isBatched: true })
  await press(host, { action: 'send-answers', id: ids[0]! }, false, NO_HOLDS)
  expect(sent).toHaveLength(1)
  expect(sent[0]!.text).toBe((s.lastActions[ids[1]!]!.delivery as { message: string }).message)
  expect((await host.read()).ledger.items.map(i => i.id).sort()).toEqual([ids[0], ids[2]].sort())
})

test('a refused batch marks both rows Not sent and reopens both questions', async () => {
  const { host, sent, ids, answer } = await batchHost(ASKS, 'together', true)
  await answer(0)
  await answer(1)
  await press(host, { action: 'send-answers', id: ids[2]! }, false, NO_HOLDS)
  expect(sent).toHaveLength(1)
  const s = await host.read()
  for (const id of ids.slice(0, 2))
    expect(s.lastActions[id]!.delivery).toEqual({ state: 'failed', reason: 'queue refused', id: sent[0]!.deliveryId })
  expect(s.ledger.items.map(i => i.id).sort()).toEqual([...ids].sort())
})

test('a Fix goes alone when its own Undo ends, while an answer stays held for the open question', async () => {
  const { host, clock, sent, ids, answer } = await batchHost(ASKS)
  await host.update(s => ({
    ...s,
    ledger: {
      ...s.ledger,
      findings: [{ id: 'f1', kind: 'issue', title: 'Leaks a handle', detail: 'Close it.', path: null, at: clock.now }],
    },
  }))
  await answer(0)
  await press(host, { action: 'address', id: 'f1' }, false, NO_HOLDS)
  expect((await host.read()).lastActions.f1!.delivery).toMatchObject({ state: 'held' })
  expect((await host.read()).lastActions.f1!.delivery).not.toHaveProperty('isBatched')
  clock.now += host.settleWindowMs
  await wakeAfterSettle(host)
  expect(sent).toHaveLength(1)
  expect(sent[0]!.text).not.toContain(ASKS[0])
  expect((await host.read()).lastActions[ids[0]!]!.delivery).toMatchObject({ state: 'held', isBatched: true })
})

test('a typed answer to a question waits in the batch beside a pressed one, and both go as one message', async () => {
  const { host, clock, sent, ids, answer, view } = await batchHost(ASKS)
  await answer(0)
  await press(host, { action: 'type', id: ids[1]!, text: 'Use Valkey' }, false, NO_HOLDS)
  clock.now += host.settleWindowMs
  expect(await wakeAfterSettle(host)).toBeNull()
  expect(sent).toEqual([])
  const typed = (await view()).needsYou.questions.find(r => r.id === ids[1])!
  expect(
    typed.state.is === 'settled' ? settledLabel(typed.state.label, typed.state.delivery, typed.state.reply) : '',
  ).toBe('Sends with your other answers: Use Valkey')
  await answer(2)
  clock.now += host.settleWindowMs
  await wakeAfterSettle(host)
  expect(sent).toHaveLength(1)
  const parts = sent[0]!.text.split('\n\n')
  expect(parts).toHaveLength(3)
  expect(parts[1]).toContain('Use Valkey')
})

test('in the together mode a typed question back still goes at once, and leaves the question open', async () => {
  const { host, sent, ids } = await batchHost(ASKS)
  await press(host, { action: 'type', id: ids[0]!, text: 'Why not A?' }, false, NO_HOLDS)
  expect(sent).toHaveLength(1)
  expect((await host.read()).ledger.items.map(i => i.id)).toContain(ids[0])
})

test('the note beside a typed message leaves out an answer still held, and names it once it is sent', async () => {
  const { host, ids, answer } = await batchHost(ASKS)
  await answer(0)
  const noteOn = async (text: string) => {
    let notes: string[] = []
    await host.update(s => {
      const r = notePrompt(CLAUDE_CODE, s, text, false)
      notes = r.notes
      return r.state
    })
    return notes.join('\n')
  }
  const resumed = startContext(CLAUDE_CODE, await host.read(), 'resume') ?? ''
  expect(resumed).toContain('Which queue?')
  expect(resumed).not.toContain('Which cache?')
  const before = await noteOn('Also add a README')
  expect(before).toContain('Which queue?')
  expect(before).not.toContain('Which cache?')
  await press(host, { action: 'send-answers', id: ids[1]! }, false, NO_HOLDS)
  expect(startContext(CLAUDE_CODE, await host.read(), 'resume')).toContain('Which cache?')
  expect(await noteOn('And a license')).toContain('"Which cache?" →')
})

test('an answer held past its Undo goes once the last open question is dismissed, with nothing else pressed', async () => {
  const { host, clock, sent, ids, answer } = await batchHost(ASKS.slice(0, 2))
  await answer(0)
  clock.now += host.settleWindowMs
  expect(await wakeAfterSettle(host)).toBeNull()
  await press(host, { action: 'dismiss', id: ids[1]! }, false, NO_HOLDS)
  expect(sent).toHaveLength(1)
  expect(sent[0]!.text).toContain(ASKS[0])
})

test('an answer held past its Undo goes at the next wake once the agent closes the last open question', async () => {
  const { host, clock, sent, ids, answer } = await batchHost(ASKS.slice(0, 2))
  await answer(0)
  clock.now += host.settleWindowMs
  await wakeAfterSettle(host)
  await host.update(
    s => recorded(CLAUDE_CODE, s, 'close', { id: ids[1]!, reason: 'not needed' }, clock.now, TOOL_FIELDS).state,
  )
  expect(sent).toEqual([])
  await wakeAfterSettle(host)
  expect(sent).toHaveLength(1)
})

test('with answers set to each, every answer goes alone when its Undo ends', async () => {
  const { host, clock, sent, answer } = await batchHost(ASKS, 'each')
  await answer(0)
  await answer(1)
  clock.now += host.settleWindowMs
  await wakeAfterSettle(host)
  expect(sent).toHaveLength(2)
  expect(new Set(sent.map(x => x.deliveryId)).size).toBe(2)
})

test('a held answer saved by a build before batches still goes when its Undo ends', async () => {
  const { host, clock, sent, ids, answer } = await batchHost(ASKS)
  await answer(0)
  await host.update(s => {
    const last = s.lastActions[ids[0]!]!
    if (last.delivery?.state !== 'held') return s
    const { isBatched: _isBatched, ...old } = last.delivery
    return { ...s, lastActions: { ...s.lastActions, [ids[0]!]: { ...last, delivery: old } } }
  })
  clock.now += host.settleWindowMs
  await wakeAfterSettle(host)
  expect(sent).toHaveLength(1)
})

test('the answers setting reads "each" only from the settings file that says so', async () => {
  const files: Record<string, string> = {
    '/x/inbox/config.json': '{"answers":"each"}',
    '/home/me/.config/inbox/config.json': '{"answers":"together"}',
  }
  const read = async (path: string) => {
    const text = files[path]
    if (text === undefined) throw new Error('missing')
    return text
  }
  const answersIn = async (env: Record<string, string>, from = read) => (await readAnswerSettings(env, from)).answers
  expect(await answersIn({ XDG_CONFIG_HOME: '/x', HOME: '/home/me' })).toBe('each')
  expect(await answersIn({ HOME: '/home/me' })).toBe('together')
  expect(await answersIn({ HOME: '/nobody' })).toBe('together')
  expect(await answersIn({ XDG_CONFIG_HOME: '/bad', HOME: '/home/me' }, async () => '{not json')).toBe('together')
})

test('with no Undo, an answer sent each alone goes at its press with no wake, while a Fix still waits out its Undo', async () => {
  const { host, clock, sent, ids, answer, view } = await batchHost(ASKS, 'each', false, 0)
  await host.update(s => ({
    ...s,
    ledger: {
      ...s.ledger,
      findings: [{ id: 'f1', kind: 'issue', title: 'Leaks a handle', detail: 'Close it.', path: null, at: clock.now }],
    },
  }))
  const answered = await answer(0)
  expect(answered.wakeAt).toBeNull()
  expect(sent).toHaveLength(1)
  expect(sent[0]!.text).toContain(ASKS[0])
  const row = (await view()).needsYou.questions.find(r => r.id === ids[0])
  expect(row?.state).toMatchObject({ is: 'settled', canUndo: false, offersUndo: false })
  expect(row?.actions.map(a => a.press.action)).not.toContain('undo')

  const fixed = await press(host, { action: 'address', id: 'f1' }, false, NO_HOLDS)
  expect(fixed.wakeAt).toBe(clock.now + host.settleWindowMs)
  expect(sent).toHaveLength(1)
  clock.now += host.settleWindowMs - 1
  await wakeAfterSettle(host)
  expect(sent).toHaveLength(1)
  await press(host, { action: 'undo', id: 'f1' }, false, NO_HOLDS)
  clock.now += 1
  await wakeAfterSettle(host)
  expect(sent).toHaveLength(1)
  expect((await host.read()).lastActions.f1).toBeUndefined()
})

test('with no Undo, together, each answer waits in the batch at once and the last one sends it in its own press', async () => {
  const { host, sent, ids, answer, view } = await batchHost(ASKS.slice(0, 2), 'together', false, 0)
  const first = await answer(0)
  expect(first.wakeAt).toBeNull()
  expect(sent).toEqual([])
  const row = (await view()).needsYou.questions.find(r => r.id === ids[0])
  expect(row?.state).toMatchObject({ is: 'settled', canUndo: false, delivery: 'batched' })
  const last = await answer(1)
  expect(last.wakeAt).toBeNull()
  expect(sent).toHaveLength(1)
  expect(sent[0]!.text).toContain(ASKS[0])
  expect(sent[0]!.text).toContain(ASKS[1])
  expect((await host.read()).lastActions[ids[1]!]!.delivery?.state).not.toBe('held')
})

test('with a 5 second Undo, an answer waits out its Undo, which can take it back, then goes', async () => {
  const { host, clock, sent, ids, answer, view } = await batchHost(ASKS.slice(0, 1), 'each', false, 5000)
  const answered = await answer(0)
  expect(answered.wakeAt).toBe(clock.now + 5000)
  const row = (await view()).needsYou.questions.find(r => r.id === ids[0])
  expect(row?.state).toMatchObject({ is: 'settled', canUndo: true, offersUndo: true, undoMs: 5000 })
  clock.now += 4999
  await wakeAfterSettle(host)
  expect(sent).toEqual([])
  clock.now += 1
  await wakeAfterSettle(host)
  expect(sent).toHaveLength(1)
})

test('undoSeconds reads 0 to 30 seconds, and 0 when it is missing, unreadable or out of range', async () => {
  const undoIn = async (text: string) => (await readAnswerSettings({ HOME: '/home/me' }, async () => text)).undoMs
  expect(await undoIn('{"undoSeconds":5}')).toBe(5000)
  expect(await undoIn('{"undoSeconds":30}')).toBe(30000)
  expect(await undoIn('{"undoSeconds":0.5}')).toBe(500)
  expect(await undoIn('{"undoSeconds":31}')).toBe(0)
  expect(await undoIn('{"undoSeconds":-1}')).toBe(0)
  expect(await undoIn('{"undoSeconds":"5"}')).toBe(0)
  expect(await undoIn('{}')).toBe(0)
  expect(await undoIn('{not json')).toBe(0)
  expect(await readAnswerSettings({ HOME: '/nobody' }, async () => Promise.reject(new Error('missing')))).toEqual({
    answers: 'together',
    undoMs: 0,
  })
})
