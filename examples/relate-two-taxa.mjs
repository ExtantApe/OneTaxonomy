// How are crocodylians and birds related? Each classification and each hypothesis answers on its own.
// Run: pnpm build && pnpm --filter @extantape/onetaxonomy-examples start
import { readFileSync } from 'node:fs'
import { indexDataset, relateTaxa } from '@extantape/onetaxonomy-core'

const snapshot = JSON.parse(readFileSync(new URL('../fixtures/amniotes.json', import.meta.url), 'utf8'))
const data = indexDataset(snapshot)
const r = relateTaxa(data, { name: 'Crocodylia' }, { name: 'Aves' })
if (r.status !== 'resolved') throw new Error(`Could not resolve: ${JSON.stringify(r.taxa)}`)

for (const c of r.classifications) {
  const answer = c.result.status === 'found' ? `lowest shared group ${c.name ?? c.result.group} (${c.rank ?? 'no rank stated'})` : `${c.result.status}: ${c.result.reason}`
  console.log(`${c.classification.title} ${c.classification.version}: ${answer}`)
}
for (const p of r.phylogenies) {
  const answer = p.result.status === 'found' ? `common ancestor ${p.node?.label ?? p.result.node}, ${p.node?.tips} tips below${p.node?.support ? `, support ${p.node.support.value}` : ''}` : `${p.result.status}: ${p.result.reason}`
  console.log(`${p.phylogeny.title} ${p.phylogeny.version}: ${answer}`)
}
console.log('A classification records placements, not ancestry: the answers are shown side by side, never merged.')
