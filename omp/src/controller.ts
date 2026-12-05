import { HERDR_CHECK_MS } from '../../hooks/herdr'
import { PR_POLL_MS } from '../../hooks/host-prs'
import { isPrPress, pressRowId } from '../../hooks/pr-press'
import type { PrPress } from '../../hooks/pr-press'
import { isPressConfirmed } from '../../hooks/press-reducer'
import type { RowPress } from '../../hooks/presses'
import { showsRunningMark } from '../../hooks/session-view'
import { showNewRows, titleTintEndsAt } from '../../hooks/arrivals'
import { READING_TEXT } from '../../hooks/banners'
import { timedChangeAt, RUNNING_FRAME_MS, withListInput } from '../../hooks/timing'
import type { Holds } from '../../hooks/timing'
import type { ShownTab } from '../../hooks/tabs'
import { INITIAL_UI, drawPanel, holdsOf, isAnimating, noticeFor, openingTab, tallestTabHeight } from './panel'
import type { PanelPress, PanelScreen, PanelUi, Style } from './panel'
import { afterHandOff, handleClick, handleKey, isLineWaiting, withTab } from './panel-keys'
import type { KeyResult } from './panel-keys'
import { describePanel } from './panel-native'
import type { NativePanel } from './panel-native'
import { followRows } from './panel-tabs'
import type { SeenRows } from './panel-tabs'

const ANIMATION_MS = 200

const collapsedAfter = (collapsed: string[], p: { id: string; isCollapsed: boolean }) =>
  p.isCollapsed ? [...collapsed.filter(id => id !== p.id), p.id] : collapsed.filter(id => id !== p.id)

/** What the panel needs from a session, so the live inbox and the demo can both supply it. */
export type PanelSource = {
  screen(holds: Holds): Promise<PanelScreen>
  press(
    p: RowPress | PrPress,
    holds: Holds,
  ): Promise<{ error: string | null; note: 'stale' | null; isUnconfirmed: boolean }>
  /** Sends the message that resumes a stopped turn. Returns why it could not, or null. */
  resume(): Promise<string | null>
  /** Answers the question before omp installs the inbox's Herdr mod. */
  answerHerdr?(isYes: boolean): Promise<void>
  /** Saves the row `id` as collapsed or expanded. */
  collapse(id: string, isCollapsed: boolean): Promise<void>
  fetchPrsWhenDue(isTabShown: boolean): void
  /** Asks Herdr about the running delegates, when a check is due. */
  checkDelegatesWhenDue(): void
  /**
   * Tells the session which tab the panel shows, for the inbox model's note on what the person sees, and what the
   * panel holds in place, from when it began showing that tab.
   */
  shown(tab: ShownTab, holds: Holds): void
  /** Tells the session which Status subject rows the panel has on screen now, for the look under way. */
  showedRows(ids: string[]): void
  /** Calls `listener` after the session's saved state changes. Returns how to stop. */
  onChange(listener: () => void): () => void
}

type PanelDeps = {
  source: PanelSource
  style: Style
  now(): number
  /**
   * When the person asked for the panel. It opens then on the first tab with something waiting, else the Status, so a
   * row the demo closes as it starts stays.
   */
  openedAt: number
  /** How long a pressed row shows its result before it settles. The panel waits this long before it closes itself. */
  settleWindowMs: number
  requestRender(): void
  /** Closes the panel. */
  close(): void
  timers: { every(fn: () => void, ms: number): unknown; stop(handle: unknown): void }
  /** The rows the terminal has, or undefined when the panel may grow. */
  height(): number | undefined
}

export type Panel = {
  render(width: number): string[]
  /**
   * The panel as Tern's own controls `width` cells wide, or null until the session is read. It reports as shown the
   * Status subjects that fit in the terminal's height, and none while the panel may grow.
   */
  describe(width: number): NativePanel | null
  /** `key` is the parsed key name and `text` the printable text the key types. */
  handleInput(key: string, text?: string): void
  /** Applies a click on a span the panel marked with `Style.click`, naming `target`. */
  click(target: string): void
  /** The text in the open field, a reply's or the goal's, or null while none is open. */
  draft(): string | null
  /** Puts `text` in the open field, as Tern's editor changed it. */
  edit(text: string): void
  start(): Promise<void>
  dispose(): void
}

/**
 * The open panel: the cached screen, the person's ui state, and the work a key starts. A redraw timer runs only while
 * something on the screen moves by itself. A panel that opens with asks waiting closes itself once the person's presses
 * in it answer the last one, after the settle window so the result shows, unless they turned to another tab or opened
 * a reply field since it opened.
 */
export function createPanel(deps: PanelDeps): Panel {
  const { source, style, timers } = deps
  let ui: PanelUi = { ...INITIAL_UI, closedSeen: new Map(), shownSince: deps.openedAt }
  let screen: PanelScreen | null = null
  let animation: unknown = null
  /** Redraws without reading the session again, since a running mark's frame needs only the clock. */
  let frames: unknown = null
  let timedChange: { at: number; timer: unknown } | null = null
  let version = 0
  let seen: SeenRows = {}
  let isOpening = true
  /**
   * The panel's height while it is open: its tallest tab's when it opens, and after that only taller, so the session
   * above it stays still as tabs switch and rows grow or close.
   */
  let heldHeight: number | null = null
  const stops: (() => void)[] = []
  /** Whether the panel still closes itself once the person's presses answer the last ask. */
  let isClosingWhenAnswered = false
  let answeredClose: unknown = null
  const stopAnsweredClose = () => {
    if (answeredClose !== null) timers.stop(answeredClose)
    answeredClose = null
  }
  const closeWhenAnswered = () => {
    stopAnsweredClose()
    if (!isClosingWhenAnswered || screen?.view.needsYou.count !== 0) return
    answeredClose = timers.every(() => {
      stopAnsweredClose()
      if (isClosingWhenAnswered && screen?.view.needsYou.count === 0) deps.close()
    }, deps.settleWindowMs)
  }

  const syncFrames = () => {
    const hasFrames =
      screen !== null &&
      (titleTintEndsAt(ui.newRows, screen.view, ui.closedSeen, deps.now()) !== null ||
        showsRunningMark(screen.view, ui.tab, ui.isHelpShown, kind => ui.unfolded.includes(kind)))
    if (hasFrames && frames === null) frames = timers.every(() => deps.requestRender(), RUNNING_FRAME_MS)
    if (!hasFrames && frames !== null) {
      timers.stop(frames)
      frames = null
    }
  }

  const syncAnimation = () => {
    const isMoving = screen !== null && isAnimating(screen, ui, deps.now())
    if (isMoving && animation === null) animation = timers.every(() => void refresh(), ANIMATION_MS)
    if (!isMoving && animation !== null) {
      timers.stop(animation)
      animation = null
    }
    syncFrames()
    const now = deps.now()
    const at = screen === null ? null : timedChangeAt(screen.view.lastActions, now)
    if (timedChange !== null && timedChange.at !== at) {
      timers.stop(timedChange.timer)
      timedChange = null
    }
    if (at !== null && timedChange === null)
      timedChange = { at, timer: timers.every(() => void refresh(), at - now + ANIMATION_MS) }
  }

  /** Draws the session's latest screen. `pressedId` names a row that waited before its press, so the selection may move on from it. */
  async function refresh(pressedId?: string): Promise<void> {
    const mine = ++version
    const next = await source.screen(holdsOf(ui)).catch(() => null)
    if (mine !== version) return
    if (next === null) {
      if (screen && !screen.isReadFailed) {
        screen = { ...screen, isReadFailed: true }
        deps.requestRender()
      }
      return
    }
    screen = next
    const shown = isOpening ? withTab(ui, openingTab(next), deps.openedAt) : ui
    if (isOpening) isClosingWhenAnswered = next.view.needsYou.count > 0
    const followed = followRows(next, shown, seen, isOpening, deps.now())
    ui = pressedId === undefined ? followed.ui : afterHandOff(next, followed.ui, pressedId, deps.now())
    seen = followed.seen
    isOpening = false
    source.shown(ui.tab, holdsOf(ui))
    syncAnimation()
    deps.requestRender()
  }

  async function resume(): Promise<void> {
    const why = await source.resume().catch((err: unknown) => (err instanceof Error ? err.message : String(err)))
    if (why !== null && ui.resuming?.is === 'sending')
      ui = { ...ui, resuming: { stopAt: ui.resuming.stopAt, is: 'refused', why } }
    await refresh()
  }

  async function press(p: PanelPress): Promise<void> {
    if (p.action === 'resume') return resume()
    if (p.action === 'herdr-ask') return source.answerHerdr?.(p.isYes).then(() => refresh())
    if (p.action === 'all-options') return
    if (p.action === 'collapse') {
      if (screen) screen = { ...screen, view: { ...screen.view, collapsed: collapsedAfter(screen.view.collapsed, p) } }
      deps.requestRender()
      return source.collapse(p.id, p.isCollapsed).then(() => refresh())
    }
    if (p.action === 'collapse-all') {
      const collapsed = p.changes.reduce(collapsedAfter, screen?.view.collapsed ?? [])
      if (screen) screen = { ...screen, view: { ...screen.view, collapsed } }
      deps.requestRender()
      for (const c of p.changes) await source.collapse(c.id, c.isCollapsed)
      return refresh()
    }
    const rowId = pressRowId(p)
    const wasWaiting = screen !== null && isLineWaiting(screen, ui, rowId, deps.now())
    const sentDraft = !isPrPress(p) && p.action === 'type' ? ui.drafts[p.id] : undefined
    const outcome = await source.press(p, holdsOf(ui)).catch((err: unknown) => ({
      error: err instanceof Error ? err.message : String(err),
      note: null,
      isUnconfirmed: false,
    }))
    const now = deps.now()
    const isDraftUnedited = sentDraft !== undefined && ui.drafts[rowId] === sentDraft
    if (isPressConfirmed(outcome) && isDraftUnedited) {
      const { [rowId]: _sent, ...drafts } = ui.drafts
      ui = { ...ui, drafts }
    }
    const notice = noticeFor(outcome, now)
    if (notice) ui = { ...ui, notice }
    await refresh(wasWaiting ? rowId : undefined)
    closeWhenAnswered()
  }

  /** Takes what a key or click did: the panel's new state, and the press or close it asks for. */
  function apply(result: KeyResult) {
    ui = { ...result.ui, listInput: withListInput(ui.listInput, deps.now()) }
    if (ui.tab !== 'needsYou' || ui.typing !== null) {
      isClosingWhenAnswered = false
      stopAnsweredClose()
    }
    source.shown(ui.tab, holdsOf(ui))
    if (result.close) deps.close()
    if (result.press) void press(result.press)
    else void refresh()
    deps.requestRender()
  }

  /** The clock for a draw, once the shown tab's new rows count as seen. */
  function shownNow(): number {
    const now = deps.now()
    if (!ui.isHelpShown) ui = { ...ui, newRows: showNewRows(ui.newRows, ui.tab, now) }
    syncFrames()
    return now
  }

  /** Paints the panel at `width`, which holds its height and clamps the Status page's scroll. */
  function paint(shown: PanelScreen, width: number, now: number) {
    const maxHeight = deps.height()
    heldHeight ??= tallestTabHeight(shown, ui, width, now, style, maxHeight)
    const drawn = drawPanel(shown, ui, width, now, style, maxHeight, Math.min(heldHeight, maxHeight ?? Infinity))
    heldHeight = Math.max(heldHeight, drawn.lines.length)
    if (drawn.shownSubjects.length > 0) source.showedRows(drawn.shownSubjects)
    // A reveal waits for a draw that has its target, as after Remove, whose Undo and New buttons come with the next screen.
    ui = { ...ui, pageTop: drawn.pageTop, pageReveal: drawn.isRevealed ? null : ui.pageReveal }

    return drawn
  }

  return {
    render(width) {
      return screen === null ? [` ${READING_TEXT}`] : paint(screen, width, shownNow()).lines
    },
    describe(width) {
      if (screen === null) return null
      const height = deps.height()
      const view = describePanel(screen, ui, shownNow(), height === undefined ? null : { width, height })
      if (view.subjects.length > 0) source.showedRows(view.subjects)

      return view
    },
    draft() {
      return ui.typing === null ? null : (ui.drafts[ui.typing]?.text ?? '')
    },
    edit(text) {
      const id = ui.typing
      if (id === null) return
      const since = ui.drafts[id]?.since ?? deps.now()
      ui = { ...ui, drafts: { ...ui.drafts, [id]: { text, since } } }
      deps.requestRender()
    },
    handleInput(key, text) {
      if (screen !== null) apply(handleKey(screen, ui, key, deps.now(), text))
    },
    click(target) {
      if (screen !== null) apply(handleClick(screen, ui, target, deps.now()))
    },
    async start() {
      stops.push(source.onChange(() => void refresh()))
      const prs = timers.every(() => source.fetchPrsWhenDue(ui.tab === 'prs'), PR_POLL_MS)
      stops.push(() => timers.stop(prs))
      const delegates = timers.every(() => {
        if (ui.tab === 'overview') source.checkDelegatesWhenDue()
      }, HERDR_CHECK_MS)
      stops.push(() => timers.stop(delegates))
      await refresh()
    },
    dispose() {
      version++
      for (const stop of stops.splice(0)) stop()
      if (animation !== null) timers.stop(animation)
      animation = null
      if (frames !== null) timers.stop(frames)
      frames = null
      if (timedChange !== null) timers.stop(timedChange.timer)
      timedChange = null
      stopAnsweredClose()
    },
  }
}
