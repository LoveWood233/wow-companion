import type { LeadershipMode, SyncedPiniaRuntime } from 'pinia-plugin-synced'
import type { App } from 'vue'

import en from '@wow-companion/i18n/locales/en'

import { PiniaColada } from '@pinia/colada'
import { MotionPlugin } from '@vueuse/motion'
import { createPinia, disposePinia } from 'pinia'
import { createSyncedPiniaPlugin } from 'pinia-plugin-synced'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-vue'
import { page } from 'vitest/browser'
import { createApp } from 'vue'
import { createI18n } from 'vue-i18n'

import OnboardingDialog from './onboarding.vue'
import StepProviderConfiguration from './step-provider-configuration.vue'

import { useAuthStore } from '../../../../stores/auth'
import { stubModuleFetch } from '../../../../stores/modules/__tests__/stub-module-fetch'
import { useSpeechStore } from '../../../../stores/modules/speech'
import { useWowCompanionCardStore } from '../../../../stores/modules/wow-companion-card'
import { useOnboardingStore } from '../../../../stores/onboarding'
import { useProviderConfigStore } from '../../../../stores/providers/config'
import { useProviderStore } from '../../../../stores/providers/provider'

import '@unocss/reset/tailwind.css'
import 'virtual:uno.css'

const syncedContexts: Array<{
  app: App
  pinia: ReturnType<typeof createPinia>
  runtime: SyncedPiniaRuntime
}> = []

function createSyncedContext(namespace: string, leadership: LeadershipMode) {
  const pinia = createPinia()
  const runtime = createSyncedPiniaPlugin({
    callTimeout: 1000,
    leadership,
    namespace,
  })
  pinia.use(runtime.plugin)
  let providerStore: ReturnType<typeof useProviderStore> | undefined
  let providerConfigStore: ReturnType<typeof useProviderConfigStore> | undefined
  const app = createApp({
    setup() {
      providerStore = useProviderStore()
      providerConfigStore = useProviderConfigStore()
      if (leadership === 'leader-only') {
        useSpeechStore()
        useWowCompanionCardStore()
      }
      return () => null
    },
  })
  app
    .use(createI18n({ legacy: false, locale: 'en', messages: { en } }))
    .use(pinia)
    .use(PiniaColada)
    .mount(document.createElement('div'))
  if (!providerStore || !providerConfigStore)
    throw new Error('Provider stores did not initialize')

  syncedContexts.push({ app, pinia, runtime })
  return { pinia, providerConfigStore, providerStore, runtime }
}

function createTestI18n() {
  return createI18n({ legacy: false, locale: 'en', messages: { en } })
}

beforeEach(() => {
  localStorage.clear()
  // The validators, model listing, and the ping check all run against the
  // configured gateway. One stub answers every OpenAI-compatible endpoint.
  stubModuleFetch(async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.includes('/chat/completions')) {
      return Response.json({
        id: 'chatcmpl-test',
        object: 'chat.completion',
        created: 0,
        model: 'grok-4.6',
        choices: [{ index: 0, message: { role: 'assistant', content: 'pong' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      })
    }
    return Response.json({ object: 'list', data: [{ id: 'grok-4.6' }, { id: 'grok-4.5' }] })
  })
})

afterEach(() => {
  for (const context of syncedContexts.splice(0)) {
    context.app.unmount()
    context.runtime.dispose()
    disposePinia(context.pinia)
  }
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  localStorage.clear()
})

it('keeps local onboarding available with saved cloud credentials and hides hosted providers', async () => {
  vi.stubEnv('RUNTIME_ENVIRONMENT', 'electron')
  localStorage.setItem('auth/v1/token', 'saved-access-token')
  const namespace = `onboarding-local:${crypto.randomUUID()}`
  const leader = createSyncedContext(namespace, 'leader-only')
  await expect.poll(() => leader.runtime.isLeader()).toBe(true)
  const follower = createSyncedContext(namespace, 'follower-only')
  await expect.poll(() => follower.runtime.getLeaderId()).toBe(leader.runtime.participantId)
  const screen = await render(OnboardingDialog, {
    global: { plugins: [follower.pinia, PiniaColada, createTestI18n(), MotionPlugin] },
  })

  useAuthStore(leader.pinia).token = 'saved-access-token'
  expect(useOnboardingStore(leader.pinia).needsOnboarding).toBe(true)
  await expect.element(screen.getByRole('button', { name: 'Sign in' })).not.toBeInTheDocument()
  await screen.getByRole('button', { name: 'Configure a model provider' }).click()

  await expect.element(screen.getByText('DeepSeek', { exact: true })).toBeInTheDocument()
  await expect.element(screen.getByText('Xiaomi MiMo', { exact: true }).first()).toBeInTheDocument()
  await expect.element(screen.getByText('OpenAI Compatible', { exact: true }).first()).toBeInTheDocument()
  expect(leader.providerStore.availableProvidersMetadata.some(provider => provider.id.includes('official-provider'))).toBe(false)
  expect(follower.providerStore.availableProvidersMetadata.some(provider => provider.id.includes('official-provider'))).toBe(false)
  expect(useAuthStore(leader.pinia).needsLogin).toBe(false)
  expect(localStorage.getItem('auth/v1/token')).toBe('saved-access-token')
})

// ROOT CAUSE:
//
// Credentials written to a computed projection disappeared on recompute.
// Later, the wizard updated the runtime model but left the character that
// owns the chat session unconfigured. Exercise both saves from a follower.
it('saves the selected model on the session character before completing onboarding', async () => {
  const namespace = `onboarding-dialog:${crypto.randomUUID()}`
  const leader = createSyncedContext(namespace, 'leader-only')
  await expect.poll(() => leader.runtime.isLeader()).toBe(true)
  const cards = useWowCompanionCardStore(leader.pinia)
  await cards.initialize()

  const follower = createSyncedContext(namespace, 'follower-only')
  await expect.poll(() => follower.runtime.getLeaderId()).toBe(leader.runtime.participantId)

  // The desktop closes the wizard on this event. Capture the same selection
  // that the chat sender will read immediately afterwards.
  const configured = vi.fn(() => cards.getModules('default').consciousness)
  const screen = await render(OnboardingDialog, {
    props: { onConfigured: configured },
    global: { plugins: [follower.pinia, PiniaColada, createTestI18n(), MotionPlugin] },
  })

  await screen.getByRole('button', { name: 'Configure a model provider' }).click()

  // The provider card is a label with a visually hidden radio input; click the
  // card title text instead of the input, which decorative elements overlap.
  const providerCard = screen.getByText('OpenAI Compatible').first()
  await expect.element(providerCard).toBeInTheDocument()
  await providerCard.click()
  await screen.getByRole('button', { name: 'Next' }).click()

  // The API key field is a password input whose placeholder is 'API Key' for
  // openai-compatible; the base URL field keeps the schema default placeholder.
  const apiKeyInput = page.getByPlaceholder('API Key')
  await expect.element(apiKeyInput).toBeInTheDocument()
  await apiKeyInput.fill('sk-test-onboarding')
  await screen.getByRole('button', { name: 'Next' }).click()

  const providerId = 'openai-compatible'
  const expectedConfig = { apiKey: 'sk-test-onboarding', baseUrl: 'https://api.openai.com/v1' }

  // The leader owns persistence and must hold the saved credentials.
  await expect.poll(() => leader.providerConfigStore.getProviderConfig(providerId)).toMatchObject(expectedConfig)
  // The dialog saves the config and then the status, each through its own
  // leader call, so the status can reach the leader after the config.
  await expect.poll(() => leader.providerConfigStore.providers[providerId]?.status).toBe('configured')
  await expect.poll(() => leader.providerConfigStore.addedProviders[providerId]).toBe(true)

  await expect.poll(() => JSON.parse(localStorage.getItem('settings/providers/configured') ?? '{}')).toMatchObject({
    [providerId]: { config: expectedConfig },
  })

  // The model list loads through the leader and becomes visible in the
  // follower's replicated runtime state and in the step UI.
  await expect.poll(
    () => follower.providerStore.getModelsForProvider(providerId).map(model => model.id),
    { timeout: 10_000 },
  ).toContain('grok-4.6')
  await expect.element(screen.getByText('grok-4.6')).toBeInTheDocument()
  await screen.getByText('grok-4.6', { exact: true }).click()
  expect(configured).not.toHaveBeenCalled()
  await screen.getByRole('button', { name: 'Save and Continue' }).click()
  await expect.poll(() => configured.mock.calls.length).toBe(1)
  const selection = { provider: providerId, model: 'grok-4.6' }
  expect(configured).toHaveReturnedWith(selection)
  expect(cards.getModules('default').consciousness).toEqual(selection)
})

// ROOT CAUSE:
//
// The configuration step kept its form in component-local refs and reset them
// in initializeForm() on every mount. Each step change remounts the step, so
// going back from model selection wiped the typed API key and restored the
// default base URL.
it('rehydrates the configuration form from the saved provider configuration', async () => {
  const context = createSyncedContext(`onboarding-step:${crypto.randomUUID()}`, 'leader-only')
  await context.providerConfigStore.ensureProvider('openai-compatible', 'openai-compatible', {})
  await context.providerConfigStore.patchProviderConfig('openai-compatible', {
    apiKey: 'sk-saved-key',
    baseUrl: 'https://saved.example.com/v1',
  })

  await vi.waitFor(() => {
    expect(context.providerStore.allChatProvidersMetadata.some(provider => provider.id === 'openai-compatible')).toBe(true)
  })
  const metadata = context.providerStore.allChatProvidersMetadata.find(provider => provider.id === 'openai-compatible')
  if (!metadata)
    throw new Error('openai-compatible metadata did not initialize')

  await render(StepProviderConfiguration, {
    props: {
      selectedProviderId: 'openai-compatible',
      selectedProvider: metadata,
      onNext: () => {},
      onPrevious: () => {},
    },
    global: { plugins: [context.pinia, PiniaColada, createTestI18n()] },
  })

  await expect.element(page.getByPlaceholder('API Key')).toHaveValue('sk-saved-key')
  await expect.element(page.getByPlaceholder('https://api.openai.com/v1')).toHaveValue('https://saved.example.com/v1')
})
