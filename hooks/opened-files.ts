import type { LocalResult, OpenedFile, Session } from '../types'
import type { Effect } from './press-reducer'
import type { SessionHost } from './session-host'

/** What a host gives the files the person opened from a row: its session, and a file's stat. */
type FilesHost<S extends Session> = Pick<SessionHost<S>, 'read' | 'update' | 'stamp'>

/** How often a host checks the watched files while a question or task watches any. */
export const OPENED_CHECK_MS = 2_000

/** The row's files the person changed since they opened them or last sent their edits. */
export function editedFiles(s: Pick<Session, 'openedFiles'>, rowId: string): OpenedFile[] {
  return (s.openedFiles[rowId] ?? []).filter(f => f.editedMs !== undefined)
}

/** The names of each row's edited files, by row id, for rows with any. */
export function editedNames(s: Pick<Session, 'openedFiles'>): Record<string, string[]> {
  return Object.fromEntries(
    Object.keys(s.openedFiles).flatMap(id => {
      const names = editedFiles(s, id).map(f => f.name)
      return names.length > 0 ? [[id, names]] : []
    }),
  )
}

/** Whether an open question or task watches a file, so its host checks them on a timer. */
export function isWatchingFiles(s: Pick<Session, 'openedFiles' | 'ledger'>): boolean {
  return s.ledger.items.some(i => (s.openedFiles[i.id]?.length ?? 0) > 0)
}

/**
 * Each local file a press's opens show, with when it last changed, in the order of the press's local effects: null for
 * a copy, a link or a folder. Read before the opens run, so an edit made just after counts.
 */
export async function stampOpens<S extends Session>(
  host: FilesHost<S>,
  effects: readonly Effect[],
): Promise<(OpenedFile | null)[]> {
  const local = effects.filter(e => e.kind !== 'send')
  const stamp = host.stamp
  if (!stamp || !local.some(e => e.kind === 'open')) return []
  const s = await host.read()

  return Promise.all(
    local.map(async e => {
      if (e.kind !== 'open') return null
      const stamped = await stamp(s, e.target).catch(() => null)
      return stamped && { ...stamped, name: e.name }
    }),
  )
}

/**
 * Saves the files a question's or task's press opened, from `stampOpens`, once `result` says each opened. A file
 * opened before keeps its record, so edits not yet sent stay.
 */
export async function recordOpened<S extends Session>(
  host: FilesHost<S>,
  rowId: string,
  stamps: readonly (OpenedFile | null)[],
  result: LocalResult | null,
): Promise<void> {
  const opened = stamps.filter((f, n): f is OpenedFile => f !== null && result?.parts[n]?.error === null)
  if (opened.length === 0) return
  await host.update(s => {
    const kept = s.openedFiles[rowId] ?? []
    const added = opened.filter(f => !kept.some(k => k.path === f.path))
    if (added.length === 0 || !s.ledger.items.some(i => i.id === rowId)) return s

    return { ...s, openedFiles: { ...s.openedFiles, [rowId]: [...kept, ...added] } }
  })
}

/**
 * `s` with each open row's file marked edited when `times` holds a newer modification time, and the records of rows
 * the ledger no longer holds dropped. The same session when nothing changed.
 */
function withTimes<S extends Session>(s: S, times: ReadonlyMap<string, number | null>): S {
  let isChanged = false
  const kept = Object.entries(s.openedFiles).flatMap(([id, files]) => {
    const isOpen = s.ledger.items.some(i => i.id === id)
    if (!isOpen && !s.ledger.closed.some(c => c.id === id)) {
      isChanged = true
      return []
    }
    const checked = files.map(f => {
      const at = isOpen ? times.get(f.path) : null
      if (at === undefined || at === null || at <= (f.editedMs ?? f.mtimeMs)) return f
      isChanged = true
      return { ...f, editedMs: at }
    })
    return [[id, checked] as const]
  })

  return isChanged ? { ...s, openedFiles: Object.fromEntries(kept) } : s
}

/**
 * Reads when each file an open question or task watches last changed, and saves a newer time as an edit. It reads each
 * file's stat only. Returns the session as it is after.
 */
export async function checkOpenedFiles<S extends Session>(host: FilesHost<S>): Promise<S> {
  const s = await host.read()
  const stamp = host.stamp
  if (!stamp || Object.keys(s.openedFiles).length === 0) return s
  const paths = new Set(s.ledger.items.flatMap(i => (s.openedFiles[i.id] ?? []).map(f => f.path)))
  const times = new Map(
    await Promise.all(
      [...paths].map(async path => [path, (await stamp(s, path).catch(() => null))?.mtimeMs ?? null] as const),
    ),
  )

  return withTimes(s, times) === s ? s : host.update(current => withTimes(current, times))
}

/**
 * A timer per session that runs `checkOpenedFiles` while the session watches a file, so every look, Herdr's too, reads
 * "✎ Edited" soon after a save. `watch` starts it, once; it stops once nothing is watched.
 */
export function openedFilesWatch(every: (ms: number, fn: () => void) => () => void) {
  const stops = new Map<string, () => void>()

  return <S extends Session>(id: string, host: FilesHost<S>): void => {
    if (stops.has(id) || !host.stamp) return
    const stop = () => {
      stops.get(id)?.()
      stops.delete(id)
    }
    stops.set(
      id,
      every(OPENED_CHECK_MS, () => {
        checkOpenedFiles(host).then(s => !isWatchingFiles(s) && stop(), stop)
      }),
    )
  }
}

/**
 * `s` once a task's Send edits reached the agent: each file `sent` names counts as read up to the time it was sent
 * with, and stays edited only for a later change.
 */
export function withEditsSent<S extends Session>(s: S, rowId: string, sent: readonly OpenedFile[]): S {
  const files = s.openedFiles[rowId]
  if (!files) return s
  const read = (f: OpenedFile): OpenedFile => {
    const at = sent.find(x => x.path === f.path)?.editedMs
    if (at === undefined) return f
    const { editedMs, ...unedited } = f
    const mtimeMs = Math.max(f.mtimeMs, at)

    return editedMs !== undefined && editedMs > mtimeMs ? { ...unedited, mtimeMs, editedMs } : { ...unedited, mtimeMs }
  }

  return { ...s, openedFiles: { ...s.openedFiles, [rowId]: files.map(read) } }
}
