import { describe, expect, it } from 'vitest'

import { findLCA, indexDataset, relateTaxa, type DatasetSnapshot, type Phylogeny } from '../src'

// Made-up taxa only. One classification places Alpha and Beta in Gena (a genus) under Famila; Gamma sits in Genb.
// A second classification puts Gamma beside Alpha in Gena, and leaves the family without a rank.
const names = ['Famila', 'Gena', 'Genb', 'Gena alpha', 'Gena beta', 'Genb gamma', 'Gena oldname', 'Shared name', 'Lona', 'Lona solo']
const snapshot = (phylogenies: Phylogeny[] = []): DatasetSnapshot => ({
  schemaVersion: 1,
  id: 'made-up',
  version: '1',
  createdAt: '2026-01-01T00:00:00Z',
  sources: [{ id: 's1', title: 'Made-up source', illustrative: true }],
  names: names.map((n, i) => ({ id: `n${i}`, name: n })),
  concepts: [
    { id: 'c:fam', acceptedName: 'n0', rank: 'family' },
    { id: 'c:gena', acceptedName: 'n1', rank: 'genus', usages: [{ name: 'n7', status: 'synonym' }] },
    { id: 'c:genb', acceptedName: 'n2', rank: 'genus', usages: [{ name: 'n7', status: 'synonym' }] },
    { id: 'c:alpha', acceptedName: 'n3', rank: 'species', usages: [{ name: 'n6', status: 'synonym' }] },
    { id: 'c:beta', acceptedName: 'n4', rank: 'species' },
    { id: 'c:gamma', acceptedName: 'n5', rank: 'species' },
    { id: 'c:fam2', acceptedName: 'n0' },
    { id: 'c:lona', acceptedName: 'n8', rank: 'genus' },
    { id: 'c:solo', acceptedName: 'n9', rank: 'species' },
  ],
  classifications: [
    {
      id: 'one',
      title: 'Classification one',
      version: '1',
      sources: ['s1'],
      placements: [
        { concept: 'c:fam', parent: null },
        { concept: 'c:gena', parent: 'c:fam' },
        { concept: 'c:genb', parent: 'c:fam' },
        { concept: 'c:alpha', parent: 'c:gena' },
        { concept: 'c:beta', parent: 'c:gena' },
        { concept: 'c:gamma', parent: 'c:genb' },
        { concept: 'c:lona', parent: null },
        { concept: 'c:solo', parent: 'c:lona' },
      ],
    },
    {
      id: 'two',
      title: 'Classification two',
      version: '3',
      sources: ['s1'],
      placements: [
        { concept: 'c:fam2', parent: null },
        { concept: 'c:alpha', parent: 'c:fam2' },
        { concept: 'c:beta', parent: 'c:fam2' },
        { concept: 'c:gamma', parent: 'c:fam2' },
      ],
    },
  ],
  phylogenies,
})

// ((alpha,gamma)ag:0.9,beta)root;  Alpha is closer to Gamma here, unlike classification one.
const disagreeing: Phylogeny = {
  id: 'h1',
  title: 'Hypothesis one',
  version: '2',
  sources: ['s1'],
  rooted: true,
  nodes: [
    { id: 'root' },
    { id: 'ag', label: 'AG', support: { value: 0.9, method: 'bootstrap' } },
    { id: 't-alpha', label: 'Gena alpha', concepts: ['c:alpha'] },
    { id: 't-gamma', label: 'Genb gamma', concepts: ['c:gamma'] },
    { id: 't-beta', label: 'Gena beta', concepts: ['c:beta'] },
  ],
  edges: [
    { id: 'e1', parent: 'root', child: 'ag' },
    { id: 'e2', parent: 'ag', child: 't-alpha' },
    { id: 'e3', parent: 'ag', child: 't-gamma' },
    { id: 'e4', parent: 'root', child: 't-beta' },
  ],
}

// (alpha,beta,gamma)gena; a polytomy whose node is mapped to the genus.
const polytomy: Phylogeny = {
  id: 'h2',
  title: 'Hypothesis two',
  version: '1',
  sources: ['s1'],
  rooted: true,
  nodes: [
    { id: 'p', concepts: ['c:gena'] },
    { id: 'p-alpha', concepts: ['c:alpha'] },
    { id: 'p-beta', concepts: ['c:beta'] },
    { id: 'p-gamma', concepts: ['c:gamma'] },
  ],
  edges: [
    { id: 'f1', parent: 'p', child: 'p-alpha' },
    { id: 'f2', parent: 'p', child: 'p-beta' },
    { id: 'f3', parent: 'p', child: 'p-gamma' },
  ],
}

const unrooted: Phylogeny = { ...disagreeing, id: 'h3', title: 'Unrooted', rooted: false }
const missingBeta: Phylogeny = { ...polytomy, id: 'h4', title: 'No beta', nodes: polytomy.nodes.map((n) => (n.id === 'p-beta' ? { id: 'p-beta', label: 'Gena beta' } : n)) }

describe('findLCA', () => {
  const one = indexDataset(snapshot()).classification('one')

  it('finds the lowest shared group', () => {
    expect(findLCA(one, ['c:alpha', 'c:beta'])).toEqual({ status: 'found', group: 'c:gena', classification: { id: 'one', version: '1' } })
    expect(findLCA(one, ['c:alpha', 'c:gamma'])).toMatchObject({ status: 'found', group: 'c:fam' })
    expect(findLCA(one, ['c:alpha'])).toMatchObject({ status: 'found', group: 'c:alpha' })
    expect(findLCA(one, ['c:alpha', 'c:gena'])).toMatchObject({ status: 'found', group: 'c:gena' })
  })

  it('reports concepts under different roots, unknown concepts and an empty list', () => {
    expect(findLCA(one, ['c:alpha', 'c:solo'])).toMatchObject({ status: 'none', reason: 'different-roots' })
    expect(findLCA(one, ['c:alpha', 'c:fam2'])).toMatchObject({ status: 'indeterminate', reason: 'unknown-concept', ids: ['c:fam2'] })
    expect(findLCA(one, [])).toMatchObject({ status: 'indeterminate', reason: 'empty' })
  })
})

describe('relateTaxa', () => {
  it('gives one answer per classification, with the rank as stated, and flags a group with no rank', () => {
    const r = relateTaxa(indexDataset(snapshot()), 'c:alpha', 'c:beta')
    expect(r.status).toBe('resolved')
    if (r.status !== 'resolved') return
    expect(r.classifications).toEqual([
      { classification: { id: 'one', version: '1', title: 'Classification one' }, result: { status: 'found', group: 'c:gena', classification: { id: 'one', version: '1' } }, name: 'Gena', rank: 'genus' },
      { classification: { id: 'two', version: '3', title: 'Classification two' }, result: { status: 'found', group: 'c:fam2', classification: { id: 'two', version: '3' } }, name: 'Famila', rankNotStated: true },
    ])
    expect(r.phylogenies).toEqual([])
    expect(r.differences).toEqual([])
  })

  it('resolves a synonym, and reports unknown and ambiguous names without guessing', () => {
    const data = indexDataset(snapshot())
    const r = relateTaxa(data, { name: 'gena OLDNAME' }, { name: 'Gena beta' })
    expect(r.taxa).toEqual([
      { status: 'resolved', concept: 'c:alpha', name: 'Gena alpha', via: 'synonym' },
      { status: 'resolved', concept: 'c:beta', name: 'Gena beta', via: 'accepted' },
    ])
    expect(relateTaxa(data, { name: 'Nota name' }, 'c:beta')).toEqual({ status: 'unresolved', taxa: [{ status: 'unknown', given: 'Nota name' }, { status: 'resolved', concept: 'c:beta', name: 'Gena beta', via: 'id' }] })
    const amb = relateTaxa(data, { name: 'Shared name' }, 'c:beta')
    expect(amb.status).toBe('unresolved')
    expect(amb.taxa[0]).toMatchObject({ status: 'ambiguous', given: 'Shared name', candidates: [{ concept: 'c:gena', status: 'synonym' }, { concept: 'c:genb', status: 'synonym' }] })
    expect(relateTaxa(data, 'c:nothing', 'c:beta').taxa[0]).toEqual({ status: 'unknown', given: 'c:nothing' })
  })

  it('shows a classification and a phylogeny side by side when they disagree', () => {
    const r = relateTaxa(indexDataset(snapshot([disagreeing])), 'c:alpha', 'c:gamma')
    if (r.status !== 'resolved') throw new Error('unresolved')
    expect(r.classifications.map((c) => c.result)).toMatchObject([{ group: 'c:fam' }, { group: 'c:fam2' }])
    expect(r.phylogenies).toEqual([
      { phylogeny: { id: 'h1', version: '2', title: 'Hypothesis one' }, result: { status: 'found', node: 'ag', hypothesis: { id: 'h1', version: '2' } }, node: { label: 'AG', support: { value: 0.9, method: 'bootstrap' }, tips: 2 } },
    ])
    expect(r.differences).toEqual([
      { classification: 'one', phylogeny: 'h1', kind: 'not-comparable' },
      { classification: 'two', phylogeny: 'h1', kind: 'not-comparable' },
    ])
    const ab = relateTaxa(indexDataset(snapshot([disagreeing])), 'c:alpha', 'c:beta')
    if (ab.status !== 'resolved') throw new Error('unresolved')
    expect(ab.classifications[0]!.result).toMatchObject({ group: 'c:gena' })
    expect(ab.phylogenies[0]!.result).toMatchObject({ status: 'found', node: 'root' })
  })

  it('marks a polytomy, and compares mapped nodes with the shared group', () => {
    const r = relateTaxa(indexDataset(snapshot([polytomy])), 'c:alpha', 'c:beta')
    if (r.status !== 'resolved') throw new Error('unresolved')
    expect(r.phylogenies[0]!.node).toEqual({ concepts: ['c:gena'], tips: 3, polytomy: true })
    expect(r.differences).toEqual([
      { classification: 'one', phylogeny: 'h2', kind: 'same' },
      { classification: 'two', phylogeny: 'h2', kind: 'different' },
    ])
  })

  it('reports an unrooted tree and an unmapped taxon, never matching labels', () => {
    const r = relateTaxa(indexDataset(snapshot([unrooted, missingBeta])), 'c:alpha', 'c:beta')
    if (r.status !== 'resolved') throw new Error('unresolved')
    expect(r.phylogenies.map((p) => p.result)).toEqual([
      { status: 'indeterminate', reason: 'unrooted', hypothesis: { id: 'h3', version: '2' } },
      { status: 'indeterminate', reason: 'unmapped', concepts: ['c:beta'], hypothesis: { id: 'h4', version: '1' } },
    ])
    expect(r.differences).toEqual([])
  })

  it('reports taxa with no shared group in a classification', () => {
    const r = relateTaxa(indexDataset(snapshot()), 'c:alpha', 'c:solo')
    if (r.status !== 'resolved') throw new Error('unresolved')
    expect(r.classifications.map((c) => c.result.status)).toEqual(['none', 'indeterminate'])
    expect(r.classifications[1]!.result).toMatchObject({ reason: 'unknown-concept', ids: ['c:solo'] })
  })
})
