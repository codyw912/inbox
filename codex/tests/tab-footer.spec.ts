import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Window } from 'happy-dom'
import { PRESS_GUARD_MS } from '../../hooks/timing'
import { readState, updateState } from '../src/state'
import { makeServer } from '../src/server'
import TAB_HTML from '../src/tab.html'
import { fakeRunner, removeTempDir, tempDir } from './helpers'
import { task } from './row-actions-fixtures'

test('the built tab draws the selected row’s Reply, Explain and Dismiss in its footer and not on the row, and a footer click and the Explain key press the selected row, whose own line shows the press', async () => {
  const dir = tempDir()
  const { ledger } = task()
  const second = { ...ledger.items[0]!, id: 'i2', ask: 'Tag the release', helps: [], at: 2 }
  await updateState(dir, 'renderer', state => ({
    ...state,
    ledger: { ...ledger, items: [...ledger.items, second] },
    heard: { ...state.heard, startAt: 1 },
    presence: { ...state.presence, turnsStarted: 1, turnsApplied: 1 },
  }))
  const runner = fakeRunner(() => ({ code: 1, stdout: '', stderr: 'No external commands in this test' }))
  const handle = makeServer({
    comparePage: '/plugin/dist/compare-page.html',
    dir,
    now: Date.now,
    exec: runner.exec,
    tabHtml: TAB_HTML,
    fallbackCli: async () => '/codex',
    build: SERVER_BUILD,
  })
  const page = await handle({ jsonrpc: '2.0', id: 1, method: 'resources/read', params: { uri: 'ui://inbox/view' } })
  const resource = page!.result as { contents: { text: string }[] }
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
        : handle({ ...request, params: { ...request.params, _meta: { thread_id: 'renderer' } } })
    void response.then(data => queueMicrotask(() => host.dispatchEvent(new host.MessageEvent('message', { data }))))
  }
  const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
  const until = async (ready: () => boolean) => {
    for (let n = 0; n < 280 && !ready(); n++) await pause(25)
    assert.ok(ready())
  }
  const document = host.document
  const labels = (el: { querySelectorAll(s: 'button'): ArrayLike<{ textContent: string | null }> } | null) =>
    Array.from(el?.querySelectorAll('button') ?? [], b => b.textContent)
  const footer = () => document.querySelector('footer')
  const openRow = () => document.querySelector('.row.selected')
  const pressKey = (key: string) =>
    document.body.dispatchEvent(new host.KeyboardEvent('keydown', { key, bubbles: true }))
  try {
    document.write(resource.contents[0]!.text)
    await until(() => /Check the build/.test(openRow()?.textContent ?? ''))
    assert.deepEqual(labels(footer()?.querySelector('.footer-keys') ?? null), ['Reply', 'Explain', 'Dismiss'])
    assert.deepEqual(labels(openRow()?.querySelector('.actions') ?? null), ['Run tests', 'Done'])

    await pause(PRESS_GUARD_MS + 50)
    const explain = Array.from(footer()!.querySelectorAll('button')).find(b => b.textContent === 'Explain')
    explain!.click()
    await until(() => /Explain/.test(openRow()?.querySelector('.panel')?.textContent ?? ''))
    assert.equal((await readState(dir, 'renderer')).lastActions.i1?.action, 'explain')
    assert.doesNotMatch(footer()?.querySelector('.footer-end')?.textContent ?? '', /Explain/)

    pressKey('j')
    await until(() => /Tag the release/.test(openRow()?.textContent ?? ''))
    assert.deepEqual(labels(footer()?.querySelector('.footer-keys') ?? null), ['Reply', 'Explain', 'Dismiss'])
    assert.deepEqual(labels(openRow()?.querySelector('.actions') ?? null), ['Done'])
    pressKey('e')
    await until(() => /Explain/.test(openRow()?.querySelector('.panel')?.textContent ?? ''))
    assert.equal((await readState(dir, 'renderer')).lastActions.i2?.action, 'explain')
  } finally {
    await host.happyDOM.close()
    await removeTempDir(dir, handle)
  }
})
