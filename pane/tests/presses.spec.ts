import { afterEach, expect, test } from 'bun:test'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { privateFiles } from '../src/files'
import type { PaneScreen } from '../src/screen'
import { NOW, THREE_SESSIONS, envelope, harness, question, settled } from './fixtures'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const c of cleanups.splice(0)) c()
})

function started(home: string, io: Parameters<typeof harness>[1] = {}) {
  const h = harness(home, io)
  cleanups.push(h.pane.stop)
  h.show(THREE_SESSIONS())
  return h
}

/** The first row's status as the screen reads it. */
const statusOf = (s: PaneScreen) => s.lines.find(l => l.is === 'row')?.status

const mode = (path: string) => statSync(path).mode & 0o777

test('a press writes its file into the session press folder, open to its owner only, and reads Sending… at once', async () => {
  const home = mkdtempSync(join(tmpdir(), 'pane-'))
  cleanups.push(() => rmSync(home, { recursive: true, force: true }))
  const h = started(home, { files: privateFiles(home) })
  h.keys('b')
  expect(statusOf(h.screen())).toEqual({ text: 'Sending…', tone: 'muted' })
  await settled()
  const folder = join(home, 'inbox', 'presses', 'omp-api')
  const [name] = readdirSync(folder)
  const file = JSON.parse(readFileSync(join(folder, name!), 'utf8'))
  expect(file.press).toEqual({ action: 'answer', id: 'q1', option: 'No' })
  expect(name).toBe(`${file.id}.json`)
  expect([mode(join(home, 'inbox')), mode(join(home, 'inbox', 'presses')), mode(folder)]).toEqual([0o700, 0o700, 0o700])
  expect(mode(join(folder, name!))).toBe(0o600)
})

test('a press settles to ✓ once its session records it, and a second press of the same button waits for it', async () => {
  let written = ''
  const h = started('/state', {
    files: {
      write: async (_, text) => void (written = text),
      move: async () => undefined,
      remove: async () => undefined,
    },
  })
  h.keys('a')
  await settled()
  const { id } = JSON.parse(written)
  written = ''
  h.keys('a')
  await settled()
  expect(written).toBe('')
  h.clock.now = NOW + 2000
  const [, web, old] = THREE_SESSIONS()
  h.show([
    envelope('api', [question('q1', 'Ship the API today?')], '/w/api', { lastPress: { id, outcome: 'applied' } }),
    web!,
    old!,
  ])
  expect(statusOf(h.screen())).toEqual({ text: '✓ Yes', tone: 'good' })
})

test('a press whose file cannot be written says why, and its button takes a press again at once', async () => {
  let tries = 0
  const failing = {
    write: async () => {
      tries++
      throw new Error('disk full')
    },
    move: async () => undefined,
    remove: async () => undefined,
  }
  const h = started('/state', { files: failing })
  h.keys('enter')
  await settled()
  expect(statusOf(h.screen())).toEqual({ text: 'Not sent: disk full', tone: 'bad' })
  h.keys('enter')
  expect(statusOf(h.screen())?.text).toBe('Sending…')
  await settled()
  expect(tries).toBe(2)
})

test('Open session copies the command that resumes an ended session and says so on its row', async () => {
  const h = started('/state')
  h.keys('j', 'j', 'enter', 'j', 'o')
  await settled()
  expect(h.copied).toEqual(['cd /w/old && omp --resume /s/old.jsonl'])
  const row = h.screen().lines.findLast(l => l.is === 'row')
  expect(row?.is === 'row' && row.status?.tone).toBe('good')
  expect(row?.is === 'row' && row.status?.text).toStartWith('✓ Copied the command that opens it')
})

test('a reply typed in the field goes to the session as its text', async () => {
  let written = ''
  const h = started('/state', {
    files: {
      write: async (_, text) => void (written = text),
      move: async () => undefined,
      remove: async () => undefined,
    },
  })
  h.keys('t', 'o', 'k', 'enter')
  await settled()
  expect(JSON.parse(written).press).toEqual({ action: 'type', id: 'q1', text: 'ok' })
  expect(h.screen().field).toBeNull()
})
