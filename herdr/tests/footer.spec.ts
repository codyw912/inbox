import { expect, test } from 'bun:test'

import type { Block, RowBlock } from '../src/blocks'
import { tabBlocks, tabCells } from '../src/draw'
import { keyMove } from '../src/keys'
import { demoScreen, uiOn } from './fixtures'

const rowsOf = (blocks: Block[]) => blocks.filter((b): b is RowBlock => b.kind === 'row')

test('the footer bar holds the open row’s Reply, Explain, Discuss and Dismiss, which its row no longer draws, and their keys press them', () => {
  const screen = demoScreen()
  const task = screen.view.needsYou.tasks.find(r => r.state.is === 'open')!
  const finding = screen.view.findings.rows.find(r => r.state.is === 'open')!
  const common = ['Reply', 'Explain', 'Discuss', 'Dismiss', 'Discard', 'Send answers']
  for (const [row, tab, footer] of [
    [
      task,
      'needsYou',
      [
        ['t', 'Reply'],
        ['e', 'Explain'],
        ['x', 'Dismiss'],
      ],
    ],
    [
      finding,
      'findings',
      [
        ['t', 'Reply'],
        ['e', 'Explain'],
        ['d', 'Discuss'],
        ['x', 'Dismiss'],
      ],
    ],
  ] as const) {
    const blocks = tabBlocks(screen, uiOn(tab, { selected: row.id }))
    const drawn = rowsOf(blocks).find(b => b.id === row.id)!
    expect(drawn.buttons.filter(b => common.includes(b.label))).toEqual([])
    expect(drawn.footer?.map(b => [b.hotkey, b.label])).toEqual(footer.map(f => [...f]))
    expect(
      rowsOf(blocks)
        .filter(b => b.id !== row.id && b.footer)
        .map(b => b.id),
    ).toEqual([])
    const explain = keyMove('e', tabCells(screen, tab), blocks, null)
    expect(explain?.is === 'press' && explain.button.does).toEqual({
      is: 'press',
      press: { action: 'explain', id: row.id },
      effects: [],
    })
  }
  const typing = rowsOf(tabBlocks(screen, uiOn('needsYou', { selected: task.id, typing: task.id }))).find(
    b => b.id === task.id,
  )!
  expect(typing.footer).toBeUndefined()
})
