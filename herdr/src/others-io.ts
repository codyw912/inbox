import type { Run } from '../../hooks/gh'
import type { PublishFiles } from '../../hooks/herdr-app'

/**
 * How the Others tab reads and writes the shared inbox through Herdr's calls. Herdr lets a mod's `readTextFile` read
 * anywhere in the home folder, where the shared inbox's default `~/.local/state` lies, but its `writeTextFile` writes
 * only under the app home. So a press file is written into a staging folder under the app home, open to its owner
 * only, then copied into the shared inbox through `exec`, as the look's own `mv` and `rm` already go, in a shell whose
 * umask keeps the folders 0700 and the file 0600, as the hosts keep them. Only paths go on a command line, never a
 * press's text, which any local user could read in the process list.
 */
export type OthersIo = {
  /** The two variables that place the shared inbox, as Herdr's own processes see them. */
  stateEnv: () => Promise<{ XDG_STATE_HOME: string | undefined; HOME: string | undefined }>
  /** A folder's names. Rejects for a missing folder. */
  list: (folder: string) => Promise<string[]>
  /** A file's text. Rejects when it is gone. */
  read: (path: string) => Promise<string>
  /** The ones of `pids` a process has now. */
  alive: (pids: readonly number[]) => Promise<Set<number>>
  /** Resolves with the changed paths once the folder changes. Rejects when Herdr cannot watch it. */
  watch: (folder: string) => Promise<readonly string[]>
  /** The calls `hooks/all-sessions.ts:sendPress` writes a press with, for the shared inbox at `home`. */
  files: (home: string) => Pick<PublishFiles, 'write' | 'move' | 'remove'>
  /** Focuses the Herdr app terminal `terminal` names, and says whether one did: false when no terminal of this app has it. */
  focus: (terminal: string) => boolean
}

type SharedCalls = {
  run: Run
  readTextFile: (path: string) => Promise<string | null>
  writeTextFile: (path: string, text: string, expected: null) => Promise<null>
  appHome: () => string
  watchFolder: (path: string) => Promise<readonly string[]>
  focus: OthersIo['focus']
}

const FILE_TIMEOUT_MS = 5_000

/**
 * Copies the staged file `$1` to `$2` with no access for others, after it makes `$2`'s folder and keeps it and `$3` to
 * their owner, then removes `$1` whether the copy worked or not. BSD chmod ends its options at the mode, so `--` comes
 * before the mode.
 */
const PRIVATE_COPY =
  'umask 077 && d=$(dirname -- "$2") && mkdir -p -- "$d" && chmod -- 700 "$3" "$d" && cp -- "$1" "$2"; s=$?; rm -f -- "$1"; exit $s'

export function othersIo({ run, readTextFile, writeTextFile, appHome, watchFolder, focus }: SharedCalls): OthersIo {
  const ran = (argv: string[]) => run(argv, { cwd: '/', timeoutMs: FILE_TIMEOUT_MS })
  const orThrow = async (argv: string[]) => {
    const r = await ran(argv)
    if (r.code !== 0) throw new Error(`${argv[0]} exited ${r.code}: ${r.stderr.trim()}`)
    return r.stdout
  }

  return {
    async stateEnv() {
      const out = await orThrow(['sh', '-c', 'printf "%s\\n%s" "$XDG_STATE_HOME" "$HOME"']).catch(() => '')
      const [XDG_STATE_HOME, HOME] = out.split('\n')

      return { XDG_STATE_HOME, HOME }
    },
    list: async folder => (await orThrow(['ls', '-1', '--', folder])).split('\n').filter(Boolean),
    async read(path) {
      const text = await readTextFile(path)
      if (text === null) throw new Error(`no file at ${path}`)
      return text
    },
    async alive(pids) {
      if (pids.length === 0) return new Set()
      const r = await ran(['ps', '-o', 'pid=', '-p', pids.join(',')])

      return new Set(
        r.stdout
          .split('\n')
          .map(Number)
          .filter(pid => pids.includes(pid)),
      )
    },
    watch: watchFolder,
    files: home => ({
      async write(path, text) {
        const staging = `${appHome()}/inbox/outbox`
        const staged = `${staging}/${path.slice(path.lastIndexOf('/') + 1)}`
        await orThrow(['mkdir', '-p', '-m', '700', '--', staging])
        await orThrow(['chmod', '--', '700', staging])
        await writeTextFile(staged, text, null)
        await orThrow(['sh', '-c', PRIVATE_COPY, 'sh', staged, path, `${home}/inbox`])
      },
      move: (from, to) => orThrow(['mv', '-f', '--', from, to]).then(() => undefined),
      remove: path => orThrow(['rm', '-f', '--', path]).then(() => undefined),
    }),
    focus,
  }
}
