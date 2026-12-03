import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { sharedHome } from '../../hooks/all-sessions'
import { COMPARE_PAGE_FILE } from '../../hooks/press-messages'
import { detachedUpdate, STATUS_REFRESH } from './detached-update'
import { codexOnWrite, codexProcess, herdrLog } from './host'
import { handleHook } from './hook'
import type { HookInput } from './hook'
import { dataDir } from './data-dir'
import { run } from './run'
import { drainSharedOnce } from './shared-drain'
import { isProcessRunning, readState, useQuestionHistory } from './state'
import { questionHistoryPlace } from './question-history'

/** The Codex process that runs chat `id`: the one its state saved while that runs, else the one above this hook. */
async function codexPidOf(dir: string, id: string): Promise<number | undefined> {
  const { codexPid } = await readState(dir, id)
  if (codexPid !== undefined && isProcessRunning(codexPid)) return codexPid

  return (await codexProcess(run, process.ppid)) ?? undefined
}

async function main() {
  let raw = ''
  for await (const chunk of process.stdin) raw += chunk
  const dist = dirname(fileURLToPath(import.meta.url))
  const dir = dataDir(process.env, dirname(dist))
  useQuestionHistory(questionHistoryPlace(process.env, dir))
  const startUpdate = detachedUpdate(dir, process.env, join(dist, 'update.mjs'))
  const input = JSON.parse(raw) as HookInput
  const isShared = sharedHome(process.env) !== null && Boolean(input.session_id)
  const codexPid = isShared ? await codexPidOf(dir, input.session_id) : undefined
  const onWrite = codexOnWrite(process.env, run, dir, Date.now)
  const out = await handleHook(input, {
    dir,
    env: process.env,
    now: Date.now,
    startUpdate: id => startUpdate(id),
    startStatusRefresh: id => startUpdate(id, STATUS_REFRESH),
    onWrite,
    run,
    ...(codexPid !== undefined && { codexPid }),
  })
  if (out) process.stdout.write(JSON.stringify(out))
  if (isShared) {
    const deps = { run, now: Date.now, onWrite, comparePage: join(dist, COMPARE_PAGE_FILE), log: herdrLog(dir) }
    await drainSharedOnce(process.env, dir, input.session_id, deps).catch(() => undefined)
  }
}

main().catch(() => process.exit(0))
