import { createInterface } from 'node:readline'

import { startPane } from './app'
import type { Pane } from './app'
import type { TextEdit } from './field'
import { followSessions, isAlive, privateFiles } from './files'
import type { OpenRequest, Opened } from './inbox'
import type { PaneScreen } from './screen'
import { FOLD_ID, SELECT_ACT, ternView } from './tern-view'

/**
 * The `--tern` mode: the all-sessions inbox behind the plugin's Tern block. It writes JSON lines to stdout: `{view,
 * waiting}` with each new screen as Tern's nodes, `{open}` asking the block to open a session, and `{quit}`. It reads the
 * block's events as JSON lines on stdin, and ends when stdin does.
 */

/** A key as Tern's block reports it. */
type TernKey = { name: string; text?: string; ctrl?: boolean; alt?: boolean; shift?: boolean; meta?: boolean }

/** An event the block forwards: a key, a click, a fold, an editor's edit or focus, a resize, or Open session's result. */
export type TernEvent =
  | { ev: 'key'; key: TernKey }
  | { ev: 'action'; act?: string }
  | { ev: 'toggle'; id?: string; collapsed?: boolean }
  | ({ ev: 'edit'; id?: string } & TextEdit)
  | { ev: 'focus'; id?: string }
  | { ev: 'resize' }
  | { ev: 'opened'; id: string; how: 'copied' | 'focused' | 'failed'; error?: string }

/**
 * Feeds one block event to the pane. Keys go through the one key handler, with Cmd held left to Tern. A click presses
 * its row's button, or sends or cancels the reply field as Enter and Esc do. A toggle of the ended sessions' section
 * opens or shuts the fold, and an editor's edit changes the reply field. Focus and resize change nothing the screen shows.
 */
export function ternEvent(pane: Pane, screen: PaneScreen, ev: TernEvent): void {
  switch (ev.ev) {
    case 'key': {
      const { name, text, ctrl, alt, shift, meta } = ev.key
      if (!meta) pane.key({ name, ...(text !== undefined && { text }), ctrl, alt, shift })
      return
    }
    case 'action': {
      const pressed = /^press:(\d+):(.+)$/.exec(ev.act ?? '')
      if (pressed) pane.press(pressed[2]!, Number(pressed[1]))
      else if (ev.act === 'send') pane.key({ name: 'enter' })
      else if (ev.act === 'cancel') pane.key({ name: 'escape' })
      else if (ev.act?.startsWith('more:')) pane.toggleWhy(ev.act.slice('more:'.length))
      else if (ev.act?.startsWith(SELECT_ACT)) pane.select(ev.act.slice(SELECT_ACT.length))
      return
    }
    case 'toggle': {
      if (!ev.id?.endsWith(FOLD_ID)) return
      const fold = screen.lines.find(l => l.is === 'fold')
      pane.fold(typeof ev.collapsed === 'boolean' ? !ev.collapsed : fold?.is === 'fold' && !fold.isOpen)
      return
    }
    case 'edit':
      pane.edit(ev)
      return
    case 'resize':
      pane.redraw()
  }
}

/** Runs the `--tern` mode for the shared inbox at `home` until stdin ends. */
export function runTern(home: string): void {
  const write = (message: object) => process.stdout.write(`${JSON.stringify(message)}\n`)
  const opening = new Map<string, (how: Opened) => void>()
  let opens = 0
  let shown = ''
  let screen: PaneScreen | null = null
  const open = (request: OpenRequest) =>
    new Promise<Opened>(resolve => {
      const id = String(++opens)
      opening.set(id, resolve)
      write({ open: { id, ...request } })
    })
  const draw = (s: PaneScreen) => {
    screen = s
    const line = JSON.stringify({ view: ternView(s), waiting: s.count })
    if (line !== shown) process.stdout.write(`${line}\n`)
    shown = line
  }
  const pane = startPane(
    home,
    {
      files: privateFiles(home),
      isAlive,
      open,
      now: Date.now,
      random: Math.random,
      follow: show => followSessions(home, show),
    },
    { draw, quit: () => write({ quit: true }) },
  )
  const lines = createInterface({ input: process.stdin })
  lines.on('line', line => {
    let ev: TernEvent
    try {
      ev = JSON.parse(line) as TernEvent
    } catch {
      return
    }
    if (ev.ev === 'opened') {
      opening.get(ev.id)?.(ev.how === 'failed' ? { error: ev.error ?? 'it failed' } : ev.how)
      opening.delete(ev.id)
    } else if (screen) ternEvent(pane, screen, ev)
  })
  lines.on('close', () => {
    pane.stop()
    process.exit(0)
  })
}
