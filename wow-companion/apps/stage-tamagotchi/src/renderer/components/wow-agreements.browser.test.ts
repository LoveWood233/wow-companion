import type { Agreement, AgreementCommand, AgreementView } from '../../shared/wow-agreements'

import { expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-vue'
import { page } from 'vitest/browser'
import { createI18n } from 'vue-i18n'
import { parse } from 'yaml'

import strings from '../../../../../packages/i18n/src/locales/en/wow-agreements.yaml?raw'
import WowAgreements from './wow-agreements.vue'

import { wowAgreementRead } from '../../shared/eventa/wow-agreements'

const io = vi.hoisted(() => ({ read: vi.fn<() => Promise<AgreementView[]>>(), change: vi.fn() }))
vi.mock('@wow-companion/electron-vueuse', () => ({ useElectronEventaInvoke: (event: unknown) => event === wowAgreementRead ? io.read : io.change }))

it('saves a bag target, shows progress and offers confirmation when the live observation expires', async () => {
  await page.viewport(375, 720)
  const rows: AgreementView[] = []
  io.read.mockImplementation(async () => structuredClone(rows))
  io.change.mockImplementation(async ({ command }: { command: AgreementCommand }) => {
    expect(command.goal).toEqual({ kind: 'item', itemId: 123, amount: 4 })
    expect(command.target).toBeNull()
    rows.push({
      id: command.id,
      revision: 1,
      title: 'Keep supplies',
      status: 'active',
      createdAt: 1,
      updatedAt: 1,
      target: null,
      mapId: null,
      observedOutside: false,
      goal: command.goal ?? undefined,
      progress: { current: 2, target: 4 },
      canConfirm: false,
    })
    return 'saved'
  })
  const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: { 'wow-agreements': parse(strings) } } })
  const character = { game: 'retail' as const, guid: 'test', account: 'account' }
  const screen = render(WowAgreements, { props: { character }, global: { plugins: [i18n] } })
  try {
    await page.getByLabelText('What shall we do together?').fill('Keep supplies')
    await page.getByRole('combobox').click()
    await page.getByRole('option', { name: 'Item count in bags' }).click()
    const save = page.getByRole('button', { name: 'Make an agreement' })
    await expect.element(save).toBeDisabled()
    await page.getByLabelText('Item ID').fill('123')
    await page.getByLabelText('Target value').fill('4')
    await save.click()
    await expect.element(page.getByText('Item count in bags · #123 · 2 / 4')).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Mark complete' })).not.toBeInTheDocument()
    await page.getByRole('button', { name: 'Edit', exact: true }).click()
    await expect.element(page.getByLabelText('Item ID')).toHaveValue(123)
    await expect.element(page.getByLabelText('Target value')).toHaveValue(4)
    await page.getByRole('button', { name: 'Discard changes' }).click()
    rows[0]!.canConfirm = true
    delete rows[0]!.progress
    await expect.element(page.getByRole('button', { name: 'Mark complete' }), { timeout: 6000 }).toBeVisible()
    await expect.element(page.getByText('Waiting for reliable game data.', { exact: false })).toBeVisible()
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth)
  }
  finally { screen.unmount() }
})

it.each([
  { kind: 'Gold held by this character', field: 'Target value', value: '50', goal: { kind: 'gold', amount: 50 }, target: null },
  { kind: 'Turn in a quest', field: 'Quest ID', value: '42', goal: { kind: 'quest', questId: 42 }, target: null },
  { kind: 'Profession skill', field: 'Profession name or ID', value: 'Alchemy', goal: { kind: 'profession', profession: 'Alchemy', amount: 75 }, target: null },
  { kind: 'Visit a map', field: 'Destination map name', value: 'Forest', goal: null, target: 'Forest' },
])('saves a $kind target without carrying over the previous item ID or count', async ({ kind, field, value, goal, target }) => {
  io.change.mockReset().mockResolvedValue('saved')
  io.read.mockResolvedValue([])
  const character = { game: 'forever' as const, guid: 'test', account: 'account' }
  const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: { 'wow-agreements': parse(strings) } } })
  const screen = render(WowAgreements, { props: { character }, global: { plugins: [i18n] } })
  try {
    await page.getByLabelText('What shall we do together?').fill('Our next goal')
    await page.getByRole('combobox').click()
    await page.getByRole('option', { name: 'Item count in bags' }).click()
    await page.getByLabelText('Item ID').fill('987')
    await page.getByLabelText('Target value').fill('12')
    await page.getByRole('combobox').click()
    await page.getByRole('option', { name: kind, exact: true }).click()
    const save = page.getByRole('button', { name: 'Make an agreement' })
    await expect.element(save).toBeDisabled()
    await page.getByLabelText(field).fill(value)
    if (goal?.kind === 'profession')
      await page.getByLabelText('Target value').fill('75')
    await save.click()
    expect(io.change.mock.calls[0]?.[0]).toMatchObject({ character, command: { operation: 'create', title: 'Our next goal', goal, target } })
  }
  finally { screen.unmount() }
})

it('lets the player create agreements, rename one, and release a full slot by confirming completion', async () => {
  io.change.mockClear()
  const rows: Agreement[] = []
  io.read.mockImplementation(async () => structuredClone(rows))
  io.change.mockImplementation(async ({ command }: { command: AgreementCommand }) => {
    const row = rows.find(item => item.id === command.id)
    if (row) {
      if (command.operation === 'complete')
        row.status = 'completed'
      else row.title = command.title!
    }
    else {
      rows.push({ id: command.id, title: command.title!, target: null, status: 'active', mapId: null, revision: 1, createdAt: 1, updatedAt: 1, observedOutside: false })
    }
    return 'saved'
  })
  const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: { 'wow-agreements': parse(strings) } } })
  const character = { game: 'forever' as const, guid: 'test', account: 'account' }
  const screen = render(WowAgreements, { props: { character }, global: { plugins: [i18n] } })
  try {
    const field = page.getByLabelText('What shall we do together?')
    for (const title of ['Swim', 'Hike', 'Rest']) {
      await field.fill(title)
      await page.getByRole('button', { name: 'Make an agreement' }).click()
    }
    await expect.element(page.getByText('We already have three agreements.', { exact: false })).toBeVisible()
    await page.getByRole('button', { name: 'Edit', exact: true }).first().click()
    await field.fill('Swim in the lake')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect.element(page.getByText('Swim in the lake', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Mark complete' }).first().click()
    await expect.element(page.getByRole('button', { name: 'Make an agreement' })).toBeVisible()
    await page.getByText('Past agreements', { exact: true }).click()
    await expect.element(page.getByText('Swim in the lake · Completed')).toBeVisible()
    expect(io.change.mock.calls.every(([request]) => request.character.guid === character.guid)).toBe(true)
  }
  finally { screen.unmount() }
})
