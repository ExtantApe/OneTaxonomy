import type { DatasetIndex } from './dataset'
import type { Id, NameStatus, Support } from './model'
import { findMRCA, type HypothesisRef, type MrcaResult } from './monophyly'
import { getLineage, tipsUnder, type ClassificationIndex, type PhylogenyIndex } from './tree'

/**
 * The lowest group of a classification that holds all the given concepts. A classification records placements, not
 * common ancestry, so this is the smallest shared group as that classification states it, never an ancestor.
 */
export type LcaResult =
  | { status: 'found'; group: Id; classification: HypothesisRef }
  | { status: 'indeterminate'; reason: 'empty' | 'unknown-concept'; ids?: Id[]; classification: HypothesisRef }
  | { status: 'none'; reason: 'different-roots'; classification: HypothesisRef }

/** Lowest shared group of concepts in one classification. Concepts under different roots share none. */
export function findLCA(c: ClassificationIndex, ids: readonly Id[]): LcaResult {
  const classification: HypothesisRef = { id: c.id, version: c.version }
  if (!ids.length) return { status: 'indeterminate', reason: 'empty', classification }
  const unknown = ids.filter((x) => !c.parent.has(x))
  if (unknown.length) return { status: 'indeterminate', reason: 'unknown-concept', ids: unknown, classification }
  const root = c.rootOf.get(ids[0]!)!
  if (ids.some((x) => c.rootOf.get(x) !== root)) return { status: 'none', reason: 'different-roots', classification }
  let common = getLineage(c, ids[0]!)
  for (const x of ids.slice(1)) {
    const line = getLineage(c, x)
    let i = 0
    while (i < common.length && i < line.length && common[i] === line[i]) i++
    common = common.slice(0, i)
  }
  return { status: 'found', group: common.at(-1)!, classification }
}

/** A taxon to relate: a concept id, or a name string resolved through accepted names and synonyms. */
export type TaxonRef = Id | { name: string }

export type ResolvedTaxon =
  | { status: 'resolved'; concept: Id; name?: string; via: 'id' | NameStatus }
  | { status: 'unknown'; given: string }
  | { status: 'ambiguous'; given: string; candidates: { concept: Id; status: NameStatus }[] }

function resolve(data: DatasetIndex, t: TaxonRef): ResolvedTaxon {
  if (typeof t === 'string') return data.concept.has(t) ? { status: 'resolved', concept: t, name: data.nameOf(t), via: 'id' } : { status: 'unknown', given: t }
  const hits = data.findByName(t.name)
  const concepts = [...new Set(hits.map((h) => h.concept.id))]
  if (!concepts.length) return { status: 'unknown', given: t.name }
  if (concepts.length > 1) return { status: 'ambiguous', given: t.name, candidates: hits.map((h) => ({ concept: h.concept.id, status: h.status })) }
  return { status: 'resolved', concept: concepts[0]!, name: data.nameOf(concepts[0]!), via: hits[0]!.status }
}

/** One classification's answer. `rank` is the group's rank as its source states it; ranks are never compared across sources. */
export type ClassificationAnswer = {
  classification: HypothesisRef & { title: string }
  result: LcaResult
  name?: string
  rank?: string
  /** Set when the shared group has no stated rank: reported, never filled in. */
  rankNotStated?: true
}

/** One phylogeny's answer. Unmapped taxa are reported, never matched by label. */
export type PhylogenyAnswer = {
  phylogeny: HypothesisRef & { title: string }
  result: MrcaResult | { status: 'indeterminate'; reason: 'unmapped'; concepts: Id[]; hypothesis: HypothesisRef }
  /** The ancestor node's own support, label, the concepts mapped to it, how many tips sit under it, and whether it is a polytomy (an unresolved split). */
  node?: { label?: string; support?: Support; concepts?: Id[]; tips: number; polytomy?: true }
}

/**
 * Where a classification's shared group and a phylogeny's ancestor can be compared: `same` when the ancestor node is
 * mapped to that group, `different` when it is mapped to other concepts only, `not-comparable` when it is mapped to none.
 * A difference is shown, never settled: each answer stays with its own source or hypothesis.
 */
export type RelationDifference = { classification: Id; phylogeny: Id; kind: 'same' | 'different' | 'not-comparable' }

export type Relation =
  | { status: 'unresolved'; taxa: [ResolvedTaxon, ResolvedTaxon] }
  | { status: 'resolved'; taxa: [ResolvedTaxon, ResolvedTaxon]; classifications: ClassificationAnswer[]; phylogenies: PhylogenyAnswer[]; differences: RelationDifference[] }

/**
 * How two taxa are related in a snapshot: the lowest shared group in each classification that places both, and the
 * most recent common ancestor in each phylogeny, side by side. Nothing is ranked or merged, and every answer names
 * its classification or hypothesis. Names resolve through synonyms; an unknown or ambiguous name is reported.
 */
export function relateTaxa(data: DatasetIndex, a: TaxonRef, b: TaxonRef): Relation {
  const taxa: [ResolvedTaxon, ResolvedTaxon] = [resolve(data, a), resolve(data, b)]
  if (taxa[0].status !== 'resolved' || taxa[1].status !== 'resolved') return { status: 'unresolved', taxa }
  const pair = [taxa[0].concept, taxa[1].concept]
  const classifications: ClassificationAnswer[] = []
  for (const rec of data.snapshot.classifications) {
    const c = data.classification(rec.id)
    const result = findLCA(c, pair)
    const answer: ClassificationAnswer = { classification: { id: c.id, version: c.version, title: rec.title }, result }
    if (result.status === 'found') {
      const name = data.nameOf(result.group)
      const rank = data.concept.get(result.group)?.rank
      if (name) answer.name = name
      if (rank) answer.rank = rank
      else answer.rankNotStated = true
    }
    classifications.push(answer)
  }
  const phylogenies: PhylogenyAnswer[] = []
  for (const rec of data.snapshot.phylogenies) {
    const p = data.phylogeny(rec.id)
    const hypothesis: HypothesisRef = { id: p.id, version: p.version }
    const phylogeny = { ...hypothesis, title: rec.title }
    const unmapped = pair.filter((c) => !p.nodesForConcept.get(c)?.length)
    if (unmapped.length) {
      phylogenies.push({ phylogeny, result: { status: 'indeterminate', reason: 'unmapped', concepts: unmapped, hypothesis } })
      continue
    }
    const nodes = [...new Set(pair.flatMap((c) => p.nodesForConcept.get(c)!))]
    const result = findMRCA(p, nodes)
    phylogenies.push({ phylogeny, result, ...(result.status === 'found' ? { node: nodeSummary(p, result.node) } : {}) })
  }
  const differences: RelationDifference[] = []
  for (const c of classifications) {
    if (c.result.status !== 'found') continue
    for (const p of phylogenies) {
      if (p.result.status !== 'found' || !p.node) continue
      const mapped = p.node.concepts ?? []
      differences.push({ classification: c.classification.id, phylogeny: p.phylogeny.id, kind: !mapped.length ? 'not-comparable' : mapped.includes(c.result.group) ? 'same' : 'different' })
    }
  }
  return { status: 'resolved', taxa, classifications, phylogenies, differences }
}

function nodeSummary(p: PhylogenyIndex, id: Id): NonNullable<PhylogenyAnswer['node']> {
  const n = p.node.get(id)
  return {
    ...(n?.label ? { label: n.label } : {}),
    ...(n?.support ? { support: n.support } : {}),
    ...(n?.concepts?.length ? { concepts: n.concepts } : {}),
    tips: tipsUnder(p, id).length,
    ...((p.children.get(id)?.length ?? 0) > 2 ? { polytomy: true as const } : {}),
  }
}
