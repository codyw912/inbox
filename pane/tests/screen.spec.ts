import { afterEach, expect, test } from 'bun:test'

import { THREE_SESSIONS, envelope, harness, question, textOf } from './fixtures'

let stop = () => undefined as void
afterEach(() => stop())

function shown() {
  const h = harness('/state')
  stop = h.pane.stop
  h.show(THREE_SESSIONS())
  return h
}

test("an escape sequence in a session's text is drawn as nothing, not sent to the terminal", () => {
  const h = harness('/state')
  stop = h.pane.stop
  const asked = {
    ...question('q1', 'Ship \x1b[2Jit\x1b]52;c;cGF5bG9hZA==\x07 today?'),
    said: 'Before\x1b[31m red\x07 after',
  }
  h.show([envelope('api', [asked], '/w/api')])
  const lines = textOf(h.screen())
  expect(lines.join('\n')).not.toMatch(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/)
  expect(lines).toContain('▌ ? Ship it today?')
  expect(lines.some(l => l.includes('Before red after'))).toBe(true)
})

test('draws each running session under its label and host, newest wait first, and folds the ended one', () => {
  const h = shown()
  expect(textOf(h.screen())).toEqual([
    'Inbox · all sessions  2 waiting',
    '─'.repeat(80),
    'api · main  omp  1 waiting',
    '▌ ? Ship the API today?',
    '▌   [a] Yes (recommended)  [b] No',
    '',
    'web · main  omp  1 waiting',
    '  ? Use the new header?  → Keep it                                            1m',
    '',
    '  › Ended sessions (1)',
    '[t] Reply  [e] Explain  [x] Dismiss',
    'j k move · ← → pick · Enter or a letter press · Space more · q quit',
  ])
})

test('the open fold says why only Dismiss is sent, and an ended row offers Open session, Dismiss in the footer', () => {
  const h = shown()
  h.keys('j', 'j', 'enter', 'j')
  expect(textOf(h.screen()).slice(8)).toEqual([
    '  v Ended sessions (1)',
    '  No agent runs these now, so only Dismiss is sent. Open session to answer',
    '  there.',
    '',
    'old · main  omp',
    '▌ ? Rename the old tool?',
    '▌   [o] Open session',
    '[x] Dismiss',
    'j k move · ← → pick · Enter or a letter press · Space more · q quit',
  ])
})

test("the footer holds the selected row's Reply, Explain and Dismiss, which its own buttons leave out", () => {
  const h = shown()
  const labels = (bs: { label: string; hotkey: string | null }[]) => bs.map(b => `${b.hotkey} ${b.label}`)
  for (const [id, own] of [
    ['omp:api/q1', ['a Yes (recommended)', 'b No']],
    ['omp:web/q2', ['a Keep it (recommended)', 'b Swap it']],
  ] as const) {
    if (h.screen().selected !== id) h.keys('j')
    const row = h.screen().lines.find(l => l.is === 'row' && l.id === id)
    expect([labels(h.screen().footer), row?.is === 'row' && labels(row.buttons)]).toEqual([
      ['t Reply', 'e Explain', 'x Dismiss'],
      [...own],
    ])
  }
  h.keys('j')
  expect([h.screen().selected, h.screen().footer]).toEqual(['ended sessions', []])
})

test('the footer is empty while the reply field is open, and comes back once it shuts', () => {
  const h = shown()
  h.keys('t')
  expect(h.screen().footer).toEqual([])
  expect(textOf(h.screen()).slice(-2)).toEqual([
    '  › Ended sessions (1)',
    'Enter send · Esc cancel · ← → move the caret',
  ])
  h.keys('escape')
  expect(textOf(h.screen()).at(-2)).toBe('[t] Reply  [e] Explain  [x] Dismiss')
})

test('with no session waiting, the screen says so', () => {
  const h = shown()
  h.show([])
  expect(textOf(h.screen())).toEqual([
    'Inbox · all sessions',
    '─'.repeat(80),
    '',
    '  Nothing waits in your sessions',
    '  The open questions, tasks and findings of every running session show here,',
    '  grouped by session.',
    'j k move · ← → pick · Enter or a letter press · Space more · q quit',
  ])
})

test('a tall list scrolls so the selected row shows', () => {
  const h = shown()
  h.keys('j', 'j', 'enter', 'j')
  const lines = textOf(h.screen(), 10)
  expect(lines.slice(-3)).toEqual([
    '▌   [o] Open session',
    '[x] Dismiss',
    'j k move · ← → pick · Enter or a letter press · Space more · q quit',
  ])
  expect(lines).toHaveLength(10)
})
