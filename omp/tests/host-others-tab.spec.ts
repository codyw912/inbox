import { afterEach, beforeEach, expect, test } from 'bun:test'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { createInbox } from '../src/host'
import { call, deps, endAgent, endWorld, makeCtx, pi, prompt, settle, startWorld, w } from './host-harness'
import type { DrawnNode } from './host-harness'
import { painted as paintedWithStyles, press, tuiCtx, until } from './tui-harness'

/** The panel's text without its styles. */
const painted = (node: DrawnNode, width?: number) => paintedWithStyles(node, width).replace(/\x1b\[[0-9;]*m/g, '')

beforeEach(startWorld)
afterEach(endWorld)

const A_PID = 101
const B_PID = 202
const home = () => join(w.dir, 'state')
const shared = (pid: number) => ({ home: home(), pid, isAlive: (p: number) => p === A_PID || p === B_PID })
const sessionPath = (id: string) => join(home(), 'inbox/sessions', `${id}.json`)
const pressFolder = (id: string) => join(home(), 'inbox/presses', id)

/**
 * Two omp processes on one shared inbox: A shows s1, whose agent asked "Use Node or Python?", and B shows s2 in a
 * terminal whose command context can switch sessions. Returns B's `/inbox full` panel, open on its first tab.
 */
async function othersPanel(columns = 100, isAsked = true) {
  createInbox(pi(), { ...deps(), shared: shared(B_PID) })
  const b = tuiCtx(columns)
  const switched: string[] = []
  b.ctx.sessionManager = (makeCtx('s2') as any).sessionManager
  b.ctx.switchSession = async (file: string) => {
    switched.push(file)
    return { cancelled: false }
  }
  await call('session_start', {}, b.ctx)
  const { commands } = w
  w.handlers = new Map()
  w.tools = new Map()
  w.commands = new Map()
  createInbox(pi(), { ...deps(), shared: shared(A_PID) })
  await call('session_start', { type: 'session_start' })
  if (isAsked) {
    await prompt('Add a greeting CLI')
    await endAgent('Plan written. Which runtime?')
    await settle()
  }
  const opened = commands.get('inbox').handler('full', b.ctx)
  await until(() => b.components.length > 0)
  const panel: DrawnNode = b.components[0]

  return { panel, opened, switched, columns }
}

test("the Others tab lists another session's question under its label and host, and a press reaches that session", async () => {
  const { panel, opened } = await othersPanel()
  await until(() => painted(panel).includes('Others'))
  press(panel, '5')
  await until(() => painted(panel).includes('Use Node or Python?'))
  const text = painted(panel)
  expect(text).toMatch(/Others 1/)
  expect(text).toMatch(/omp\s*$/m)
  expect(text).toContain('Node')
  press(panel, 'enter')
  await until(() => painted(panel).includes('Sending…'))
  await until(() => readdirSync(pressFolder('s1')).length === 0)
  press(panel, 'escape')
  await opened
})

test('the Others tab says nothing waits when no other session has an open item, at a narrow width', async () => {
  const { panel, opened, columns } = await othersPanel(40, false)
  press(panel, '5')
  await until(() => painted(panel, columns).includes('Nothing waits in other sessions'))
  for (const line of painted(panel, columns).split('\n')) expect(line.length).toBeLessThanOrEqual(columns)
  press(panel, 'escape')
  await opened
})

test("an ended session's fold starts shut, and Open session closes the panel and switches omp to it", async () => {
  const { panel, opened, switched } = await othersPanel()
  await until(() => readdirSync(join(home(), 'inbox/sessions')).includes('s1.json'))
  const ended = { ...JSON.parse(readFileSync(sessionPath('s1'), 'utf8')), sessionId: 's3', pid: 999 }
  writeFileSync(sessionPath('s3'), JSON.stringify({ ...ended, reopen: { kind: 'omp-session', file: '/s/s3.jsonl' } }))
  press(panel, '5')
  await until(() => painted(panel).includes('Ended sessions'))
  expect(painted(panel).match(/Use Node or Python\?/g)).toHaveLength(1)
  press(panel, 'down', 'enter')
  await until(() => painted(panel).match(/Use Node or Python\?/g)?.length === 2)
  expect(painted(panel)).toContain('Open session')
  press(panel, 'down', 'o')
  await opened
  await settle()
  expect(switched).toEqual(['/s/s3.jsonl'])
})
