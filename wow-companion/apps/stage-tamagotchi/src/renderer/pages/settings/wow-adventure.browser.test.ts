import type { AdventureChange, AdventurePage } from '../../../shared/wow-adventure'
import type { JournalReaderCharacter } from '../../../shared/wow-companion-journal-reader'

import en from '@wow-companion/i18n/locales/en'

import { createPinia } from 'pinia'
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest'
import { render } from 'vitest-browser-vue'
import { page } from 'vitest/browser'
import { createI18n } from 'vue-i18n'
import { createMemoryHistory, createRouter } from 'vue-router'

import WowAdventureBubble from '../../components/wow-adventure-bubble.vue'
import WowAdventure from './wow-adventure.vue'

import { loadoutStateFixture } from '../../../shared/wow-companion-loadout.test-helper'

import '@unocss/reset/tailwind.css'
import 'virtual:uno.css'

const invokes = vi.hoisted(() => ({
  list: vi.fn<() => Promise<JournalReaderCharacter[]>>(),
  read: vi.fn<() => Promise<AdventurePage>>(),
  change: vi.fn<(request: AdventureChange) => Promise<void>>(),
  claim: vi.fn(),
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
        case 'eventa:invoke:wow-adventure:read-receive': return invokes.read
        case 'eventa:invoke:wow-adventure:change-receive': return invokes.change
        case 'eventa:invoke:wow-adventure:claim-receive': return invokes.claim
        case 'eventa:invoke:wow-agreement:read-receive': return async () => []
        case 'eventa:invoke:wow-item-storage:query-receive': return async () => ({ rows: [], total: 0 })
        default: return async () => {
          throw new Error(event.receiveEvent.id)
        }
      }
    },
  }
})

const character = { game: 'forever' as const, account: 'test', guid: 'Ranger' }
function plugins() {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:pathMatch(.*)*', component: WowAdventure }] })
  return [createPinia(), router, createI18n({ legacy: false, locale: 'en', messages: { en } })]
}
function mount() {
  const screen = render(WowAdventure, { global: { plugins: plugins() } })
  onTestFinished(() => screen.unmount())
}
const button = (name: string) => page.getByRole('button', { name, exact: true })
const report = { start: 1796857200000, end: 1797462000000, completed: ['Welcome home'], levels: 2, gear: [], favorites: 1, maps: ['Harbor'], runs: 1, netCopper: 50000 }

beforeEach(() => {
  vi.resetAllMocks()
  invokes.list.mockResolvedValue([{ character, name: 'Ranger', realm: '', online: true, updatedAt: 1 }])
  invokes.read.mockResolvedValue({
    today: '2026-12-12',
    offset: 480,
    useServerReset: false,
    fallback: { weekday: 4, hour: 7, minute: 0 },
    current: { zone: 'Town', level: 12 },
    previous: { zone: 'Hill', level: 11 },
    tasks: [{ id: '4', title: 'Meet ranger', daily: false, done: false }],
    calendar: { day: '2026-12-12', items: [{ title: 'Winter party', action: 'start', when: '2026-12-12 19:30' }] },
    supplies: [{ itemID: 123, title: 'Water', minimum: 15, count: 4 }],
    lockouts: [],
    reports: [report, { ...report, maps: ['Forest'] }],
  })
})

it('shows login context, calendar and reports, then submits a personal task and a supply minimum', async () => {
  mount()
  await expect.element(page.getByText('Last visit: Hill, level 11.')).toBeVisible()
  await expect.element(page.getByText(/Winter party/)).toBeVisible()
  await expect.element(page.getByText('You need 11 more × Water.')).toBeVisible()
  await expect.element(page.getByText(/Harbor/)).toBeVisible()
  await button('Last week').click()
  await expect.element(page.getByText(/Forest/)).toBeVisible()
  await page.getByRole('textbox', { name: 'New task' }).fill('Go fishing')
  await button('Add').click()
  await vi.waitFor(() => expect(invokes.change).toHaveBeenCalledWith({ character, action: { type: 'add', title: 'Go fishing', daily: false } }))
  await page.getByRole('textbox', { name: 'Item ID' }).fill('126')
  await page.getByRole('textbox', { name: 'Supply name' }).fill('Tea')
  await page.getByRole('textbox', { name: 'Minimum' }).fill('3')
  await button('Save').first().click()
  await vi.waitFor(() => expect(invokes.change).toHaveBeenCalledWith({ character, action: { type: 'supply', itemID: 126, title: 'Tea', minimum: 3 } }))
})

it('distinguishes an empty local profile from a read failure', async () => {
  invokes.list.mockRejectedValueOnce(new Error('read failure')).mockResolvedValueOnce([])
  mount()
  await expect.element(page.getByRole('alert')).toBeVisible()
  await button('Refresh').click()
  await expect.element(page.getByText('Connect the companion in game to see your adventure.')).toBeVisible()
  await expect.element(page.getByRole('alert')).not.toBeInTheDocument()
})

it('lets the player open the adventure page from the brief', async () => {
  const state = loadoutStateFixture()
  state.bridge!.snapshot!.loginId = 'visit'
  const open = vi.fn()
  invokes.claim.mockResolvedValue({ welcome: true, previous: null, missing: [], open: 3 })
  const screen = render(WowAdventureBubble, { props: { state, quiet: () => false, occupied: false, onOpen: open }, global: { plugins: plugins() } })
  onTestFinished(() => screen.unmount())
  await page.getByTestId('adventure-brief').click()
  expect(open).toHaveBeenCalledTimes(1)
  await expect.element(page.getByTestId('adventure-brief')).not.toBeInTheDocument()
})
