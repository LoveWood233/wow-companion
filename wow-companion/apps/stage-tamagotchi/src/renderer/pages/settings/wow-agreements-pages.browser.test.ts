import type { AgreementCommand, AgreementView } from '../../../shared/wow-agreements'
import type { MemoryCharacter } from '../../../shared/wow-companion-memory'

import zh from '@wow-companion/i18n/locales/zh-Hans'

import { createPinia } from 'pinia'
import { expect, it, onTestFinished, vi } from 'vitest'
import { render } from 'vitest-browser-vue'
import { page } from 'vitest/browser'
import { createI18n } from 'vue-i18n'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import WowAdventure from './wow-adventure.vue'
import WowJournal from './wow-journal.vue'

import '@unocss/reset/tailwind.css'
import 'virtual:uno.css'

const player = { game: 'forever' as const, guid: 'Player-1', account: 'one' }
const people = [
  { character: player, name: '行者', realm: '林间', online: true, updatedAt: 1 },
  { character: { ...player, account: 'two' }, name: '月光', realm: '山谷', online: false, updatedAt: 2 },
]

const io = vi.hoisted(() => ({
  read: vi.fn<(character: MemoryCharacter) => Promise<AgreementView[]>>(),
  change: vi.fn<(input: { character: MemoryCharacter, command: AgreementCommand }) => Promise<string>>(),
}))

vi.mock('@wow-companion/electron-vueuse', async (importOriginal) => {
  const { createContext } = await import('@moeru/eventa')
  const context = createContext()
  return {
    ...await importOriginal<typeof import('@wow-companion/electron-vueuse')>(),
    getElectronEventaContext: () => context,
    useElectronEventaInvoke: (event: { receiveEvent: { id: string } }) => {
      switch (event.receiveEvent.id) {
        case 'eventa:invoke:wow-journal:list-characters-receive': return async () => people
        case 'eventa:invoke:wow-adventure:read-receive': return async () => ({
          today: '2026-12-12',
          offset: 480,
          fallback: { weekday: 4, hour: 7, minute: 0 },
          current: { zone: 'Forest', level: 12 },
          tasks: [],
          supplies: [],
          reports: [],
          lockouts: [],
        })
        case 'eventa:invoke:wow-journal:read-page-receive': return async () => ({ days: [], day: null, rows: [], next: null })
        case 'eventa:invoke:wow-agreement:read-receive': return io.read
        case 'eventa:invoke:wow-agreement:change-receive': return io.change
        default: return async () => {
          throw new Error(event.receiveEvent.id)
        }
      }
    },
  }
})

it('shares a tracked agreement between today and the journal without leaking a draft to another account', async () => {
  const rows: AgreementView[] = []
  io.read.mockImplementation(async character => character.account === player.account ? structuredClone(rows) : [])
  io.change.mockImplementation(async ({ command }) => {
    rows.push({
      id: command.id,
      revision: 1,
      title: command.title ?? '',
      target: command.target,
      mapId: null,
      observedOutside: false,
      goal: command.goal ?? undefined,
      progress: { current: 12, target: 20 },
      status: 'active',
      createdAt: 1,
      updatedAt: 1,
    })
    return 'saved'
  })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/settings/wow-adventure', component: WowAdventure }, { path: '/settings/wow-journal', component: WowJournal }],
  })
  await router.push('/settings/wow-adventure')
  const i18n = createI18n({ legacy: false, locale: 'zh-Hans', messages: { 'zh-Hans': zh } })
  const screen = render(RouterView, { global: { plugins: [createPinia(), router, i18n] } })
  onTestFinished(() => screen.unmount())
  const panel = page.getByRole('region', { name: '我们的约定' })
  await panel.getByLabelText('我们约好一起做什么？').fill('一起升到20级')
  await panel.getByRole('combobox').click()
  await page.getByRole('option', { name: '角色等级' }).click()
  await panel.getByLabelText('目标数值').fill('20')
  await panel.getByRole('button', { name: '立下约定' }).click()
  await expect.element(panel.getByText('角色等级 · 12 / 20')).toBeVisible()
  expect(io.change.mock.calls[0]?.[0]).toMatchObject({ character: player, command: { goal: { kind: 'level', amount: 20 } } })

  await router.push('/settings/wow-journal')
  await page.getByRole('button', { name: '我们的约定' }).click()
  await expect.element(panel.getByText('角色等级 · 12 / 20')).toBeVisible()
  await panel.getByRole('button', { name: '修改', exact: true }).click()
  await expect.element(panel.getByLabelText('目标数值')).toHaveValue(20)
  await page.getByRole('combobox').first().click()
  await page.getByRole('option', { name: /月光.*山谷/ }).click()
  await expect.element(panel.getByText('进行中的约定 · 0/3')).toBeVisible()
  await expect.element(panel.getByLabelText('我们约好一起做什么？')).toHaveValue('')
  await expect.element(panel.getByText('一起升到20级')).not.toBeInTheDocument()
  expect(io.read.mock.lastCall?.[0]).toEqual(people[1]!.character)
})
