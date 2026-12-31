// Writes a `.onetaxonomy` bundle with a small lesson, for trying instructor mode: the illustrative amniote data,
// two scenes and two questions. Usage: node make-sample-lesson.mjs <output file>
import { readFileSync, writeFileSync } from 'node:fs'

import { createView, indexDataset, sealSnapshot } from '@extantape/onetaxonomy-core'
import { createLesson, sceneFromView } from '@extantape/onetaxonomy-education'
import { writeBundle } from '@extantape/onetaxonomy-import'

const out = process.argv[2] ?? 'sample-lesson.onetaxonomy'
const snapshot = sealSnapshot(JSON.parse(readFileSync(new URL('../fixtures/amniotes.json', import.meta.url), 'utf8')))
const data = indexDataset(snapshot)
const lesson = createLesson(data, { id: 'reptiles', title: 'Are reptiles a clade?' })
for (const [id, tree, title] of [
  ['s1', 'archelosauria', 'Turtles with archosaurs'],
  ['s2', 'anapsid-turtles', 'Turtles outside the rest'],
]) {
  lesson.scenes.push(sceneFromView(createView(data, { id: `v-${id}`, title, target: { kind: 'phylogeny', id: tree } }), { id, title }))
}
lesson.scenes[0].steps.push({ id: 'st1', caption: 'Where do birds sit?', actions: [{ type: 'select', nodes: ['t-aves'] }] })
lesson.worksheets.push({
  id: 'w1',
  title: 'Clades and ancestors',
  scene: 's1',
  questions: [
    { id: 'q1', kind: 'is-clade', members: ['t-crocodylia', 't-aves'] },
    { id: 'q2', kind: 'mrca', members: ['t-testudines', 't-aves'] },
  ],
})
writeFileSync(out, writeBundle({ createdAt: new Date().toISOString(), createdBy: { app: 'make-sample-lesson', version: '1' }, snapshots: [{ snapshot, embed: true }], views: [], lessons: [lesson], media: [] }))
console.log(`Wrote ${out}`)
