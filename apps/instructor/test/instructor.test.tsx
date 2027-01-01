// @vitest-environment jsdom
// The instructor window in jsdom with a fake host in place of Tauri. Not the built Mac app.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from '../src/App'
import type { Host } from '../src/host'
import type { LiveState, Status, StudentPack } from '../src/protocol'
import { bundle, deck } from './lesson'

let pushed: LiveState[] = []
let started: { pack: StudentPack; state: LiveState } | null = null
let status: Status
const saved: string[] = []
const host: Host = {
  pickBundle: async () => bundle([deck()]),
  addresses: async () => ['192.168.1.20'],
  start: async (_address, pack, state) => {
    started = { pack, state }
    return { url: 'http://192.168.1.20:5000', code: 'ABC234' }
  },
  setState: async (s) => void pushed.push(s),
  setLocked: async (locked) => void (status = { ...status, locked }),
  status: async () => status,
  end: vi.fn(async () => undefined),
  saveCsv: async (text) => void saved.push(text),
}
const tick = () => act(async () => void (await vi.advanceTimersByTimeAsync(1100)))
const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }))
  await tick()
}

beforeEach(() => {
  vi.useFakeTimers()
  pushed = []
  started = null
  saved.length = 0
  status = { joined: 0, locked: false, tallies: {} }
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

async function startClass() {
  render(<App host={host} />)
  await press('Open a bundle…')
  await press('Start the class')
}

describe('the instructor window', () => {
  it('opens a bundle, starts a class and shows how to join', async () => {
    await startClass()
    expect(screen.getByText('ABC234')).toBeTruthy()
    expect(screen.getByText('http://192.168.1.20:5000')).toBeTruthy()
    expect(screen.getByRole('img', { name: 'QR code to join the class' })).toBeTruthy()
    expect(JSON.stringify(started!.pack)).not.toContain('SECRET')
    status = { ...status, joined: 3 }
    await tick()
    expect(screen.getByText('3 students joined')).toBeTruthy()
  })

  it('moves the class and lets them explore', async () => {
    await startClass()
    await press('Next')
    expect(pushed.at(-1)).toMatchObject({ scene: 1 })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Students may explore' }))
    await tick()
    expect(pushed.at(-1)).toMatchObject({ explore: true })
  })

  it('asks a question, counts answers, and marks the right one only when told to', async () => {
    await startClass()
    await press('Ask: Do Crocodylia, Aves form a clade?')
    expect(pushed.at(-1)).toMatchObject({ scene: 1, question: { id: 'q1', open: true } })
    status = { ...status, joined: 3, tallies: { q1: { yes: 2, no: 1 } } }
    await tick()
    const table = screen.getByRole('table')
    expect(within(table).getByRole('row', { name: /^Yes 2/ })).toBeTruthy()
    expect(within(table).queryByText('Right answer')).toBeNull()
    await press('Close answers')
    expect(pushed.at(-1)).toMatchObject({ question: { id: 'q1', open: false } })
    await press('Show the right answer')
    expect(screen.getByRole('table').textContent).toContain('Right answer')
  })

  it('locks the room, saves counts only, and clears everything at the end', async () => {
    await startClass()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Lock the room' }))
    await tick()
    expect(status.locked).toBe(true)
    status = { ...status, tallies: { q1: { yes: 2 } } }
    await tick()
    await press('Save counts…')
    expect(saved[0]).toContain('question,choice,students,correct')
    await press('End class')
    await press('End class and clear')
    expect(host.end).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Start the class' })).toBeTruthy()
    expect(screen.queryByText('ABC234')).toBeNull()
  })
})
