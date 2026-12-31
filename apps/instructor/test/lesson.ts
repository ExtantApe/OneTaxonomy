import { createView, indexDataset, sealSnapshot, type DatasetSnapshot } from '@extantape/onetaxonomy-core'
import { createLesson, sceneFromView, type LessonDeck } from '@extantape/onetaxonomy-education'
import { writeBundle } from '@extantape/onetaxonomy-import'

import amniotes from '../../../fixtures/amniotes.json'

export const snapshot = sealSnapshot(amniotes as unknown as DatasetSnapshot) as DatasetSnapshot
export const data = indexDataset(snapshot)

export function deck(): LessonDeck {
  const d = createLesson(data, { id: 'l1', title: 'Are reptiles a clade?' })
  d.authors = ['A. Teacher']
  const view = createView(data, { id: 'v', title: 'Amniotes', target: { kind: 'phylogeny', id: 'archelosauria' } })
  for (const id of ['s1', 's2']) {
    const scene = sceneFromView(view, { id, title: id === 's1' ? 'First' : 'Second' })
    scene.notes = 'SECRET teacher note'
    d.scenes.push(scene)
  }
  d.worksheets.push({
    id: 'w1',
    title: 'Clades',
    scene: 's2',
    questions: [
      { id: 'q1', kind: 'is-clade', members: ['t-crocodylia', 't-aves'] },
      { id: 'q2', kind: 'mrca', members: ['t-testudines', 't-aves'] },
      { id: 'q3', kind: 'open', prompt: 'Why?', modelAnswer: 'SECRET model answer' },
      { id: 'q4', kind: 'missing', members: ['t-aves'] },
    ],
  })
  return d
}
export const bundle = (lessons: LessonDeck[]) => writeBundle({ createdAt: '2026-01-01T00:00:00Z', createdBy: { app: 'test', version: '1' }, snapshots: [{ snapshot, embed: true }], views: [], lessons: lessons as never, media: [] })
