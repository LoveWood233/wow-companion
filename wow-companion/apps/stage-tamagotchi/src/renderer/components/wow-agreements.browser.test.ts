import type { Agreement, AgreementCommand } from '../../shared/wow-agreements'

import { expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-vue'
import { page } from 'vitest/browser'
import { createI18n } from 'vue-i18n'
import { parse } from 'yaml'

import strings from '../../../../../packages/i18n/src/locales/en/wow-agreements.yaml?raw'
import WowAgreements from './wow-agreements.vue'

import { wowAgreementRead } from '../../shared/eventa/wow-agreements'

const io = vi.hoisted(() => ({ read: vi.fn<() => Promise<Agreement[]>>(), change: vi.fn() }))
vi.mock('@wow-companion/electron-vueuse', () => ({ useElectronEventaInvoke: (event: unknown) => event === wowAgreementRead ? io.read : io.change }))

it('lets the player create agreements, rename one, and release a full slot by confirming completion', async () => {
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
