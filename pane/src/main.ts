import { sharedHome } from '../../hooks/all-sessions'
import { runTern } from './tern'
import { runTerminal } from './terminal'

/**
 * The all-sessions inbox: every running session's open questions, tasks and findings, from the shared inbox in the
 * state folder. `node pane/dist/inbox-pane.js` runs it as a full-screen app in this terminal; `--tern` runs it behind
 * the Tern plugin's block, speaking JSON lines on stdin and stdout.
 */

const USAGE = 'Usage: node pane/dist/inbox-pane.js [--tern]'

const home = sharedHome(process.env)
const args = process.argv.slice(2)
const isTern = args[0] === '--tern'
const unknown = args.find(a => a !== '--tern') ?? (args.length > 1 ? args[1] : undefined)
if (unknown !== undefined) {
  console.error(`inbox-pane: unknown argument ${unknown}. ${USAGE}`)
  process.exit(2)
}
if (home === null) {
  console.error('inbox-pane: no state folder. Set HOME, or XDG_STATE_HOME to an absolute path.')
  process.exit(1)
}
if (isTern) runTern(home)
else if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.error(`inbox-pane: runs in a terminal, or behind the Tern plugin with --tern. ${USAGE}`)
  process.exit(1)
} else await runTerminal(home)
