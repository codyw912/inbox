import { CLIENT_NAMES } from '../../hooks/client-names'
import { emptyTab } from '../../hooks/empty-tab'
import { foldGlyph } from '../../hooks/fold-chevron'
import { OPEN_SESSION } from '../../hooks/others-presses'
import type { OthersGroup } from '../../hooks/others-tab'
import { waitingCount } from '../../hooks/rows'
import { isRowTab } from '../../hooks/tabs'
import type { ShownTab } from '../../hooks/tabs'
import { blankLine, emptyEntries, lineOfRow } from './panel-lines'
import type { Button, Entry } from './panel-lines'
import type { PanelScreen, PanelUi } from './panel'

/** Whether `tab` lists rows the selection moves between: a row tab, or Others, whose rows are other sessions'. */
export const isListedTab = (tab: ShownTab) => isRowTab(tab) || tab === 'others'

/**
 * A session's group: its label and host, then its rows as the Asks and Finds tabs draw them, with their plan's
 * buttons. Each press carries the Others row's id, which the panel's source sends to the row's session. An ended
 * session's row adds Open session after its buttons.
 */
function groupEntries(g: OthersGroup, ui: PanelUi): Entry[] {
  const rows = g.rows.map((r): Entry => {
    const actions = r.row.actions.map(a => ({ ...a, press: { ...a.press, id: r.id } }))
    const line = lineOfRow({ ...r.row, actions }, ui.optionsShown.includes(r.id))
    const f = r.row.feedback
    const open: Button[] =
      r.openSession && line.settled === null
        ? [
            {
              label: OPEN_SESSION.label,
              key: OPEN_SESSION.hotkey,
              press: { action: 'open-session', id: r.id },
              isRecommended: false,
              isFollowUp: false,
              isOut: f?.is === 'local' && f.result.state === 'pending',
            },
          ]
        : []

    return { kind: 'row', line: { ...line, buttons: [...line.buttons, ...open] } }
  })
  const count = waitingCount(g.rows.map(r => r.row))

  return [{ kind: 'heading', text: g.label, count, aside: CLIENT_NAMES[g.host] }, ...rows]
}

/**
 * The Others tab: each other running session's group, newest wait first, then the ended sessions' fold, shut until
 * the person opens it. With none, the tab's empty state.
 */
export function othersEntries(screen: PanelScreen, ui: PanelUi): Entry[] {
  const { others } = screen
  if (!others) return []
  const { running, ended } = others
  const empty = emptyTab(screen.view, { tab: 'others', drawn: running.length + (ended ? 1 : 0) })
  if (empty) return emptyEntries(empty)
  const out = running.flatMap(g => groupEntries(g, ui))
  if (!ended) return out
  const fold: Entry = {
    kind: 'row',
    line: {
      ...blankLine('others ended'),
      title: `${ended.title} · ${ended.count} ${foldGlyph(ui.isEndedShown)}`,
      isDim: true,
      isOthersFold: true,
      isWaiting: false,
    },
  }
  if (!ui.isEndedShown) return [...out, fold]

  return [
    ...out,
    fold,
    { kind: 'note', text: ended.hint, indent: 3 },
    ...ended.groups.flatMap(g => groupEntries(g, ui)),
  ]
}
