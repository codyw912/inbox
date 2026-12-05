import { expect, mock } from 'claude-code/testing'
import { test } from './test-with-timeout'
import { OPENED_CHECK_MS } from '../hooks/opened-files'
import { w, world } from './hooks-world'
import { PANE } from './hooks-helpers'

test('a file opened from a task’s Open step that then changes gives the task Send edits within the check', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  world($, on, [])
  const notes = '/tmp/project/notes.md'
  w.ledgerReply = ['NEW: do | - | Fill in the notes | - | -', 'HELP: new 1 | open | notes.md | -'].join('\n')

  await $.session.start({ cwd: '/tmp/project', surface: 'terminal', isInteractive: true })
  await $.turn.start({ text: 'write it up', turnId: 't1' })
  await $.turn.complete({ answer: 'See notes.md.', durationMs: 5, isAborted: false, turnId: 't1', reason: 'answer' })
  await clock.settle()
  const pane = await $.ui.mount(PANE)
  w.files = [notes]
  w.fileTimes[notes] = 1_000

  await pane.press({ key: 'help-i1-0' })
  await clock.settle()
  expect(w.ran.at(-1)).toEqual(['open', notes])
  await clock.advance(OPENED_CHECK_MS)
  await clock.settle()
  expect((await pane.find({ key: 'collapse-i1' }))?.props.label).toMatch(/^Fill in the notes\s·\s✓\sOpened\snotes\.md$/)
  expect(await pane.find({ key: 'send-edits-i1' })).toBeUndefined()

  w.fileTimes[notes] = 2_000
  await clock.advance(OPENED_CHECK_MS)
  await clock.settle()
  expect((await pane.find({ key: 'collapse-i1' }))?.props.label).toMatch(/^Fill in the notes\s·\s✎\sEdited\snotes\.md$/)
  expect((await pane.find({ key: 'send-edits-i1' }))?.props.label).toBe('y: Send edits')
})
