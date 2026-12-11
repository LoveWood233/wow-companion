import type { JournalEntry, JournalPage, JournalPageRequest, JournalReaderCharacter } from '../../../shared/wow-companion-journal-reader'

import enBase from '@wow-companion/i18n/locales/en'
import zhBase from '@wow-companion/i18n/locales/zh-Hans'

import { getElectronEventaContext } from '@wow-companion/electron-vueuse'
import { createPinia } from 'pinia'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { render } from 'vitest-browser-vue'
import { page } from 'vitest/browser'
import { reactive } from 'vue'
import { createI18n } from 'vue-i18n'
import { routeLocationKey } from 'vue-router'
import { parse } from 'yaml'

import en from '../../../../../../packages/i18n/src/locales/en/wow-companion.yaml?raw'
import enVoice from '../../../../../../packages/i18n/src/locales/en/wow-journal-voice.yaml?raw'
import zh from '../../../../../../packages/i18n/src/locales/zh-Hans/wow-companion.yaml?raw'
import zhVoice from '../../../../../../packages/i18n/src/locales/zh-Hans/wow-journal-voice.yaml?raw'
import WowJournal from './wow-journal.vue'

import { wowMemoryCleared } from '../../../shared/eventa/wow-companion-memory'

import '@unocss/reset/tailwind.css'
import 'virtual:uno.css'

const invokes = vi.hoisted(() => ({
  list: vi.fn<() => Promise<JournalReaderCharacter[]>>(),
  read: vi.fn<(request: JournalPageRequest) => Promise<JournalPage>>(),
  comment: vi.fn(),
  setRecall: vi.fn(),
  setAnnotation: vi.fn(),
  resolve: vi.fn(),
}))

vi.mock('@wow-companion/electron-vueuse', async (importOriginal) => {
  const { createContext } = await import('@moeru/eventa')
  const context = createContext()
  return {
    ...await importOriginal<typeof import('@wow-companion/electron-vueuse')>(),
    getElectronEventaContext: () => context,
    useElectronEventaInvoke: (event: { receiveEvent: { id: string } }) => {
      switch (event.receiveEvent.id) {
        case 'eventa:invoke:wow-journal:list-characters-receive': return invokes.list
        case 'eventa:invoke:wow-journal:read-page-receive': return invokes.read
        case 'eventa:invoke:wow-journal:get-comment-receive': return invokes.comment
        case 'eventa:invoke:wow-journal:set-recall-enabled-receive': return invokes.setRecall
        case 'eventa:invoke:wow-journal:set-annotation-receive': return invokes.setAnnotation
        case 'eventa:invoke:wow-journal:resolve-receive': return invokes.resolve
        default: return () => {
          throw new Error(`Unexpected invocation: ${event.receiveEvent.id}`)
        }
      }
    },
  }
})

const sora: JournalReaderCharacter = { name: 'Sora', realm: 'North', online: true, updatedAt: 1000, character: { game: 'forever', account: 'private-one', guid: 'Player-1' } }
const lyn: JournalReaderCharacter = { name: 'Lyn', realm: 'South', online: false, updatedAt: 800, character: { game: 'retail', account: 'private-two', guid: 'Player-2' } }
const today = '2026-12-10'
const earlier = '2026-12-01'
const savedChat: JournalEntry = { id: 'a'.repeat(64), revision: 'c'.repeat(64), stage: 1, occurredAt: new Date(`${today}T12:00:00`).getTime(), fact: { kind: 'selected-chat', userText: 'Keep our first adventure.', assistantText: 'I will remember it.' } }
const milestone: JournalEntry = { ...savedChat, id: 'promotion-2', stage: 2, fact: { kind: 'promotion', level: 2, characterLevel: 16, interactions: 50 } }
const dungeon: JournalEntry = { ...savedChat, id: 'd'.repeat(64), occurredAt: new Date(`${earlier}T12:00:00`).getTime(), fact: { kind: 'instance-run', runId: 'visit', instanceID: 48, instanceType: 'party', difficultyID: 1, zone: 'Blackfathom Deeps', deaths: 4, completed: true, equipment: [{ itemID: 100, slot: 16, name: 'Sword of Dawn' }], updatedAt: savedChat.occurredAt } }

function result(rows: JournalEntry[], day = today): JournalPage {
  return { day, days: [today, earlier], rows, next: null, progress: { character: sora.character, level: 2, characterLevel: 16, interactions: 4, updatedAt: savedChat.occurredAt } }
}

function mount(locale = 'en', route = reactive({ query: { ref: '' } })) {
  const i18n = createI18n({ legacy: false, locale, fallbackLocale: 'en', messages: {
    'en': { ...enBase, 'wow-companion': parse(en), 'wow-journal-voice': parse(enVoice) },
    'zh-Hans': { ...zhBase, 'wow-companion': parse(zh), 'wow-journal-voice': parse(zhVoice) },
  } })
  const screen = render(WowJournal, { global: { plugins: [createPinia(), i18n], provide: { [routeLocationKey]: route } } })
  onTestFinished(() => screen.unmount())
}

beforeEach(() => {
  invokes.list.mockReset().mockResolvedValue([sora, lyn])
  invokes.read.mockReset().mockResolvedValue(result([savedChat]))
  invokes.comment.mockReset().mockResolvedValue(null)
  invokes.setRecall.mockReset().mockResolvedValue(true)
  invokes.setAnnotation.mockReset().mockResolvedValue(true)
  invokes.resolve.mockReset().mockResolvedValue(null)
})

describe('character journal reader', () => {
  it('saves personal notes privately, grants permission separately, and revokes it when the text changes', async () => {
    invokes.read.mockResolvedValue(result([{ ...dungeon, recallEnabled: true }]))
    mount()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const input = page.getByRole('textbox', { name: 'My note' })
    await button('Add a note').click()
    await input.fill('🌲'.repeat(501))
    await expect.element(button('Save')).toBeDisabled()
    await input.fill('Keep this at home.')
    await button('Save').click()
    expect(invokes.setAnnotation.mock.lastCall?.[0].value).toEqual({ favorite: false, note: 'Keep this at home.', allowNoteRecall: false })
    await page.getByRole('switch', { name: 'Allow my companion to quote this note in small talk' }).click()
    expect(invokes.setAnnotation.mock.lastCall?.[0].value.allowNoteRecall).toBe(true)
    await button('Edit note').click()
    await input.fill('Revised note')
    await button('Save').click()
    expect(invokes.setAnnotation.mock.lastCall?.[0].value.allowNoteRecall).toBe(false)
    await button('Favorite').click()
    await expect.element(button('Favorite')).toHaveAttribute('aria-pressed', 'true')
    await button('Edit note').click()
    await button('Delete note').click()
    expect(invokes.setAnnotation.mock.lastCall?.[0].value).toEqual({ note: '', allowNoteRecall: false, favorite: true })
  })

  it('opens a source link from a favorites view and focuses the referenced character and entry', async () => {
    const route = reactive({ query: { ref: '' } })
    invokes.read.mockResolvedValueOnce(result([savedChat])).mockResolvedValueOnce({ ...result([]), day: null }).mockResolvedValueOnce(result([dungeon], earlier))
    invokes.resolve.mockResolvedValueOnce({ id: dungeon.id, character: lyn.character, day: earlier })
    mount('en', route)
    const filter = page.getByRole('button', { name: 'Favorites only' })
    await filter.click()
    await expect.element(page.getByText('No favorite entries yet.')).toBeVisible()
    expect(invokes.read.mock.lastCall?.[0].favoritesOnly).toBe(true)
    route.query.ref = `${'e'.repeat(64)}.${dungeon.id}`
    await expect.element(page.getByRole('article')).toHaveFocus()
    expect(invokes.read.mock.lastCall?.[0]).toEqual({ character: lyn.character, day: earlier, after: undefined, focus: dungeon.id })
    await expect.element(filter).toHaveAttribute('aria-pressed', 'false')
  })

  it('lets the player stop and resume idle recall for a fact, and keeps saved chats private', async () => {
    invokes.read.mockResolvedValueOnce(result([savedChat, { ...dungeon, recallEnabled: true }]))
    mount()
    const control = page.getByRole('switch', { name: 'Let my companion bring this up in small talk' })
    await expect.element(control).toBeChecked()
    expect(page.getByRole('switch').elements()).toHaveLength(1)
    invokes.setRecall.mockResolvedValueOnce(false)
    await control.click()
    await expect.element(page.getByRole('alert')).toHaveTextContent('Couldn’t save this setting.')
    await expect.element(control).toBeChecked()
    await control.click()
    await expect.element(control).not.toBeChecked()
    expect(invokes.setRecall.mock.calls.at(-1)?.[0]).toEqual({ character: sora.character, id: dungeon.id, revision: dungeon.revision, enabled: false })
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument()
    await control.click()
    await expect.element(control).toBeChecked()
    expect(invokes.setRecall.mock.calls.at(-1)?.[0].enabled).toBe(true)
  })

  it('keeps a late change with its original character', async () => {
    const pending = Promise.withResolvers<boolean>()
    invokes.setRecall.mockReturnValueOnce(pending.promise)
    invokes.read.mockResolvedValue(result([{ ...dungeon, recallEnabled: true }]))
    mount()
    const control = page.getByRole('switch')
    await control.click()
    await expect.element(control).toBeDisabled()
    await page.getByRole('combobox').first().click()
    await page.getByRole('option', { name: /Lyn.*South/ }).click()
    await expect.element(control).toBeEnabled()
    pending.resolve(true)
    await pending.promise
    await expect.element(control).toBeChecked()
  })

  it('reads an offline character and ignores a late response containing the previous character’s chat', async () => {
    const pending = Promise.withResolvers<JournalPage>()
    invokes.read.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ ...result([dungeon]), progress: null })
    mount()
    await expect.poll(() => invokes.read.mock.calls.length).toBe(1)
    await page.getByRole('combobox').click()
    await page.getByRole('option', { name: /Lyn.*South/ }).click()
    await expect.element(page.getByText('Sword of Dawn', { exact: true })).toBeVisible()
    expect(invokes.read.mock.calls.at(-1)?.[0].character).toEqual(lyn.character)
    pending.resolve(result([savedChat]))
    await pending.promise
    await expect.element(page.getByText('Keep our first adventure.', { exact: true })).not.toBeInTheDocument()
    expect(document.body.textContent).not.toContain('private-two')
  })

  it('opens the latest day, reads an earlier page of the same day, and switches dates', async () => {
    invokes.read.mockResolvedValueOnce({ ...result([milestone]), next: milestone.id })
      .mockResolvedValueOnce(result([savedChat]))
      .mockResolvedValueOnce(result([dungeon], earlier))
    mount()
    const heading = (name: string) => page.getByRole('heading', { name })
    await expect.element(heading('Relationship milestone')).toBeVisible()
    await page.getByRole('button', { name: 'Earlier entries from this day' }).click()
    expect(invokes.read.mock.calls[1]?.[0]).toEqual({ character: sora.character, day: today, after: milestone.id })
    await expect.element(heading('Relationship milestone')).toBeVisible()
    await expect.element(page.getByText('Keep our first adventure.', { exact: true })).toBeVisible()
    await page.getByRole('combobox').nth(1).click()
    await page.getByRole('option', { name: 'December 1, 2026', exact: true }).click()
    await expect.element(heading('First dungeon clear')).toBeVisible()
    await expect.element(page.getByText('Main hand', { exact: true })).toBeVisible()
    await expect.element(heading('Relationship milestone')).not.toBeInTheDocument()
    await expect.element(heading('A conversation to keep')).not.toBeInTheDocument()
  })

  it('clears visible private text after the memory archive is cleared', async () => {
    mount()
    await expect.element(page.getByText('I will remember it.', { exact: true })).toBeVisible()
    invokes.list.mockResolvedValueOnce([])
    getElectronEventaContext().emit(wowMemoryCleared, undefined)
    await expect.element(page.getByText(/Your journal is empty/)).toBeVisible()
    await expect.element(page.getByText('I will remember it.', { exact: true })).not.toBeInTheDocument()
  })

  it('recovers from a read failure and wraps a long excerpt on a narrow Chinese settings window', async () => {
    await page.viewport(340, 900)
    onTestFinished(() => page.viewport(1280, 720))
    const longText = '一段属于这个角色的记忆'.repeat(100)
    invokes.read.mockRejectedValueOnce(new Error('Local archive unavailable')).mockResolvedValueOnce(result([{
      ...savedChat,
      fact: { kind: 'selected-chat', userText: longText, assistantText: '那天我也记得。' },
    }]))
    mount('zh-Hans')
    await expect.element(page.getByRole('alert')).toBeVisible()
    await page.getByRole('button', { name: '刷新手记' }).click()
    await expect.element(page.getByText(longText, { exact: true })).toBeVisible()
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument()
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
  })
})
