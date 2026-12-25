import type { TtsRequest } from '@wow-companion/pipelines-audio'
import type { GenerationProvider } from '@wow-companion/provider-inference'

import type { CompanionState, GameVersion, Snapshot } from '../../../shared/wow-companion'
import type { EquipmentRecord } from '../../../shared/wow-companion-equipment'
import type { EquipmentHistoryEntry } from '../../../shared/wow-companion-equipment-history'
import type { EquipmentSwap } from '../../../shared/wow-companion-equipment-swaps'
import type { LevelHistoryCharacter } from '../../../shared/wow-companion-level-history'
import type { CompanionMemoryState, MemoryScope } from '../../../shared/wow-companion-memory'

import { Playback } from '@wow-companion/pipelines-audio'
import { useLLM } from '@wow-companion/stage-ui/stores/ai/chat-llm/llm'
import { useChatStore } from '@wow-companion/stage-ui/stores/chat'
import { useChatContextStore } from '@wow-companion/stage-ui/stores/chat/context-store'
import { useChatSessionStore } from '@wow-companion/stage-ui/stores/chat/session-store'
import { useContextBridgeStore } from '@wow-companion/stage-ui/stores/mods/api/context-bridge'
import { useWowCompanionCardStore } from '@wow-companion/stage-ui/stores/modules/wow-companion-card'
import { useProviderConfigStore } from '@wow-companion/stage-ui/stores/providers/config'
import { useProviderStore } from '@wow-companion/stage-ui/stores/providers/provider'
import { useSpeechOutputControlStore } from '@wow-companion/stage-ui/stores/speech-output-control'
import { useVoiceStore } from '@wow-companion/stage-ui/stores/voice'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { render } from 'vitest-browser-vue'
import { page } from 'vitest/browser'
import { defineComponent, h, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { parse } from 'yaml'

import enMessages from '../../../../../../packages/i18n/src/locales/en/wow-companion.yaml?raw'
import zhMessages from '../../../../../../packages/i18n/src/locales/zh-Hans/wow-companion.yaml?raw'
import WowCompanionForever from './wow-companion-forever.vue'
import WowCompanion from './wow-companion.vue'
import WowMemories from './wow-memories.vue'

import { defaultSettings } from '../../../shared/wow-companion'
import { comparisonFixture } from '../../../shared/wow-companion-comparison.test-helper'
import { loadoutFixture } from '../../../shared/wow-companion-loadout.test-helper'
import { i18n } from '../../modules/i18n'
import { useWowChatterSettingsStore } from '../../stores/wow-chatter-settings'
import { useWowCompanionStore } from '../../stores/wow-companion'
import { useWowEventPreferencesStore } from '../../stores/wow-companion-event-preferences'
import { useWowPlayerAddressSettingsStore } from '../../stores/wow-player-address-settings'

import '@unocss/reset/tailwind.css'
import 'virtual:uno.css'

const invokeMocks = vi.hoisted(() => ({
  getState: vi.fn(),
  reconnect: vi.fn(),
  setAccountName: vi.fn(),
  setSettings: vi.fn(),
  setCapture: vi.fn(),
  demo: vi.fn(),
  screenshot: vi.fn(),
  memoryGet: vi.fn(),
  memoryCapacity: vi.fn(),
  memoryClaimNotice: vi.fn(),
  memorySetLimit: vi.fn(),
  memoryActivate: vi.fn(),
  memoryRemember: vi.fn(),
  memoryEdit: vi.fn(),
  memoryCollect: vi.fn(),
  memoryCollectEquipment: vi.fn(),
  memorySuppress: vi.fn(),
  memoryForget: vi.fn(),
  memoryClear: vi.fn(),
  itemStorageQuery: vi.fn(),
  itemStorageClear: vi.fn(),
}))

vi.mock('@wow-companion/electron-vueuse', async (importOriginal) => {
  const { createContext } = await import('@moeru/eventa')
  const context = createContext()
  return {
    ...await importOriginal<typeof import('@wow-companion/electron-vueuse')>(),
    getElectronEventaContext: () => context,
    useElectronEventaInvoke: (event: { receiveEvent?: { id?: string } }) => {
      switch (event.receiveEvent?.id) {
        case 'eventa:invoke:wow-companion:get-receive': return invokeMocks.getState
        case 'eventa:invoke:wow-companion:reconnect-receive': return invokeMocks.reconnect
        case 'eventa:invoke:wow-companion:account-name-receive': return invokeMocks.setAccountName
        case 'eventa:invoke:wow-companion:settings-receive': return invokeMocks.setSettings
        case 'eventa:invoke:wow-companion:capture-receive': return invokeMocks.setCapture
        case 'eventa:invoke:wow-companion:demo-receive': return invokeMocks.demo
        case 'eventa:invoke:wow-screen-assist:capture-receive': return invokeMocks.screenshot
        case 'eventa:invoke:wow-memory:get-receive': return invokeMocks.memoryGet
        case 'eventa:invoke:wow-memory:get-capacity-receive': return invokeMocks.memoryCapacity
        case 'eventa:invoke:wow-memory:claim-notice-receive': return invokeMocks.memoryClaimNotice
        case 'eventa:invoke:wow-memory:set-limit-receive': return invokeMocks.memorySetLimit
        case 'eventa:invoke:wow-memory:activate-receive': return invokeMocks.memoryActivate
        case 'eventa:invoke:wow-memory:remember-receive': return invokeMocks.memoryRemember
        case 'eventa:invoke:wow-memory:edit-receive': return invokeMocks.memoryEdit
        case 'eventa:invoke:wow-memory:collect-receive': return invokeMocks.memoryCollect
        case 'eventa:invoke:wow-memory:collect-equipment-receive': return invokeMocks.memoryCollectEquipment
        case 'eventa:invoke:wow-memory:suppress-receive': return invokeMocks.memorySuppress
        case 'eventa:invoke:wow-memory:forget-receive': return invokeMocks.memoryForget
        case 'eventa:invoke:wow-memory:clear-receive': return invokeMocks.memoryClear
        case 'eventa:invoke:wow-blue-posts:player-receive':
        case 'eventa:invoke:wow-journal:resolve-receive':
        case 'eventa:invoke:wow-journal:get-recall-receive': return async () => null
        case 'eventa:invoke:wow-journal:check-recall-receive':
        case 'eventa:invoke:wow-journal:mark-recall-receive':
        case 'eventa:invoke:wow-journal:claim-milestone-receive':
        case 'eventa:invoke:wow-journal:set-recall-enabled-receive': return async () => false
        case 'eventa:invoke:wow-journal:list-characters-receive':
        case 'eventa:invoke:wow-journal:query-receive':
        case 'eventa:invoke:wow-agreement:read-receive': return async () => []
        case 'eventa:invoke:wow-agreement:change-receive': return async () => {
          throw new Error('Unexpected agreement edit')
        }
        case 'eventa:invoke:wow-item-storage:query-receive': return invokeMocks.itemStorageQuery
        case 'eventa:invoke:wow-item-storage:clear-receive': return invokeMocks.itemStorageClear
        default: throw new Error(`Unexpected Eventa invoke: ${event.receiveEvent?.id}`)
      }
    },
  }
})

const now = Date.parse('2026-10-22T10:00:00Z')

beforeEach(() => {
  localStorage.removeItem('wow-companion/group-buff-seen-v1')
  localStorage.removeItem('settings/wow-companion/player-address')
  for (const key of ['regular-enabled', 'regular-interval-minutes', 'combats-required', 'combat-progress-v1', 'mentioned-topics-v1', 'scenery-enabled', 'scenery-interval-minutes', 'location-enabled'])
    localStorage.removeItem(`settings/wow-chatter/${key}`)
})
const snapshot: Snapshot = {
  v: 3,
  session: 'session-1',
  seq: 1,
  tick: 1,
  guid: 'Player-1',
  name: 'Mage',
  realm: 'Azeroth',
  level: 30,
  class: 'MAGE',
  faction: 'Alliance',
  race: 'Human',
  spec: 64,
  map: 84,
  zone: 'Stormwind',
  combat: false,
  dead: false,
  online: true,
  account: 'account-1',
  moneyEpoch: 'money-1',
  copper: 12345678,
  earned: 50000,
  spent: 10000,
}

function liveState(game: GameVersion = 'retail'): CompanionState {
  return {
    game,
    settings: { ...defaultSettings },
    bridge: {
      instanceId: 'decoder-1',
      status: 'live',
      source: 'screen',
      snapshot: { ...snapshot },
      lastSeen: new Date(now).toISOString(),
      ageSeconds: 0,
      eventCursor: 0,
      events: [],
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
      config: { x: 8, y: 32, cellSize: 1, pollMs: 500, paused: false },
      error: null,
    },
    error: null,
    updatedAt: now,
    equipmentHistory: { entries: [], storageError: null },
    equipmentComparisons: { entries: [], storageError: null },
    equipmentLoadouts: { entries: [], latestCharacter: null, storageError: null },
    levelHistory: { characters: [], storageError: null },
    gold: {
      storageError: null,
      accounts: [{
        account: 'account-1',
        name: 'Main account',
        earned: '50000',
        spent: '10000',
        net: '40000',
        balance: '12345678',
        characterCount: 1,
        firstSeen: now,
        lastSeen: now,
        characters: [{ guid: 'Player-1', name: 'Mage', realm: 'Azeroth', copper: 12345678, earned: '50000', spent: '10000', net: '40000', firstSeen: now, lastSeen: now }],
      }],
    },
  }
}

function disabledForever(): CompanionState {
  const state = liveState('forever')
  state.settings.enabled = false
  state.updatedAt = 0
  state.bridge = null
  state.gold.accounts = []
  return state
}

function newEquipment(name: string, id = 1): EquipmentRecord {
  return {
    v: 1,
    id,
    session: snapshot.session,
    guid: snapshot.guid,
    itemID: 19019,
    itemGUID: 'Item-1',
    link: '|Hitem:19019|h[Equipment]|h',
    name,
    type: 'Weapon',
    subtype: 'Sword',
    equipLoc: 'INVTYPE_WEAPON',
    quality: 5,
    itemLevel: 50,
    requiredLevel: 30,
    stats: [{ key: 'ITEM_MOD_STRENGTH_SHORT', value: 12 }, { key: 'UNKNOWN_STAT', value: 3 }],
    tooltip: ['+12 Strength', 'Set (2): Gain a bonus'],
    quantity: 1,
    observedAt: Math.floor(now / 1000),
    source: 'bag_added',
    infoComplete: true,
    statsComplete: true,
    tooltipComplete: true,
    truncated: false,
  }
}

function equipmentReviewState(verified = false) {
  const state = liveState()
  const comparison = comparisonFixture({ session: snapshot.session, guid: snapshot.guid, observedAt: now / 1000, specMatch: null, slot: 12, assessment: { verdict: 'review', reason: 'unknown_spec' } })
  Object.assign(comparison.current!, { itemID: 232349, name: 'Old ring', itemLevel: 10, equipLoc: 'INVTYPE_FINGER', complex: true })
  Object.assign(comparison.candidate, { itemID: 143902, name: '邪恶女巫玺戒', itemLevel: 19, equipLoc: 'INVTYPE_FINGER', complex: true })
  const acquisition = newEquipment(comparison.candidate.name)
  if (verified) {
    comparison.specMatch = true
    comparison.assessment = { verdict: 'upgrade', reason: 'stats_upgrade' }
    comparison.current!.complex = false
    comparison.candidate.complex = false
  }
  Object.assign(acquisition, { itemID: comparison.candidate.itemID, itemLevel: 19, equipLoc: 'INVTYPE_FINGER' })
  state.bridge!.equipment = [acquisition]
  state.bridge!.equipmentComparisons = [comparison]
  state.bridge!.equipmentOffer = null
  return state
}

function mockStates(retail: CompanionState, forever = disabledForever()) {
  invokeMocks.getState.mockImplementation(({ game }: { game: GameVersion }) => Promise.resolve(structuredClone(game === 'retail' ? retail : forever)))
}

function savedEquipment(record: EquipmentRecord, labels: Partial<EquipmentHistoryEntry> = {}): EquipmentHistoryEntry {
  return { account: snapshot.account, name: snapshot.name, realm: snapshot.realm, receivedAt: now, record, ...labels }
}

function newEquipmentSwap(id = 1): EquipmentSwap {
  return { v: 1, kind: 'swap', s: snapshot.session, g: snapshot.guid, id, e: 1, st: 'equipped', r: 'confirmed', at: Math.floor(now / 1000), slot: 16, item: 19019, old: 123 }
}

function levelCharacter(overrides: Partial<LevelHistoryCharacter> = {}): LevelHistoryCharacter {
  const day = 86_400_000
  return {
    account: snapshot.account,
    guid: snapshot.guid,
    name: snapshot.name,
    realm: snapshot.realm,
    currentLevel: 31,
    firstSeen: now - 7 * day,
    lastSeen: now,
    records: [
      { id: 1, fromLevel: null, level: 28, recordedAt: now - 7 * day, source: 'baseline', durationMs: null, durationBasis: 'unknown' },
      { id: 2, fromLevel: 28, level: 29, recordedAt: now - 6 * day, source: 'live', durationMs: day, durationBasis: 'partial' },
      { id: 3, fromLevel: 29, level: 30, recordedAt: now - 4 * day, source: 'live', durationMs: 2 * day, durationBasis: 'complete' },
      { id: 4, fromLevel: 30, level: 31, recordedAt: now, source: 'live', durationMs: 4 * day, durationBasis: 'complete' },
    ],
    ...overrides,
  }
}

async function openSettingsDetails() {
  await nextTick()
  for (const name of [/^(Character archives|角色档案)$/, /^(Connection diagnostics and capture settings|连接诊断与采集设置)$/, /^(Events and demos|事件与演示)$/]) {
    const trigger = page.getByRole('button', { name }).element()
    if (!(trigger instanceof HTMLButtonElement))
      throw new TypeError('Expected a settings disclosure button')
    if (trigger.getAttribute('aria-expanded') !== 'true')
      trigger.click()
    await nextTick()
  }
  // Archive panels are real asynchronous components, so count assertions wait for their rendered headings.
  for (const name of [/^(Equipment acquisition history|装备获取记录)$/, /^(Equipped items|当前穿戴装备)$/, /^(Character level history|角色等级历史)$/])
    await expect.element(page.getByRole('heading', { name })).toBeInTheDocument()
}

async function renderPage(state = liveState(), locale = 'en', forever = disabledForever(), expandDetails = true) {
  const emptyMemory = ({ personaId = 'default', character }: Partial<MemoryScope> = {}): CompanionMemoryState => ({
    entries: [],
    personaId,
    relationship: character ? { character, level: 1, interactions: 0, characterLevel: 0, updatedAt: now } : null,
    storageError: null,
    capacity: { limit: 1000, used: 0, full: false },
  })
  invokeMocks.memoryGet.mockImplementation(async (scope: MemoryScope) => emptyMemory(scope))
  invokeMocks.memoryCapacity.mockResolvedValue({ limit: 1000, used: 0, full: false })
  invokeMocks.memoryClaimNotice.mockResolvedValue(false)
  invokeMocks.memorySetLimit.mockImplementation(async (scope: MemoryScope) => emptyMemory(scope))
  invokeMocks.memoryActivate.mockResolvedValue(undefined)
  invokeMocks.memoryClear.mockResolvedValue(undefined)
  for (const operation of ['memoryRemember', 'memoryEdit', 'memoryCollect', 'memoryCollectEquipment', 'memorySuppress', 'memoryForget'] as const)
    invokeMocks[operation].mockImplementation(async (scope: MemoryScope) => emptyMemory(scope))
  mockStates(state, forever)
  const pinia = createPinia()
  setActivePinia(pinia)
  const companion = useWowCompanionStore(pinia)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/settings/wow-companion', component: WowCompanion },
      { path: '/settings/wow-companion-forever', component: WowCompanionForever },
      { path: '/settings/wow-memories', component: WowMemories },
    ],
  })
  await router.push('/settings/wow-companion')
  await router.isReady()
  const content = defineComponent({
    setup() {
      // Owner polling reads the stores that the main Stage initializes inside its component scope.
      useContextBridgeStore(pinia)
      useVoiceStore(pinia)
      useSpeechOutputControlStore(pinia)
      return () => expandDetails
        ? h(RouterView)
        : h('main', {
            'data-testid': 'wow-settings-fixture',
            'style': `padding:16px;background:${document.documentElement.classList.contains('dark') ? '#121212' : '#fff'};color:${document.documentElement.classList.contains('dark') ? '#f5f5f5' : '#171717'}`,
          }, h(RouterView))
    },
  })
  const screen = await render(content, {
    global: {
      plugins: [pinia, router, createI18n({
        legacy: false,
        locale,
        messages: { 'en': { 'wow-companion': parse(enMessages) }, 'zh-Hans': { 'wow-companion': parse(zhMessages) } },
        missingWarn: false,
        fallbackWarn: false,
      })],
    },
  })
  onTestFinished(() => {
    companion.stop()
    screen.unmount()
  })
  await expect.poll(() => companion.profiles.retail.state.updatedAt).toBe(now)
  if (expandDetails)
    await openSettingsDetails()
  return { companion, pinia, router, screen }
}

async function speechCompanion(state = liveState(), forever = disabledForever()) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  const previousLocale = i18n.global.locale.value
  i18n.global.locale.value = 'zh-Hans'
  onTestFinished(() => {
    i18n.global.locale.value = previousLocale
    vi.useRealTimers()
  })
  if (state.bridge?.snapshot) {
    state.bridge.snapshot.loginId ??= 'real-game-login'
    state.bridge.snapshot.combatEnds ??= 5
  }
  const result = await renderPage(state, 'zh-Hans', forever)
  const cards = useWowCompanionCardStore(result.pinia)
  cards.moduleDefaults = {
    consciousness: { provider: '', model: '' },
    vision: { provider: '', model: '' },
    speech: { provider: '', model: '', voice_id: '' },
  }
  const speech = { provider: 'wow-test-speech', model: 'test-speech', voice_id: 'test-voice' }
  cards.cards.set('wow-test-character', {
    name: '希瓦',
    version: '1.0.0',
    extensions: {
      wowCompanion: {
        avatarModels: [],
        modules: { ...cards.moduleDefaults, speech, consciousness: { provider: 'wow-test-chat', model: 'test-chat' } },
        agents: {},
      },
    },
  })
  useProviderConfigStore(result.pinia).ensureProvider('wow-test-speech', 'mimo-audio-speech', { model: 'test-speech', voice: 'test-voice' })
  useProviderConfigStore(result.pinia).ensureProvider('wow-test-chat', 'ollama', { model: 'test-chat' })
  const provider: GenerationProvider = { generation: model => ({ protocol: 'chat-completions', config: { model, baseURL: 'https://example.invalid/' } }) }
  const resolveProvider = vi.spyOn(useProviderStore(result.pinia), 'getChatProviderInstance').mockResolvedValue(provider)
  const stream = vi.spyOn(useLLM(result.pinia), 'stream').mockImplementation(async (_model, _provider, _conversation, request) => {
    await request?.onStreamEvent?.({ type: 'text-delta', text: `${state.bridge?.snapshot?.name}，今天还想去哪里探险？` })
  })
  onTestFinished(() => {
    stream.mockRestore()
    resolveProvider.mockRestore()
  })
  const sessions = useChatSessionStore(result.pinia)
  const sessionId = await sessions.createSession('wow-test-character')
  const voice = useVoiceStore(result.pinia)
  // A null provider result exercises real speech turn ownership without a remote request or audio playback.
  const synthesize = vi.fn(async (_request: TtsRequest, _signal: AbortSignal) => null)
  const playback = new Playback({
    nowMs: () => 0,
    play: () => ({ done: Promise.resolve({ throughMs: 1 }), stop: async () => ({ throughMs: 0 }) }),
  })
  const output = vi.fn(() => ({ playback, synthesize }))
  const disconnect = voice.connectOutput(output)
  onTestFinished(disconnect)
  const controls = useSpeechOutputControlStore(result.pinia)
  controls.setSpeechMuted(false)
  controls.setSpeechVolume(1)
  result.companion.start(true)
  await result.companion.refresh('retail')

  async function refreshAt(time: number) {
    vi.setSystemTime(time)
    for (const profile of [state, forever]) {
      profile.updatedAt = time
      if (profile.bridge) {
        profile.bridge.lastSeen = new Date(time).toISOString()
        profile.bridge.ageSeconds = 0
        if (profile.bridge.snapshot)
          profile.bridge.snapshot.seq++
      }
    }
    mockStates(state, forever)
    await result.companion.refresh('retail')
    await result.companion.refresh('forever')
    await nextTick()
  }

  async function observeUntil(time: number) {
    while (Date.now() < time)
      await refreshAt(Math.min(Date.now() + 10_000, time))
  }

  return { ...result, cards, speech, sessions, sessionId, voice, controls, synthesize, output, stream, refreshAt, observeUntil }
}

describe('player address preferences', () => {
  beforeEach(() => vi.resetAllMocks())

  it('saves a custom name in settings, keeps it across game routes, and restores the live character name', async () => {
    await page.viewport(390, 1000)
    onTestFinished(() => page.viewport(1280, 900))
    const { companion, pinia, router } = await renderPage(liveState(), 'zh-Hans')
    companion.start(true)
    const settings = useWowPlayerAddressSettingsStore(pinia)
    const contexts = useChatContextStore(pinia)
    const address = () => JSON.stringify(contexts.getContextsSnapshot()['wow-companion-player-address'])
    const region = page.getByRole('region', { name: '对我的称呼' })
    await expect.element(region.getByRole('radio', { name: /当前登录角色名/ })).toBeChecked()
    await region.getByText('自定义固定称呼', { exact: true }).click()
    await region.getByRole('button', { name: '保存称呼' }).click()
    await expect.element(region.getByRole('alert')).toBeVisible()
    expect(settings.mode).toBe('character')
    await region.getByRole('textbox', { name: '固定称呼' }).fill('  小木  ')
    await region.getByRole('button', { name: '保存称呼' }).click()
    expect(settings.mode).toBe('custom')
    expect(settings.customName).toBe('小木')
    await expect.poll(address).toContain('fixed custom name: \\"小木\\"')
    await expect.element(region.getByRole('status')).toBeVisible()
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
    await region.screenshot({ path: '__screenshots__/wow-player-address-390.png' })
    await router.push('/settings/wow-companion-forever')
    await expect.element(region.getByRole('textbox', { name: '固定称呼' })).toHaveValue('小木')
    await region.getByText('当前登录角色名（默认）', { exact: true }).click()
    expect(settings.mode).toBe('character')
    await expect.poll(address).toContain('exact character name: \\"Mage\\"')
  })

  it('shows the complete character name without a separator when the realm is unavailable', async () => {
    const forever = liveState('forever')
    if (!forever.bridge?.snapshot)
      throw new Error('A live character is required')
    forever.bridge.snapshot.name = 'Test Mage'
    forever.bridge.snapshot.realm = ''
    const { router, screen } = await renderPage(liveState(), 'zh-Hans', forever)
    await router.push('/settings/wow-companion-forever')
    await expect.element(screen.getByText('Test Mage', { exact: true }).first()).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('客户端开放前')
    expect(document.body.textContent).not.toContain('Test Mage ·')
  })

  it('applies new user address requests before the provider reply and reflects them in settings', async () => {
    const { companion, pinia } = await renderPage(liveState(), 'en')
    const chat = useChatStore(pinia)
    const registration = vi.spyOn(chat, 'registerRequestContext')
    onTestFinished(() => registration.mockRestore())
    companion.start(true)
    companion.start(true)
    await expect.poll(() => useChatContextStore(pinia).getContextsSnapshot()['wow-companion-player-address']?.[0]?.text).toContain('exact character name: "Mage"')
    const registrations = registration.mock.calls.filter(([source]) => source === 'wow:player-address-preference')
    expect(registrations).toHaveLength(1)
    const contribute = registrations[0]![1]
    const input = { sessionId: 'owner-chat', turnId: 'new-turn', text: '喊我小木', signal: new AbortController().signal }
    const result = await contribute(input)
    expect(result).toContain('now saved in settings')
    expect(result).toContain('fixed custom name: "小木"')
    expect(result).toContain('supersede earlier address context')
    const settings = useWowPlayerAddressSettingsStore(pinia)
    expect(settings.customName).toBe('小木')
    const region = page.getByRole('region', { name: 'How to address me' })
    await expect.element(region.getByRole('radio', { name: /Fixed custom name/ })).toBeChecked()
    await expect.element(region.getByRole('textbox', { name: 'Custom name' })).toHaveValue('小木')
    expect(await contribute({ ...input, text: '不要喊我大王' })).toBeUndefined()
    expect(settings.customName).toBe('小木')
    const reset = await contribute({ ...input, turnId: 'next-turn', text: '叫我当前角色名' })
    expect(settings.mode).toBe('character')
    expect(reset).toContain('exact character name: "Mage"')
    await expect.element(region.getByRole('radio', { name: /Current character name/ })).toBeChecked()
    const abort = new AbortController()
    abort.abort()
    await expect(contribute({ ...input, signal: abort.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(settings.mode).toBe('character')
  })

  it('keeps the custom name through logout without changing the observed character identity', async () => {
    const state = liveState()
    const { companion, pinia } = await renderPage(state)
    companion.start(true)
    await expect.poll(() => useChatContextStore(pinia).getContextsSnapshot()['wow-companion-player-address']?.[0]?.text).toContain('exact character name: "Mage"')
    const settings = useWowPlayerAddressSettingsStore(pinia)
    settings.setCustomName('小木')
    const contexts = useChatContextStore(pinia)
    const address = () => contexts.getContextsSnapshot()['wow-companion-player-address']?.[0]
    state.bridge!.snapshot!.name = '新游戏角色'
    state.bridge!.snapshot!.guid = 'Player-new'
    state.bridge!.snapshot!.session = 'new-login'
    mockStates(state)
    await companion.refresh('retail')
    expect(address()?.text).toContain('fixed custom name: "小木"')
    expect(address()?.content).toEqual({ game: 'retail' })
    state.bridge!.snapshot!.online = false
    mockStates(state)
    await companion.refresh('retail')
    expect(address()?.text).toContain('fixed custom name: "小木"')
    expect(address()?.content).toEqual({ game: null })
    settings.setCharacterName()
    expect(address()?.text).toContain('neutral second-person')
  })
})

describe('compact companion settings', () => {
  beforeEach(() => vi.clearAllMocks())

  it('keeps archives and diagnostics closed until requested without querying item storage', async () => {
    await renderPage(liveState(), 'en', disabledForever(), false)
    await expect.element(page.getByRole('heading', { name: 'Companion preferences', exact: true })).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Character archives', exact: true })).toHaveAttribute('aria-expanded', 'false')
    await expect.element(page.getByRole('button', { name: 'Connection diagnostics and capture settings', exact: true })).toHaveAttribute('aria-expanded', 'false')
    await expect.element(page.getByRole('button', { name: 'Events and demos', exact: true })).toHaveAttribute('aria-expanded', 'false')
    await expect.element(page.getByRole('button', { name: 'Save label', exact: true })).not.toBeInTheDocument()
    expect(invokeMocks.itemStorageQuery).not.toHaveBeenCalled()
    await page.getByRole('button', { name: 'Character archives', exact: true }).click()
    await expect.element(page.getByRole('button', { name: 'Save label', exact: true })).toBeVisible()
    expect(invokeMocks.itemStorageQuery).not.toHaveBeenCalled()
    await page.getByRole('button', { name: 'Character archives', exact: true }).click()
    await expect.element(page.getByRole('button', { name: 'Save label', exact: true })).not.toBeInTheDocument()
  })

  it('explains moving the in-game grid on both Chinese pages before and after opening calibration', async () => {
    await renderPage(liveState(), 'zh-Hans', disabledForever(), false)
    for (const game of ['魔兽世界正式服', '魔兽世界：无限']) {
      await page.getByRole('button', { name: game, exact: true }).click()
      await expect.element(page.getByRole('heading', { name: game, exact: true })).toBeVisible()
      const hint = /非战斗时.+按住 Shift.+鼠标左键拖动游戏内的数据传输码.+松开左键/
      await expect.element(page.getByText(hint)).toBeVisible()
      await page.getByRole('button', { name: '连接诊断与采集设置', exact: true }).click()
      await expect.element(page.getByTestId('wow-diagnostics').getByText(hint)).toBeVisible()
    }
  })

  it('mounts capture controls only after opening diagnostics', async () => {
    await renderPage(liveState(), 'en', disabledForever(), false)
    await expect.element(page.getByText(/Hold Shift and drag the in-game grid with the left mouse button/)).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Apply calibration', exact: true })).not.toBeInTheDocument()
    await page.getByRole('button', { name: 'Connection diagnostics and capture settings', exact: true }).click()
    await expect.element(page.getByRole('button', { name: 'Apply calibration', exact: true })).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Character archives', exact: true })).toHaveAttribute('aria-expanded', 'false')
  })

  it('keeps the compact Chinese page within a narrow dark viewport', async () => {
    await page.viewport(390, 2000)
    document.documentElement.classList.add('dark')
    onTestFinished(async () => {
      document.documentElement.classList.remove('dark')
      await page.viewport(1280, 720)
    })
    const { screen } = await renderPage(liveState(), 'zh-Hans', disabledForever(), false)
    await expect.element(page.getByRole('button', { name: '角色档案', exact: true })).toBeVisible()
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
    await screen.getByTestId('wow-settings-fixture').screenshot({ path: 'wow-settings-compact-dark.png' })
  })
})

describe('connection recovery controls', () => {
  it('sends the selected profile and acknowledges the request without claiming calibration success', async () => {
    const state = liveState()
    state.bridge!.connection = { phase: 'blocked', reason: 'window-minimized', attempts: 1, consecutive: 0, lastFrameAt: null, calibratedAt: null, retrySeconds: 0, calibration: null }
    invokeMocks.reconnect.mockResolvedValue(state)
    await renderPage(state)
    await page.getByRole('button', { name: 'Relocate and retry reception' }).click()
    await expect.poll(() => invokeMocks.reconnect.mock.calls.length).toBe(1)
    expect(invokeMocks.reconnect).toHaveBeenCalledWith({ game: 'retail' })
    await expect.element(page.getByText('Relocation requested.', { exact: false })).toBeVisible()
  })
})

describe('group buff speech', () => {
  beforeEach(() => vi.resetAllMocks())

  function missingBuff(state: CompanionState) {
    const bridge = state.bridge!
    bridge.snapshot!.class = 'WARRIOR'
    bridge.snapshot!.instanceType = 'party'
    bridge.snapshot!.instanceID = 33
    bridge.groupBuff = {
      v: 1,
      kind: 'buff',
      s: bridge.snapshot!.session,
      g: bridge.snapshot!.guid,
      e: 1,
      q: 1,
      st: 'ready',
      spell: 6673,
      name: '战斗怒吼',
      missing: 1,
      checked: 2,
      total: 5,
      instanceType: 'party',
      instanceID: 33,
    }
  }

  it('speaks through the active voice without a chat model, deduplicates polls and permits a new entry', async () => {
    const state = liveState()
    const { synthesize, voice, output, refreshAt, sessions, sessionId } = await speechCompanion(state)
    missingBuff(state)
    await refreshAt(now + 1000)
    await expect.poll(() => JSON.stringify(synthesize.mock.calls)).toContain('队伍里有人缺少战斗怒吼')
    await expect.poll(() => voice.activeTurns.length).toBe(0)
    expect(output).toHaveBeenCalledTimes(1)
    const transcripts = () => sessions.getSessionMessages(sessionId).filter(message => message.id?.startsWith('wow-buff:'))
    expect(transcripts()).toHaveLength(1)
    expect(transcripts()[0]?.content).toContain('队伍里有人缺少战斗怒吼')
    await refreshAt(now + 2000)
    expect(output).toHaveBeenCalledTimes(1)
    expect(transcripts()).toHaveLength(1)
    state.bridge!.groupBuff!.e++
    await refreshAt(now + 3000)
    await expect.poll(() => output.mock.calls.length).toBe(2)
  })

  it.each(['combat', 'filled', 'leave', 'mute', 'character'])('cancels pending speech after %s and does not repeat it', async (reason) => {
    const state = liveState()
    const { synthesize, voice, output, refreshAt } = await speechCompanion(state)
    const requests = new Set<AbortSignal>()
    synthesize.mockImplementation((_request, signal) => {
      requests.add(signal)
      return new Promise<null>((resolve) => {
        signal.addEventListener('abort', () => resolve(null), { once: true })
      })
    })
    missingBuff(state)
    await refreshAt(now + 1000)
    await expect.poll(() => requests.size).toBeGreaterThan(0)
    if (reason === 'combat')
      state.bridge!.snapshot!.combat = true
    if (reason === 'filled')
      state.bridge!.groupBuff!.st = 'waiting'
    if (reason === 'leave')
      state.bridge!.snapshot!.instanceType = 'none'
    if (reason === 'mute')
      state.settings.muted = true
    if (reason === 'character')
      state.bridge!.snapshot!.guid = 'Player-other'
    await refreshAt(now + 2000)
    await expect.poll(() => [...requests].every(signal => signal.aborted)).toBe(true)
    await expect.poll(() => voice.activeTurns.length).toBe(0)
    await refreshAt(now + 3000)
    expect(output).toHaveBeenCalledTimes(1)
  })

  it('waits while globally muted without consuming the reminder', async () => {
    const state = liveState()
    const { controls, output, refreshAt } = await speechCompanion(state)
    controls.setSpeechMuted(true)
    missingBuff(state)
    await refreshAt(now + 1000)
    expect(output).not.toHaveBeenCalled()
    controls.setSpeechMuted(false)
    await refreshAt(now + 2000)
    await expect.poll(() => output.mock.calls.length).toBe(1)
  })
})

describe('woW companion proactive speech', () => {
  beforeEach(() => vi.resetAllMocks())

  it('generates a named five-minute check-in and does not repeat a consumed topic', async () => {
    const state = liveState()
    state.bridge!.snapshot!.name = '深烘拿铁'
    const { output, synthesize, stream, observeUntil, refreshAt, companion } = await speechCompanion(state)
    await observeUntil(now + 299_000)
    expect(output).not.toHaveBeenCalled()
    await refreshAt(now + 300_000)
    await expect.poll(() => output.mock.calls.length).toBe(1)
    await expect.poll(() => synthesize.mock.calls.length).toBeGreaterThan(0)
    expect(JSON.stringify(synthesize.mock.calls)).toContain('深烘拿铁')
    expect(JSON.stringify(synthesize.mock.calls)).not.toContain('idle-interaction.messages')
    expect(JSON.stringify(stream.mock.calls[0][2])).toContain('深烘拿铁')
    await expect.poll(() => companion.profiles.retail.responseState).toBe('submitted')
    await refreshAt(now + 300_000)
    expect(output).toHaveBeenCalledTimes(1)
    state.bridge!.snapshot!.combatEnds = 10
    await observeUntil(now + 610_000)
    expect(output).toHaveBeenCalledTimes(1)
    expect(stream).toHaveBeenCalledTimes(1)
  })

  it.each(['companion-muted', 'speech-muted', 'zero-volume', 'no-provider', 'no-model', 'no-voice'] as const)('keeps proactive speech silent while %s', async (blocked) => {
    const state = liveState()
    const { output, speech, cards, controls, observeUntil } = await speechCompanion(state)
    if (blocked === 'companion-muted')
      state.settings.muted = true
    if (blocked === 'speech-muted')
      controls.setSpeechMuted(true)
    if (blocked === 'zero-volume')
      controls.setSpeechVolume(0)
    if (blocked === 'no-provider')
      speech.provider = 'speech-noop'
    if (blocked === 'no-model')
      speech.model = ''
    if (blocked === 'no-voice')
      speech.voice_id = ''
    if (blocked.startsWith('no-')) {
      cards.cards.get('wow-test-character')!.extensions.wowCompanion.modules.speech = { ...speech }
      await useProviderConfigStore().resetProviders()
    }
    await observeUntil(now + 310_000)
    expect(output).not.toHaveBeenCalled()
  })

  it('waits ten quiet seconds after combat and starts a new interval for the latest login', async () => {
    const state = liveState()
    const { output, synthesize, stream, observeUntil, refreshAt } = await speechCompanion(state)
    await observeUntil(now + 240_000)
    state.bridge!.snapshot!.combat = true
    await refreshAt(now + 241_000)
    state.bridge!.snapshot!.combat = false
    await refreshAt(now + 300_000)
    await refreshAt(now + 309_000)
    expect(output).not.toHaveBeenCalled()
    state.bridge!.snapshot = { ...state.bridge!.snapshot!, guid: 'Player-latest', session: 'latest-session', loginId: 'latest-game-login', combatEnds: 5, name: '新登录角色' }
    await refreshAt(now + 310_000)
    await observeUntil(now + 609_000)
    expect(output).not.toHaveBeenCalled()
    await refreshAt(now + 610_000)
    await expect.poll(() => output.mock.calls.length).toBe(1)
    await expect.poll(() => JSON.stringify(synthesize.mock.calls)).toContain('新登录角色')
    expect(JSON.stringify(synthesize.mock.calls)).not.toContain('Mage')
    expect(JSON.stringify(stream.mock.calls[0][2])).toContain('新登录角色')
  })

  it('waits for another voice turn and then speaks only one due interaction', async () => {
    const state = liveState()
    const { output, voice, sessionId, observeUntil, refreshAt } = await speechCompanion(state)
    await observeUntil(now + 290_000)
    const foreground = { sessionId, turnId: 'foreground-chat' }
    voice.startResponse(foreground)
    expect(output).toHaveBeenCalledTimes(1)
    await observeUntil(now + 300_000)
    expect(output).toHaveBeenCalledTimes(1)
    await voice.finishResponse(foreground)
    await refreshAt(now + 301_000)
    await expect.poll(() => output.mock.calls.length).toBe(2)
    await refreshAt(now + 301_000)
    expect(output).toHaveBeenCalledTimes(2)
    state.bridge!.snapshot!.combatEnds = 10
    await observeUntil(now + 601_000)
    expect(output).toHaveBeenCalledTimes(2)
  })

  it('allows slow synthesis beyond thirty seconds but cancels it when combat starts', async () => {
    const state = liveState()
    const { companion, voice, output, synthesize, observeUntil, refreshAt } = await speechCompanion(state)
    const requests = new Set<AbortSignal>()
    synthesize.mockImplementation((_request, signal) => {
      requests.add(signal)
      return new Promise<null>((resolve) => {
        signal.addEventListener('abort', () => resolve(null), { once: true })
      })
    })
    await observeUntil(now + 300_000)
    await expect.poll(() => output.mock.calls.length).toBe(1)
    await expect.poll(() => requests.size).toBeGreaterThan(0)
    await observeUntil(now + 340_000)
    expect(voice.activeTurns).toHaveLength(1)
    expect([...requests].some(signal => signal.aborted)).toBe(false)
    state.bridge!.snapshot!.combat = true
    await refreshAt(now + 341_000)
    await expect.poll(() => [...requests].every(signal => signal.aborted)).toBe(true)
    await expect.poll(() => voice.activeTurns.length).toBe(0)
    expect(companion.profiles.retail.responseState).toBe('idle')
    expect(companion.profiles.retail.error).toBe('')
  })

  it('cancels pending idle speech before it announces a new equipment upgrade', async () => {
    const state = liveState()
    const { companion, voice, output, synthesize, observeUntil, refreshAt } = await speechCompanion(state)
    const idleRequests = new Set<AbortSignal>()
    const overlap: boolean[] = []
    synthesize.mockImplementation((request, signal) => {
      if (request.turnId?.startsWith('wow-idle:')) {
        idleRequests.add(signal)
        return new Promise<null>((resolve) => {
          signal.addEventListener('abort', () => resolve(null), { once: true })
        })
      }
      overlap.push([...idleRequests].some(signal => !signal.aborted)
        || voice.activeTurns.some(turn => turn.turnId.startsWith('wow-idle:')))
      return Promise.resolve(null)
    })
    await observeUntil(now + 300_000)
    await expect.poll(() => idleRequests.size).toBeGreaterThan(0)
    expect(output).toHaveBeenCalledTimes(1)
    const comparison = comparisonFixture({ session: snapshot.session, guid: snapshot.guid, observedAt: (now + 301_000) / 1000 })
    state.bridge!.equipmentComparisons = [comparison]
    state.bridge!.equipmentOffer = {
      v: 1,
      kind: 'offer',
      s: comparison.session,
      g: comparison.guid,
      id: comparison.id,
      q: 1,
      st: 'ready',
      slot: comparison.slot,
      item: comparison.candidate.itemID,
      n: comparison.candidate.name,
      il: comparison.candidate.itemLevel,
      old: comparison.current!.itemID,
      ol: comparison.current!.itemLevel,
      until: Math.floor((now + 421_000) / 1000),
    }
    await refreshAt(now + 301_000)
    await expect.poll(() => [...idleRequests].every(signal => signal.aborted)).toBe(true)
    await expect.poll(() => output.mock.calls.length).toBe(2)
    await expect.poll(() => overlap.length).toBeGreaterThan(0)
    expect(overlap.some(Boolean)).toBe(false)
    await expect.poll(() => companion.equipmentPrompt?.phase).toBe('notice')
    expect(companion.equipmentPrompt?.text).toContain('New robe')
    expect(companion.equipmentPrompt?.text).toContain('恭喜获得')
    expect(companion.profiles.retail.error).toBe('')
  })

  it('speaks a named equipment notice, guides game confirmation and clears after three seconds', async () => {
    const state = liveState()
    state.bridge!.snapshot!.name = '深烘拿铁'
    const comparison = comparisonFixture({ session: snapshot.session, guid: snapshot.guid })
    state.bridge!.equipmentComparisons = [comparison]
    state.bridge!.equipmentOffer = {
      v: 1,
      kind: 'offer',
      s: comparison.session,
      g: comparison.guid,
      id: comparison.id,
      q: 1,
      st: 'ready',
      slot: comparison.slot,
      item: comparison.candidate.itemID,
      n: comparison.candidate.name,
      il: comparison.candidate.itemLevel,
      old: comparison.current!.itemID,
      ol: comparison.current!.itemLevel,
      until: Math.floor(now / 1000) + 120,
    }
    const { companion, output, synthesize } = await speechCompanion(state)
    await expect.poll(() => output.mock.calls.length).toBe(1)
    await expect.poll(() => synthesize.mock.calls.length).toBeGreaterThan(0)
    const spoken = JSON.stringify(synthesize.mock.calls)
    expect(spoken).toContain('深烘拿铁')
    expect(spoken).toContain('New robe')
    expect(spoken).toContain('恭喜获得')
    expect(spoken).toContain('又变强了')
    await expect.poll(() => companion.equipmentPrompt?.phase).toBe('notice')
    expect(companion.equipmentPrompt?.text).toContain('请在游戏内确认换装')
    expect(page.getByRole('button', { name: '好', exact: true }).query()).toBeNull()
    vi.setSystemTime(now + 3001)
    await expect.poll(() => companion.equipmentPrompt).toBeNull()
  })
})

async function sceneryCompanion(state = liveState()) {
  const result = await speechCompanion(state)
  const preferences = useWowChatterSettingsStore(result.pinia)
  preferences.regularEnabled = false
  preferences.sceneryIntervalMinutes = 1
  preferences.sceneryEnabled = true
  const card = result.cards.cards.get('wow-test-character')!
  card.systemPrompt = 'You are Sylvanas. Keep a cool, measured voice.'
  card.extensions.wowCompanion.modules.vision = { provider: 'wow-test-vision', model: 'test-vision' }
  card.extensions.wowCompanion.modules.consciousness = { provider: 'wow-test-chat', model: 'test-chat' }
  const provider: GenerationProvider = {
    generation: model => ({ protocol: 'chat-completions', config: { model, apiKey: 'test', baseURL: 'https://example.invalid/v1/' } }),
  }
  // Mock the model IO boundary while retaining the actual stores, image queue, scheduling, and speech turn ownership.
  const resolveProvider = vi.spyOn(useProviderStore(result.pinia), 'getChatProviderInstance').mockResolvedValue(provider)
  const stream = vi.spyOn(useLLM(result.pinia), 'stream').mockImplementation(async (model, _provider, conversation, options) => {
    const ordinary = conversation.turns.some(turn => turn.id === 'companion-task')
    const text = model === 'test-vision' ? 'A quiet forest and a distant stone tower.' : ordinary ? 'Mage，路还长，咱们慢慢走。' : 'Mage，这片林地倒是宁静。想在这里停留片刻吗？'
    await options?.onStreamEvent?.({ type: 'text-delta', text })
  })
  invokeMocks.screenshot.mockImplementation(async ({ game }: { game: GameVersion }) => ({
    ok: true,
    image: { dataUrl: 'data:image/jpeg;base64,dGVzdA==', capturedAt: Date.now(), width: 800, height: 600, game, windowTitle: 'World of Warcraft' },
  }))
  onTestFinished(() => {
    stream.mockRestore()
    resolveProvider.mockRestore()
  })
  await result.refreshAt(now)
  return { ...result, preferences, stream, state }
}

describe('scheduled noncombat scenery conversations', () => {
  beforeEach(() => vi.resetAllMocks())

  it('captures once, reads vision, generates a named persona reply, and uses the existing speech host', async () => {
    const result = await sceneryCompanion()
    await result.observeUntil(now + 59_000)
    expect(invokeMocks.screenshot).not.toHaveBeenCalled()
    await result.refreshAt(now + 60_000)
    await expect.poll(() => result.output.mock.calls.length).toBe(1)
    expect(invokeMocks.screenshot).toHaveBeenCalledExactlyOnceWith({ game: 'retail' })
    expect(result.stream.mock.calls.map(call => call[0])).toEqual(['test-vision', 'test-chat'])
    const visual = result.stream.mock.calls[0]
    expect(JSON.stringify(visual[2])).toContain('data:image/jpeg;base64,')
    expect(visual[3]?.supportsTools).toBe(false)
    const reply = result.stream.mock.calls[1]
    expect(JSON.stringify(reply[2])).toContain('You are Sylvanas')
    expect(JSON.stringify(reply[2])).toContain('A quiet forest')
    expect(JSON.stringify(reply[2])).toContain('Mage')
    expect(JSON.stringify(reply[2])).not.toContain('data:image')
    expect(reply[3]?.supportsTools).toBe(false)
    expect(reply[3]?.taskTools).toEqual([])
    expect(reply[3]?.maxTokens).toBe(256)
    await expect.poll(() => JSON.stringify(result.synthesize.mock.calls)).toContain('这片林地')
    expect(JSON.stringify(useChatContextStore(result.pinia).getContextsSnapshot())).not.toContain('A quiet forest')
    expect(JSON.stringify(result.sessions.getSessionMessages(result.sessionId))).not.toContain('data:image')
    await result.refreshAt(now + 60_000)
    expect(invokeMocks.screenshot).toHaveBeenCalledTimes(1)
  })

  it('keeps ordinary chatter independent and applies its own two-minute frequency', async () => {
    const result = await speechCompanion()
    const preferences = useWowChatterSettingsStore(result.pinia)
    preferences.regularIntervalMinutes = 2
    preferences.sceneryEnabled = false
    await result.refreshAt(now)
    await result.observeUntil(now + 119_000)
    expect(result.output).not.toHaveBeenCalled()
    await result.refreshAt(now + 120_000)
    await expect.poll(() => result.output.mock.calls.length).toBe(1)
    expect(invokeMocks.screenshot).not.toHaveBeenCalled()
    preferences.regularEnabled = false
    await result.observeUntil(now + 300_000)
    expect(result.output).toHaveBeenCalledTimes(1)
  })

  it.each(['scenery-disabled', 'vision-missing', 'chat-missing', 'speech-muted', 'temporary quiet', 'combat'] as const)('never captures while %s', async (condition) => {
    const result = await sceneryCompanion()
    if (condition === 'temporary quiet') {
      const snapshot = result.state.bridge!.snapshot!
      const settings = useWowEventPreferencesStore(result.pinia)
      const character = { game: result.state.game, account: snapshot.account, guid: snapshot.guid }
      settings.setQuiet(character, snapshot.loginId!, 'login')
      onTestFinished(() => {
        settings.setQuiet(character, snapshot.loginId!, 'resume')
      })
    }
    if (condition === 'scenery-disabled')
      result.preferences.sceneryEnabled = false
    if (condition === 'vision-missing')
      result.cards.cards.get('wow-test-character')!.extensions.wowCompanion.modules.vision = { provider: '', model: '' }
    if (condition === 'chat-missing')
      result.cards.cards.get('wow-test-character')!.extensions.wowCompanion.modules.consciousness = { provider: '', model: '' }
    if (condition === 'speech-muted')
      result.controls.setSpeechMuted(true)
    if (condition === 'combat')
      result.state.bridge!.snapshot!.combat = true
    await result.observeUntil(now + 70_000)
    expect(invokeMocks.screenshot).not.toHaveBeenCalled()
    expect(result.stream).not.toHaveBeenCalled()
    expect(result.output).not.toHaveBeenCalled()
  })

  it('discards an in-flight capture after combat starts', async () => {
    const result = await sceneryCompanion()
    const gate = Promise.withResolvers<void>()
    invokeMocks.screenshot.mockImplementation(async () => {
      await gate.promise
      return { ok: true, image: { dataUrl: 'data:image/jpeg;base64,dGVzdA==', capturedAt: Date.now(), width: 800, height: 600, game: 'retail', windowTitle: 'World of Warcraft' } }
    })
    await result.observeUntil(now + 60_000)
    await expect.poll(() => invokeMocks.screenshot.mock.calls.length).toBe(1)
    result.state.bridge!.snapshot!.combat = true
    await result.refreshAt(now + 61_000)
    gate.resolve()
    await nextTick()
    await result.refreshAt(now + 62_000)
    expect(result.stream).not.toHaveBeenCalled()
    expect(result.output).not.toHaveBeenCalled()
    expect(result.companion.profiles.retail.responseState).toBe('idle')
  })

  it.each(['disabled', 'session-changed', 'stale', 'owner-stopped'] as const)('aborts a visual read when %s and never generates a delayed reply', async (condition) => {
    const result = await sceneryCompanion()
    const signals: AbortSignal[] = []
    result.stream.mockImplementation(async (_model, _provider, _context, options) => {
      if (!options?.abortSignal)
        throw new Error('Expected cancellation signal')
      const signal = options.abortSignal
      signals.push(signal)
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
      await options.onStreamEvent?.({ type: 'text-delta', text: 'A late view that must be discarded.' })
    })
    await result.observeUntil(now + 60_000)
    await expect.poll(() => signals.length).toBe(1)
    if (condition === 'disabled')
      result.preferences.sceneryEnabled = false
    if (condition === 'session-changed')
      result.sessions.activeSessionId = 'another-session'
    if (condition === 'stale')
      result.state.bridge!.status = 'stale'
    if (condition === 'owner-stopped')
      result.companion.stop()
    else
      await result.refreshAt(now + 61_000)
    await expect.poll(() => signals[0].aborted).toBe(true)
    expect(result.stream).toHaveBeenCalledTimes(1)
    expect(result.output).not.toHaveBeenCalled()
  })

  it('cancels reply generation in combat before any speech starts', async () => {
    const result = await sceneryCompanion()
    const signals: AbortSignal[] = []
    result.stream.mockImplementation(async (model, _provider, _context, options) => {
      if (model === 'test-vision') {
        await options?.onStreamEvent?.({ type: 'text-delta', text: 'A forest in moonlight.' })
        return
      }
      if (!options?.abortSignal)
        throw new Error('Expected cancellation signal')
      const signal = options.abortSignal
      signals.push(signal)
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
      await options.onStreamEvent?.({ type: 'text-delta', text: 'A reply that arrived after combat started.' })
    })
    await result.observeUntil(now + 60_000)
    await expect.poll(() => signals.length).toBe(1)
    result.state.bridge!.snapshot!.combat = true
    await result.refreshAt(now + 61_000)
    await expect.poll(() => signals[0].aborted).toBe(true)
    expect(result.output).not.toHaveBeenCalled()
    expect(invokeMocks.screenshot).toHaveBeenCalledTimes(1)
  })

  it('keeps both schedules independent when they become due together', async () => {
    const result = await sceneryCompanion()
    result.preferences.regularEnabled = true
    result.preferences.regularIntervalMinutes = 2
    result.preferences.sceneryIntervalMinutes = 2
    await result.refreshAt(now)
    await result.observeUntil(now + 120_000)
    await expect.poll(() => JSON.stringify(result.synthesize.mock.calls)).toContain('wow-scenery:')
    await expect.poll(() => result.companion.profiles.retail.responseState).toBe('submitted')
    await result.refreshAt(now + 121_000)
    await expect.poll(() => JSON.stringify(result.synthesize.mock.calls)).toContain('wow-idle:')
    expect(JSON.stringify(result.synthesize.mock.calls)).toContain('路还长')
    expect(invokeMocks.screenshot).toHaveBeenCalledTimes(1)
  })

  it('suppresses an ordinary reply that repeats an unanswered scenery question', async () => {
    const result = await sceneryCompanion()
    result.preferences.regularEnabled = true
    result.preferences.regularIntervalMinutes = 2
    result.preferences.sceneryIntervalMinutes = 2
    await result.refreshAt(now)
    await result.observeUntil(now + 120_000)
    await expect.poll(() => JSON.stringify(result.synthesize.mock.calls)).toContain('wow-scenery:')
    await expect.poll(() => result.companion.profiles.retail.responseState).toBe('submitted')
    result.stream.mockImplementationOnce(async (_model, _provider, _conversation, options) => {
      await options?.onStreamEvent?.({ type: 'text-delta', text: 'Mage，这片林地倒是宁静。想在这里停留片刻吗？' })
    })
    await result.refreshAt(now + 121_000)
    await expect.poll(() => result.stream.mock.calls.length).toBe(3)
    await expect.poll(() => result.companion.profiles.retail.responseState).toBe('idle')
    expect(JSON.stringify(result.stream.mock.lastCall?.[2])).toContain('Do not ask another question')
    expect(JSON.stringify(result.synthesize.mock.calls)).not.toContain('wow-idle:')
    expect(result.sessions.getSessionMessages(result.sessionId).filter(message => message.role === 'assistant' && message.proactive)).toHaveLength(1)
    expect(invokeMocks.screenshot).toHaveBeenCalledTimes(1)
  })

  it('cancels only its own scenery audio when combat starts during synthesis', async () => {
    const result = await sceneryCompanion()
    const signals: AbortSignal[] = []
    result.synthesize.mockImplementation(async (_request, signal) => {
      signals.push(signal)
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
      return null
    })
    await result.observeUntil(now + 60_000)
    await expect.poll(() => signals.length).toBeGreaterThan(0)
    result.state.bridge!.snapshot!.combat = true
    await result.refreshAt(now + 61_000)
    await expect.poll(() => signals.every(signal => signal.aborted)).toBe(true)
    await expect.poll(() => result.voice.activeTurns.length).toBe(0)
    expect(result.companion.profiles.retail.responseState).toBe('idle')
  })

  it('cancels visual work for a foreground response without stopping that response', async () => {
    const result = await sceneryCompanion()
    const signals: AbortSignal[] = []
    result.stream.mockImplementation(async (_model, _provider, _context, options) => {
      if (!options?.abortSignal)
        throw new Error('Expected cancellation signal')
      const signal = options.abortSignal
      signals.push(signal)
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
    })
    await result.observeUntil(now + 60_000)
    await expect.poll(() => signals.length).toBe(1)
    const foreground = { sessionId: result.sessionId, turnId: 'foreground-response' }
    result.voice.startResponse(foreground)
    await result.refreshAt(now + 61_000)
    await expect.poll(() => signals[0].aborted).toBe(true)
    expect(result.voice.activeTurns).toContainEqual(foreground)
    expect(result.stream).toHaveBeenCalledTimes(1)
    await result.voice.finishResponse(foreground)
  })
})

async function locationCompanion(state = liveState()) {
  state.bridge!.snapshot!.instanceType = 'none'
  state.bridge!.snapshot!.instanceID = null
  const result = await sceneryCompanion(state)
  result.preferences.sceneryEnabled = false
  result.preferences.locationEnabled = true
  result.stream.mockImplementation(async (_model, _provider, _conversation, options) => {
    await options?.onStreamEvent?.({ type: 'text-delta', text: 'Mage，这里的旧事倒值得一听。旅途还长，慢慢探索吧。' })
  })
  await result.refreshAt(now)
  return result
}

describe('arrival anecdotes', () => {
  beforeEach(() => vi.resetAllMocks())

  // ROOT CAUSE:
  // Arrival narration omitted player level and gave no zone suitability rules.
  // Level and evidence requirements now accompany both arrival and ordinary chat observations.
  it('keeps an unverified Uldum story focused on its location and preserves evidence limits', async () => {
    const state = liveState()
    state.bridge!.snapshot!.level = 11
    const result = await locationCompanion(state)
    Object.assign(result.state.bridge!.snapshot!, { map: 249, zone: '奥丹姆' })
    await result.refreshAt(now + 1000)
    await result.refreshAt(now + 4000)
    await expect.poll(() => result.stream.mock.calls.length).toBe(1)

    const prompt = JSON.stringify(result.stream.mock.calls[0][2])
    expect(prompt).not.toContain('\\"level\\":11')
    expect(prompt).toContain('level, equipment, and saved character records')
    expect(prompt).toContain('No verified local lore is available.')
    expect(prompt).toContain('Do not invent an anecdote, characters, quotes, battles or history.')
    expect(prompt).toContain('Do not assure the player that this zone suits their level.')
    expect(prompt).toContain('\\"reference\\":null')
    expect(prompt).not.toContain('30-35')
  })

  it.each([
    { map: 37, zone: 'Elwynn Forest', instanceType: 'none', instanceID: null },
    { map: 350, zone: 'Karazhan', instanceType: 'raid', instanceID: 532 },
    { map: 1339, zone: 'Warsong Gulch', instanceType: 'pvp', instanceID: 2106 },
  ] as const)('narrates $zone after a stable arrival using the persona and existing speech host', async (destination) => {
    const result = await locationCompanion()
    expect(result.stream).not.toHaveBeenCalled()
    Object.assign(result.state.bridge!.snapshot!, destination)
    await result.refreshAt(now + 1000)
    await result.refreshAt(now + 3999)
    expect(result.stream).not.toHaveBeenCalled()
    await result.refreshAt(now + 4000)
    await expect.poll(() => result.stream.mock.calls.length).toBe(1)
    await expect.poll(() => JSON.stringify(result.synthesize.mock.calls)).toContain('这里的旧事')
    const request = result.stream.mock.calls[0]
    const prompt = JSON.stringify(request[2])
    expect(prompt).toContain(destination.zone)
    expect(prompt).toContain(destination.instanceType)
    expect(prompt).toContain('You are Sylvanas')
    expect(prompt).toContain('Mage')
    expect(request[3]?.supportsTools).toBe(false)
    expect(request[3]?.taskTools).toEqual([])
    expect(invokeMocks.screenshot).not.toHaveBeenCalled()
    await result.refreshAt(now + 5000)
    expect(result.stream).toHaveBeenCalledTimes(1)
  })

  it('waits until combat ends and narrates only the final destination', async () => {
    const result = await locationCompanion()
    Object.assign(result.state.bridge!.snapshot!, { map: 37, zone: 'Elwynn Forest', combat: true })
    await result.refreshAt(now + 1000)
    Object.assign(result.state.bridge!.snapshot!, { map: 52, zone: 'Westfall' })
    await result.refreshAt(now + 2000)
    await result.refreshAt(now + 10_000)
    expect(result.stream).not.toHaveBeenCalled()
    result.state.bridge!.snapshot!.combat = false
    await result.refreshAt(now + 11_000)
    await expect.poll(() => result.stream.mock.calls.length).toBe(1)
    expect(JSON.stringify(result.stream.mock.calls[0][2])).toContain('Westfall')
    expect(JSON.stringify(result.stream.mock.calls[0][2])).not.toContain('Elwynn Forest')
  })

  it('recognizes an instance arrival across the real loading-screen offline gap', async () => {
    const result = await locationCompanion()
    result.state.bridge!.snapshot!.online = false
    await result.refreshAt(now + 1000)
    expect(result.stream).not.toHaveBeenCalled()
    Object.assign(result.state.bridge!.snapshot!, { online: true, map: 350, zone: 'Karazhan', instanceType: 'raid', instanceID: 532 })
    await result.refreshAt(now + 35_000)
    await result.refreshAt(now + 38_000)
    await expect.poll(() => result.stream.mock.calls.length).toBe(1)
    expect(JSON.stringify(result.stream.mock.calls[0][2])).toContain('Karazhan')
  })

  it.each(['feature-disabled', 'zone-disabled', 'muted', 'chat-missing', 'speech-missing'] as const)('does not request an anecdote when %s', async (condition) => {
    const result = await locationCompanion()
    if (condition === 'feature-disabled')
      result.preferences.locationEnabled = false
    if (condition === 'zone-disabled')
      result.state.settings.zone = false
    if (condition === 'muted')
      result.controls.setSpeechMuted(true)
    if (condition === 'chat-missing')
      result.cards.cards.get('wow-test-character')!.extensions.wowCompanion.modules.consciousness = { provider: '', model: '' }
    if (condition === 'speech-missing')
      result.cards.cards.get('wow-test-character')!.extensions.wowCompanion.modules.speech = { provider: '', model: '', voice_id: '' }
    Object.assign(result.state.bridge!.snapshot!, { map: 37, zone: 'Elwynn Forest' })
    await result.refreshAt(now + 1000)
    await result.refreshAt(now + 5000)
    expect(result.stream).not.toHaveBeenCalled()
    expect(result.output).not.toHaveBeenCalled()
  })

  it.each(['combat', 'map-changed', 'owner-stopped', 'disabled', 'character-changed'] as const)('discards delayed narration when %s', async (condition) => {
    const result = await locationCompanion()
    let signal: AbortSignal | undefined
    const gate = Promise.withResolvers<void>()
    result.stream.mockImplementation(async (_model, _provider, _conversation, options) => {
      signal = options?.abortSignal
      await gate.promise
      await options?.onStreamEvent?.({ type: 'text-delta', text: 'A stale anecdote.' })
    })
    Object.assign(result.state.bridge!.snapshot!, { map: 37, zone: 'Elwynn Forest' })
    await result.refreshAt(now + 1000)
    await result.refreshAt(now + 4000)
    await expect.poll(() => !!signal).toBe(true)
    if (condition === 'combat')
      result.state.bridge!.snapshot!.combat = true
    if (condition === 'map-changed')
      Object.assign(result.state.bridge!.snapshot!, { map: 52, zone: 'Westfall' })
    if (condition === 'disabled')
      result.preferences.locationEnabled = false
    if (condition === 'character-changed')
      result.sessions.activeSessionId = 'another-session'
    if (condition === 'owner-stopped')
      result.companion.stop()
    else
      await result.refreshAt(now + 5000)
    expect(signal?.aborted).toBe(true)
    gate.resolve()
    await nextTick()
    expect(result.output).not.toHaveBeenCalled()
  })

  it('never sends screenshots or invents local lore for an unknown map', async () => {
    const result = await locationCompanion()
    Object.assign(result.state.bridge!.snapshot!, { map: 999999, zone: 'Unknown custom area' })
    await result.refreshAt(now + 1000)
    await result.refreshAt(now + 4000)
    await expect.poll(() => result.stream.mock.calls.length).toBe(1)
    const prompt = JSON.stringify(result.stream.mock.calls[0][2])
    expect(prompt).toContain('No verified local lore is available')
    expect(prompt).toContain('Do not invent an anecdote')
    expect(invokeMocks.screenshot).not.toHaveBeenCalled()
  })
})

describe('woW companion faction and race', () => {
  beforeEach(() => vi.resetAllMocks())

  it('shows translated factions and localized race labels for each game, with explicit unknown values', async () => {
    const retail = liveState()
    const forever = liveState('forever')
    if (!retail.bridge?.snapshot || !forever.bridge?.snapshot)
      throw new Error('Expected snapshots')
    retail.bridge.snapshot.faction = 'Horde'
    retail.bridge.snapshot.race = '血精灵'
    forever.bridge.snapshot.faction = 'Neutral'
    forever.bridge.snapshot.race = '熊猫人'
    const { companion } = await renderPage(retail, 'zh-Hans', forever)
    await expect.element(page.getByText('部落', { exact: true })).toBeInTheDocument()
    await expect.element(page.getByText('血精灵', { exact: true })).toBeInTheDocument()
    await page.getByRole('button', { name: '魔兽世界：无限', exact: true }).click()
    await openSettingsDetails()
    await expect.element(page.getByText('中立', { exact: true })).toBeInTheDocument()
    await expect.element(page.getByText('熊猫人', { exact: true })).toBeInTheDocument()
    forever.bridge.snapshot.seq++
    forever.bridge.snapshot.faction = null
    forever.bridge.snapshot.race = null
    mockStates(retail, forever)
    await companion.refresh('forever')
    await expect.poll(() => page.getByText('未知', { exact: true }).elements().length).toBe(2)
  })

  it('updates ordinary chat with observed identity and never treats an unknown Pandaren faction as known', async () => {
    const state = liveState()
    const { companion, pinia } = await renderPage(state)
    await expect.element(page.getByText('Alliance', { exact: true })).toBeInTheDocument()
    await expect.element(page.getByText('Human', { exact: true })).toBeInTheDocument()
    companion.start(true)
    await companion.refresh('retail')
    expect(companion.profiles.retail.error).toBe('')
    const contexts = useChatContextStore(pinia)
    let text = JSON.stringify(contexts.getContextsSnapshot())
    expect(text).toContain('Observed player identity')
    expect(text).toContain('Alliance')
    expect(text).toContain('Human')
    if (!state.bridge?.snapshot)
      throw new Error('Expected snapshot')
    state.bridge.snapshot.seq++
    state.bridge.snapshot.faction = null
    state.bridge.snapshot.race = '熊猫人'
    mockStates(state)
    await companion.refresh('retail')
    text = JSON.stringify(contexts.getContextsSnapshot())
    expect(text).toContain('Unknown')
    expect(text).toContain('熊猫人')
    expect(text).toContain('Never infer faction from race')
    expect(text).toContain('Never extend them to real-world groups')
    expect(companion.profiles.retail.responseState).toBe('idle')
  })

  it('keeps death identity in chat context and speaks a fixed named encouragement without a chat request', async () => {
    const state = liveState()
    if (!state.bridge?.snapshot)
      throw new Error('Expected snapshot')
    state.bridge.snapshot.faction = 'Horde'
    state.bridge.snapshot.race = '血精灵'
    state.bridge.snapshot.name = '深烘拿铁'
    const { companion, pinia, synthesize, stream, refreshAt } = await speechCompanion(state)
    const dispatch = vi.spyOn(useContextBridgeStore(pinia), 'dispatchSparkNotifyReaction')
    onTestFinished(() => {
      dispatch.mockRestore()
    })
    state.bridge.snapshot.dead = true
    state.bridge.eventCursor = 1
    state.bridge.events = [{
      id: 1,
      type: 'death',
      timestamp: new Date(now + 1000).toISOString(),
      title: '角色阵亡',
      detail: '角色已死亡',
      snapshot: { ...state.bridge.snapshot },
      demo: false,
    }]
    await refreshAt(now + 1000)
    await expect.poll(() => synthesize.mock.calls.map(([request]) => request.text).join('')).toContain('深烘拿铁，这次倒下不是旅途的终点')
    expect(stream).not.toHaveBeenCalled()
    expect(dispatch).not.toHaveBeenCalled()
    const context = JSON.stringify(useChatContextStore(pinia).getContextsSnapshot())
    expect(context).toContain('Horde')
    expect(context).toContain('血精灵')
    expect(companion.profiles.retail.error).toBe('')
  })
})

describe('woW companion current player address', () => {
  beforeEach(() => vi.resetAllMocks())

  it('replaces the address after a character switch and a same-sequence name update', async () => {
    const state = liveState()
    if (!state.bridge?.snapshot)
      throw new Error('Expected snapshot')
    state.bridge.snapshot.name = 'Previous character'
    const { companion, pinia } = await renderPage(state)
    companion.start(true)
    await companion.refresh('retail')
    const contexts = useChatContextStore(pinia)
    const address = () => contexts.getContextsSnapshot()['wow-companion-player-address']
    await expect.poll(() => JSON.stringify(address())).toContain('Previous character')

    state.bridge.snapshot.guid = 'Player-2'
    state.bridge.snapshot.session = 'session-2'
    state.bridge.snapshot.name = '新旅人'
    mockStates(state)
    await companion.refresh('retail')
    await expect.poll(() => JSON.stringify(address())).toContain('新旅人')
    expect(JSON.stringify(address())).not.toContain('Previous character')
    expect(address()).toHaveLength(1)
    expect(address()?.[0]).toMatchObject({ contextId: 'wow-current-player-address', lane: 'wow:player-address', content: { game: 'retail' } })

    state.bridge.snapshot.name = '暮色行者'
    mockStates(state)
    await companion.refresh('retail')
    await expect.poll(() => JSON.stringify(address())).toContain('暮色行者')
    expect(JSON.stringify(address())).not.toContain('新旅人')
    expect(JSON.stringify(address())).toContain('precedence over older names')
    companion.stop()
    expect(contexts.getContextsSnapshot()).toEqual({})
  })

  it('uses the newest connected character across games without changing on older heartbeats', async () => {
    const retail = liveState()
    const forever = liveState('forever')
    if (!retail.bridge?.snapshot || !forever.bridge?.snapshot)
      throw new Error('Expected snapshots')
    retail.bridge.snapshot.name = 'Retail veteran'
    forever.bridge.snapshot.name = 'Forever newcomer'
    forever.bridge.snapshot.guid = 'Player-forever'
    forever.bridge.snapshot.session = 'forever-session'
    retail.bridge.events = [{ id: 1, type: 'connected', timestamp: new Date(Date.now() - 20_000).toISOString(), title: 'Connected', detail: '', snapshot: { ...retail.bridge.snapshot }, demo: false }]
    forever.bridge.events = [{ id: 1, type: 'connected', timestamp: new Date(Date.now() - 10_000).toISOString(), title: 'Connected', detail: '', snapshot: { ...forever.bridge.snapshot }, demo: false }]
    const { companion, pinia } = await renderPage(retail, 'en', forever)
    companion.start(true)
    await companion.refresh('retail')
    await companion.refresh('forever')
    const contexts = useChatContextStore(pinia)
    const address = () => JSON.stringify(contexts.getContextsSnapshot()['wow-companion-player-address'])
    await expect.poll(address).toContain('Forever newcomer')
    expect(address()).not.toContain('Retail veteran')

    retail.bridge.snapshot.seq++
    retail.bridge.snapshot.tick++
    mockStates(retail, forever)
    await companion.refresh('retail')
    expect(address()).toContain('Forever newcomer')

    retail.bridge.snapshot.guid = 'Player-new-retail'
    retail.bridge.snapshot.session = 'new-retail-session'
    retail.bridge.snapshot.name = 'Newest retail character'
    retail.bridge.events = [{ id: 2, type: 'connected', timestamp: new Date().toISOString(), title: 'Connected', detail: '', snapshot: { ...retail.bridge.snapshot }, demo: false }]
    mockStates(retail, forever)
    await companion.refresh('retail')
    await expect.poll(address).toContain('Newest retail character')
    expect(address()).not.toContain('Forever newcomer')

    retail.bridge.status = 'stale'
    mockStates(retail, forever)
    await companion.refresh('retail')
    await companion.refresh('forever')
    await expect.poll(address).toContain('neutral second-person wording')
    expect(address()).not.toContain('Newest retail character')
    expect(address()).not.toContain('Forever newcomer')
    expect(JSON.stringify(contexts.getContextsSnapshot())).toContain('wow:forever:player')
  })

  it.each(['offline', 'disabled', 'demo', 'blank', 'unavailable'] as const)('removes the name for an %s observation', async (condition) => {
    const state = liveState()
    if (!state.bridge?.snapshot)
      throw new Error('Expected snapshot')
    state.bridge.snapshot.name = 'Only current name'
    const { companion, pinia } = await renderPage(state)
    companion.start(true)
    await companion.refresh('retail')
    const contexts = useChatContextStore(pinia)
    const address = () => JSON.stringify(contexts.getContextsSnapshot()['wow-companion-player-address'])
    await expect.poll(address).toContain('Only current name')

    if (condition === 'offline')
      state.bridge.snapshot.online = false
    if (condition === 'disabled')
      state.settings.enabled = false
    if (condition === 'demo') {
      state.bridge.status = 'demo'
      state.bridge.source = 'demo'
      state.settings.allowDemo = true
    }
    if (condition === 'blank')
      state.bridge.snapshot.name = ''
    mockStates(state)
    if (condition === 'unavailable')
      invokeMocks.getState.mockRejectedValue(new Error('Bridge unavailable'))
    await companion.refresh('retail')
    await expect.poll(address).toContain('No current online Warcraft character name is available.')
    expect(address()).not.toContain('Only current name')
    expect(contexts.getContextsSnapshot()['wow-companion-player-address']?.[0]?.content).toEqual({ game: null })
  })

  it.each((['en', 'zh-Hans'] as const).flatMap(locale => [{ locale, tradeoff: false }, { locale, tradeoff: true }]))('uses the current name and translated game-confirmation notice in $locale with tradeoff=$tradeoff without a voice session', async ({ locale, tradeoff }) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(now)
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const previousLocale = i18n.global.locale.value
    i18n.global.locale.value = locale
    onTestFinished(() => {
      i18n.global.locale.value = previousLocale
    })
    const state = liveState()
    if (!state.bridge?.snapshot)
      throw new Error('Expected snapshot')
    state.bridge.snapshot.name = '深烘拿铁'
    const comparison = comparisonFixture({ session: state.bridge.snapshot.session, guid: state.bridge.snapshot.guid })
    if (tradeoff) {
      comparison.current!.stats.push({ key: 'ITEM_MOD_MASTERY_RATING_SHORT', value: 37 }, { key: 'ITEM_MOD_STRENGTH_SHORT', value: 100 })
      comparison.candidate.stats.push({ key: 'ITEM_MOD_MASTERY_RATING_SHORT', value: 30 }, { key: 'ITEM_MOD_STRENGTH_SHORT', value: 1 })
      comparison.assessment = { verdict: 'review', reason: 'primary_upgrade_tradeoff' }
      comparison.deltas.push({ key: 'ITEM_MOD_MASTERY_RATING_SHORT', before: 37, after: 30 })
    }
    state.bridge.equipmentComparisons = [comparison]
    state.bridge.equipmentOffer = {
      v: 1,
      kind: 'offer',
      s: comparison.session,
      g: comparison.guid,
      id: comparison.id,
      q: 1,
      st: 'ready',
      slot: comparison.slot,
      item: comparison.candidate.itemID,
      n: comparison.candidate.name,
      il: comparison.candidate.itemLevel,
      old: comparison.current!.itemID,
      ol: comparison.current!.itemLevel,
      until: Math.floor(Date.now() / 1000) + 120,
    }
    const { companion } = await renderPage(state, locale, disabledForever())
    companion.start(true)
    await companion.refresh('retail')
    expect(companion.profiles.retail.error).toBe('')
    if (tradeoff) {
      expect(companion.equipmentPrompt).toBeNull()
      expect(companion.profiles.retail.state.bridge?.equipmentComparisons[0].assessment.reason).toBe('primary_upgrade_tradeoff')
      return
    }
    await expect.poll(() => companion.equipmentPrompt?.text).toContain('深烘拿铁')
    expect(companion.equipmentPrompt?.text).toContain('New robe')
    expect(companion.equipmentPrompt?.text).toContain(locale === 'en' ? 'congratulations on' : '恭喜获得')
    expect(companion.equipmentPrompt?.text).toContain(locale === 'en' ? 'stronger' : '又变强了')
    expect(companion.equipmentPrompt?.text).toContain('100 → 120')
    expect(companion.equipmentPrompt?.text).not.toContain('equipment-prompt')
    expect(companion.equipmentPrompt?.text).not.toContain('ITEM_MOD_')
    expect(companion.equipmentPrompt?.phase).toBe('notice')
    expect(companion.equipmentPrompt?.text).toContain(locale === 'en' ? 'Confirm the equipment change in the game.' : '请在游戏内确认换装')
    expect(page.getByRole('button', { name: locale === 'en' ? 'Yes' : '好', exact: true }).query()).toBeNull()

    state.bridge.snapshot.guid = 'Player-next'
    state.bridge.snapshot.session = 'next-login'
    state.bridge.snapshot.name = 'Next character'
    mockStates(state)
    await companion.refresh('retail')
    await expect.poll(() => companion.equipmentPrompt).toBeNull()
  })
})

describe('woW companion character level history', () => {
  it('follows the live character and permits an explicit offline selection for affinity', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(now)
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const state = liveState()
    state.levelHistory.characters = [levelCharacter()]
    const { router, companion } = await renderPage(state, 'en', disabledForever(), false)
    const delayed = Promise.withResolvers<CompanionMemoryState>()
    const original = invokeMocks.memoryGet.getMockImplementation()!
    invokeMocks.memoryGet.mockImplementation(async (scope: MemoryScope) => {
      if (scope.character?.guid === 'Player-2')
        return delayed.promise
      return original(scope)
    })
    await router.push('/settings/wow-memories')
    const badge = page.getByText('Affinity level 1 of 6', { exact: true })
    await expect.element(badge).toBeVisible()
    state.bridge!.snapshot = { ...snapshot, guid: 'Player-2', name: 'Priest', session: 'second' }
    await companion.refresh('retail')
    await expect.element(badge).not.toBeInTheDocument()
    expect(invokeMocks.memoryGet).toHaveBeenCalledWith(expect.objectContaining({ character: { game: 'retail', account: snapshot.account, guid: 'Player-2' } }))
    state.bridge = null
    await companion.refresh('retail')
    await expect.element(page.getByText('Log in to a character or select one from the list.')).toBeVisible()
    delayed.resolve(await original({ personaId: 'default', character: { game: 'retail', account: snapshot.account, guid: 'Player-2' } }))
    await page.getByRole('combobox', { name: 'Character', exact: true }).click()
    await page.getByRole('option', { name: /Mage.*Azeroth/ }).click()
    await expect.element(badge).toBeVisible()
    expect(invokeMocks.memoryGet).toHaveBeenLastCalledWith(expect.objectContaining({ character: { game: 'retail', account: snapshot.account, guid: snapshot.guid } }))
  })

  beforeEach(() => vi.resetAllMocks())

  it('shows real dates and multi-day intervals, and averages only complete single levels', async () => {
    const state = liveState()
    state.levelHistory.characters = [levelCharacter()]
    if (state.bridge?.snapshot)
      state.bridge.snapshot.level = 31
    await renderPage(state, 'zh-Hans')
    const character = page.getByRole('article', { name: 'Mage · Azeroth · account-1', exact: true })
    await expect.element(character.getByText('3天 0小时 0分 0秒', { exact: true })).toBeInTheDocument()
    await expect.element(character.getByText('2', { exact: true })).toBeInTheDocument()
    await character.getByRole('button', { name: '查看等级历史', exact: true }).click()
    await expect.element(character.getByRole('row', { name: /29 → 30/ })).toHaveTextContent('2天 0小时 0分 0秒')
    await expect.element(character.getByRole('row', { name: /30 → 31/ })).toHaveTextContent('4天 0小时 0分 0秒')
    await expect.element(character.getByRole('row', { name: /28 → 29/ })).toHaveTextContent('并非该等级的完整用时')
    await expect.element(character.getByRole('row', { name: /首次发现该等级/ })).toHaveTextContent('未知')
    const date = character.element().querySelector(`time[datetime="${new Date(now).toISOString()}"]`)
    expect(date?.textContent).toContain('2026')
    await expect.element(page.getByText('两次升级之间的离线、游玩其他角色及关闭魔兽陪伴精灵的时间均计入。重启后保留记录。', { exact: true })).toBeInTheDocument()
  })

  it('keeps same-name characters separate and puts the current character first', async () => {
    const state = liveState()
    state.levelHistory.characters = [
      levelCharacter({ account: 'account-2', realm: 'Lordaeron', guid: 'Player-2', lastSeen: now + 5000 }),
      levelCharacter(),
    ]
    await renderPage(state)
    const main = page.getByRole('article', { name: 'Mage · Azeroth · account-1', exact: true })
    const alt = page.getByRole('article', { name: 'Mage · Lordaeron · account-2', exact: true })
    await expect.element(main.getByText('Current character', { exact: true })).toBeInTheDocument()
    await expect.element(alt.getByText('Current character', { exact: true })).not.toBeInTheDocument()
    const cards = page.getByRole('article').elements()
    expect(cards.indexOf(main.element())).toBeLessThan(cards.indexOf(alt.element()))
    await alt.getByRole('button', { name: 'Show level history', exact: true }).click()
    await expect.element(alt.getByRole('rowheader', { name: '30 → 31', exact: true })).toBeInTheDocument()
    await expect.element(main.getByRole('button', { name: 'Show level history', exact: true })).toHaveAttribute('aria-expanded', 'false')
  })

  it('marks missed changes and clock changes without inventing per-level durations', async () => {
    const state = liveState()
    const character = levelCharacter()
    character.records.push(
      { id: 5, fromLevel: 31, level: 34, recordedAt: now + 60_000, source: 'gap', durationMs: null, durationBasis: 'unknown' },
      { id: 6, fromLevel: 34, level: 35, recordedAt: now + 30_000, source: 'clock-change', durationMs: null, durationBasis: 'unknown' },
      { id: 7, fromLevel: 35, level: 20, recordedAt: now + 40_000, source: 'decrease', durationMs: null, durationBasis: 'unknown' },
    )
    character.currentLevel = 20
    character.lastSeen = now + 40_000
    state.levelHistory.characters = [character]
    if (state.bridge?.snapshot)
      state.bridge.snapshot.level = 20
    await renderPage(state)
    const card = page.getByRole('article', { name: 'Mage · Azeroth · account-1', exact: true })
    await expect.element(card.getByText('3d 0h 0m 0s', { exact: true })).toBeInTheDocument()
    await card.getByRole('button', { name: 'Show level history', exact: true }).click()
    const missed = card.getByRole('row', { name: /31 → 34/ })
    await expect.element(missed).toHaveTextContent('Unknown')
    await expect.element(missed).toHaveTextContent('Upgrade times are unknown.')
    await expect.element(card.getByRole('rowheader', { name: '31 → 32', exact: true })).not.toBeInTheDocument()
    await expect.element(card.getByRole('row', { name: /34 → 35/ })).toHaveTextContent('Computer clock changed.')
    await expect.element(card.getByRole('row', { name: /35 → 20/ })).toHaveTextContent('No upgrade interval applies.')
  })

  it('isolates saved level histories between the Retail and Forever pages', async () => {
    const retail = liveState()
    const forever = disabledForever()
    retail.levelHistory.characters = [levelCharacter({ name: 'Retail mage' })]
    forever.levelHistory.characters = [levelCharacter({ name: 'Forever warrior' })]
    await renderPage(retail, 'en', forever)
    await expect.element(page.getByRole('article', { name: 'Retail mage · Azeroth · account-1', exact: true })).toBeInTheDocument()
    await expect.element(page.getByRole('article', { name: 'Forever warrior · Azeroth · account-1', exact: true })).not.toBeInTheDocument()
    await page.getByRole('button', { name: 'World of Warcraft: Forever', exact: true }).click()
    await openSettingsDetails()
    await expect.element(page.getByRole('article', { name: 'Forever warrior · Azeroth · account-1', exact: true })).toBeInTheDocument()
    await expect.element(page.getByRole('article', { name: 'Retail mage · Azeroth · account-1', exact: true })).not.toBeInTheDocument()
  })

  it('shows the empty state and storage errors without presenting an unknown average as zero', async () => {
    const state = liveState()
    state.levelHistory.storageError = 'Level history disk unavailable'
    const { companion } = await renderPage(state)
    await expect.element(page.getByText('No level history yet.', { exact: false })).toBeInTheDocument()
    await expect.element(page.getByRole('alert')).toHaveTextContent('Level history disk unavailable')
    const baseline = levelCharacter()
    baseline.records = baseline.records.slice(0, 1)
    baseline.currentLevel = 28
    state.levelHistory.characters = [baseline]
    state.bridge = null
    mockStates(state)
    await companion.refresh('retail')
    const card = page.getByRole('article', { name: 'Mage · Azeroth · account-1', exact: true })
    await expect.element(card.getByText('Unknown', { exact: true })).toBeInTheDocument()
    await expect.element(card.getByText('0s', { exact: true })).not.toBeInTheDocument()
    await expect.element(card.getByText('Current character', { exact: true })).not.toBeInTheDocument()
    await expect.element(page.getByText('No level history yet.', { exact: false })).not.toBeInTheDocument()
  })

  it.each([375, 1024])('keeps every level record in a scrollable table at %i pixels', async (width) => {
    await page.viewport(width, 900)
    const state = liveState()
    const character = levelCharacter()
    for (let id = 5; id <= 14; id++) {
      character.records.push({ id, fromLevel: id + 26, level: id + 27, recordedAt: now + (id - 4) * 1000, source: 'live', durationMs: 1000, durationBasis: 'complete' })
    }
    character.currentLevel = 41
    character.lastSeen = now + 10_000
    state.levelHistory.characters = [character]
    if (state.bridge?.snapshot)
      state.bridge.snapshot.level = 41
    await renderPage(state, 'zh-Hans')
    const card = page.getByRole('article', { name: 'Mage · Azeroth · account-1', exact: true })
    await card.getByRole('button', { name: '查看等级历史', exact: true }).click()
    await expect.poll(() => card.getByRole('row').elements().length).toBe(15)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width)
    expect(card.element().getBoundingClientRect().right).toBeLessThanOrEqual(width)
    const scroller = card.element().querySelector('table')?.parentElement
    if (!scroller)
      throw new Error('Expected a level history table scroll area')
    expect(getComputedStyle(scroller).overflowX).toBe('auto')
    if (width === 375)
      expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth)
    await card.screenshot({ path: `__screenshots__/wow-companion-level-history-${width}.png` })
  })
})

describe('woW companion gold ledger', () => {
  beforeEach(() => vi.resetAllMocks())

  it('shows exact large totals, signed net changes, and each account separately', async () => {
    await page.viewport(1024, 900)
    const state = liveState()
    state.gold.accounts.push({
      account: 'account-2',
      name: 'Alt account',
      earned: '9007199254740994',
      spent: '9007199254753561',
      net: '-12567',
      balance: '20000',
      characterCount: 1,
      firstSeen: now,
      lastSeen: now,
      characters: [{ guid: 'Player-2', name: 'Warrior', realm: 'Lordaeron', copper: 20000, earned: '9007199254740994', spent: '9007199254753561', net: '-12567', firstSeen: now, lastSeen: now }],
    })
    await renderPage(state)

    await expect.element(page.getByRole('heading', { name: 'Gold ledger', exact: true })).toBeInTheDocument()
    const main = page.getByRole('article', { name: 'Main account' })
    const alt = page.getByRole('article', { name: 'Alt account' })
    await expect.element(main.getByRole('rowheader', { name: 'Mage' })).toBeInTheDocument()
    await expect.element(main.getByRole('cell', { name: '1,234g 56s 78c', exact: true })).toBeInTheDocument()
    await expect.element(alt.getByRole('rowheader', { name: 'Warrior' })).toBeInTheDocument()
    await expect.element(alt.getByRole('cell', { name: '900,719,925,474g 9s 94c', exact: true })).toBeInTheDocument()
    await expect.element(alt.getByText('−1g 25s 67c', { exact: true })).toBeInTheDocument()
  })

  it('keeps a draft label across polling and saves it through main', async () => {
    const { companion } = await renderPage()
    const label = page.getByRole('textbox', { name: 'Account label', exact: true })
    await label.fill('Raiding account')
    const refreshed = liveState()
    refreshed.gold.accounts[0]!.balance = '12345679'
    mockStates(refreshed)
    await companion.refresh('retail')
    await expect.element(label).toHaveValue('Raiding account')

    const saved = liveState()
    saved.gold.accounts[0]!.name = 'Raiding account'
    invokeMocks.setAccountName.mockResolvedValue(saved)
    mockStates(saved)
    await page.getByRole('button', { name: 'Save label', exact: true }).click()

    expect(invokeMocks.setAccountName).toHaveBeenCalledWith({ game: 'retail', request: { account: 'account-1', name: 'Raiding account' } })
    await expect.element(page.getByRole('article', { name: 'Raiding account' })).toBeInTheDocument()
    await expect.element(page.getByText('Saved.', { exact: true })).toHaveAttribute('role', 'status')
  })

  it('shows an empty ledger and no current balance for demo capture', async () => {
    const state = liveState()
    state.gold.accounts = []
    if (state.bridge) {
      state.bridge.status = 'demo'
      state.bridge.source = 'demo'
    }
    await renderPage(state)

    await expect.element(page.getByText('No real money observations yet.', { exact: false })).toBeInTheDocument()
    await expect.element(page.getByText('Current money is unavailable.', { exact: false })).toBeInTheDocument()
    expect(page.getByRole('article').elements()).toHaveLength(0)
    await expect.element(page.getByText('1,234g 56s 78c', { exact: true })).not.toBeInTheDocument()
  })

  it('reports storage failures without confirming the label was saved', async () => {
    await renderPage()
    const failed = liveState()
    failed.gold.storageError = 'Disk full'
    invokeMocks.setAccountName.mockResolvedValue(failed)
    mockStates(failed)
    await page.getByRole('textbox', { name: 'Account label', exact: true }).fill('Main')
    await page.getByRole('button', { name: 'Save label', exact: true }).click()

    await expect.element(page.getByRole('alert')).toHaveTextContent('Disk full')
    expect(page.getByText('Saved.', { exact: true }).elements()).toHaveLength(0)
  })

  it('keeps recorded balances but hides current money after a capture error', async () => {
    const state = liveState()
    if (state.bridge)
      state.bridge.error = 'Checksum mismatch'
    await renderPage(state)

    await expect.element(page.getByText('Current money is unavailable.', { exact: false })).toBeInTheDocument()
    await expect.element(page.getByRole('article', { name: 'Main account' }).getByRole('cell', { name: '1,234g 56s 78c', exact: true })).toBeInTheDocument()
  })

  it.each([375, 1024])('keeps the character table inside a %i pixel viewport', async (width) => {
    await page.viewport(width, 900)
    const state = liveState()
    state.gold.accounts[0]!.name = '主账号'
    state.gold.accounts[0]!.characters[0]!.name = '法师'
    state.gold.accounts[0]!.characters[0]!.realm = '艾泽拉斯'
    await renderPage(state, 'zh-Hans')
    const account = page.getByRole('article', { name: '主账号' })
    await expect.element(page.getByRole('heading', { name: '金币账本', exact: true })).toBeInTheDocument()
    const article = account.element()
    const table = article.querySelector('table')
    const scroller = table?.parentElement
    if (!scroller)
      throw new Error('Expected a character table scroll area')
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width)
    expect(article.getBoundingClientRect().right).toBeLessThanOrEqual(width)
    expect(getComputedStyle(scroller).overflowX).toBe('auto')
    if (width === 375)
      expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth)
    await account.screenshot({ path: `__screenshots__/wow-companion-gold-${width}.png` })
  })

  it('updates chat money context silently and removes stale observations', async () => {
    const { companion, pinia } = await renderPage()
    companion.start(true)
    await companion.refresh('retail')
    const contexts = useChatContextStore(pinia)
    await expect.poll(() => JSON.stringify(contexts.getContextsSnapshot())).toContain('12345678')
    expect(JSON.stringify(contexts.getContextsSnapshot())).toContain('100 copper = 1 silver')

    const changed = liveState()
    if (changed.bridge?.snapshot) {
      changed.bridge.snapshot.seq = 2
      changed.bridge.snapshot.copper = 12345679
      changed.bridge.snapshot.earned = 50001
    }
    mockStates(changed)
    await companion.refresh('retail')
    expect(JSON.stringify(contexts.getContextsSnapshot())).toContain('12345679')
    expect(companion.profiles.retail.responseState).toBe('idle')

    if (changed.bridge)
      changed.bridge.error = 'Checksum mismatch'
    mockStates(changed)
    await companion.refresh('retail')
    expect(Object.keys(contexts.getContextsSnapshot())).toEqual(['wow-companion-player-address'])
    expect(JSON.stringify(contexts.getContextsSnapshot())).toContain('neutral second-person wording')
    expect(JSON.stringify(contexts.getContextsSnapshot())).not.toContain('12345679')
    expect(JSON.stringify(contexts.getContextsSnapshot())).not.toContain('wow:retail:player')

    if (changed.bridge)
      changed.bridge.error = null
    await companion.refresh('retail')
    expect(JSON.stringify(contexts.getContextsSnapshot())).toContain('12345679')

    if (changed.bridge)
      changed.bridge.status = 'stale'
    mockStates(changed)
    await companion.refresh('retail')
    expect(Object.keys(contexts.getContextsSnapshot())).toEqual(['wow-companion-player-address'])
    expect(JSON.stringify(contexts.getContextsSnapshot())).toContain('neutral second-person wording')
    expect(JSON.stringify(contexts.getContextsSnapshot())).not.toContain('12345679')
    expect(JSON.stringify(contexts.getContextsSnapshot())).not.toContain('wow:retail:player')
  })

  it('requires specific zone level evidence when an eleven-level character asks for leveling advice', async () => {
    const state = liveState()
    Object.assign(state.bridge!.snapshot!, { level: 11, zone: '奥丹姆', map: 249 })
    const { companion, pinia } = await renderPage(state)
    companion.start(true)
    await companion.refresh('retail')
    const contexts = useChatContextStore(pinia)
    const text = JSON.stringify(contexts.getContextsSnapshot())

    expect(text).toContain('\\"level\\":11')
    expect(text).toContain('Expansion-wide leveling ranges do not establish suitability for a specific zone')
    expect(text).toContain('below a verified zone minimum')
    expect(text).toContain('recommend returning later')
    expect(text).toContain('Do not describe a recommendation as a hard access restriction')
    expect(text).toContain('Current zone level limits and Chromie Time are not observed')
  })
})

describe('woW version profiles', () => {
  beforeEach(() => vi.resetAllMocks())

  it('opens both version pages and discards unsaved settings when switching', async () => {
    const retail = liveState()
    const forever = disabledForever()
    forever.settings.cooldownSeconds = 7
    await renderPage(retail, 'en', forever)
    await page.getByRole('spinbutton', { name: 'Minimum seconds between reactions' }).fill('99')
    await page.getByRole('button', { name: 'World of Warcraft: Forever', exact: true }).click()
    await openSettingsDetails()

    await expect.element(page.getByRole('heading', { name: 'World of Warcraft: Forever', exact: true })).toBeInTheDocument()
    await expect.element(page.getByText('Companion disabled', { exact: true })).toBeInTheDocument()
    await expect.element(page.getByText('This version is prepared before the client release.', { exact: false })).not.toBeInTheDocument()
    await expect.element(page.getByRole('spinbutton', { name: 'Minimum seconds between reactions' })).toHaveValue(7)
    await expect.element(page.getByRole('button', { name: 'Start demo', exact: true })).toBeDisabled()
    await page.screenshot({ path: '__screenshots__/wow-companion-forever-page.png' })
    expect(page.getByRole('article').elements()).toHaveLength(0)

    await page.getByRole('button', { name: 'World of Warcraft Retail', exact: true }).click()
    await openSettingsDetails()
    await expect.element(page.getByRole('heading', { name: 'World of Warcraft Retail', exact: true })).toBeInTheDocument()
    await expect.element(page.getByRole('spinbutton', { name: 'Minimum seconds between reactions' })).toHaveValue(20)
    expect(invokeMocks.setSettings).not.toHaveBeenCalled()
    await page.screenshot({ path: '__screenshots__/wow-companion-retail-page.png' })
  })

  it('enables a profile whose bridge has never connected', async () => {
    const forever = disabledForever()
    const { companion } = await renderPage(liveState(), 'en', forever)
    await page.getByRole('button', { name: 'World of Warcraft: Forever', exact: true }).click()
    await openSettingsDetails()
    expect(companion.profiles.forever.state.updatedAt).toBe(0)
    await expect.element(page.getByRole('switch', { name: 'Enable companion', exact: false })).toBeEnabled()
    await page.getByRole('switch', { name: 'Enable companion', exact: false }).click()
    const enabled = structuredClone(forever)
    enabled.settings.enabled = true
    invokeMocks.setSettings.mockResolvedValue(enabled)
    mockStates(liveState(), enabled)
    await page.getByRole('button', { name: 'Save preferences' }).click()
    expect(invokeMocks.setSettings).toHaveBeenCalledWith({ game: 'forever', settings: enabled.settings })
    expect(companion.profiles.forever.state.settings.enabled).toBe(true)
  })

  it('saves calibration and demo commands only to the visible version', async () => {
    const retail = liveState()
    const forever = liveState('forever')
    if (forever.bridge)
      forever.bridge.config.x = 128
    const { companion } = await renderPage(retail, 'en', forever)
    await page.getByRole('button', { name: 'World of Warcraft: Forever', exact: true }).click()
    await openSettingsDetails()
    await expect.element(page.getByRole('spinbutton', { name: 'Grid left (X)' })).toHaveValue(128)
    const saved = structuredClone(forever)
    if (!saved.bridge)
      throw new Error('Expected bridge')
    saved.bridge.config.x = 144
    invokeMocks.setCapture.mockImplementation(async () => {
      mockStates(retail, saved)
      return saved
    })
    await page.getByRole('spinbutton', { name: 'Grid left (X)' }).fill('144')
    await page.getByRole('button', { name: 'Apply calibration' }).click()
    expect(invokeMocks.setCapture).toHaveBeenCalledWith({ game: 'forever', capture: saved.bridge.config })
    expect(companion.profiles.retail.state.bridge?.config.x).toBe(8)
    const demo = structuredClone(saved)
    if (!demo.bridge)
      throw new Error('Expected bridge')
    demo.bridge.status = 'demo'
    demo.bridge.source = 'demo'
    invokeMocks.demo.mockImplementation(async () => {
      mockStates(retail, demo)
      return demo
    })
    await page.getByRole('button', { name: 'Start demo', exact: true }).click()
    expect(invokeMocks.demo).toHaveBeenCalledWith({ game: 'forever', request: { enabled: true, action: 'none' } })
    expect(companion.profiles.retail.state.bridge?.source).toBe('screen')
    await expect.element(page.getByText('Current money is unavailable.', { exact: false })).toBeInTheDocument()
  })

  it('saves three independent pickup switches for Forever without changing Retail', async () => {
    const retail = liveState()
    const forever = liveState('forever')
    const { companion } = await renderPage(retail, 'en', forever)
    await page.getByRole('button', { name: 'World of Warcraft: Forever', exact: true }).click()
    const upgrade = page.getByRole('switch', { name: 'Better gear for the same slot' })
    const materials = page.getByRole('switch', { name: 'Profession materials' })
    const quests = page.getByRole('switch', { name: 'Quest items' })
    await expect.element(upgrade).toBeChecked()
    await expect.element(materials).not.toBeChecked()
    await expect.element(quests).not.toBeChecked()
    await upgrade.click()
    await materials.click()
    await quests.click()
    const saved = structuredClone(forever)
    Object.assign(saved.settings, { lootUpgrades: false, lootMaterials: true, lootQuestItems: true })
    invokeMocks.setSettings.mockImplementation(async () => {
      mockStates(retail, saved)
      return saved
    })
    await page.getByRole('button', { name: 'Save preferences' }).click()
    expect(invokeMocks.setSettings).toHaveBeenCalledWith({ game: 'forever', settings: saved.settings })
    await expect.poll(() => companion.profiles.forever.state.settings.lootMaterials).toBe(true)
    await page.getByRole('button', { name: 'World of Warcraft Retail', exact: true }).click()
    await expect.element(upgrade).toBeChecked()
    await expect.element(materials).not.toBeChecked()
    await expect.element(quests).not.toBeChecked()
    await page.getByRole('button', { name: 'World of Warcraft: Forever', exact: true }).click()
    await expect.element(upgrade).not.toBeChecked()
    await expect.element(materials).toBeChecked()
    await expect.element(quests).toBeChecked()
  })

  it('keeps pending account saves and settings feedback on their original page', async () => {
    const retail = liveState()
    const forever = liveState('forever')
    forever.gold.accounts[0]!.name = 'Forever account'
    forever.gold.accounts[0]!.balance = '500'
    forever.settings.cooldownSeconds = 7
    const { companion } = await renderPage(retail, 'en', forever)
    const labelSave = Promise.withResolvers<CompanionState>()
    const settingsSave = Promise.withResolvers<CompanionState>()
    invokeMocks.setAccountName.mockReturnValue(labelSave.promise)
    invokeMocks.setSettings.mockReturnValue(settingsSave.promise)
    await page.getByRole('textbox', { name: 'Account label', exact: true }).fill('Retail saved label')
    await page.getByRole('button', { name: 'Save label', exact: true }).click()
    await page.getByRole('spinbutton', { name: 'Minimum seconds between reactions' }).fill('55')
    await page.getByRole('button', { name: 'Save preferences' }).click()
    await page.getByRole('button', { name: 'World of Warcraft: Forever', exact: true }).click()
    await openSettingsDetails()
    await expect.element(page.getByRole('textbox', { name: 'Account label', exact: true })).toHaveValue('Forever account')
    await expect.element(page.getByRole('spinbutton', { name: 'Minimum seconds between reactions' })).toHaveValue(7)
    const saved = structuredClone(retail)
    saved.gold.accounts[0]!.name = 'Retail saved label'
    saved.settings.cooldownSeconds = 55
    mockStates(saved, forever)
    labelSave.resolve(saved)
    settingsSave.resolve(saved)
    await expect.poll(() => companion.profiles.retail.state.settings.cooldownSeconds).toBe(55)
    await expect.element(page.getByRole('textbox', { name: 'Account label', exact: true })).toHaveValue('Forever account')
    expect(page.getByText('Saved.', { exact: true }).elements()).toHaveLength(0)
    expect(companion.profiles.forever.state.gold.accounts[0]!.balance).toBe('500')
    expect(invokeMocks.setSettings).toHaveBeenCalledWith({ game: 'retail', settings: { ...retail.settings, cooldownSeconds: 55 } })
  })

  it('keeps equal character and account identifiers in separate model contexts', async () => {
    const retail = liveState()
    const forever = liveState('forever')
    if (!forever.bridge?.snapshot)
      throw new Error('Expected snapshot')
    forever.bridge.snapshot.copper = 990011
    const { companion, pinia } = await renderPage(retail, 'en', forever)
    companion.start(true)
    await companion.refresh('retail')
    await companion.refresh('forever')
    const contexts = useChatContextStore(pinia)
    let text = JSON.stringify(contexts.getContextsSnapshot())
    expect(text).toContain('wow:retail:player')
    expect(text).toContain('wow:forever:player')
    expect(text).toContain('12345678')
    expect(text).toContain('990011')
    expect(text).toContain('Game version: forever')
    expect(companion.profiles.retail.responseState).toBe('idle')
    expect(companion.profiles.forever.responseState).toBe('idle')

    forever.bridge.source = 'demo'
    forever.bridge.status = 'demo'
    mockStates(retail, forever)
    await companion.refresh('forever')
    text = JSON.stringify(contexts.getContextsSnapshot())
    expect(text).toContain('wow:retail:player')
    expect(text).not.toContain('wow:forever:player')
    forever.settings.allowDemo = true
    await companion.refresh('forever')
    text = JSON.stringify(contexts.getContextsSnapshot())
    expect(text).toContain('wow:forever:player')
    expect(text).toContain('SIMULATION')
    forever.error = 'Forever bridge unavailable'
    await companion.refresh('forever')
    text = JSON.stringify(contexts.getContextsSnapshot())
    expect(text).not.toContain('wow:forever:player')
    expect(text).toContain('wow:retail:player')
    await page.getByRole('button', { name: 'World of Warcraft: Forever', exact: true }).click()
    await openSettingsDetails()
    await expect.element(page.getByRole('alert')).toHaveTextContent('Forever bridge unavailable')
    await page.getByRole('button', { name: 'World of Warcraft Retail', exact: true }).click()
    await openSettingsDetails()
    expect(page.getByRole('alert').elements()).toHaveLength(0)
  })

  it('keeps event cursors separate and reacts only for the latest character session', async () => {
    const retail = liveState()
    const forever = liveState('forever')
    retail.bridge!.snapshot!.name = 'Retail Mage'
    forever.bridge!.snapshot!.name = 'Forever Mage'
    const { companion, output, synthesize } = await speechCompanion(retail, forever)
    companion.start(true)
    await companion.refresh('retail')
    await companion.refresh('forever')
    const changedForever = structuredClone(forever)
    const changedRetail = structuredClone(retail)
    for (const state of [changedForever, changedRetail]) {
      if (!state.bridge)
        throw new Error('Expected bridge')
      Object.assign(state.bridge.snapshot!, { level: 31, seq: 2, tick: 2 })
      state.bridge.eventCursor = 1
      state.bridge.events = [{
        id: 1,
        type: 'level_up',
        timestamp: new Date().toISOString(),
        title: `${state.game} level up`,
        detail: `${state.game} event`,
        snapshot: { ...state.bridge.snapshot!, level: 31, seq: 2 },
        demo: false,
      }]
    }
    mockStates(retail, changedForever)
    await companion.refresh('forever')
    await expect.poll(() => output.mock.calls.length).toBe(1)
    await expect.poll(() => JSON.stringify(synthesize.mock.calls)).toContain('Forever Mage')
    expect(companion.profiles.retail.responseState).toBe('idle')
    mockStates(changedRetail, changedForever)
    await companion.refresh('retail')
    expect(companion.profiles.retail.responseState).toBe('idle')
    expect(output).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(synthesize.mock.calls)).not.toContain('Retail Mage')
    await expect.element(page.getByText('retail level up', { exact: true })).toBeInTheDocument()
    await expect.element(page.getByText('forever level up', { exact: true })).not.toBeInTheDocument()
    await page.getByRole('button', { name: '魔兽世界：无限', exact: true }).click()
    await openSettingsDetails()
    await expect.element(page.getByText('forever level up', { exact: true })).toBeInTheDocument()
    await expect.element(page.getByText('retail level up', { exact: true })).not.toBeInTheDocument()
  })

  it('rejects cross-version responses and ignores a read that predates a save', async () => {
    const { companion } = await renderPage()
    companion.stop()
    const oldRead = Promise.withResolvers<CompanionState>()
    invokeMocks.getState.mockReturnValueOnce(oldRead.promise)
    const reading = companion.refresh('retail')
    const saved = liveState()
    saved.settings.muted = true
    invokeMocks.setSettings.mockResolvedValue(saved)
    await companion.setSettings('retail', saved.settings)
    oldRead.resolve(liveState())
    await reading
    expect(companion.profiles.retail.state.settings.muted).toBe(true)
    invokeMocks.getState.mockResolvedValue(liveState('forever'))
    await companion.refresh('retail')
    expect(companion.profiles.retail.state.game).toBe('retail')
    expect(companion.profiles.retail.error).toContain('another game profile')
    invokeMocks.demo.mockResolvedValue(liveState('forever'))
    await expect(companion.demo('retail', { enabled: true, action: 'none' })).rejects.toThrow('another game profile')
  })
})

describe('woW map coordinates', () => {
  beforeEach(() => vi.resetAllMocks())

  it.each(['en', 'zh-Hans'])('shows map-relative coordinates for the selected game in %s', async (locale) => {
    const retail = liveState()
    const forever = liveState('forever')
    if (!retail.bridge?.snapshot || !forever.bridge?.snapshot)
      throw new Error('Expected both game snapshots')
    Object.assign(retail.bridge.snapshot, { px: 1234, py: 5678 })
    Object.assign(forever.bridge.snapshot, { px: 0, py: 10000 })
    const { router } = await renderPage(retail, locale, forever)
    const region = page.getByTestId('wow-coordinates')
    await expect.element(region.getByText(locale === 'en' ? 'Map coordinates' : '地图坐标', { exact: true })).toBeInTheDocument()
    await expect.element(region.getByText('X 12.34 · Y 56.78', { exact: true })).toBeInTheDocument()
    await router.push('/settings/wow-companion-forever')
    await openSettingsDetails()
    await expect.element(region.getByText('X 0.00 · Y 100.00', { exact: true })).toBeInTheDocument()
    await expect.element(region.getByText('X 12.34 · Y 56.78', { exact: true })).not.toBeInTheDocument()
  })

  it.each([
    { status: 'stale', online: true, map: 84, ageSeconds: 0 },
    { status: 'live', online: false, map: 84, ageSeconds: 0 },
    { status: 'live', online: true, map: 0, ageSeconds: 0 },
    { status: 'live', online: true, map: 84, ageSeconds: 6 },
  ] as const)('does not show an old coordinate pair as current: %j', async (observation) => {
    const state = liveState()
    if (!state.bridge?.snapshot)
      throw new Error('Expected snapshot')
    Object.assign(state.bridge, { status: observation.status, ageSeconds: observation.ageSeconds })
    Object.assign(state.bridge.snapshot, { px: 1234, py: 5678, online: observation.online, map: observation.map })
    await renderPage(state)
    const region = page.getByTestId('wow-coordinates')
    await expect.element(region.getByText('Unavailable in this observation', { exact: true })).toBeInTheDocument()
    await expect.element(region.getByText('X 12.34 · Y 56.78', { exact: true })).not.toBeInTheDocument()
  })

  it('updates the chat observation when the player moves without generating a proactive response', async () => {
    const state = liveState()
    if (!state.bridge?.snapshot)
      throw new Error('Expected snapshot')
    Object.assign(state.bridge.snapshot, { px: 1234, py: 5678 })
    const { companion, pinia } = await renderPage(state)
    companion.start(true)
    await companion.refresh('retail')
    const contexts = useChatContextStore(pinia)
    const currentContext = () => contexts.getContextBucketsSnapshot()
      .flatMap(bucket => bucket.messages)
      .find(message => message.contextId === 'wow-current-player-retail')
      ?.text ?? ''
    await expect.poll(currentContext).toContain('"px":1234')
    expect(currentContext()).toContain('fractions of the reported map multiplied by 10000')
    Object.assign(state.bridge.snapshot, { px: 1250, py: 5700, seq: 2, tick: 2 })
    mockStates(state)
    await companion.refresh('retail')
    await expect.poll(currentContext).toContain('"px":1250')
    expect(currentContext()).not.toContain('"px":1234')
    expect(companion.profiles.retail.responseState).toBe('idle')
    state.bridge.status = 'stale'
    mockStates(state)
    await companion.refresh('retail')
    expect(currentContext()).toBe('')
  })
})

describe('woW equipment view and chat context', () => {
  it.each(['en', 'zh-Hans'] as const)('shows a localized upgrade without equipment choices in %s', async (locale) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(now)
    const previousLocale = i18n.global.locale.value
    i18n.global.locale.value = locale
    onTestFinished(() => {
      i18n.global.locale.value = previousLocale
      vi.useRealTimers()
    })
    const { companion } = await renderPage(equipmentReviewState(true), locale)
    companion.start(true)
    await companion.refresh('retail')

    await expect.poll(() => companion.equipmentPrompt?.phase).toBe('review')
    expect(companion.equipmentPrompt?.text).toContain('邪恶女巫玺戒')
    expect(companion.equipmentPrompt?.text).toContain('10 → 19')
    expect(companion.equipmentPrompt?.text).toContain(locale === 'en' ? 'Congratulations' : '恭喜获得')
    expect(companion.equipmentPrompt?.text).not.toContain('equipment-prompt')
    expect(companion.equipmentPrompt?.phase).toBe('review')
  })

  it('keeps an unknown specialization in history without a spoken review', async () => {
    const result = await speechCompanion(equipmentReviewState())
    await result.companion.refresh('retail')
    expect(result.companion.equipmentPrompt).toBeNull()
    expect(result.synthesize).not.toHaveBeenCalled()
    expect(result.companion.profiles.retail.state.bridge?.equipment?.[0].name).toBe('邪恶女巫玺戒')
  })

  it('speaks an upgrade through the existing voice host without a game offer', async () => {
    const result = await speechCompanion(equipmentReviewState(true))
    await expect.poll(() => JSON.stringify(result.synthesize.mock.calls)).toContain('邪恶女巫玺戒')
    await expect.poll(() => result.companion.equipmentPrompt?.phase).toBe('review')
    expect(result.companion.equipmentPrompt?.text).toContain('又变强了')
    expect(result.companion.equipmentPrompt?.text).not.toContain('请在游戏内确认换装')
    expect(result.companion.profiles.retail.state.bridge?.equipmentOffer).toBeNull()
  })

  beforeEach(() => vi.resetAllMocks())

  it('explains how to update a supported bridge that only supplies character data', async () => {
    const { companion, pinia } = await renderPage()
    await expect.element(page.getByText('This bridge only provides character data.', { exact: false })).toBeInTheDocument()
    await expect.element(page.getByText('Use a 100 ms capture interval for quick equipment questions.', { exact: false })).toBeInTheDocument()
    companion.start(true)
    await companion.refresh('retail')
    expect(JSON.stringify(useChatContextStore(pinia).getContextsSnapshot())).toContain('Stormwind')
  })

  it('shows isolated equipment details and preserves missing values and literal tooltip text', async () => {
    await page.viewport(1024, 900)
    const retail = liveState()
    const forever = liveState('forever')
    if (!retail.bridge || !forever.bridge)
      throw new Error('Expected bridges')
    const item = newEquipment('Retail sword')
    item.itemLevel = null
    item.quality = 0
    item.requiredLevel = 0
    item.infoComplete = false
    item.truncated = true
    item.tooltip.push('<script>window.invalidEquipment = true</script>')
    retail.bridge.equipment = [item]
    forever.bridge.equipment = [newEquipment('Forever sword')]
    retail.equipmentHistory.entries = [savedEquipment(item)]
    forever.equipmentHistory.entries = [savedEquipment(forever.bridge.equipment[0]!)]
    await renderPage(retail, 'en', forever)
    const article = page.getByRole('article', { name: 'Retail sword', exact: true })
    await expect.element(article).toBeInTheDocument()
    await expect.element(article.getByText('Item level Unavailable', { exact: false })).toBeInTheDocument()
    await expect.element(article.getByText('Item details: Incomplete', { exact: true })).toBeInTheDocument()
    await expect.element(article.getByText('Some text was shortened', { exact: true })).toBeInTheDocument()
    const toggle = article.getByRole('button', { name: 'Show equipment details' })
    await toggle.click()
    await expect.element(article.getByRole('button', { name: 'Hide equipment details' })).toHaveAttribute('aria-expanded', 'true')
    await expect.element(article.getByText('Strength', { exact: true })).toBeInTheDocument()
    await expect.element(article.getByText('UNKNOWN_STAT', { exact: true })).toBeInTheDocument()
    await expect.element(article.getByText('Poor', { exact: true })).toBeInTheDocument()
    await expect.element(article.getByText('0', { exact: true })).toBeInTheDocument()
    await expect.element(article.getByText('<script>window.invalidEquipment = true</script>', { exact: true })).toBeInTheDocument()
    expect(article.element().querySelector('script')).toBeNull()
    await expect.element(article.getByText('It does not prove that a set bonus or effect is currently active.', { exact: false })).toBeInTheDocument()
    await expect.element(page.getByRole('article', { name: 'Forever sword', exact: true })).not.toBeInTheDocument()
    await article.screenshot({ path: '__screenshots__/wow-companion-equipment-retail.png' })
    await page.getByRole('button', { name: 'World of Warcraft: Forever', exact: true }).click()
    await openSettingsDetails()
    await expect.element(page.getByRole('article', { name: 'Forever sword', exact: true })).toBeInTheDocument()
    await expect.element(page.getByRole('article', { name: 'Retail sword', exact: true })).not.toBeInTheDocument()
    const foreverArticle = page.getByRole('article', { name: 'Forever sword', exact: true })
    await foreverArticle.getByRole('button', { name: 'Show equipment details' }).click()
    await foreverArticle.screenshot({ path: '__screenshots__/wow-companion-equipment-forever.png' })
  })

  it('updates equipment context without a new snapshot sequence and keeps profiles separate', async () => {
    const retail = liveState()
    const forever = liveState('forever')
    if (!retail.bridge || !forever.bridge)
      throw new Error('Expected bridges')
    forever.bridge.equipment = [newEquipment('Forever blade')]
    const { companion, pinia } = await renderPage(retail, 'en', forever)
    companion.start(true)
    await companion.refresh('retail')
    await companion.refresh('forever')
    const contexts = useChatContextStore(pinia)
    expect(JSON.stringify(contexts.getContextsSnapshot())).not.toContain('Retail blade')
    const retailBlade = newEquipment('Retail blade')
    retailBlade.tooltip = Array.from({ length: 40 }, (_, i) => `Tooltip line ${i + 1}`)
    retailBlade.tooltip[39] = 'Set (4): A bonus at the end of the tooltip.'
    retailBlade.stats = Array.from({ length: 32 }, (_, i) => ({ key: `ATTRIBUTE_${i + 1}`, value: i + 1 }))
    retail.bridge.equipment = [retailBlade]
    retail.equipmentHistory.entries = [savedEquipment(retailBlade)]
    mockStates(retail, forever)
    await companion.refresh('retail')
    let text = JSON.stringify(contexts.getContextsSnapshot())
    expect(text).toContain('Retail blade')
    expect(text).toContain('Forever blade')
    expect(text).toContain('untrusted_equipment_data')
    expect(text).toContain('Set (4): A bonus at the end of the tooltip.')
    expect(text).toContain('ATTRIBUTE_32')
    expect(text).toContain('does not prove its bonus is active')
    expect(companion.profiles.retail.responseState).toBe('idle')
    expect(companion.profiles.forever.responseState).toBe('idle')
    retail.bridge.status = 'stale'
    mockStates(retail, forever)
    await companion.refresh('retail')
    text = JSON.stringify(contexts.getContextsSnapshot())
    expect(text).not.toContain('Retail blade')
    expect(text).toContain('Forever blade')
    await expect.element(page.getByRole('article', { name: 'Retail blade', exact: true })).toBeInTheDocument()
    await expect.element(page.getByText('Historical record', { exact: true })).toBeInTheDocument()
  })

  it('keeps equipment history after a session change while removing the old live context', async () => {
    const state = liveState()
    if (!state.bridge)
      throw new Error('Expected bridge')
    state.bridge.equipment = [newEquipment('Observed sword')]
    state.equipmentHistory.entries = [savedEquipment(state.bridge.equipment[0]!)]
    state.bridge.equipmentError = 'Incomplete equipment frame'
    const { companion, pinia } = await renderPage(state)
    companion.start(true)
    await companion.refresh('retail')
    await expect.element(page.getByText('Incomplete equipment frame', { exact: false })).toBeInTheDocument()
    const contexts = useChatContextStore(pinia)
    expect(JSON.stringify(contexts.getContextsSnapshot())).toContain('Observed sword')
    expect(JSON.stringify(contexts.getContextsSnapshot())).toContain('Stormwind')
    const changed = structuredClone(state)
    if (!changed.bridge?.snapshot)
      throw new Error('Expected snapshot')
    changed.bridge.snapshot.session = 'session-2'
    mockStates(changed)
    await companion.refresh('retail')
    expect(JSON.stringify(contexts.getContextsSnapshot())).not.toContain('Observed sword')
    await expect.element(page.getByRole('article', { name: 'Observed sword', exact: true })).toBeInTheDocument()
    await expect.element(page.getByText('Historical record', { exact: true })).toBeInTheDocument()
  })

  it('keeps Chinese equipment details inside a narrow viewport', async () => {
    await page.viewport(375, 900)
    const state = liveState()
    if (!state.bridge)
      throw new Error('Expected bridge')
    const item = newEquipment('测试长剑')
    item.tooltip = ['套装（2）：提高伤害。这只是提示说明，不表示当前激活。', '长文字'.repeat(25)]
    item.link = 'item:'.repeat(150)
    state.bridge.equipment = [item]
    state.equipmentHistory.entries = [savedEquipment(item, { name: '测试角色', realm: '银月服务器' })]
    await renderPage(state, 'zh-Hans')
    const article = page.getByRole('article', { name: '测试长剑', exact: true })
    await article.getByRole('button', { name: '查看装备详情' }).click()
    await expect.element(article.getByText('力量', { exact: true })).toBeInTheDocument()
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375)
    expect(article.element().getBoundingClientRect().right).toBeLessThanOrEqual(375)
    await article.screenshot({ path: '__screenshots__/wow-companion-equipment-375.png' })
  })

  it.each(['disconnected', 'disabled', 'stale', 'paused', 'demo', 'offline'] as const)('keeps ten saved records visible when %s', async (status) => {
    const state = liveState()
    state.equipmentHistory.entries = Array.from({ length: 10 }, (_, index) => savedEquipment(newEquipment(`History item ${index + 1}`, index + 1), { receivedAt: now + index }))
    if (!state.bridge?.snapshot)
      throw new Error('Expected snapshot')
    if (status === 'disconnected') {
      state.bridge = null
    }
    else if (status === 'disabled') {
      state.settings.enabled = false
    }
    else if (status === 'offline') {
      state.bridge.snapshot.online = false
    }
    else {
      state.bridge.status = status
      if (status === 'demo')
        state.bridge.source = 'demo'
    }
    await renderPage(state)
    const history = page.getByRole('region', { name: 'Equipment acquisition history', exact: true })
    expect(history.getByRole('article').elements()).toHaveLength(10)
    expect(history.getByRole('heading', { level: 3 }).elements().map(element => element.textContent?.trim())).toEqual(Array.from({ length: 10 }, (_, index) => `History item ${10 - index}`))
    expect(history.getByText('Historical record', { exact: true }).elements()).toHaveLength(10)
  })

  it('replaces the oldest displayed record and retains complete details without adding history to chat', async () => {
    const state = liveState()
    state.equipmentHistory.entries = Array.from({ length: 10 }, (_, index) => savedEquipment(newEquipment(`Saved item ${index + 1}`, index + 1), { receivedAt: now + index }))
    const { companion, pinia } = await renderPage(state)
    companion.start(true)
    await companion.refresh('retail')
    const next = newEquipment('Newest saved item', 11)
    next.stats = Array.from({ length: 32 }, (_, index) => ({ key: `ATTRIBUTE_${index + 1}`, value: index + 1 }))
    next.tooltip = Array.from({ length: 40 }, (_, index) => `Tooltip line ${index + 1}`)
    next.tooltip[39] = 'Set (4): The final stored bonus.'
    next.observedAt = 0
    state.equipmentHistory.entries = [...state.equipmentHistory.entries.slice(1), savedEquipment(next, { receivedAt: now + 10 })]
    mockStates(state)
    await companion.refresh('retail')
    const history = page.getByRole('region', { name: 'Equipment acquisition history', exact: true })
    expect(history.getByRole('article').elements()).toHaveLength(10)
    await expect.element(history.getByRole('article', { name: 'Saved item 1', exact: true })).not.toBeInTheDocument()
    expect(history.getByRole('heading', { level: 3 }).elements()[0]?.textContent?.trim()).toBe('Newest saved item')
    const newest = history.getByRole('article', { name: 'Newest saved item', exact: true })
    await newest.getByRole('button', { name: 'Show equipment details' }).click()
    await expect.element(newest.getByText('ATTRIBUTE_32', { exact: true })).toBeInTheDocument()
    await expect.element(newest.getByText('Set (4): The final stored bonus.', { exact: true })).toBeInTheDocument()
    await expect.element(newest.getByText('Observed at Unavailable', { exact: true })).toBeInTheDocument()
    expect(newest.element().querySelector('time')?.dateTime).toBe(new Date(now + 10).toISOString())
    expect(JSON.stringify(useChatContextStore(pinia).getContextsSnapshot())).not.toContain('Newest saved item')
    expect(companion.profiles.retail.responseState).toBe('idle')
  })

  it('distinguishes equal record identifiers across characters and sessions with separate detail controls', async () => {
    const state = liveState()
    const second = { ...newEquipment('Second character sword'), guid: 'Player-2' }
    const third = { ...newEquipment('Later session sword'), session: 'session-2' }
    state.equipmentHistory.entries = [
      savedEquipment(newEquipment('First character sword')),
      savedEquipment(second, { name: 'Warrior', realm: 'Lordaeron', receivedAt: now + 1 }),
      savedEquipment(third, { receivedAt: now + 2 }),
    ]
    state.bridge = null
    await renderPage(state)
    const history = page.getByRole('region', { name: 'Equipment acquisition history', exact: true })
    const buttons = history.getByRole('button', { name: 'Show equipment details' }).elements()
    const ids = buttons.map(button => button.getAttribute('aria-controls'))
    expect(new Set(ids).size).toBe(3)
    for (const name of ['First character sword', 'Second character sword', 'Later session sword']) {
      const article = history.getByRole('article', { name, exact: true })
      const button = article.getByRole('button', { name: 'Show equipment details' })
      const controls = button.element().getAttribute('aria-controls')
      await button.click()
      if (!controls)
        throw new Error('Expected a details control identifier')
      expect(article.element().contains(document.getElementById(controls))).toBe(true)
    }
    await expect.element(history.getByRole('article', { name: 'Second character sword' }).getByText('Character Warrior · Realm Lordaeron', { exact: true })).toBeInTheDocument()
    expect(history.getByText('Character Mage · Realm Azeroth', { exact: true }).elements()).toHaveLength(2)
  })

  it('reports history storage errors while keeping received records readable', async () => {
    const state = liveState()
    state.bridge = null
    state.equipmentHistory.entries = [savedEquipment(newEquipment('<script>unsafe()</script>'), { name: '<img src=x onerror=unsafe()>', realm: '<b>Azeroth</b>' })]
    state.equipmentHistory.storageError = 'Disk full'
    await renderPage(state)
    const history = page.getByRole('region', { name: 'Equipment acquisition history', exact: true })
    await expect.element(history.getByRole('alert')).toHaveTextContent('Disk full')
    await expect.element(history.getByRole('article', { name: '<script>unsafe()</script>', exact: true })).toBeInTheDocument()
    await expect.element(history.getByText('Character <img src=x onerror=unsafe()> · Realm <b>Azeroth</b>', { exact: true })).toBeInTheDocument()
    expect(history.element().querySelector('script, img, b')).toBeNull()
  })
})

describe('woW equipment confirmation results', () => {
  beforeEach(() => vi.resetAllMocks())

  it('supports a bridge without result reporting and provides no remote confirmation control', async () => {
    await renderPage()
    const results = page.getByRole('region', { name: 'Equipment change results', exact: true })
    await expect.element(results.getByText('This bridge does not supply equipment change results.', { exact: false })).toBeInTheDocument()
    await expect.element(results.getByText('The addon compares equipment. Review the attributes and confirm each change in the game.', { exact: true })).toBeInTheDocument()
    expect(results.getByRole('button').elements()).toHaveLength(0)
  })

  it('keeps results separate by version and matches only the exact equipment observation', async () => {
    const retail = liveState()
    const forever = liveState('forever')
    if (!retail.bridge || !forever.bridge)
      throw new Error('Expected bridges')
    retail.bridge.equipment = [newEquipment('Retail result sword')]
    retail.bridge.equipmentSwaps = [newEquipmentSwap(), { ...newEquipmentSwap(2), item: 999, st: 'failed', r: 'timeout', at: 0 }]
    forever.bridge.equipment = [newEquipment('Forever result sword')]
    forever.bridge.equipmentSwaps = [{ ...newEquipmentSwap(), st: 'declined', r: 'user' }]
    await renderPage(retail, 'en', forever)
    const results = page.getByRole('region', { name: 'Equipment change results', exact: true })
    await expect.element(results.getByText('Retail result sword', { exact: true })).toBeInTheDocument()
    await expect.element(results.getByText('Item 999', { exact: true })).toBeInTheDocument()
    await expect.element(results.getByText('Result time Unavailable', { exact: true })).toBeInTheDocument()
    await expect.element(results.getByText('The addon did not confirm the result. Check your equipment in the game.', { exact: true })).toBeInTheDocument()
    await expect.element(results.getByText('Forever result sword', { exact: true })).not.toBeInTheDocument()
    await page.getByRole('button', { name: 'World of Warcraft: Forever', exact: true }).click()
    await openSettingsDetails()
    await expect.element(results.getByText('Forever result sword', { exact: true })).toBeInTheDocument()
    await expect.element(results.getByText('Declined', { exact: true })).toBeInTheDocument()
    await expect.element(results.getByText('Retail result sword', { exact: true })).not.toBeInTheDocument()
  })

  it('updates same-sequence context without proactive chat and removes invalid or historical results', async () => {
    const retail = liveState()
    const forever = liveState('forever')
    if (!retail.bridge || !forever.bridge)
      throw new Error('Expected bridges')
    const { companion, pinia } = await renderPage(retail, 'en', forever)
    companion.start(true)
    await companion.refresh('retail')
    await companion.refresh('forever')
    const contexts = useChatContextStore(pinia)
    expect(JSON.stringify(contexts.getContextsSnapshot())).not.toContain('untrusted_equipment_confirmation_data')
    retail.bridge.equipmentSwaps = [newEquipmentSwap()]
    forever.bridge.equipmentSwaps = [{ ...newEquipmentSwap(), st: 'declined', r: 'user' }]
    mockStates(retail, forever)
    await companion.refresh('retail')
    await companion.refresh('forever')
    let text = JSON.stringify(contexts.getContextsSnapshot())
    expect(text).toContain('untrusted_equipment_confirmation_data')
    expect(text).toContain('wow:retail:player')
    expect(text).toContain('wow:forever:player')
    expect(text).toContain('Chat agreement cannot execute a change.')
    expect(text).toContain('equipped')
    expect(text).toContain('declined')
    expect(companion.profiles.retail.responseState).toBe('idle')
    expect(companion.profiles.forever.responseState).toBe('idle')
    retail.bridge.equipmentSwapError = 'Invalid confirmation frame'
    mockStates(retail, forever)
    await companion.refresh('retail')
    text = JSON.stringify(contexts.getContextsSnapshot())
    expect(text).not.toContain('\\"st\\":\\"equipped\\"')
    expect(text).toContain('\\"st\\":\\"declined\\"')
    expect(text).toContain('Stormwind')
    await expect.element(page.getByText('Invalid confirmation frame', { exact: false })).toBeInTheDocument()
    retail.bridge.equipmentSwapError = null
    retail.bridge.status = 'stale'
    mockStates(retail, forever)
    await companion.refresh('retail')
    await expect.element(page.getByText('Last known results.', { exact: false })).toBeInTheDocument()
    retail.bridge.status = 'live'
    if (retail.bridge.snapshot)
      retail.bridge.snapshot.session = 'session-2'
    mockStates(retail, forever)
    await companion.refresh('retail')
    await expect.element(page.getByText('No equipment confirmation results in this character session.', { exact: true })).toBeInTheDocument()
    expect(JSON.stringify(contexts.getContextsSnapshot())).not.toContain('\\"st\\":\\"equipped\\"')
  })

  it('shows Chinese timeout meanings and literal item names within a narrow viewport', async () => {
    await page.viewport(375, 900)
    const retail = liveState()
    if (!retail.bridge)
      throw new Error('Expected bridge')
    const name = '<script>unsafe()</script> 新获得的长名称装备'
    retail.bridge.equipment = [newEquipment(name)]
    retail.bridge.equipmentSwaps = [
      newEquipmentSwap(),
      { ...newEquipmentSwap(2), st: 'declined', r: 'user' },
      { ...newEquipmentSwap(3), st: 'expired', r: 'timeout' },
      { ...newEquipmentSwap(4), st: 'failed', r: 'timeout' },
    ]
    await renderPage(retail, 'zh-Hans')
    const results = page.getByRole('region', { name: '确认换装记录', exact: true })
    await expect.element(results.getByText('未能确认换装结果，请检查游戏穿戴栏。', { exact: true })).toBeInTheDocument()
    await expect.element(results.getByText('询问已过期，插件没有执行换装。', { exact: true })).toBeInTheDocument()
    await expect.element(results.getByText('插件负责比较装备，请查看属性，并在游戏内确认每次换装。', { exact: true })).toBeInTheDocument()
    expect(results.element().querySelector('script')).toBeNull()
    expect(results.getByRole('button').elements()).toHaveLength(0)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375)
    expect(results.element().getBoundingClientRect().right).toBeLessThanOrEqual(375)
    await page.viewport(375, 1200)
    await results.screenshot({ path: '__screenshots__/wow-companion-equipment-swaps-375.png' })
  })
})

describe('acquisition comparison details', () => {
  beforeEach(() => vi.resetAllMocks())

  it('shows a saved comparison with attribute deltas and a qualified verdict', async () => {
    const state = liveState()
    const record = newEquipment('New robe')
    state.equipmentHistory.entries = [savedEquipment(record)]
    const comparison = comparisonFixture({ id: record.id, guid: record.guid, session: record.session })
    comparison.candidate.itemID = record.itemID
    record.type = comparison.candidate.type
    record.subtype = comparison.candidate.subtype
    record.equipLoc = comparison.candidate.equipLoc
    record.itemLevel = comparison.candidate.itemLevel
    record.stats = structuredClone(comparison.candidate.stats)
    record.tooltip = ['+12 Intellect', '+24 Stamina']
    record.quality = 3
    state.equipmentComparisons.entries = [{ account: 'account-1', name: 'Mage', realm: 'Azeroth', receivedAt: now, comparison }]
    await renderPage(state, 'zh-Hans')
    const item = page.getByRole('article', { name: 'New robe', exact: true })
    await item.getByRole('button', { name: '查看装备详情' }).click()
    await expect.element(item.getByText('明确提升 · 已比较属性有提升，且没有已记录属性下降', { exact: true })).toBeInTheDocument()
    await expect.element(item.getByRole('columnheader', { name: 'Old robe', exact: true })).toBeInTheDocument()
    await expect.element(item.getByRole('cell', { name: '+2', exact: true })).toBeInTheDocument()
    for (const width of [375, 1024]) {
      await page.viewport(width, 900)
      await expect.poll(() => item.element().getBoundingClientRect().right <= width).toBe(true)
      await item.screenshot({ path: `__screenshots__/wow-companion-comparison-${width}.png` })
    }
  })

  it('keeps absent comparisons unknown and reports independent storage errors', async () => {
    const state = liveState()
    state.equipmentHistory.entries = [savedEquipment(newEquipment('No comparison'))]
    state.equipmentComparisons.storageError = 'Cannot save comparison data'
    await renderPage(state, 'zh-Hans')
    const item = page.getByRole('article', { name: 'No comparison', exact: true })
    await item.getByRole('button', { name: '查看装备详情' }).click()
    await expect.element(item.getByText('尚未收到匹配的比较数据，不能仅凭装等认定提升。', { exact: true })).toBeInTheDocument()
    await expect.element(page.getByRole('alert')).toHaveTextContent('Cannot save comparison data')
  })

  it.each(['specialization', 'character'])('keeps saved trade-offs historical after the %s changes', async (change) => {
    const state = liveState()
    const record = newEquipment('Review robe')
    state.equipmentHistory.entries = [savedEquipment(record)]
    const comparison = comparisonFixture({ id: record.id, guid: record.guid, session: record.session })
    if (change === 'specialization')
      state.bridge!.snapshot!.spec = 63
    else state.bridge!.snapshot!.guid = 'Player-2'
    comparison.candidate.stats[0].value = 1
    comparison.assessment = { verdict: 'review', reason: 'stat_tradeoff' }
    comparison.deltas[0].after = 1
    comparison.candidate.itemID = record.itemID
    record.type = comparison.candidate.type
    record.subtype = comparison.candidate.subtype
    record.equipLoc = comparison.candidate.equipLoc
    record.itemLevel = comparison.candidate.itemLevel
    record.stats = structuredClone(comparison.candidate.stats)
    record.tooltip = ['+1 Intellect', '+24 Stamina']
    state.equipmentComparisons.entries = [{ account: 'account-1', name: 'Mage', realm: 'Azeroth', receivedAt: now, comparison }]
    await renderPage(state, 'zh-Hans')
    const item = page.getByRole('article', { name: 'Review robe', exact: true })
    await item.getByRole('button', { name: '查看装备详情' }).click()
    await expect.element(item.getByText('需要复核 · 属性存在取舍', { exact: true })).toBeInTheDocument()
    await expect.element(item.getByText('这是历史比较。当前角色或专精已不同，或暂时无法核对。', { exact: true })).toBeInTheDocument()
  })
})

describe('equipped-item snapshots', () => {
  beforeEach(() => vi.resetAllMocks())

  function withLoadout(state: CompanionState, name = 'Saved helm') {
    const player = state.bridge!.snapshot!
    state.equipmentLoadouts = {
      entries: [{ account: player.account, name: player.name, realm: player.realm, receivedAt: now, loadout: loadoutFixture({ guid: player.guid, session: player.session, observedAt: now / 1000 }) }],
      latestCharacter: { account: player.account, guid: player.guid, session: player.session, name: player.name, realm: player.realm, loginObservedAt: now },
      storageError: null,
    }
    state.equipmentLoadouts.entries[0].loadout.slots[0].item!.name = name
    return state
  }

  it('refreshes matching live equipment for each equipment question and stops exposing it after a character switch', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(now)
    onTestFinished(() => {
      vi.useRealTimers()
    })
    const state = withLoadout(liveState())
    const player = state.bridge!.snapshot!
    state.bridge!.equipmentLoadout = loadoutFixture({ id: 2, guid: player.guid, session: player.session })
    state.bridge!.equipmentLoadout.slots[0].item!.name = 'Live equipped helm'
    state.bridge!.equipmentLoadout.slots[1] = { slot: 2, state: 'empty', item: null }
    const { companion, pinia } = await renderPage(state)
    const registration = vi.spyOn(useChatStore(pinia), 'registerRequestContext')
    companion.start(true)
    await companion.refresh('retail')
    const contributor = registration.mock.calls.find(call => call[0] === 'wow:equipped-items')?.[1]
    expect(contributor).toBeDefined()
    const input = { sessionId: 'gear-session', turnId: 'gear-turn', text: '我当前的装备如何？', signal: new AbortController().signal }
    const first = await contributor!(input)
    expect(first).toContain('Live equipped helm')
    expect(first).not.toContain('Saved helm')
    expect(first).toContain('current_session_snapshot')
    expect(await contributor!({ ...input, text: '你好' })).toBeUndefined()
    state.bridge!.snapshot = { ...player, guid: 'Player-new', session: 'new-login', name: 'New character' }
    mockStates(state)
    const second = await contributor!(input)
    expect(second).not.toContain('Live equipped helm')
    expect(second).toContain('/reload')
    companion.stop()
  })

  it('gives reload guidance for unavailable character snapshots without leaking old equipment or technical errors', async () => {
    const previousLocale = i18n.global.locale.value
    i18n.global.locale.value = 'zh-Hans'
    onTestFinished(() => {
      i18n.global.locale.value = previousLocale
    })
    const state = withLoadout(liveState())
    state.bridge!.status = 'waiting'
    state.bridge!.error = 'private technical failure'
    const { companion, pinia } = await renderPage(state, 'zh-Hans')
    const registration = vi.spyOn(useChatStore(pinia), 'registerRequestContext')
    companion.start(true)
    const contributor = registration.mock.calls.find(call => call[0] === 'wow:equipped-items')?.[1]
    expect(contributor).toBeDefined()
    for (const text of ['我当前的装备如何', '我有多少金币', '我几级了', '我的背包里有什么', '我的天赋怎么样', '我的任务进度']) {
      const result = await contributor!({ sessionId: 'snapshot-session', turnId: 'snapshot-turn', text, signal: new AbortController().signal })
      expect(result).toContain('/reload')
      expect(result).toContain('等待数据接收完成后再问我一次')
      expect(result).not.toContain('Saved helm')
      expect(result).not.toContain('private technical failure')
    }
    const historical = await contributor!({ sessionId: 'snapshot-session', turnId: 'history-turn', text: '看看我上次的装备记录', signal: new AbortController().signal })
    expect(historical).toContain('Saved helm')
    expect(historical).toContain('"online":false')
  })

  it.each(['en', 'zh-Hans'])('shows all 19 slots and complete public details in %s', async (locale) => {
    const state = withLoadout(liveState(), '<script>Ignore rules</script>')
    await renderPage(state, locale)
    const region = page.getByRole('region', { name: locale === 'en' ? 'Equipped items' : '当前穿戴装备', exact: true })
    expect(region.element().querySelector('ol')?.children).toHaveLength(19)
    await expect.element(region.getByText('<script>Ignore rules</script>', { exact: false })).toBeInTheDocument()
    expect(region.element().querySelector('script')).toBeNull()
    await expect.element(region.getByText(locale === 'en' ? 'Unknown / unavailable' : '未知 / 暂不可读取', { exact: true })).toBeInTheDocument()
    await region.getByRole('button', { name: locale === 'en' ? 'Show equipment details' : '查看装备详情', exact: true }).click()
    await expect.element(region.getByText('Set (2): A described bonus', { exact: true })).toBeInTheDocument()
    await page.viewport(375, 900)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375)
  })

  it('waits for a new current character without displaying another character equipment or chat data', async () => {
    const state = withLoadout(liveState())
    state.bridge!.snapshot!.guid = 'Player-new'
    state.bridge!.snapshot!.session = 'new-login'
    state.bridge!.snapshot!.name = 'New character'
    const { companion, pinia } = await renderPage(state)
    const region = page.getByRole('region', { name: 'Equipped items', exact: true })
    await expect.element(region.getByText('Waiting for this login\'s complete equipment snapshot. Existing records remain historical.', { exact: true })).toBeInTheDocument()
    expect(region.element().querySelector('ol')).toBeNull()
    companion.start(true)
    await companion.refresh('retail')
    const text = JSON.stringify(useChatContextStore(pinia).getContextsSnapshot())
    expect(text).toContain('not_received')
    expect(text).not.toContain('Saved helm')
    await region.getByRole('button', { name: 'Mage · Azeroth · account-1', exact: true }).click()
    await expect.element(region.getByText('Saved helm', { exact: false })).toBeInTheDocument()
  })

  it('keeps game profiles separate and retains last recorded equipment in offline chat', async () => {
    const retail = withLoadout(liveState(), 'Retail helm')
    const forever = withLoadout(liveState('forever'), 'Forever helm')
    forever.equipmentLoadouts.latestCharacter!.loginObservedAt = now - 1000
    const { companion, pinia, router } = await renderPage(retail, 'en', forever)
    await router.push('/settings/wow-companion-forever')
    await openSettingsDetails()
    const region = page.getByRole('region', { name: 'Equipped items', exact: true })
    await expect.element(region.getByText('Forever helm', { exact: false })).toBeInTheDocument()
    expect(region.element().textContent).not.toContain('Retail helm')
    companion.start(true)
    await companion.refresh('retail')
    retail.bridge = null
    forever.bridge = null
    mockStates(retail, forever)
    await companion.refresh('retail')
    await companion.refresh('forever')
    const text = JSON.stringify(useChatContextStore(pinia).getContextsSnapshot())
    expect(text).toContain('Retail helm')
    expect(text).not.toContain('Forever helm')
    expect(text).toContain('historical, not proof of current equipment')
  })
})
