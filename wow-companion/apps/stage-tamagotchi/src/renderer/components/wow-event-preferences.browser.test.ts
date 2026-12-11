import type { UserInput } from '@wow-companion/stage-ui/stores/chat/user-input'

import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { render } from 'vitest-browser-vue'
import { page } from 'vitest/browser'
import { createI18n } from 'vue-i18n'
import { parse } from 'yaml'

import labels from '../../../../../packages/i18n/src/locales/en/wow-companion.yaml?raw'
import WowEventPreferences from './wow-event-preferences.vue'

import { EventPreferenceConversation } from '../stores/wow-companion-event-conversation'
import { useWowEventPreferencesStore } from '../stores/wow-companion-event-preferences'

const character = { game: 'forever' as const, account: 'account-1', guid: 'Player-1' }
const other = { ...character, guid: 'Player-2' }
const login = 'test-login'
const call = { messages: [], toolCallId: 'preference-call' }
function owner(text: string): UserInput {
  return { sessionId: 'chat-1', turnId: text, messageId: text, text, personaId: 'test-pet', signal: new AbortController().signal }
}

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
})

describe('personal event responses and quiet time', () => {
  it('edits, inherits and resets event responses across characters in the settings card and resumes quiet time', async () => {
    const pinia = createPinia()
    const store = useWowEventPreferencesStore(pinia)
    const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: { 'wow-companion': parse(labels) } } })
    const screen = await render(WowEventPreferences, { props: { character, login }, global: { plugins: [pinia, i18n] } })
    const select = async (index: number, name: string) => {
      await page.getByRole('combobox').nth(index).click()
      await page.getByRole('option', { name, exact: true }).click()
    }
    await select(1, 'Bubble only')
    await select(0, 'All characters')
    await select(1, 'Record quietly')
    expect(store.mode(character, 'level')).toBe('caption')
    expect(store.mode(other, 'level')).toBe('silent')
    await select(0, 'Selected character')
    await select(1, 'Use default')
    const reopened = useWowEventPreferencesStore(createPinia())
    expect(reopened.mode(character, 'level')).toBe('silent')
    await page.getByRole('button', { name: 'Quiet for 30 minutes' }).click()
    await expect.element(page.getByText('Proactive chatter paused')).toBeVisible()
    expect(reopened.quiet(character, login)).toBe(true)
    await page.getByRole('button', { name: 'Resume chatter' }).click()
    await expect.element(page.getByText('Proactive chatter available')).toBeVisible()
    await screen.rerender({ character: other, login: undefined })
    await expect.element(page.getByRole('button', { name: 'Quiet for 30 minutes' })).not.toBeInTheDocument()
  })

  it('handles explicit local commands before any model, shares choices across pets, and binds quiet to an observed login', async () => {
    const store = useWowEventPreferencesStore()
    const current = { character, login }
    const chat = new EventPreferenceConversation(store, () => current)
    for (const [text, event, mode] of [['以后升级低调点', 'level', 'caption'], ['阵亡时别安慰我', 'death', 'silent']] as const) {
      const source = owner(text)
      chat.observe(source)
      expect(await chat.tools(source)).toEqual([])
      expect(chat.result(source.sessionId, source.turnId)).toContain(mode)
      expect(store.mode(character, event)).toBe(mode)
      expect(store.mode(other, event)).toBe('voice')
    }
    chat.observe({ ...owner('安静十分钟'), personaId: 'another-pet' })
    expect(store.quiet(character, login, Date.now() + 599_000)).toBe(true)
    expect(store.quiet(character, login, Date.now() + 601_000)).toBe(false)
    chat.observe(owner('今天想安静'))
    expect(store.quiet(character, login, Date.now() + 86_400_000)).toBe(true)
    expect(store.quiet(character, 'different-login')).toBe(false)
    chat.observe(owner('可以聊天了'))
    expect(store.quiet(character, login)).toBe(false)
    chat.observe(owner('安静一会儿'))
    expect(store.quiet(character, login, Date.now() + 1_799_000)).toBe(true)
    expect(store.quiet(character, login, Date.now() + 1_801_000)).toBe(false)
    expect(store.quiet(other, login)).toBe(false)
  })

  it('requires an explicit global scope and original owner quote, rejects a tool after a character switch', async () => {
    const store = useWowEventPreferencesStore()
    let player = character
    const chat = new EventPreferenceConversation(store, () => ({ character: player, login }))
    const source = owner('Show equipment upgrades as text for all my characters.')
    chat.observe(source)
    const [tool] = await chat.tools(source)
    const request = { operation: 'set-mode', event: 'equipment', mode: 'caption', scope: 'all-characters', minutes: null, quote: source.text }
    const execute = async (quote: string) => JSON.parse(String(await tool!.execute({ ...request, quote }, call)))
    expect((await execute('invented quote')).ok).toBe(false)
    expect((await execute(source.text)).ok).toBe(true)
    expect(store.mode(other, 'equipment')).toBe('caption')
    player = other
    expect((await execute(source.text)).ok).toBe(false)
    const local = owner('Solo texto para el equipo de este personaje.')
    chat.observe(local)
    const [localTool] = await chat.tools(local)
    expect(JSON.parse(String(await localTool!.execute({ ...request, quote: local.text }, call))).ok).toBe(false)
  })
})
