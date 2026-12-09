import { UNSTARTABLE_CODE, type Run } from './gh'

export function baseName(path: string): string {
  return path.replace(/\/+$/, '').split('/').pop() ?? path
}

function localPath(raw: string, root: string, home: string): string {
  if (raw.startsWith('~/')) return home + raw.slice(1)
  if (raw.startsWith('/')) return raw

  return `${root.replace(/\/$/, '')}/${raw.replace(/^\.\//, '')}`
}

/**
 * How an Open step opens a file, from `openFiles` in the person's settings file. `auto` shows it in a Tern file block
 * beside the session, else in `$VISUAL` or `$EDITOR` in a tmux pane beside it, else in the system's app for
 * its type. `tern` tries only the Tern block. `editor` tries only the editor, in a Tern block beside the session's too.
 * `system` goes straight to the system's app.
 */
export type OpenFiles = 'auto' | 'tern' | 'editor' | 'system'

/**
 * Where a session opens files: the environment of the process that runs the session, which names its Tern block
 * (`TERN_PANE` in Tern's app, `TERN_WINDOW_PANE` in a `tern serve` window), tmux (`TMUX`) and editor, and the person's
 * `openFiles`.
 */
export type OpenPlace = { env: Readonly<Record<string, string | null | undefined>>; openFiles: OpenFiles }

/** A host with no terminal of its own, as the Herdr look or a test: files open in the system's app. */
export const SYSTEM_PLACE: OpenPlace = { env: {}, openFiles: 'system' }

// Files macOS `open` would run or install instead of showing.
const LAUNCHES =
  /\.(app|command|tool|terminal|workflow|scpt|scptd|applescript|pkg|mpkg|dmg|webloc|inetloc|fileloc|prefpane|kext)$/i

// Shell scripts, by name alone, so a step can offer the command that runs one without reading the disk.
const SCRIPT = /\.(sh|bash|zsh|fish|command)$/i

export function isScript(path: string): boolean {
  return SCRIPT.test(path.replace(/\/+$/, ''))
}

/**
 * The shell command that runs the script at `path`, as written: quoted when it needs quoting, with a leading `~/` left
 * outside the quotes so the shell still expands it, and `./` before a bare name, which the shell would look up on
 * `PATH`.
 */
export function scriptCommand(path: string): string {
  const written = path.replace(/\/+$/, '')
  const named = written.includes('/') ? written : `./${written}`
  const home = named.startsWith('~/') ? '~/' : ''
  const rest = named.slice(home.length)

  return /^[\w@%+=:,./-]+$/.test(rest) ? named : `${home}'${rest.replaceAll("'", `'\\''`)}'`
}

/**
 * The system's commands that open a local path. A folder, an executable, a script, or anything `open` would launch is
 * shown in Finder instead, with no `fallback`, since the app macOS assigns a script may run it. A file opens in the app
 * macOS assigns to its type, and `fallback` opens one with no assigned app in the default text editor.
 */
function openCommands(
  path: string,
  isFile: boolean,
  isExecutable: boolean,
): { argv: string[]; fallback: string[] | null } {
  if (!isFile || isExecutable || isScript(path) || LAUNCHES.test(path))
    return { argv: ['open', '-R', path], fallback: null }

  return { argv: ['open', path], fallback: ['open', '-t', path] }
}

type Ran = Awaited<ReturnType<Run>>

type Open = (argv: string[]) => Promise<Ran>

/**
 * Runs `tern` with `args` from `PATH`, else from where Tern's installer puts it when that one cannot start. A shell
 * reports a program it cannot find with 127.
 */
async function inTern(open: Open, home: string, args: string[]): Promise<Ran> {
  const r = await open(['tern', ...args])
  const isUnstarted = r.code === UNSTARTABLE_CODE || r.code === 127

  return isUnstarted ? open([`${home.replace(/\/+$/, '')}/.local/bin/tern`, ...args]) : r
}

/** How `place` shows `path` beside the session before the system's app, or null when it goes to the system's app. */
function besideOf(path: string, { env, openFiles }: OpenPlace, home: string, open: Open): (() => Promise<Ran>) | null {
  const block = env.TERN_PANE?.trim() || env.TERN_WINDOW_PANE?.trim()
  const editor = (env.VISUAL?.trim() || env.EDITOR?.trim() || '').split(/\s+/).filter(Boolean)
  if (openFiles === 'system') return null
  // A preview block shows the file beside the session and leaves the keys with it, so the inbox's keys still work.
  // A click in the block makes it a block of its own, to edit.
  if (block && openFiles !== 'editor') return () => inTern(open, home, ['open', '--preview', path])
  if (openFiles === 'tern' || editor.length === 0) return null
  const command = [...editor, path]
  if (block) return () => inTern(open, home, ['split', env.TERN_PANE?.trim() || '@focused', 'right', '--', ...command])
  if (env.TMUX?.trim()) return () => open(['tmux', 'split-window', '-h', '--', ...command])

  return null
}

/** What a host can ask of the file system: a path's stat, or null when it is gone, and whether it can be run. */
export type PathProbe = {
  stat(path: string): Promise<{ isFile(): boolean } | null>
  isExecutable(path: string): Promise<boolean>
}

/** A local file, and when it last changed. */
export type FileStamp = { path: string; mtimeMs: number }

/**
 * The local file `target` names, as `openTarget` would open it, with when it last changed. Null for a link, a folder
 * or a path that is gone. It reads the file's stat only, never its contents.
 */
export async function fileStamp(
  stat: (path: string) => Promise<{ isFile(): boolean; mtimeMs: number } | null>,
  target: string,
  root: string,
  home: string,
): Promise<FileStamp | null> {
  if (/^https?:\/\//.test(target)) return null
  const path = localPath(target, root || '/', home)
  const info = await stat(path).catch(() => null)

  return info?.isFile() ? { path, mtimeMs: info.mtimeMs } : null
}

const OPEN_TIMEOUT_MS = 10_000

/**
 * Opens a link in the browser, or a path. A file opens beside the session as `place` says, and with the system's app as
 * `openCommands` decides when that fails or `place` names no way. A bundle or another file `open` would launch never
 * opens beside, but an executable or a script does: a Tern block or an editor only shows it. Returns why it could not,
 * or null.
 */
export async function openTarget(
  run: Run,
  probe: PathProbe,
  target: string,
  root: string,
  home: string,
  place: OpenPlace,
): Promise<string | null> {
  const open: Open = argv => run(argv, { cwd: '/', timeoutMs: OPEN_TIMEOUT_MS })
  const failure = (r: { code: number; stderr: string }) => r.stderr.trim() || `open exited ${r.code}`
  if (/^https?:\/\//.test(target)) {
    const r = await open(['open', target])
    return r.code === 0 ? null : failure(r)
  }
  const path = localPath(target, root || '/', home)
  const info = await probe.stat(path)
  if (!info) return 'it no longer exists'
  const isFile = info.isFile()
  const isExecutable = isFile && (await probe.isExecutable(path))
  const { argv, fallback } = openCommands(path, isFile, isExecutable)
  const isText = isFile && (!LAUNCHES.test(path) || isScript(path))
  const beside = isText && besideOf(path, place, home, open)
  if (beside && (await beside()).code === 0) return null
  const r = await open(argv)
  const retry = r.code !== 0 && fallback ? await open(fallback) : r

  return retry.code === 0 ? null : failure(retry)
}
