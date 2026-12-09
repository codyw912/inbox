import { expect } from 'claude-code/testing'
import { test } from './test-with-timeout'

import { readOpenFiles } from '../hooks/answers-setting'
import type { Run } from '../hooks/gh'
import { openTarget } from '../hooks/open-targets'
import type { OpenFiles, OpenPlace, PathProbe } from '../hooks/open-targets'

const FILE: PathProbe = { stat: async () => ({ isFile: () => true }), isExecutable: async () => false }
const FOLDER: PathProbe = { stat: async () => ({ isFile: () => false }), isExecutable: async () => false }
const TERN = { TERN_PANE: '42' }
const TMUX = { TMUX: '/tmp/tmux-1/default,1,0', EDITOR: 'nvim -p' }

/** Opens `target` in /repo, each command ending with the code `codes` gives its program, and returns the commands run. */
async function opened(
  env: OpenPlace['env'],
  openFiles: OpenFiles,
  codes: Record<string, number> = {},
  probe = FILE,
  target = 'main.tf',
) {
  const ran: string[][] = []
  const run: Run = async args => {
    ran.push(args)
    const code = codes[args.slice(0, 2).join(' ')] ?? codes[args[0]!] ?? 0
    return { code, stdout: '', stderr: code === 0 ? '' : `${args[0]} failed` }
  }
  const error = await openTarget(run, probe, target, '/repo', '/home/me', { env, openFiles })

  return { ran, error }
}

test('in Tern, a file opens in a Tern file block beside the session', async () => {
  expect((await opened(TERN, 'auto')).ran).toEqual([['tern', 'open', '--preview', '/repo/main.tf']])
  expect((await opened({ ...TERN, ...TMUX }, 'auto')).ran).toEqual([['tern', 'open', '--preview', '/repo/main.tf']])
})

test('a tern that cannot start on PATH runs from ~/.local/bin', async () => {
  expect((await opened(TERN, 'auto', { tern: -1 })).ran).toEqual([
    ['tern', 'open', '--preview', '/repo/main.tf'],
    ['/home/me/.local/bin/tern', 'open', '--preview', '/repo/main.tf'],
  ])
})

test('in tmux with an editor, a file opens in the editor in a tmux pane beside the session', async () => {
  expect((await opened(TMUX, 'auto')).ran).toEqual([
    ['tmux', 'split-window', '-h', '--', 'nvim', '-p', '/repo/main.tf'],
  ])
  expect((await opened({ ...TMUX, VISUAL: 'hx' }, 'auto')).ran).toEqual([
    ['tmux', 'split-window', '-h', '--', 'hx', '/repo/main.tf'],
  ])
})

test('in a Herdr pane, a file opens in its macOS app, since Herdr can only type a command into a shell', async () => {
  expect((await opened({ HERDR_PANE_ID: 'w1:p1', EDITOR: 'vim' }, 'auto')).ran).toEqual([['open', '/repo/main.tf']])
})

test('a tern serve window, which names its pane TERN_WINDOW_PANE, opens a Tern file block too', async () => {
  expect((await opened({ TERN_WINDOW_PANE: '2' }, 'auto')).ran).toEqual([
    ['tern', 'open', '--preview', '/repo/main.tf'],
  ])
})

test('with neither Tern nor an editor in tmux, a file opens in its macOS app', async () => {
  expect((await opened({}, 'auto')).ran).toEqual([['open', '/repo/main.tf']])
  expect((await opened({ EDITOR: 'nvim' }, 'auto')).ran).toEqual([['open', '/repo/main.tf']])
  expect((await opened({ TMUX: 'x' }, 'auto')).ran).toEqual([['open', '/repo/main.tf']])
})

test('openFiles overrides auto', async () => {
  const both = { ...TERN, ...TMUX }
  expect((await opened(both, 'system')).ran).toEqual([['open', '/repo/main.tf']])
  expect((await opened(TMUX, 'tern')).ran).toEqual([['open', '/repo/main.tf']])
  expect((await opened(both, 'editor')).ran).toEqual([
    ['tern', 'split', '42', 'right', '--', 'nvim', '-p', '/repo/main.tf'],
  ])
  expect((await opened(TMUX, 'editor')).ran).toEqual([
    ['tmux', 'split-window', '-h', '--', 'nvim', '-p', '/repo/main.tf'],
  ])
  expect((await opened(TERN, 'editor')).ran).toEqual([['open', '/repo/main.tf']])
})

test('a folder is still revealed in Finder', async () => {
  expect(await opened({ ...TERN, ...TMUX }, 'auto', {}, FOLDER)).toEqual({
    ran: [['open', '-R', '/repo/main.tf']],
    error: null,
  })
})

test('an executable or a script opens beside the session as text, and is revealed in Finder with no way there', async () => {
  const RUNS: PathProbe = { ...FILE, isExecutable: async () => true }
  expect((await opened(TERN, 'auto', {}, RUNS, 'render-chart.sh')).ran).toEqual([
    ['tern', 'open', '--preview', '/repo/render-chart.sh'],
  ])
  expect((await opened(TERN, 'auto', {}, RUNS, 'bin/render-chart')).ran).toEqual([
    ['tern', 'open', '--preview', '/repo/bin/render-chart'],
  ])
  expect((await opened(TMUX, 'auto', {}, FILE, 'deploy.command')).ran).toEqual([
    ['tmux', 'split-window', '-h', '--', 'nvim', '-p', '/repo/deploy.command'],
  ])
  expect((await opened({ ...TERN, ...TMUX }, 'system', {}, RUNS, 'render-chart.sh')).ran).toEqual([
    ['open', '-R', '/repo/render-chart.sh'],
  ])
  expect((await opened({}, 'auto', {}, RUNS, 'render-chart.sh')).ran).toEqual([['open', '-R', '/repo/render-chart.sh']])
})

test('a script that is not executable is still revealed, never opened in its app, when its Tern block fails', async () => {
  expect(await opened(TERN, 'auto', { tern: 1 }, FILE, 'render-chart.sh')).toEqual({
    ran: [
      ['tern', 'open', '--preview', '/repo/render-chart.sh'],
      ['open', '-R', '/repo/render-chart.sh'],
    ],
    error: null,
  })
  expect((await opened({}, 'auto', {}, FILE, 'render-chart.sh')).ran).toEqual([['open', '-R', '/repo/render-chart.sh']])
})

test('a file open would install or launch is still revealed in Finder, beside or not', async () => {
  expect((await opened(TERN, 'auto', {}, FILE, 'Setup.pkg')).ran).toEqual([['open', '-R', '/repo/Setup.pkg']])
  expect((await opened(TERN, 'auto', {}, FOLDER, 'Tool.app')).ran).toEqual([['open', '-R', '/repo/Tool.app']])
})

test('a failed Tern or tmux call falls back to the macOS app once, and its failure is the one reported', async () => {
  expect(await opened(TMUX, 'auto', { tmux: 1 })).toEqual({
    ran: [
      ['tmux', 'split-window', '-h', '--', 'nvim', '-p', '/repo/main.tf'],
      ['open', '/repo/main.tf'],
    ],
    error: null,
  })
  expect(await opened(TERN, 'auto', { tern: 1, open: 1 })).toEqual({
    ran: [
      ['tern', 'open', '--preview', '/repo/main.tf'],
      ['open', '/repo/main.tf'],
      ['open', '-t', '/repo/main.tf'],
    ],
    error: 'open failed',
  })
})

test('readOpenFiles reads openFiles from the settings file, and auto when it is missing or unknown', async () => {
  const from = (text: string) => readOpenFiles({ HOME: '/home/me' }, async () => text)
  expect(await from('{"openFiles": "editor"}')).toBe('editor')
  expect(await from('{"openFiles": "vscode"}')).toBe('auto')
  expect(await from('{}')).toBe('auto')
  expect(await readOpenFiles({ HOME: '/home/me' }, () => Promise.reject(new Error('missing')))).toBe('auto')
})
