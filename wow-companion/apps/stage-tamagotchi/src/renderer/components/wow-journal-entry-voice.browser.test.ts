import type { JournalCommentRequest, JournalEntry, JournalSaveComment } from '../../shared/wow-companion-journal-reader'

import { useConsciousnessStore } from '@wow-companion/stage-ui/stores/modules/consciousness'
import { useWowCompanionCardStore } from '@wow-companion/stage-ui/stores/modules/wow-companion-card'
import { createPinia } from 'pinia'
import { beforeEach, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-vue'
import { page } from 'vitest/browser'
import { createI18n } from 'vue-i18n'
import { parse } from 'yaml'

import strings from '../../../../../packages/i18n/src/locales/en/wow-journal-voice.yaml?raw'
import WowJournalEntryVoice from './wow-journal-entry-voice.vue'

import { wowJournalGetComment, wowJournalSaveComment } from '../../shared/eventa/wow-companion-memory'

const io = vi.hoisted(() => ({
  read: vi.fn<(key: JournalCommentRequest) => Promise<string | null>>(),
  save: vi.fn<(row: JournalSaveComment) => Promise<string | null>>(),
  stream: vi.fn<(model: string, provider: unknown, turns: unknown, options: { onStreamEvent: (event: { type: 'text-delta', text: string }) => void }) => Promise<void>>(),
}))
vi.mock('@wow-companion/electron-vueuse', () => ({
  useElectronEventaInvoke: (event: unknown) => event === wowJournalGetComment ? io.read : event === wowJournalSaveComment ? io.save : vi.fn(),
}))
vi.mock('@wow-companion/stage-ui/stores/ai/chat-llm/llm', () => ({ useLLM: () => ({ stream: io.stream }) }))

const entry: JournalEntry = { id: 'a'.repeat(64), revision: '1'.repeat(64), occurredAt: 1234, stage: 1, fact: { kind: 'selected-chat', userText: 'Private player excerpt', assistantText: 'Private companion excerpt' } }
const character = { game: 'forever' as const, account: 'SecretAccount', guid: 'Player-Secret' }
function mount(fact = entry) {
  const pinia = createPinia()
  const global = { plugins: [pinia, createI18n({ legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: { 'wow-journal-voice': parse(strings) } } })] }
  const screen = render(WowJournalEntryVoice, { props: { entry: fact, character, characterName: 'Juniper' }, global })
  const chat = useConsciousnessStore(pinia)
  return { screen, chat, cards: useWowCompanionCardStore(pinia) }
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  io.read.mockResolvedValue(null)
  io.save.mockImplementation(async row => row.text)
  io.stream.mockImplementation(async (_model, _provider, _input, opts) => {
    opts.onStreamEvent({ type: 'text-delta', text: '<think>internal</think>I remember this.' })
  })
})

it('reads the local diary with no model, including a cached comment', async () => {
  io.read.mockResolvedValue('An earlier note.')
  const { chat } = mount()
  chat.activeProvider = ''
  chat.activeModel = ''
  await expect.element(page.getByText('You picked out a bit of our conversation for me to keep here.')).toBeVisible()
  await expect.element(page.getByText('An earlier note.')).toBeVisible()
  expect(io.stream).not.toHaveBeenCalled()
})

it('sends only the selected exchange on request, in the custom voice and without internal identifiers', async () => {
  const other: JournalEntry = { ...entry, id: 'b'.repeat(64), fact: { kind: 'selected-chat', userText: 'An unrelated chat', assistantText: 'A different reply' } }
  const { chat, cards, screen } = mount(other)
  cards.cards.set(cards.activeCardId, { ...cards.builtInCard, personality: 'Gentle and curious.' })
  chat.activeProvider = 'openai-compatible'
  chat.activeModel = 'mock'
  vi.spyOn(chat, 'getChatProviderInstance').mockResolvedValue({ generation: model => ({ protocol: 'chat-completions', config: { baseURL: 'https://example.invalid', model } }) })
  io.save.mockResolvedValue('First note on file.')
  await screen.rerender({ entry })
  const button = page.getByRole('button', { name: 'Ask for a comment' })
  await expect.element(button).toBeEnabled()
  expect(io.stream).not.toHaveBeenCalled()
  await button.click()
  await expect.element(page.getByText('First note on file.')).toBeVisible()
  expect(io.save).toHaveBeenCalledWith(expect.objectContaining({ text: 'I remember this.', revision: entry.revision, locale: 'en', personaKey: expect.stringMatching(/^[a-f0-9]{64}$/) }))
  const request = JSON.stringify(io.stream.mock.calls[0]?.[2])
  expect(request).toContain('Gentle and curious.')
  expect(request).toContain('Juniper')
  expect(request).toContain('Private player excerpt')
  expect(request).toContain('Private companion excerpt')
  expect(request).not.toMatch(/An unrelated chat|A different reply|SecretAccount|Player-Secret/)
  expect(io.stream).toHaveBeenCalledTimes(1)
})

it('replaces the margin note when a cumulative entry changes and never writes a late reply for that update', async () => {
  const { screen, chat } = mount()
  chat.activeProvider = 'openai-compatible'
  chat.activeModel = 'mock'
  vi.spyOn(chat, 'getChatProviderInstance').mockResolvedValue({ generation: model => ({ protocol: 'chat-completions', config: { baseURL: 'https://example.invalid', model } }) })
  let finish: (() => void) | undefined
  io.stream.mockImplementationOnce(async (_model, _provider, _input, opts) => {
    await new Promise<void>((resolve) => {
      finish = resolve
    })
    opts.onStreamEvent({ type: 'text-delta', text: 'Stale note' })
  })
  const button = page.getByRole('button', { name: 'Ask for a comment' })
  await expect.element(button).toBeEnabled()
  await button.click()
  await vi.waitFor(() => expect(finish).toBeDefined())
  await screen.rerender({ entry: { ...entry, revision: '2'.repeat(64), fact: { kind: 'outdoor-death', day: '2026-12-10', map: 63, zone: 'Ashenvale', deaths: 4, updatedAt: 1256 } } })
  finish!()
  await expect.element(page.getByText('I kept a tally of your falls in Ashenvale today. My count is 4.')).toBeVisible()
  await expect.element(button).toBeEnabled()
  expect(io.save).not.toHaveBeenCalled()
})
