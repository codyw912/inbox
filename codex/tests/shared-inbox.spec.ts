import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { test } from 'node:test'

import { isRunning, sendPress } from '../../hooks/all-sessions'
import { NO_HOLDS } from '../../hooks/timing'
import { codexOnWrite, codexProcess, codexStore, privateFolder } from '../src/host'
import { makeServer } from '../src/server'
import { SETTLE_WINDOW_MS } from '../src/settle'
import { followSharedCodexPresses } from '../src/server-herdr'
import { drainSharedOnce } from '../src/shared-drain'
import { readState, updateState } from '../src/state'
import { fakeRunner, removeTempDir, tempDir } from './helpers'

test('the shared inbox is owner-only: its folders are 0700 and a published file 0600, under a umask that would open them', async () => {
  const [dir, home] = [tempDir(), tempDir()]
  const umask = process.umask(0o022)
  const mode = (path: string) => statSync(path).mode & 0o777
  try {
    await mkdir(join(home, 'inbox/presses'), { recursive: true, mode: 0o755 })
    await privateFolder(home, join(home, 'inbox/presses'))
    await updateState(dir, 's1', s => ({ ...s, ownerPid: process.pid }))
    const onWrite = codexOnWrite(
      { XDG_STATE_HOME: home },
      fakeRunner(() => ({ code: 0, stdout: '', stderr: '' })).exec,
      dir,
      Date.now,
    )
    await codexStore(dir, 's1', Date.now, onWrite).update(s => s)

    assert.deepEqual(
      ['inbox', 'inbox/presses', 'inbox/sessions', 'inbox/sessions/codex-s1.json'].map(path => mode(join(home, path))),
      [0o700, 0o700, 0o700, 0o600],
    )
  } finally {
    process.umask(umask)
    await removeTempDir(dir)
    await removeTempDir(home)
  }
})

const QUESTION = {
  id: 'i1',
  kind: 'question' as const,
  label: null,
  from: 'record' as const,
  ask: 'Ship it?',
  options: ['Yes', 'No'],
  rec: null,
  helps: [],
  turn: 1,
  at: 1,
}

const pressFiles = {
  write: async (path: string, text: string) => {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, text)
  },
  move: (from: string, to: string) => rename(from, to),
  remove: (path: string) => rm(path, { force: true }),
}

async function until(isDone: () => boolean, timeoutMs = 20_000) {
  const start = Date.now()
  while (!isDone()) {
    if (Date.now() - start > timeoutMs) throw new Error(`not done after ${timeoutMs} ms`)
    await new Promise(r => setTimeout(r, 10))
  }
}

async function seeded(dir: string) {
  await updateState(dir, 's1', s => ({
    ...s,
    root: '/repo',
    cliPath: '/apps/codex',
    codexPid: process.pid,
    ledger: { ...s.ledger, nextId: 2, items: [QUESTION] },
  }))
}

test('a chat the server serves is published to the shared inbox naming the server, and an answer another session writes there is applied, sent to Codex and reported', async () => {
  const [dir, home] = [tempDir(), tempDir()]
  const env = { XDG_STATE_HOME: home }
  const file = join(home, 'inbox/sessions/codex-s1.json')
  const envelope = () => JSON.parse(readFileSync(file, 'utf8'))
  await seeded(dir)
  const runner = fakeRunner(args =>
    args[1] === 'queue' ? { code: 0, stdout: 'Queued message q1\n', stderr: '' } : { code: 1, stdout: '', stderr: '' },
  )
  let stop: (() => void) | null = null
  let at = Date.now()
  const now = () => at
  const view = () =>
    server({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'inbox_view', arguments: {}, _meta: { thread_id: 's1' } },
    })
  const server = makeServer({
    comparePage: '/plugin/dist/compare-page.html',
    dir,
    now,
    exec: runner.exec,
    tabHtml: '<html></html>',
    fallbackCli: async () => 'codex',
    onWrite: codexOnWrite(env, runner.exec, dir, now),
    ownerPid: process.pid,
    followHerdrPresses: apply => {
      stop = followSharedCodexPresses(env, dir, apply, () => undefined)
    },
  })
  try {
    assert.equal(existsSync(file), false)
    await view()
    await until(() => existsSync(file))
    assert.equal((await readState(dir, 's1')).ownerPid, process.pid)
    assert.deepEqual(
      {
        host: envelope().host,
        pid: envelope().pid,
        reopen: envelope().reopen,
        projectFolder: envelope().projectFolder,
      },
      {
        host: 'codex',
        pid: process.pid,
        reopen: { kind: 'command', argv: ['codex', 'resume', 's1'] },
        projectFolder: '/repo',
      },
    )
    assert.deepEqual(
      envelope().session.ledger.items.map((i: { id: string }) => i.id),
      ['i1'],
    )

    await sendPress(
      pressFiles,
      home,
      { host: 'codex', sessionId: 's1' },
      {
        format: 1,
        id: 'p1',
        pressedAt: at,
        press: { action: 'answer', id: 'i1', option: 'Yes' },
        holds: NO_HOLDS,
      },
    )
    await until(() => envelope().lastPress?.id === 'p1')
    assert.deepEqual(envelope().lastPress, { id: 'p1', outcome: 'applied' })
    assert.deepEqual(envelope().session.ledger.items, [])
    assert.equal(existsSync(join(home, 'inbox/presses/codex-s1/p1.json')), false)
    at += SETTLE_WINDOW_MS
    await view()
    assert.deepEqual(
      runner.calls.filter(args => args[1] === 'queue'),
      [['/apps/codex', 'queue', '--thread', 's1', '--message', 'Re "Ship it?": Yes']],
    )
  } finally {
    ;(stop as (() => void) | null)?.()
    await removeTempDir(dir, server)
    await removeTempDir(home)
  }
})

test('the Codex process above a hook is found past a shell, and none when no parent is codex', async () => {
  const parents: Record<string, string> = {
    '50': '40 /bin/zsh',
    '40': '7 /Applications/Codex.app/Contents/Resources/codex',
  }
  const ps = fakeRunner(args => {
    const line = parents[args[4]!]
    return line ? { code: 0, stdout: `${line}\n`, stderr: '' } : { code: 1, stdout: '', stderr: '' }
  })
  assert.equal(await codexProcess(ps.exec, 50), 40)
  assert.equal(await codexProcess(ps.exec, 99), null)
})

test('a chat that never used the inbox tools is published by its hooks and updates naming the Codex process, and their runs apply and send an answer pressed elsewhere', async () => {
  const [dir, home] = [tempDir(), tempDir()]
  const env = { XDG_STATE_HOME: home }
  const file = join(home, 'inbox/sessions/codex-s1.json')
  const envelope = () => JSON.parse(readFileSync(file, 'utf8'))
  let at = Date.now()
  const now = () => at
  const runner = fakeRunner(args =>
    args[1] === 'queue' ? { code: 0, stdout: 'Queued message q1\n', stderr: '' } : { code: 1, stdout: '', stderr: '' },
  )
  const onWrite = codexOnWrite(env, runner.exec, dir, now)
  const drainDeps = {
    run: runner.exec,
    now,
    onWrite,
    comparePage: '/plugin/dist/compare-page.html',
    log: () => undefined,
  }
  try {
    await seeded(dir)
    await codexStore(dir, 's1', now, onWrite).update(s => ({ ...s, stop: null }))
    assert.equal(envelope().pid, process.pid)
    assert.equal(
      isRunning(envelope(), pid => pid === process.pid),
      true,
    )
    assert.equal((await readState(dir, 's1')).ownerPid, undefined)

    // omp can run a session under the same id, and Codex must leave the press meant for it.
    for (const host of ['omp', 'codex'] as const)
      await sendPress(
        pressFiles,
        home,
        { host, sessionId: 's1' },
        {
          format: 1,
          id: 'p1',
          pressedAt: at,
          press: { action: 'answer', id: 'i1', option: 'Yes' },
          holds: NO_HOLDS,
        },
      )
    await drainSharedOnce(env, dir, 's1', drainDeps)
    assert.equal(existsSync(join(home, 'inbox/presses/codex-s1/p1.json')), false)
    assert.equal(existsSync(join(home, 'inbox/presses/omp-s1/p1.json')), true)
    assert.deepEqual(envelope().session.ledger.items, [])
    assert.deepEqual(envelope().lastPress, { id: 'p1', outcome: 'applied' })

    at += SETTLE_WINDOW_MS
    await drainSharedOnce(env, dir, 's1', drainDeps)
    assert.deepEqual(
      runner.calls.filter(args => args[2] === '--thread'),
      [['/apps/codex', 'queue', '--thread', 's1', '--message', 'Re "Ship it?": Yes']],
    )

    await updateState(dir, 's1', s => ({ ...s, codexPid: 2 ** 22 + 1 }))
    await codexStore(dir, 's1', now, onWrite).update(s => ({ ...s, stop: null }))
    assert.equal('pid' in envelope(), false)
  } finally {
    await removeTempDir(dir)
    await removeTempDir(home)
  }
})

test('Codex gives the MCP server the variables that place the shared inbox and the question history', () => {
  const config = JSON.parse(readFileSync(new URL('../plugin/.mcp.json', import.meta.url), 'utf8'))
  const passed: string[] = config.mcpServers.inbox.env_vars

  assert.deepEqual(
    ['XDG_STATE_HOME', 'HOME'].filter(name => !passed.includes(name)),
    [],
  )
})
