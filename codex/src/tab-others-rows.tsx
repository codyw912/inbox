import { ledgerActions } from './row-actions'
import { replyHint, ROW_COPY, shortAgo } from '../../hooks/rows'
import type { RowView } from '../../hooks/rows'
import { OPEN_SESSION, openSessionResult } from '../../hooks/others-presses'
import type { OthersRow } from '../../hooks/others-tab'
import { actionId } from '../../hooks/press-labels'
import type { RowPress } from '../../hooks/presses'
import type { Feedback } from '../../hooks/feedback'
import { PRESS_TIMEOUT_MS } from '../../hooks/session-view'
import type { OthersTabPress, PressReply } from './server'
import { tabState, drafts, optionsShown, sending, errors, copies } from './tab-state'
import type { Key, Row } from './tab-state'
import { callTool } from './tab-host'
import { applyView, holds } from './tab-read'
import { startTyping, discardReply, lastPressKey } from './tab-press'
import { askTree } from './tab-ask-tree'
import { resultHandle, inlineHtml } from './tab-parts'

/** What the Others tab asks of the server for a row: one of its buttons, or Open session with the command to copy. */
type OthersAsk = { press: RowPress } | { copy: string }

const OPEN_COMMAND = 'the command that opens it'

/**
 * Sends a press on an Others row to the server, which writes it to the row's session. The row draws "Sending…" with
 * the button out until the answer's view, which carries the press's own feedback. Open session copies its command
 * first, and tells the server whether that worked, which its result then says.
 */
async function actOthers(rowId: string, ask: OthersAsk, pending: Feedback | null) {
  if (tabState.isDisposed) return
  const generation = tabState.viewGeneration
  const seq = ++tabState.requested
  const isLatest = () => sending.get(rowId)?.seq === seq
  sending.set(rowId, {
    seq,
    since: Date.now(),
    pending,
    action: 'press' in ask ? (ask.press.action === 'type' ? null : actionId(ask.press)) : 'open-session',
    lastBefore: lastPressKey(tabState.view, rowId),
  })
  errors.delete(rowId)
  copies.delete(rowId)
  tabState.draw()
  tabState.activePresses++
  try {
    let press: OthersTabPress = { action: 'others', row: rowId }
    if ('press' in ask) press = { ...press, press: ask.press }
    else {
      const copyError = await navigator.clipboard.writeText(ask.copy).then(
        () => null,
        () => 'this tab has no clipboard access',
      )
      // The tab's frame may not get the clipboard, so the command shows for a manual copy.
      if (copyError) copies.set(rowId, { name: OPEN_COMMAND, text: ask.copy })
      press = { ...press, copyError }
    }
    const r = await callTool<PressReply>(
      'inbox_press',
      { press, thread: tabState.view?.thread, ...holds() },
      PRESS_TIMEOUT_MS,
    )
    if (tabState.isDisposed || generation !== tabState.viewGeneration || !isLatest()) return
    applyView(r.view, ++tabState.requested)
    if (r.error) errors.set(rowId, r.error)
    else if ('press' in ask && ask.press.action === 'type') drafts.delete(rowId)
  } catch {
    if (tabState.isDisposed || generation !== tabState.viewGeneration || !isLatest()) return
    errors.set(rowId, 'Not confirmed: the inbox did not answer.')
  } finally {
    tabState.activePresses--
    if (isLatest()) {
      sending.delete(rowId)
      tabState.draw()
    }
  }
}

function findingBody(r: RowView) {
  return (
    <div>
      <p style={{ whiteSpace: 'pre-line' }}>{inlineHtml(r.detail ?? '')}</p>
      {r.finding?.path ? (
        <p>
          <span class="muted">{ROW_COPY.relevantFile}</span>
          <code title={r.finding.path}>{r.fileName}</code>
        </p>
      ) : null}
    </div>
  )
}

/**
 * An Others row as the tab draws it: the row its session's own view built, with the buttons of its plan in order, and
 * on an ended session's row Open session after them. Its presses go to its session.
 */
export function othersRow(o: OthersRow, now: number): Row {
  const r = o.row
  const id = o.id
  const { keys, more } = ledgerActions(r, optionsShown.has(id), sending.get(id)?.action ?? null, {
    press: p => void actOthers(id, { press: p }, null),
    reply: () => startTyping(id),
    discard: () => discardReply(id),
    showOptions: () => {
      optionsShown.add(id)
      tabState.draw()
    },
  })
  const effect = o.openSession
  const open: Key[] =
    effect?.is === 'copy'
      ? [
          {
            label: OPEN_SESSION.label,
            hotkey: OPEN_SESSION.hotkey,
            emphasis: 'normal',
            icon: 'open',
            isOut: sending.get(id)?.action === 'open-session',
            run: () =>
              void actOthers(id, { copy: effect.text }, { is: 'local', result: openSessionResult(effect, Date.now()) }),
          },
        ]
      : []

  return {
    id,
    view: r,
    ...resultHandle(r),
    ...(r.finding ? { kind: r.finding.kind, body: findingBody(r) } : askTree(r, optionsShown.has(id))),
    title: r.title,
    ...(r.holdsUpLine ? { holdsUp: r.holdsUpLine } : {}),
    age: r.at === null ? undefined : shortAgo(now - r.at),
    // After the last of its buttons, which are the follow-ups when the row has them.
    keys: more.length > 0 ? keys : [...keys, ...open],
    more: more.length > 0 ? [...more, ...open] : more,
    typing: {
      hint: replyHint(r, 'that session'),
      send: text => void actOthers(id, { press: { action: 'type', id: o.itemId, text } }, null),
    },
    feedback: r.feedback,
  }
}
