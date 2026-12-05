import { herdrEnvelope } from '../../hooks/herdr'
import type { EnvelopeSource, HerdrEnvelope } from '../../hooks/herdr'
import { emptySession } from '../../hooks/session-files'
import type { HerdrPressOutcome, Item, Session } from '../../types'
import { startPane } from '../src/app'
import type { PaneIo } from '../src/app'
import type { PaneKey } from '../src/field'
import { paint } from '../src/paint'
import type { PaneScreen } from '../src/screen'

export const NOW = 1_800_000_000_000
/** The process the running sessions name, which the tests' `isAlive` says runs. */
const LIVE_PID = 4242

export const question = (id: string, ask: string, options = ['Yes', 'No']): Item =>
  ({
    id,
    kind: 'question',
    label: null,
    ask,
    options,
    rec: options[0],
    helps: [],
    turn: 1,
    at: NOW - 60_000,
    from: 'record',
  }) as Item

/** A session's file as its host writes it: running with `LIVE_PID` unless `pid` is undefined, at the project folder `folder`. */
export function envelope(
  sessionId: string,
  items: Item[],
  folder: string,
  extra: Partial<EnvelopeSource> & { lastPress?: HerdrPressOutcome } = {},
): HerdrEnvelope {
  const { lastPress, ...more } = extra
  const base = emptySession()
  const session: Session = {
    ...base,
    place: { folder, branch: 'main' },
    ledger: { ...base.ledger, items },
    ...(lastPress && { lastHerdrPress: lastPress }),
  }
  const source: EnvelopeSource = {
    host: 'omp',
    agent: 'omp',
    sessionId,
    terminal: '',
    writtenAt: NOW - 1000,
    projectFolder: folder,
    pid: LIVE_PID,
    ...more,
  }

  return herdrEnvelope(source, session)
}

/** Two running sessions with a question each, and one ended session that can be resumed. */
export const THREE_SESSIONS = (): HerdrEnvelope[] => [
  envelope('api', [question('q1', 'Ship the API today?')], '/w/api'),
  envelope('web', [question('q2', 'Use the new header?', ['Keep it', 'Swap it'])], '/w/web', { writtenAt: NOW - 500 }),
  envelope('old', [question('q3', 'Rename the old tool?')], '/w/old', {
    pid: undefined,
    reopen: { kind: 'omp-session', file: '/s/old.jsonl' },
  }),
]

/** The screen as plain text, 80 columns wide, with no colors and no blank lines between the body and the footer. */
export function textOf(screen: PaneScreen, rows = 40): string[] {
  const plain = (s: PaneScreen) =>
    paint(s, { columns: 80, rows }, null, 0).lines.map(l => l.replace(/\x1b\[[\d;]*m/g, ''))
  const lines = plain(screen)
  const help = lines.pop()!
  // The footer's lines sit between the body's blank fill and the help: painted with no body, they are the only text.
  const footerLines = plain({ ...screen, lines: [], empty: null })
    .slice(2, -1)
    .filter(l => l !== '').length
  const footer = lines.splice(lines.length - footerLines)
  while (lines.at(-1) === '') lines.pop()

  return [...lines, ...footer, help]
}

/** The pane on a fake machine: sessions shown by hand, a clock the test sets, and every screen and copy kept. */
export function harness(home: string, io: Partial<PaneIo> = {}) {
  let show: (envelopes: HerdrEnvelope[]) => void = () => undefined
  const screens: PaneScreen[] = []
  const copied: string[] = []
  const clock = { now: NOW }
  let quits = 0
  const pane = startPane(
    home,
    {
      files: { write: async () => undefined, move: async () => undefined, remove: async () => undefined },
      isAlive: pid => pid === LIVE_PID,
      open: async ({ command }) => {
        copied.push(command)
        return 'copied'
      },
      now: () => clock.now,
      random: () => 0.5,
      follow: s => {
        show = s
        return () => undefined
      },
      ...io,
    },
    { draw: s => void screens.push(s), quit: () => void quits++ },
  )

  return {
    pane,
    clock,
    copied,
    quits: () => quits,
    show: (envelopes: HerdrEnvelope[]) => show(envelopes),
    screen: () => screens.at(-1)!,
    keys: (...keys: (string | PaneKey)[]) => {
      for (const k of keys) pane.key(typeof k === 'string' ? (k.length === 1 ? { name: k, text: k } : { name: k }) : k)
    },
  }
}

/** Lets the press writes and copies already started end. */
export const settled = () => Bun.sleep(20)
