import type { BlueAction } from '../../../shared/eventa/wow-blue-posts'
import type { BlueView } from '../../../shared/wow-blue-posts'

import { EventEmitter } from 'node:events'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { wowBlueAction, wowBlueRead } from '../../../shared/eventa/wow-blue-posts'
import { setupBluePosts } from './index'

const hooks = vi.hoisted(() => ({
  openLink: vi.fn(),
  bind: vi.fn(),
  quit: vi.fn(),
  archive: vi.fn(),
  load: vi.fn(),
}))

const url = 'https://wow.blizzard.cn/news/123/index.html'
const instances: TestWindow[] = []

class TestWindow extends EventEmitter {
  constructor() {
    super()
    instances.push(this)
  }

  show = vi.fn()
  showInactive = vi.fn()
  hide = vi.fn()
  focus = vi.fn()
  isMinimized = () => false
  setMenuBarVisibility = vi.fn()
  isDestroyed = () => this.destroy.mock.calls.length > 0
  getBounds = vi.fn()
  destroy = vi.fn(() => this.emit('closed'))

  invoke(event: unknown, input: BlueAction | { view: BlueView }) {
    const handler = hooks.bind.mock.calls.find(([target, key]) => target === this && event === key)?.[2]
    if (!handler)
      throw new Error('Missing handler')
    return handler(input)
  }
}

vi.mock('electron', () => ({
  app: { getPath: () => 'test' },
  get BrowserWindow() { return TestWindow },
  ipcMain: {},
  net: {},
  screen: { getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1024, height: 800 } }) },
  shell: { openExternal: hooks.openLink },
}))
vi.mock('@moeru/eventa/adapters/electron/main', () => ({ createContext: (_ipc: unknown, context: unknown) => ({ context }) }))
vi.mock('@moeru/eventa', async importOriginal => ({ ...await importOriginal<typeof import('@moeru/eventa')>(), defineInvokeHandler: hooks.bind }))
vi.mock('../../libs/bootkit/lifecycle', () => ({ onAppBeforeQuit: hooks.quit }))
vi.mock('../../libs/electron/location', () => ({
  getElectronMainDirname: () => 'test',
  load: hooks.load,
  baseUrl: () => 'test',
  withHashRoute: (_base: unknown, route: string) => route,
}))
vi.mock('../shared/window', () => ({ setupBaseWindowElectronInvokes: async () => {}, protectPrivilegedWindowNavigation: vi.fn() }))
vi.mock('../../services/wow-companion/wow-blue-archive', () => ({ createBlueArchive: hooks.archive }))

async function boot(entries = [{ url }]) {
  hooks.bind.mockReturnValue(vi.fn())
  hooks.archive.mockReturnValue({ startup: Promise.resolve({ entries }), week: async () => ({ entries }) })
  const main = new TestWindow()
  const dependencies: unknown = {
    mainWindow: main,
    i18n: { t: String },
    serverChannel: {},
  }
  const manager = setupBluePosts(dependencies as Parameters<typeof setupBluePosts>[0])
  await vi.advanceTimersByTimeAsync(0)
  return { main, manager }
}

describe('desktop official post windows', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    instances.length = 0
  })
  afterEach(() => {
    hooks.quit.mock.calls[0]?.[0]()
    vi.useRealTimers()
  })

  it('starts the five seconds only when content is ready and does not steal focus', async () => {
    await boot()
    const prompt = instances[1]
    await vi.advanceTimersByTimeAsync(6000)
    expect(prompt.showInactive).not.toHaveBeenCalled()
    await prompt.invoke(wowBlueAction, { type: 'ready' })
    expect(prompt.showInactive).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(4999)
    expect(prompt.isDestroyed()).toBe(false)
    await prompt.invoke(wowBlueAction, { type: 'ready' })
    await vi.advanceTimersByTimeAsync(1)
    expect(prompt.isDestroyed()).toBe(true)
    expect(instances).toHaveLength(2)
  })

  it('shows the startup report on acceptance, restricts links to this report and opens the week independently', async () => {
    const { main, manager } = await boot()
    const prompt = instances[1]
    await prompt.invoke(wowBlueAction, { type: 'ready' })
    await prompt.invoke(wowBlueAction, { type: 'accept' })
    await vi.advanceTimersByTimeAsync(1)
    expect(prompt.isDestroyed()).toBe(true)
    const report = instances[2]
    expect(hooks.load).toHaveBeenCalledWith(report, '/wow-blue-posts?view=startup')
    await report.invoke(wowBlueRead, { view: 'startup' })
    await report.invoke(wowBlueAction, { type: 'link', url: 'https://wow.blizzard.cn/news/1234/' })
    await report.invoke(wowBlueAction, { type: 'link', url })
    expect(hooks.openLink).toHaveBeenCalledExactlyOnceWith(url)
    await main.invoke(wowBlueAction, { type: 'week' })
    await vi.advanceTimersByTimeAsync(1)
    expect(hooks.load).toHaveBeenCalledWith(instances[3], '/wow-blue-posts?view=week')
    manager.openWeek()
    expect(instances).toHaveLength(4)
    expect(instances[3].focus).toHaveBeenCalledOnce()
  })

  it('closes on dismissal without opening the report', async () => {
    await boot()
    await instances[1].invoke(wowBlueAction, { type: 'dismiss' })
    await vi.advanceTimersByTimeAsync(1)
    expect(instances[1].isDestroyed()).toBe(true)
    expect(instances).toHaveLength(2)
  })

  it('remains quiet without updates while the menu still works', async () => {
    const { manager } = await boot([])
    expect(instances).toHaveLength(1)
    manager.openWeek()
    await vi.advanceTimersByTimeAsync(1)
    expect(instances[1].show).toHaveBeenCalledOnce()
  })
})
