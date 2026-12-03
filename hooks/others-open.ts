import type { HerdrEnvelope } from './herdr'
import { openSessionEffect } from './others-presses'
import type { OpenSessionEffect } from './others-presses'

/**
 * What Open session does in a look that cannot switch omp to another session: an omp session's file becomes the
 * command that resumes it, `omp --resume <file>`, copied as other hosts' commands are, run in its project folder.
 * Every other session opens as `openSessionEffect` says.
 */
export function openSessionElsewhere(e: Pick<HerdrEnvelope, 'reopen' | 'projectFolder'>): OpenSessionEffect | null {
  const { reopen } = e
  if (reopen?.kind !== 'omp-session') return openSessionEffect(e)

  return openSessionEffect({ ...e, reopen: { kind: 'command', argv: ['omp', '--resume', reopen.file] } })
}
