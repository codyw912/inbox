import type { Help, Item } from '../types'
import { baseName, scriptCommand } from './open-targets'
import { messages } from './press-messages'
import type { Effect } from './press-reducer'
import { namedPrs, parseRef } from './prs'
import { runsScript } from './reply-parse'
import { clipLabel } from './text'

const trimmed = (path: string) => path.replace(/\/+$/, '')

/** The name each step shows for a file: its base name, or as many folders before it as tell it apart from another file with that name. */
function fileNames(helps: Help[]): Map<string, string> {
  const paths = [...new Set(helps.flatMap(h => (h.kind === 'open' ? [trimmed(h.path)] : [])))]
  const tail = (path: string, n: number) => path.split('/').slice(-n).join('/')

  return new Map(
    paths.map(path => {
      const others = paths.filter(p => p !== path && baseName(p) === baseName(path))
      const depth = path.split('/').length
      let n = 1
      while (n < depth && others.some(o => tail(o, n) === tail(path, n))) n++
      return [path, tail(path, n)]
    }),
  )
}

function helpLabel(help: Help, files: Map<string, string>): string {
  const label =
    help.kind === 'open'
      ? `Open ${files.get(trimmed(help.path)) ?? baseName(help.path)}`
      : help.kind === 'copy'
        ? `Copy ${help.name ?? 'snippet'}`
        : help.kind === 'run'
          ? `Run ${help.name ?? help.command}`
          : help.kind === 'terminal'
            ? `Copy ${help.name ?? help.command}`
            : `Open ${help.name ?? new URL(help.url).host}`

  return clipLabel(label, 32)
}

export type HelpStep = { label: string; step: Help[] }

/**
 * One step for each of `item`'s helps, with a help the agent gave twice shown once. A script the task asks the person to
 * run gives two: Copy, which copies the command that runs it, first, then Open, to read it.
 */
function steps(item: Item): HelpStep[] {
  const given = item.helps
  const keys = given.map(h => JSON.stringify(h.kind === 'open' ? { kind: h.kind, path: trimmed(h.path) } : h))
  const helps = given.filter((_, n) => keys.indexOf(keys[n]!) === n)
  const files = fileNames(helps)
  const copy = helps.find(h => h.kind === 'copy')
  const open = helps.find(h => h.kind === 'open')
  const single = (h: Help): HelpStep[] => {
    if (h.kind !== 'open' || !runsScript(item, h.path)) return [{ label: helpLabel(h, files), step: [h] }]
    const name = files.get(trimmed(h.path)) ?? baseName(h.path)
    const run: Help = { kind: 'terminal', command: scriptCommand(h.path), name }

    return [
      { label: helpLabel(run, files), step: [run] },
      { label: helpLabel(h, files), step: [h] },
    ]
  }
  if (!copy || !open || copy.kind !== 'copy' || open.kind !== 'open') return helps.flatMap(single)

  return helps
    .filter(h => h !== copy)
    .flatMap(h =>
      h === open
        ? [
            {
              label: clipLabel(`Copy ${copy.name ?? 'snippet'} and open ${files.get(trimmed(open.path))}`, 48),
              step: [copy, open],
            },
          ]
        : single(h),
    )
}

type TrackedPr = { ref: string; url: string | null }

export function prSteps(item: Item, tracked: TrackedPr[]): HelpStep[] {
  const urls = new Map(tracked.map(pr => [pr.ref, pr.url]))
  const links = namedPrs(item.ask, [...urls.keys()])
    .map(ref => {
      const { repo, number } = parseRef(ref)
      const url = urls.get(ref) ?? `https://github.com/${repo}/pull/${number}`
      return { kind: 'link' as const, url, name: `PR #${number}` }
    })
    .filter(l => !item.helps.some(h => h.kind === 'link' && h.url === l.url))

  return links.length === 0
    ? []
    : [{ label: links.length === 1 ? helpLabel(links[0]!, new Map()) : `Open ${links.length} PRs`, step: links }]
}

export function stepsOf(item: Item, extraSteps: HelpStep[]): HelpStep[] {
  return [...steps(item), ...extraSteps]
}

export function stepIconKind(step: HelpStep | undefined): 'run' | 'copy' | 'open' | undefined {
  if (!step) return undefined
  if (step.step.some(h => h.kind === 'run')) return 'run'
  const first = step.step[0]?.kind
  return first === 'copy' || first === 'terminal' ? 'copy' : first === 'open' || first === 'link' ? 'open' : undefined
}

function helpEffect(item: Item, help: Help): Effect {
  switch (help.kind) {
    case 'run':
      return { kind: 'send', text: messages.run(item, help.command), by: { id: item.id, action: 'run' } }
    case 'open':
      return { kind: 'open', target: help.path, name: baseName(help.path) }
    case 'link':
      return { kind: 'open', target: help.url, name: help.name ?? help.url }
    case 'copy':
      return { kind: 'copy', text: help.text, name: help.name ?? 'snippet', isCommand: false }
    case 'terminal':
      return { kind: 'copy', text: help.command, name: help.name ?? clipLabel(help.command, 32), isCommand: true }
  }
}

export function stepEffects(item: Item, step: HelpStep): Effect[] {
  return step.step.map(h => helpEffect(item, h))
}
