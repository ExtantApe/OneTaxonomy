import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

import { askable, openLessons } from '../src/session'

it('opens the sample lesson the example script writes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lesson-'))
  const out = join(dir, 'sample.onetaxonomy')
  execFileSync('node', [fileURLToPath(new URL('../../../examples/make-sample-lesson.mjs', import.meta.url)), out])
  const { decks } = await openLessons(readFileSync(out))
  expect(askable(decks[0]!).map((q) => q.id)).toEqual(['q1', 'q2'])
  rmSync(dir, { recursive: true })
})
