import { describe, expect, it } from 'vitest'

import { nodeName } from '../src/names'
import { askable, choicesFor, liveState, openLessons, results, resultsCsv, studentPack } from '../src/session'

import { bundle, data, deck, snapshot } from './lesson'

describe('opening a bundle', () => {
  it('gives the dataset and its lessons', async () => {
    const opened = await openLessons(bundle([deck()]))
    expect(opened.snapshot.id).toBe(snapshot.id)
    expect(opened.decks.map((d) => d.title)).toEqual(['Are reptiles a clade?'])
  })
  it('refuses a damaged file, a bundle with no lesson, and a lesson that does not fit', async () => {
    await expect(openLessons(new Uint8Array([1, 2, 3]))).rejects.toThrow(/damaged/)
    await expect(openLessons(bundle([]))).rejects.toThrow(/no lesson/)
    const bad = deck()
    bad.worksheets[0]!.questions.push({ id: 'q9', kind: 'mrca', members: ['nope', 't-aves'] })
    await expect(openLessons(bundle([bad]))).rejects.toThrow(/nope/)
  })
})

describe('what students get', () => {
  const pack = studentPack(snapshot, deck())
  it('leaves out teacher notes, model answers, authors and anything that needs typing', () => {
    const sent = JSON.stringify(pack)
    expect(sent).not.toContain('SECRET')
    expect(sent).not.toContain('A. Teacher')
    expect(pack.questions.map((q) => q.id)).toEqual(['q1', 'q2'])
  })
  it('points each question at its scene', () => {
    expect(pack.questions.map((q) => q.scene)).toEqual([1, 1])
    expect(askable(deck()).map((q) => q.id)).toEqual(['q1', 'q2'])
  })
})

describe('choices and results', () => {
  const d = deck()
  const [isClade, mrca] = askable(d)
  it('offers yes, no and can’t tell, or every node of the tree', () => {
    expect(choicesFor(isClade!, d, data)).toEqual(['yes', 'no', 'cant-tell'])
    expect(choicesFor(mrca!, d, data)).toContain('archosauria')
    expect(choicesFor(mrca!, d, data)).toContain('t-aves')
  })
  it('puts the class on the question’s scene', () => {
    const state = liveState(d, data, { scene: 0, step: 0, explore: false, question: 'q1', open: true })
    expect(state).toMatchObject({ scene: 1, question: { id: 'q1', open: true, choices: ['yes', 'no', 'cant-tell'] } })
    expect(liveState(d, data, { scene: 0, step: 0, explore: true, question: null, open: false })).toEqual({ scene: 0, step: 0, explore: true, question: null })
  })
  it('counts every clade choice and marks the right one from the data', () => {
    expect(results(isClade!, { yes: 3, no: 1 }, d, data)).toEqual([
      { value: 'yes', label: 'Yes', count: 3, correct: true },
      { value: 'no', label: 'No', count: 1, correct: false },
      { value: 'cant-tell', label: "Can't tell", count: 0, correct: false },
    ])
  })
  it('lists the chosen ancestors and always the right one', () => {
    const rows = results(mrca!, { amniota: 2 }, d, data)
    expect(rows.map((r) => [r.value, r.count, r.correct])).toEqual([
      ['amniota', 2, false],
      ['archelosauria', 0, true],
    ])
    expect(rows[0]!.label).toBe('Amniota')
  })
  it('names an unnamed ancestor by what it is the ancestor of', () => {
    const tree = data.phylogeny('archelosauria')
    expect(tree.node.get('sauria')?.concepts ?? []).toEqual([])
    expect(nodeName(data, tree, 'sauria')).toMatch(/^Ancestor of .+, .+ and \d more$/)
  })
  it('exports counts only, safe to open in a spreadsheet', () => {
    const csv = resultsCsv(d, data, { q1: { yes: 2 } })
    expect(csv.split('\n')[0]).toBe('question,choice,students,correct')
    expect(csv).toContain('"Do Crocodylia, Aves form a clade?","Yes",2,yes')
    expect(csv).not.toContain('q2')
    const evil = deck()
    ;(evil.worksheets[0]!.questions[0] as { prompt?: string }).prompt = '=HYPERLINK("x")'
    expect(resultsCsv(evil, data, { q1: { yes: 1 } })).toContain(`"'=HYPERLINK(""x"")"`)
  })
})
