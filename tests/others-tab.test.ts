import { describe, expect } from 'claude-code/testing'
import { test } from './test-with-timeout'
import { openCount, otherSessions } from '../hooks/all-sessions-view'
import { bandCounts } from '../hooks/band'
import { emptyTab } from '../hooks/empty-tab'
import { feedbackText } from '../hooks/feedback'
import { herdrEnvelope } from '../hooks/herdr'
import type { EnvelopeSource, HerdrEnvelope } from '../hooks/herdr'
import {
  failOthers,
  OTHERS_PRESS_WAIT_MS,
  openSessionEffect,
  openSessionResult,
  othersFeedback,
  pressOthers,
  settleOthers,
} from '../hooks/others-presses'
import type { OthersPress } from '../hooks/others-presses'
import { othersTab } from '../hooks/others-tab'
import type { OthersRow, OthersTab } from '../hooks/others-tab'
import { emptySession } from '../hooks/session-files'
import { sessionView } from '../hooks/session-view'
import { isRowTab, isShownTab, shownTabs, tabBadge } from '../hooks/tabs'
import { SETTLED_MS } from '../hooks/timing'
import type { Item, LocalResult, Session } from '../types'

const NOW = 100_000
const SETTLE = 1000

const question = (id: string, ask: string, at = 1): Item =>
  ({
    id,
    kind: 'question',
    label: null,
    ask,
    options: ['Yes', 'No'],
    rec: 'Yes',
    helps: [],
    turn: 1,
    at,
    from: 'record',
  }) as Item

function session(items: Item[], folder: string): Session {
  const base = emptySession()
  return { ...base, place: { folder, branch: 'main' }, ledger: { ...base.ledger, items } } as Session
}

function envelope(
  id: string,
  items: Item[],
  extra: Partial<EnvelopeSource> = {},
  lastPress?: HerdrEnvelope['lastPress'],
) {
  const source: EnvelopeSource = { host: 'omp', agent: 'omp', sessionId: id, terminal: '', writtenAt: 1000, ...extra }
  const e = herdrEnvelope(source, session(items, `/code/${id}`))
  return lastPress ? { ...e, lastPress } : e
}

const THIS = { host: 'omp' as const, sessionId: 'this' }
const LIVE = [1, 2, 3]
const isAlive = (pid: number) => LIVE.includes(pid)

const tabOf = (envelopes: HerdrEnvelope[], presses: OthersPress[] = [], now = NOW): OthersTab =>
  othersTab({ envelopes, thisSession: THIS, isAlive, now, settleWindowMs: SETTLE, presses })

const rowsOf = (tab: OthersTab): OthersRow[] => [
  ...tab.running.flatMap(g => g.rows),
  ...(tab.ended?.groups.flatMap(g => g.rows) ?? []),
]

const WORLD = [
  envelope('this', [question('q1', 'Here?')], { pid: 1 }),
  envelope('older', [question('q1', 'Older wait?', 10)], { pid: 2, writtenAt: 5000 }),
  envelope('newer', [question('q1', 'Newer wait?', 20)], { pid: 3, writtenAt: 2000 }),
  envelope('empty', [], { pid: 3 }),
  envelope('gone-omp', [question('q1', 'Ended omp?')], { reopen: { kind: 'omp-session', file: '/s/a.jsonl' } }),
  envelope('gone-cc', [question('q2', 'Ended Claude?')], {
    host: 'claude-code',
    pid: 99,
    writtenAt: 3000,
    projectFolder: '/code/my app',
    reopen: { kind: 'command', argv: ['claude', '--resume', 'abc'] },
  }),
]

describe('the Others tab', () => {
  test('shows after PRs only where the host has the shared inbox on, as a page tab with its own count', () => {
    expect(shownTabs().map(t => t.id)).toEqual(['overview', 'needsYou', 'findings', 'prs'])
    expect(
      shownTabs(true)
        .map(t => [t.id, t.label, t.hotkey])
        .at(-1),
    ).toEqual(['others', 'Others', '5'])
    expect(isRowTab('others')).toBe(false)
    expect(tabBadge('others', { needsYou: 1, findings: 0, prs: 0, others: 3 })).toBe('3')
    expect(tabBadge('others', { needsYou: 1, findings: 0, prs: 0 })).toBeNull()
    expect(tabBadge('needsYou', { needsYou: 1, findings: 0, prs: 0, others: 3 })).toBe('1')
  })

  test('reads every tab saved before it, and an Others save only where the shared inbox is on', () => {
    for (const saved of ['overview', 'needsYou', 'findings', 'prs']) expect(isShownTab(saved)).toBe(true)
    expect(isShownTab('others')).toBe(false)
    expect(isShownTab('others', true)).toBe(true)
    expect(isShownTab('notes', true)).toBe(false)
  })

  test('adds its count to the band after the row tabs, only when the host passes one', () => {
    const view = sessionView(session([question('q1', 'Here?')], '/code/this'), NOW, SETTLE)
    expect(bandCounts(view).map(c => c.id)).toEqual(['needsYou'])
    expect(bandCounts(view, 0).map(c => c.id)).toEqual(['needsYou'])
    expect(bandCounts(view, 2).map(c => [c.label, c.count])).toEqual([
      ['Asks', 1],
      ['Others', 2],
    ])
  })

  test('says nothing waits in other sessions while it draws no group', () => {
    const view = sessionView(emptySession(), NOW, SETTLE)
    expect(emptyTab(view, { tab: 'others', drawn: 0 })?.title).toBe('Nothing waits in other sessions')
    expect(emptyTab(view, { tab: 'others', drawn: 1 })).toBeNull()
  })
})

describe('othersTab', () => {
  test('lists running sessions newest wait first, then ended ones in one fold, leaving out this one and empty ones', () => {
    const tab = tabOf(WORLD)
    expect(tab.running.map(g => [g.sessionId, g.label, g.isRunning])).toEqual([
      ['newer', 'newer · main', true],
      ['older', 'older · main', true],
    ])
    expect(tab.ended?.title).toBe('Ended sessions')
    expect(tab.ended?.groups.map(g => [g.sessionId, g.isRunning])).toEqual([
      ['gone-cc', false],
      ['gone-omp', false],
    ])
    expect(tab.ended?.count).toBe(2)
  })

  test('counts only running sessions, as the band does for other sessions', () => {
    const tab = tabOf(WORLD)
    expect(tab.count).toBe(2)
    expect(tab.count).toBe(openCount(otherSessions(WORLD, THIS, isAlive, NOW, SETTLE)))
  })

  test('gives each row an id unique across sessions, while its buttons press the item by its own id', () => {
    const rows = rowsOf(tabOf(WORLD))
    expect(new Set(rows.map(r => r.id)).size).toBe(rows.length)
    expect(rows.every(r => r.row.id === r.id)).toBe(true)
    const newer = rows.find(r => r.sessionId === 'newer')!
    expect([newer.id, newer.itemId]).toEqual(['omp:newer/q1', 'q1'])
    expect(newer.row.actions.every(a => a.press.id === 'q1')).toBe(true)
  })

  test("builds a running session's row as its own look does, and an ended one's with Dismiss and Open session", () => {
    const own = sessionView(WORLD[2]!.session, NOW, SETTLE).needsYou.questions[0]!
    const rows = rowsOf(tabOf(WORLD))
    const newer = rows.find(r => r.sessionId === 'newer')!
    expect(newer.row.actions.map(a => a.label)).toEqual(own.actions.map(a => a.label))
    expect(newer.openSession).toBeNull()
    const ended = rows.find(r => r.sessionId === 'gone-omp')!
    expect(ended.row.actions.map(a => a.press.action)).toEqual(['dismiss'])
    expect(ended.row.optionDescriptions).toEqual([])
    expect(ended.openSession).toEqual({ is: 'switch', file: '/s/a.jsonl' })
  })
})

describe('Open session', () => {
  test('switches omp to its session file, and copies the command other hosts resume with, in its folder', () => {
    expect(openSessionEffect({ reopen: { kind: 'omp-session', file: '/s/a.jsonl' } })).toEqual({
      is: 'switch',
      file: '/s/a.jsonl',
    })
    const copy = openSessionEffect({
      reopen: { kind: 'command', argv: ['claude', '--resume', "it's"] },
      projectFolder: '/code/my app',
    })
    expect(copy).toEqual({ is: 'copy', text: `cd '/code/my app' && claude --resume 'it'\\''s'` })
    expect(openSessionEffect({ reopen: { kind: 'command', argv: ['codex', 'resume', 'x1'] } })).toEqual({
      is: 'copy',
      text: 'codex resume x1',
    })
    expect(openSessionEffect({})).toBeNull()
  })

  test('reads as a Local press: under way, then done or why it could not', () => {
    const text = (r: LocalResult) => feedbackText({ is: 'local', result: r }, 'terminal')
    const open = openSessionEffect({ reopen: { kind: 'omp-session', file: '/s/a.jsonl' } })!
    expect(text(openSessionResult(open, NOW))).toBe('Opening the session…')
    expect(text(openSessionResult(open, NOW, null))).toBe('✓ Opened the session')
    expect(text(openSessionResult(open, NOW, 'no such file'))).toBe('Could not open the session: no such file')
    const copy = openSessionEffect({ reopen: { kind: 'command', argv: ['codex', 'resume', 'x1'] } })!
    expect(text(openSessionResult(copy, NOW, null))).toMatch(/^✓ Copied the command that opens it\. Run it/)
  })
})

describe('presses to another session', () => {
  const rowIn = (tab: OthersTab, id: string) => rowsOf(tab).find(r => r.id === id)!

  function pressYes(world: HerdrEnvelope[], pending: OthersPress[] = [], at = NOW) {
    const row = rowIn(tabOf(world, pending, at), 'omp:newer/q1')
    const yes = row.row.actions.find(a => a.label === 'Yes')!
    return pressOthers(pending, row, yes, at, `p${at}`)
  }

  test("writes the item's own id, reads Sending… at once with its button out, and ignores that button again", () => {
    const sent = pressYes(WORLD)!
    expect(sent.file.press).toEqual({ action: 'answer', id: 'q1', option: 'Yes' })
    expect(sent.file.pressedAt).toBe(NOW)
    const row = rowIn(tabOf(WORLD, sent.pending), 'omp:newer/q1').row
    expect(feedbackText(row.feedback!, 'terminal')).toBe('Sending…')
    expect(row.actions.find(a => a.label === 'Yes')!.isOut).toBe(true)
    expect(pressYes(WORLD, sent.pending)).toBeNull()
  })

  test('says it may not have arrived after a minute with no word from that session', () => {
    const { pending } = pressYes(WORLD)!
    const row = rowIn(tabOf(WORLD, pending, NOW + OTHERS_PRESS_WAIT_MS), 'omp:newer/q1').row
    expect(feedbackText(row.feedback!, 'terminal')).toBe('Not delivered yet: that session may be busy')
  })

  test('reads ✓ once the session records it applied, keeps the closed row in place, then lets it go', () => {
    const { pending } = pressYes(WORLD)!
    const answered = WORLD.map(e =>
      e.sessionId === 'newer' ? envelope('newer', [], { pid: 3 }, { id: `p${NOW}`, outcome: 'applied' }) : e,
    )
    const settled = settleOthers(pending, answered, NOW + 10)
    expect(settled[0]!.outcome).toEqual({ is: 'applied', at: NOW + 10 })
    const tab = tabOf(answered, settled, NOW + 10)
    const kept = rowIn(tab, 'omp:newer/q1')
    expect(feedbackText(kept.row.feedback!, 'terminal')).toBe('✓ Yes')
    expect(kept.row.actions).toEqual([])
    expect(tab.count).toBe(1)
    expect(settleOthers(settled, answered, NOW + 10 + SETTLED_MS + 1)).toEqual([])
  })

  test('reads the stale note when the row had changed, and not confirmed when a later press passed it', () => {
    const { pending } = pressYes(WORLD)!
    const stale = settleOthers(pending, [envelope('newer', [], {}, { id: `p${NOW}`, outcome: 'stale' })], NOW)
    expect(feedbackText(othersFeedback(stale[0]!, null, NOW), 'terminal')).toBe(
      'This changed before your press. Nothing was sent.',
    )
    const passed = settleOthers(pending, [envelope('newer', [], {}, { id: `p${NOW + 1}`, outcome: 'applied' })], NOW)
    expect(feedbackText(othersFeedback(passed[0]!, null, NOW), 'terminal')).toBe('Not confirmed: Yes')
    expect(settleOthers(pending, [], NOW)).toEqual([])
  })

  test('reads not sent, with why, when its file could not be written, and its button sends again', () => {
    const first = pressYes(WORLD)!
    const failed = failOthers(first.pending, first.file.id, 'No space left on device', NOW)
    const row = rowIn(tabOf(WORLD, failed), 'omp:newer/q1').row
    expect(feedbackText(row.feedback!, 'terminal')).toBe('Not sent: No space left on device')
    expect(row.actions.find(a => a.label === 'Yes')!.isOut).toBe(false)
    const again = pressYes(WORLD, failed, NOW + 1)!
    expect(again.file.press).toEqual({ action: 'answer', id: 'q1', option: 'Yes' })
    const resent = rowIn(tabOf(WORLD, again.pending, NOW + 1), 'omp:newer/q1').row
    expect(feedbackText(resent.feedback!, 'terminal')).toBe('Sending…')
    expect(resent.actions.find(a => a.label === 'Yes')!.isOut).toBe(true)
  })

  test("reads a Talk press as its session's row does once applied", () => {
    const row = rowIn(tabOf(WORLD), 'omp:newer/q1')
    const explain = row.row.actions.find(a => a.press.action === 'explain')!
    const { pending } = pressOthers([], row, explain, NOW, 'p1')!
    const applied = settleOthers(pending, [envelope('newer', [], {}, { id: 'p1', outcome: 'applied' })], NOW)
    const working = { is: 'working' as const, label: 'Explaining…', at: NOW }
    expect(othersFeedback(applied[0]!, working, NOW)).toBe(working)
    expect(feedbackText(othersFeedback(applied[0]!, null, NOW), 'terminal')).toBe('✓ Explained')
  })

  test('waits for an ended session to open again, without saying it failed', () => {
    const row = rowIn(tabOf(WORLD), 'omp:gone-omp/q1')
    const { pending } = pressOthers([], row, row.row.actions[0]!, NOW, 'p1')!
    const later = tabOf(
      WORLD,
      settleOthers(pending, WORLD, NOW + 10 * OTHERS_PRESS_WAIT_MS),
      NOW + 10 * OTHERS_PRESS_WAIT_MS,
    )
    expect(feedbackText(rowIn(later, 'omp:gone-omp/q1').row.feedback!, 'terminal')).toBe(
      'Dismissed once that session opens again',
    )
  })
})
