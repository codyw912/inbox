import { afterEach, beforeEach, expect, test } from 'bun:test'

import { createInbox } from '../src/host'
import { call, deps, endWorld, pi, record, settle, startWorld, state, w } from './host-harness'
import { press, shownText, theme, tuiCtx, typeInto, until } from './tui-harness'

beforeEach(startWorld)
afterEach(endWorld)

test('questions appear passively and review keeps staged replies across leaving and reopening the composer', async () => {
  createInbox(pi(), deps())
  const { ctx, widgets, components } = tuiCtx()
  await call('session_start', {}, ctx)
  const band = (widgets[0]!.content as any)({ requestRender() {} }, theme)
  await record({ kind: 'question', ask: 'Pick a store?', options: ['SQLite', 'JSON'], rec: 'SQLite' }, ctx)
  await record({ kind: 'question', ask: 'When to refresh?', options: ['Now', 'Later'], rec: 'Now' }, ctx)
  expect(components).toHaveLength(0)
  expect(band.render(80)).toHaveLength(1)
  expect(band.render(80)[0]).toContain('Pick a store?')
  const open = w.commands.get('ctrl+alt+i').handler(ctx)
  await until(() => components.length === 1)
  const review = components[0]
  expect(band.render(32)).toEqual([])
  expect(review.props().role).toBe('inbox.questions')
  // The choices run down the screen, so j and k move between them, and h and l move between questions.
  press(review, 'j', 'space')
  expect(shownText(review)).toContain('› 2 ✓ JSON')
  press(review, 'l')
  expect(shownText(review)).toContain('When to refresh?')
  press(review, 'down', 'up', 'space', 'i')
  // `i` swaps review for an editor field, with its question above it, and Ctrl+G leaves it with nothing kept.
  await until(() => components.length === 2)
  expect(components[1].props().role).toBe('inbox.reply')
  expect(band.render(60).join(' ')).toContain('When to refresh?')
  press(components[1], 'ctrl+g')
  await until(() => components.length === 3)
  const after = components[2]
  press(after, 'v')
  expect(shownText(after)).toContain('scroll')
  press(after, 'v', 'q')
  await open
  expect(band.render(32)[0]).toContain('2 staged')
  expect(w.sent).toHaveLength(0)
  const reopened = w.commands.get('inbox').handler('', ctx)
  await until(() => components.length === 4)
  const again = components[3]
  press(again, 's')
  await until(() => shownText(again).includes('Sent 2 replies'))
  expect(w.sent.map(m => m.text)).toEqual(['Re "Pick a store?": JSON\n\nRe "When to refresh?": Now'])
  press(again, 'q')
  await reopened
  band.dispose()
  await settle()
})

test('review lists every choice with its note, and the reason under the recommended one', async () => {
  createInbox(pi(), deps())
  const { ctx, components } = tuiCtx()
  await call('session_start', {}, ctx)
  const options = ['SQLite', 'JSON', 'Postgres', 'Redis']
  await record(
    {
      kind: 'question',
      ask: 'Pick a store?',
      options,
      option_notes: ['One file', 'Plain text', 'A server', 'In memory'],
      rec: 'SQLite',
      why: 'no new service',
    },
    ctx,
  )
  const open = w.commands.get('ctrl+alt+i').handler(ctx)
  await until(() => components.length === 1)
  const shown = shownText(components[0])
  for (const line of ['1 SQLite ★', 'One file · Recommended: no new service', '4 Redis', 'In memory'])
    expect(shown).toContain(line)
  press(components[0], 'q')
  await open
})

test('a written reply over the length limit keeps the editor open with its text, and a shortened one is staged', async () => {
  createInbox(pi(), deps())
  const { ctx, widgets, components } = tuiCtx()
  await call('session_start', {}, ctx)
  const band = (widgets[0]!.content as any)({ requestRender() {} }, theme)
  await record({ kind: 'question', ask: 'Pick a store?', options: ['SQLite', 'JSON'], rec: 'SQLite' }, ctx)
  const open = w.commands.get('ctrl+alt+i').handler(ctx)
  await until(() => components.length === 1)
  press(components[0], 'i')
  await until(() => components.length === 2)
  const editor = components[1]

  typeInto(editor, 'x'.repeat(16_001))
  press(editor, 'escape')
  await until(() => band.render(80).join(' ').includes('Reply exceeds 16,000 characters.'))
  expect(components).toHaveLength(2)
  expect(String(editor.props().text)).toHaveLength(16_001)
  typeInto(editor, 'Use JSON files')
  press(editor, 'escape')
  await until(() => components.length === 3)
  expect(shownText(components[2])).toContain('✓ Reply: Use JSON files')
  press(components[2], 'q')
  await open
  band.dispose()
})

test('review shows the tasks and findings after the questions, presses their actions, and sends a reply to one', async () => {
  createInbox(pi(), deps())
  const { ctx, components } = tuiCtx()
  await call('session_start', {}, ctx)
  await record({ kind: 'task', ask: 'Sign in to the registry', steps: ['npm login'] }, ctx)
  await record(
    { kind: 'finding', title: 'The cache never expires', detail: 'Entries live forever.', finding_kind: 'issue' },
    ctx,
  )
  const open = w.commands.get('ctrl+alt+i').handler(ctx)
  await until(() => components.length === 1)
  const review = components[0]
  await until(() => shownText(review).includes('Sign in to the registry'))
  expect(shownText(review)).toContain('1/2 · Task')
  expect(shownText(review)).toContain('› Copy npm login · Done')
  press(review, 'j', 'enter')
  await until(() => state().ledger.closed.length > 0)
  expect(state().ledger.closed.map((c: { ask: string }) => c.ask)).toEqual(['Sign in to the registry'])
  await until(() => shownText(review).includes('1/1 · Finding'))
  expect(shownText(review)).toContain('Entries live forever.')
  press(review, 'i')
  await until(() => components.length === 2)
  typeInto(components[1], 'Set a one-hour expiry')
  press(components[1], 'escape')
  await until(() => components.length === 3)
  expect(w.sent.map(m => m.text).join('\n')).toContain('Set a one-hour expiry')
  press(components[2], 'q')
  await open
})
