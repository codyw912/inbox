import type { Run } from '../../hooks/gh'
import type { PathProbe } from '../../hooks/open-targets'
import type { SessionView } from '../../hooks/session-view'
import type { Holds } from '../../hooks/timing'
import type { Does } from './blocks'
import type { ReadSession } from './files'
import type { PressQueue, PressTarget } from './press-queue'
import { runHere } from './run-here'

type Press = Extract<Does, { is: 'press' }>

/** What a send needs of Herdr's context: drawing again, the clipboard, and a task. */
type SendCx<C> = {
  notify(): void
  write_to_clipboard(text: string): void
  spawn(run: (cx: C) => Promise<void>): unknown
}

/** What a send needs of the look: the session it follows, as read, its presses, and the read that checks them. */
type SendingLook<C> = {
  sessionId: string | null
  read: ReadSession | null
  view: SessionView | null
  queue: PressQueue
  holds(now: number): Holds
  checkOutsAt(at: number | null, cx: C): void
}

/** The app home the press file goes under, and Herdr's programs, file checks and home folder for the look's own opens. */
type SendIo = { appHome: string; run: Run; probe: PathProbe; home: string }

/**
 * Sends a press through the queue: the look runs its opens and copies, with the task's clipboard, then writes the
 * press file and wakes the host on the terminal the session file names. Returns whether the press went.
 */
export function sendThrough<C extends SendCx<C>>(
  look: SendingLook<C>,
  io: SendIo,
  press: Press['press'],
  effects: Press['effects'],
  label: string,
  cx: C,
  reply?: string,
): boolean {
  const read = look.read?.is === 'read' ? look.read : null
  const target: PressTarget | null =
    look.sessionId && read && look.view
      ? {
          appHome: io.appHome,
          sessionId: look.sessionId,
          terminal: read.envelope.terminal,
          view: look.view,
          holds: look.holds(Date.now()),
          projectFolder: read.projectFolder,
        }
      : null
  const sent = look.queue.send(target, press, effects, label, reply)
  cx.notify()
  if (sent.is === 'refused') return false
  const queue = look.queue
  const projectFolder = target?.projectFolder ?? null
  cx.spawn(async cx => {
    await sent.finish(
      (effects, pending) =>
        runHere(effects, pending, {
          run: io.run,
          probe: io.probe,
          home: io.home,
          projectFolder,
          copy: t => cx.write_to_clipboard(t),
        }),
      () => cx.notify(),
    )
    cx.notify()
    if (queue === look.queue) look.checkOutsAt(queue.nextCheckAt(), cx)
  })

  return true
}
