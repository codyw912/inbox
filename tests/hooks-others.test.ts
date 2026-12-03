import { expect, mock } from 'claude-code/testing'
import type { Engine, Mounted } from 'claude-code/testing'
import { test } from './test-with-timeout'
import type { LinksProps } from '../hooks/links-client'
import type { TabsProps } from '../hooks/tabs-client'
import { rowKeyPlan } from '../hooks/action-plan'
import { sessionLabel } from '../hooks/all-sessions-view'
import type { HerdrEnvelope } from '../hooks/herdr'
import { othersTab } from '../hooks/others-tab'
import { SETTLED_MS } from '../hooks/timing'
import { w, world } from './hooks-world'
import { BAND, PANE } from './hooks-helpers'

const HOME = '/home/person'
const STATE = `${HOME}/.local/state/inbox`
const POLL_MS = 10_000
const NOW = 1_000_000

type Clock = ReturnType<typeof mock.clock>

/** Starts a session with the shared inbox on, whose own question gives the other sessions' files their ledger. */
async function started($: Engine, on: Parameters<typeof world>[1]) {
  const clock = mock.clock(on, { now: NOW })
  world($, on, [], { HOME })
  await $.session.start({ cwd: '/tmp/project', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'mcp__inbox__record', kind: 'question', ask: 'Ship it?', options: ['yes', 'no'] })
  await clock.settle()
  const own = JSON.parse(w.written[`${STATE}/sessions/claude-code-session-1.json`]!) as HerdrEnvelope

  return { clock, own }
}

/** Writes another session's file, as its host would, with a new file time, and waits for the next read. */
async function publish(clock: Clock, envelope: HerdrEnvelope, at: number) {
  const path = `${STATE}/sessions/${envelope.host}-${envelope.sessionId}.json`
  w.written[path] = JSON.stringify(envelope)
  w.writtenAt[path] = at
  await clock.advance(POLL_MS)
  await clock.settle()
}

const other = (own: HerdrEnvelope, sessionId: string, pid?: number): HerdrEnvelope => {
  const { pid: _own, ...rest } = own
  return {
    ...rest,
    sessionId,
    projectFolder: '/tmp/other',
    reopen: { kind: 'command', argv: ['claude', '--resume', sessionId] },
    ...(pid === undefined ? {} : { pid }),
  }
}

const texts = async (pane: Pick<Mounted, 'findAll'>) =>
  (await pane.findAll({ type: 'Text' })).map(t => t.text ?? '').join('\n')

/** The labels of row `id`'s buttons, and on desktop of its follow-up links, in drawn order, without its title. */
const buttonLabels = async (pane: Pick<Mounted, 'findAll'>, id: string) => {
  const keyed = (key: string) =>
    key.includes(id) && !key.endsWith('-key') && !/^(select|title|collapse|links)-/.test(key)
  const buttons = (await pane.findAll({ type: 'Button' })).filter(b => keyed(b.key ?? '')).map(b => b.text)
  const links = (await pane.findAll({ type: 'Client' })).flatMap(
    c => (c.props.props as Partial<LinksProps>).links?.map(l => l.label) ?? [],
  )

  return [...buttons, ...links].map(label =>
    label
      .replace(/^\p{L}: /u, '')
      .replace(/^[^\p{L}\p{N}]+/u, '')
      .trim(),
  )
}

test('the Others tab draws another running session’s rows under its label and host, in their plan’s order, counted on the tab and in the band, in the terminal and desktop looks', async ($, on) => {
  const { clock, own } = await started($, on)
  const envelope = other(own, 'other-1', 200)
  await publish(clock, envelope, 2)
  const [row] = othersTab({
    envelopes: [envelope],
    thisSession: { host: 'claude-code', sessionId: 'session-1' },
    isAlive: () => true,
    now: NOW,
    settleWindowMs: SETTLED_MS,
    presses: [],
  }).running[0]!.rows
  const { keys, more } = rowKeyPlan(row!.row, false)
  const planned = [...keys, ...more].flatMap(k =>
    (k.slot === 'allOptions' ? [k.label] : []).concat(
      k.slot === 'choice' || k.slot === 'action' ? [k.action.label] : [],
    ),
  )

  const band = await $.ui.mount({ plugin: 'inbox', surface: 'terminal', ...BAND })
  expect(await band.find({ text: /^Others 1$/ })).toBeDefined()

  for (const look of ['terminal', 'desktop'] as const) {
    const pane =
      look === 'terminal'
        ? await $.ui.mount(PANE)
        : await $.ui.mount({ ...PANE, surface: 'desktop', props: { ...PANE.props, bodyColumns: 120 } })
    if (look === 'terminal') {
      const tab = await pane.find({ key: 'tab-key-others' })
      expect(tab?.props.hotkey).toBe('5')
      await pane.press({ key: 'tab-others' })
    } else {
      const { tabs, gap } = (await pane.find({ key: 'tabs' }))?.props.props as TabsProps
      expect(tabs.map(t => t.id)).toEqual(['overview', 'needsYou', 'findings', 'prs', 'others'])
      const x = tabs.slice(0, 4).reduce((sum, t) => sum + t.width + gap, 0)
      await pane.pointer({ type: 'down', x, y: 1, button: 'left', in: 'tabs' })
    }
    await clock.settle()
    expect(await texts(pane), `${look} group header`).toContain(sessionLabel(envelope))
    expect((await texts(pane)).split('\n'), `${look} group host`).toContain('Claude Code')
    expect(await buttonLabels(pane, row!.id), `${look} buttons`).toEqual(planned)
  }
})

test('a press on another session’s row writes a press file to that session, reads “Sending…” at once, and leaves once the session applied it', async ($, on) => {
  const { clock, own } = await started($, on)
  const envelope = other(own, 'other-1', 200)
  await publish(clock, envelope, 2)
  const itemId = envelope.session.ledger.items[0]!.id
  const id = `claude-code:other-1/${itemId}`
  const pane = await $.ui.mount(PANE)
  await pane.press({ key: 'tab-others' })
  await clock.settle()

  await pane.press({ key: `answer-${id}-0` })
  await clock.settle()
  const pressPaths = () => Object.keys(w.written).filter(p => p.startsWith(`${STATE}/presses/claude-code-other-1/`))
  expect(pressPaths()).toHaveLength(1)
  const file = JSON.parse(w.written[pressPaths()[0]!]!)
  expect(file.press).toEqual({ action: 'answer', id: itemId, option: 'yes' })
  expect(
    w.ran.some(
      argv => argv[0] === 'chmod' && argv[2] === '600' && argv[3]!.startsWith(`${STATE}/presses/claude-code-other-1/`),
    ),
  ).toBe(true)
  expect(await texts(pane)).toContain('Sending…')

  await pane.press({ key: `answer-${id}-0` })
  await clock.settle()
  expect(pressPaths(), 'a second press while the first is out sends nothing').toHaveLength(1)

  const applied = {
    ...envelope,
    session: { ...envelope.session, ledger: { ...envelope.session.ledger, items: [] } },
    lastPress: { id: file.id, outcome: 'applied' as const },
  }
  await publish(clock, applied, 3)
  expect(await texts(pane)).not.toContain('Sending…')
  expect(await texts(pane), 'the row stays with its result').toContain('Ship it?')

  await clock.advance(SETTLED_MS)
  await clock.settle()
  await clock.advance(POLL_MS)
  await clock.settle()
  expect(await texts(pane)).toContain('Nothing waits in other sessions')
  const band = await $.ui.mount({ plugin: 'inbox', surface: 'terminal', ...BAND })
  expect(await band.find({ text: /Others/ })).toBeUndefined()
})

test('an answer with an option other than the first reads that option once the session applied it', async ($, on) => {
  const { clock, own } = await started($, on)
  const envelope = other(own, 'other-1', 200)
  await publish(clock, envelope, 2)
  const itemId = envelope.session.ledger.items[0]!.id
  const pane = await $.ui.mount(PANE)
  await pane.press({ key: 'tab-others' })
  await clock.settle()

  await pane.press({ key: `answer-claude-code:other-1/${itemId}-1` })
  await clock.settle()
  const [path] = Object.keys(w.written).filter(p => p.startsWith(`${STATE}/presses/claude-code-other-1/`))
  const file = JSON.parse(w.written[path!]!)
  expect(file.press).toEqual({ action: 'answer', id: itemId, option: 'no' })
  const items: never[] = []
  const ledger = { ...envelope.session.ledger, items }
  await publish(
    clock,
    { ...envelope, session: { ...envelope.session, ledger }, lastPress: { id: file.id, outcome: 'applied' } },
    3,
  )
  expect(await texts(pane)).toMatch(/✓\s+no\b/)
  expect(await texts(pane)).not.toMatch(/✓\s+yes\b/)
})

test('a press whose file could not be written reads not sent, with why, and its button sends again', async ($, on) => {
  const { clock, own } = await started($, on)
  const envelope = other(own, 'other-1', 200)
  await publish(clock, envelope, 2)
  const id = `claude-code:other-1/${envelope.session.ledger.items[0]!.id}`
  const pane = await $.ui.mount(PANE)
  await pane.press({ key: 'tab-others' })
  await clock.settle()
  const pressPaths = () =>
    Object.keys(w.written).filter(p => p.startsWith(`${STATE}/presses/claude-code-other-1/`) && p.endsWith('.json'))

  w.isMoveFailing = true
  await pane.press({ key: `answer-${id}-0` })
  await clock.settle()
  w.isMoveFailing = false
  expect(pressPaths()).toEqual([])
  expect(await texts(pane)).toContain('Not sent: mv exited 1: mv: rename failed')

  await pane.press({ key: `answer-${id}-0` })
  await clock.settle()
  expect(pressPaths()).toHaveLength(1)
  expect(await texts(pane)).toContain('Sending…')
})

test('an ended session’s rows wait in a fold, closed at first, where Open session copies the command that resumes it', async ($, on) => {
  const { clock, own } = await started($, on)
  const envelope = other(own, 'other-2')
  await publish(clock, envelope, 2)
  const id = `claude-code:other-2/${envelope.session.ledger.items[0]!.id}`

  for (const look of ['terminal', 'desktop'] as const) {
    const pane =
      look === 'terminal'
        ? await $.ui.mount(PANE)
        : await $.ui.mount({ ...PANE, surface: 'desktop', props: { ...PANE.props, bodyColumns: 120 } })
    if (look === 'terminal') await pane.press({ key: 'tab-others' })
    else await pane.post({ tab: 'others' }, { in: 'tabs' })
    await clock.settle()
    expect(await texts(pane), `${look} no running session counts`).not.toContain('Nothing waits')
    expect(await texts(pane), `${look} fold closed`).not.toContain('No agent runs these now')
    if (look === 'terminal') await pane.press({ key: 'fold-others-ended' })
    else await pane.post({ isUnfolded: true }, { in: 'fold-others-ended' })
    await clock.settle()
    expect(await texts(pane), `${look} hint`).toContain('No agent runs these now')
    expect(await buttonLabels(pane, id), `${look} ended buttons`).toEqual(['Dismiss', 'Open session'])
    if (look === 'terminal') {
      await pane.press({ key: `open-session-${id}` })
      await clock.settle()
      expect(w.copied).toEqual(['cd /tmp/other && claude --resume other-2'])
      expect(await texts(pane)).toContain('Copied the command that opens it')
      expect(Object.keys(w.written).some(p => p.startsWith(`${STATE}/presses/`))).toBe(false)
      await pane.press({ key: 'fold-others-ended' })
    } else await pane.post({ isUnfolded: false }, { in: 'fold-others-ended' })
    await clock.settle()
    expect(await texts(pane), `${look} fold closed again`).not.toContain('No agent runs these now')
  }
})

test('with the shared inbox on and no other session, the Others tab says nothing waits there', async ($, on) => {
  const { clock } = await started($, on)
  const pane = await $.ui.mount(PANE)
  await pane.press({ key: 'tab-others' })
  await clock.settle()
  expect(await texts(pane)).toContain('Nothing waits in other sessions')
  expect(await pane.find({ key: 'tab-key-others' })).toBeDefined()
})
