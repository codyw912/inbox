import { afterEach, beforeEach, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { sendPress } from '../../hooks/all-sessions'
import { NO_HOLDS } from '../../hooks/timing'
import { createInbox } from '../src/host'
import { call, deps, endAgent, endWorld, makeCtx, pi, prompt, settle, startWorld, state, w } from './host-harness'

beforeEach(startWorld)
afterEach(endWorld)

const A_PID = 101
const B_PID = 202
const home = () => join(w.dir, 'state')
const shared = (pid: number) => ({ home: home(), pid, isAlive: (p: number) => p === A_PID || p === B_PID })
const sessionPath = (id: string) => join(home(), 'inbox/sessions', `omp-${id}.json`)
const published = (id: string) => JSON.parse(readFileSync(sessionPath(id), 'utf8'))

const files = {
  write: async (path: string, text: string) => {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, text)
  },
  move: (from: string, to: string) => rename(from, to),
  remove: (path: string) => rm(path, { force: true }),
}

async function until(isReady: () => boolean) {
  for (let waited = 0; !isReady() && waited < 4000; waited += 10) await Bun.sleep(10)
  expect(isReady()).toBe(true)
}

/**
 * Two omp processes on one shared inbox: B shows s2, and A shows s1, where its agent asked a question. Each host
 * registers its own handlers, so B's are set aside and the harness's calls reach A.
 */
async function twoHosts() {
  createInbox(pi(), { ...deps(), shared: shared(B_PID) })
  await call('session_start', { type: 'session_start' }, makeCtx('s2'))
  w.handlers = new Map()
  w.tools = new Map()
  w.commands = new Map()
  const inbox = createInbox(pi(), { ...deps(), shared: shared(A_PID) })
  await call('session_start', { type: 'session_start' })
  await prompt('Add a greeting CLI')
  await endAgent('Plan written. Which runtime?')
  await settle()

  return inbox
}

test('a press another session writes to the shared inbox is applied by the omp that runs the session, which tells its agent', async () => {
  const inbox = await twoHosts()
  expect(published('s1')).toMatchObject({
    host: 'omp',
    pid: A_PID,
    reopen: { kind: 'omp-session', file: '/sessions/s1.jsonl' },
  })
  expect(published('s2').pid).toBe(B_PID)
  const [item] = state().ledger.items
  const press = { action: 'answer' as const, id: item.id as string, option: 'Node' }

  await sendPress(
    files,
    home(),
    { host: 'omp', sessionId: 's1' },
    { format: 1, id: 'p1', pressedAt: w.clock, press, holds: NO_HOLDS },
  )
  const folder = join(home(), 'inbox/presses/omp-s1')
  await until(() => readdirSync(folder).length === 0)
  await settle()
  w.clock += 5000
  w.timers.at(-1)!.fn()
  await settle()

  expect(w.sent).toEqual([{ text: 'Re "Use Node or Python?": Node', options: { deliverAs: 'followUp' } }])
  expect((await inbox.screen(makeCtx())).view.needsYou.questions).toEqual([])
  expect(published('s1').lastPress).toEqual({ id: 'p1', outcome: 'applied' })
})

test('a session omp leaves or shuts down stays in the shared inbox as ended, with how to open it again', async () => {
  await twoHosts()
  const runningAt = published('s1').writtenAt as number

  await call('session_switch', { type: 'session_switch', reason: 'new' }, makeCtx('s3'))
  await settle()
  const left = published('s1')
  expect(left.pid).toBeUndefined()
  expect(left.writtenAt).toBeGreaterThan(runningAt)
  expect(left.reopen).toEqual({ kind: 'omp-session', file: '/sessions/s1.jsonl' })
  expect(left.session.ledger.items).toHaveLength(1)
  expect(published('s3').pid).toBe(A_PID)

  await call('session_shutdown', { type: 'session_shutdown' }, makeCtx('s3'))
  expect(published('s3').pid).toBeUndefined()
  expect(published('s2').pid).toBe(B_PID)
})
