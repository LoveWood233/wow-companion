import type { createContext } from '@moeru/eventa/adapters/electron/main'

import type { DshPetLibraryState } from '../../../shared/dsh-pet-library'

import process from 'node:process'

import { join } from 'node:path'

import { defineInvokeHandler } from '@moeru/eventa'
import { createContext as createWindowContext } from '@moeru/eventa/adapters/electron/main'
import { app, BrowserWindow, ipcMain, protocol } from 'electron'
import { parse } from 'valibot'

import actionManifest from '../../../shared/dsh-pet-actions.json'

import { dshPetManifestSchema } from '../../../shared/dsh-pet'
import { dshPetChanged, dshPetConfigure, dshPetGet, dshPetSelectClass } from '../../../shared/eventa/dsh-pet'
import { onAppBeforeQuit } from '../../libs/bootkit/lifecycle'
import { DshPetClassAssets } from './dsh-pet-class-assets'
import { DshPetLibrary } from './dsh-pet-library'
import { serveClassWebm } from './dsh-pet-webm'

/** The main process restores the last observed class and serves its animation files. */
export function setupDshPet(context: ReturnType<typeof createContext>['context']) {
  const classAssets = new DshPetClassAssets({ appPath: app.getAppPath(), resourcesPath: process.resourcesPath, executablePath: process.execPath }, parse(dshPetManifestSchema, actionManifest))
  const library = new DshPetLibrary(join(app.getPath('userData'), 'dsh-pet-packs'), token => classAssets.select(token))
  const contexts = new WeakMap<BrowserWindow, ReturnType<typeof createWindowContext>>()
  let publishedFingerprint: string | undefined
  function publish(state: DshPetLibraryState) {
    const fingerprint = JSON.stringify(state)
    if (publishedFingerprint === fingerprint)
      return state
    publishedFingerprint = fingerprint
    for (const window of BrowserWindow.getAllWindows()) {
      let target = contexts.get(window)
      if (!target) {
        target = createWindowContext(ipcMain, window, { onlySameWindow: true })
        contexts.set(window, target)
      }
      void target.context.emit(dshPetChanged, state).catch(() => {})
    }
    return state
  }
  const disposers = [
    defineInvokeHandler(context, dshPetGet, () => library.read()),
    defineInvokeHandler(context, dshPetConfigure, async request => publish(await library.configure(request))),
    defineInvokeHandler(context, dshPetSelectClass, async request => publish(await library.selectClass(request))),
  ]
  protocol.handle('dsh-pet', async (request) => {
    try {
      const url = new URL(request.url)
      if (url.host !== 'classes' || url.username || url.password || url.search || url.hash || !['GET', 'HEAD'].includes(request.method))
        return new Response('Not Found', { status: 404 })
      const [id, revision, ...parts] = url.pathname.slice(1).split('/')
      const file = parts.map(part => decodeURIComponent(part)).join('/')
      const media = await classAssets.resolveAsset(id, revision, file)
      return await serveClassWebm(media, request)
    }
    catch {
      return new Response('Not Found', { status: 404 })
    }
  })
  onAppBeforeQuit(() => {
    disposers.forEach(dispose => dispose())
    protocol.unhandle('dsh-pet')
  })
}
