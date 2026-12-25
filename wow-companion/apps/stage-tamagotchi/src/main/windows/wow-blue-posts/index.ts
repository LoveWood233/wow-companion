import type { BlueEntry, BluePlayer, BlueView } from '../../../shared/wow-blue-posts'
import type { I18n } from '../../libs/i18n'
import type { ServerChannel } from '../../services/wow-companion/channel-server'

import { join, resolve } from 'node:path'
import { uptime } from 'node:process'

import { defineInvokeHandler } from '@moeru/eventa'
import { createContext } from '@moeru/eventa/adapters/electron/main'
import { app, BrowserWindow, ipcMain, net, screen, shell } from 'electron'
import { safeParse } from 'valibot'

import icon from '../../../../resources/icon.png?asset'

import { wowBlueAction, wowBluePersonal, wowBluePlayer, wowBlueRead } from '../../../shared/eventa/wow-blue-posts'
import { onAppBeforeQuit } from '../../libs/bootkit/lifecycle'
import { baseUrl, getElectronMainDirname, load, withHashRoute } from '../../libs/electron/location'
import { createBlueArchive } from '../../services/wow-companion/wow-blue-archive'
import { fetchBlueChina } from '../../services/wow-companion/wow-blue-cn'
import { fetchBlueForums, fetchBlueNews } from '../../services/wow-companion/wow-blue-global'
import { blueBrief, bluePlayerSchema, latestBlueChanges } from '../../services/wow-companion/wow-blue-personal'
import { createBlueGet, isBlueUrl } from '../../services/wow-companion/wow-blue-transport'
import { protectPrivilegedWindowNavigation, setupBaseWindowElectronInvokes } from '../shared/window'

type WindowMode = 'prompt' | BlueView

export function setupBluePosts(params: { mainWindow: BrowserWindow, i18n: I18n, serverChannel: ServerChannel }) {
  const stop = new AbortController()
  const startedAt = Date.now() - Math.floor(uptime() * 1000)
  let player: BluePlayer | undefined
  const listeners = new Set<() => void>()
  const archive = createBlueArchive({
    path: join(app.getPath('userData'), 'wow-blue-posts-v1.json'),
    feeds: { china: fetchBlueChina, forums: fetchBlueForums, news: fetchBlueNews },
    get: () => createBlueGet((url, init) => net.fetch(url, init), AbortSignal.any([stop.signal, AbortSignal.timeout(45000)])),
  })
  const windows = new Map<WindowMode, BrowserWindow>()
  let weekReadAt = 0
  const renderer = baseUrl(resolve(getElectronMainDirname(), '..', 'renderer'))

  function open(mode: WindowMode) {
    if (stop.signal.aborted || params.mainWindow.isDestroyed())
      return
    const current = windows.get(mode)
    if (current && !current.isDestroyed()) {
      if (mode === 'week' && weekReadAt && Date.now() - weekReadAt >= 120000) {
        weekReadAt = 0
        current.reload()
      }
      if (current.isMinimized())
        current.restore()
      current.focus()
      return
    }
    const prompt = mode === 'prompt'
    const area = screen.getDisplayMatching(params.mainWindow.getBounds()).workArea
    const win = new BrowserWindow({
      show: false,
      title: params.i18n.t('wow-companion.blue-posts.title'),
      icon,
      ...(prompt
        ? {
            width: 396,
            height: 174,
            x: area.x + area.width - 412,
            y: area.y + area.height - 190,
            frame: false,
            alwaysOnTop: true,
            skipTaskbar: true,
            resizable: false,
            maximizable: false,
            minimizable: false,
          }
        : { width: Math.min(930, area.width), height: Math.min(740, area.height), minWidth: 560, minHeight: 420 }),
      webPreferences: { preload: join(getElectronMainDirname(), '../preload/index.mjs'), sandbox: false },
    })
    windows.set(mode, win)
    win.setMenuBarVisibility(false)
    win.on('page-title-updated', event => event.preventDefault())
    protectPrivilegedWindowNavigation(win)
    const { context } = createContext(ipcMain, win, { onlySameWindow: true })
    const close = () => {
      if (!win.isDestroyed())
        win.destroy()
    }
    let timer = prompt ? setTimeout(close, 25000) : undefined
    let shown = false
    let answered = false
    let links = new Set<string>()
    let displayed: BlueEntry[] | undefined
    const updatePlayer = () => {
      if (displayed && !win.isDestroyed())
        context.emit(wowBluePersonal, latestBlueChanges(displayed, player) ?? null)
    }
    if (!prompt)
      listeners.add(updatePlayer)
    const releaseRead = defineInvokeHandler(context, wowBlueRead, async (request) => {
      if (request?.view !== (mode === 'week' ? 'week' : 'startup'))
        throw new Error('Invalid report')
      displayed = undefined
      const report = mode === 'week' ? await archive.week() : await archive.startup
      if (mode === 'week')
        weekReadAt = report.until
      links = new Set(report.entries.map(item => item.url))
      if (prompt)
        return report
      displayed = report.entries
      return { ...report, personal: latestBlueChanges(displayed, player) }
    })
    const releaseAction = defineInvokeHandler(context, wowBlueAction, async (action) => {
      if (!action || answered || win.isDestroyed())
        return
      if (prompt) {
        if (action.type === 'ready' && !shown) {
          shown = true
          clearTimeout(timer)
          win.showInactive()
          timer = setTimeout(close, 5000)
        }
        if (action.type === 'dismiss' || (action.type === 'accept' && shown)) {
          answered = true
          clearTimeout(timer)
          win.hide()
          setImmediate(close)
          if (action.type === 'accept')
            open('startup')
        }
        return
      }
      if (action.type === 'week')
        open('week')
      if (action.type === 'link' && links.has(action.url) && isBlueUrl(action.url))
        await shell.openExternal(action.url)
    })
    win.once('closed', () => {
      listeners.delete(updatePlayer)
      clearTimeout(timer)
      releaseAction()
      releaseRead()
      windows.delete(mode)
      if (mode === 'week')
        weekReadAt = 0
    })
    void setupBaseWindowElectronInvokes({ context, window: win, i18n: params.i18n, serverChannel: params.serverChannel })
      .then(async () => {
        if (win.isDestroyed())
          return
        await load(win, withHashRoute(renderer, `/wow-blue-posts?view=${mode}`, { query: { 'synced-leader': 'false', 'stage-runtime': 'minimal' } }))
        if (!prompt && !win.isDestroyed())
          win.show()
      })
      .catch((error) => {
        close()
        console.warn('[blue-posts] Failed to open report', error)
      })
  }

  const openWeek = () => open('week')
  const { context } = createContext(ipcMain, params.mainWindow, { onlySameWindow: true })
  const releasePlayer = defineInvokeHandler(context, wowBluePlayer, async (request) => {
    const input = safeParse(bluePlayerSchema, request)
    const next = input.success ? input.output : undefined
    player = next
    for (const listener of listeners)
      listener()
    if (!next || Date.now() - startedAt > 45000)
      return null
    const entries = await archive.startupCandidates()
    return player === next && !stop.signal.aborted ? blueBrief(entries, next, startedAt) : null
  })
  const release = defineInvokeHandler(context, wowBlueAction, (action) => {
    if (action?.type === 'week')
      openWeek()
  })
  onAppBeforeQuit(() => {
    stop.abort()
    releasePlayer()
    release()
    for (const win of windows.values())
      win.destroy()
  })
  void archive.startup.then((report) => {
    if (report.entries.length)
      open('prompt')
  }).catch(error => console.warn('[blue-posts] Startup check failed', error))
  return { openWeek }
}
