import type { CompanionState, Snapshot } from '../../shared/wow-companion'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, shallowRef } from 'vue'

import { defaultSettings } from '../../shared/wow-companion'
import { useWowPetActivity } from './use-wow-pet-activity'

const scopes: ReturnType<typeof effectScope>[] = []
beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  scopes.splice(0).forEach(scope => scope.stop())
  vi.useRealTimers()
})

function observed(flags: Pick<Snapshot, 'afk' | 'campfire'>): CompanionState {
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
      snapshot: {
        v: 3,
        session: 'login-1',
        seq: 1,
        tick: 1,
        account: 'account-1',
        guid: 'Player-1',
        name: 'Player',
        realm: 'Realm',
        level: 30,
        class: 'PRIEST',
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
        ...flags,
      },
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

function host(initial: CompanionState) {
  const state = shallowRef<CompanionState | undefined>(initial)
  const scope = effectScope()
  scopes.push(scope)
  const activity = scope.run(() => useWowPetActivity(state))!
  return { state, activity }
}

describe('live player animation activity', () => {
  it('retains unknown AFK for the same player and immediately drops an unknown campfire buff', async () => {
    const value = host(observed({ afk: true, campfire: true }))
    expect(value.activity.value?.afk).toBe(true)
    expect(value.activity.value?.campfire).toBe(true)
    value.state.value = observed({})
    await nextTick()
    expect(value.activity.value?.afk).toBe(true)
    expect(value.activity.value?.campfire).toBeUndefined()
    value.state.value = observed({ afk: false, campfire: false })
    await nextTick()
    expect(value.activity.value?.afk).toBe(false)
    expect(value.activity.value?.campfire).toBe(false)
  })

  it('drops stale or disconnected observations without producing a false return from AFK', async () => {
    const value = host(observed({ afk: true, campfire: true }))
    await vi.advanceTimersByTimeAsync(6000)
    expect(value.activity.value).toBeUndefined()
    value.state.value = observed({ afk: true })
    await nextTick()
    expect(value.activity.value?.afk).toBe(true)
    value.state.value = undefined
    await nextTick()
    expect(value.activity.value).toBeUndefined()
  })

  it('does not carry AFK to another character or accept demo observations', async () => {
    const value = host(observed({ afk: true, campfire: true }))
    const other = observed({})
    other.bridge!.snapshot!.guid = 'Player-2'
    value.state.value = other
    await nextTick()
    expect(value.activity.value?.afk).toBeUndefined()
    expect(value.activity.value?.campfire).toBeUndefined()
    const demo = observed({ afk: true, campfire: true })
    demo.bridge!.source = 'demo'
    value.state.value = demo
    await nextTick()
    expect(value.activity.value).toBeUndefined()
  })
})
