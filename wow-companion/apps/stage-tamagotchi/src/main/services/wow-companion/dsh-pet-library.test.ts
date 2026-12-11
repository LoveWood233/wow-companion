import type { DshPetPack } from '../../../shared/dsh-pet'
import type { DshPetClassSelection } from '../../../shared/wow-class-pets'

import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { DshPetLibrary } from './dsh-pet-library'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

function pack(token: DshPetClassSelection['classToken']): DshPetPack {
  return {
    version: 1,
    id: `wow-class-${token.toLowerCase()}`,
    name: token,
    baseUrl: `dsh-pet://classes/${token.toLowerCase()}/${'a'.repeat(64)}`,
    files: ['idle.webm'],
    animations: { idle: ['idle'], turn: [], drag: [], clicks: [], categories: [] },
  }
}

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'wow-webm-settings-'))
  roots.push(root)
  const directory = join(root, 'pets')
  const installed = new Set(['WARRIOR', 'PRIEST'])
  const start = () => new DshPetLibrary(directory, async token => installed.has(token) ? pack(token) : null)
  return { directory, installed, start, library: start() }
}

describe('last logged-in class for desktop animations', () => {
  it('shows only warrior on a new profile and restores only the recorded login class on the next startup', async () => {
    const { library, start } = await fixture()
    expect(await library.read()).toEqual({ selectedId: 'wow-class-warrior', scale: 1, packs: [pack('WARRIOR')] })
    await library.selectClass({ classToken: 'PRIEST' })
    expect(await start().read()).toEqual({ selectedId: 'wow-class-priest', scale: 1, packs: [pack('PRIEST')] })
  })

  it('keeps display scale from an old profile and ignores its manual pack selection', async () => {
    const { directory, library } = await fixture()
    await mkdir(directory)
    await writeFile(join(directory, 'settings.json'), JSON.stringify({ scale: 1.75, selectedId: 'wow-class-priest' }))
    expect(await library.read()).toEqual({ selectedId: 'wow-class-warrior', scale: 1.75, packs: [pack('WARRIOR')] })
  })

  it('records the class even if its folder is missing and discovers it on the next read', async () => {
    const { library, start, installed } = await fixture()
    const state = await library.selectClass({ classToken: 'MAGE' })
    expect(state).toEqual({ selectedId: 'wow-class-mage', scale: 1, packs: [] })
    const restart = start()
    expect(await restart.read()).toEqual(state)
    installed.add('MAGE')
    expect((await restart.read()).packs).toEqual([pack('MAGE')])
  })

  it('preserves login order and independent scale edits across overlapping requests', async () => {
    const { directory, library, start } = await fixture()
    await Promise.all([library.selectClass({ classToken: 'PRIEST' }), library.configure({ scale: 1.5 }), library.selectClass({ classToken: 'WARRIOR' })])
    expect(JSON.parse(await readFile(join(directory, 'settings.json'), 'utf8'))).toEqual({ lastClassToken: 'WARRIOR', scale: 1.5 })
    expect(await start().read()).toEqual({ selectedId: 'wow-class-warrior', scale: 1.5, packs: [pack('WARRIOR')] })
  })

  it('retries a failed disk write without keeping an unpersisted class in memory', async () => {
    const { directory, library, start } = await fixture()
    await library.selectClass({ classToken: 'WARRIOR' })
    await rename(directory, `${directory}-old`)
    await writeFile(directory, 'unavailable')
    await expect(library.selectClass({ classToken: 'PRIEST' })).rejects.toThrow()
    expect((await library.read()).selectedId).toBe('wow-class-warrior')
    await rm(directory)
    await rename(`${directory}-old`, directory)
    await library.selectClass({ classToken: 'PRIEST' })
    expect((await start().read()).selectedId).toBe('wow-class-priest')
  })
})
