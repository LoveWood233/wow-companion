import type { LeadershipMode, SyncedPiniaRuntime } from 'pinia-plugin-synced'

import { PiniaColada } from '@pinia/colada'
import { createPinia, disposePinia, setActivePinia } from 'pinia'
import { createSyncedPiniaPlugin } from 'pinia-plugin-synced'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'

import { stubModuleFetch } from './__tests__/stub-module-fetch'
import { useWowCompanionCardStore } from './wow-companion-card'

const syncedContexts: Array<{
  pinia: ReturnType<typeof createPinia>
  runtime: SyncedPiniaRuntime
}> = []

vi.mock('vue-i18n', async (importOriginal) => {
  const { createI18n } = await importOriginal<typeof import('vue-i18n')>()
  const { default: messages } = await import('@wow-companion/i18n/locales')
  const i18n = createI18n({ legacy: false, locale: 'en', messages })
  return { useI18n: () => i18n.global }
})

function createSyncedContext(namespace: string, leadership: LeadershipMode) {
  const pinia = createPinia()
  const runtime = createSyncedPiniaPlugin({
    callTimeout: 1000,
    leadership,
    namespace,
  })
  pinia.use(runtime.plugin)
  createApp({}).use(pinia).use(PiniaColada)
  syncedContexts.push({ pinia, runtime })
  return { pinia, runtime }
}

describe('wow-companion cards', () => {
  beforeEach(() => {
    localStorage.clear()
    useI18n().locale.value = 'en'
    stubModuleFetch(async () => Response.json({ voices: [], recommended: {}, data: [] }))
  })

  afterEach(() => {
    for (const context of syncedContexts.splice(0)) {
      context.runtime.dispose()
      disposePinia(context.pinia)
    }
    vi.unstubAllGlobals()
    localStorage.clear()
  })

  it('keeps saved names and descriptions when switching languages', async () => {
    const { pinia, runtime } = createSyncedContext(crypto.randomUUID(), 'leader-only')
    await vi.waitFor(() => expect(runtime.isLeader()).toBe(true))
    const store = useWowCompanionCardStore(pinia)
    await store.initialize()
    const { locale } = useI18n()
    const original = { name: 'WoW Companion', description: store.activeCard?.description }
    expect(store.activeCard).toMatchObject(original)

    locale.value = 'zh-Hans'
    await nextTick()
    expect(store.builtInCard.name).toBe('魔兽陪伴精灵')
    expect(store.builtInCard.description).not.toBe(original.description)
    expect(store.activeCard).toMatchObject(original)

    const edited = { name: 'Luna', description: 'A custom companion', version: '1.0.0' }
    await store.updateCard('default', edited)
    locale.value = 'en'
    await nextTick()
    expect(store.activeCardId).toBe('default')
    expect(store.activeCard).toMatchObject(edited)
  })

  it('routes a follower policy update through the leader once', async () => {
    const namespace = `wow-companion-card-controls:${crypto.randomUUID()}`
    const leaderContext = createSyncedContext(namespace, 'leader-only')
    await vi.waitFor(() => expect(leaderContext.runtime.isLeader()).toBe(true))

    setActivePinia(leaderContext.pinia)
    const leaderStore = useWowCompanionCardStore()
    await leaderStore.initialize()

    const followerContext = createSyncedContext(namespace, 'follower-only')
    setActivePinia(followerContext.pinia)
    const followerStore = useWowCompanionCardStore()
    await vi.waitFor(() => expect(followerContext.runtime.getLeaderId()).toBe(leaderContext.runtime.participantId))
    await vi.waitFor(() => expect(followerStore.cards.has('default')).toBe(true))

    let leaderActions = 0
    let followerActions = 0
    leaderStore.$onAction(({ name }) => {
      if (name === 'updateLive2DControlPolicy')
        leaderActions += 1
    })
    followerStore.$onAction(({ name }) => {
      if (name === 'updateLive2DControlPolicy')
        followerActions += 1
    })

    const policy = {
      disabledExpressions: ['sad'],
      disabledMotions: ['idle.motion3.json'],
    }
    await followerStore.updateLive2DControlPolicy('default', 'default-live2d-avatar-model', policy)

    await vi.waitFor(() => {
      expect(followerStore.selectedAvatarModel?.type).toBe('live2d')
      if (followerStore.selectedAvatarModel?.type === 'live2d')
        expect(followerStore.selectedAvatarModel.config.controls).toEqual(policy)
    })

    expect(leaderStore.selectedAvatarModel?.type).toBe('live2d')
    if (leaderStore.selectedAvatarModel?.type === 'live2d')
      expect(leaderStore.selectedAvatarModel.config.controls).toEqual(policy)
    expect(leaderActions).toBe(1)
    expect(followerActions).toBe(0)
  })
})
