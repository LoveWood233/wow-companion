import type { TtsRequest } from '@wow-companion/pipelines-audio'
import type { GenerationProvider } from '@wow-companion/provider-inference'

import type { BlueBrief, BluePlayer } from '../../shared/wow-blue-posts'
import type { GameVersion } from '../../shared/wow-companion'
import type { CompanionMemoryEntry, CompanionMemoryState } from '../../shared/wow-companion-memory'

import localforage from 'localforage'

import { Playback } from '@wow-companion/pipelines-audio'
import { useLLM } from '@wow-companion/stage-ui/stores/ai/chat-llm/llm'
import { useChatStore } from '@wow-companion/stage-ui/stores/chat'
import { useChatSessionStore } from '@wow-companion/stage-ui/stores/chat/session-store'
import { useModsServerChannelStore } from '@wow-companion/stage-ui/stores/mods/api/channel-server'
import { useContextBridgeStore } from '@wow-companion/stage-ui/stores/mods/api/context-bridge'
import { useProviderConfigStore } from '@wow-companion/stage-ui/stores/providers/config'
import { useProviderStore } from '@wow-companion/stage-ui/stores/providers/provider'
import { useSpeechOutputControlStore } from '@wow-companion/stage-ui/stores/speech-output-control'
import { useVoiceStore } from '@wow-companion/stage-ui/stores/voice'
import { createPinia, disposePinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { render } from 'vitest-browser-vue'
import { defineComponent, h, nextTick } from 'vue'

import stories from './wow-forever-region-stories.json'

import { loadoutStateFixture } from '../../shared/wow-companion-loadout.test-helper'
import { i18n } from '../modules/i18n'
import { useWowChatterSettingsStore } from './wow-chatter-settings'
import { useWowCompanionStore } from './wow-companion'
import { useWowEventPreferencesStore } from './wow-companion-event-preferences'

const ipc = vi.hoisted(() => ({ bluePlayer: vi.fn<(player: BluePlayer | null) => Promise<BlueBrief | null>>(), state: vi.fn(), memory: vi.fn(), capacity: vi.fn(), claim: vi.fn(), setLimit: vi.fn(), activate: vi.fn(), remember: vi.fn(), recall: vi.fn(), checkRecall: vi.fn(), markRecall: vi.fn(), milestone: vi.fn(), unexpected: vi.fn() }))
vi.mock('@wow-companion/electron-vueuse', async (original) => {
  const { createContext } = await import('@moeru/eventa')
  const context = createContext()
  return {
    ...await original<typeof import('@wow-companion/electron-vueuse')>(),
    getElectronEventaContext: () => context,
    useElectronEventaInvoke: (event: { receiveEvent?: { id?: string } }) => {
      switch (event.receiveEvent?.id) {
        case 'eventa:invoke:wow-blue-posts:player-receive': return ipc.bluePlayer
        case 'eventa:invoke:wow-companion:get-receive': return ipc.state
        case 'eventa:invoke:wow-memory:get-receive': return ipc.memory
        case 'eventa:invoke:wow-memory:get-capacity-receive': return ipc.capacity
        case 'eventa:invoke:wow-memory:claim-notice-receive': return ipc.claim
        case 'eventa:invoke:wow-memory:set-limit-receive': return ipc.setLimit
        case 'eventa:invoke:wow-memory:activate-receive': return ipc.activate
        case 'eventa:invoke:wow-memory:remember-receive': return ipc.remember
        case 'eventa:invoke:wow-journal:get-recall-receive': return ipc.recall
        case 'eventa:invoke:wow-journal:check-recall-receive': return ipc.checkRecall
        case 'eventa:invoke:wow-journal:mark-recall-receive': return ipc.markRecall
        case 'eventa:invoke:wow-journal:claim-milestone-receive': return ipc.milestone
        default: return async () => {
          ipc.unexpected(event.receiveEvent?.id)
          throw new Error(`Unexpected IPC ${event.receiveEvent?.id}`)
        }
      }
    },
  }
})

const startedAt = Date.parse('2026-11-02T10:00:00Z')
const combatKey = 'settings/wow-chatter/combat-progress-v1'

async function settle() {
  for (let count = 0; count < 8; count++)
    await Promise.resolve()
  await nextTick()
}

beforeEach(async () => {
  vi.resetAllMocks()
  ipc.bluePlayer.mockResolvedValue(null)
  localStorage.clear()
  await localforage.clear()
})

async function companionFixture(options: { chat?: boolean, speech?: boolean, combats?: number, consumed?: number, emptyMemory?: boolean, capacityFull?: boolean, combat?: boolean, game?: GameVersion, location?: boolean } = {}) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(startedAt)
  const pinia = createPinia()
  setActivePinia(pinia)
  const game = options.game ?? 'retail'
  const state = loadoutStateFixture()
  state.game = game
  state.settings = { ...state.settings, muted: false, zone: options.location ?? false, levelUp: false, death: false, revive: false }
  state.bridge!.snapshot = { ...state.bridge!.snapshot!, loginId: 'real-game-login', combatEnds: options.combats ?? 5, combat: options.combat ?? false }
  state.bridge!.equipmentOffer = null
  state.bridge!.equipmentComparisons = []
  state.bridge!.events = []
  state.bridge!.eventCursor = 0
  const snapshot = state.bridge!.snapshot!
  if (game === 'forever')
    Object.assign(snapshot, { map: 1453, zone: '暴风城', instanceType: 'none', instanceID: null })
  const otherProfile = loadoutStateFixture()
  otherProfile.game = game === 'forever' ? 'retail' : 'forever'
  otherProfile.settings.enabled = false
  otherProfile.bridge!.snapshot!.online = false
  if (options.consumed !== undefined) {
    localStorage.setItem(combatKey, JSON.stringify([{ game, account: snapshot.account, guid: snapshot.guid, loginId: snapshot.loginId, consumed: options.consumed, lastInteractionAt: startedAt }]))
  }
  const modules = {
    consciousness: options.chat === false ? { provider: '', model: '' } : { provider: 'chatter-test-chat', model: 'test-chat' },
    vision: { provider: '', model: '' },
    speech: options.speech === false
      ? { provider: 'speech-noop', model: '', voice_id: '' }
      : { provider: 'chatter-test-speech', model: 'test-speech', voice_id: 'test-voice' },
  }
  localStorage.setItem('wow-companion-card-module-defaults', JSON.stringify(modules))
  localStorage.setItem('wow-companion-cards', JSON.stringify([['default', {
    name: 'Companion',
    version: '1.0',
    systemPrompt: 'You are a calm Warcraft companion.',
    extensions: { wowCompanion: { agents: {}, avatarModels: [], modules } },
  }]]))
  const goal: CompanionMemoryEntry = {
    id: 'current-plan',
    personaId: 'default',
    character: { game, account: snapshot.account, guid: snapshot.guid },
    characterName: snapshot.name,
    kind: 'session-goal',
    source: 'user',
    sourceId: null,
    text: 'Explore the current region.',
    fact: null,
    occurredAt: startedAt,
    updatedAt: startedAt,
    collected: false,
    suppressed: false,
    gameSessionId: snapshot.loginId!,
    chatSessionId: null,
    expiresAt: null,
    expired: false,
  }
  let entries: CompanionMemoryEntry[] = options.emptyMemory ? [] : [goal]
  const capacity = { limit: 1000, used: options.capacityFull ? 1000 : 0, full: options.capacityFull ?? false }
  const memoryState = (): CompanionMemoryState => ({
    personaId: 'default',
    entries: structuredClone(entries),
    relationship: { character: { game, account: snapshot.account, guid: snapshot.guid }, level: 1, interactions: 0, characterLevel: snapshot.level, updatedAt: startedAt },
    storageError: null,
    capacity: { ...capacity },
  })
  ipc.memory.mockImplementation(async () => memoryState())
  ipc.recall.mockResolvedValue(null)
  ipc.checkRecall.mockResolvedValue(true)
  ipc.markRecall.mockResolvedValue(true)
  ipc.capacity.mockImplementation(async () => ({ ...capacity }))
  ipc.claim.mockResolvedValue(true)
  ipc.setLimit.mockImplementation(async () => {
    throw new Error('Unexpected memory limit edit during chatter')
  })
  ipc.activate.mockResolvedValue(undefined)
  ipc.remember.mockImplementation(async () => memoryState())
  ipc.state.mockImplementation(async ({ game: requested }: { game: GameVersion }) => {
    const current = structuredClone(requested === game ? state : otherProfile)
    current.updatedAt = Date.now()
    current.bridge!.lastSeen = new Date().toISOString()
    current.bridge!.ageSeconds = 0
    current.bridge!.snapshot!.tick = Math.floor((Date.now() - startedAt) / 1000) + 1
    return current
  })
  // The actual stores and IndexedDB remain active. Only network, native IPC and audio provider IO are substituted.
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ data: [], models: [], voices: [] })))
  let companion: ReturnType<typeof useWowCompanionStore>
  const host = defineComponent({ setup() {
    useChatStore(pinia)
    useContextBridgeStore(pinia)
    useVoiceStore(pinia)
    companion = useWowCompanionStore(pinia)
    return () => h('div')
  } })
  const screen = await render(host, { global: { plugins: [pinia, i18n] } })
  const preferences = useWowChatterSettingsStore(pinia)
  preferences.regularEnabled = !options.location
  preferences.regularIntervalMinutes = 5
  preferences.combatsRequired = 5
  preferences.sceneryEnabled = false
  preferences.locationEnabled = options.location ?? false
  preferences.questEnabled = false
  const configs = useProviderConfigStore(pinia)
  configs.ensureProvider('chatter-test-chat', 'ollama', { model: 'test-chat' })
  configs.ensureProvider('chatter-test-speech', 'mimo-audio-speech', { model: 'test-speech', voice: 'test-voice' })
  const provider: GenerationProvider = { generation: model => ({ protocol: 'chat-completions', config: { model, baseURL: 'https://example.invalid/' } }) }
  vi.spyOn(useProviderStore(pinia), 'getChatProviderInstance').mockResolvedValue(provider)
  const pendingModels: ReturnType<typeof Promise.withResolvers<string>>[] = []
  let deferred = false
  let reply = 'Warrior, how is your exploration going?'
  const stream = vi.spyOn(useLLM(pinia), 'stream').mockImplementation(async (_model, _provider, _conversation, request) => {
    const pending = Promise.withResolvers<string>()
    pendingModels.push(pending)
    if (!deferred)
      pending.resolve(reply)
    const text = await pending.promise
    await request?.onStreamEvent?.({ type: 'text-delta', text })
    await request?.onStreamEvent?.({ type: 'finish' })
  })
  const sessions = useChatSessionStore(pinia)
  const sessionId = await sessions.createSession('default', { title: 'Companion chatter integration' })
  const voice = useVoiceStore(pinia)
  const synthesize = vi.fn(async (_request: TtsRequest, _signal: AbortSignal) => null)
  const playback = new Playback({ nowMs: () => 0, play: () => ({ done: Promise.resolve({ throughMs: 1 }), stop: async () => ({ throughMs: 0 }) }) })
  const output = vi.fn(() => ({ playback, synthesize }))
  const disconnect = voice.connectOutput(output)
  const controls = useSpeechOutputControlStore(pinia)
  controls.setSpeechMuted(false)
  controls.setSpeechVolume(1)
  const observedUserInput = vi.fn()
  const unregisterInput = useChatStore(pinia).registerUserInputObserver('test:chatter-owner-input', observedUserInput)
  onTestFinished(async () => {
    companion!.stop()
    for (const pending of pendingModels)
      pending.resolve('Late result after test cleanup.')
    await settle()
    unregisterInput()
    disconnect()
    await useContextBridgeStore(pinia).dispose()
    useModsServerChannelStore(pinia).dispose()
    await settle()
    screen.unmount()
    disposePinia(pinia)
    vi.restoreAllMocks()
    vi.useRealTimers()
    localStorage.clear()
    await localforage.clear()
  })
  companion!.start(true)
  await settle()
  await expect.poll(() => companion!.profiles[game].loaded).toBe(true)

  async function refreshAt(time: number) {
    vi.setSystemTime(time)
    await companion!.refresh(game)
    await settle()
  }

  async function observeUntil(time: number) {
    while (Date.now() < time)
      await refreshAt(Math.min(Date.now() + 10_000, time))
  }

  return { companion: companion!, state, snapshot, sessions, sessionId, stream, synthesize, output, preferences, observedUserInput, refreshAt, observeUntil, goal, sendMessage: (text: string, messageId = 'owner-input-memory-limit') => useChatStore(pinia).send({ sessionId, text, messageId }), cancelMessage: () => useChatStore(pinia).cancelTurn({ sessionId, turnId: 'owner-input-memory-limit' }), setMemories: (value: CompanionMemoryEntry[]) => entries = value, removeMemories: () => entries = [], deferModel: () => deferred = true, resolveModel: (text: string) => pendingModels.at(-1)?.resolve(text), setReply: (text: string) => reply = text, progress: () => JSON.parse(localStorage.getItem(combatKey) ?? '[]') as { consumed: number }[] }
}

describe('startup class updates', () => {
  const change = 'Shield Slam damage increased by 5%.'
  beforeEach(() => {
    ipc.bluePlayer.mockImplementation(async player => player && ({
      startedAt,
      fingerprint: 'shield-slam-change',
      personal: {
        ...player,
        source: 'china',
        url: 'https://wow.blizzard.cn/news/1/',
        publishedAt: startedAt - 86_400_000,
        changes: [change],
      },
    }))
  })

  it('waits through combat and shows one local caption without a chat or voice provider', async () => {
    const result = await companionFixture({ game: 'forever', combat: true, chat: false, speech: false, emptyMemory: true })
    await expect.poll(() => ipc.bluePlayer.mock.calls).toEqual([[{ game: 'forever', name: 'Warrior', token: 'WARRIOR' }]])
    const calls = ipc.state.mock.calls.length
    await expect.poll(() => ipc.state.mock.calls.length).toBeGreaterThan(calls)
    expect(result.companion.chatterCaption).toBeFalsy()
    result.snapshot.combat = false
    await result.refreshAt(startedAt + 2000)
    await expect.poll(() => result.companion.chatterCaption).toContain(change)
    expect(result.companion.chatterCaption).toContain('Warrior')
    expect(result.companion.chatterCaption).not.toContain('wow-companion.blue-posts')
    await result.refreshAt(startedAt + 12_000)
    await expect.poll(() => result.companion.chatterCaption).toBeFalsy()
    expect(JSON.parse(localStorage.getItem('wow-companion/blue-receipts-v1') ?? '[]')).toEqual([
      JSON.stringify(['forever', result.snapshot.account, result.snapshot.guid, 'shield-slam-change']),
    ])
    expect(ipc.bluePlayer).toHaveBeenCalledTimes(1)
    expect(result.synthesize).not.toHaveBeenCalled()
    expect(result.stream).not.toHaveBeenCalled()
    expect(result.progress()).toEqual([])
  })

  it('uses configured speech for the official change without requesting generated chat', async () => {
    const result = await companionFixture({ chat: false, emptyMemory: true })
    await expect.poll(() => result.synthesize.mock.calls.map(([request]) => request.text).join(' ')).toContain('Shield Slam')
    expect(result.stream).not.toHaveBeenCalled()
    expect(ipc.bluePlayer).toHaveBeenCalledTimes(1)
  })

  it('does not repeat an update already announced to this character on an earlier launch', async () => {
    const player = loadoutStateFixture().bridge!.snapshot!
    const receipt = JSON.stringify(['retail', player.account, player.guid, 'shield-slam-change'])
    localStorage.setItem('wow-companion/blue-receipts-v1', JSON.stringify([receipt]))
    const result = await companionFixture({ speech: false, emptyMemory: true })
    await expect.poll(() => ipc.bluePlayer.mock.calls.length).toBe(1)
    const calls = ipc.state.mock.calls.length
    await expect.poll(() => ipc.state.mock.calls.length).toBeGreaterThan(calls + 2)
    expect(result.companion.chatterCaption).toBeFalsy()
    expect(result.stream).not.toHaveBeenCalled()
  })
})

describe('affinity ceremony delivery', () => {
  function promote(result: Awaited<ReturnType<typeof companionFixture>>) {
    result.state.affinityMilestone = { character: result.goal.character!, loginId: result.snapshot.loginId!, level: 2, occurredAt: Date.now() }
    ipc.milestone.mockImplementation(async () => {
      const pending = !!result.state.affinityMilestone
      delete result.state.affinityMilestone
      return pending
    })
  }

  it('waits through combat, then speaks once without spending a regular interaction', async () => {
    const result = await companionFixture({ combat: true, emptyMemory: true })
    promote(result)
    await result.refreshAt(startedAt + 1000)
    result.snapshot.combat = false
    result.snapshot.combatEnds = 6
    for (const seconds of [2, 5, 9, 11]) await result.refreshAt(startedAt + seconds * 1000)
    expect(result.stream).not.toHaveBeenCalled()
    await result.refreshAt(startedAt + 12_000)
    await expect.poll(() => ipc.milestone.mock.calls.length).toBe(1)
    await expect.poll(() => result.synthesize.mock.calls.length).toBeGreaterThan(0)
    await result.refreshAt(startedAt + 15_000)
    expect(result.stream).toHaveBeenCalledTimes(1)
    expect(ipc.markRecall).not.toHaveBeenCalled()
    expect(result.progress()).toEqual([])
  })

  it('leaves a muted promotion in the journal and never replays it when unmuted', async () => {
    const result = await companionFixture()
    promote(result)
    result.state.settings.muted = true
    await result.refreshAt(startedAt + 1000)
    await expect.poll(() => ipc.milestone.mock.calls.length).toBe(1)
    result.state.settings.muted = false
    for (const seconds of [4, 8, 12, 16]) await result.refreshAt(startedAt + seconds * 1000)
    expect(result.stream).not.toHaveBeenCalled()
    expect(result.synthesize).not.toHaveBeenCalled()
  })

  it.each([true, false])('uses the shared recall receipt only for a still eligible favorite (eligible %s)', async (eligible) => {
    const result = await companionFixture({ emptyMemory: true, combats: 4, speech: false })
    await result.observeUntil(startedAt + 286_000)
    result.snapshot.combatEnds = 5
    for (const seconds of [290, 294, 298]) await result.refreshAt(startedAt + seconds * 1000)
    promote(result)
    ipc.recall.mockResolvedValue({ id: 'saved-location', token: 'ticket', stage: 2, ownerNote: 'Private note authorized for ordinary chatter only', fact: { kind: 'location', zone: 'Moonbrook' } })
    result.deferModel()
    await result.refreshAt(startedAt + 300_000)
    await expect.poll(() => result.stream.mock.calls.length).toBe(1)
    expect(ipc.recall).toHaveBeenCalledWith(expect.objectContaining({ favoritesOnly: true }))
    expect(JSON.stringify(result.stream.mock.calls[0]?.[2])).not.toContain('Private note authorized for ordinary chatter only')
    expect(ipc.markRecall).not.toHaveBeenCalled()
    ipc.checkRecall.mockResolvedValue(eligible)
    result.resolveModel('Moonbrook feels like an old friend, just as you do.')
    await expect.poll(() => ipc.milestone.mock.calls.length).toBe(1)
    await expect.poll(() => result.companion.chatterCaption.length).toBeGreaterThan(0)
    expect(result.companion.chatterCaption.includes('Moonbrook')).toBe(eligible)
    expect(ipc.markRecall).toHaveBeenCalledTimes(eligible ? 1 : 0)
    expect(result.progress()).toHaveLength(eligible ? 1 : 0)
  })
})

describe('location speech in Forever', () => {
  it('introduces Stranglethorn without citations or an unrelated saved loadout', async () => {
    const result = await companionFixture({ game: 'forever' })
    const { account, guid, session, name, realm } = result.snapshot
    result.state.equipmentLoadouts = {
      entries: [{ account, name, realm, receivedAt: startedAt, loadout: result.state.bridge!.equipmentLoadout! }],
      latestCharacter: { account, guid, session, name, realm, loginObservedAt: startedAt },
      storageError: null,
    }
    result.snapshot.online = false
    await result.refreshAt(startedAt + 1000)

    await result.sendMessage('给我介绍点荆棘谷的背景故事')

    const conversation = JSON.stringify(result.stream.mock.lastCall?.[2])
    expect(result.preferences.locationEnabled).toBe(false)
    expect(conversation).toContain('古拉巴什巨魔遗迹')
    expect(conversation).toContain('藏宝海湾的钓鱼大赛')
    expect(conversation).not.toContain('wuxianwow.com/atlas/1434')
    expect(conversation).not.toContain('last_recorded_snapshot')
    expect(conversation).not.toContain('Test helm')

    await result.sendMessage('我上次记录的装备是什么？', 'explicit-saved-loadout')
    const equipment = JSON.stringify(result.stream.mock.lastCall?.[2])
    expect(equipment).toContain('last_recorded_snapshot')
    expect(equipment).toContain('Test helm')
  })

  it('switches a manual story request to Ashenvale after a spoken place correction', async () => {
    const result = await companionFixture({ game: 'forever' })
    result.snapshot.online = false
    await result.refreshAt(startedAt + 1000)
    await result.sendMessage('给我介绍点荆棘谷的背景故事')

    await result.sendMessage('是那什么金鸡谷。 金鸡谷。 那算了，灰谷。', 'correct-story-place')

    const turn = result.stream.mock.lastCall?.[2].turns.findLast(turn => turn.type === 'user')
    const evidence = JSON.stringify(turn?.content.filter(content => content.type === 'runtime-context'))
    expect(result.stream).toHaveBeenCalledTimes(2)
    expect(evidence).toContain('灰谷是暗夜精灵的古林')
    expect(evidence).toContain('战歌氏族在东部伐木')
    expect(evidence).not.toContain('wuxianwow.com/atlas/1440')
    expect(evidence).not.toContain('wuxianwow.com/atlas/1434')
  })

  it('plays the local background and anecdote after a stable arrival without a chat model', async () => {
    const result = await companionFixture({ game: 'forever', chat: false, location: true })
    const destination = stories.find(entry => entry.mapId === 1429)!
    expect(destination.anecdote).toBeTruthy()
    Object.assign(result.snapshot, { map: 1429, zone: 'Elwynn Forest' })
    await result.refreshAt(startedAt + 1000)
    expect(result.synthesize).not.toHaveBeenCalled()
    await result.refreshAt(startedAt + 4000)
    await expect.poll(() => result.sessions.messages.at(-1)?.content).toBe(
      `${destination.name}。 ${destination.background} ${destination.anecdote}`,
    )
    await expect.poll(() => result.synthesize.mock.calls.map(([request]) => request.text).join('')).toContain(destination.name)
    expect(result.stream).not.toHaveBeenCalled()
    await result.refreshAt(startedAt + 65_000)
    expect(result.sessions.messages.filter(message => message.role === 'assistant' && message.proactive?.turnId.startsWith('wow-location:'))).toHaveLength(1)
  })
})

it('passes only location facts and narration guidance to the Retail arrival model', async () => {
  const result = await companionFixture({ game: 'retail', location: true })
  Object.assign(result.snapshot, { map: 37, zone: 'Elwynn Forest', instanceType: 'none', instanceID: null })
  await result.refreshAt(startedAt + 1000)
  await result.refreshAt(startedAt + 4000)
  await expect.poll(() => result.stream.mock.calls.length).toBe(1)

  const conversation = result.stream.mock.lastCall?.[2]
  expect(JSON.stringify(conversation)).toContain('Speak only about the location')
  const observation = conversation?.turns.find(turn => turn.id === 'location-observation')
  if (observation?.type !== 'user')
    throw new Error('Missing the location observation sent to the model')
  const details = observation.content.find(part => part.type === 'text')?.text
  const data: unknown = JSON.parse(details ?? '{}')
  expect(data).toMatchObject({ reference: { facts: [expect.stringContaining('Goldshire')] } })
  expect(data).not.toHaveProperty('reference.sources')
  expect(data).not.toHaveProperty('location.level')
})

describe('fixed game notices with the shared voice owner', () => {
  it.each(['silent', 'caption'] as const)('applies the %s event preference to a live level increase with speech configured', async (mode) => {
    const result = await companionFixture()
    useWowEventPreferencesStore().setMode(result.goal.character!, 'level', mode)
    result.state.settings.levelUp = true
    result.snapshot.level++
    result.state.bridge!.events = [{ id: 1, type: 'level_up', timestamp: new Date(startedAt + 1000).toISOString(), title: 'Level up', detail: '', snapshot: structuredClone(result.snapshot), demo: false }]
    result.state.bridge!.eventCursor = 1
    await result.refreshAt(startedAt + 1000)
    expect(result.companion.chatterCaption).toBe(mode === 'silent' ? '' : i18n.global.t('wow-companion.event-preferences.short-level_up', { player: result.snapshot.name, level: result.snapshot.level }))
    expect(result.synthesize).not.toHaveBeenCalled()
    expect(result.stream).not.toHaveBeenCalled()
  })

  it('quiets the current player from owner chat, still accepts manual conversation, and waits for a fresh interval on resume', async () => {
    const result = await companionFixture({ speech: false })
    const settings = useWowEventPreferencesStore()
    const character = result.goal.character!
    await result.sendMessage('安静一会儿', 'quiet-command')
    expect(settings.quiet(character, result.snapshot.loginId)).toBe(true)
    await result.sendMessage('我现在几级？', 'manual-while-quiet')
    expect(JSON.stringify(result.stream.mock.lastCall?.[2])).toContain('Stay understated')
    expect(result.observedUserInput.mock.calls).toHaveLength(2)
    expect(result.stream).toHaveBeenCalledTimes(2)
    await result.observeUntil(startedAt + 500_000)
    expect(result.stream).toHaveBeenCalledTimes(2)
    expect(result.progress()).toEqual([])
    await result.sendMessage('可以聊天了', 'resume-command')
    result.setReply('The road is open for a quiet stroll.')
    expect(settings.quiet(character, result.snapshot.loginId)).toBe(false)
    await result.refreshAt(startedAt + 500_100)
    expect(result.stream).toHaveBeenCalledTimes(3)
    await result.observeUntil(startedAt + 800_100)
    await expect.poll(() => result.progress()[0]?.consumed).toBe(5)
  })

  it('speaks a level event without a chat model or a model request', async () => {
    const result = await companionFixture({ chat: false })
    result.state.settings.levelUp = true
    result.snapshot.level++
    result.state.bridge!.events = [{ id: 1, type: 'level_up', timestamp: new Date(startedAt + 1000).toISOString(), title: 'Level up', detail: '', snapshot: structuredClone(result.snapshot), demo: false }]
    result.state.bridge!.eventCursor = 1
    await result.refreshAt(startedAt + 1000)
    await expect.poll(() => result.synthesize.mock.calls.map(([request]) => request.text).join(' ')).toContain(String(result.snapshot.level))
    expect(result.synthesize.mock.calls.map(([request]) => request.text).join(' ')).toContain(result.snapshot.name)
    expect(result.stream).not.toHaveBeenCalled()
  })

  it('varies offline celebrations after delivery, keeping the exact name and level', async () => {
    const result = await companionFixture({ chat: false, speech: false })
    result.state.settings.levelUp = true
    for (const id of [1, 2, 3]) {
      const time = startedAt + id * 600_000
      result.snapshot.level++
      result.state.bridge!.events = [{ id, type: 'level_up', timestamp: new Date(time).toISOString(), title: 'Level up', detail: '', snapshot: structuredClone(result.snapshot), demo: false }]
      result.state.bridge!.eventCursor = id
      await result.refreshAt(time)
      const key = id === 2 ? 'another-level_up' : 'level_up'
      const text = i18n.global.t(`wow-companion.fixed-notices.${key}`, { player: result.snapshot.name, level: result.snapshot.level })
      expect(text).toContain(result.snapshot.name)
      expect(text).toContain(String(result.snapshot.level))
      expect(result.companion.chatterCaption).toBe(text)
      await result.refreshAt(time + 9000)
    }
    expect(result.stream).not.toHaveBeenCalled()
    expect(result.synthesize).not.toHaveBeenCalled()
  })

  it('speaks the area level warning before the location story without a model request', async () => {
    const result = await companionFixture({ game: 'forever', chat: false, location: true })
    const previousLocale = i18n.global.locale.value
    onTestFinished(() => {
      i18n.global.locale.value = previousLocale
    })
    i18n.global.locale.value = 'zh-Hans'
    Object.assign(result.snapshot, { map: 1434, zone: '荆棘谷', level: 27 })
    const current = structuredClone(result.snapshot)
    result.state.bridge!.events = [
      { id: 1, type: 'zone', timestamp: new Date(startedAt + 1000).toISOString(), title: 'Area', detail: '', snapshot: current, demo: false },
      { id: 2, type: 'level_gate', playerLevel: 29, minimumLevel: 30, timestamp: new Date(startedAt + 1000).toISOString(), title: 'Warning', detail: '', snapshot: current, demo: false },
    ]
    result.state.bridge!.eventCursor = 2
    await result.refreshAt(startedAt + 1000)
    const text = '前面的区域，以后再来探索吧'
    await expect.poll(() => result.sessions.messages.at(-1)?.content).toBe(text)
    await expect.poll(() => result.synthesize.mock.calls.map(([request]) => request.text).join('')).toContain(text)
    await result.refreshAt(startedAt + 4000)
    await expect.poll(() => result.sessions.messages.at(-1)?.content).toContain('古拉巴什巨魔')
    expect(result.sessions.messages.filter(message => message.content === text)).toHaveLength(1)
    expect(result.stream).not.toHaveBeenCalled()
  })

  it('speaks the measured low-health alert during combat without invoking the chat model', async () => {
    const result = await companionFixture({ chat: false, speech: true })
    useWowEventPreferencesStore().setQuiet(result.goal.character!, result.snapshot.loginId!, 'login')
    result.snapshot.combat = true
    result.state.settings.quietInCombat = true
    result.state.bridge!.events = [{ id: 1, type: 'low_health', healthPercent: 19, timestamp: new Date(startedAt + 1000).toISOString(), title: 'Low health', detail: '', snapshot: structuredClone(result.snapshot), demo: false }]
    result.state.bridge!.eventCursor = 1
    await result.refreshAt(startedAt + 1000)
    await expect.poll(() => result.synthesize.mock.calls.map(([request]) => request.text).join(' ')).toContain('19')
    await settle()
    const requests = result.synthesize.mock.calls.length
    await result.refreshAt(startedAt + 2000)
    expect(result.synthesize).toHaveBeenCalledTimes(requests)
    expect(result.stream).not.toHaveBeenCalled()
  })

  it.each(['Copper Ore', null])('announces selected materials with the observed quantity and name %s', async (itemName) => {
    const result = await companionFixture({ chat: false, speech: false })
    result.state.settings.lootMaterials = true
    result.state.bridge!.events = [{ id: 1, type: 'loot', lootCategory: 'material', itemId: 2770, itemName, quantity: 2, timestamp: new Date(startedAt + 1000).toISOString(), title: 'Loot', detail: '', snapshot: structuredClone(result.snapshot), demo: false }]
    result.state.bridge!.eventCursor = 1
    await result.refreshAt(startedAt + 1000)
    expect(result.companion.chatterCaption).toBe(i18n.global.t(itemName ? 'wow-companion.fixed-notices.loot' : 'wow-companion.fixed-notices.loot-unknown', { item: itemName }, 2))
    expect(result.stream).not.toHaveBeenCalled()
  })

  it('speaks only a selected quest pickup and keeps the other items in the event log', async () => {
    const result = await companionFixture({ chat: false, speech: true })
    result.state.settings.lootQuestItems = true
    const bridge = result.state.bridge!
    const pickup = { type: 'loot' as const, quantity: 1, timestamp: new Date(startedAt + 1000).toISOString(), title: 'Loot', detail: '', snapshot: structuredClone(result.snapshot), demo: false }
    bridge.events = [
      { ...pickup, id: 1, itemId: 10, itemName: 'Sealed Letter', lootCategory: 'quest' },
      { ...pickup, id: 2, itemId: 11, itemName: 'Copper Ore', lootCategory: 'material' },
      { ...pickup, id: 3, itemId: 12, itemName: 'Old Boots', lootCategory: 'equipment' },
      { ...pickup, id: 4, itemId: 13, itemName: 'Food', lootCategory: 'other' },
    ]
    bridge.eventCursor = 4
    await result.refreshAt(startedAt + 1000)
    const spoken = () => result.synthesize.mock.calls.map(([request]) => request.text).join(' ')
    await expect.poll(spoken).toContain('Sealed Letter')
    expect(spoken()).not.toMatch(/Copper Ore|Old Boots|Food/)
    expect(result.companion.profiles[result.state.game].state.bridge?.events).toHaveLength(4)
    expect(result.stream).not.toHaveBeenCalled()
  })

  it('shows a death notice without speech and clears it after eight seconds', async () => {
    const result = await companionFixture({ chat: false, speech: false })
    result.state.settings.death = true
    result.snapshot.dead = true
    result.state.bridge!.events = [{ id: 1, type: 'death', timestamp: new Date(startedAt + 1000).toISOString(), title: 'Death', detail: '', snapshot: structuredClone(result.snapshot), demo: false }]
    result.state.bridge!.eventCursor = 1
    await result.refreshAt(startedAt + 1000)
    expect(result.companion.chatterCaption).toBe(i18n.global.t('wow-companion.fixed-notices.death', { player: result.snapshot.name }))
    await result.refreshAt(startedAt + 9001)
    expect(result.companion.chatterCaption).toBe('')
    expect(result.synthesize).not.toHaveBeenCalled()
    expect(result.stream).not.toHaveBeenCalled()
  })

  it('clears a fixed text notice when another character becomes current', async () => {
    const result = await companionFixture({ speech: false })
    result.state.settings.levelUp = true
    result.snapshot.level++
    result.state.bridge!.events = [{ id: 1, type: 'level_up', timestamp: new Date(startedAt + 1000).toISOString(), title: 'Level up', detail: '', snapshot: structuredClone(result.snapshot), demo: false }]
    result.state.bridge!.eventCursor = 1
    await result.refreshAt(startedAt + 1000)
    expect(result.companion.chatterCaption).toContain(result.snapshot.name)
    result.snapshot.guid = 'Player-next'
    result.snapshot.session = 'new-session'
    result.snapshot.name = 'Next character'
    await result.refreshAt(startedAt + 2000)
    expect(result.companion.chatterCaption).toBe('')
    expect(result.stream).not.toHaveBeenCalled()
  })

  it('reads a calendar reset as a lockout reset without a chat request or replay', async () => {
    const result = await companionFixture({ chat: false })
    result.state.bridge!.calendar = { day: '2026-11-02', items: [{ title: 'Test raid', action: 'reset', when: '2026-11-02 10:00' }] }
    await result.refreshAt(startedAt + 1000)
    await expect.poll(() => result.synthesize.mock.calls.map(([request]) => request.text).join(' ')).toContain('Test raid')
    await settle()
    const text = result.synthesize.mock.calls.map(([request]) => request.text).join(' ')
    expect(text.replaceAll(/\s+/g, '')).toContain(i18n.global.t('wow-companion.fixed-notices.reset', { title: 'Test raid', when: '2026-11-02 10:00' }).replaceAll(/\s+/g, ''))
    const requests = result.synthesize.mock.calls.length
    await result.refreshAt(startedAt + 3000)
    expect(result.synthesize).toHaveBeenCalledTimes(requests)
    expect(result.stream).not.toHaveBeenCalled()
  })

  it('does not speak or display muted fixed events', async () => {
    const result = await companionFixture({ speech: false })
    result.state.settings.levelUp = true
    result.state.settings.muted = true
    result.snapshot.level++
    result.state.bridge!.events = [{ id: 1, type: 'level_up', timestamp: new Date(startedAt + 1000).toISOString(), title: 'Level up', detail: '', snapshot: structuredClone(result.snapshot), demo: false }]
    result.state.bridge!.eventCursor = 1
    await result.refreshAt(startedAt + 1000)
    expect(result.companion.chatterCaption).toBe('')
    expect(result.synthesize).not.toHaveBeenCalled()
    expect(result.stream).not.toHaveBeenCalled()
  })

  it('keeps a failed speech notice as text without repeating the event', async () => {
    const result = await companionFixture({ chat: false })
    result.synthesize.mockRejectedValue(new Error('Synthetic speech service failure'))
    result.state.settings.levelUp = true
    result.snapshot.level++
    result.state.bridge!.events = [{ id: 1, type: 'level_up', timestamp: new Date(startedAt + 1000).toISOString(), title: 'Level up', detail: '', snapshot: structuredClone(result.snapshot), demo: false }]
    result.state.bridge!.eventCursor = 1
    await result.refreshAt(startedAt + 1000)
    await expect.poll(() => result.companion.chatterCaption).toBe(i18n.global.t('wow-companion.fixed-notices.level_up', { player: result.snapshot.name, level: result.snapshot.level }))
    const attempts = result.synthesize.mock.calls.length
    await result.refreshAt(startedAt + 3000)
    expect(result.synthesize).toHaveBeenCalledTimes(attempts)
    await result.refreshAt(startedAt + 10_000)
    expect(result.companion.chatterCaption).toBe('')
    expect(result.stream).not.toHaveBeenCalled()
  })
})

describe('ordinary companion chatter with real store ownership', () => {
  const journal = { id: 'entry-private-id', token: 'private-receipt-token', stage: 4, fact: { kind: 'outdoor-death', zone: 'Elwynn Forest' } }

  it('carries a local mood into the next scheduled turn without quoting owner chat or changing the persona', async () => {
    const result = await companionFixture({ speech: false })
    result.setReply('We made it!')
    await result.sendMessage('我终于通关了！', 'owner-victory')
    expect(JSON.stringify(result.stream.mock.lastCall?.[2])).toContain('Celebrate one concrete success')
    result.setReply('A long day. Take a breath.')
    await result.sendMessage('我有点累了，private-detail-17', 'owner-tired')
    const response = JSON.stringify(result.stream.mock.lastCall?.[2])
    expect(response).toContain('Offer quiet support')
    expect(response).toContain('Follow the recent conversation')
    result.setReply('There is time to enjoy the road.')
    await result.observeUntil(startedAt + 300_000)
    await expect.poll(() => result.progress()[0]?.consumed).toBe(5)
    const prompt = JSON.stringify(result.stream.mock.lastCall?.[2])
    expect(prompt).toContain('calm Warcraft companion')
    expect(prompt).toContain('Offer quiet support')
    expect(prompt).not.toContain('private-detail-17')
    expect(prompt).not.toContain('A long day')
  })

  it.each(['Warrior, how is your exploration going!', 'Ready for more?'])('discards %s after an unanswered question before captions, speech and journal acknowledgement', async (reply) => {
    const result = await companionFixture()
    await result.observeUntil(startedAt + 300_000)
    await expect.poll(() => result.synthesize.mock.calls.length).toBe(1)
    result.snapshot.combatEnds = 10
    result.removeMemories()
    ipc.recall.mockResolvedValue(journal)
    result.setReply(reply)
    await result.observeUntil(startedAt + 610_000)
    await expect.poll(() => result.stream.mock.calls.length).toBe(2)
    await expect.poll(() => result.companion.profiles.retail.responseState).toBe('idle')
    expect(JSON.stringify(result.stream.mock.lastCall?.[2])).toContain('Do not ask another question')
    expect(result.progress()[0]?.consumed).toBe(5)
    expect(ipc.markRecall).not.toHaveBeenCalled()
    expect(result.synthesize).toHaveBeenCalledTimes(1)
    expect(result.sessions.messages.filter(message => message.role === 'assistant' && message.proactive)).toHaveLength(1)
  })

  it('pauses after two unanswered turns, then waits for a new opportunity after the player speaks', async () => {
    const result = await companionFixture({ speech: false })
    await result.observeUntil(startedAt + 300_000)
    await expect.poll(() => result.progress()[0]?.consumed).toBe(5)
    result.snapshot.combatEnds = 10
    result.setMemories([{ ...result.goal, id: 'another', text: 'Try a new recipe.' }])
    result.setReply('A little cooking sounds lovely.')
    await result.observeUntil(startedAt + 600_000)
    await expect.poll(() => result.progress()[0]?.consumed).toBe(10)
    result.snapshot.combatEnds = 15
    result.setMemories([{ ...result.goal, id: 'third', text: 'Visit the city.' }])
    await result.observeUntil(startedAt + 900_000)
    expect(result.stream).toHaveBeenCalledTimes(2)
    expect(result.progress()[0]?.consumed).toBe(10)
    result.setReply('I saved a seat for you.')
    await result.sendMessage('哈哈，逗我一下', 'owner-back')
    expect(JSON.stringify(result.stream.mock.lastCall?.[2])).toContain('small playful aside')
    expect(result.stream).toHaveBeenCalledTimes(3)
    result.setReply('Time for a stroll through town.')
    await result.observeUntil(startedAt + 1_200_000)
    await expect.poll(() => result.progress()[0]?.consumed).toBe(15)
    expect(result.stream).toHaveBeenCalledTimes(4)
    expect(JSON.stringify(result.stream.mock.lastCall?.[2])).not.toContain('Do not ask another question')
  })

  it('sends one scoped journal fact and records it only once the player can see the reply', async () => {
    const result = await companionFixture({ game: 'forever', speech: false })
    result.setMemories([
      { ...result.goal, kind: 'preference', text: 'Please call me Frost.' },
      { ...result.goal, kind: 'experience', text: 'Unrelated private memory' },
      { ...result.goal, kind: 'experience', source: 'game-live', text: 'Unrelated automatic location', fact: { kind: 'location', map: 12, zone: 'Other map', instanceType: 'none' } },
    ])
    ipc.recall.mockResolvedValue(journal)
    let captionAtReceipt = ''
    ipc.markRecall.mockImplementation(async () => {
      captionAtReceipt = result.companion.chatterCaption
      return true
    })
    result.setReply('I remember this place. Take your time, Frost.')
    await result.observeUntil(startedAt + 299_000)
    expect(ipc.recall).not.toHaveBeenCalled()
    await result.refreshAt(startedAt + 300_000)
    await expect.poll(() => ipc.markRecall.mock.calls.length).toBe(1)
    const { account, guid, session, map } = result.snapshot
    const scope = { character: { game: 'forever', account, guid }, personaId: 'default', session, map, instanceType: 'none', instanceID: 0 }
    expect(ipc.recall).toHaveBeenCalledExactlyOnceWith(scope)
    expect(ipc.checkRecall.mock.calls).toEqual(Array.from({ length: 2 }, () => [{ ...scope, id: journal.id, token: journal.token }]))
    expect(ipc.markRecall).toHaveBeenCalledExactlyOnceWith({ ...scope, id: journal.id, token: journal.token })
    const conversation = JSON.stringify(result.stream.mock.lastCall?.[2])
    for (const text of ['Please call me Frost.', 'Elwynn Forest', 'outdoor-death', 'Never count deaths', 'Pick up the thread in a familiar voice', 'calm Warcraft companion'])
      expect(conversation).toContain(text)
    for (const text of ['Unrelated private memory', 'Unrelated automatic location', 'Give the player space.', journal.id, journal.token])
      expect(conversation).not.toContain(text)
    expect(captionAtReceipt).toBe('I remember this place. Take your time, Frost.')
    expect(result.progress()[0]?.consumed).toBe(5)
    expect(result.synthesize).not.toHaveBeenCalled()
  })

  it.each(['silent', 'caption'] as const)('applies death mode %s to scheduled journal recall before synthesis', async (mode) => {
    const result = await companionFixture({ emptyMemory: true })
    useWowEventPreferencesStore().setMode(result.goal.character!, 'death', mode)
    ipc.recall.mockResolvedValue(journal)
    await result.observeUntil(startedAt + 300_000)
    await expect.poll(() => result.companion.profiles.retail.responseState).toBe(mode === 'silent' ? 'idle' : 'submitted')
    expect(result.stream).toHaveBeenCalledTimes(mode === 'silent' ? 0 : 1)
    expect(ipc.markRecall).toHaveBeenCalledTimes(mode === 'silent' ? 0 : 1)
    const request = ipc.recall.mock.lastCall![0]
    expect(request.silentEvents).toEqual(mode === 'silent' ? ['death'] : undefined)
    expect(result.synthesize).not.toHaveBeenCalled()
  })

  it('retries only a failed delivery receipt, using the same ticket without replaying the reply', async () => {
    const result = await companionFixture({ emptyMemory: true })
    ipc.recall.mockResolvedValue(journal)
    ipc.markRecall.mockRejectedValueOnce(new Error('Temporary IPC error'))
    await result.observeUntil(startedAt + 300_000)
    await expect.poll(() => result.synthesize.mock.calls.length).toBe(1)
    expect(ipc.markRecall.mock.calls).toHaveLength(2)
    expect(ipc.markRecall.mock.calls[1]).toEqual(ipc.markRecall.mock.calls[0])
    expect(result.stream).toHaveBeenCalledTimes(1)
    expect(result.sessions.messages.filter(message => message.role === 'assistant' && message.proactive?.source === 'wow-companion-chatter')).toHaveLength(1)
  })

  it('does not retry an invalidated receipt or speak it after it is rejected', async () => {
    const result = await companionFixture({ emptyMemory: true })
    ipc.recall.mockResolvedValue(journal)
    ipc.markRecall.mockResolvedValue(false)
    await result.observeUntil(startedAt + 300_000)
    await expect.poll(() => result.progress()[0]?.consumed).toBe(5)
    expect(ipc.markRecall).toHaveBeenCalledTimes(1)
    expect(result.synthesize).not.toHaveBeenCalled()
  })

  it('blocks a hallucinated loss tally before captions, chat history, voice and acknowledgement', async () => {
    const result = await companionFixture({ emptyMemory: true })
    ipc.recall.mockResolvedValue(journal)
    result.setReply('上次你在这里死了四次。')
    await result.observeUntil(startedAt + 300_000)
    await expect.poll(() => result.companion.profiles.retail.responseState).toBe('idle')
    expect(result.stream).toHaveBeenCalledTimes(1)
    expect(result.companion.chatterCaption).toBe('')
    expect(result.sessions.messages.filter(message => message.role === 'assistant' && message.proactive?.source === 'wow-companion-chatter')).toEqual([])
    expect(result.synthesize).not.toHaveBeenCalled()
    expect(ipc.markRecall).not.toHaveBeenCalled()
    expect(result.progress()).toEqual([])
  })

  it.each(['suppressed', 'scene changed', 'current goal', 'empty reply'] as const)('discards an in-flight journal reply after %s without recording a mention or spending combat progress', async (reason) => {
    const result = await companionFixture({ emptyMemory: true, speech: false })
    ipc.recall.mockResolvedValue(journal)
    result.deferModel()
    await result.observeUntil(startedAt + 300_000)
    await expect.poll(() => result.stream.mock.calls.length).toBe(1)
    expect(ipc.markRecall).not.toHaveBeenCalled()
    if (reason === 'suppressed')
      ipc.checkRecall.mockResolvedValue(false)
    if (reason === 'scene changed') {
      result.snapshot.map++
      await result.refreshAt(startedAt + 301_000)
      ipc.checkRecall.mockResolvedValue(false)
    }
    if (reason === 'current goal')
      result.setMemories([result.goal])
    result.resolveModel(reason === 'empty reply' ? '  ' : 'Obsolete journal recollection.')
    await expect.poll(() => result.companion.profiles.retail.responseState).toBe('idle')
    expect(ipc.markRecall).not.toHaveBeenCalled()
    expect(result.companion.chatterCaption).toBe('')
    expect(result.progress()).toEqual([])
  })

  it('requires five minutes and five addon-observed combat ends before requesting the model', async () => {
    const result = await companionFixture({ combats: 5 })
    await result.observeUntil(startedAt + 299_000)
    expect(result.stream).not.toHaveBeenCalled()
    expect(result.output).not.toHaveBeenCalled()
    await result.refreshAt(startedAt + 300_000)
    await expect.poll(() => result.stream.mock.calls.length).toBe(1)
    await expect.poll(() => result.sessions.messages.filter(message => message.role === 'assistant' && message.proactive?.source === 'wow-companion-chatter').length).toBe(1)
    await expect.poll(() => result.synthesize.mock.calls.length).toBe(1)
    expect(result.stream.mock.calls[0][3]?.supportsTools).toBe(false)
    expect(result.stream.mock.calls[0][3]?.taskTools).toEqual([])
    expect(result.progress()[0]?.consumed).toBe(5)
    expect(ipc.recall).not.toHaveBeenCalled()
  })

  it('does not request the model or spend combat progress below five actual combat ends', async () => {
    const result = await companionFixture({ combats: 4 })
    await result.observeUntil(startedAt + 600_000)
    expect(result.stream).not.toHaveBeenCalled()
    expect(result.output).not.toHaveBeenCalled()
    expect(result.progress()).toEqual([])
  })

  it('counts real elapsed time during combat and waits ten fresh seconds after combat ends', async () => {
    const result = await companionFixture({ combats: 4 })
    await result.observeUntil(startedAt + 240_000)
    result.snapshot.combat = true
    await result.observeUntil(startedAt + 300_000)
    expect(result.stream).not.toHaveBeenCalled()
    result.snapshot.combat = false
    result.snapshot.combatEnds = 5
    await result.refreshAt(startedAt + 301_000)
    await result.refreshAt(startedAt + 310_999)
    expect(result.stream).not.toHaveBeenCalled()
    await result.refreshAt(startedAt + 311_000)
    await expect.poll(() => result.stream.mock.calls.length).toBe(1)
    expect(result.progress()[0]?.consumed).toBe(5)
  })

  it('waits ten seconds after a missed short combat without restarting the elapsed five minutes', async () => {
    const result = await companionFixture({ combats: 4 })
    await result.observeUntil(startedAt + 300_000)
    expect(result.stream).not.toHaveBeenCalled()
    // The addon observed a short combat between two renderer polls.
    result.snapshot.combatEnds = 5
    await result.refreshAt(startedAt + 301_000)
    await result.refreshAt(startedAt + 310_999)
    expect(result.stream).not.toHaveBeenCalled()
    await result.refreshAt(startedAt + 311_000)
    await expect.poll(() => result.stream.mock.calls.length).toBe(1)
    expect(result.progress()[0]?.consumed).toBe(5)
  })

  it('does not request an empty topic or spend previously unconsumed progress', async () => {
    const result = await companionFixture({ combats: 10, consumed: 5, emptyMemory: true })
    await result.observeUntil(startedAt + 600_000)
    expect(result.stream).not.toHaveBeenCalled()
    expect(result.progress()[0]?.consumed).toBe(5)
    expect(result.output).not.toHaveBeenCalled()
  })

  it('continues ordinary chatter after a journal recall and keeps other game memories out of the next prompt', async () => {
    const result = await companionFixture({ game: 'forever', emptyMemory: true, speech: false })
    ipc.recall.mockResolvedValueOnce(journal)
    await result.observeUntil(startedAt + 300_000)
    await expect.poll(() => ipc.markRecall.mock.calls.length).toBe(1)

    const location: CompanionMemoryEntry = {
      ...result.goal,
      id: 'previous-location',
      kind: 'experience',
      source: 'game-live',
      text: 'Another journal event',
      fact: { kind: 'location', map: result.snapshot.map, zone: result.snapshot.zone, instanceType: 'none' },
    }
    result.setMemories([location])
    result.snapshot.combatEnds = 10
    await result.observeUntil(startedAt + 610_000)
    expect(result.stream).toHaveBeenCalledTimes(1)
    expect(result.progress()[0]?.consumed).toBe(5)

    const experience: CompanionMemoryEntry = { ...result.goal, id: 'manual-experience', kind: 'experience', text: 'I finished drawing my companion.' }
    result.setMemories([location, experience])
    result.setReply('That drawing sounds like a lovely keepsake.')
    await result.observeUntil(startedAt + 920_000)
    await expect.poll(() => result.progress()[0]?.consumed).toBe(10)
    expect(result.stream).toHaveBeenCalledTimes(2)
    const prompt = JSON.stringify(result.stream.mock.lastCall?.[2])
    expect(prompt).toContain(experience.text)
    expect(prompt).not.toContain(location.text)
    expect(ipc.markRecall).toHaveBeenCalledTimes(1)
  })

  it.each(['stop', 'disable', 'character', 'memory', 'short combat'] as const)('discards a late model result after %s', async (change) => {
    const result = await companionFixture()
    result.deferModel()
    await result.observeUntil(startedAt + 300_000)
    await expect.poll(() => result.stream.mock.calls.length).toBe(1)
    if (change === 'stop')
      result.companion.stop()
    if (change === 'disable')
      result.preferences.regularEnabled = false
    if (change === 'character') {
      result.snapshot.guid = 'Player-other'
      result.snapshot.session = 'other-ui'
      result.snapshot.loginId = 'other-login'
      await result.refreshAt(startedAt + 301_000)
    }
    if (change === 'memory')
      result.removeMemories()
    if (change === 'short combat') {
      result.snapshot.combatEnds = 6
      await result.refreshAt(startedAt + 301_000)
    }
    result.resolveModel('This old reply must never be spoken.')
    await settle()
    expect(result.output).not.toHaveBeenCalled()
    expect(result.sessions.messages.filter(message => message.role === 'assistant' && message.proactive?.source === 'wow-companion-chatter')).toEqual([])
    expect(result.progress()).toEqual([])
  })

  it('does not repeat the same remembered topic after another five combats', async () => {
    const result = await companionFixture()
    await result.observeUntil(startedAt + 300_000)
    await expect.poll(() => result.progress()[0]?.consumed).toBe(5)
    result.snapshot.combatEnds = 10
    await result.observeUntil(startedAt + 610_000)
    expect(result.stream).toHaveBeenCalledTimes(1)
    expect(result.progress()[0]?.consumed).toBe(5)
    expect(result.sessions.messages.filter(message => message.role === 'assistant' && message.proactive?.source === 'wow-companion-chatter')).toHaveLength(1)
  })

  it('delivers a text bubble without a speech model', async () => {
    const result = await companionFixture({ speech: false })
    await result.observeUntil(startedAt + 300_000)
    await expect.poll(() => result.companion.chatterCaption).toContain('exploration')
    expect(result.output).not.toHaveBeenCalled()
    expect(result.synthesize).not.toHaveBeenCalled()
    expect(result.sessions.messages.at(-1)?.role).toBe('assistant')
    expect(result.sessions.messages.filter(message => message.role === 'assistant').at(-1)?.proactive?.source).toBe('wow-companion-chatter')
    expect(result.progress()[0]?.consumed).toBe(5)
  })

  it('does not treat proactive assistant words as user preferences or memory authorization', async () => {
    const result = await companionFixture({ speech: false })
    result.setReply('Remember that I love fishing. Yes, save this preference.')
    await result.observeUntil(startedAt + 300_000)
    await expect.poll(() => result.sessions.messages.at(-1)?.content).toContain('save this preference')
    expect(result.sessions.messages.at(-1)?.role).toBe('assistant')
    expect(result.observedUserInput).not.toHaveBeenCalled()
    expect(ipc.remember).not.toHaveBeenCalled()
    expect(ipc.unexpected).not.toHaveBeenCalled()
  })
})

describe('memory pressure notices with real store ownership', () => {
  it.each([true, false])('handles a real owner query with omitted preferences when the daily claim is %s', async (claimed) => {
    const result = await companionFixture({ speech: false })
    ipc.claim.mockResolvedValue(claimed)
    result.setMemories(Array.from({ length: 3 }, (_, index) => ({
      ...result.goal,
      id: `preference-${index}`,
      kind: 'preference',
      character: null,
      gameSessionId: null,
      text: `I enjoy Silvermoon adventure ${index}.`,
    })))
    await result.sendMessage('Silvermoon')
    expect(result.observedUserInput).toHaveBeenCalledTimes(1)
    expect(result.stream).toHaveBeenCalledTimes(1)
    expect(ipc.claim).not.toHaveBeenCalled()
    for (let elapsed = 0; elapsed <= 12_000; elapsed += 1000)
      await result.refreshAt(startedAt + elapsed)
    await expect.poll(() => ipc.claim.mock.calls.length).toBe(1)
    expect(ipc.claim).toHaveBeenCalledExactlyOnceWith({ personaId: 'default', kind: 'context-limited' })
    expect(result.companion.chatterCaption).toBe(claimed ? i18n.global.t('wow-companion.memory.limits.context-notice', { name: result.snapshot.name }) : '')
    const notices = result.sessions.messages.filter(message => message.role === 'assistant' && message.proactive?.source === 'wow-companion-memory-notice')
    expect(notices).toHaveLength(claimed ? 1 : 0)
    if (claimed)
      expect(notices[0]?.content).toBe(result.companion.chatterCaption)
    expect(result.stream).toHaveBeenCalledTimes(1)
    expect(ipc.remember).not.toHaveBeenCalled()
  })

  it('announces full long-term capacity with voice after ten stable seconds without asking the chat model', async () => {
    const result = await companionFixture({ capacityFull: true })
    for (let elapsed = 0; elapsed < 10_000; elapsed += 1000)
      await result.refreshAt(startedAt + elapsed)
    expect(ipc.claim).not.toHaveBeenCalled()
    for (let elapsed = 10_000; elapsed <= 12_000; elapsed += 1000)
      await result.refreshAt(startedAt + elapsed)
    await expect.poll(() => result.synthesize.mock.calls.length).toBeGreaterThan(0)
    expect(ipc.claim).toHaveBeenCalledExactlyOnceWith({ personaId: 'default', kind: 'capacity-full' })
    expect(result.stream).not.toHaveBeenCalled()
    const notices = result.sessions.messages.filter(message => message.role === 'assistant' && message.proactive?.source === 'wow-companion-memory-notice')
    expect(notices).toHaveLength(1)
    expect(notices[0]?.role).toBe('assistant')
    expect(notices[0]?.content).toBe(i18n.global.t('wow-companion.memory.limits.capacity-notice', { name: result.snapshot.name }))
    await expect.poll(() => result.synthesize.mock.calls.map(([request]) => request.text).join('')).toContain(result.snapshot.name)
    expect(result.observedUserInput).not.toHaveBeenCalled()
    expect(ipc.remember).not.toHaveBeenCalled()
  })

  it('shows a text bubble without requesting speech when no speech model is configured', async () => {
    const result = await companionFixture({ capacityFull: true, speech: false })
    for (let elapsed = 0; elapsed <= 12_000; elapsed += 1000)
      await result.refreshAt(startedAt + elapsed)
    await expect.poll(() => result.companion.chatterCaption).toBe(i18n.global.t('wow-companion.memory.limits.capacity-notice', { name: result.snapshot.name }))
    expect(result.output).not.toHaveBeenCalled()
    expect(result.synthesize).not.toHaveBeenCalled()
    expect(result.stream).not.toHaveBeenCalled()
    expect(ipc.claim).toHaveBeenCalledTimes(1)
    for (let elapsed = 13_000; elapsed <= 30_000; elapsed += 1000)
      await result.refreshAt(startedAt + elapsed)
    expect(ipc.claim).toHaveBeenCalledTimes(1)
  })

  it('defers a full-capacity notice through combat and waits ten seconds after combat ends', async () => {
    const result = await companionFixture({ capacityFull: true, combat: true })
    for (let elapsed = 0; elapsed <= 15_000; elapsed += 1000)
      await result.refreshAt(startedAt + elapsed)
    expect(ipc.claim).not.toHaveBeenCalled()
    expect(result.output).not.toHaveBeenCalled()
    result.snapshot.combat = false
    result.snapshot.combatEnds = 6
    for (let elapsed = 16_000; elapsed < 26_000; elapsed += 1000)
      await result.refreshAt(startedAt + elapsed)
    expect(ipc.claim).not.toHaveBeenCalled()
    await result.refreshAt(startedAt + 26_000)
    await expect.poll(() => result.synthesize.mock.calls.length).toBeGreaterThan(0)
    expect(ipc.claim).toHaveBeenCalledTimes(1)
    expect(result.stream).not.toHaveBeenCalled()
  })

  it.each(['character switch', 'real owner input'] as const)('does not show a late claim after %s', async (change) => {
    const result = await companionFixture({ capacityFull: true, speech: false })
    const claim = Promise.withResolvers<boolean>()
    ipc.claim.mockReturnValue(claim.promise)
    for (let elapsed = 0; elapsed <= 12_000; elapsed += 1000)
      await result.refreshAt(startedAt + elapsed)
    await expect.poll(() => ipc.claim.mock.calls.length).toBe(1)
    if (change === 'character switch') {
      result.snapshot.guid = 'Player-other'
      result.snapshot.loginId = 'another-game-login'
      await result.refreshAt(startedAt + 13_000)
    }
    else {
      const sending = result.sendMessage('Let us talk about something else.').catch(() => {})
      await expect.poll(() => result.observedUserInput.mock.calls.length).toBe(1)
      await result.cancelMessage()
      await sending
    }
    claim.resolve(true)
    await settle()
    expect(result.companion.chatterCaption).toBe('')
    expect(result.sessions.messages.filter(message => message.role === 'assistant' && message.proactive?.source === 'wow-companion-memory-notice')).toEqual([])
    expect(result.synthesize).not.toHaveBeenCalled()
  })
})
