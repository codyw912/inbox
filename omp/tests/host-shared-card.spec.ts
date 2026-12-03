import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { sendPress } from '../../hooks/all-sessions'
import { placeLabel, sessionLabel } from '../../hooks/all-sessions-view'
import { NO_HOLDS } from '../../hooks/timing'
import type { AskAnswer, AskQuestion } from '../src/decision-view'
import { createInbox } from '../src/host'
import { privateFiles } from '../src/host-presses'
import {
  call,
  deps,
  endAgent,
  endWorld,
  makeCtx,
  pi,
  prompt,
  settle,
  spansText,
  startWorld,
  state,
  w,
} from './host-harness'
import type { DrawnNode } from './host-harness'
import { painted, theme, tuiCtx, until } from './tui-harness'

beforeEach(startWorld)
afterEach(endWorld)

const A_PID = 101
const B_PID = 202
const home = () => join(w.dir, 'state')
/** The pids whose processes run, which a test empties of A's to end its session. */
const alive = new Set<number>()
const shared = (pid: number) => ({ home: home(), pid, isAlive: (p: number) => alive.has(p) })
const published = (id: string) => JSON.parse(readFileSync(join(home(), 'inbox/sessions', `omp-${id}.json`), 'utf8'))
const pressFolder = (id: string) => join(home(), 'inbox/presses', `omp-${id}`)

type Answer = (questions: AskQuestion[]) => AskAnswer[] | undefined | Promise<AskAnswer[] | undefined>

/**
 * Two omp processes on one shared inbox: B shows s2 in a terminal, with an ask dialog that records what it was asked
 * and answers with `answer`, and A shows s1, where its agent asked "Use Node or Python?". Each host registers its own
 * handlers, so B's are kept aside and the harness's calls reach A.
 */
async function twoHosts(answer: Answer = () => undefined, isTern = false) {
  alive.clear()
  alive.add(A_PID).add(B_PID)
  createInbox(pi(), { ...deps(), isTern, shared: shared(B_PID) })
  const b = tuiCtx(100)
  b.ctx.sessionManager = (makeCtx('s2') as any).sessionManager
  const asked: AskQuestion[][] = []
  b.ctx.ui.askDialog = async (questions: AskQuestion[]) => {
    asked.push(questions)
    const results = await answer(questions)
    return results && { kind: 'submit', results }
  }
  await call('session_start', {}, b.ctx)
  const { commands, tools } = w
  w.handlers = new Map()
  w.tools = new Map()
  w.commands = new Map()
  createInbox(pi(), { ...deps(), shared: shared(A_PID) })
  await call('session_start', { type: 'session_start' })
  await prompt('Add a greeting CLI')
  await endAgent('Plan written. Which runtime?')
  await settle()
  const record = (args: Record<string, unknown>) =>
    tools.get('record').execute('call', args, undefined, undefined, b.ctx)

  return { ...b, asked, record, review: () => commands.get('ctrl+alt+i').handler(b.ctx) }
}

/** B's band in a terminal, drawn once A's question reaches it. */
async function terminalBand(b: Awaited<ReturnType<typeof twoHosts>>) {
  const band = (b.widgets[0]!.content as any)({ requestRender() {} }, theme)
  await until(() => band.render(80).some((l: string) => l.includes('in other sessions')))
  return band as { render(width: number): string[]; dispose(): void }
}

/** Waits for A to apply the presses B wrote, then lets A's reply go to its agent. */
async function applied() {
  await until(() => readdirSync(pressFolder('s1')).length === 0)
  await settle()
  w.clock += 5000
  w.timers.at(-1)!.fn()
  await settle()
}

test("another session's question follows this session's items in the card, and its answer reaches that session's agent", async () => {
  const b = await twoHosts(questions => [{ id: questions.at(-1)!.id, selectedOptions: ['Node'] }])
  await b.record({ kind: 'task', ask: 'Sign in to the registry' })
  const band = await terminalBand(b)

  await b.review()

  const a = published('s1')
  expect(b.asked[0]!.map(q => [q.header, q.question])).toEqual([
    [undefined, 'Task: Sign in to the registry'],
    [`${sessionLabel(a)} · omp`, 'Use Node or Python?'],
  ])
  expect(b.asked[0]![1]!.options.map(o => o.label)).toEqual(['Node', 'Python'])
  expect(w.notices.at(-1)).toBe(`Sent to omp in ${placeLabel(a)}`)
  await applied()
  expect(w.sent).toEqual([{ text: 'Re "Use Node or Python?": Node', options: { deliverAs: 'followUp' } }])
  expect(state('s1').ledger.items).toEqual([])
  expect(state('s2').ledger.items.map((i: { ask: string }) => i.ask)).toEqual(['Sign in to the registry'])
  band.dispose()
})

test("an answer to another session's question that was answered there while the card was open is not sent, and says why", async () => {
  const b = await twoHosts(async questions => {
    const [item] = published('s1').session.ledger.items
    await sendPress(
      privateFiles(home()),
      home(),
      { host: 'omp', sessionId: 's1' },
      {
        format: 1,
        id: 'p0',
        pressedAt: w.clock,
        press: { action: 'answer', id: item.id, option: 'Python' },
        holds: NO_HOLDS,
      },
    )
    await applied()
    return [{ id: questions.at(-1)!.id, selectedOptions: ['Node'] }]
  })
  const band = await terminalBand(b)

  await b.review()

  expect(w.notices.at(-1)).toBe(`Not sent to omp in ${placeLabel(published('s1'))}: that item is no longer open there`)
  expect(readdirSync(pressFolder('s1'))).toEqual([])
  expect(state('s1').ledger.closed.map((c: { outcome: string }) => c.outcome)).toEqual(['Python'])
  band.dispose()
})

test("an answer to another session's question is not sent once that session ended, and says so", async () => {
  const b = await twoHosts(questions => {
    alive.delete(A_PID)
    return [{ id: questions.at(-1)!.id, selectedOptions: ['Node'] }]
  })
  const band = await terminalBand(b)

  await b.review()

  expect(w.notices.at(-1)).toBe(`Not sent to omp in ${placeLabel(published('s1'))}: that session ended`)
  expect(readdirSync(pressFolder('s1'))).toEqual([])
  band.dispose()
})

test("a note on a choice for another session's question goes to that session's agent with the answer", async () => {
  const b = await twoHosts(questions => [
    { id: questions[0]!.id, selectedOptions: ['Python'], note: 'We already ship Python 3.12' },
  ])
  const band = await terminalBand(b)

  await b.review()
  await applied()

  expect(state('s1').ledger.closed.map((c: { ask: string; outcome: string }) => [c.ask, c.outcome])).toEqual([
    ['Use Node or Python?', 'Python'],
  ])
  const told = w.sent.map(m => m.text).join('\n')
  expect(told).toContain('Python')
  expect(told).toContain('We already ship Python 3.12')
  band.dispose()
})

test('the band counts what waits in other sessions after this session’s questions, and alone above its count line', async () => {
  const b = await twoHosts()
  const band = await terminalBand(b)
  const [summary, counts] = band.render(80)
  expect(summary).toContain('1 in other sessions · Ctrl+Alt+I')
  expect(summary).not.toContain('Use Node or Python?')
  expect(counts).toContain('/inbox full to open')

  await b.record({ kind: 'question', ask: 'Pick a store?', options: ['SQLite', 'JSON'], rec: 'SQLite' })
  await until(() => band.render(80)[0]!.includes('Pick a store?'))
  expect(band.render(80)[0]).toContain('1 question · 1 in other sessions · Ctrl+Alt+I · Pick a store?')
  band.dispose()
})

test('in Tern, the band shows the Answer row when only other sessions wait', async () => {
  const b = await twoHosts(undefined, true)
  const band: DrawnNode = (b.widgets[0]!.content as any)(
    { requestRender() {}, size: () => ({ columns: 100, rows: 40 }) },
    {},
  )
  await until(() => painted(band).includes('in other sessions'))

  const [asks] = band.children()
  expect(asks!.props().role).toBe('inbox.band.asks')
  expect(asks!.children().map(c => c.props().text ?? spansText(c))).toEqual(['1 in other sessions', '', 'Answer'])
})

test('only their owner can open the shared inbox’s folders or read its sessions and presses', async () => {
  const umask = process.umask(0o022)
  try {
    mkdirSync(join(home(), 'inbox/sessions'), { recursive: true, mode: 0o755 })
    await twoHosts()
    await sendPress(
      privateFiles(home()),
      home(),
      { host: 'omp', sessionId: 's9' },
      {
        format: 1,
        id: 'p1',
        pressedAt: w.clock,
        press: { action: 'done', id: 'x' },
        holds: NO_HOLDS,
      },
    )
    const mode = (path: string) => statSync(join(home(), 'inbox', path)).mode & 0o777

    expect(['', 'sessions', 'presses', 'presses/omp-s1', 'presses/omp-s2', 'presses/omp-s9'].map(mode)).toEqual(
      Array(6).fill(0o700),
    )
    expect([mode('sessions/omp-s1.json'), mode('sessions/omp-s2.json'), mode('presses/omp-s9/p1.json')]).toEqual([
      0o600, 0o600, 0o600,
    ])
  } finally {
    process.umask(umask)
  }
})
