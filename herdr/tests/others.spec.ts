import './gpui-stand-in'
import { expect, test } from 'bun:test'

import { demoSession } from '../../hooks/demo'
import { herdrEnvelope } from '../../hooks/herdr'
import { rowKeyPlan } from '../../hooks/action-plan'
import { actionLabel } from '../../hooks/rows'
import { tabBlocks, tabCells } from '../src/draw'
import type { Block, Does, RowBlock } from '../src/blocks'
import { ENDED_FOLD } from '../src/draw-others'
import { OthersLook } from '../src/others-look'
import { othersIo } from '../src/others-io'
import type { OthersIo } from '../src/others-io'
import { sendPress } from '../../hooks/all-sessions'
import type { Paint, Theme } from '../src/paint-theme'
import { allOf, columnOf } from './gpui-stand-in'
import { NOW, demoScreen, uiOn } from './fixtures'

// The paint modules import gpui-kit, which exists only once ./gpui-stand-in has mocked it.
const { tabsEl } = await import('../src/paint-chrome')
const { LINE, colorOf } = await import('../src/paint-theme')

const HOME = '/state'
const FOLDER = `${HOME}/inbox/sessions`

const envelopeText = (sessionId: string, pid: number | undefined, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    ...herdrEnvelope(
      { host: 'codex', agent: 'Codex', sessionId, terminal: `t-${sessionId}`, writtenAt: NOW, ...(pid && { pid }) },
      demoSession(NOW, 'Codex'),
    ),
    projectFolder: '/work/inbox',
    ...extra,
  })

function fakeIo(files: Record<string, string>, alive: number[], terminals: string[] = []) {
  const written: { path: string; text: string }[] = []
  /** Why each next write fails, first to last. A write with none left succeeds. */
  const writeErrors: string[] = []
  const moved: string[] = []
  const focused: string[] = []
  const io: OthersIo = {
    stateEnv: async () => ({ XDG_STATE_HOME: HOME, HOME: '/home/me' }),
    list: async folder =>
      Object.keys(files).flatMap(p => (p.startsWith(`${folder}/`) ? [p.slice(folder.length + 1)] : [])),
    read: async path => files[path] ?? Promise.reject(new Error('gone')),
    alive: async pids => new Set(pids.filter(p => alive.includes(p))),
    watch: () => new Promise(() => {}),
    files: () => ({
      write: async (path, text) => {
        const error = writeErrors.shift()
        if (error) throw new Error(error)
        written.push({ path, text })
      },
      move: async (_from, to) => void moved.push(to),
      remove: async () => undefined,
    }),
    focus: t => terminals.includes(t) && (focused.push(t), true),
  }

  return { io, written, moved, focused, writeErrors }
}

const cx = () => {
  const copied: string[] = []
  const tasks: Promise<void>[] = []
  const c = {
    write_to_clipboard: (t: string) => void copied.push(t),
    spawn: (run: (cx: { notify(): void }) => Promise<void>) => tasks.push(run({ notify: () => undefined })),
  }

  return { c, copied, tasks }
}

async function lookWith(files: Record<string, string>, alive: number[], terminals: string[] = []) {
  const fake = fakeIo(files, alive, terminals)
  const look = new OthersLook(fake.io)
  expect(await look.begin()).toBe(true)

  return { look, ...fake }
}

const screenWith = (look: OthersLook, now = NOW) => ({
  ...demoScreen(),
  others: look.screen({ host: 'codex', sessionId: 's1' }, now),
})
const rows = (blocks: Block[]) => blocks.filter((b): b is RowBlock => b.kind === 'row')

test('the tab is off where no shared home is known, and the tab cells then match the look without it', async () => {
  const look = new OthersLook({ ...fakeIo({}, []).io, stateEnv: async () => ({ XDG_STATE_HOME: '', HOME: '' }) })
  expect(await look.begin()).toBe(false)
  expect(look.screen({ host: 'codex', sessionId: 's1' }, NOW)).toBeNull()
  expect(tabCells(demoScreen(), 'needsYou').map(c => c.id)).not.toContain('others')
})

test('running sessions draw under a heading with label and host, rows in plan order, and the count on the tab', async () => {
  const { look } = await lookWith(
    { [`${FOLDER}/codex-s2.json`]: envelopeText('s2', 42), [`${FOLDER}/codex-s1.json`]: envelopeText('s1', 41) },
    [41, 42],
  )
  const screen = screenWith(look)
  const others = screen.others!
  expect(others.tab.running.map(g => g.id)).toEqual(['codex:s2'])
  const cell = tabCells(screen, 'others').find(c => c.id === 'others')!
  expect(cell.badge).toBe(String(others.tab.count))
  const blocks = tabBlocks(screen, uiOn('others'))
  const heading = blocks[0]!
  expect(heading).toMatchObject({ kind: 'heading', text: others.tab.running[0]!.label, aside: 'Codex' })
  const open = rows(blocks).find(r => r.isSelected)!
  const row = others.tab.running[0]!.rows.find(r => r.id === open.id)!
  const { keys, more } = rowKeyPlan(row.row, false)
  const planned = [...keys, ...more].map(k =>
    k.slot === 'action' || k.slot === 'choice' ? actionLabel(k.action) : k.label,
  )
  expect(open.buttons.map(b => b.label)).toEqual(planned)
})

test('the Others badge paints in the text color, as the band draws its count, while Asks keeps its own tone', async () => {
  const { look } = await lookWith(
    { [`${FOLDER}/codex-s2.json`]: envelopeText('s2', 42), [`${FOLDER}/codex-s1.json`]: envelopeText('s1', 41) },
    [41, 42],
  )
  const t = new Proxy({}, { get: (_, key) => (key === 'background' ? '#101010' : `#${String(key)}`) }) as Theme
  const cells = tabCells(screenWith(look), 'needsYou')
  const root = columnOf([tabsEl(cells, false, { t, pick: () => undefined } as unknown as Paint)], LINE)
  const badgeColor = (id: string) => {
    const { badge } = cells.find(c => c.id === id)!
    expect(badge).not.toBeNull()
    const tab = allOf(root).find(n => n.id === `tab ${id}`)!
    return tab.kids.find(k => k.text === badge)!.style.color
  }
  expect(badgeColor('others')).toBe(t.foreground)
  expect(badgeColor('needsYou')).toBe(colorOf(t, 'needsYou'))
})

test('a press writes a press file for the owning session and its row reads Sending… at once', async () => {
  const { look, written, moved } = await lookWith({ [`${FOLDER}/codex-s2.json`]: envelopeText('s2', 42) }, [42])
  const blocks = tabBlocks(screenWith(look), uiOn('others'))
  const open = rows(blocks).find(r => r.isSelected)!
  const pressed = open.buttons.find(b => b.does.is === 'others')!
  const { c, tasks } = cx()
  expect(look.press(pressed.does as Extract<typeof pressed.does, { is: 'others' }>, c)).toBe(true)
  await Promise.all(tasks)
  expect(written[0]!.path).toStartWith(`${HOME}/inbox/presses/codex-s2/`)
  expect(JSON.parse(written[0]!.text).press.id).toBe(open.id.slice('codex:s2/'.length))
  expect(moved[0]).toEndWith('.json')
  const again = rows(tabBlocks(screenWith(look), uiOn('others'))).find(r => r.id === open.id)!
  expect(again.feedback?.text).toBe('Sending…')
  expect(look.press(pressed.does as Extract<typeof pressed.does, { is: 'others' }>, c)).toBe(false)
})

test('a press whose file could not be written reads not sent, with why, and its button sends again', async () => {
  const { look, written, writeErrors } = await lookWith({ [`${FOLDER}/codex-s2.json`]: envelopeText('s2', 42) }, [42])
  const open = rows(tabBlocks(screenWith(look), uiOn('others'))).find(r => r.isSelected)!
  const pressed = open.buttons.find(b => b.does.is === 'others')!.does as Extract<Does, { is: 'others' }>
  writeErrors.push('No space left on device')
  const first = cx()
  expect(look.press(pressed, first.c)).toBe(true)
  await Promise.all(first.tasks)
  expect(written).toEqual([])
  const failed = rows(tabBlocks(screenWith(look), uiOn('others'))).find(r => r.id === open.id)!
  expect(failed.feedback?.text).toBe('Not sent: No space left on device')

  const second = cx()
  expect(look.press(pressed, second.c)).toBe(true)
  await Promise.all(second.tasks)
  expect(written).toHaveLength(1)
  const again = rows(tabBlocks(screenWith(look), uiOn('others'))).find(r => r.id === open.id)!
  expect(again.feedback?.text).toBe('Sending…')
})

test('ended sessions sit in a fold that starts folded and offer Dismiss and Open session, which copies the command', async () => {
  const { look } = await lookWith(
    {
      [`${FOLDER}/codex-s3.json`]: envelopeText('s3', undefined, {
        reopen: { kind: 'command', argv: ['codex', 'resume', 's3'] },
      }),
    },
    [],
  )
  const shut = tabBlocks(screenWith(look), uiOn('others'))
  expect(shut.find(b => b.kind === 'fold')).toMatchObject({ isOpen: false, change: { toggleFold: ENDED_FOLD } })
  expect(rows(shut)).toEqual([])
  const open = rows(tabBlocks(screenWith(look), uiOn('others', { statusUnfolded: [ENDED_FOLD] }))).find(
    r => r.isSelected,
  )!
  expect(open.buttons.map(b => b.label)).toEqual(['Dismiss', 'Open session'])
  const { c, copied } = cx()
  look.press({ is: 'open-session', rowId: open.id }, c)
  expect(copied).toEqual(['cd /work/inbox && codex resume s3'])
  const after = rows(tabBlocks(screenWith(look), uiOn('others', { statusUnfolded: [ENDED_FOLD] }))).find(
    r => r.id === open.id,
  )!
  expect(after.feedback?.text).toContain('Copied the command')
})

test("Open session focuses the session's terminal when this app has it", async () => {
  const { look, focused } = await lookWith(
    {
      [`${FOLDER}/codex-s3.json`]: envelopeText('s3', undefined, {
        reopen: { kind: 'command', argv: ['codex', 'resume', 's3'] },
      }),
    },
    [],
    ['t-s3'],
  )
  look.screen({ host: 'codex', sessionId: 's1' }, NOW)
  const id = look.screen({ host: 'codex', sessionId: 's1' }, NOW)!.tab.ended!.groups[0]!.rows[0]!.id
  const { c, copied } = cx()
  look.press({ is: 'open-session', rowId: id }, c)
  expect(focused).toEqual(['t-s3'])
  expect(copied).toEqual([])
})

test('with no other session the tab draws its empty state', async () => {
  const { look } = await lookWith({ [`${FOLDER}/codex-s1.json`]: envelopeText('s1', 41) }, [41])
  const blocks = tabBlocks(screenWith(look), uiOn('others'))
  expect(blocks).toMatchObject([{ kind: 'empty', empty: { title: 'Nothing waits in other sessions' } }])
})

test("a press's typed text goes to a staging file under the app home, never onto a command line", async () => {
  const answer = 'my distinctive secret answer 7f3q'
  const argvs: string[][] = []
  const writes: { path: string; text: string }[] = []
  const io = othersIo({
    run: async argv => (argvs.push(argv), { code: 0, stdout: '', stderr: '' }),
    readTextFile: async () => null,
    writeTextFile: async (path, text) => (writes.push({ path, text }), null),
    appHome: () => '/app',
    watchFolder: () => new Promise(() => {}),
    focus: () => false,
  })
  const file = {
    format: 1,
    id: 'p1',
    pressedAt: NOW,
    press: { action: 'type' as const, id: 'd13', text: answer },
    holds: { replies: {}, discarded: {}, shownSince: null, listInput: null },
  }
  await sendPress(io.files(HOME), HOME, { host: 'codex', sessionId: 's2' }, file)
  expect(writes.map(w => w.path)).toEqual(['/app/inbox/outbox/p1.json.tmp'])
  expect(writes[0]!.text).toContain(answer)
  expect(argvs.length).toBeGreaterThan(0)
  expect(argvs.flat().some(arg => arg.includes(answer))).toBe(false)
  expect(argvs.flat().some(arg => arg.startsWith(`${HOME}/inbox/presses/`) && arg.endsWith('/p1.json.tmp'))).toBe(true)
})
