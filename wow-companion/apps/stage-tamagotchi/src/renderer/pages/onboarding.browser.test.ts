import zhHans from '@wow-companion/i18n/locales/zh-Hans'

import { PiniaColada } from '@pinia/colada'
import { useOnboardingStore } from '@wow-companion/stage-ui/stores/onboarding'
import { createPinia, disposePinia } from 'pinia'
import { expect, it, onTestFinished, vi } from 'vitest'
import { render } from 'vitest-browser-vue'
import { page } from 'vitest/browser'
import { createI18n } from 'vue-i18n'

import OnboardingPage from './onboarding.vue'

import { electronOnboardingClose } from '../../shared/eventa'

import '@unocss/reset/tailwind.css'
import 'virtual:uno.css'

const closeWindow = vi.hoisted(() => vi.fn())

vi.mock('@wow-companion/electron-vueuse', async importOriginal => ({
  ...await importOriginal<typeof import('@wow-companion/electron-vueuse')>(),
  useElectronEventaInvoke: (event: unknown) => event === electronOnboardingClose ? closeWindow : vi.fn(),
}))

it.each([false, true])('persists a skip before closing the desktop wizard, provider step open = %s', async (selectProvider) => {
  await page.viewport(400, 500)
  const pinia = createPinia()
  const i18n = createI18n({ legacy: false, locale: 'zh-Hans', messages: { 'zh-Hans': zhHans } })
  localStorage.removeItem('onboarding/skipped')
  localStorage.removeItem('onboarding/completed')
  closeWindow.mockReset().mockImplementation(() => localStorage.getItem('onboarding/skipped'))
  const screen = await render(OnboardingPage, {
    attrs: { style: 'height: 100vh' },
    global: {
      plugins: [pinia, PiniaColada, i18n],
      directives: { motion: {} },
      stubs: { transition: false },
    },
  })
  onTestFinished(() => {
    screen.unmount()
    disposePinia(pinia)
    localStorage.removeItem('onboarding/skipped')
    localStorage.removeItem('onboarding/completed')
  })

  if (selectProvider) {
    await screen.getByRole('button', { name: '配置模型服务' }).click()
    await expect.element(screen.getByRole('heading', { name: '选择服务来源' })).toBeVisible()
  }
  const skip = screen.getByRole('button', { name: '暂时跳过' })
  await expect.element(skip).toBeVisible()
  expect(skip.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(window.innerHeight)
  expect(closeWindow).not.toHaveBeenCalled()
  await skip.click()
  await expect.poll(() => closeWindow.mock.calls.length).toBe(1)
  expect(closeWindow).toHaveReturnedWith('true')
  const state = useOnboardingStore(pinia)
  expect(state.needsOnboarding).toBe(false)
  expect(state.hasSkippedSetup).toBe(true)
  expect(state.hasCompletedSetup).toBe(false)
})
