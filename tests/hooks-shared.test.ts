import { expect, mock } from 'claude-code/testing'
import { test } from './test-with-timeout'
import { PRESS_POLL_MS } from '../hooks/herdr-app'
import { SETTLED_MS } from '../hooks/timing'
import { w, world } from './hooks-world'

const HOME = '/home/person'
const FILE = `${HOME}/.local/state/inbox/sessions/claude-code-session-1.json`
const envelope = () => JSON.parse(w.written[FILE]!)

test('each change publishes the conversation to the shared inbox naming its Claude Code process, and the end writes it once more naming none', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  world($, on, [], { HOME })

  await $.session.start({ cwd: '/tmp/project', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'mcp__inbox__record', kind: 'question', ask: 'Ship it?', options: ['yes', 'no'] })
  await clock.settle()
  expect(envelope()).toMatchObject({
    format: 1,
    host: 'claude-code',
    agent: 'Claude',
    sessionId: 'session-1',
    terminal: '',
    pid: 100,
    projectFolder: '/tmp/project',
    reopen: { kind: 'command', argv: ['claude', '--resume', 'session-1'] },
  })
  expect(envelope().session.ledger.items.map((i: { ask: string }) => i.ask)).toEqual(['Ship it?'])
  expect(w.ran).toContainEqual(['mkdir', '-p', '-m', '700', '--', `${HOME}/.local/state/inbox/sessions`])
  expect(w.ran).toContainEqual([
    'chmod',
    '--',
    '700',
    `${HOME}/.local/state/inbox`,
    `${HOME}/.local/state/inbox/sessions`,
  ])
  expect(w.ran.some(argv => argv[0] === 'chmod' && argv[2] === '600' && argv[3]!.startsWith(FILE))).toBe(true)

  await $.session.end({ reason: 'other', sessionId: 'session-1' } as never)
  await clock.settle()
  expect(envelope().pid).toBeUndefined()
  expect(envelope().session.ledger.items.map((i: { ask: string }) => i.ask)).toEqual(['Ship it?'])
})

test('an answer another session writes to the shared inbox is applied, sent as the person’s prompt, and reported in the next file', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  world($, on, [], { HOME })
  const pressPath = `${HOME}/.local/state/inbox/presses/claude-code-session-1/p1.json`

  await $.session.start({ cwd: '/tmp/project', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'mcp__inbox__record', kind: 'question', ask: 'Ship it?', options: ['yes', 'no'] })
  await clock.settle()
  const id = envelope().session.ledger.items[0].id
  const holds = { replies: {}, discarded: {}, shownSince: null }
  w.written[pressPath] = JSON.stringify({
    format: 1,
    id: 'p1',
    pressedAt: 1,
    press: { action: 'answer', id, option: 'yes' },
    holds,
  })
  await clock.advance(PRESS_POLL_MS)
  await clock.settle()
  await clock.advance(SETTLED_MS)
  await clock.settle()

  expect(w.written[pressPath]).toBeUndefined()
  expect(envelope().session.ledger.items).toEqual([])
  expect(envelope().lastPress).toEqual({ id: 'p1', outcome: 'applied' })
  expect(w.sent).toEqual(['Re "Ship it?": yes'])
})

test('a press for a conversation whose shared file names another process is left for that process', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  world($, on, [], { HOME })
  const pressPath = `${HOME}/.local/state/inbox/presses/claude-code-session-1/p1.json`

  await $.session.start({ cwd: '/tmp/project', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'mcp__inbox__record', kind: 'task', ask: 'Ship it' })
  await clock.settle()
  const id = envelope().session.ledger.items[0].id
  w.written[FILE] = JSON.stringify({ ...envelope(), pid: 200 })
  const press = {
    format: 1,
    id: 'p1',
    pressedAt: 1,
    press: { action: 'done', id },
    holds: { replies: {}, discarded: {}, shownSince: null },
  }
  w.written[pressPath] = JSON.stringify(press)
  await clock.advance(PRESS_POLL_MS)
  await clock.settle()

  expect(w.written[pressPath]).toBe(JSON.stringify(press))
})

test('a publish to the shared inbox that fails is logged as the shared inbox’s, not Herdr’s', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  world($, on, [], { HOME })
  w.isMoveFailing = true

  await $.session.start({ cwd: '/tmp/project', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'mcp__inbox__record', kind: 'question', ask: 'Ship it?', options: ['yes', 'no'] })
  await clock.settle()

  const failed = w.logged.filter(line => line.includes('publish failed'))
  expect(failed.length).toBeGreaterThan(0)
  expect(failed.filter(line => !line.startsWith('Shared inbox publish failed: '))).toEqual([])
})
