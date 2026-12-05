import { expect, test } from 'bun:test'

import { checkActions, prBlockActions, threadActions } from '../../hooks/pr-tab'
import { prMarkId, threadSentIn } from '../../hooks/pr-rows'
import { blockingChecks } from '../../hooks/pr-checks'
import { waitingThreads } from '../../hooks/prs'
import { SETTLED_MS } from '../../hooks/timing'
import { shownTabs } from '../../hooks/tabs'
import { actionsOf, footerActions, rowKeyPlan } from '../../hooks/action-plan'
import { answeringOf, herdrAskOf } from '../../hooks/herdr-ask'
import type { RowView } from '../../hooks/rows'
import { sessionView } from '../../hooks/session-view'
import { demoState } from '../src/demo'
import { INITIAL_UI } from '../src/panel'
import type { PanelUi } from '../src/panel'
import { footerTarget, handleClick, handleKey } from '../src/panel-keys'
import { describePanel } from '../src/panel-native'
import { HERDR_ASK_ID } from '../src/panel-lines'
import {
  buttonLine,
  buttonLines,
  drawn,
  ESC,
  firstQuestion,
  keys,
  NOW,
  onRow,
  plannedLabels,
  screenOf,
  strip,
  text,
} from './panel-harness'

test('a selected row draws its buttons in the shared key plan order', () => {
  const screen = screenOf()
  const rows = [...screen.view.needsYou.questions, ...screen.view.needsYou.tasks, ...screen.view.findings.rows].filter(
    r => r.state.is !== 'settled',
  )
  expect(rows.length).toBeGreaterThan(5)
  for (const row of rows) {
    const tab = row.type === 'finding' ? 'findings' : 'needsYou'
    const line = buttonLine(screen, { ...onRow(row), tab, opened: row.id })
    let from = 0
    for (const label of plannedLabels(row)) {
      const at = line.indexOf(label, from)
      expect(at).toBeGreaterThanOrEqual(from)
      from = at + label.length
    }
  }
})

test('a row draws only its own buttons, and the footer draws its Reply, Explain, Discuss, Dismiss and Send answers in that order', () => {
  const screen = screenOf()
  const question = firstQuestion(screen)
  const task = screen.view.needsYou.tasks.find(r => r.state.is === 'open')!
  const finding = screen.view.findings.rows.find(r => r.state.is === 'open')!
  const common = ['type', 'explain', 'discuss', 'dismiss', 'discard', 'send-answers']
  for (const row of [question, task, finding])
    expect(rowKeyPlan(row, true).filter(k => k.slot === 'action' && common.includes(k.action.press.action))).toEqual([])
  const footer = (row: RowView) => footerActions(row).map(k => `${k.hotkey} ${k.action.label}`)
  expect(footer(question)).toEqual(['t Reply', 'e Explain', 'x Dismiss'])
  expect(footer(task)).toEqual(['t Reply', 'e Explain', 'x Dismiss'])
  expect(footer(finding)).toEqual(['t Reply', 'e Explain', 'd Discuss', 'x Dismiss'])
  const waiting = (row: RowView) => ({
    ...row,
    actions: actionsOf(
      { id: row.id, item: row.item, finding: row.finding, steps: row.steps },
      undefined,
      row.state,
      null,
      false,
      2,
    ),
  })
  expect(footer(waiting(question))).toEqual(['t Reply', 'e Explain', 'x Dismiss', 's Send answers'])
  expect(footer(waiting(task))).toEqual(['t Reply', 'e Explain', 'x Dismiss', 's Send answers'])
  const ui: PanelUi = { ...onRow(task), opened: task.id }
  const lines = text(screen, ui).split('\n')
  const foot = lines.slice(lines.findLastIndex(l => /^─+$/.test(l)))
  expect(foot.join('\n')).toMatch(/t Reply +e Explain +x Dismiss .*←→ pick/s)
  expect(buttonLine(screen, ui)).not.toContain('Reply')
})

test('a footer action’s key and click press the selected row, as its button did', () => {
  const screen = screenOf()
  const task = screen.view.needsYou.tasks.find(r => r.state.is === 'open')!
  const finding = screen.view.findings.rows.find(r => r.state.is === 'open')!
  expect(handleKey(screen, onRow(task), 'e', NOW).press).toEqual({ action: 'explain', id: task.id })
  expect(handleKey(screen, onRow(task), 'x', NOW).press).toEqual({ action: 'dismiss', id: task.id })
  expect(handleKey(screen, onRow(task), 't', NOW).ui.typing).toBe(task.id)
  const onFinding: PanelUi = { ...onRow(finding), tab: 'findings' }
  expect(handleKey(screen, onFinding, 'd', NOW).press).toEqual({ action: 'discuss', id: finding.id })
  const explain = footerActions(finding).findIndex(k => k.action.press.action === 'explain')
  expect(handleClick(screen, onFinding, footerTarget(finding.id, explain), NOW).press).toEqual({
    action: 'explain',
    id: finding.id,
  })
  const native = describePanel(screen, onFinding, NOW, null)
  expect(native.actions.map(a => a.label)).toEqual(['Reply', 'Explain', 'Discuss', 'Dismiss'])
  expect(native.actions[explain]!.target).toBe(footerTarget(finding.id, explain))
})

test('the footer draws Reply at normal weight and its quiet actions dim', () => {
  const screen = screenOf()
  const finding = screen.view.findings.rows.find(r => r.state.is === 'open')!
  const onFinding: PanelUi = { ...onRow(finding), tab: 'findings' }
  const native = describePanel(screen, onFinding, NOW, null)
  expect(native.actions.map(a => [a.label, a.variant])).toEqual([
    ['Reply', 'default'],
    ['Explain', 'quiet'],
    ['Discuss', 'quiet'],
    ['Dismiss', 'quiet'],
  ])
  const foot = drawn(screen, onFinding).join('\n')
  expect(foot).toContain(`${ESC}2m e Explain ${ESC}22m`)
  expect(foot).not.toContain(`${ESC}2m t Reply `)
})

test('a question opens with its recommended option focused and underlined', () => {
  const screen = screenOf()
  const row = firstQuestion(screen)
  const lines = drawn(screen, onRow(row))
  expect(lines.some(l => l.includes(`${ESC}7m${ESC}1m ↵ ${row.item!.rec} `))).toBe(true)
  const other = row.item!.options.find(o => o !== row.item!.rec)!
  expect(lines.some(l => l.includes(`${ESC}4m${other}${ESC}24m`))).toBe(false)
})

test('the recommended option is underlined when another button has focus', () => {
  const screen = screenOf()
  const row = firstQuestion(screen)
  const ui = keys(screen, onRow(row), 'right')
  expect(drawn(screen, ui).some(l => l.includes(`${ESC}4m${row.item!.rec}${ESC}24m`))).toBe(true)
})

test('the recommended option ends "(recommended)", outside its underline, and no other option does', () => {
  const screen = screenOf()
  const row = firstQuestion(screen)
  expect(buttonLine(screen, onRow(row))).toContain(`↵ ${row.item!.rec} (recommended) `)
  const moved = drawn(screen, keys(screen, onRow(row), 'right')).join('\n')
  expect(moved).toContain(`${ESC}4m${row.item!.rec}${ESC}24m (recommended) `)
  expect(strip(moved).match(/\(recommended\)/g)).toHaveLength(1)
})

test('the recommended option drops "(recommended)" only where its button would not fit a line of its own', () => {
  const screen = screenOf()
  const row = firstQuestion(screen)
  const wide = buttonLine(screen, onRow(row))
  const tight = wide.indexOf('(recommended) ') + '(recommended) '.length
  expect(text(screen, onRow(row), tight)).toContain(`${row.item!.rec} (recommended)`)
  expect(text(screen, keys(screen, onRow(row), 'right'), tight)).toContain(`${row.item!.rec} (recommended)`)
  expect(text(screen, onRow(row), tight - 1)).toContain(`↵ ${row.item!.rec} `)
  expect(text(screen, onRow(row), tight - 1)).not.toContain('(recommended)')
  expect(drawn(screen, keys(screen, onRow(row), 'right'), tight - 1).join('\n')).toContain(
    `${ESC}4m${row.item!.rec}${ESC}24m `,
  )
})

test('Enter on the opening focus answers with the recommended option', () => {
  const screen = screenOf()
  const row = firstQuestion(screen)
  const result = handleKey(screen, onRow(row), 'enter', NOW)
  expect(result.press).toEqual({ action: 'answer', id: row.id, option: row.item!.rec! })
})

test('focus wraps at both ends of the buttons', () => {
  const screen = screenOf()
  const row = firstQuestion(screen)
  const labels = plannedLabels(row)
  const last = labels.at(-1)!
  expect(buttonLine(screen, keys(screen, onRow(row), 'left'))).toContain(`↵ ${last}`)
  const around = keys(screen, onRow(row), ...labels.map(() => 'right'))
  expect(buttonLine(screen, around)).toContain(`↵ ${row.item!.rec}`)
})

test('a button letter presses that button', () => {
  const screen = screenOf()
  const row = firstQuestion(screen)
  const flick = row.item!.options.find(o => o !== row.item!.rec)!
  expect(handleKey(screen, onRow(row), 'b', NOW).press).toEqual({ action: 'answer', id: row.id, option: flick })
  expect(handleKey(screen, onRow(row), 'x', NOW).press).toEqual({ action: 'dismiss', id: row.id })
})

test('Tab and Shift+Tab cycle through the tabs in order, and each digit picks its tab', () => {
  const screen = screenOf()
  const tabs = shownTabs()
  const ids = tabs.map(t => t.id)
  expect(ids[0]).toBe('overview')
  const start = ids.indexOf(INITIAL_UI.tab)
  const cycled = ids.map((_, n) => keys(screen, INITIAL_UI, ...ids.slice(0, n).map(() => 'tab')).tab)
  expect(cycled).toEqual([...ids.slice(start), ...ids.slice(0, start)])
  expect(keys(screen, INITIAL_UI, ...ids.map(() => 'tab')).tab).toBe(INITIAL_UI.tab)
  expect(keys(screen, INITIAL_UI, 'shift+tab').tab).toBe(ids.at(start - 1)!)
  for (const t of tabs) expect(keys(screen, keys(screen, INITIAL_UI, 'tab'), t.hotkey).tab).toBe(t.id)
  expect(keys(screen, INITIAL_UI, '1').tab).toBe('overview')
  expect(keys(screen, INITIAL_UI, String(tabs.length + 1)).tab).toBe(INITIAL_UI.tab)
})

test('a question’s context draws whole and dim, first under its title, on its selected row only', () => {
  const screen = screenOf()
  const row = firstQuestion(screen)
  const other = screen.view.needsYou.questions.find(r => r.state.is === 'open' && r.id !== row.id)!
  const context = row.contextLine!
  const flat = (ui: PanelUi) =>
    text(screen, ui, 50)
      .replace(/[│├└]─?/g, '')
      .replace(/\s+/g, ' ')
  const shown = flat(onRow(row))
  const at = shown.indexOf(context)

  expect(at).toBeGreaterThan(shown.indexOf('Dismiss a glance'))
  const firstWords = context.split(' ').slice(0, 3).join(' ')
  const raw = text(screen, onRow(row), 50)
  expect(raw.indexOf(firstWords)).toBeLessThan(raw.indexOf('├─'))
  expect(
    drawn(screen, onRow(row), 50).find(l =>
      strip(l)
        .replace(/[│├└─]/g, '')
        .trim()
        .startsWith(firstWords),
    ),
  ).toContain(`${ESC}2m`)
  expect(flat(onRow(other))).not.toContain(firstWords)
})

test('a question’s earlier answer draws dim after its context, with the answer bold, on its selected row only', () => {
  const screen = screenOf()
  const row = firstQuestion(screen)
  const line = drawn(screen, onRow(row), 80).find(l => strip(l).includes('You answered'))
  expect(strip(line ?? '')).toContain('You answered Flick 3 days ago, in glasses-app,')
  expect(line).toContain(`${ESC}1mFlick`)
  const shown = text(screen, onRow(row), 80)
  expect(shown.indexOf('You answered')).toBeGreaterThan(
    shown.indexOf(row.contextLine!.split(' ').slice(0, 3).join(' ')),
  )
  const other = screen.view.needsYou.questions.find(r => r.state.is === 'open' && r.id !== row.id)!
  expect(text(screen, onRow(other), 80)).not.toContain('You answered')
})

test('an Asks row names the open subject it holds up', () => {
  const shown = text(screenOf(), { ...INITIAL_UI, tab: 'needsYou' })

  expect(shown).toContain('Holds up Glasses pairing')
})

test('moving through rows wraps from the last to the first, and stops on each Closed line', () => {
  const screen = screenOf()
  const openIn = (rows: RowView[]) => rows.filter(r => r.state.is !== 'settled').map(r => ({ id: r.id }))
  const open = [
    ...openIn(screen.view.needsYou.questions),
    { id: 'fold question' },
    ...openIn(screen.view.needsYou.tasks),
    { id: 'fold task' },
  ]
  const first = open[0]!
  const atFirst = keys(screen, INITIAL_UI, 'down')
  expect(atFirst.selectedId).toBe(open[1]!.id)
  const wrapped = keys(screen, INITIAL_UI, ...open.map(() => 'down'))
  expect(wrapped.selectedId).toBe(first.id)
  expect(keys(screen, INITIAL_UI, 'up').selectedId).toBe(open.at(-1)!.id)
  expect(keys(screen, INITIAL_UI, 'j').selectedId).toBe(open[1]!.id)
  expect(keys(screen, INITIAL_UI, 'k').selectedId).toBe(open.at(-1)!.id)
})

test('PR buttons follow the shared plan order for the block, its threads and its checks', () => {
  const state = demoState(NOW)
  const ref = screenOf().view.prs.drawn[0]!.pr.ref
  state.prViews.views[ref] = { ...state.prViews.views[ref]!, error: 'HTTP 502' }
  state.lastActions[prMarkId(ref)] = {
    kind: 'handoff',
    action: 'pr-address-all',
    text: 'Address all 2 threads',
    at: NOW,
    delivery: { state: 'failed', reason: 'omp is busy' },
  }
  const screen = screenOf({ view: sessionView(state, NOW, SETTLED_MS) })
  const { lastActions, turns, prs } = screen.view
  const { pr } = prs.drawn[0]!
  const isSent = threadSentIn(lastActions)
  const presses = { lastActions, turns, now: NOW }
  const block = prBlockActions(pr, isSent, prs.branchRef, presses)
  expect(block.slice(0, 2).map(a => a.label)).toEqual(['Try again', 'Resolve conflicts'])
  const lines = text(screen, { ...INITIAL_UI, tab: 'prs', selectedId: prMarkId(ref) }).split('\n')
  expect(lines.findIndex(l => l.includes('Refresh PRs'))).toBeLessThan(lines.findIndex(l => l.includes(pr.title)))
  expect(lines.join('\n')).toContain('Last refresh failed: HTTP 502')
  const plans = [
    block,
    ...waitingThreads(pr).map(t => threadActions(pr, t, presses)),
    ...blockingChecks(pr).map(c => checkActions(pr, c, presses)),
  ]
  expect(plans.length).toBeGreaterThan(3)
  let ui: PanelUi = { ...INITIAL_UI, tab: 'prs', selectedId: prMarkId(pr.ref) }
  for (const plan of plans) {
    const opened = buttonLines(screen, ui).length === 0 ? keys(screen, ui, 'enter') : ui
    const line = buttonLine(screen, opened)
    let from = 0
    for (const { label } of plan) {
      const at = line.indexOf(label, from)
      expect(at).toBeGreaterThanOrEqual(from)
      from = at + label.length
    }
    ui = keys(screen, ui, 'down')
  }
})

test('a row keeps its age at a narrow width and beside a long outcome, and its title and status shorten instead', () => {
  const ui: PanelUi = { ...INITIAL_UI, unfolded: ['question', 'task', 'issue', 'opportunity'] }
  const ages = (width: number) =>
    (['needsYou', 'findings'] as const).flatMap(
      tab => text(screenOf(), { ...ui, tab }, width).match(/\d+[mh] ago|just now/g) ?? [],
    )
  const wide = ages(200)

  expect(wide.length).toBeGreaterThan(10)
  expect(ages(90)).toEqual(wide)
  expect(ages(48)).toEqual(wide)
  for (const line of text(screenOf(), { ...ui, tab: 'needsYou' }, 48).split('\n'))
    expect(strip(line).length).toBeLessThanOrEqual(48)
})

test('the Herdr install question sits above the Asks rows, and its buttons answer it once', () => {
  const asking = herdrAskOf('/app', undefined, null)
  const screen = screenOf({ herdrAsk: asking })
  const onAsk: PanelUi = { ...INITIAL_UI, selectedId: HERDR_ASK_ID }
  const lines = text(screen, INITIAL_UI).split('\n')
  const askAt = lines.findIndex(l => l.includes("Install the inbox's Herdr mod?"))

  expect(askAt).toBeGreaterThan(-1)
  expect(askAt).toBeLessThan(lines.findIndex(l => l.includes(firstQuestion(screen).title)))
  const install = handleKey(screen, onAsk, 'enter', NOW)
  expect(install.press).toEqual({ action: 'herdr-ask', isYes: true })
  expect(install.ui.focus).toBe(null)
  expect(handleKey(screen, keys(screen, onAsk, 'right'), 'enter', NOW).press).toEqual({
    action: 'herdr-ask',
    isYes: false,
  })

  const saving = screenOf({ herdrAsk: answeringOf(asking, false) })
  expect(text(saving, onAsk)).toContain('Saving the answer…')
  expect(handleKey(saving, onAsk, 'enter', NOW).press?.action).not.toBe('herdr-ask')
})

test('the w key folds every fold of the shown tab, then opens them all, and saves each row it collapses', () => {
  const screen = screenOf()
  const ids = [...screen.view.needsYou.questions, ...screen.view.needsYou.tasks]
    .filter(r => r.state.is !== 'settled')
    .map(r => r.id)
  expect(ids.length).toBeGreaterThan(1)
  const folded = handleKey(screen, { ...INITIAL_UI, selectedId: ids[0]! }, 'w', NOW)
  expect(folded.press).toEqual({
    action: 'collapse-all',
    changes: expect.arrayContaining(ids.map(id => ({ id, isCollapsed: true }))),
  })
  const collapsed = { ...screen, view: { ...screen.view, collapsed: ids } }
  const opened = handleKey(collapsed, folded.ui, 'w', NOW)
  expect(opened.press).toEqual({
    action: 'collapse-all',
    changes: expect.arrayContaining(ids.map(id => ({ id, isCollapsed: false }))),
  })
})
