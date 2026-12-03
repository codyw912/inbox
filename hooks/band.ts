import type { Tab } from '../types'
import { MAYBE_STALE_TEXT, NOTHING_NEEDED_TEXT } from './banners'
import type { SessionView } from './session-view'
import { ROW_TABS, screenTabOf } from './tabs'

/**
 * Whether the asks and findings may be missing some: an update failed or is being retried, or the host could not
 * read the inbox's saved rows.
 */
export function isMaybeStale(view: Pick<SessionView, 'status'>, isReadFailed = false): boolean {
  return isReadFailed || view.status.error !== null || view.status.isRetrying
}

/** One count in the band: a row tab's, or Others', each under its tab's name. */
type BandCount<Id> = { id: Id; label: string; count: number }

/**
 * The band's counts: each row tab that has something waiting on the person, in tab order, then, when the host has the
 * shared inbox on and passes `others`, what waits in other running sessions under the Others tab's name.
 */
export function bandCounts(view: Pick<SessionView, Tab>): BandCount<Tab>[]
export function bandCounts(view: Pick<SessionView, Tab>, others: number): BandCount<Tab | 'others'>[]
export function bandCounts(view: Pick<SessionView, Tab>, others = 0): BandCount<Tab | 'others'>[] {
  const rows: BandCount<Tab | 'others'>[] = ROW_TABS.map(t => ({ id: t.id, label: t.label, count: view[t.id].count }))
  const fromOthers: BandCount<'others'> = { id: 'others', label: screenTabOf('others').label, count: others }

  return [...rows, fromOthers].filter(c => c.count > 0)
}

/** What the band reads when no tab has a count. */
export function noCountsText(view: Pick<SessionView, 'status'>, isReadFailed = false): string {
  return isMaybeStale(view, isReadFailed) ? MAYBE_STALE_TEXT : NOTHING_NEEDED_TEXT
}
