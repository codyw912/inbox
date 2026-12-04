import { spawn } from 'node:child_process'
import { watch } from 'node:fs'
import type { FSWatcher } from 'node:fs'
import { chmod, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { envelopeIn, isSharedFile, sharedSessions } from '../../hooks/all-sessions'
import type { HerdrEnvelope } from '../../hooks/herdr'
import type { PublishFiles } from '../../hooks/herdr-app'
import { publishedSessionsFolder } from '../../hooks/publish-home'

/** How often the sessions folder is read again, in case its watcher missed a change or cannot watch. */
const POLL_MS = 10_000

/**
 * Makes `folder` and keeps it and each folder above it up to `<home>/inbox` open to their owner only, as the hosts
 * keep the shared inbox.
 */
async function privateFolder(home: string, folder: string): Promise<void> {
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const top = `${home}/inbox`
  for (let f = folder; f === top || f.startsWith(`${top}/`); f = dirname(f)) {
    await chmod(f, 0o700)
    if (f === top) break
  }
}

/** Node's file calls for writing presses into the shared inbox at `home`: folders 0700, files 0600. */
export const privateFiles = (home: string): Pick<PublishFiles, 'write' | 'move' | 'remove'> => ({
  write: async (path, text) => {
    await privateFolder(home, dirname(path))
    await writeFile(path, text, { mode: 0o600 })
  },
  move: (from, to) => rename(from, to),
  remove: path => rm(path, { force: true }),
})

/** Whether a process has `pid` now. One owned by another user still counts. */
export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * Follows the shared inbox's session files until the returned stop: a watcher on their folder and a read every
 * `POLL_MS`. Each read reads only the files whose change time moved since the last, and passes every session read to
 * `show`. A wake during a read reads once more after it, so no change is missed.
 */
export function followSessions(home: string, show: (envelopes: HerdrEnvelope[]) => void): () => void {
  const folder = publishedSessionsFolder(home)
  const known = new Map<string, { changedAt: number; envelope: HerdrEnvelope | null }>()
  let reading: Promise<void> | null = null
  let isAgain = false
  let isStopped = false

  async function readOnce() {
    const names = (await readdir(folder).catch(() => [])).filter(isSharedFile)
    const times = await Promise.all(
      names.map(n =>
        stat(`${folder}/${n}`).then(
          s => s.mtimeMs,
          () => null,
        ),
      ),
    )
    for (const name of known.keys()) if (!names.includes(name)) known.delete(name)
    const changed = names.filter((n, i) => times[i] !== null && known.get(n)?.changedAt !== times[i])
    const read = await sharedSessions({ list: async () => changed, read: path => readFile(path, 'utf8') }, home)
    for (const name of changed)
      known.set(name, { changedAt: times[names.indexOf(name)]!, envelope: envelopeIn(read, name) })
    if (!isStopped) show([...known.values()].flatMap(k => (k.envelope ? [k.envelope] : [])))
  }

  function wake() {
    if (reading) {
      isAgain = true
      return
    }
    reading = readOnce()
      .catch(() => undefined)
      .finally(() => {
        reading = null
        if (isAgain && !isStopped) {
          isAgain = false
          wake()
        }
      })
  }

  let watcher: FSWatcher | null = null
  privateFolder(home, folder)
    .then(() => {
      if (isStopped) return
      watcher = watch(folder, () => wake())
      watcher.on('error', () => watcher?.close())
      wake()
    })
    .catch(() => undefined)
  const timer = setInterval(wake, POLL_MS)
  wake()

  return () => {
    isStopped = true
    clearInterval(timer)
    watcher?.close()
  }
}

/**
 * Copies `text` to the clipboard with the first of `pbcopy`, `wl-copy`, `xclip` and `xsel` that runs. Resolves with null
 * once one took it, else with why none could.
 */
export async function copyText(text: string): Promise<string | null> {
  const tools =
    process.platform === 'darwin'
      ? [['pbcopy']]
      : [['wl-copy'], ['xclip', '-selection', 'clipboard'], ['xsel', '--clipboard', '--input']]
  for (const [command, ...args] of tools) {
    const { promise, resolve } = Promise.withResolvers<number | null>()
    const child = spawn(command!, args, { stdio: ['pipe', 'ignore', 'ignore'] })
    child.on('error', () => resolve(null))
    child.on('close', resolve)
    child.stdin.end(text)
    if ((await promise) === 0) return null
  }

  return `no clipboard tool ran (tried ${tools.map(t => t[0]).join(', ')})`
}
