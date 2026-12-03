import { afterEach, beforeEach, expect, test } from 'bun:test'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { createInbox } from '../src/host'
import { visibleLength } from '../src/panel-text'
import { call, deps, endAgent, endWorld, makeCtx, pi, prompt, settle, spansText, startWorld, w } from './host-harness'
import type { DrawnNode } from './host-harness'
import { painted as paintedWithStyles, press, theme, tuiCtx, until } from './tui-harness'

/** The panel's text without its styles. */
const painted = (node: DrawnNode, width?: number) => paintedWithStyles(node, width).replace(/\x1b\[[0-9;]*m/g, '')

beforeEach(startWorld)
afterEach(endWorld)

const A_PID = 101
const B_PID = 202
const home = () => join(w.dir, 'state')
const shared = (pid: number) => ({ home: home(), pid, isAlive: (p: number) => p === A_PID || p === B_PID })
const sessionPath = (id: string) => join(home(), 'inbox/sessions', `omp-${id}.json`)
const pressFolder = (id: string) => join(home(), 'inbox/presses', `omp-${id}`)

type Options = {
  columns?: number
  isAsked?: boolean
  isTern?: boolean
  isLight?: boolean
  /** What omp's switch to another session does, by default switch. */
  switchSession?: (file: string) => Promise<{ cancelled: boolean }>
}

/**
 * Two omp processes on one shared inbox: A shows s1, whose agent asked "Use Node or Python?", and B shows s2 in a
 * terminal whose command context can switch sessions. Returns B's `/inbox full` panel, open on its first tab.
 */
async function othersPanel({ columns = 100, isAsked = true, isTern = false, isLight = false, ...o }: Options = {}) {
  createInbox(pi(), { ...deps(), isTern, shared: shared(B_PID) })
  const b = tuiCtx(columns)
  const switched: string[] = []
  b.ctx.sessionManager = (makeCtx('s2') as any).sessionManager
  b.ctx.switchSession = async (file: string) => {
    switched.push(file)
    return o.switchSession ? o.switchSession(file) : { cancelled: false }
  }
  const { custom } = b.ctx.ui
  if (isLight)
    b.ctx.ui.custom = (factory: any) =>
      custom((ui: unknown, _theme: unknown, keys: unknown, done: unknown) =>
        factory(ui, { ...theme, dark: false }, keys, done),
      )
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

  return { panel: b.components[0] as DrawnNode, components: b.components, opened, switched, columns }
}

/** Writes an ended copy of s1 as s3, whose omp session file opens it again. */
async function endedSession() {
  await until(() => readdirSync(join(home(), 'inbox/sessions')).includes('omp-s1.json'))
  const ended = { ...JSON.parse(readFileSync(sessionPath('s1'), 'utf8')), sessionId: 's3', pid: 999 }
  writeFileSync(sessionPath('s3'), JSON.stringify({ ...ended, reopen: { kind: 'omp-session', file: '/s/s3.jsonl' } }))
}

/** The click target of the first span node whose text has `label`, among Tern's line nodes. */
function targetOf(panel: DrawnNode, label: string): string {
  for (const line of panel.children())
    for (const span of line.children()) {
      const { actions } = span.props() as { actions?: { click?: string } }
      if (actions?.click && spansText(span).includes(label)) return actions.click
    }
  throw new Error(`No clickable span reads ${label}`)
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
  press(panel, '?')
  await until(() => painted(panel).includes("On Others, open the selected row's ended session"))
  press(panel, 'escape', 'escape')
  await opened
})

test('in Tern, the Others tab draws text nodes whose rows and buttons a click reaches', async () => {
  const { panel, opened } = await othersPanel({ isTern: true })
  await until(() => painted(panel).includes('Others'))
  panel.handlers.onAction?.(targetOf(panel, 'Others'))
  await until(() => painted(panel).includes('Use Node or Python?'))
  expect(painted(panel)).not.toMatch(/\x1b/)
  panel.handlers.onAction?.(targetOf(panel, 'Use Node or Python?'))
  panel.handlers.onAction?.(targetOf(panel, 'Python'))
  await until(() => painted(panel).includes('Sending…'))
  await until(() => readdirSync(pressFolder('s1')).length === 0)
  press(panel, 'escape')
  await opened
})

test('the Others tab says nothing waits when no other session has an open item, at a narrow width', async () => {
  const { panel, opened, columns } = await othersPanel({ columns: 40, isAsked: false })
  press(panel, '5')
  await until(() => painted(panel, columns).includes('Nothing waits in other sessions'))
  for (const line of painted(panel, columns).split('\n')) expect(line.length).toBeLessThanOrEqual(columns)
  press(panel, 'escape')
  await opened
})

test("in omp's light theme at a narrow width, another session's row and its buttons fit the panel", async () => {
  const { panel, opened, columns } = await othersPanel({ columns: 40, isLight: true })
  press(panel, '5')
  await until(() => painted(panel, columns).includes('Use Node'))
  const lines = paintedWithStyles(panel, columns).split('\n')
  for (const line of lines) expect(visibleLength(line)).toBeLessThanOrEqual(columns)
  expect(painted(panel, columns)).toContain('Python')
  press(panel, 'escape')
  await opened
})

test("an ended session's fold starts shut, and Open session closes the panel and switches omp to it", async () => {
  const { panel, opened, switched } = await othersPanel()
  await endedSession()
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

test('a switch omp refuses opens the panel again on its row, which says why, with no notice', async () => {
  const refused = async () => {
    throw new Error('the session file is gone')
  }
  const { panel, components, opened, switched } = await othersPanel({ switchSession: refused })
  await endedSession()
  press(panel, '5')
  await until(() => painted(panel).includes('Ended sessions'))
  press(panel, 'down', 'enter')
  await until(() => painted(panel).includes('Open session'))
  press(panel, 'down', 'o')
  await until(() => components.length === 2)
  const again: DrawnNode = components[1]
  await until(() => painted(again).includes('Could not open the session: the session file is gone'))
  expect(switched).toEqual(['/s/s3.jsonl'])
  expect(w.notices).toEqual([])
  press(again, 'escape')
  await opened
})
