import { afterEach, expect, test } from 'bun:test'

import { THREE_SESSIONS, harness, textOf } from './fixtures'

let stop = () => undefined as void
afterEach(() => stop())

function shown() {
  const h = harness('/state')
  stop = h.pane.stop
  h.show(THREE_SESSIONS())
  return h
}

test('draws each running session under its label and host, newest wait first, and folds the ended one', () => {
  const h = shown()
  expect(textOf(h.screen())).toEqual([
    'Inbox · all sessions  2 waiting',
    '─'.repeat(80),
    'api · main  omp  1 waiting',
    '▌ ? Ship the API today?',
    '▌   [a] Yes (recommended)  [b] No  [t] Reply  [e] Explain  [x] Dismiss',
    '',
    'web · main  omp  1 waiting',
    '  ? Use the new header?',
    '',
    '  › Ended sessions (1)',
    'j k move · ← → pick · Enter or a letter press · t reply · q quit',
  ])
})

test('the open fold says why only Dismiss is sent, and an ended row offers Open session after its buttons', () => {
  const h = shown()
  h.keys('j', 'j', 'enter', 'j')
  expect(textOf(h.screen()).slice(8)).toEqual([
    '  v Ended sessions (1)',
    '  No agent runs these now, so only Dismiss is sent. Open session to answer',
    '  there.',
    '',
    'old · main  omp',
    '▌ ? Rename the old tool?',
    '▌   [x] Dismiss  [o] Open session',
    'j k move · ← → pick · Enter or a letter press · t reply · q quit',
  ])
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
    'j k move · ← → pick · Enter or a letter press · t reply · q quit',
  ])
})

test('a tall list scrolls so the selected row shows', () => {
  const h = shown()
  h.keys('j', 'j', 'enter', 'j')
  const lines = textOf(h.screen(), 10)
  expect(lines).toContain('▌   [x] Dismiss  [o] Open session')
  expect(lines).toHaveLength(10)
})
