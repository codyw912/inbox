import { watch } from 'node:fs'
import type { FSWatcher } from 'node:fs'
import { lstat, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import type { Run } from '../../hooks/gh'
import { privateFolder } from './host'
import { statePath } from './state'
import { sharedFileSession, sharedHome, sharedHomeOf } from '../../hooks/all-sessions'
import { herdrAppHome, herdrTarget } from '../../hooks/herdr'
import { answerHerdrAsk, herdrAskInApp } from '../../hooks/herdr-ask'
import type { ModFiles } from '../../hooks/herdr-install'
import { startInHerdrApp } from '../../hooks/herdr-start'
import type { SweepFiles } from '../../hooks/herdr-sweep'
import type { HerdrFile } from '../../hooks/herdr-press-file'
import { followPresses, isPublishedHere, pressDrainer, pressFileProblem } from '../../hooks/herdr-app'
import type { PressFiles } from '../../hooks/herdr-app'
import { isSessionFile } from '../../hooks/session-files'
import type { PublishHome } from '../../hooks/publish-home'

export const pressFiles: PressFiles = {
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
 * In a Herdr app terminal, keeps the inbox's mod in the app current with the copy in `bundledFolder`, and removes the
 * published sessions no live terminal can show, as `startInHerdrApp` says. Does nothing outside an app terminal.
 */
export async function startCodexInHerdrApp(
  env: NodeJS.ProcessEnv,
  run: Run,
  bundledFolder: string,
  log: (text: string) => void,
): Promise<void> {
  const target = herdrTarget(env)
  if (target?.kind === 'terminal') await startInHerdrApp(run, startFiles, target, bundledFolder, Date.now(), log)
}

/**
 * The question the Codex app's tab asks before it installs the inbox's Herdr mod, and its answer. It asks when the
 * Herdr app's settings folder exists, the mod is missing and no host has saved an answer.
 */
export function codexHerdrAsk(env: NodeJS.ProcessEnv, bundledFolder: string) {
  const appHome = herdrAppHome(env)
  const asked = () => (appHome ? herdrAskInApp(startFiles, appHome, env.HOME) : Promise.resolve(null))

  return {
    view: asked,
    answer: async (isYes: boolean) => {
      const ask = await asked()
      if (!ask) return { ask: null, failure: null }

      return answerHerdrAsk(startFiles, ask, bundledFolder, isYes, Date.now(), 'Run /inbox herdr in Claude Code or omp')
    },
  }
}

export type CodexHerdrAsk = ReturnType<typeof codexHerdrAsk>

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

type ApplyFile = (sessionId: string, file: HerdrFile) => Promise<void>

/**
 * In a Herdr app terminal, applies the presses the Herdr look writes for the Codex sessions this terminal publishes,
 * with `apply`. The server cannot tell which session it serves until a tool call names one, so a session is this
 * terminal's when its published file names Codex and this terminal. Presses are read as `followPressesIn` says.
 * Returns how to stop, or null outside an app terminal.
 */
export function followCodexPresses(
  env: NodeJS.ProcessEnv,
  apply: ApplyFile,
  log: (text: string) => void,
): (() => void) | null {
  const target = herdrTarget(env)
  if (target?.kind !== 'terminal' || !target.appHome) return null
  const { appHome, terminal } = target

  return followPressesIn(
    appHome,
    name => (isSessionFile(`${name}.json`) ? name : null),
    id => isPublishedHere(path => readFile(path, 'utf8'), appHome, id, { host: 'codex', terminal }),
    root => mkdir(root, { recursive: true }),
    apply,
    log,
  )
}

/**
 * Applies the presses other sessions write in the shared inbox `env` places for the Codex chats this plugin's data
 * folder `dir` holds. Every Codex process of the plugin may apply them, as hooks and updates do once per run: the state
 * lock orders their writes, and taking each file by rename applies it once. Returns how to stop, or null when `env`
 * places no shared inbox.
 */
export function followSharedCodexPresses(
  env: NodeJS.ProcessEnv,
  dir: string,
  apply: ApplyFile,
  log: (text: string) => void,
): (() => void) | null {
  const home = sharedHome(env)
  if (!home) return null

  return followPressesIn(
    sharedHomeOf(home, 'codex'),
    name => {
      const ref = sharedFileSession(`${name}.json`)
      return ref?.host === 'codex' ? ref.sessionId : null
    },
    id => hasState(dir, id),
    root => privateFolder(home, root),
    apply,
    log,
  )
}

/** Whether the data folder `dir` holds a state for chat `id`, so a press for it is this plugin's to apply. */
export const hasState = (dir: string, id: string): Promise<boolean> =>
  stat(statePath(dir, id)).then(
    s => s.isFile(),
    () => false,
  )

/**
 * Applies with `apply` the presses under `home` for the sessions `owns` says are this process's, of the press folders
 * `idOf` names a session for. The presses folder
 * is made with `makeRoot`, then read at once, again once its watcher starts, on each change, and every `PRESS_POLL_MS`
 * in case the watcher missed a press. Returns how to stop.
 */
function followPressesIn(
  home: PublishHome,
  idOf: (folder: string) => string | null,
  owns: (sessionId: string) => Promise<boolean>,
  makeRoot: (root: string) => Promise<unknown>,
  apply: ApplyFile,
  log: (text: string) => void,
): () => void {
  const root = join(typeof home === 'string' ? home : home.shared, 'inbox', 'presses')

  const drain = pressDrainer(
    pressFiles,
    owns,
    async (id, file) => {
      await apply(id, file)
      return true
    },
    log,
  )
  const drainAll = async () => {
    const folders = await readdir(root, { withFileTypes: true }).catch(() => [])
    const ids = folders.flatMap(entry => (entry.isDirectory() && idOf(entry.name)) || [])
    const drains = await Promise.allSettled(ids.map(id => drain(home, id)))
    for (const d of drains) if (d.status === 'rejected') log(`Herdr presses not read: ${message(d.reason)}`)
  }
  const watchFolder = (wake: () => void) => {
    let isStopped = false
    let watcher: FSWatcher | null = null
    void makeRoot(root)
      .then(() => {
        if (isStopped) return
        watcher = watch(root, { recursive: true }, () => wake())
        watcher.on('error', err => log(`Herdr presses not watched: ${message(err)}`))
        wake()
      })
      .catch((err: unknown) => log(`Herdr presses not watched: ${message(err)}`))

    return () => {
      isStopped = true
      watcher?.close()
    }
  }

  return followPresses(
    drainAll,
    watchFolder,
    (ms, fn) => {
      const timer = setInterval(fn, ms)
      timer.unref()
      return () => clearInterval(timer)
    },
    log,
  )
}
