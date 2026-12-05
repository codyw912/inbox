// Notes the dialogs a Codex turn opened, and words an inbox answer so that it answers the dialog its question copies.

import { noteDialog } from '../../hooks/dialogs'
import { messages } from '../../hooks/press-messages'
import type { DialogLink, Item, Session } from '../../types'
import type { Dialog } from './rollout-turns'

/**
 * The message the Codex app sends when the person answers a dialog question. The app counts the question answered
 * and closes the dialog only when a user message's whole text, trimmed, is this form and names the question's id.
 */
function dialogReply(link: DialogLink, answer: string): string {
  const questionItemId = JSON.stringify(['request_user_input_async', link.callId, link.index])

  return wrapped([{ questionItemId, question: link.question, answer }])
}

const REPLY_OPEN = '<send_user_message_question_reply>\n'
const REPLY_CLOSE = '\n</send_user_message_question_reply>'

const wrapped = (entries: unknown[]) => `${REPLY_OPEN}${JSON.stringify(entries)}${REPLY_CLOSE}`

/** The answers a dialog reply carries, or null for a message that is not one. */
function replyEntries(message: string): unknown[] | null {
  if (!message.startsWith(REPLY_OPEN) || !message.endsWith(REPLY_CLOSE)) return null
  const entries: unknown = JSON.parse(message.slice(REPLY_OPEN.length, -REPLY_CLOSE.length))

  return Array.isArray(entries) ? entries : null
}

/**
 * A batch's held answers as Codex sends them. The dialog answers go as one dialog reply that carries them all, since
 * the app reads a reply only as a message's whole text. The other answers go as one message beside it, a blank line
 * between each. The two go in the order of their first answer.
 */
export function joinAnswers(messages: string[]): { text: string; indexes: number[] }[] {
  const entries = messages.map(replyEntries)
  const dialog = messages.flatMap((_m, n) => (entries[n] ? [n] : []))
  const plain = messages.flatMap((_m, n) => (entries[n] ? [] : [n]))
  const parts = [
    ...(plain.length > 0 ? [{ text: plain.map(n => messages[n]!).join('\n\n'), indexes: plain }] : []),
    ...(dialog.length > 0 ? [{ text: wrapped(dialog.flatMap(n => entries[n]!)), indexes: dialog }] : []),
  ]

  return parts.sort((a, b) => a.indexes[0]! - b.indexes[0]!)
}

/** An answer to a question linked to an open dialog question goes in the dialog's form, which closes the dialog. */
export function answerMessage(item: Item, answer: string): string {
  return item.dialog ? dialogReply(item.dialog, answer) : messages.answer(item, answer)
}

/** Notes each dialog the agent opened. A dialog row with no call id cannot be answered, so it is left out. */
export function noteDialogs<S extends Session>(s: S, dialogs: Dialog[]): S {
  return dialogs.reduce((x, d) => (d.callId === null ? x : noteDialog(x, d.callId, d.questions)), s)
}
