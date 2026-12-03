import { emptyTab } from '../../hooks/empty-tab'
import { DOT, waitingCount } from '../../hooks/rows'
import type { TabView as View } from './core'
import { Icon } from './row-actions'
import { closingFolds, drawnRows, othersUnfolded } from './tab-state'
import { toggleFold } from './tab-motion'
import { EmptyState, GroupTitle } from './tab-parts'
import { ListRow } from './tab-list'
import { ENDED_FOLD, headMotion, pressOthersTitle } from './tab-others-steps'
import type { DrawnOthers, OthersSection } from './tab-others-steps'

/** A session's title line, its label with its host, and its rows. */
function Section({ s, now }: { s: OthersSection; now: number }) {
  return (
    <section>
      <div data-motion={headMotion(s.id)}>
        <GroupTitle title={s.title} count={waitingCount(s.rows.map(r => r.view))} aside={s.host} />
      </div>
      {s.rows.length > 0 ? (
        <div class="list">
          {s.rows.map(r => (
            <div class="entry" key={r.id} data-motion={r.id}>
              <ListRow row={r} track={drawnRows.get(r.id)!.track} now={now} onSelect={() => pressOthersTitle(r.id)} />
            </div>
          ))}
        </div>
      ) : null}
    </section>
  )
}

/**
 * The Others tab: each other running session under its label, newest wait first, then the ended sessions in one fold,
 * closed until the person opens it.
 */
export function Others({ v, drawn, now }: { v: View; drawn: DrawnOthers; now: number }) {
  const { ended } = drawn
  const empty = emptyTab(v, { tab: 'others', drawn: drawn.running.length + (ended ? 1 : 0) })
  if (empty) return <EmptyState empty={empty} />
  const isOpen = othersUnfolded.has(ENDED_FOLD)

  return (
    <main class="others">
      {drawn.running.map(s => (
        <Section key={s.id} s={s} now={now} />
      ))}
      {ended ? (
        <>
          <div class="group-end" data-motion={`end-${ENDED_FOLD}`}>
            <div class="group-end-content">
              <button
                type="button"
                class="fold"
                data-fold={ENDED_FOLD}
                onClick={() => toggleFold(ENDED_FOLD, othersUnfolded)}
              >
                {ended.title}
                {DOT}
                {ended.count}
                <Icon name={isOpen ? 'down' : 'right'} />
              </button>
            </div>
          </div>
          {isOpen || closingFolds.has(ENDED_FOLD) ? (
            <div class="others-ended" data-motion={`closed-${ENDED_FOLD}`}>
              <div class="group-empty">{ended.hint}</div>
              {ended.sections.map(s => (
                <Section key={s.id} s={s} now={now} />
              ))}
            </div>
          ) : null}
        </>
      ) : null}
    </main>
  )
}
