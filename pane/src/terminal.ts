import { startPane } from './app'
import { copyText, followSessions, isAlive, privateFiles } from './files'
import { parseKeys } from './input'
import { paint } from './paint'
import type { PaneScreen } from './screen'
import { terminalBackground } from './theme'

/** The alternate screen with the cursor hidden and bracketed paste on, and the sequence that puts the terminal back. */
const ENTER = '\x1b[?1049h\x1b[?25l\x1b[?2004h'
const LEAVE = '\x1b[?2004l\x1b[?25h\x1b[?1049l'

/**
 * Runs the all-sessions inbox as a full-screen app in this terminal until q. It draws each screen only when its text
 * changed, and again on a resize.
 */
export async function runTerminal(home: string): Promise<void> {
  const { stdin, stdout } = process
  stdin.setRawMode(true)
  stdin.resume()
  const bg = await terminalBackground(stdin, stdout, process.env)
  stdout.write(ENTER)
  let top = 0
  let shown: string[] = []
  const draw = (screen: PaneScreen) => {
    const frame = paint(screen, { columns: stdout.columns || 80, rows: stdout.rows || 24 }, bg, top)
    top = frame.top
    const changed = frame.lines.flatMap((line, n) => (line === shown[n] ? [] : [`\x1b[${n + 1};1H${line}\x1b[K`]))
    if (changed.length > 0) stdout.write(changed.join(''))
    shown = frame.lines
  }
  const leave = () => {
    pane.stop()
    stdout.write(LEAVE)
    stdin.setRawMode(false)
    process.exit(0)
  }
  const pane = startPane(
    home,
    {
      files: privateFiles(home),
      isAlive,
      open: ({ command }) => copyText(command).then(error => (error === null ? ('copied' as const) : { error })),
      now: Date.now,
      random: Math.random,
      follow: show => followSessions(home, show),
    },
    { draw, quit: leave },
  )
  stdin.on('data', (chunk: Buffer) => {
    for (const key of parseKeys(chunk.toString('utf8'))) pane.key(key)
  })
  stdout.on('resize', () => {
    shown = []
    stdout.write('\x1b[2J')
    pane.redraw()
  })
  for (const signal of ['SIGTERM', 'SIGHUP'] as const) process.on(signal, leave)
}
