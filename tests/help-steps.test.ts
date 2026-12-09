import { expect } from 'claude-code/testing'
import { test } from './test-with-timeout'

import type { Help, Item, Ledger } from '../types'
import { tasksRunBy } from '../hooks/reply-parse'
import { scriptCommand } from '../hooks/open-targets'
import { stepEffects, stepsOf } from '../hooks/help-steps'

const labels = (helps: Help[]) => stepsOf({ helps } as Item, []).map(s => s.label)

test('two files with one name show the folders that tell them apart, and a file given twice shows once', () => {
  expect(
    labels([
      { kind: 'open', path: 'infra/stacks/alpha/main.tf' },
      { kind: 'open', path: 'docs/guide.md' },
      { kind: 'open', path: 'infra/stacks/beta/main.tf' },
      { kind: 'open', path: 'docs/guide.md/' },
    ]),
  ).toEqual(['Open alpha/main.tf', 'Open guide.md', 'Open beta/main.tf'])
})

test('a file with a name of its own keeps the short label', () => {
  expect(labels([{ kind: 'open', path: 'a/b/notes.md' }])).toEqual(['Open notes.md'])
})

const CHART = '/repo/scripts/render-chart.sh'
const itemOf = (kind: Item['kind'], ask: string, helps: Help[]) => ({ id: 'i1', kind, ask, helps }) as Item
const effectsOf = (item: Item) => stepsOf(item, []).map(s => stepEffects(item, s))

test('a task that asks to run a script offers the command that runs it first, then opens it; another file only opens', () => {
  const item = itemOf('task', 'Run the sample chart script once', [
    { kind: 'open', path: CHART },
    { kind: 'open', path: '/repo/notes.md' },
  ])
  expect(stepsOf(item, []).map(s => s.label)).toEqual(['Copy render-chart.sh', 'Open render-chart.sh', 'Open notes.md'])
  expect(effectsOf(item)).toEqual([
    [{ kind: 'copy', text: CHART, name: 'render-chart.sh', isCommand: true }],
    [{ kind: 'open', target: CHART, name: 'render-chart.sh' }],
    [{ kind: 'open', target: '/repo/notes.md', name: 'notes.md' }],
  ])
})

test('a script a question cites, or a task asks to review, only opens', () => {
  const only = (item: Item) => stepsOf(item, []).map(s => s.label)
  const helps: Help[] = [{ kind: 'open', path: CHART }]
  expect(only(itemOf('question', 'Should the chart script run nightly?', helps))).toEqual(['Open render-chart.sh'])
  expect(only(itemOf('task', 'Review render-chart.sh', helps))).toEqual(['Open render-chart.sh'])
  expect(only(itemOf('task', 'Read the chart script before we run it', helps))).toEqual(['Open render-chart.sh'])
})

test("a script's command is its path as written, quoted when it needs quoting, and names it as Open does", () => {
  const copied = (helps: Help[]) =>
    effectsOf(itemOf('task', 'Run it once', helps)).flatMap(es => es.flatMap(e => (e.kind === 'copy' ? [e.text] : [])))
  expect(copied([{ kind: 'open', path: '~/My Scripts/setup.zsh' }])).toEqual(["~/'My Scripts/setup.zsh'"])
  expect(copied([{ kind: 'open', path: 'deploy.command' }])).toEqual(['./deploy.command'])
  const run = itemOf('task', 'Launch both deploy scripts', [
    { kind: 'open', path: 'infra/alpha/deploy.sh' },
    { kind: 'open', path: 'infra/beta/deploy.sh' },
  ])
  expect(stepsOf(run, []).map(s => s.label)).toEqual([
    'Copy alpha/deploy.sh',
    'Open alpha/deploy.sh',
    'Copy beta/deploy.sh',
    'Open beta/deploy.sh',
  ])
  // One of the two scripts ran: the task waits for the other.
  expect(tasksRunBy({ items: [run] } as Ledger, scriptCommand('infra/alpha/deploy.sh'))).toEqual([])
})

test('a run task that gives its own command keeps it, and its script only opens', () => {
  const command = `${CHART} --dry-run`
  const item = itemOf('task', 'Run the sample chart script once', [
    { kind: 'open', path: CHART },
    { kind: 'terminal', command, name: null },
  ])
  expect(stepsOf(item, []).map(s => s.label)).toHaveLength(2)
  expect(
    effectsOf(item)
      .flat()
      .map(e => (e.kind === 'copy' ? e.text : e.kind)),
  ).toEqual(['open', command])
  expect(tasksRunBy({ items: [item] } as Ledger, CHART)).toEqual([])
  expect(tasksRunBy({ items: [item] } as Ledger, command).map(i => i.id)).toEqual(['i1'])
})

test('a script path with a backslash has no command to copy, since fish and sh would read it differently', () => {
  const item = itemOf('task', 'Run the sample chart script once', [{ kind: 'open', path: '/repo/odd\\name.sh' }])
  expect(stepsOf(item, []).map(s => s.label)).toEqual(['Open odd\\name.sh'])
})
