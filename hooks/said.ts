import type { Item } from '../types'
import { keyWords } from './ask-match'
import { stem } from './status-limits'

/**
 * The agent's own words that asked an item: the passage of its reply that a look shows as the item's context when its
 * record gave none, so a question the inbox model caught from prose still says why it was asked.
 */

/** The most characters a passage keeps. */
const SAID_CHARS = 600
/** A paragraph this short, just before the passage, introduces it and stays with it. */
const LEAD_CHARS = 240
/** A passage must hold at least this many of the item's key words, and this share of the ask's. */
const MIN_SHARED = 2
const MIN_ASK_SHARE = 0.4

/** A line that opens or closes a fenced code block. */
const FENCE = /^[ \t]*```/

const CONTROL = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[@-_])|[\x00-\x08\x0b-\x1f\x7f-\x9f]/g

const keyStems = (text: string) => new Set([...keyWords(text)].map(stem))

/**
 * A markdown block as plain text: no escape sequences or control bytes, heading marks, quote marks, links, code ticks or
 * emphasis; bullets as "•".
 */
function plain(block: string): string {
  return block
    .replace(CONTROL, '')
    .split('\n')
    .map(line =>
      line
        .replace(/^\s{0,3}#{1,6}\s+/, '')
        .replace(/^\s*>\s?/, '')
        .replace(/^(\s*)[-*+]\s+/, '$1• ')
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/`([^`]*)`/g, '$1')
        .replace(/(\*\*|__)(.+?)\1/g, '$2')
        .replace(/(^|[^\p{L}\p{N}*_])[*_]([^*_\n]+?)[*_](?![\p{L}\p{N}])/gu, '$1$2')
        .trimEnd(),
    )
    .join('\n')
    .trim()
}

/** `text` cut at a word to `SAID_CHARS`, with an ellipsis where it was cut. */
function clipped(text: string): string {
  if (text.length <= SAID_CHARS) return text
  const cut = text.slice(0, SAID_CHARS - 1)

  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), SAID_CHARS / 2)).trimEnd()}…`
}

/** A paragraph or list of the reply, with any code blocks that follow it: `prose` as plain text, `text` with the code. */
type Block = { prose: string; text: string }

/**
 * `reply` as blocks. A code block joins the paragraph before it, which introduces it, as its lines with no fence, so
 * "run" keeps the command it names. Only `prose` counts toward a match, so code never decides which passage asks.
 */
function blocksOf(reply: string): Block[] {
  const out: Block[] = []
  let prose: string[] = []
  let code: string[] | null = null
  const endProse = () => {
    for (const b of prose
      .join('\n')
      .split(/\n\s*\n/)
      .map(plain))
      if (b !== '') out.push({ prose: b, text: b })
    prose = []
  }
  const endCode = (lines: string[]) => {
    const text = lines
      .map(l => l.replace(CONTROL, '').trimEnd())
      .join('\n')
      .replace(/^\n+|\n+$/g, '')
    const last = out.at(-1)
    if (text && last) last.text += `\n${text}`
  }
  for (const line of reply.split('\n')) {
    if (FENCE.test(line) && code) {
      endCode(code)
      code = null
    } else if (FENCE.test(line)) {
      endProse()
      code = []
    } else (code ?? prose).push(line)
  }
  endProse()
  if (code) endCode(code)

  return out
}

/**
 * The passage of `reply` that asks `item`: the paragraph or list holding the most of its ask's and options' key words,
 * with the short paragraph before it, as plain text with the code blocks that follow each. Null when no paragraph holds
 * enough of them.
 */
export function saidOf(reply: string, item: Pick<Item, 'ask' | 'options'>): string | null {
  const ask = keyStems(item.ask)
  const wanted = new Set([...ask, ...keyStems(item.options.join(' '))])
  const blocks = blocksOf(reply)
  let best = -1
  let bestShared = 0
  blocks.forEach((b, n) => {
    const has = keyStems(b.prose)
    const shared = [...wanted].filter(w => has.has(w)).length
    const askShare = ask.size === 0 ? 1 : [...ask].filter(w => has.has(w)).length / ask.size
    if (shared >= MIN_SHARED && askShare >= MIN_ASK_SHARE && shared > bestShared) {
      best = n
      bestShared = shared
    }
  })
  if (best < 0) return null
  const lead = blocks[best - 1]?.text
  const passage = lead && lead.length <= LEAD_CHARS ? `${lead}\n\n${blocks[best]!.text}` : blocks[best]!.text

  return clipped(passage)
}

/**
 * `items` with the agent's words on each item asked in turn `turn` that has neither words nor a record's context yet,
 * from `reply`, that turn's reply.
 */
export function withSaid(items: Item[], reply: string, turn: number): Item[] {
  return items.map(i => {
    if (i.turn !== turn || i.said !== undefined || i.context) return i
    const said = saidOf(reply, i)

    return said ? { ...i, said } : i
  })
}
