import { expect, test } from 'bun:test'

import { CLIENT_NAMES } from '../../hooks/client-names'
import type { OthersTab } from '../../hooks/others-tab'
import { INITIAL_UI } from '../src/panel'
import type { PanelScreen, PanelUi } from '../src/panel'
import { handleClick, handleKey } from '../src/panel-keys'
import { entriesOf } from '../src/panel-entries'
import { linesOf } from '../src/panel-lines'
import { describePanel } from '../src/panel-native'
import type { NativeBlock, NativeFold, NativeRow } from '../src/panel-native-rows'
import { NOW, firstQuestion, plannedLabels, screenOf } from './panel-harness'

const describe = (screen: PanelScreen, ui: PanelUi) => describePanel(screen, ui, NOW, { width: 80, height: 40 })
const textOf = (b: { head: { t: string }[] }) => b.head.map(s => s.t).join('')

/** Every block, folds' children included. */
const flat = (blocks: NativeBlock[]): NativeBlock[] =>
  blocks.flatMap(b => (b.kind === 'fold' ? [b, ...flat(b.children)] : [b]))
const rowsOf = (blocks: NativeBlock[]) => flat(blocks).filter((b): b is NativeRow => b.kind === 'row')
const headingsOf = (blocks: NativeBlock[]) => flat(blocks).flatMap(b => (b.kind === 'heading' ? [textOf(b)] : []))

/** The demo with another running session asking the demo's first question, and an ended one asking it too. */
function withOthers(): PanelScreen {
  const screen = screenOf()
  const question = firstQuestion(screen)
  const group = (sessionId: string, isRunning: boolean) => {
    const id = `omp:${sessionId}/${question.id}`
    return {
      host: 'omp' as const,
      sessionId,
      id: `omp:${sessionId}`,
      label: `inbox · ${sessionId}`,
      place: `inbox · ${sessionId}`,
      isRunning,
      at: NOW,
      rows: [
        {
          host: 'omp' as const,
          sessionId,
          id,
          itemId: question.id,
          isRunning,
          row: { ...question, id },
          openSession: null,
        },
      ],
    }
  }
  const others: OthersTab = {
    running: [group('s1', true)],
    ended: { title: 'Ended sessions', hint: 'Only Dismiss is sent.', count: 1, groups: [group('s3', false)] },
    count: 1,
  }

  return { ...screen, others }
}

test('the tabs carry their counts and click targets, and Close closes the panel as Esc does', () => {
  const screen = withOthers()
  const view = describe(screen, INITIAL_UI)
  expect(view.tabs.map(t => [t.label, t.count, t.target])).toEqual([
    ['Status', null, 'tab:1'],
    ['Asks', String(screen.view.needsYou.count), 'tab:2'],
    ['Finds', String(screen.view.findings.count), 'tab:3'],
    ['PRs', String(screen.view.prs.count), 'tab:4'],
    ['Others', '1', 'tab:5'],
  ])
  expect(view.active).toBe('needsYou')
  expect(view.banners).toEqual([])
  expect(describe({ ...screen, isDemo: true }, INITIAL_UI).banners).toHaveLength(1)
  expect(view.hints.map(h => h.keys)).toContainEqual(['←', '→'])
  expect(handleClick(screen, INITIAL_UI, view.close!.target, NOW).close).toBe(true)
  expect(handleClick(screen, INITIAL_UI, view.tabs[2]!.target, NOW).ui.tab).toBe('findings')
})

test("Asks draws the selected question open, with every planned button in the plan's order and the recommended one primary", () => {
  const screen = screenOf()
  const question = firstQuestion(screen)
  const ui = { ...INITIAL_UI, selectedId: question.id, optionsShown: [question.id] }
  const body = describe(screen, ui).body
  const row = rowsOf(body).find(r => r.id === question.id)!
  expect(row.isSelected && row.isOpen).toBe(true)
  expect(row.head.at(0)).toEqual({ t: '◆ ', s: 'warning' })
  expect(row.buttons.map(b => b.label)).toEqual(plannedLabels(question))
  const primary = row.buttons.filter(b => b.variant === 'primary')
  expect(primary.map(b => b.label)).toEqual([question.item!.rec!])
  expect(primary[0]!.isFocused).toBe(true)
  expect(headingsOf(body).some(h => h.includes('Tasks'))).toBe(true)
  const task = rowsOf(body).find(r => r.id === screen.view.needsYou.tasks.find(t => t.state.is === 'open')!.id)!
  expect(task.isOpen).toBe(false)
  expect(task.buttons).toEqual([])
})

test('a Closed fold is a shut section until a click on it opens it, and then holds its closed rows', () => {
  const screen = screenOf()
  const fold = (ui: PanelUi) =>
    describe(screen, ui).body.find((b): b is NativeFold => b.kind === 'fold' && b.id === 'fold question')!
  const shut = fold(INITIAL_UI)
  expect(shut.isOpen).toBe(false)
  expect(shut.children).toEqual([])
  expect(textOf(shut)).toMatch(/^\d+ closed$/)
  const opened = handleClick(screen, INITIAL_UI, shut.target, NOW).ui
  const open = fold(opened)
  expect(open.isOpen && open.isSelected).toBe(true)
  const closed = screen.view.needsYou.closed.questions[0]!
  expect(rowsOf(open.children).some(r => textOf(r).includes(closed.ask))).toBe(true)
})

test("Finds draws each finding group under its kind's heading, its rows unled", () => {
  const screen = screenOf()
  const body = describe(screen, { ...INITIAL_UI, tab: 'findings' }).body
  const heading = body.find(b => b.kind === 'heading')!
  expect(heading.kind === 'heading' && heading.head[0]?.s).toBeTruthy()
  const finding = screen.view.findings.rows.find(r => r.state.is === 'open')!
  expect(rowsOf(body).find(r => r.id === finding.id)!.head[0]!.t).not.toContain('◆')
})

test("Others heads each session's rows with its label and host, and folds the ended sessions", () => {
  const screen = withOthers()
  const shut = describe(screen, { ...INITIAL_UI, tab: 'others' }).body
  expect(shut.map(b => b.kind)).toEqual(['heading', 'row', 'fold'])
  const [heading] = shut
  expect(heading?.kind === 'heading' && [textOf(heading), heading.aside]).toEqual(['inbox · s1', CLIENT_NAMES.omp])
  const fold = shut[2] as NativeFold
  const opened = describe(screen, handleClick(screen, { ...INITIAL_UI, tab: 'others' }, fold.target, NOW).ui).body
  const open = opened[2] as NativeFold
  expect(open.isOpen).toBe(true)
  expect(open.children.map(b => b.kind)).toEqual(['note', 'heading', 'row'])
})

test('a click on a native button reaches the press its key does', () => {
  const screen = screenOf()
  const question = firstQuestion(screen)
  const ui = { ...INITIAL_UI, selectedId: question.id }
  const row = rowsOf(describe(screen, ui).body).find(r => r.id === question.id)!
  const keyed = row.buttons.filter(b => b.keys.length > 0)
  expect(keyed.length).toBeGreaterThan(1)
  for (const b of keyed)
    expect(handleClick(screen, ui, b.target, NOW).press).toEqual(handleKey(screen, ui, b.keys[0]!, NOW).press!)
})

test("PRs draw each row's plan buttons in order, the tab's own buttons always, and a click reaches its key's press", () => {
  const screen = screenOf()
  const ui: PanelUi = { ...INITIAL_UI, tab: 'prs' }
  const lines = linesOf(entriesOf(screen, ui, 'prs', NOW)).filter(
    l => l.buttons.length > 0 && !l.isTabButtons && !l.isFolded,
  )
  for (const line of lines) {
    const on = { ...ui, selectedId: line.id }
    const row = rowsOf(describe(screen, on).body).find(r => r.id === line.id)!
    expect(row.buttons.map(b => b.label)).toEqual(line.buttons.map(b => b.label))
    for (const b of row.buttons.filter(b => b.keys.length > 0 && !b.isOut))
      expect(handleClick(screen, on, b.target, NOW).press).toEqual(handleKey(screen, on, b.keys[0]!, NOW).press!)
  }
  expect(lines.length).toBeGreaterThan(0)
})

test('Help draws its keys and marks natively', () => {
  const kinds = describe(screenOf(), { ...INITIAL_UI, isHelpShown: true }).body.map(b => b.kind)
  expect(kinds).toContain('key')
  expect(kinds).toContain('legend')
})

test("Status draws the goal, milestones and rows as cards with their plan's buttons, and counts its subjects as seen", () => {
  const screen = screenOf()
  const view = describe(screen, { ...INITIAL_UI, tab: 'overview' })
  const rows = rowsOf(view.body)
  const goal = rows.find(r => r.id === 'goal')!
  expect(goal.lines.length).toBeGreaterThan(0)
  expect(headingsOf(view.body)).toContain('Later')
  const viewing = rows.find(r => r.buttons.some(b => b.label.startsWith('View')))!
  expect(viewing.target).not.toBeNull()
  expect(rows.some(r => r.depth > 0)).toBe(true)
  expect(view.subjects.length).toBeGreaterThan(0)
})

test("a click on a Status button reaches its key's press, and a click on a fold folds it as its key does", () => {
  const screen = screenOf()
  const ui: PanelUi = { ...INITIAL_UI, tab: 'overview' }
  const rows = rowsOf(describe(screen, ui).body)
  const viewing = rows.find(r => r.buttons.some(b => b.label.startsWith('View')))!
  const on = { ...ui, selectedId: viewing.id }
  const button = rowsOf(describe(screen, on).body).find(r => r.id === viewing.id)!.buttons[0]!
  const clicked = handleClick(screen, ui, button.target, NOW).ui
  const keyed = handleKey(screen, on, button.keys[0]!, NOW).ui
  expect([clicked.tab, clicked.selectedId]).toEqual([keyed.tab, keyed.selectedId])
  const fold = rows.find(r => r.target && r.buttons.length === 0 && r.fold?.isOpen === false && r.fold.count === null)!
  expect(handleClick(screen, ui, fold.target!, NOW).ui.statusUnfolded.length).toBe(1)
})

test('a settled row keeps its label after the title, and a PR thread group sits under its PR', () => {
  const screen = screenOf()
  const settled = rowsOf(describe(screen, INITIAL_UI).body).find(r => r.tail.length > 0)!
  expect(settled.head.map(s => s.t).join('')).not.toContain(settled.tail.at(-1)!.t)
  const prs = flat(describe(screen, { ...INITIAL_UI, tab: 'prs' }).body)
  expect(prs.filter(b => b.kind === 'heading').every(b => b.kind === 'heading' && b.depth === 1)).toBe(true)
  expect(rowsOf(prs).filter(r => r.depth === 1).length).toBeGreaterThan(0)
})
