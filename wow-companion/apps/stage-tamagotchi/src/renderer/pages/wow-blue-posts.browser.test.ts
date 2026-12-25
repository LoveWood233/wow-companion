import type { BlueEntry, BluePersonal, BlueReport, BlueView } from '../../shared/wow-blue-posts'

import { getElectronEventaContext } from '@wow-companion/electron-vueuse'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { render } from 'vitest-browser-vue'
import { page } from 'vitest/browser'
import { createI18n } from 'vue-i18n'
import { createMemoryHistory, createRouter } from 'vue-router'
import { parse } from 'yaml'

import WowBluePosts from './wow-blue-posts.vue'

import { wowBluePersonal } from '../../shared/eventa/wow-blue-posts'

import '@unocss/reset/tailwind.css'
import 'virtual:uno.css'

const ipc = vi.hoisted(() => ({ read: vi.fn(), action: vi.fn() }))
vi.mock('@wow-companion/electron-vueuse', async (importOriginal) => {
  const { createContext } = await import('@moeru/eventa')
  const context = createContext()
  return {
    ...await importOriginal<typeof import('@wow-companion/electron-vueuse')>(),
    getElectronEventaContext: () => context,
    useElectronEventaInvoke: (event: { receiveEvent?: { id?: string } }) => {
      const method = event.receiveEvent?.id?.replace('eventa:invoke:wow-blue-posts:', '').replace(/-receive$/, '')
      if (method === 'read' || method === 'action')
        return ipc[method]
      throw new Error(`Unexpected IPC ${event.receiveEvent?.id}`)
    },
  }
})

const localeFiles = import.meta.glob<string>('../../../../../packages/i18n/src/locales/*/wow-companion.yaml', {
  eager: true,
  query: '?raw',
  import: 'default',
})
const game: BlueEntry = {
  id: 'china:1:game',
  source: 'china',
  title: 'Dungeon tuning',
  url: 'https://wow.blizzard.cn/news/1/',
  publishedAt: Date.parse('2026-12-12T15:59:59Z'),
  game: 'forever',
  category: 'game',
  summary: 'Dungeon changes <img src=x>',
  hotfix: false,
}
const classes: BlueEntry = {
  id: 'forums:2:class',
  source: 'forums',
  title: 'Paladin hotfixes',
  url: 'https://us.forums.blizzard.com/en/wow/t/paladin/2',
  publishedAt: Date.parse('2026-12-12T16:00:00Z'),
  game: 'retail',
  category: 'class',
  summary: 'Paladin healing changes.',
  hotfix: true,
}
const personal: BluePersonal = {
  name: '晨光',
  token: 'PALADIN',
  game: 'retail',
  source: classes.source,
  url: classes.url,
  publishedAt: classes.publishedAt,
  changes: ['Holy Light healing increased by 5%.', 'Flash of Light now costs 10% less mana.', 'Beacon of Light range increased to 60 yards.'],
}
const report: BlueReport = {
  since: Date.parse('2026-12-10T00:00:00Z'),
  until: Date.parse('2026-12-13T00:00:00Z'),
  entries: [game, classes],
  unavailable: [],
  updatedAt: Date.parse('2026-12-13T00:00:12Z'),
}

async function mount(view: BlueView | 'prompt', locale = 'zh-Hans') {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/wow-blue-posts', component: WowBluePosts }] })
  await router.push({ path: '/wow-blue-posts', query: { view } })
  const i18n = createI18n({
    legacy: false,
    locale,
    fallbackLocale: false,
    messages: { [locale]: { 'wow-companion': parse(localeFiles[`../../../../../packages/i18n/src/locales/${locale}/wow-companion.yaml`]) } },
  })
  const screen = render(WowBluePosts, { global: { plugins: [router, i18n] } })
  onTestFinished(() => screen.unmount())
  return router
}

beforeEach(() => {
  vi.resetAllMocks()
  ipc.read.mockResolvedValue(report)
  ipc.action.mockResolvedValue(undefined)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('blue post notification', () => {
  it('waits for the startup report and allows a full five seconds after the prompt is ready', async () => {
    const pending = Promise.withResolvers<BlueReport>()
    ipc.read.mockReturnValueOnce(pending.promise)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    await mount('prompt')
    await vi.advanceTimersByTimeAsync(6000)
    expect(ipc.read).toHaveBeenCalledWith({ view: 'startup' })
    expect(ipc.action).not.toHaveBeenCalled()
    pending.resolve(report)
    await vi.advanceTimersByTimeAsync(4999)
    expect(ipc.action.mock.calls).toEqual([[{ type: 'ready' }]])
    expect(page.getByRole('dialog').element()).toHaveTextContent('最近的官方蓝贴有热修改动，现在查看吗？')
    expect(page.getByRole('dialog').element()).toHaveTextContent('1 秒后关闭')
    await vi.advanceTimersByTimeAsync(1)
    expect(ipc.action.mock.calls).toEqual([[{ type: 'ready' }], [{ type: 'dismiss' }]])
  })

  it.each([['是', 'accept'], ['否', 'dismiss']])('sends the %s choice once and fits the prompt window', async (name, type) => {
    await page.viewport(396, 174)
    ipc.read.mockResolvedValueOnce({ ...report, personal })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
    await mount('prompt')
    await vi.advanceTimersByTimeAsync(0)
    const dialog = page.getByRole('dialog').element()
    expect(dialog.scrollHeight).toBeLessThanOrEqual(dialog.clientHeight)
    expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth)
    expect(dialog).toHaveTextContent('共 2 条更新')
    expect(dialog).not.toHaveTextContent(personal.name)
    await page.getByRole('button', { name, exact: true }).click()
    await vi.advanceTimersByTimeAsync(5000)
    expect(ipc.action.mock.calls).toEqual([[{ type: 'ready' }], [{ type }]])
  })

  it('does not announce hotfixes for ordinary posts', async () => {
    ipc.read.mockResolvedValueOnce({ ...report, entries: [game] })
    await mount('prompt', 'en')
    await expect.element(page.getByRole('dialog')).toHaveTextContent('Blizzard shared new updates.')
    await expect.element(page.getByRole('dialog')).toHaveTextContent('1 update')
    await page.getByRole('button', { name: 'No', exact: true }).click()
    expect(ipc.action).toHaveBeenLastCalledWith({ type: 'dismiss' })
  })

  it('never shows a notice when the startup list is empty', async () => {
    ipc.read.mockResolvedValueOnce({ ...report, entries: [] })
    await mount('prompt')
    await expect.poll(() => ipc.action.mock.calls).toEqual([[{ type: 'dismiss' }]])
  })

  it.each(['en', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'ru', 'th', 'vi', 'zh-Hans', 'zh-Hant'])('fits the localized notice and both buttons in %s', async (locale) => {
    await page.viewport(396, 174)
    await mount('prompt', locale)
    await expect.element(page.getByRole('dialog')).toBeVisible()
    const dialog = page.getByRole('dialog').element()
    expect(dialog).not.toHaveTextContent('wow-companion.blue-posts')
    expect(dialog.scrollHeight).toBeLessThanOrEqual(dialog.clientHeight)
    expect(dialog.scrollWidth).toBeLessThanOrEqual(dialog.clientWidth)
    expect(page.getByRole('button').all()).toHaveLength(2)
  })
})

describe('official blue post summary', () => {
  beforeEach(async () => {
    await page.viewport(840, 640)
  })

  it.each(['startup', 'week'] as const)('previews two complete changes in %s and expands the rest inside the scroll area', async (mode) => {
    await page.viewport(560, 420)
    ipc.read.mockResolvedValueOnce({ ...report, personal })
    await mount(mode)
    const section = page.getByRole('region', { name: '你的职业改动' })
    await expect.element(section).toBeVisible()
    expect(section.element()).toHaveTextContent('晨光 · 圣骑士')
    expect(section.element()).toHaveTextContent('2026年12月13日星期日')
    expect(section.element()).toHaveTextContent('正式服 · 美服官方论坛（英文）')
    expect(section.getByRole('listitem').all().map(row => row.element().textContent)).toEqual(personal.changes.slice(0, 2))
    await section.getByRole('button', { name: '展开全部 3 条' }).click()
    expect(section.getByRole('listitem').all().map(row => row.element().textContent)).toEqual(personal.changes)
    const content = section.element().parentElement!
    expect(getComputedStyle(content).overflowY).toBe('auto')
    expect(content.scrollHeight).toBeGreaterThan(content.clientHeight)
    await section.getByRole('button', { name: '收起' }).click()
    expect(section.getByRole('listitem').all()).toHaveLength(2)
    await section.getByRole('button', { name: '查看原文' }).click()
    expect(ipc.action).toHaveBeenLastCalledWith({ type: 'link', url: personal.url })
  })

  it('applies live character changes, preserves the active filters and clears an expired player', async () => {
    await mount('week')
    const context = getElectronEventaContext()
    const section = page.getByRole('region', { name: '你的职业改动' })
    await expect.element(section).not.toBeInTheDocument()
    context.emit(wowBluePersonal, personal)
    await expect.element(section).toHaveTextContent('晨光 · 圣骑士')
    await section.getByRole('button', { name: '展开全部 3 条' }).click()
    context.emit(wowBluePersonal, { ...personal, name: '夜雨' })
    await expect.element(section).toHaveTextContent('夜雨 · 圣骑士')
    expect(section.getByRole('listitem').all()).toHaveLength(2)
    await page.getByRole('button', { name: '游戏改动' }).click()
    await expect.element(section).not.toBeInTheDocument()
    await page.getByRole('button', { name: '职业改动' }).click()
    await expect.element(section).toBeVisible()
    await page.getByRole('combobox').first().click()
    await page.getByRole('option', { name: '无限服' }).click()
    await expect.element(section).not.toBeInTheDocument()
    await page.getByRole('button', { name: '清除筛选' }).click()
    await page.getByRole('combobox').last().click()
    await page.getByRole('option', { name: '魔兽世界国服官网' }).click()
    await expect.element(section).not.toBeInTheDocument()
    await page.getByRole('combobox').last().click()
    await page.getByRole('option', { name: '全部来源' }).click()
    await expect.element(section).toBeVisible()
    context.emit(wowBluePersonal, null)
    await expect.element(section).not.toBeInTheDocument()
    expect(ipc.read).toHaveBeenCalledTimes(1)
    expect(page.getByRole('article').all()).toHaveLength(2)
  })

  it('does not restore a stale character from a slow report after logout', async () => {
    const pending = Promise.withResolvers<BlueReport>()
    ipc.read.mockReturnValueOnce(pending.promise)
    await mount('week')
    getElectronEventaContext().emit(wowBluePersonal, null)
    pending.resolve({ ...report, personal })
    await expect.element(page.getByRole('heading', { name: '近 7 天' })).toBeVisible()
    await expect.element(page.getByRole('region', { name: '你的职业改动' })).not.toBeInTheDocument()
  })

  it('sorts by Beijing day, shows each category and safely opens only the requested original through IPC', async () => {
    await mount('startup')
    await expect.element(page.getByRole('heading', { name: '自上次启动以来' })).toBeVisible()
    expect(ipc.read).toHaveBeenCalledWith({ view: 'startup' })
    const headings = Array.from(document.querySelectorAll('h2, h3'), heading => heading.textContent)
    expect(headings).toEqual(['2026年12月13日星期日', '职业改动', '2026年12月12日星期六', '游戏改动'])
    expect(document.querySelector('article img')).toBeNull()
    await expect.element(page.getByText(game.summary)).toBeInTheDocument()
    await expect.element(page.getByText('热修', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '查看原文 · Paladin hotfixes' }).click()
    expect(ipc.action).toHaveBeenCalledWith({ type: 'link', url: classes.url })
    await page.getByRole('button', { name: '近 7 天' }).click()
    expect(ipc.action).toHaveBeenLastCalledWith({ type: 'week' })
  })

  it('filters the week by category, game and source and clears an empty selection', async () => {
    await mount('week')
    expect(ipc.read).toHaveBeenCalledWith({ view: 'week' })
    await page.getByRole('button', { name: '游戏改动' }).click()
    expect(page.getByRole('article').all()).toHaveLength(1)
    await expect.element(page.getByRole('article')).toHaveTextContent('无限服')
    await page.getByRole('button', { name: '全部更新' }).click()
    await page.getByRole('combobox').first().click()
    await page.getByRole('option', { name: '正式服' }).click()
    await expect.element(page.getByRole('article')).toHaveTextContent('Paladin hotfixes')
    await page.getByRole('combobox').last().click()
    await page.getByRole('option', { name: '魔兽世界国服官网' }).click()
    await expect.element(page.getByText('没有符合筛选条件的蓝贴。')).toBeVisible()
    await page.getByRole('button', { name: '清除筛选' }).click()
    expect(page.getByRole('article').all()).toHaveLength(2)
    expect(ipc.read).toHaveBeenCalledTimes(1)
  })

  it('reports missing feeds alongside available posts, distinguishes a failed lookup from an empty week and retries', async () => {
    ipc.read.mockResolvedValueOnce({ ...report, entries: [classes], unavailable: ['news'] })
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValueOnce({ ...report, entries: [], unavailable: ['china', 'news', 'forums'], updatedAt: null })
      .mockResolvedValueOnce({ ...report, entries: [] })
    await mount('week')
    await expect.element(page.getByRole('status')).toHaveTextContent('美服官网（英文）')
    await expect.element(page.getByRole('article')).toHaveTextContent('Paladin hotfixes')
    await page.getByRole('button', { name: '重试' }).click()
    await expect.element(page.getByRole('alert')).toHaveTextContent('无法加载蓝贴汇总。')
    await page.getByRole('button', { name: '重试' }).click()
    await expect.element(page.getByText('暂无可显示的蓝贴。')).toBeVisible()
    await page.getByRole('button', { name: '重试' }).click()
    await expect.element(page.getByText('这段时间没有新的官方蓝贴。')).toBeVisible()
    expect(ipc.read).toHaveBeenCalledTimes(4)
  })

  it('ignores the startup result after switching to the week', async () => {
    const pending = Promise.withResolvers<BlueReport>()
    ipc.read.mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ ...report, entries: [classes] })
    const router = await mount('startup')
    await expect.element(page.getByRole('status')).toHaveTextContent('正在获取官方蓝贴…')
    await router.push({ path: '/wow-blue-posts', query: { view: 'week' } })
    await expect.element(page.getByRole('article')).toHaveTextContent('Paladin hotfixes')
    pending.resolve({ ...report, entries: [game] })
    await pending.promise
    expect(ipc.read).toHaveBeenLastCalledWith({ view: 'week' })
    await expect.element(page.getByRole('article')).toHaveTextContent('Paladin hotfixes')
  })
})
