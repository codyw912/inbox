import { expect } from 'claude-code/testing'
import { test } from './test-with-timeout'

import { CLAUDE_CODE } from '../hooks/model-text'
import { recorded } from '../hooks/session-presses'
import { sessionView } from '../hooks/session-view'
import { press, wakeAfterSettle } from '../hooks/host-press'
import { checkOpenedFiles, editedFiles } from '../hooks/opened-files'
import { feedbackText } from '../hooks/feedback'
import { upgradeSession } from '../hooks/session-files'
import type { RowPress } from '../hooks/presses'
import type { RowView } from '../hooks/rows'
import { NO_HOLDS } from '../hooks/timing'
import { fakeHost } from './session-fake-host'
import { applyHerdrFile } from '../hooks/herdr-app'
import { HERDR_FORMAT } from '../hooks/herdr'
import { TOOL_FIELDS } from '../hooks/tool-schemas'

const PLAN = '/repo/notes/plan.md'

/**
 * A session with one question or task whose Open step opens `PLAN`, a clock the test moves, the files' modification
 * times the test sets, and every delivery it makes.
 */
async function filesHost(kind: 'question' | 'task', state: 'accepted' | 'rejected' = 'accepted') {
  const clock = { now: 1_000_000 }
  const times = new Map([[PLAN, 5_000]])
  const sent: string[] = []
  const host = {
    ...fakeHost(async () => null).host,
    now: () => clock.now,
    stamp: async (_s: unknown, target: string) => {
      const mtimeMs = times.get(target)
      return mtimeMs === undefined ? null : { path: target, mtimeMs }
    },
    deliver: async (_s: unknown, text: string) => {
      sent.push(text)
      return state === 'accepted'
        ? { state: 'accepted' as const, queuedId: null }
        : { state: 'rejected' as const, reason: 'queue refused' }
    },
  }
  const entry =
    kind === 'question'
      ? { kind, ask: 'Which plan?', options: ['A', 'B'], steps: [PLAN] }
      : { kind, ask: 'Review the plan', steps: [PLAN] }
  await host.update(s => recorded(CLAUDE_CODE, s, 'record', entry, clock.now, TOOL_FIELDS).state)
  const id = (await host.read()).ledger.items[0]!.id
  const row = async (): Promise<RowView> => {
    const v = sessionView(await host.read(), clock.now, host.settleWindowMs, { ...NO_HOLDS, shownSince: 0 })
    return [...v.needsYou.questions, ...v.needsYou.tasks].find(r => r.id === id)!
  }
  const pressOf = async (action: RowPress['action']) => (await row()).actions.find(a => a.press.action === action)
  const run = async (action: RowPress['action']) => press(host, (await pressOf(action))!.press, false, NO_HOLDS)

  return { host, clock, times, sent, id, row, pressOf, run }
}

test('an Open step press records the file it opened with its modification time', async () => {
  const { host, id, run } = await filesHost('question')
  await run('step')

  expect((await host.read()).openedFiles).toEqual({ [id]: [{ path: PLAN, name: 'plan.md', mtimeMs: 5_000 }] })
})

test('a file not changed since it opened shows no "✎ Edited" and no Send edits', async () => {
  const { host, row, pressOf, run } = await filesHost('task')
  await run('step')
  await checkOpenedFiles(host)

  const r = await row()
  expect(r.feedback?.is).not.toBe('edited')
  expect(await pressOf('send-edits')).toBeUndefined()
})

test('a newer modification time shows "✎ Edited plan.md" and Send edits on key y', async () => {
  const { host, times, row, pressOf, run } = await filesHost('task')
  await run('step')
  times.set(PLAN, 9_000)
  await checkOpenedFiles(host)

  expect(feedbackText((await row()).feedback!, 'terminal')).toBe('✎ Edited plan.md')
  const sendEdits = await pressOf('send-edits')
  expect(sendEdits).toMatchObject({ label: 'Send edits', hotkey: 'y', emphasis: 'primary' })
})

test("on a question, Send edits closes it as answered and its message waits in the batch, naming the file's path", async () => {
  const { host, clock, times, sent, id, run } = await filesHost('question')
  await run('step')
  times.set(PLAN, 9_000)
  await checkOpenedFiles(host)
  await run('send-edits')

  const s = await host.read()
  expect(s.ledger.items).toEqual([])
  expect(s.ledger.closed.find(c => c.id === id)).toMatchObject({ how: 'answered', outcome: 'Edited plan.md' })
  const delivery = s.lastActions[id]!.delivery
  expect(delivery?.state).toBe('held')
  expect(delivery?.state === 'held' && delivery.message).toContain(`\`${PLAN}\``)

  clock.now += host.settleWindowMs
  await wakeAfterSettle(host)
  expect(sent).toHaveLength(1)
  expect(sent[0]).toContain(`\`${PLAN}\``)
})

test('on a task, Send edits goes once its Undo ends, the task stays open, and its edits clear once delivery is accepted', async () => {
  const { host, clock, times, sent, id, row, pressOf, run } = await filesHost('task')
  await run('step')
  times.set(PLAN, 9_000)
  await checkOpenedFiles(host)
  await run('send-edits')
  expect(sent).toEqual([])
  clock.now += host.settleWindowMs
  await wakeAfterSettle(host)

  expect(sent).toHaveLength(1)
  expect(sent[0]).toContain(`\`${PLAN}\``)
  const s = await host.read()
  expect(s.ledger.items.map(i => i.id)).toEqual([id])
  expect(s.openedFiles[id]).toEqual([{ path: PLAN, name: 'plan.md', mtimeMs: 9_000 }])
  expect((await row()).feedback?.is).not.toBe('edited')
  expect(await pressOf('send-edits')).toBeUndefined()

  // A save after the send counts as a new edit, offered again while the agent has not yet read the first.
  times.set(PLAN, 12_000)
  await checkOpenedFiles(host)
  expect(editedFiles(await host.read(), id)).toEqual([
    { path: PLAN, name: 'plan.md', mtimeMs: 9_000, editedMs: 12_000 },
  ])
  expect(await pressOf('send-edits')).toBeDefined()
})

test("on a task, a refused Send edits keeps the file's edits to send again", async () => {
  const { host, clock, times, sent, pressOf, run } = await filesHost('task', 'rejected')
  await run('step')
  times.set(PLAN, 9_000)
  await checkOpenedFiles(host)
  await run('send-edits')
  clock.now += host.settleWindowMs
  await wakeAfterSettle(host)

  expect(sent).toHaveLength(1)
  expect(await pressOf('send-edits')).toBeDefined()
})

test('a session saved before opened files were kept loads with none, and keeps the ones it saved', async () => {
  const { host, id, run } = await filesHost('task')
  await run('step')
  const s = await host.read()
  const { openedFiles, ...old } = s

  expect(upgradeSession(old).openedFiles).toEqual({})
  expect(upgradeSession(s).openedFiles).toEqual(openedFiles)
  expect(upgradeSession(s).openedFiles[id]).toHaveLength(1)
})

test('a file the Herdr look opened and the person saved before the host read the press still shows Send edits', async () => {
  const { host, clock, times, id, row, pressOf } = await filesHost('task')
  const step = (await pressOf('step'))!.press
  const pressedAt = clock.now
  times.set(PLAN, pressedAt + 500)
  clock.now += 2_000
  const file = {
    format: HERDR_FORMAT as typeof HERDR_FORMAT,
    id: 'h1',
    pressedAt,
    press: step,
    holds: NO_HOLDS,
    result: { error: null },
  }
  await applyHerdrFile(host, file)
  await checkOpenedFiles(host)

  expect(editedFiles(await host.read(), id).map(f => f.path)).toEqual([PLAN])
  expect(feedbackText((await row()).feedback!, 'terminal')).toBe('✎ Edited plan.md')
})

test('a file dated ahead of the clock that the Herdr look opened and nobody saved shows nothing new', async () => {
  const { host, clock, times, id, pressOf } = await filesHost('task')
  const step = (await pressOf('step'))!.press
  times.set(PLAN, clock.now + 60_000)
  const file = {
    format: HERDR_FORMAT as typeof HERDR_FORMAT,
    id: 'h2',
    pressedAt: clock.now,
    press: step,
    holds: NO_HOLDS,
    result: { error: null },
  }
  clock.now += 2_000
  await applyHerdrFile(host, file)
  await checkOpenedFiles(host)

  expect(editedFiles(await host.read(), id)).toEqual([])
})
