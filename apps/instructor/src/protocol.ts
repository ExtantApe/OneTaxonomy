/** What passes between the instructor's app, the classroom server (server/src/lib.rs) and the student page. */
import type { DatasetSnapshot, Id } from '@extantape/onetaxonomy-core'
import type { Scene } from '@extantape/onetaxonomy-education'

/** The two question kinds a class can answer by choosing. */
export type ClassQuestion = { id: Id; kind: 'is-clade' | 'mrca'; members: Id[]; prompt: string; scene: number }

/** The lesson as students get it: no teacher notes, model answers or authors. */
export type StudentPack = { title: string; snapshot: DatasetSnapshot; scenes: Scene[]; questions: ClassQuestion[] }

export type LiveState = { scene: number; step: number; explore: boolean; question: { id: Id; open: boolean; choices: string[] } | null }

/** `answered` is this student's own choice for the current question. */
export type StudentState = Omit<LiveState, 'question'> & { question: { id: Id; open: boolean } | null; answered: string | null }

export type Status = { joined: number; locked: boolean; tallies: Record<string, Record<string, number>> }
