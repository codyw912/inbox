import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { Window } from 'happy-dom'
import { rowKeyPlan } from '../../hooks/action-plan'
import { herdrEnvelope } from '../../hooks/herdr'
import type { EnvelopeSource } from '../../hooks/herdr'
import { actionLabel } from '../../hooks/rows'
import { emptySession } from '../../hooks/session-files'
import { sessionView } from '../../hooks/session-view'
import { PRESS_GUARD_MS } from '../../hooks/timing'
import type { Item, Session } from '../../types'
import { makeServer } from '../src/server'
import { followOthers } from '../src/server-others'
import type { CodexOthers } from '../src/server-others'
import { SETTLE_WINDOW_MS } from '../src/settle'
import TAB_HTML from '../src/tab.html'
import { fakeRunner, removeTempDir, tempDir } from './helpers'

const item = (id: string, kind: 'question' | 'task', ask: string, at: number): Item =>
  ({
    id,
    kind,
    label: null,
    ask,
    options: kind === 'question' ? ['Yes', 'No'] : [],
    rec: null,
    helps: [],
    turn: 1,
    at,
    from: 'record',
  }) as Item

function session(items: Item[], folder: string): Session {
  const base = emptySession()
  return { ...base, place: { folder, branch: 'main' }, ledger: { ...base.ledger, items } } as Session
}

async function publish(home: string, id: string, items: Item[], extra: Partial<EnvelopeSource>) {
  const source: EnvelopeSource = {
    host: 'omp',
    agent: 'omp',
    sessionId: id,
    terminal: '',
    writtenAt: Date.now(),
    ...extra,
  }
  const folder = join(home, 'inbox/sessions')
  await mkdir(folder, { recursive: true })
  await writeFile(
    join(folder, `${source.host}-${id}.json`),
    JSON.stringify(herdrEnvelope(source, session(items, `/code/${id}`))),
  )
}

/** The built tab on a server with `others`, in a happy-dom window, on chat `here`. */
async function tabOn(dir: string, others: CodexOthers | undefined) {
  const handle = makeServer({
    comparePage: '/plugin/dist/compare-page.html',
    dir,
    now: Date.now,
    exec: fakeRunner(() => ({ code: 1, stdout: '', stderr: 'No external commands in this test' })).exec,
    tabHtml: TAB_HTML,
    fallbackCli: async () => '/codex',
    build: SERVER_BUILD,
    ...(others ? { others } : {}),
  })
  const page = await handle({ jsonrpc: '2.0', id: 1, method: 'resources/read', params: { uri: 'ui://inbox/view' } })
  const host = new Window({
    url: 'https://inbox.test/',
    settings: {
      enableJavaScriptEvaluation: true,
      suppressInsecureJavaScriptEnvironmentWarning: true,
      device: { prefersReducedMotion: 'reduce' },
    },
  })
  host.parent.postMessage = message => {
    const request = message as Parameters<typeof handle>[0]
    if (typeof request.id !== 'number') return
    const response =
      request.method === 'ui/initialize'
        ? Promise.resolve({ jsonrpc: '2.0', id: request.id, result: {} })
        : handle({ ...request, params: { ...request.params, _meta: { thread_id: 'here' } } })
    void response.then(data => queueMicrotask(() => host.dispatchEvent(new host.MessageEvent('message', { data }))))
  }
  host.document.write((page!.result as { contents: { text: string }[] }).contents[0]!.text)

  return host
}

const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
async function until(ready: () => boolean) {
  for (let n = 0; n < 280 && !ready(); n++) await pause(25)
  assert.ok(ready())
}

test('the Codex tab lists other sessions under Others, in plan order, sends a press to its session, folds the ended ones and copies the command that opens one', async () => {
  const [dir, home] = [tempDir(), tempDir()]
  const running = [item('q1', 'question', 'Ship the fix?', 2), item('t1', 'task', 'Rotate the key', 1)]
  await publish(home, 'live', running, { pid: process.pid })
  await publish(home, 'gone', [item('q1', 'question', 'Keep the old API?', 1)], {
    host: 'codex',
    agent: 'Codex',
    reopen: { kind: 'command', argv: ['codex', 'resume', 'gone'] },
    projectFolder: '/code/gone',
  })
  const others = followOthers(home, Date.now, () => undefined)
  const host = await tabOn(dir, others)
  const document = host.document
  const buttons = (
    within: { querySelectorAll(selector: 'button'): Iterable<{ textContent: string | null }> } = document,
  ) => [...within.querySelectorAll('button')].map(b => b.textContent?.trim() ?? '')
  try {
    await until(() => document.querySelector('[data-tab="others"]') !== null)
    assert.equal(document.querySelector('[data-tab="others"] .count')?.textContent, '2')
    ;(document.querySelector('[data-tab="others"]') as unknown as { click(): void }).click()
    await until(() => document.querySelector('main.others') !== null)

    const titles = [...document.querySelectorAll('main.others .group-title')].map(t => t.textContent ?? '')
    assert.equal(titles.length, 1, 'the ended session is drawn before its fold opens')
    assert.match(titles[0]!, /live · main/)
    assert.match(titles[0]!, /omp/)
    const rows = [...document.querySelectorAll('main.others .row .text')].map(t => t.textContent)
    assert.deepEqual(rows, ['Ship the fix?', 'Rotate the key'])

    const view = sessionView(session(running, '/code/live'), Date.now(), SETTLE_WINDOW_MS)
    const plan = rowKeyPlan(view.needsYou.questions[0]!, false)
    const planned = [...plan.keys, ...plan.more].map(k =>
      k.slot === 'retry' || k.slot === 'allOptions' ? k.label : actionLabel(k.action),
    )
    const open = document.querySelector('.row.selected .actions')!
    assert.deepEqual(buttons(open), planned)

    await pause(PRESS_GUARD_MS + 50)
    const answer = [...open.querySelectorAll('button')].find(b => b.textContent?.startsWith('Yes'))!
    answer.click()
    await until(() => /Sending…/.test(document.querySelector('.row.selected')?.textContent ?? ''))
    const pressFolder = join(home, 'inbox/presses/omp-live')
    await until(() => existsSync(pressFolder) && readdirSync(pressFolder).some(n => n.endsWith('.json')))
    const file = JSON.parse(readFileSync(join(pressFolder, readdirSync(pressFolder)[0]!), 'utf8'))
    assert.deepEqual(file.press, { action: 'answer', id: 'q1', option: 'Yes' })
    assert.ok(
      [...document.querySelectorAll('.row.selected button.out')].some(b => b.textContent?.startsWith('Yes')),
      'the pressed button is not out',
    )

    const fold = document.querySelector('[data-fold="others-ended"]') as unknown as {
      click(): void
      textContent: string
    }
    assert.match(fold.textContent, /Ended sessions\s·\s1/)
    fold.click()
    await until(() => /Keep the old API\?/.test(document.querySelector('.others-ended')?.textContent ?? ''))
    assert.match(document.querySelector('.others-ended')!.textContent ?? '', /only Dismiss is sent/)
    const endedLine = [...document.querySelectorAll('.others-ended button.line')].at(0) as unknown as {
      click(): void
    }
    endedLine.click()
    await pause(PRESS_GUARD_MS + 50)
    const endedOpen = document.querySelector('.others-ended .row.selected .actions')!
    assert.deepEqual(buttons(endedOpen), ['Dismiss', 'Open session'])
    const copied: string[] = []
    Object.defineProperty(host.navigator, 'clipboard', {
      value: { writeText: async (text: string) => void copied.push(text) },
      configurable: true,
    })
    ;[...endedOpen.querySelectorAll('button')].find(b => b.textContent === 'Open session')!.click()
    await until(() =>
      /Copied the command that opens it/.test(document.querySelector('.others-ended')?.textContent ?? ''),
    )
    assert.deepEqual(copied, ['cd /code/gone && codex resume gone'])
  } finally {
    others.stop()
    await host.happyDOM.close()
    await removeTempDir(dir)
    await removeTempDir(home)
  }
})

test('the Codex tab has no Others tab without the shared inbox, and says nothing waits when no other session does', async () => {
  const [dir, home] = [tempDir(), tempDir()]
  await publish(home, 'here', [item('q1', 'question', 'Mine?', 1)], { host: 'codex', agent: 'Codex', pid: process.pid })
  const others = followOthers(home, Date.now, () => undefined)
  const offDir = tempDir()
  const off = await tabOn(offDir, undefined)
  const on = await tabOn(dir, others)
  try {
    await until(() => off.document.querySelector('[data-tab="needsYou"]') !== null)
    assert.equal(off.document.querySelector('[data-tab="others"]'), null)
    await until(() => on.document.querySelector('[data-tab="others"]') !== null)
    assert.equal(on.document.querySelector('[data-tab="others"] .count'), null, 'this chat counts as another')
    ;(on.document.querySelector('[data-tab="others"]') as unknown as { click(): void }).click()
    await until(() => /Nothing waits in other sessions/.test(on.document.querySelector('.empty')?.textContent ?? ''))
  } finally {
    others.stop()
    await off.happyDOM.close()
    await on.happyDOM.close()
    // The last view's state write may still run once the windows close.
    await pause(200)
    await removeTempDir(offDir)
    await removeTempDir(dir)
    await removeTempDir(home)
  }
})
