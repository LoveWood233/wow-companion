import type { DshPetConfigure, DshPetLibraryState } from '../../shared/dsh-pet-library'

import { createPinia, disposePinia } from 'pinia'
import { parse } from 'valibot'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { render } from 'vitest-browser-vue'
import { page } from 'vitest/browser'
import { createI18n } from 'vue-i18n'
import { parse as yaml } from 'yaml'

import en from '../../../../../packages/i18n/src/locales/en/dsh-pet.yaml?raw'
import zh from '../../../../../packages/i18n/src/locales/zh-Hans/dsh-pet.yaml?raw'
import manifest from '../../shared/dsh-pet-actions.json'
import Settings from '../pages/settings/models/index.vue'
import previewUrl from './__fixtures__/three-frames.webm?url'

import { dshPetPackSchema } from '../../shared/dsh-pet'

import '@unocss/reset/tailwind.css'
import '@wow-companion/ui/main.css'
import 'virtual:uno.css'

const native = vi.hoisted(() => ({ get: vi.fn(), configure: vi.fn(), on: vi.fn(() => () => {}) }))
vi.mock('@wow-companion/electron-vueuse', async importOriginal => ({
  ...await importOriginal<typeof import('@wow-companion/electron-vueuse')>(),
  useElectronEventaContext: () => ({ value: { on: native.on } }),
  useElectronEventaInvoke: (event: { receiveEvent?: { id?: string } }) => {
    switch (event.receiveEvent?.id) {
      case 'eventa:invoke:dsh-pet:get-receive': return native.get
      case 'eventa:invoke:dsh-pet:configure-receive': return native.configure
      case 'eventa:invoke:dsh-pet:select-class-receive': return vi.fn()
      default: throw new Error(`Unexpected pet IPC: ${event.receiveEvent?.id}`)
    }
  },
}))

let base: HTMLBaseElement
let state: DshPetLibraryState
beforeEach(() => {
  vi.clearAllMocks()
  base = document.createElement('base')
  base.href = `${new URL('../public/', import.meta.url).href.replace(/\/$/, '')}/`
  document.head.prepend(base)
  state = { selectedId: manifest.id, scale: 1, packs: [parse(dshPetPackSchema, { ...manifest, baseUrl: `dsh-pet://classes/warrior/${'a'.repeat(64)}` })] }
  native.get.mockImplementation(async () => structuredClone(state))
  native.configure.mockImplementation(async (request: DshPetConfigure) => {
    state = { ...state, ...request }
    return structuredClone(state)
  })
  const realFetch = globalThis.fetch.bind(globalThis)
  vi.spyOn(globalThis, 'fetch').mockImplementation((request, options) =>
    realFetch(String(request).startsWith('dsh-pet://classes/warrior/') ? previewUrl : request, options))
})
afterEach(() => {
  base.remove()
  vi.restoreAllMocks()
})

function mount(locale = 'en') {
  const pinia = createPinia()
  const screen = render(Settings, { global: { plugins: [pinia, createI18n({ legacy: false, locale, messages: {
    'en': { 'dsh-pet': yaml(en) },
    'zh-Hans': { 'dsh-pet': yaml(zh) },
  } })] } })
  onTestFinished(() => {
    screen.unmount()
    disposePinia(pinia)
  })
  return screen
}

describe('dSH desktop pet settings', () => {
  it('shows the automatic warrior selection and its preview', async () => {
    mount()
    await expect.element(page.getByRole('heading', { name: 'Animation preview' })).toBeVisible()
    await expect.element(page.getByText('战士 · 114 animations')).toBeVisible()
    expect(document.querySelector('canvas')).not.toBeNull()
    expect(native.get).toHaveBeenCalledExactlyOnceWith()
    expect(page.getByRole('button', { name: 'Import animation pack' }).elements()).toHaveLength(0)
  })

  it('saves the displayed size through native persistence', async () => {
    mount()
    await vi.waitFor(() => expect(native.get).toHaveBeenCalledTimes(1))
    const slider = page.getByRole('slider').element() as HTMLInputElement
    slider.value = '1500000'
    slider.dispatchEvent(new Event('input', { bubbles: true }))
    await page.getByRole('button', { name: 'Save size', exact: true }).click()
    expect(native.configure).toHaveBeenCalledExactlyOnceWith({ scale: 1.5 })
  })

  it('shows the missing-class message without rendering a different pack', async () => {
    state = { selectedId: 'wow-class-shaman', scale: 1, packs: [] }
    mount()
    await expect.element(page.getByRole('status')).toHaveTextContent('The WebM animations for this class are missing.')
    expect(document.querySelector('canvas')).toBeNull()
  })

  it('keeps translated controls readable in a narrow dark viewport', async () => {
    await page.viewport(390, 900)
    document.documentElement.classList.add('dark')
    onTestFinished(async () => {
      document.documentElement.classList.remove('dark')
      await page.viewport(1280, 720)
    })
    mount('zh-Hans')
    await expect.element(page.getByRole('button', { name: '保存大小', exact: true })).toBeVisible()
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390)
  })
})
