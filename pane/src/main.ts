import { sharedHome } from '../../hooks/all-sessions'
import { runTerminal } from './terminal'

/**
 * The all-sessions inbox: every running session's open questions, tasks and findings, from the shared inbox in the
 * state folder. `node pane/dist/inbox-pane.js` runs it as a full-screen app in this terminal.
 */

const USAGE = 'Usage: node pane/dist/inbox-pane.js'

const home = sharedHome(process.env)
const args = process.argv.slice(2)
if (args.length > 0) {
  console.error(`inbox-pane: unknown argument ${args[0]}. ${USAGE}`)
  process.exit(2)
}
if (home === null) {
  console.error('inbox-pane: no state folder. Set HOME, or XDG_STATE_HOME to an absolute path.')
  process.exit(1)
}
if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.error(`inbox-pane: runs in a terminal. ${USAGE}`)
  process.exit(1)
}
await runTerminal(home)
