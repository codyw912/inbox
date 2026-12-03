import type { DecisionSession } from './decision-session'
import { summaryLine } from './decision-view'
import { fit } from './panel-text'
import { version } from '../package.json'

import { isPrPress } from '../../hooks/pr-press'
import type { PrPress } from '../../hooks/pr-press'
import { applyHerdrFile } from '../../hooks/herdr-app'
import type { HerdrFile } from '../../hooks/herdr-press-file'
import type { RowPress } from '../../hooks/presses'
import { lookEndedOn, withLook } from '../../hooks/session-status'
import type { ShownRows } from '../../hooks/status-children'
import { withHolds } from '../../hooks/session-presses'
import { sessionView } from '../../hooks/session-view'
import { press, wakeAfterSettle } from '../../hooks/host-press'
import type { PressOutcome } from '../../hooks/host-press'
import { NO_HOLDS } from '../../hooks/timing'
import { RESUME_TEXT } from '../../hooks/banners'
import type { Holds } from '../../hooks/timing'
import type { ShownTab } from '../../hooks/tabs'
import type { PanelSource, PanelStart } from './controller'
import { bandLines, type PanelScreen, type Style } from './panel'
import { readState } from './state'
import { sessionIdOf } from './host-context'
import { withCollapse } from '../../hooks/collapse'
import type { HostContext, OmpContext } from './host-context'
import type { SessionCalls } from './host-sessions'
import type { OmpHerdrAsk } from './host-herdr-ask'
import { othersPanel } from './host-others'

/** A command's context, which the panel opens from: it can switch omp to another session, for Open session. */
export type PanelContext = OmpContext & {
  switchSession(file: string): Promise<{ cancelled: boolean }>
}

/** What a panel needs from the host. */
export type Inbox = {
  screen(ctx: OmpContext, holds?: Holds): Promise<PanelScreen>
  /**
   * Marks the panel open, showing its first tab from `openedAt`, and runs what a freshly opened panel needs: Done
   * messages due, and a PR fetch when due.
   */
  openPanel(ctx: OmpContext, openedAt: number): Promise<void>
  /** Records the tab an open panel shows. A new tab saves `holds`, with the showing the panel started. */
  showTab(ctx: OmpContext, tab: ShownTab, holds: Holds): void
  /**
   * Marks the panel closed, then runs the switch Open session asked for. True when the switch failed, so the host
   * opens the panel again, on the row that now says why.
   */
  closePanel(ctx: OmpContext): Promise<boolean>
  /** Notes that the panel has the Status subject rows `ids` on screen now, for the look under way. */
  showRows(ctx: OmpContext, ids: string[]): void
  fetchPrsWhenDue(ctx: OmpContext, isTabShown: boolean): void
  /**
   * Asks Herdr about the running delegates at most each `HERDR_CHECK_MS`, so a delegate's row follows Herdr while the
   * session waits. The panel asks while it shows the Status.
   */
  checkDelegatesWhenDue(ctx: OmpContext): void
  /** Calls `listener` after the session's saved state changes. Returns how to stop. */
  onChange(ctx: OmpContext, listener: () => void): () => void
  /** Applies a press for the session. */
  press(ctx: OmpContext, p: RowPress | PrPress, holds: Holds): Promise<PressOutcome>
  /** Applies a file the Herdr look wrote: a press, whose opens and copies it may have run, or a look at the Status. */
  herdrFile(ctx: OmpContext, file: HerdrFile): Promise<void>
  /** Sends the message that resumes a stopped turn. Returns why it could not, or null. */
  resume(ctx: OmpContext): Promise<string | null>
  /** Saves the row `row` as collapsed or expanded. */
  collapse(ctx: OmpContext, row: string, isCollapsed: boolean): Promise<void>
}

export function panelCalls(context: HostContext, sessions: SessionCalls, herdrAsk: OmpHerdrAsk) {
  const { deps, dir, openPanels, prFetches, listeners, memory, sendToAgent, modelNameOf } = context
  const { change, hostFor, fetchPrsWhenDue, checkDelegatesWhenDue, wakeLater } = sessions
  /** When each Status subject row was last on screen in each session's look under way, by session id. */
  const shownRows = new Map<string, Map<string, number>>()
  /** The rows the session's look showed. The next look starts with none. */
  const takeShownRows = (id: string): ShownRows => {
    const rows = Object.fromEntries(shownRows.get(id) ?? [])
    shownRows.delete(id)
    return rows
  }
  const others = othersPanel(deps, deps.copy)
  /** The switch Open session asked for, by session id, which runs once that session's panel has closed. */
  const switches = new Map<string, () => Promise<boolean>>()
  /** Where the next panel of each session opens, after its switch failed. */
  const reopenOn = new Map<string, PanelStart>()

  const inbox: Inbox = {
    screen: async (ctx, holds = NO_HOLDS) => {
      const id = sessionIdOf(ctx)
      const s = await readState(dir, id)

      return {
        view: sessionView(s, deps.now(), deps.settleWindowMs, holds),
        modelName: modelNameOf(ctx),
        isGhMissing: memory.isGhMissing,
        herdrModFailure: memory.herdrModFailure,
        herdrAsk: memory.herdrAsk,
        isFetchingPrs: prFetches.isFetching(id),
        stop: s.stop,
        version,
        isNextBuild: deps.isNextBuild,
      }
    },
    openPanel: async (ctx, openedAt) => {
      const id = sessionIdOf(ctx)
      openPanels.set(id, 'needsYou')
      deps.background(change(id, s => ({ ...s, shownSince: openedAt })))
      await wakeAfterSettle(hostFor(ctx)).catch(() => undefined)
      fetchPrsWhenDue(ctx, false)
    },
    showTab: (ctx, tab, holds) => {
      const id = sessionIdOf(ctx)
      if (!openPanels.has(id)) return
      const isChanged = openPanels.get(id) !== tab
      openPanels.set(id, tab)
      const now = deps.now()
      if (isChanged) {
        const shown = takeShownRows(id)
        deps.background(change(id, s => withHolds(withLook(s, tab === 'overview', now, shown), holds)))
      }
      if (isChanged && tab === 'overview') checkDelegatesWhenDue(ctx)
      if (isChanged && tab === 'prs') fetchPrsWhenDue(ctx, true)
    },
    closePanel: ctx => {
      const id = sessionIdOf(ctx)
      openPanels.delete(id)
      const shown = takeShownRows(id)
      deps.background(change(id, s => ({ ...lookEndedOn(s, deps.now(), shown), shownSince: null })))
      const go = switches.get(id)
      switches.delete(id)
      return go ? go() : Promise.resolve(false)
    },
    showRows: (ctx, ids) => {
      const id = sessionIdOf(ctx)
      const rows = shownRows.get(id) ?? new Map<string, number>()
      const now = deps.now()
      for (const row of ids) rows.set(row, now)
      shownRows.set(id, rows)
      if (openPanels.get(id) === 'overview') deps.background(change(id, s => withLook(s, true, now, {})))
    },
    fetchPrsWhenDue,
    checkDelegatesWhenDue,
    onChange: (ctx, listener) => {
      const id = sessionIdOf(ctx)
      const set = listeners.get(id) ?? new Set()
      set.add(listener)
      listeners.set(id, set)

      return () => void set.delete(listener)
    },
    press: async (ctx, p, holds) => {
      const outcome = await press(hostFor(ctx), p, false, holds)
      if (outcome.wakesAfterSettle) wakeLater(ctx)

      return outcome
    },
    herdrFile: async (ctx, file) => {
      if ((await applyHerdrFile(hostFor(ctx), file)).wakesAfterSettle) wakeLater(ctx)
    },
    resume: ctx => sendToAgent(ctx, RESUME_TEXT),
    collapse: async (ctx, row, isCollapsed) => {
      await change(sessionIdOf(ctx), s => withCollapse(s, row, isCollapsed, deps.now()))
    },
  }

  const liveSource = (ctx: PanelContext): PanelSource => {
    /** Redraws the open panel. */
    let changed = () => {}
    const id = sessionIdOf(ctx)
    /** Where the panel opens: on the row whose switch failed, else where any panel opens. */
    const opensOn = reopenOn.get(id)
    reopenOn.delete(id)

    return {
      screen: async holds => {
        const screen = await inbox.screen(ctx, holds)
        const tab = others?.tab(sessionIdOf(ctx))

        return tab ? { ...screen, others: tab.others, isOthersMoving: tab.isMoving } : screen
      },
      press: async (p, holds) => {
        const sent = isPrPress(p) ? null : others?.press(sessionIdOf(ctx), p)
        if (sent) return { error: await sent, note: null, isUnconfirmed: false }
        const outcome = await inbox.press(ctx, p, holds)

        return { error: outcome.error, note: outcome.note, isUnconfirmed: outcome.isUnconfirmed }
      },
      opensOn,
      openSession: rowId => {
        const opening = others?.open(id, rowId, () => changed())
        if (!opening) return false
        // A failed switch shows on its row, as any Local press's result does, in the panel opened again on it.
        const failed = (why: string) => {
          opening.switched(why)
          reopenOn.set(id, { tab: 'others', selectedId: rowId, isEndedShown: true })
          return true
        }
        switches.set(id, () =>
          ctx.switchSession(opening.file).then(
            r => {
              if (r.cancelled) return failed('omp cancelled the switch')
              opening.switched(null)
              return false
            },
            (err: unknown) => failed(err instanceof Error ? err.message : String(err)),
          ),
        )
        return true
      },
      resume: async () => inbox.resume(ctx),
      answerHerdr: herdrAsk.answer,
      collapse: (id, isCollapsed) => inbox.collapse(ctx, id, isCollapsed),
      fetchPrsWhenDue: isTabShown => inbox.fetchPrsWhenDue(ctx, isTabShown),
      checkDelegatesWhenDue: () => inbox.checkDelegatesWhenDue(ctx),
      shown: (tab, holds) => inbox.showTab(ctx, tab, holds),
      showedRows: ids => inbox.showRows(ctx, ids),
      onChange: listener => {
        changed = listener
        const following = new AbortController()
        others?.follow(listener, following.signal)
        const stop = inbox.onChange(ctx, listener)

        return () => {
          following.abort()
          stop()
        }
      },
    }
  }

  return { inbox, liveSource }
}

export function bandWidget(
  ctx: OmpContext,
  inbox: Inbox,
  tui: { requestRender(): void },
  style: Style,
  now: () => number,
  review?: DecisionSession,
) {
  let screen: PanelScreen | null = null
  const refresh = () =>
    inbox
      .screen(ctx)
      .then(next => {
        screen = next
        tui.requestRender()
      })
      .catch(() => {
        if (screen && !screen.isReadFailed) {
          screen = { ...screen, isReadFailed: true }
          tui.requestRender()
        }
      })
  void refresh()
  const stop = inbox.onChange(ctx, () => void refresh())

  const unsubscribe = review?.subscribe(() => tui.requestRender())
  return {
    /**
     * The band's lines. Without `isSummaryDrawn`, the line for what waits is left to the caller. This session's
     * questions take the place of its count line; what waits only in other sessions goes above it.
     */
    render: (width: number, isSummaryDrawn = true) => {
      const band = screen ? bandLines(screen, width, now(), style, '/inbox full to open ') : []
      if (review?.open) return band.slice(1)
      if (!review?.isWaiting) return band
      const rest = review.questions.length > 0 ? band.slice(1) : band
      return isSummaryDrawn ? [fit(style.tone('accent', summaryLine(review, width)), width), ...rest] : rest
    },
    dispose() {
      stop()
      unsubscribe?.()
    },
  }
}
