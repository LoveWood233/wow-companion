import type { DshPetConfigure, DshPetLibraryState } from '../../shared/dsh-pet-library'
import type { DshPetClassSelection } from '../../shared/wow-class-pets'
import type { CompanionState, Snapshot } from '../../shared/wow-companion'

import { createPinia, disposePinia } from 'pinia'
import { parse } from 'valibot'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, shallowRef } from 'vue'

import manifest from '../../shared/dsh-pet-actions.json'

import { dshPetPackSchema } from '../../shared/dsh-pet'
import { defaultSettings } from '../../shared/wow-companion'
import { useDshPetStore } from '../stores/dsh-pet'
import { useWowClassPet } from './use-wow-class-pet'

const native = vi.hoisted(() => ({
  get: vi.fn(),
  configure: vi.fn(),
  selectClass: vi.fn(),
  on: vi.fn<(event: unknown, listener: (payload: { body: DshPetLibraryState }) => void) => () => void>(() => () => {}),
}))
vi.mock('@wow-companion/electron-vueuse', async importOriginal => ({
  ...await importOriginal<typeof import('@wow-companion/electron-vueuse')>(),
  useElectronEventaContext: () => ({ value: { on: native.on } }),
  useElectronEventaInvoke: (event: { receiveEvent?: { id?: string } }) => {
    switch (event.receiveEvent?.id) {
      case 'eventa:invoke:dsh-pet:get-receive': return native.get
      case 'eventa:invoke:dsh-pet:configure-receive': return native.configure
      case 'eventa:invoke:dsh-pet:select-class-receive': return native.selectClass
      default: throw new Error(`Unexpected pet IPC: ${event.receiveEvent?.id}`)
    }
  },
}))

let library: DshPetLibraryState
const cleanups: Array<() => void> = []

beforeEach(() => {
  vi.resetAllMocks()
  vi.useFakeTimers()
  library = { selectedId: manifest.id, scale: 1.25, packs: [parse(dshPetPackSchema, { ...manifest, baseUrl: `dsh-pet://classes/warrior/${'a'.repeat(64)}` })] }
  native.on.mockReturnValue(() => {})
  native.get.mockImplementation(async () => structuredClone(library))
  native.configure.mockImplementation(async (input: DshPetConfigure) => {
    library = { ...library, ...input }
    return structuredClone(library)
  })
  native.selectClass.mockImplementation(async (input: DshPetClassSelection) => classLibrary(input.classToken))
})

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse())
    cleanup()
  vi.useRealTimers()
})

function classLibrary(classToken: string, revision = 'a'.repeat(64)) {
  const directory = classToken.toLowerCase()
  const pack = parse(dshPetPackSchema, {
    ...manifest,
    id: `wow-class-${directory}`,
    name: directory,
    baseUrl: `dsh-pet://classes/${directory}/${revision}`,
  })
  library = { ...library, selectedId: pack.id, packs: [...library.packs.filter(old => old.id !== pack.id), pack] }
  return structuredClone(library)
}

function observed(classToken = 'PRIEST'): CompanionState {
  const snapshot: Snapshot = {
    v: 3,
    session: 'login-1',
    seq: 1,
    tick: 1,
    account: 'account-1',
    guid: 'Player-1',
    name: 'Player',
    realm: 'Realm',
    level: 30,
    class: classToken,
    spec: 0,
    faction: 'Alliance',
    race: 'Human',
    map: 84,
    zone: 'Stormwind',
    combat: false,
    dead: false,
    online: true,
    moneyEpoch: 'money-1',
    copper: 1,
    earned: 0,
    spent: 0,
  }
  return {
    game: 'forever',
    settings: { ...defaultSettings, enabled: true },
    error: null,
    updatedAt: Date.now(),
    bridge: {
      instanceId: 'bridge-1',
      status: 'live',
      source: 'screen',
      lastSeen: new Date().toISOString(),
      ageSeconds: 0,
      snapshot,
      events: [],
      eventCursor: 0,
      equipmentComparisons: [],
      equipmentComparisonError: null,
      equipmentLoadout: null,
      equipmentLoadoutError: null,
      inventory: null,
      inventoryReceivedAt: null,
      inventoryError: null,
      quests: null,
      questsReceivedAt: null,
      questsError: null,
      talents: null,
      talentsReceivedAt: null,
      talentsError: null,
      config: { x: 0, y: 0, cellSize: 1, pollMs: 250, paused: false },
      error: null,
    },
    gold: { accounts: [], storageError: null },
    equipmentHistory: { entries: [], storageError: null },
    equipmentComparisons: { entries: [], storageError: null },
    equipmentLoadouts: { entries: [], latestCharacter: null, storageError: null },
    levelHistory: { characters: [], storageError: null },
  }
}

function host(initial: CompanionState | undefined) {
  const state = shallowRef(initial)
  const pinia = createPinia()
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    setup() {
      useWowClassPet(state)
      return () => h('div')
    },
  })
  app.use(pinia).mount(root)
  const pet = useDshPetStore(pinia)
  cleanups.push(() => {
    app.unmount()
    disposePinia(pinia)
    root.remove()
  })
  return { state, pet }
}

async function settle() {
  await nextTick()
  await vi.advanceTimersByTimeAsync(0)
  await nextTick()
}

describe('live Warcraft class animation selection', () => {
  it.each([
    { game: 'forever', first: 'PRIEST', next: 'SHAMAN' },
    { game: 'retail', first: 'SHAMAN', next: 'MAGE' },
  ] as const)('follows a $first login and switches every action to $next on $game', async ({ game, first, next }) => {
    const env = host({ ...observed(first), game })
    await settle()
    expect(native.selectClass).toHaveBeenCalledExactlyOnceWith({ classToken: first })
    expect(env.pet.pack?.id).toBe(`wow-class-${first.toLowerCase()}`)
    expect(env.pet.pack?.files).toHaveLength(114)
    expect(env.pet.scale).toBe(1.25)
    const nextCharacter = observed(next)
    nextCharacter.bridge!.snapshot!.guid = 'Player-2'
    nextCharacter.bridge!.snapshot!.session = 'login-2'
    env.state.value = { ...nextCharacter, game }
    await settle()
    expect(native.selectClass).toHaveBeenLastCalledWith({ classToken: next })
    expect(env.pet.pack?.id).toBe(`wow-class-${next.toLowerCase()}`)
    expect(env.pet.pack?.baseUrl).toContain(`/${next.toLowerCase()}/`)
    expect(env.pet.pack?.animations).toEqual(manifest.animations)
  })

  it('leaves the stage empty for a missing class and retries after thirty seconds', async () => {
    native.selectClass.mockResolvedValueOnce({ selectedId: 'wow-class-priest', scale: 1.25, packs: [] })
    const env = host(observed())
    await settle()
    expect(env.pet.pack).toBeUndefined()
    expect(env.pet.state.selectedId).toBe('wow-class-priest')
    expect(env.pet.failed).toBe(false)
    await vi.advanceTimersByTimeAsync(29_000)
    env.state.value = observed()
    await settle()
    expect(native.selectClass).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(native.selectClass).toHaveBeenCalledTimes(2)
    expect(env.pet.pack?.id).toBe('wow-class-priest')
  })

  it('ignores demo, offline, stale, paused, disabled and unrecognized observations', async () => {
    const env = host(undefined)
    expect(env.pet.pack).toBeUndefined()
    await env.pet.initialize()
    for (const change of [
      (state: CompanionState) => state.bridge!.source = 'demo',
      (state: CompanionState) => state.bridge!.snapshot!.online = false,
      (state: CompanionState) => state.bridge!.lastSeen = new Date(Date.now() - 6000).toISOString(),
      (state: CompanionState) => state.bridge!.config.paused = true,
      (state: CompanionState) => state.settings.enabled = false,
      (state: CompanionState) => state.bridge!.snapshot!.class = 'unknown',
    ]) {
      const state = observed()
      change(state)
      env.state.value = state
      await settle()
    }
    expect(native.selectClass).not.toHaveBeenCalled()
    expect(env.pet.pack?.id).toBe(manifest.id)
  })

  it('finishes a rapid character change with the newest class after a pending selection', async () => {
    let finish: ((state: DshPetLibraryState) => void) | undefined
    native.selectClass.mockImplementationOnce(() => new Promise<DshPetLibraryState>(resolve => finish = resolve))
    const env = host(observed())
    await settle()
    env.state.value = observed('MAGE')
    await settle()
    finish!(classLibrary('PRIEST'))
    await settle()
    expect(native.selectClass.mock.calls.map(([input]) => input.classToken)).toEqual(['PRIEST', 'MAGE'])
    expect(env.pet.pack?.id).toBe('wow-class-mage')
  })

  it('refreshes the class revision and immediately recognizes a new login', async () => {
    const env = host(observed())
    await settle()
    native.selectClass.mockImplementationOnce(async () => classLibrary('PRIEST', 'b'.repeat(64)))
    await vi.advanceTimersByTimeAsync(29_000)
    env.state.value = observed()
    await vi.advanceTimersByTimeAsync(1000)
    expect(env.pet.pack?.baseUrl).toContain('b'.repeat(64))
    const count = native.selectClass.mock.calls.length
    const second = observed()
    second.bridge!.snapshot!.session = 'login-2'
    env.state.value = second
    await settle()
    expect(native.selectClass).toHaveBeenCalledTimes(count + 1)
    expect(env.pet.pack?.id).toBe('wow-class-priest')
  })

  it('retains the playing pack for unchanged refreshes and scale-only settings', async () => {
    const env = host(observed())
    await settle()
    const active = env.pet.pack
    await vi.advanceTimersByTimeAsync(29_000)
    env.state.value = observed()
    await vi.advanceTimersByTimeAsync(1000)
    expect(native.selectClass).toHaveBeenCalledTimes(2)
    expect(env.pet.pack).toBe(active)
    await env.pet.configure({ scale: 1.5 })
    expect(env.pet.scale).toBe(1.5)
    expect(env.pet.pack).toBe(active)
    const listener = native.on.mock.calls[0]?.[1]
    expect(listener).toBeTypeOf('function')
    listener!({ body: structuredClone(library) })
    expect(env.pet.pack).toBe(active)
  })
})
