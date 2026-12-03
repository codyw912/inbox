import { describe, expect } from 'claude-code/testing'
import { test } from './test-with-timeout'
import {
  ENDED_KEPT_MS,
  isRunning,
  sendPress,
  sharedHome,
  sharedHomeOf,
  sharedSessions,
  sweepShared,
} from '../hooks/all-sessions'
import type { SharedSweepFiles } from '../hooks/all-sessions'
import { openCount, otherSessions, placeLabel, sessionLabel } from '../hooks/all-sessions-view'
import { herdrEnvelope } from '../hooks/herdr'
import type { EnvelopeSource } from '../hooks/herdr'
import { isPublishedHere, pressDrainer, publishSession } from '../hooks/herdr-app'
import type { HerdrFile } from '../hooks/herdr-press-file'
import { othersTab } from '../hooks/others-tab'
import type { SweepFiles } from '../hooks/herdr-sweep'
import { emptySession } from '../hooks/session-files'
import { NO_HOLDS } from '../hooks/timing'
import type { Item, Session } from '../types'

const HOME = '/state'
const DAY = 24 * 60 * 60 * 1000

/** A folder of files in memory, with the calls the shared inbox reads, writes and removes with. */
function memoryFiles() {
  const files = new Map<string, string>()
  const calls: SweepFiles &
    SharedSweepFiles & {
      write(path: string, text: string): Promise<void>
      move(a: string, b: string): Promise<void>
    } = {
    list: async folder => {
      const names = [...files.keys()].filter(p => p.startsWith(`${folder}/`)).map(p => p.slice(folder.length + 1))
      if (names.length === 0) throw new Error('no folder')
      return [...new Set(names.map(n => n.split('/')[0]!))]
    },
    read: async path => {
      const text = files.get(path)
      if (text === undefined) throw new Error('missing')
      return text
    },
    write: async (path, text) => void files.set(path, text),
    move: async (from, to) => {
      files.set(to, files.get(from)!)
      files.delete(from)
    },
    remove: async path => void files.delete(path),
    removeFolder: async folder => {
      for (const path of [...files.keys()]) if (path.startsWith(`${folder}/`)) files.delete(path)
    },
    modifiedAt: async () => null,
    removeEmptyFolder: async () => undefined,
  }
  return { files, calls }
}

const question = (id: string, ask: string): Item =>
  ({
    id,
    kind: 'question',
    label: null,
    ask,
    options: ['Yes', 'No'],
    rec: 'Yes',
    helps: [],
    turn: 1,
    at: 1,
    from: 'record',
  }) as Item

function session(items: Item[], place: Session['place'] = null, title: string | null = null): Session {
  const base = emptySession()
  const overview = title ? ({ head: { title, description: '' } } as never) : base.ledger.overview
  return { ...base, place, ledger: { ...base.ledger, items, overview } }
}

function publish(files: Map<string, string>, id: string, s: Session, extra: Partial<EnvelopeSource> = {}): void {
  const source: EnvelopeSource = { host: 'omp', agent: 'omp', sessionId: id, terminal: '', writtenAt: 1000, ...extra }
  files.set(`${HOME}/inbox/sessions/${source.host}-${id}.json`, JSON.stringify(herdrEnvelope(source, s)))
}

const alive = (pids: number[]) => (pid: number) => pids.includes(pid)

describe('sharedHome', () => {
  test('is the state folder: XDG_STATE_HOME, else ~/.local/state, and only an absolute path', () => {
    expect(sharedHome({ XDG_STATE_HOME: '/x/state/', HOME: '/home/me' })).toBe('/x/state')
    expect(sharedHome({ HOME: '/home/me' })).toBe('/home/me/.local/state')
    expect(sharedHome({ XDG_STATE_HOME: 'state' })).toBeNull()
    expect(sharedHome({})).toBeNull()
  })
})

describe('the owner check', () => {
  test('is true only when the file names this host and this process', async () => {
    const { files, calls } = memoryFiles()
    publish(files, 's1', session([]), { pid: 42 })
    const [omp, codex] = [sharedHomeOf(HOME, 'omp'), sharedHomeOf(HOME, 'codex')]
    expect(await isPublishedHere(calls.read, omp, 's1', { host: 'omp', pid: 42 })).toBe(true)
    expect(await isPublishedHere(calls.read, omp, 's1', { host: 'omp', pid: 43 })).toBe(false)
    expect(await isPublishedHere(calls.read, codex, 's1', { host: 'codex', pid: 42 })).toBe(false)
    expect(await isPublishedHere(calls.read, omp, 'gone', { host: 'omp', pid: 42 })).toBe(false)
  })
})

describe('running and ended sessions', () => {
  test('a session runs while its file names a live process, and has ended once it names none or a dead one', async () => {
    const { files, calls } = memoryFiles()
    publish(files, 'live', session([]), { pid: 1 })
    publish(files, 'dead', session([]), { pid: 2 })
    publish(files, 'ended', session([]))
    files.set(`${HOME}/inbox/sessions/junk.json`, '{"format":1}')
    const read = await sharedSessions(calls, HOME)
    expect(read.map(e => [e.sessionId, isRunning(e, alive([1]))]).sort()).toEqual([
      ['dead', false],
      ['ended', false],
      ['live', true],
    ])
  })

  test('a file from an older host, without pid or reopen, reads as an ended session', async () => {
    const { files, calls } = memoryFiles()
    const old = { format: 1, host: 'omp', agent: 'omp', sessionId: 'old', terminal: 't', writtenAt: 5, session: {} }
    files.set(`${HOME}/inbox/sessions/omp-old.json`, JSON.stringify(old))
    const [read] = await sharedSessions(calls, HOME)
    expect(read?.pid).toBeUndefined()
    expect(read?.session.ledger.items).toEqual([])
  })
})

describe('sweepShared', () => {
  const pressAt = (id: string, pressedAt: number) =>
    JSON.stringify({ format: 1, id, pressedAt, press: { action: 'done', id: 'i1' }, holds: NO_HOLDS })

  test('removes sessions ended over 7 days ago with their old presses, and keeps running and recent ones', async () => {
    const { files, calls } = memoryFiles()
    const now = 100 * DAY
    publish(files, 'old', session([]), { writtenAt: now - ENDED_KEPT_MS - 1 })
    publish(files, 'recent', session([]), { writtenAt: now - DAY })
    publish(files, 'running', session([]), { writtenAt: now - 30 * DAY, pid: 7 })
    files.set(`${HOME}/inbox/presses/omp-old/p.json`, pressAt('p', now - 30 * DAY))
    expect(await sweepShared(calls, HOME, alive([7]), now)).toEqual(['omp-old'])
    expect([...files.keys()].sort()).toEqual([
      `${HOME}/inbox/sessions/omp-recent.json`,
      `${HOME}/inbox/sessions/omp-running.json`,
    ])
  })

  test('removes an ended session named by its id alone, as before names held the host, which no look lists', async () => {
    const { files, calls } = memoryFiles()
    const now = 100 * DAY
    const envelope = (id: string, writtenAt: number) =>
      herdrEnvelope({ host: 'codex', agent: 'Codex', sessionId: id, terminal: '', writtenAt }, session([]))
    files.set(`${HOME}/inbox/sessions/old.json`, JSON.stringify(envelope('old', now - ENDED_KEPT_MS - 1)))
    files.set(`${HOME}/inbox/sessions/recent.json`, JSON.stringify(envelope('recent', now - DAY)))
    files.set(`${HOME}/inbox/presses/old/p.json`, pressAt('p', now - 30 * DAY))
    expect(await sharedSessions(calls, HOME)).toEqual([])
    expect(await sweepShared(calls, HOME, alive([]), now)).toEqual(['old'])
    expect([...files.keys()]).toEqual([`${HOME}/inbox/sessions/recent.json`])
  })

  test('keeps a session a host takes up again while the sweep runs, with the press made for it since', async () => {
    const { files, calls } = memoryFiles()
    const now = 100 * DAY
    const path = `${HOME}/inbox/sessions/omp-old.json`
    const fresh = `${HOME}/inbox/presses/omp-old/fresh.json`
    publish(files, 'old', session([]), { writtenAt: now - ENDED_KEPT_MS - 1 })
    let reads = 0
    const racing = {
      ...calls,
      read: async (p: string) => {
        if (p === path && ++reads === 2) {
          publish(files, 'old', session([]), { writtenAt: now, pid: 9 })
          files.set(fresh, pressAt('fresh', now))
        }
        return calls.read(p)
      },
    }
    expect(await sweepShared(racing, HOME, alive([9]), now)).toEqual([])
    expect([...files.keys()].sort()).toEqual([fresh, path])
  })
})

describe('sendPress', () => {
  test('moves the press into the session press folder whole, under a name the drain reads', async () => {
    const { files, calls } = memoryFiles()
    const press = {
      format: 1 as const,
      id: 'p1',
      pressedAt: 5,
      press: { action: 'done' as const, id: 'i1' },
      holds: NO_HOLDS,
    }
    await sendPress(calls, HOME, { host: 'codex', sessionId: 's2' }, press)
    expect([...files.keys()]).toEqual([`${HOME}/inbox/presses/codex-s2/p1.json`])
    expect(JSON.parse(files.get(`${HOME}/inbox/presses/codex-s2/p1.json`)!)).toEqual(press)
  })
})

describe('two hosts with one session id', () => {
  test('an omp session and a Codex session with the same id each publish, show, and apply only their own press', async () => {
    const { files, calls } = memoryFiles()
    const hosts = [
      { host: 'omp' as const, agent: 'omp', pid: 1, item: 'q-omp' },
      { host: 'codex' as const, agent: 'Codex', pid: 2, item: 'q-codex' },
    ]
    for (const h of hosts) {
      const source = { host: h.host, agent: h.agent, sessionId: 's1', terminal: '', writtenAt: 1000, pid: h.pid }
      await publishSession(calls, sharedHomeOf(HOME, h.host), source, session([question(h.item, '?')]), () => {})
    }
    const read = await sharedSessions(calls, HOME)
    expect(read.map(e => `${e.host} ${e.sessionId}`).sort()).toEqual(['codex s1', 'omp s1'])
    const fromOmp = othersTab({
      envelopes: read,
      thisSession: { host: 'omp', sessionId: 's1' },
      isAlive: alive([1, 2]),
      now: 2000,
      settleWindowMs: 1000,
      presses: [],
    })
    expect(fromOmp.running.flatMap(g => g.rows.map(r => r.id))).toEqual(['codex:s1/q-codex'])

    for (const h of hosts) {
      const press = { action: 'answer' as const, id: h.item, option: 'Yes' }
      await sendPress(
        calls,
        HOME,
        { host: h.host, sessionId: 's1' },
        {
          format: 1,
          id: `p-${h.host}`,
          pressedAt: 5,
          press,
          holds: NO_HOLDS,
        },
      )
    }
    for (const h of hosts) {
      const applied: HerdrFile[] = []
      const home = sharedHomeOf(HOME, h.host)
      const drain = pressDrainer(
        calls,
        id => isPublishedHere(calls.read, home, id, { host: h.host, pid: h.pid }),
        async (_id, file) => {
          applied.push(file)
          return true
        },
        () => {},
      )
      await drain(home, 's1')
      expect(applied.map(f => f.id)).toEqual([`p-${h.host}`])
    }
    expect([...files.keys()].filter(p => p.includes('/presses/'))).toEqual([])
  })
})

describe('otherSessions', () => {
  test('groups other running sessions items, newest first, leaving out this session, ended ones and empty ones', async () => {
    const { files, calls } = memoryFiles()
    publish(files, 'this', session([question('q0', 'Mine?')]), { pid: 1, writtenAt: 9000 })
    publish(files, 'older', session([question('q1', 'Older?')], { folder: '/w/api', branch: null }), {
      pid: 2,
      writtenAt: 2000,
    })
    publish(files, 'newer', session([question('q2', 'Newer?')], { folder: '/w/web', branch: 'main' }), {
      pid: 3,
      writtenAt: 3000,
    })
    publish(files, 'ended', session([question('q3', 'Ended?')]), { writtenAt: 4000 })
    publish(files, 'empty', session([]), { pid: 4, writtenAt: 5000 })
    const thisSession = { host: 'omp' as const, sessionId: 'this' }
    const groups = otherSessions(await sharedSessions(calls, HOME), thisSession, alive([1, 2, 3, 4]), 10_000, 1000)
    expect(groups.map(g => [g.sessionId, g.label, g.questions.map(q => q.ask)])).toEqual([
      ['newer', 'web · main', ['Newer?']],
      ['older', 'api', ['Older?']],
    ])
    expect(openCount(groups)).toBe(2)
  })
})

describe('labels', () => {
  test('name the folder, branch and Status title a session has, and the agent when it has none', () => {
    const source: EnvelopeSource = { host: 'omp', agent: 'omp', sessionId: 'a', terminal: '', writtenAt: 1 }
    const placed = herdrEnvelope(source, session([], { folder: '/w/inbox', branch: 'tern-inbox' }, 'Inbox plugin'))
    const titled = herdrEnvelope(source, session([], null, 'Inbox plugin'))
    expect(sessionLabel(placed)).toBe('inbox · tern-inbox · Inbox plugin')
    expect(placeLabel(placed)).toBe('inbox · tern-inbox')
    expect(placeLabel(titled)).toBe('Inbox plugin')
    expect(sessionLabel(herdrEnvelope(source, session([])))).toBe('omp session')
  })
})
