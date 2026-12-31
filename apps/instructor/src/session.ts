/** The class session without any UI, files or network, so it can be tested alone. */
import { findMRCA, indexDataset, viewTree, type DatasetIndex, type DatasetSnapshot, type Id, type PhylogenyIndex } from '@extantape/onetaxonomy-core'
import { checkResponse, validateLesson, type LessonDeck, type Question, type Scene } from '@extantape/onetaxonomy-education'
import { readBundle } from '@extantape/onetaxonomy-import'

import { nodeName } from './names'
import type { ClassQuestion, LiveState, StudentPack } from './protocol'

export type Lessons = { snapshot: DatasetSnapshot; decks: LessonDeck[] }

/** A `.onetaxonomy` bundle with an embedded dataset and lessons that fit it. Anything less is refused whole. */
export async function openLessons(bytes: Uint8Array): Promise<Lessons> {
  const read = await readBundle(bytes)
  if (!read.ok) throw new Error(`This bundle is damaged or incomplete, so nothing in it was opened. ${read.problems.map((p) => p.message).join(' ')}`)
  const { bundle } = read
  const snapshot = bundle.snapshots[0]
  if (bundle.manifest.snapshots.length !== 1 || !snapshot) throw new Error('A class needs a bundle that includes exactly one dataset.')
  const decks = bundle.lessons as unknown as LessonDeck[]
  if (!decks.length) throw new Error('This bundle has no lesson in it.')
  const index = indexDataset(snapshot)
  const problems = decks.flatMap((deck) => validateLesson(deck, index).filter((d) => d.severity === 'error').map((d) => `Lesson “${deck.title}”: ${d.message}`))
  if (decks.some((d) => !d.scenes.length)) problems.push('A lesson has no scenes.')
  if (problems.length) throw new Error(problems.join(' '))
  return { snapshot, decks }
}

type Askable = Extract<Question, { kind: 'is-clade' | 'mrca' }> & { scene: Scene; sceneIndex: number }

/** The questions students can answer by choosing. Open questions need typing, which a class never does. */
export function askable(deck: LessonDeck): Askable[] {
  return deck.worksheets.flatMap((w) => {
    const sceneIndex = deck.scenes.findIndex((s) => s.id === w.scene)
    const scene = deck.scenes[sceneIndex]
    return scene ? w.questions.flatMap((q) => (q.kind === 'is-clade' || q.kind === 'mrca' ? [{ ...q, scene, sceneIndex }] : [])) : []
  })
}

export function promptOf(q: Askable, data: DatasetIndex): string {
  if (q.prompt) return q.prompt
  const tree = viewTree(data, q.scene.view) as PhylogenyIndex
  const names = q.members.map((m) => nodeName(data, tree, m)).join(', ')
  return q.kind === 'is-clade' ? `Do ${names} form a clade?` : `Which node is the most recent common ancestor of ${names}?`
}

export function studentPack(snapshot: DatasetSnapshot, deck: LessonDeck): StudentPack {
  const data = indexDataset(snapshot)
  return {
    title: deck.title,
    snapshot,
    // Named fields only, so nothing added to a scene later reaches students by accident.
    scenes: deck.scenes.map(({ id, title, view, camera, annotations, steps }) => ({ id, title, view, ...(camera ? { camera } : {}), annotations, steps })),
    questions: askable(deck).map((q): ClassQuestion => ({ id: q.id, kind: q.kind, members: q.members, prompt: promptOf(q, data), scene: q.sceneIndex })),
  }
}

const CLADE_CHOICES = [
  ['yes', 'Yes'],
  ['no', 'No'],
  ['cant-tell', "Can't tell"],
] as const

export function choicesFor(q: Askable, _deck: LessonDeck, data: DatasetIndex): string[] {
  if (q.kind === 'is-clade') return CLADE_CHOICES.map(([value]) => value)
  return [...(viewTree(data, q.scene.view) as PhylogenyIndex).node.keys()]
}

export type Controls = { scene: number; step: number; explore: boolean; question: Id | null; open: boolean }

export function liveState(deck: LessonDeck, data: DatasetIndex, c: Controls): LiveState {
  const q = askable(deck).find((x) => x.id === c.question)
  // Asking a question puts the class on the scene it is about.
  const scene = q ? q.sceneIndex : c.scene
  const step = scene === c.scene ? c.step : 0
  return { scene, step, explore: c.explore, question: q ? { id: q.id, open: c.open, choices: choicesFor(q, deck, data) } : null }
}

export type ResultRow = { value: string; label: string; count: number; correct: boolean }

const isCorrect = (q: Askable, value: string, data: DatasetIndex) =>
  checkResponse(q, q.kind === 'is-clade' ? { kind: 'is-clade', value: value as 'yes' | 'no' | 'cant-tell' } : { kind: 'mrca', value }, q.scene, data).correct

/** Counts per choice, with the right one marked from the data (never stored in the lesson). */
export function results(q: Askable, counts: Record<string, number>, _deck: LessonDeck, data: DatasetIndex): ResultRow[] {
  const row = (value: string, label: string): ResultRow => ({ value, label, count: counts[value] ?? 0, correct: isCorrect(q, value, data) })
  if (q.kind === 'is-clade') return CLADE_CHOICES.map(([value, label]) => row(value, label))
  const tree = viewTree(data, q.scene.view) as PhylogenyIndex
  const right = findMRCA(tree, q.members)
  const values = new Set([...Object.keys(counts), ...(right.status === 'found' ? [right.node] : [])])
  return [...values].map((v) => row(v, nodeName(data, tree, v))).sort((a, b) => b.count - a.count)
}

/** A spreadsheet runs a cell that starts like a formula, and lesson text comes from a file someone else may have made. */
const cell = (text: string) => `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`

/** The only thing a class can be saved as: counts per question and choice. */
export function resultsCsv(deck: LessonDeck, data: DatasetIndex, tallies: Record<string, Record<string, number>>): string {
  const rows = askable(deck).flatMap((q) =>
    tallies[q.id] ? results(q, tallies[q.id]!, deck, data).map((r) => `${cell(promptOf(q, data))},${cell(r.label)},${r.count},${r.correct ? 'yes' : 'no'}`) : [],
  )
  return ['question,choice,students,correct', ...rows].join('\n') + '\n'
}
