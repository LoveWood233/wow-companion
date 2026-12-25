import type { createContext } from '@moeru/eventa/adapters/electron/main'

import type { BackupFile, BackupSelection } from '../../../shared/wow-backup'
import type { CaptureSettings, CompanionSettings, CompanionState, DemoRequest, GameVersion } from '../../../shared/wow-companion'
import type { MacroImportRequest } from '../../../shared/wow-macro-import'

import process from 'node:process'

import { join } from 'node:path'

import { defineInvokeHandler } from '@moeru/eventa'
import { errorMessageFrom } from '@moeru/std'
import { app } from 'electron'
import { maxLength, minLength, nullable, object, parse, pipe, string } from 'valibot'

import { wowAdventureChange, wowAdventureClaim, wowAdventureRead } from '../../../shared/eventa/wow-adventure'
import { wowAgreementChange, wowAgreementRead } from '../../../shared/eventa/wow-agreements'
import { wowCompanionDemo, wowCompanionGet, wowCompanionReconnect, wowCompanionSetAccountName, wowCompanionSetCapture, wowCompanionSetSettings } from '../../../shared/eventa/wow-companion'
import { wowItemStorageClear, wowItemStorageQuery } from '../../../shared/eventa/wow-companion-item-storage'
import { wowJournalCheckRecall, wowJournalGetComment, wowJournalGetRecall, wowJournalListCharacters, wowJournalMarkRecall, wowJournalReadPage, wowJournalSaveComment, wowJournalSetRecallEnabled, wowMemoryActivate, wowMemoryClaimNotice, wowMemoryClear, wowMemoryCleared, wowMemoryCollect, wowMemoryCollectEquipment, wowMemoryEdit, wowMemoryExpireGoals, wowMemoryForget, wowMemoryGet, wowMemoryGetCapacity, wowMemoryJournalCharacters, wowMemoryRemember, wowMemorySelectChat, wowMemorySetLimit, wowMemorySuppress } from '../../../shared/eventa/wow-companion-memory'
import { wowJournalSetAnnotation } from '../../../shared/eventa/wow-journal-annotation'
import { wowJournalClaimMilestone, wowJournalQuery, wowJournalResolve } from '../../../shared/eventa/wow-journal-question'
import { wowMacroImport } from '../../../shared/eventa/wow-macro-import'
import { wowSetupEnvironment } from '../../../shared/eventa/wow-setup'
import { captureSchema, defaultSettings, demoSchema, gameProfiles, gameVersionSchema, settingsSchema } from '../../../shared/wow-companion'
import { companionError } from '../../../shared/wow-companion-errors'
import { accountNameSchema } from '../../../shared/wow-companion-gold'
import { itemStorageQuerySchema } from '../../../shared/wow-companion-item-storage'
import { claimMemoryNoticeSchema, collectEquipmentMemorySchema, collectMemorySchema, editMemorySchema, expireSessionGoalsSchema, memoryEntryActionSchema, memoryScopeSchema, rememberMemorySchema, selectJournalChatSchema, setMemoryLimitSchema, suppressMemorySchema } from '../../../shared/wow-companion-memory'
import { macroImportSchema } from '../../../shared/wow-macro-import'
import { onAppBeforeQuit } from '../../libs/bootkit/lifecycle'
import { createConfig } from '../../libs/electron/persistence'
import { CompanionArchive } from './wow-companion-archive'
import { CompanionBridgeClient } from './wow-companion-client'
import { CompanionEquipmentComparisons } from './wow-companion-equipment-comparisons'
import { CompanionEquipmentHistory } from './wow-companion-equipment-history'
import { CompanionGoldLedger } from './wow-companion-gold'
import { CompanionItemStorage } from './wow-companion-item-storage'
import { CompanionLevelHistory } from './wow-companion-level-history'
import { CompanionLoadouts } from './wow-companion-loadouts'
import { CompanionMemoryRepository } from './wow-companion-memory'
import { CompanionBridgeRuntime } from './wow-companion-runtime'
import { CompanionSavedHistory } from './wow-companion-saved-history'
import { WindowsGameCapture } from './wow-screen-assist-windows'

const getSchema = object({ game: gameVersionSchema })
const settingsRequestSchema = object({ game: gameVersionSchema, settings: settingsSchema })
const captureRequestSchema = object({ game: gameVersionSchema, capture: captureSchema })
const demoRequestSchema = object({ game: gameVersionSchema, request: demoSchema })
const accountRequestSchema = object({ game: gameVersionSchema, request: accountNameSchema })
let importingMacro = false

/** Each profile owns one poller, lifecycle generation, settings, gold ledger, equipment history, and level history. */
class CompanionProfile {
  async snapshotForBackup(): Promise<BackupFile> {
    await Promise.all([this.gold.flush(), this.equipmentHistory.flush(), this.levelHistory.flush(), this.equipmentComparisons.flush(), this.equipmentLoadouts.flush()])
    return { id: `${this.game}-settings`, data: JSON.stringify(this.settings) }
  }

  private readonly config
  private settings: CompanionSettings
  private readonly client: CompanionBridgeClient
  private readonly archive: CompanionArchive
  private readonly savedHistory: CompanionSavedHistory
  private readonly runtime: CompanionBridgeRuntime
  readonly gold: CompanionGoldLedger
  private readonly equipmentHistory: CompanionEquipmentHistory
  private readonly levelHistory: CompanionLevelHistory
  private readonly equipmentComparisons: CompanionEquipmentComparisons
  private readonly equipmentLoadouts: CompanionLoadouts
  private stopped = false
  private generation = 0
  private connectionError: string | null = null
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(private readonly game: GameVersion, private readonly memories: CompanionMemoryRepository, private readonly items: CompanionItemStorage) {
    const profile = gameProfiles[game]
    const defaults = { ...defaultSettings, enabled: game === 'retail' }
    this.config = createConfig(profile.settingsNamespace, 'v1.json', settingsSchema, { default: defaults, autoHeal: true })
    this.config.setup()
    this.settings = this.config.get() ?? defaults
    this.client = new CompanionBridgeClient(undefined, game)
    this.runtime = new CompanionBridgeRuntime({
      appPath: app.getAppPath(),
      resourcesPath: process.resourcesPath,
      userDataPath: app.getPath('userData'),
      platform: process.platform,
      game,
    })
    this.gold = new CompanionGoldLedger(join(app.getPath('userData'), profile.goldFile))
    this.equipmentHistory = new CompanionEquipmentHistory(join(app.getPath('userData'), profile.historyFile))
    this.levelHistory = new CompanionLevelHistory(join(app.getPath('userData'), profile.levelsFile))
    this.equipmentComparisons = new CompanionEquipmentComparisons(join(app.getPath('userData'), profile.comparisonsFile))
    this.equipmentLoadouts = new CompanionLoadouts(join(app.getPath('userData'), profile.loadoutsFile))
    this.archive = new CompanionArchive(join(app.getPath('userData'), `wow-companion-${game}-archive-v1.json`), game)
    this.savedHistory = new CompanionSavedHistory(app.getPath('userData'), game)
  }

  read(): CompanionState {
    const state = this.client.read()
    return {
      game: this.game,
      settings: structuredClone(this.settings),
      ...state,
      error: this.settings.enabled ? this.connectionError ?? this.runtime.read().error ?? state.error : null,
      gold: this.gold.read(),
      equipmentHistory: this.equipmentHistory.read(),
      levelHistory: this.levelHistory.read(),
      equipmentComparisons: this.equipmentComparisons.read(),
      equipmentLoadouts: this.equipmentLoadouts.read(),
      itemStorage: this.items.read(this.game),
      affinityMilestone: this.memories.pendingMilestone(this.game),
    }
  }

  start() {
    void this.poll()
  }

  async journalCharacterNames() {
    await this.levelHistory.load()
    return this.levelHistory.characterNames().map(({ account, guid, name, realm, lastSeen }) => ({
      character: { game: this.game, account, guid },
      name,
      realm,
      updatedAt: lastSeen,
    }))
  }

  inspectEnvironment() {
    return this.runtime.inspectEnvironment()
  }

  async importMacro(request: MacroImportRequest) {
    if (importingMacro || !this.settings.enabled || this.stopped)
      return { ok: false, code: 'busy-or-disabled' }
    importingMacro = true
    try {
      const platform = new WindowsGameCapture()
      const windows = (await platform.discover()).filter(window => window.game === this.game)
      if (windows.length !== 1)
        return { ok: false, code: 'game-window-ambiguous-or-missing' }
      const window = windows[0]!
      await platform.verify(window, this.game)
      if (!this.settings.enabled || this.stopped)
        return { ok: false, code: 'disabled' }
      await this.runtime.ensureReady()
      if (!this.settings.enabled || this.stopped)
        return { ok: false, code: 'disabled' }
      return await this.runtime.runMacroImport(request, window)
    }
    catch {
      return { ok: false, code: 'desktop-import-failed' }
    }
    finally {
      importingMacro = false
    }
  }

  async setSettings(next: CompanionSettings) {
    const connectionChanged = next.enabled !== this.settings.enabled
    if (connectionChanged) {
      this.generation++
      this.connectionError = null
      this.client.invalidate()
    }
    this.settings = next
    this.config.update(next)
    if (connectionChanged)
      await this.levelHistory.observe(null)
    if (!next.enabled)
      await this.runtime.stop()
    return this.read()
  }

  async setCapture(capture: CaptureSettings) {
    await this.ensureConnected()
    await this.client.update('/api/config', capture)
    return this.read()
  }

  async reconnect() {
    await this.ensureConnected()
    await this.client.update('/api/reconnect', {})
    return this.read()
  }

  async demo(request: DemoRequest) {
    await this.ensureConnected()
    await this.client.update('/api/demo', {
      enabled: request.enabled,
      ...(request.action === 'none' ? {} : { action: request.action }),
    })
    return this.read()
  }

  async dispose() {
    this.stopped = true
    this.generation++
    this.client.dispose()
    clearTimeout(this.timer)
    await Promise.all([this.gold.flush(), this.equipmentHistory.flush(), this.levelHistory.flush(), this.equipmentComparisons.flush(), this.equipmentLoadouts.flush(), this.runtime.dispose()])
    await this.archive.flush()
  }

  private async ensureConnected() {
    const generation = this.generation
    if (!this.settings.enabled || this.stopped)
      throw new Error(companionError('connection-disabled'))
    await this.runtime.ensureReady()
    if (!this.settings.enabled || this.stopped || generation !== this.generation)
      throw new Error(companionError('connection-changed'))
  }

  private async poll() {
    await Promise.all([this.gold.load(), this.equipmentHistory.load(), this.levelHistory.load(), this.equipmentComparisons.load(), this.equipmentLoadouts.load(), this.items.load()])
    await this.savedHistory.refresh()
    const generation = this.generation
    if (this.settings.enabled && !this.stopped) {
      try {
        await this.runtime.ensureReady()
        // Disabling or quitting can finish while this profile starts its helper.
        if (!this.stopped && this.settings.enabled && generation === this.generation) {
          this.connectionError = null
          await this.client.refresh()
        }
      }
      catch (error) {
        if (!this.stopped && this.settings.enabled && generation === this.generation) {
          this.connectionError = errorMessageFrom(error) ?? companionError('bridge-unavailable')
          this.client.invalidate()
        }
      }
    }
    if (!this.stopped) {
      const state = this.client.read()
      const bridge = this.settings.enabled && !this.connectionError ? state.bridge : null
      const error = this.connectionError ?? state.error
      await Promise.all([this.gold.observe(bridge, error), this.equipmentHistory.observe(bridge, error), this.levelHistory.observe(bridge, error), this.equipmentComparisons.observe(bridge, error), this.equipmentLoadouts.observe(bridge, error)])
      await this.memories.observe({ game: this.game, bridge, error, levels: this.levelHistory.read() })
      if (bridge && !error && bridge.status === 'live' && bridge.source === 'screen'
        && bridge.snapshot?.online && !bridge.config.paused && bridge.itemStorageRevision !== undefined) {
        this.items.reportTransferError(this.game, bridge.itemStorageError ?? null)
        try {
          for (let pageIndex = 0; pageIndex < 4; pageIndex++) {
            const after = this.items.after(this.game, bridge.instanceId)
            if (after >= bridge.itemStorageRevision)
              break
            const page = await this.client.readItemStorage(after)
            if (this.stopped || !this.settings.enabled || generation !== this.generation)
              break
            await this.items.observe(this.game, bridge, page)
            if (!page.hasMore || this.items.after(this.game, bridge.instanceId) <= after)
              break
          }
        }
        catch (cause) {
          if (!this.stopped && generation === this.generation)
            this.items.reportTransferError(this.game, errorMessageFrom(cause) ?? 'Item storage transfer unavailable')
        }
      }
      await this.archive.observe(this.read(), false, this.savedHistory.read())
      if (!this.stopped)
        this.timer = setTimeout(() => this.poll(), 250)
    }
  }
}

/**
 * Keeps both game profiles active outside settings pages.
 * IPC validates the game key before it selects a fixed profile. Requests cannot select files, executables, or network addresses.
 */
export function setupWowCompanion(context: ReturnType<typeof createContext>['context']) {
  const memories = new CompanionMemoryRepository(join(app.getPath('userData'), 'wow-companion-memory-v1.json'))
  const items = new CompanionItemStorage(join(app.getPath('userData'), 'wow-companion-items.sqlite'))
  const profiles = {
    retail: new CompanionProfile('retail', memories, items),
    forever: new CompanionProfile('forever', memories, items),
  }
  const disposers = [
    defineInvokeHandler(context, wowJournalQuery, input => memories.searchJournal(input)),
    defineInvokeHandler(context, wowJournalResolve, input => memories.journalAnchor(input)),
    defineInvokeHandler(context, wowJournalClaimMilestone, input => memories.claimMilestone(input)),
    defineInvokeHandler(context, wowItemStorageClear, async () => {
      await items.clear()
    }),
    defineInvokeHandler(context, wowItemStorageQuery, async (input) => {
      const request = parse(itemStorageQuerySchema, input)
      await items.load()
      return items.query(request)
    }),
    defineInvokeHandler(context, wowMemoryGet, async (input) => {
      const scope = parse(memoryScopeSchema, input)
      await memories.load()
      return memories.read(scope)
    }),
    defineInvokeHandler(context, wowMemorySetLimit, async (input) => {
      const request = parse(setMemoryLimitSchema, input)
      await memories.setLimit(request)
      return memories.read({ personaId: request.personaId })
    }),
    defineInvokeHandler(context, wowMemoryGetCapacity, async (input) => {
      const scope = parse(memoryScopeSchema, input)
      await memories.load()
      return memories.readCapacity(scope)
    }),
    defineInvokeHandler(context, wowAdventureRead, input => memories.readAdventure(input)),
    defineInvokeHandler(context, wowAdventureChange, input => memories.changeAdventure(input)),
    defineInvokeHandler(context, wowAdventureClaim, input => memories.claimAdventure(input)),
    defineInvokeHandler(context, wowAgreementRead, input => memories.readAgreements(input)),
    defineInvokeHandler(context, wowAgreementChange, input => memories.changeAgreement(input)),
    defineInvokeHandler(context, wowMemoryJournalCharacters, () => memories.journalCharacters()),
    defineInvokeHandler(context, wowJournalListCharacters, async () => {
      const [retail, forever] = await Promise.all([profiles.retail.journalCharacterNames(), profiles.forever.journalCharacterNames(), memories.load()])
      return memories.listJournalCharacters([...retail, ...forever])
    }),
    defineInvokeHandler(context, wowJournalReadPage, async (input) => {
      await memories.load()
      return memories.readJournal(input)
    }),
    defineInvokeHandler(context, wowJournalGetComment, async (input) => {
      await memories.load()
      return memories.getJournalComment(input)
    }),
    defineInvokeHandler(context, wowJournalSaveComment, input => memories.saveJournalComment(input)),
    defineInvokeHandler(context, wowJournalSetAnnotation, input => memories.setJournalAnnotation(input)),
    defineInvokeHandler(context, wowJournalGetRecall, input => memories.getJournalRecall(input)),
    defineInvokeHandler(context, wowJournalCheckRecall, input => memories.checkJournalRecall(input)),
    defineInvokeHandler(context, wowJournalMarkRecall, input => memories.markJournalRecall(input)),
    defineInvokeHandler(context, wowJournalSetRecallEnabled, input => memories.setJournalRecallEnabled(input)),
    defineInvokeHandler(context, wowMemorySelectChat, input => memories.selectChat(parse(selectJournalChatSchema, input))),
    defineInvokeHandler(context, wowMemoryClaimNotice, input => memories.claimNotice(parse(claimMemoryNoticeSchema, input))),
    defineInvokeHandler(context, wowMemoryActivate, input => memories.setActivePersona(parse(object({ personaId: nullable(pipe(string(), minLength(1), maxLength(160))) }), input).personaId)),
    defineInvokeHandler(context, wowMemoryRemember, async (input) => {
      const request = parse(rememberMemorySchema, input)
      if (!await memories.remember(request))
        throw new Error('memory-entry-unavailable')
      return memories.read({ personaId: request.personaId, ...(request.character ? { character: request.character } : {}) })
    }),
    defineInvokeHandler(context, wowMemoryEdit, async (input) => {
      const request = parse(editMemorySchema, input)
      if (!await memories.edit(request))
        throw new Error('memory-entry-unavailable')
      return memories.read({ personaId: request.personaId })
    }),
    defineInvokeHandler(context, wowMemoryCollect, async (input) => {
      const request = parse(collectMemorySchema, input)
      if (!await memories.collect(request))
        throw new Error('memory-entry-unavailable')
      return memories.read({ personaId: request.personaId })
    }),
    defineInvokeHandler(context, wowMemoryCollectEquipment, async (input) => {
      const request = parse(collectEquipmentMemorySchema, input)
      const verified = profiles[request.character.game].read().equipmentHistory.entries.find(entry => entry.account === request.character.account
        && entry.record.guid === request.character.guid && entry.record.session === request.record.session && entry.record.id === request.record.id)
      if (!verified)
        throw new Error('memory-equipment-unavailable')
      if (!await memories.collectEquipment({ ...request, record: verified.record, characterName: verified.name }))
        throw new Error('memory-entry-unavailable')
      return memories.read({ personaId: request.personaId })
    }),
    defineInvokeHandler(context, wowMemorySuppress, async (input) => {
      const request = parse(suppressMemorySchema, input)
      if (!await memories.suppress(request))
        throw new Error('memory-entry-unavailable')
      return memories.read({ personaId: request.personaId })
    }),
    defineInvokeHandler(context, wowMemoryForget, async (input) => {
      const request = parse(memoryEntryActionSchema, input)
      if (!await memories.forget(request))
        throw new Error('memory-entry-unavailable')
      return memories.read({ personaId: request.personaId })
    }),
    defineInvokeHandler(context, wowMemoryExpireGoals, async (input) => {
      const request = parse(expireSessionGoalsSchema, input)
      await memories.expireSessionGoals(request)
      return memories.read({ personaId: request.personaId, ...(request.character ? { character: request.character } : {}) })
    }),
    defineInvokeHandler(context, wowMemoryClear, async () => {
      await memories.clear()
      context.emit(wowMemoryCleared, undefined)
    }),
    defineInvokeHandler(context, wowSetupEnvironment, input => profiles[parse(getSchema, input).game].inspectEnvironment()),
    defineInvokeHandler(context, wowMacroImport, (input) => {
      const request = parse(macroImportSchema, input)
      return profiles[request.game].importMacro(request)
    }),
    defineInvokeHandler(context, wowCompanionGet, (input) => {
      const { game } = parse(getSchema, input)
      return profiles[game].read()
    }),
    defineInvokeHandler(context, wowCompanionReconnect, async (input) => {
      const { game } = parse(getSchema, input)
      return profiles[game].reconnect()
    }),
    defineInvokeHandler(context, wowCompanionSetAccountName, async (input) => {
      const { game, request } = parse(accountRequestSchema, input)
      await profiles[game].gold.setAccountName(request)
      return profiles[game].read()
    }),
    defineInvokeHandler(context, wowCompanionSetSettings, async (input) => {
      const { game, settings } = parse(settingsRequestSchema, input)
      return profiles[game].setSettings(settings)
    }),
    defineInvokeHandler(context, wowCompanionSetCapture, async (input) => {
      const { game, capture } = parse(captureRequestSchema, input)
      return profiles[game].setCapture(capture)
    }),
    defineInvokeHandler(context, wowCompanionDemo, async (input) => {
      const { game, request } = parse(demoRequestSchema, input)
      return profiles[game].demo(request)
    }),
  ]

  Object.values(profiles).forEach(profile => profile.start())
  onAppBeforeQuit(async () => {
    disposers.forEach(dispose => dispose())
    await Promise.all(Object.values(profiles).map(profile => profile.dispose()))
    await memories.flush()
    await items.close()
  })
  return { snapshotForBackup: async (selection: BackupSelection): Promise<BackupFile[]> => [
    ...await Promise.all(Object.values(profiles).map(profile => profile.snapshotForBackup())),
    ...(selection.settings ? [{ id: 'companion-memories' as const, data: await memories.serializeBackup() }] : []),
    ...(selection.history ? [{ id: 'item-storage' as const, data: await items.serializeBackup() }] : []),
  ] }
}
