import { rmdir, stat } from 'node:fs/promises'
import { sharedHome, sweepShared } from '../../hooks/all-sessions'
import type { SharedSweepFiles } from '../../hooks/all-sessions'
import { startFiles } from './host-presses'

/** The shared inbox this process publishes the session omp shows to, and applies that session's presses from. */
export type SharedInbox = {
  /** The folder that holds the shared inbox, from `sharedHome`. */
  home: string
  /** This process, which each file it publishes names while it runs the session. */
  pid: number
  /** Whether the process that runs another session is alive. */
  isAlive(pid: number): boolean
}

/** Whether a process runs: signal 0 checks it without touching it, and a process of another user refuses it. */
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** The shared inbox at the state folder in `env`, or null when it has none. */
export function sharedInbox(env: Readonly<Record<string, string | undefined>>): SharedInbox | null {
  const home = sharedHome(env)

  return home === null ? null : { home, pid: process.pid, isAlive }
}

const sweepFiles: SharedSweepFiles = {
  ...startFiles,
  modifiedAt: path =>
    stat(path).then(
      s => s.mtimeMs,
      () => null,
    ),
  removeEmptyFolder: path =>
    rmdir(path).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== 'ENOTEMPTY' && err.code !== 'ENOENT') throw err
    }),
}

/** Removes the sessions that ended in the shared inbox over a week before `now`, as `sweepShared` says. */
export async function sweptShared(shared: SharedInbox | null | undefined, now: number): Promise<void> {
  if (shared) await sweepShared(sweepFiles, shared.home, shared.isAlive, now)
}
