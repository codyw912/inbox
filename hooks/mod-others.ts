import type { UiPressArgument } from 'claude-code'
import type { LocalResult } from '../types'
import { steppedIndex } from './action-plan'
import { envelopeIn, isSameSession, sendPress, sharedFileSession, sharedSessions } from './all-sessions'
import type { HerdrEnvelope } from './herdr'
import { placeOf, privateFiles } from './mod-shared'
import type { SharedCalls } from './mod-shared'
import { openSessionElsewhere } from './others-open'
import { failOthers, openSessionResult, pressOthers, settleOthers } from './others-presses'
import type { OthersPress } from './others-presses'
import { othersTab } from './others-tab'
import type { OthersRow, OthersTab } from './others-tab'
import { actionId, pressText } from './press-labels'
import type { Effect } from './press-reducer'
import type { RowPress } from './presses'
import { SETTLED_MS } from './timing'
import { publishedSessionsFolder } from './publish-home'

/**
 * The mod's Others tab: the other sessions in the shared inbox, read with the engine's `fs`, the presses made on their
 * rows, and the tab's cursor and folds. The engine has no call that watches a folder, so the sessions folder is listed
 * every `OTHERS_POLL_MS`, and only the files whose time changed are read again. A reload resets all of it.
 */

/** How often the other sessions are read again, as omp's panel does without its watcher. */
const OTHERS_POLL_MS = 10_000
const PS_TIMEOUT_MS = 5_000

/** The key the ended sessions' fold draws under, which a desktop click comes back with. */
export const OTHERS_ENDED_FOLD = 'others-ended'

const others = {
  /** The shared inbox's home, once this process publishes there. Null keeps the tab hidden. */
  home: null as string | null,
  /** Each session file read, by name, with its time when read and what it held. */
  known: new Map<string, { changedAt: number; envelope: HerdrEnvelope | null }>(),
  /** The pids `ps` lists among the sessions' pids, or null when `ps` could not tell, which counts every one alive. */
  live: null as ReadonlySet<number> | null,
  pending: [] as OthersPress[],
  opened: {} as Record<string, LocalResult>,
  lastPressedAt: 0,
  /** The tab as last drawn, which the presses on it act on. */
  drawn: null as OthersTab | null,
  cursor: { id: null as string | null, index: 0 },
  collapsed: new Set<string>(),
  isEndedOpen: false,
}

/** Whether the mod shows the Others tab: this process publishes to the shared inbox, as the host's gate says. */
export const isOthersOn = (): boolean => others.home !== null

const envelopes = () => [...others.known.values()].flatMap(k => (k.envelope ? [k.envelope] : []))

/** The pids among `pids` that `ps` lists, or null when `ps` could not run. */
async function livePids(calls: SharedCalls, pids: number[]): Promise<ReadonlySet<number> | null> {
  if (pids.length === 0) return new Set()
  const r = await calls.run(['ps', '-p', pids.join(','), '-o', 'pid='], { cwd: '/', timeoutMs: PS_TIMEOUT_MS })
  if (r.code !== 0 && r.code !== 1) return null

  return new Set(
    r.stdout
      .split('\n')
      .map(Number)
      .filter(pid => pid > 0),
  )
}

const pidsKey = (live: ReadonlySet<number> | null) => (live ? [...live].sort().join(',') : 'unknown')

/** Reads the session files changed since the last read, and says whether the tab may draw differently. */
async function readOnce(calls: SharedCalls, thisId: string): Promise<boolean> {
  const at = await placeOf(calls)
  if (!at) return false
  const isTurnedOn = others.home === null
  others.home = at.home
  const folder = publishedSessionsFolder(at.home)
  const me = { host: 'claude-code', sessionId: thisId } as const
  const files = (await calls.list(folder).catch(() => [])).filter(f => {
    const ref = f.kind === 'file' && sharedFileSession(f.name)
    return ref && !isSameSession(ref, me)
  })
  const gone = [...others.known.keys()].filter(name => !files.some(f => f.name === name))
  for (const name of gone) others.known.delete(name)
  const changed = files.filter(f => others.known.get(f.name)?.changedAt !== f.mtimeMs)
  const read = await sharedSessions({ list: async () => changed.map(f => f.name), read: calls.read }, at.home)
  for (const f of changed)
    others.known.set(f.name, {
      changedAt: f.mtimeMs,
      envelope: envelopeIn(read, f.name),
    })
  const all = envelopes()
  const live = await livePids(calls, [...new Set(all.flatMap(e => (e.pid === undefined ? [] : [e.pid])))])
  const isLiveChanged = pidsKey(live) !== pidsKey(others.live)
  others.live = live
  // A pending press's feedback changes with time, as when it waited too long, so a read redraws while one is out.
  const hadPresses = others.pending.length > 0
  others.pending = settleOthers(others.pending, all, await calls.now())

  return isTurnedOn || gone.length > 0 || changed.length > 0 || isLiveChanged || hadPresses
}

/**
 * The engine calls the Others tab makes, which only register.tsx may reach. `clearField` closes row `id`'s field and
 * drops its draft, as a sent reply does. `copy` returns why the copy failed, or null.
 */
export type OthersEngine = {
  calls: () => SharedCalls
  redraw: () => Promise<unknown>
  clearField: (id: string) => Promise<unknown>
  copy: (effect: Extract<Effect, { kind: 'copy' }>, surface: UiPressArgument['surface']) => Promise<string | null>
  later: (ms: number, run: () => unknown) => void
}

/**
 * Follows the shared inbox's other sessions: reads them at once and every `OTHERS_POLL_MS`, and redraws when what the
 * tab draws may have changed. `thisId` is the conversation this process shows, which the tab leaves out. Returns how to
 * stop.
 */
export function followOthers(engine: OthersEngine, thisId: () => string): () => void {
  const calls = engine.calls()
  let isStopped = false
  let reading: Promise<void> | null = null
  const wake = () => {
    if (reading || isStopped) return
    reading = readOnce(calls, thisId())
      .then(isChanged => {
        if (isChanged && !isStopped) void engine.redraw()
      })
      .catch(err => calls.log(`inbox: could not read the shared inbox: ${err instanceof Error ? err.message : err}`))
      .finally(() => {
        reading = null
      })
  }
  const timer = calls.every(OTHERS_POLL_MS, wake)
  wake()

  return () => {
    isStopped = true
    timer.cancel()
  }
}

/** A press on another session's row in the Others tab, sent to that session. */
export async function pressOthersRow(engine: OthersEngine, row: OthersRow, p: RowPress) {
  if (p.action === 'type') await engine.clearField(p.id)
  const calls = engine.calls()
  await sendOthersPress(calls, row, p, await calls.now())
  await engine.redraw()
}

/** Open session on an ended session's row: copies the command that opens it, with its result on the row. */
export async function openOthersSession(engine: OthersEngine, id: string, surface: UiPressArgument['surface']) {
  const text = openSessionText(id)
  const at = await engine.calls().now()
  const effect = { is: 'copy' as const, text: text ?? '' }
  noteOpened(id, openSessionResult(effect, at), at)
  await engine.redraw()
  const name = 'the command that opens it'
  const error =
    text === null ? 'no command opens it' : await engine.copy({ kind: 'copy', text, name, isCommand: true }, surface)
  noteOpened(id, openSessionResult(effect, at, error), at)
  await engine.redraw()
  engine.later(SETTLED_MS, () => (noteOpened(id, null, at), engine.redraw()))
}

const isAlive = (pid: number) => others.live === null || others.live.has(pid)

/** The Others tab as it draws now, for the conversation `thisId`. The pane's draw keeps it for the presses on it. */
export function othersNow(thisId: string, now: number, isDrawn = false): OthersTab {
  const presses = others.pending
  const tab = othersTab({
    envelopes: envelopes(),
    thisSession: { host: 'claude-code', sessionId: thisId },
    isAlive,
    now,
    settleWindowMs: SETTLED_MS,
    presses,
    opened: others.opened,
  })
  if (isDrawn) others.drawn = tab

  return tab
}

/** The rows the tab draws, in order: the running sessions', then the ended ones' while their fold is open. */
export function othersRows(tab: OthersTab): OthersRow[] {
  const groups = [...tab.running, ...(tab.ended && others.isEndedOpen ? tab.ended.groups : [])]

  return groups.flatMap(g => g.rows)
}

/** The row of the drawn Others tab with id `id`, or null for this session's own rows. */
export function othersRowOf(id: string): OthersRow | null {
  const tab = others.drawn
  if (!tab) return null

  return [...tab.running, ...(tab.ended?.groups ?? [])].flatMap(g => g.rows).find(r => r.id === id) ?? null
}

/**
 * Sends `p`, pressed on the Others row `row`, to the session that owns it, as a press file in its folder of the shared
 * inbox, written open to its owner only. Its row reads "Sending…" from the next draw. A second press of a button
 * whose press is still out sends nothing. A failed write goes to the log, and the row reads that it was not sent, with
 * why, and its button can be pressed again.
 */
async function sendOthersPress(calls: SharedCalls, row: OthersRow, p: RowPress, now: number): Promise<void> {
  const home = others.home
  if (!home) return
  const shown = row.row.actions.find(a => actionId(a.press) === actionId(p))
  const action = { press: p, label: shown?.label ?? pressText(p), kind: shown?.kind ?? ('talk' as const) }
  const pressedAt = Math.max(now, others.lastPressedAt + 1)
  others.lastPressedAt = pressedAt
  const pressId = `${pressedAt.toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const pressed = pressOthers(others.pending, row, action, pressedAt, pressId)
  if (!pressed) return
  others.pending = pressed.pending
  await sendPress(privateFiles(calls, home), home, row, pressed.file).catch((err: unknown) => {
    const why = err instanceof Error ? err.message : String(err)
    others.pending = failOthers(others.pending, pressId, why, now)
    calls.log(`inbox: could not send a press to ${row.host} ${row.sessionId}: ${why}`)
  })
}

/** The command Open session copies for the Others row `id`, run in its session's folder, or null when none opens it. */
function openSessionText(id: string): string | null {
  const row = othersRowOf(id)
  const envelope = row && envelopes().find(e => isSameSession(e, row))
  const effect = envelope ? openSessionElsewhere(envelope) : null

  return effect?.is === 'copy' ? effect.text : null
}

/** Shows `result` on the Others row `id`, or with null clears the result shown since `at`. */
function noteOpened(id: string, result: LocalResult | null, at: number) {
  if (result) others.opened = { ...others.opened, [id]: result }
  else if (others.opened[id]?.at === at) {
    const { [id]: _done, ...rest } = others.opened
    others.opened = rest
  }
}

/** The cursor's place among `ids`: its row while drawn, else the place it had, else the first row. */
export function othersAt(ids: readonly string[]): number {
  const { id, index } = others.cursor
  const at = id === null ? -1 : ids.indexOf(id)
  if (at >= 0) return at

  return ids.length === 0 ? -1 : Math.min(index, ids.length - 1)
}

export const othersCollapsed = (): ReadonlySet<string> => others.collapsed

/** j and k on the Others tab. */
export function moveOthers(ids: readonly string[], step: number) {
  const to = steppedIndex(othersAt(ids), step, ids.length)
  others.cursor = { id: ids[to] ?? null, index: Math.max(0, to) }
}

/** A click on an Others row's title, or with `id` null the collapse key: it opens a row, and folds or opens the open one. */
export function pressOthersTitle(ids: readonly string[], id: string | null) {
  const at = othersAt(ids)
  const target = id ?? ids[at] ?? null
  if (target === null) return
  if (ids.indexOf(target) !== at) {
    others.cursor = { id: target, index: ids.indexOf(target) }
    others.collapsed.delete(target)
  } else if (!others.collapsed.delete(target)) others.collapsed.add(target)
}

export const isEndedOpen = (): boolean => others.isEndedOpen

export function setEndedOpen(isOpen: boolean) {
  others.isEndedOpen = isOpen
}

/** Sets the ended sessions' fold when `key` is its key. False for any other fold. */
export function foldOthers(key: string, isUnfolded: unknown): boolean {
  if (key !== OTHERS_ENDED_FOLD || typeof isUnfolded !== 'boolean') return false
  setEndedOpen(isUnfolded)

  return true
}

/** A desktop click on an Others row's title, on the tab as last drawn. False for this session's own rows. */
export function clickOthersTitle(id: string): boolean {
  if (!others.drawn || !othersRowOf(id)) return false
  pressOthersTitle(
    othersRows(others.drawn).map(r => r.id),
    id,
  )

  return true
}
