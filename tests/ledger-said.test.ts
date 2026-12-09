import { describe, expect } from 'claude-code/testing'
import { test } from './test-with-timeout'

import { EMPTY, upgradeLedger } from '../hooks/ledger'
import { applyExchangeUpdate } from '../hooks/ledger-update'
import { parseReply } from '../hooks/reply-parse'
import { saidOf } from '../hooks/said'
import type { Exchange, Item } from '../types'

describe('a question written in the label slot', () => {
  test('a NEW line with the question as its label and the options as its ask reads as the question with those options', () => {
    const u = parseReply('NEW: question|Start the cache wiring for the API now?|Start now / Not yet')
    expect(u?.added.map(a => [a.label, a.ask, a.options, a.rec])).toEqual([
      [null, 'Start the cache wiring for the API now?', ['Start now', 'Not yet'], null],
    ])
  })

  test('options repeated after the slash list are kept once, and a rec that repeats the list recommends none', () => {
    const u = parseReply(
      'NEW: question|How should the build reach the private repo?|Key / Token|Key / Token|Key / Token',
    )
    expect(u?.added.map(a => [a.ask, a.options, a.rec])).toEqual([
      ['How should the build reach the private repo?', ['Key', 'Token'], null],
    ])
  })

  test('a short label keeps its place', () => {
    const u = parseReply('NEW: question|D3|Pick a store?|SQLite / JSON|SQLite')
    expect(u?.added.map(a => [a.label, a.ask, a.options, a.rec])).toEqual([
      ['D3', 'Pick a store?', ['SQLite', 'JSON'], 'SQLite'],
    ])
  })

  test('a long id beside a question that names choices with a slash keeps its place, read or saved', () => {
    const u = parseReply('NEW: question|DECISION-12|Use staging / production for the trial?|Staging / Production|-')
    expect(u?.added.map(a => [a.label, a.ask])).toEqual([['DECISION-12', 'Use staging / production for the trial?']])
    const saved = { ...u!.added[0]!, id: 'i4', turn: 1, at: 1, from: 'update' } as Item
    const up = upgradeLedger({ ...EMPTY, items: [saved] }).items[0]!
    expect([up.label, up.ask]).toEqual(['DECISION-12', 'Use staging / production for the trial?'])
  })

  test('a saved item of that shape gets its question back as its ask', () => {
    const saved = {
      id: 'i3',
      kind: 'question',
      label: 'Start the cache wiring for the API now?',
      ask: 'Start now / Not yet',
      options: [],
      rec: null,
      helps: [],
      turn: 4,
      at: 1,
      from: 'update',
    } as Item
    const up = upgradeLedger({ ...EMPTY, items: [saved] }).items[0]!
    expect([up.label, up.ask, up.options]).toEqual([
      null,
      'Start the cache wiring for the API now?',
      ['Start now', 'Not yet'],
    ])
  })
})

describe("the agent's words that asked an item", () => {
  const reply = [
    'The smoke tests pass on staging.',
    '',
    '**Next:** the cache wiring for the API needs the `redis` flake input. Should I start the cache wiring now, or wait until the release ships?',
    '',
    'Unrelated: the docs build is green.',
  ].join('\n')

  test('the paragraph that asks it, with the short one before it, as plain text', () => {
    expect(saidOf(reply, { ask: 'Start the cache wiring for the API now?', options: ['Start now', 'Not yet'] })).toBe(
      'The smoke tests pass on staging.\n\nNext: the cache wiring for the API needs the redis flake input. Should I start the cache wiring now, or wait until the release ships?',
    )
  })

  test('none when no paragraph names the ask', () => {
    expect(saidOf(reply, { ask: 'Rename the deploy target?', options: ['Yes', 'No'] })).toBe(null)
  })

  test('a code block stays under the line that introduces it, so "run" keeps its command', () => {
    const withCode = [
      'The sample data is in place.',
      '',
      'When you get a chance, run',
      '',
      '```bash',
      '/repo/scripts/render-chart.sh',
      '```',
      '',
      'It renders the sample chart into the docs folder. Tell me once the chart script ran.',
    ].join('\n')
    expect(saidOf(withCode, { ask: 'Run the sample chart script once', options: [] })).toBe(
      'When you get a chance, run\n/repo/scripts/render-chart.sh\n\nIt renders the sample chart into the docs folder. Tell me once the chart script ran.',
    )
  })

  test('an item caught from the reply keeps them, and the context line is the only place they show', () => {
    const exchange = {
      person: null,
      trigger: null,
      activity: [],
      reply,
      turn: 2,
      press: null,
      screen: '',
      tasks: [],
    } as Exchange
    const u = parseReply('NEW: question|Start the cache wiring for the API now?|Start now / Not yet')!
    const ledger = applyExchangeUpdate(EMPTY, u, exchange, 10, 10)
    expect(ledger.items[0]?.said).toContain('Should I start the cache wiring now')
  })
})
