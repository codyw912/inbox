import { steppedIndex } from '../../hooks/action-plan'
import { CLIENT_NAMES } from '../../hooks/client-names'
import type { OthersGroup, OthersTab } from '../../hooks/others-tab'
import { stepRow } from '../../hooks/row-motion'
import { PRESS_GUARD_MS } from '../../hooks/timing'
import type { TabView as View } from './core'
import { closingFolds, drawnRows, othersUnfolded, tabState } from './tab-state'
import type { Row } from './tab-state'
import { drawIn, reducedMotion, revealSelected } from './tab-motion'
import { stepLines } from './tab-line-steps'
import { othersRow } from './tab-others-rows'

/** A session in the Others tab as a draw draws it: its title line and its rows, with those still leaving. */
export type OthersSection = { id: string; title: string; host: string; rows: Row[] }

/** The Others tab as a draw draws it. `ended` is the fold's line and, while it is open or closing, its sections. */
export type DrawnOthers = {
  running: OthersSection[]
  ended: { title: string; hint: string; count: number; sections: OthersSection[] } | null
}

/** The ended sessions' fold, by its motion key after `closed-`, as `toggleFold` takes it. */
export const ENDED_FOLD = 'others-ended'

export const headMotion = (id: string) => `others-head-${id}`

/** The sessions whose rows the person can reach now: the running ones, then the ended ones while their fold is open. */
function reachable(t: OthersTab): OthersGroup[] {
  return [...t.running, ...(t.ended && othersUnfolded.has(ENDED_FOLD) ? t.ended.groups : [])]
}

/**
 * The open row's id among `ids`: the one the person opened, none once they closed it, none while it leaves, and once
 * it has gone the row that took its place. The first row until the person opens one.
 */
function openId(ids: string[]): string | null {
  const o = tabState.othersOpen
  if (!o) return ids[0] ?? null
  if (o.id === null || ids.includes(o.id)) return o.id
  if (drawnRows.has(o.id) || ids.length === 0) return null
  const index = Math.min(o.index, ids.length - 1)
  tabState.othersOpen = { id: ids[index]!, index, openedAt: 0 }

  return ids[index]!
}

/** Opens row `id` at place `index` on the Others tab, or with `id` null closes the open row. */
function openOthers(id: string | null, index: number) {
  tabState.othersOpen = { id, index, openedAt: id === null ? 0 : Date.now() }
  if (tabState.typing !== id) tabState.typing = null
  drawIn(PRESS_GUARD_MS)
  tabState.draw()
}

/**
 * Steps the sessions `groups` through the row states, as `stepLists` does for rows: each session's title line and
 * each row grows in when the view brings it after the last draw, and leaves from its place when the view drops it.
 * `wasShown` says the last draw drew these sessions, so a fold that opens draws them at rest while it grows.
 */
function stepSections(
  groups: OthersGroup[],
  last: OthersSection[],
  wasShown: boolean,
  open: string | null,
  v: View,
  changed: Set<string>,
  kept: Set<string>,
): OthersSection[] {
  const now = Date.now()
  const listed = new Set(groups.map(g => g.id))
  const sections: OthersSection[] = groups.map(g => ({
    id: g.id,
    title: g.label,
    host: CLIENT_NAMES[g.host],
    rows: g.rows.map(o => othersRow(o, v.at)),
  }))
  for (const [n, s] of last.entries())
    if (!listed.has(s.id) && drawnRows.has(headMotion(s.id))) sections.splice(Math.min(n, sections.length), 0, s)

  return sections.flatMap(s => {
    const before = last.find(x => x.id === s.id)
    const isListed = listed.has(s.id)
    const rows = isListed ? [...s.rows] : []
    const rowIds = new Set(rows.map(r => r.id))
    for (const [n, r] of (before?.rows ?? []).entries())
      if (!rowIds.has(r.id) && drawnRows.has(r.id)) rows.splice(Math.min(n, rows.length), 0, r)
    const drawn = rows.filter(r => {
      const track = stepRow(
        drawnRows.get(r.id)?.track,
        !rowIds.has(r.id) ? 'gone' : r.id === open ? 'open' : 'closed',
        now,
        wasShown && !before?.rows.some(x => x.id === r.id),
        reducedMotion.matches,
      )
      if (!track) return false
      if (track !== drawnRows.get(r.id)?.track) changed.add(r.id)
      drawnRows.set(r.id, { track })
      kept.add(r.id)
      return true
    })
    const lastHead = !wasShown ? undefined : before ? [{ id: s.id }] : []
    const head = stepLines(isListed ? [{ id: s.id }] : [], lastHead, headMotion, now, changed, kept)

    return head.length > 0 || drawn.length > 0 ? [{ ...s, rows: drawn }] : []
  })
}

/** The Others tab's sessions and rows for this draw, with the motion state of each. */
export function stepOthers(v: View, changed: Set<string>, kept: Set<string>): DrawnOthers {
  const t = v.others ?? { running: [], ended: null, count: 0 }
  const last = tabState.lastOthers
  const open = openId(reachable(t).flatMap(g => g.rows.map(r => r.id)))
  const running = stepSections(t.running, last?.running ?? [], last !== null, open, v, changed, kept)
  const isEndedShown = othersUnfolded.has(ENDED_FOLD) || closingFolds.has(ENDED_FOLD)
  const wasEndedShown = (last?.ended?.sections.length ?? 0) > 0
  const sections = isEndedShown
    ? stepSections(t.ended?.groups ?? [], last?.ended?.sections ?? [], wasEndedShown, open, v, changed, kept)
    : []
  const fold = stepLines(
    t.ended ? [{ id: ENDED_FOLD }] : [],
    last ? (last.ended ? [{ id: ENDED_FOLD }] : []) : undefined,
    id => `end-${id}`,
    Date.now(),
    changed,
    kept,
  )
  const ended = t.ended ?? last?.ended ?? null

  return {
    running,
    ended: fold.length > 0 && ended ? { title: ended.title, hint: ended.hint, count: ended.count, sections } : null,
  }
}

/** The Others tab's rows in key order, as built for this view. */
function reachableRows(v: View): Row[] {
  return v.others ? reachable(v.others).flatMap(g => g.rows.map(o => othersRow(o, v.at))) : []
}

/** A click on an Others row's title: it opens a closed row, and closes the open one. */
export function pressOthersTitle(id: string) {
  const v = tabState.view
  if (!v) return
  const ids = reachableRows(v).map(r => r.id)
  const index = Math.max(0, ids.indexOf(id))
  openOthers(openId(ids) === id ? null : id, index)
}

/**
 * A key on the Others tab: j, k and the arrows open the next or the previous row, and a button's key presses it on
 * the open row. Whether the key did something.
 */
export function othersKey(key: string): boolean {
  const v = tabState.view
  if (!v) return false
  const rows = reachableRows(v)
  const at = rows.findIndex(r => r.id === openId(rows.map(x => x.id)))
  const move = key === 'j' || key === 'ArrowDown' ? 1 : key === 'k' || key === 'ArrowUp' ? -1 : 0
  if (move !== 0) {
    const index = steppedIndex(at, move, rows.length)
    const row = rows[index]
    if (row) {
      openOthers(row.id, index)
      revealSelected()
    }
    return true
  }
  const row = rows[at]
  if (!row || (row.typing && tabState.typing === row.id)) return false
  const k = [...row.keys, ...row.more].find(x => x.hotkey === key)
  if (k && !k.isOut) k.run()

  return k !== undefined
}
