import assert from 'node:assert/strict'
import { utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'

import { OPENED_CHECK_MS } from '../../hooks/opened-files'
import { readState, updateState } from '../src/state'
import { tempDir } from './helpers'
import { setup } from './server-fixtures'

type Row = { id: string; feedback: { is: string; names?: string[] }; actions: { label: string; hotkey?: string }[] }

test('a file opened from a task’s Open step that then changes gives the task Send edits on the next look', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const { dir, call } = await setup(0)
  const root = tempDir()
  const notes = join(root, 'notes.md')
  writeFileSync(notes, '# Notes')
  utimesSync(notes, 1_000, 1_000)
  await updateState(dir, 's1', s => ({
    ...s,
    root,
    ledger: {
      ...s.ledger,
      items: [
        {
          id: 'i2',
          kind: 'task',
          label: null,
          from: 'record',
          ask: 'Fill in the notes',
          options: [],
          rec: null,
          helps: [{ kind: 'open', path: 'notes.md' }],
          turn: 1,
          at: 1,
        },
      ],
    },
  }))
  const task = async () => {
    const reply = (await call('inbox_view', {}, { thread_id: 's1' })) as unknown as {
      result: { structuredContent: { needsYou: { tasks: Row[] } } }
    }
    return reply.result.structuredContent.needsYou.tasks.find(r => r.id === 'i2')!
  }
  const press = { action: 'step', id: 'i2', step: 0, label: 'Open notes.md' }

  await call('inbox_press', { press, thread: 's1' }, { thread_id: 's1' })
  assert.deepEqual((await readState(dir, 's1')).openedFiles.i2, [{ path: notes, name: 'notes.md', mtimeMs: 1_000_000 }])
  const opened = await task()
  assert.equal(opened.feedback.is, 'local')
  assert.equal(
    opened.actions.some(a => a.label === 'Send edits'),
    false,
  )

  utimesSync(notes, 2_000, 2_000)
  t.mock.timers.tick(OPENED_CHECK_MS)
  for (let i = 0; i < 100 && (await readState(dir, 's1')).openedFiles.i2?.[0]?.editedMs === undefined; i++)
    await setImmediate()
  const edited = await task()
  assert.deepEqual(edited.feedback, { is: 'edited', names: ['notes.md'] })
  assert.deepEqual(edited.actions[0] && { label: edited.actions[0].label, hotkey: edited.actions[0].hotkey }, {
    label: 'Send edits',
    hotkey: 'y',
  })
})
