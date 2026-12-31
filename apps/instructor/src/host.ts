/** Everything the instructor window asks of the machine: files the instructor picks and the classroom server. */
import { invoke } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { readFile } from '@tauri-apps/plugin-fs'

import type { LiveState, Status, StudentPack } from './protocol'

export type Host = {
  pickBundle(): Promise<Uint8Array | null>
  /** This machine's local network addresses. */
  addresses(): Promise<string[]>
  start(address: string, pack: StudentPack, state: LiveState): Promise<{ url: string; code: string }>
  setState(state: LiveState): Promise<void>
  setLocked(locked: boolean): Promise<void>
  status(): Promise<Status>
  end(): Promise<void>
  saveCsv(text: string): Promise<void>
}

export const tauriHost: Host = {
  async pickBundle() {
    const path = await open({ multiple: false, filters: [{ name: 'OneTaxonomy bundle', extensions: ['onetaxonomy'] }] })
    return typeof path === 'string' ? readFile(path) : null
  },
  addresses: () => invoke('local_addresses'),
  start: (address, pack, state) => invoke('start_class', { address, pack: JSON.stringify(pack), live: state }),
  setState: (state) => invoke('set_live_state', { live: state }),
  setLocked: (locked) => invoke('set_locked', { locked }),
  status: () => invoke('class_status'),
  end: () => invoke('end_class'),
  // The app opens the save dialog itself, so the window has no permission to write files and names no path.
  saveCsv: (text) => invoke('save_counts', { text }),
}
