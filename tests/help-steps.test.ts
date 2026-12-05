import { expect } from 'claude-code/testing'
import { test } from './test-with-timeout'

import type { Help, Item } from '../types'
import { stepsOf } from '../hooks/help-steps'

const labels = (helps: Help[]) => stepsOf({ helps } as Item, []).map(s => s.label)

test('two files with one name show the folders that tell them apart, and a file given twice shows once', () => {
  expect(
    labels([
      { kind: 'open', path: 'infra/stacks/alpha/main.tf' },
      { kind: 'open', path: 'docs/guide.md' },
      { kind: 'open', path: 'infra/stacks/beta/main.tf' },
      { kind: 'open', path: 'docs/guide.md/' },
    ]),
  ).toEqual(['Open alpha/main.tf', 'Open guide.md', 'Open beta/main.tf'])
})

test('a file with a name of its own keeps the short label', () => {
  expect(labels([{ kind: 'open', path: 'a/b/notes.md' }])).toEqual(['Open notes.md'])
})
