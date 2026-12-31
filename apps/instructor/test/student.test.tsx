// @vitest-environment jsdom
// The student page in jsdom with a fake classroom server. Not a real phone, browser or VoiceOver.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { StudentState } from '../src/protocol'
import { liveState, studentPack } from '../src/session'
import { Student } from '../student/Student'
import { Gone, type Classroom } from '../student/api'
import { data, deck, snapshot } from './lesson'

let state: StudentState
const sent: [string, string][] = []
let gone = false
let classroomDown = false
const at = (question: string | null, more: Partial<StudentState> = {}): StudentState => ({
  ...liveState(deck(), data, { scene: 0, step: 0, explore: false, question, open: true }),
  answered: null,
  ...more,
})
const classroom: Classroom = {
  joined: () => false,
  join: vi.fn(async (code: string) => {
    if (code !== 'ABC234') throw new Error("That code isn't right")
  }),
  pack: async () => studentPack(snapshot, deck()),
  state: async () => {
    if (gone) throw new Gone()
    if (classroomDown) throw new TypeError('Failed to fetch')
    return state
  },
  answer: async (q, v) => {
    sent.push([q, v])
  },
}
const tick = () => act(async () => void (await vi.advanceTimersByTimeAsync(1100)))

beforeEach(() => {
  vi.useFakeTimers()
  state = at(null)
  sent.length = 0
  gone = false
  classroomDown = false
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

async function join() {
  render(<Student classroom={classroom} code="ABC234" />)
  fireEvent.click(screen.getByRole('button', { name: 'Join' }))
  await tick()
}

describe('the student page', () => {
  it('joins with the code and says when it is wrong, asking for nothing else', async () => {
    render(<Student classroom={classroom} code="" />)
    expect(screen.getAllByRole('textbox')).toHaveLength(1)
    fireEvent.change(screen.getByLabelText('Class code'), { target: { value: 'ZZZZZZ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Join' }))
    await tick()
    expect(screen.getByRole('alert').textContent).toContain("isn't right")
  })

  it('follows the instructor from scene to scene', async () => {
    await join()
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('First')
    state = { ...state, scene: 1 }
    await tick()
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Second')
    expect(screen.queryByRole('button', { name: 'Explore on my own' })).toBeNull()
  })

  it('lets students explore only when the instructor allows it', async () => {
    await join()
    state = { ...state, explore: true }
    await tick()
    fireEvent.click(screen.getByRole('button', { name: 'Explore on my own' }))
    expect(screen.getByRole('button', { name: 'Follow the class' })).toBeTruthy()
    state = { ...state, explore: false }
    await tick()
    expect(screen.queryByRole('button', { name: 'Follow the class' })).toBeNull()
  })

  it('explores by folding branches, with nothing to type and no name asked', async () => {
    state = at(null, { explore: true })
    await join()
    fireEvent.click(screen.getByRole('button', { name: 'Explore on my own' }))
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Propose changes' })).toBeNull()
    const tree = screen.getByRole('tree', { name: 'First' })
    expect(within(tree).getByText('Mammalia')).toBeTruthy()
    fireEvent.click(tree.querySelector('.ot-outline-twisty')!)
    expect(within(tree).queryByText('Mammalia')).toBeNull()
  })

  it('tells unnamed ancestors apart in the list', async () => {
    state = at('q2')
    await join()
    expect(screen.getByRole('tree', { name: 'Choose a node' }).textContent).toMatch(/Ancestor ?of Squamata/)
  })

  it('sends a clade answer as a choice, with no box to type in', async () => {
    state = at('q1')
    await join()
    expect(screen.getByText('Do Crocodylia, Aves form a clade?')).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'No' }))
    await tick()
    expect(sent).toEqual([['q1', 'no']])
  })

  it('answers a common-ancestor question by choosing a node in the outline', async () => {
    state = at('q2')
    await join()
    const send = screen.getByRole('button', { name: 'Send answer' }) as HTMLButtonElement
    expect(send.disabled).toBe(true)
    fireEvent.click(within(screen.getByRole('tree', { name: 'Choose a node' })).getAllByText('Amniota')[0]!)
    fireEvent.click(send)
    await tick()
    expect(sent).toEqual([['q2', 'amniota']])
  })

  it('takes no more answers once the question is closed', async () => {
    state = at('q1')
    state.question!.open = false
    await join()
    expect((screen.getByRole('button', { name: 'Yes' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('says the class may have ended when it can no longer be reached, and stops offering answers', async () => {
    state = at('q1', { answered: 'yes' })
    await join()
    classroomDown = true
    await tick()
    expect(screen.getByRole('status').textContent).toContain('may have ended')
    expect((screen.getByRole('button', { name: 'Yes' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByText(/until answers close/)).toBeNull()
  })

  it('says when the class has ended', async () => {
    await join()
    gone = true
    await tick()
    expect(screen.getByRole('status').textContent).toContain('ended')
  })
})
