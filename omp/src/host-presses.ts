import { watch } from 'node:fs'
import type { FSWatcher } from 'node:fs'
import { appendFile, chmod, lstat, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import type { Run } from '../../hooks/gh'
import type { HerdrTarget } from '../../hooks/herdr'
import { sharedHomeOf } from '../../hooks/all-sessions'
import type { HerdrFile } from '../../hooks/herdr-press-file'
import { followPresses, isPublishedHere, pressDrainer, pressFileProblem } from '../../hooks/herdr-app'
import type { PressFiles, PublishFiles } from '../../hooks/herdr-app'
import type { HerdrModResult, ModFiles } from '../../hooks/herdr-install'
import { startInHerdrApp } from '../../hooks/herdr-start'
import type { SweepFiles } from '../../hooks/herdr-sweep'
import { sessionIdOf } from './host-context'
import type { OmpContext } from './host-context'
import type { SharedInbox } from './host-shared'
import { pressFolder } from '../../hooks/publish-home'
import type { PublishHome } from '../../hooks/publish-home'

/** The most `herdr.log` holds before the next line starts it over. */
const HERDR_LOG_BYTES = 64 * 1024

/**
 * Appends a line to `herdr.log` in the state folder, which says why Herdr's labels or published file did not change, as
 * when no `hc` started. Over `HERDR_LOG_BYTES`, the line starts the file over.
 */
export function herdrLog(dir: string): (text: string) => void {
  const path = join(dir, 'herdr.log')

  return text =>
    void (async () => {
      const size = await stat(path).then(
        s => s.size,
        () => 0,
      )
      const line = `${new Date().toISOString()} ${text}\n`
      await mkdir(dir, { recursive: true })
      await (size > HERDR_LOG_BYTES ? writeFile(path, line) : appendFile(path, line))
    })().catch(() => undefined)
}

const pressFiles: PressFiles = {
  list: folder => readdir(folder),
  read: async path => {
    const problem = pressFileProblem(await stat(path))
    if (problem) throw new Error(problem)

    return readFile(path, 'utf8')
  },
  move: (from, to) => rename(from, to),
  remove: path => rm(path, { force: true }),
}

export const startFiles: ModFiles & SweepFiles = {
  kind: path =>
    lstat(path).then(
      s => (s.isSymbolicLink() ? 'link' : s.isDirectory() ? 'folder' : s.isFile() ? 'file' : 'other'),
      () => null,
    ),
  read: path => readFile(path, 'utf8'),
  write: async (path, text) => {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, text)
  },
  makeFolder: async path => void (await mkdir(path, { recursive: true })),
  move: (from, to) => rename(from, to),
  remove: path => rm(path, { force: true }),
  removeFolder: path => rm(path, { recursive: true, force: true }),
  list: async folder =>
    (await readdir(folder, { withFileTypes: true })).filter(e => e.isFile() || e.isDirectory()).map(e => e.name),
}

/**
 * The folders under the shared inbox this process made or checked private. A folder mkdir makes takes the mode it is
 * given, which the umask can only narrow, so only folders another build made before need setting, once.
 */
const privateFolders = new Set<string>()

/**
 * Makes `folder` in the shared inbox at `home`, and sets it and each folder above it up to `<home>/inbox` so only
 * their owner can open them: other users on the machine must not read the sessions there or write presses for them.
 */
export async function privateFolder(home: string, folder: string): Promise<void> {
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const top = `${home}/inbox`
  for (let f = folder; f === top || f.startsWith(`${top}/`); f = dirname(f)) {
    if (!privateFolders.has(f)) {
      await chmod(f, 0o700)
      privateFolders.add(f)
    }
    if (f === top) break
  }
}

/** Node's file calls for writing to the shared inbox at `home`: folders only their owner opens, files only it reads. */
export const privateFiles = (home: string): PublishFiles => ({
  write: async (path, text) => {
    await privateFolder(home, dirname(path))
    await writeFile(path, text, { mode: 0o600 })
  },
  move: (from, to) => rename(from, to),
  remove: path => rm(path, { force: true }),
  removeFolder: path => rm(path, { recursive: true, force: true }),
})

/**
 * In a Herdr app terminal, keeps the inbox's mod in the app current with the copy beside the bundle, in
 * `dist/herdr-mod`, and removes the published sessions no live terminal can show, as `startInHerdrApp` says. Does
 * nothing outside an app terminal.
 */
export async function startOmpInHerdrApp(
  target: HerdrTarget | null,
  run: Run,
  log: (text: string) => void,
): Promise<HerdrModResult | null> {
  if (target?.kind !== 'terminal') return null
  return startInHerdrApp(run, startFiles, target, bundledHerdrMod(), Date.now(), log)
}

/** The copy of the inbox's Herdr mod beside the bundle. */
export const bundledHerdrMod = () => join(dirname(fileURLToPath(import.meta.url)), 'herdr-mod')

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

/** How omp follows the presses the Herdr look writes for the session it shows. */
export type OmpPresses = {
  /** Applies the presses for the session `ctx` shows, from now until the next `follow` or `stop`. */
  follow(ctx: OmpContext): void
  stop(): void
}

/**
 * How long after `watch` returns its watcher may still report nothing: macOS starts reporting a folder's changes a
 * moment later, tens of milliseconds when the machine is busy, so a press written then raises no change.
 */
const WATCH_START_MS = 1000

/**
 * A home whose press folders omp drains, whom a session's file there names while this omp runs it, and how to make a
 * press folder there.
 */
type PressPlace = {
  home: PublishHome
  owner: Parameters<typeof isPublishedHere>[3]
  makeFolder: (folder: string) => Promise<unknown>
}

/**
 * Applies the presses written for the session omp shows, with `apply`: in a Herdr app terminal those the Herdr look
 * writes, and with a shared inbox those other sessions write there. Each place's press folder is read at once, again
 * once its watcher starts and `WATCH_START_MS` after, on each change, and every `PRESS_POLL_MS` in case the watcher
 * missed a press. With neither it does nothing.
 */
export function ompPresses(
  target: HerdrTarget | null,
  shared: SharedInbox | null | undefined,
  apply: (ctx: OmpContext, file: HerdrFile) => Promise<void>,
  log: (text: string) => void,
): OmpPresses {
  const places: PressPlace[] = []
  if (target?.kind === 'terminal' && target.appHome)
    places.push({
      home: target.appHome,
      owner: { host: 'omp', terminal: target.terminal },
      makeFolder: folder => mkdir(folder, { recursive: true }),
    })
  if (shared)
    places.push({
      home: sharedHomeOf(shared.home, 'omp'),
      owner: { host: 'omp', pid: shared.pid },
      makeFolder: folder => privateFolder(shared.home, folder),
    })
  let stopFollowing: (() => void)[] = []

  const stop = () => {
    for (const stopOne of stopFollowing) stopOne()
    stopFollowing = []
  }

  const followPlace = (ctx: OmpContext, { home, owner, makeFolder }: PressPlace): (() => void) | null => {
    const id = sessionIdOf(ctx)
    let folder: string
    try {
      folder = pressFolder(home, id)
    } catch (err) {
      log(`Herdr presses not read: ${message(err)}`)
      return null
    }
    const drain = pressDrainer(
      pressFiles,
      sessionId => isPublishedHere(path => readFile(path, 'utf8'), home, sessionId, owner),
      async (_id, file) => {
        await apply(ctx, file)
        return true
      },
      log,
    )
    const watchFolder = (wake: () => void) => {
      let isStopped = false
      let watcher: FSWatcher | null = null
      let started: ReturnType<typeof setTimeout> | undefined
      void makeFolder(folder)
        .then(() => {
          if (isStopped) return
          watcher = watch(folder, () => wake())
          watcher.on('error', err => log(`Herdr presses not watched: ${message(err)}`))
          wake()
          started = setTimeout(wake, WATCH_START_MS)
          started.unref()
        })
        .catch((err: unknown) => log(`Herdr presses not watched: ${message(err)}`))

      return () => {
        isStopped = true
        watcher?.close()
        clearTimeout(started)
      }
    }

    return followPresses(
      () => drain(home, id),
      watchFolder,
      (ms, fn) => {
        const timer = setInterval(fn, ms)
        timer.unref()
        return () => clearInterval(timer)
      },
      log,
    )
  }

  return {
    follow: ctx => {
      stop()
      stopFollowing = places.map(place => followPlace(ctx, place)).filter(s => s !== null)
    },
    stop,
  }
}
