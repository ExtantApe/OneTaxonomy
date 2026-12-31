import type { StudentPack, StudentState } from '../src/protocol'

/** The server no longer knows this student: the class ended. */
export class Gone extends Error {}

export type Classroom = {
  joined(): boolean
  join(code: string): Promise<void>
  pack(): Promise<StudentPack>
  state(): Promise<StudentState>
  answer(question: string, value: string): Promise<void>
}

/** The tag lives only in this tab: no cookies, and closing the tab forgets it. */
const KEY = 'onetaxonomy-class-tag'

async function call<T>(path: string, body?: unknown): Promise<T> {
  const token = sessionStorage.getItem(KEY)
  const response = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const json = (await response.json()) as T & { error?: string }
  if (response.status === 401 || response.status === 410) {
    sessionStorage.removeItem(KEY)
    throw new Gone(json.error)
  }
  if (!response.ok) throw new Error(json.error ?? 'Something went wrong')
  return json
}

export const classroom: Classroom = {
  joined: () => sessionStorage.getItem(KEY) !== null,
  join: async (code) => {
    sessionStorage.removeItem(KEY)
    const { token } = await call<{ token: string }>('/api/join', { code })
    sessionStorage.setItem(KEY, token)
  },
  pack: () => call('/api/pack'),
  state: () => call('/api/state'),
  answer: async (question, value) => void (await call('/api/answer', { question, value })),
}
