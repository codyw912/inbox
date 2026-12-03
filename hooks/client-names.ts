import type { ClientId } from './clients'

/** Each host's name as a look shows it, as beside another session's label in the Others tab. */
export const CLIENT_NAMES: Readonly<Record<ClientId, string>> = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  omp: 'omp',
}
