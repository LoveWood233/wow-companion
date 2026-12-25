import type { AdventureChange } from '../../../shared/wow-adventure'
import type { AgreementCommand, AgreementResult } from '../../../shared/wow-agreements'
import type { BridgeStatus, Snapshot } from '../../../shared/wow-companion'
import type { JournalObservation } from '../../../shared/wow-companion-journal'
import type { JournalCommentRequest, JournalPageRequest, JournalReaderCharacter, JournalSaveComment } from '../../../shared/wow-companion-journal-reader'
import type { JournalRecallScope, JournalRecallSetting, JournalRecallTicket } from '../../../shared/wow-companion-journal-recall'
import type { AffinityLevel, CharacterAffinity, CharacterAffinityArchive, ClaimMemoryNotice, CollectEquipmentMemory, CollectMemory, CompanionMemoryArchive, CompanionMemoryEntry, CompanionMemoryState, EditMemory, ExpireSessionGoals, JournalAnnotation, JournalAnnotationChange, MemoryCapacity, MemoryCharacter, MemoryEntryAction, MemoryObservation, MemoryScope, MilestoneNotice, RememberMemory, SelectJournalChat, SetMemoryLimit, SuppressMemory } from '../../../shared/wow-companion-memory'
import type { JournalQuery } from '../../../shared/wow-journal-question'
import type { JournalRecallScene } from './wow-journal-recall'

import { createHash, randomUUID } from 'node:crypto'
import { mkdir, open, readFile, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'

import { errorMessageFrom } from '@moeru/std'
import { parse, safeParse } from 'valibot'

import { adventureActionSchema } from '../../../shared/wow-adventure'
import { agreementCommandSchema } from '../../../shared/wow-agreements'
import { snapshotSchema } from '../../../shared/wow-companion'
import { matchingArchiveRecord } from '../../../shared/wow-companion-character-archive'
import { moneyIdSchema } from '../../../shared/wow-companion-gold'
import { journalCommentRequestSchema, journalPageRequestSchema, journalSaveCommentSchema } from '../../../shared/wow-companion-journal-reader'
import { journalRecallScopeSchema, journalRecallSettingSchema, journalRecallTicketSchema } from '../../../shared/wow-companion-journal-recall'
import { affinityRequirement, claimMemoryNoticeSchema, collectEquipmentMemorySchema, collectMemorySchema, companionMemoryArchiveSchema, companionMemoryEntrySchema, editMemorySchema, emptyJournalAnnotation, expireSessionGoalsSchema, journalAnnotationChangeSchema, memoryCapacityDefaults, memoryCharacterSchema, memoryEntryActionSchema, memoryScopeSchema, milestoneNoticeSchema, rememberMemorySchema, selectJournalChatSchema, setMemoryLimitSchema, suppressMemorySchema } from '../../../shared/wow-companion-memory'
import { journalQuerySchema, journalReferenceSchema } from '../../../shared/wow-journal-question'
import { changeAdventure, claimAdventure, observeAdventure, readAdventure } from './wow-adventure'
import { agreementView, changeAgreement, observeAgreements } from './wow-agreements'
import { queryJournal, resolveJournalAnchor } from './wow-journal-question'
import { journalEntryRevision, localDay, readJournalPage } from './wow-journal-reader'
import { chooseJournalRecall, observeRecallScene, recallBlockedByCard, supportsJournalRecall } from './wow-journal-recall'

type JournalNode = CharacterAffinityArchive['nodes'][number]
type Witness = Omit<JournalNode, 'stage'> & { name: string, characterLevel: number }

function initialAffinity(character: MemoryCharacter): CharacterAffinity {
  return { character, level: 1, interactions: 0, characterLevel: 0, updatedAt: 0 }
}

function hash(parts: readonly unknown[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

function outingWitness(character: MemoryCharacter, name: string, entry: JournalObservation): Witness {
  const common = { name, occurredAt: entry.at * 1000, characterLevel: entry.level }
  const updatedAt = entry.updatedAt * 1000
  if (entry.kind === 'outdoor-death') {
    return {
      ...common,
      sourceId: hash([entry.kind, character, entry.day, entry.map]),
      fact: { kind: entry.kind, map: entry.map, zone: entry.zone, day: entry.day, deaths: entry.deaths, updatedAt },
    }
  }
  return {
    ...common,
    sourceId: hash([entry.kind, character, entry.instanceType, entry.instanceID, ...(entry.instanceType === 'raid' ? [entry.id] : [])]),
    fact: { kind: entry.kind, runId: entry.id, instanceID: entry.instanceID, instanceType: entry.instanceType, difficultyID: entry.difficultyID, zone: entry.zone, deaths: entry.deaths, completed: entry.completed, equipment: entry.equipment, updatedAt },
  }
}

function sameCharacter(left: MemoryCharacter, right: MemoryCharacter) {
  return left.game === right.game && left.account === right.account && left.guid === right.guid
}

/**
 * One main-process owner serializes mutations and atomically saves facts, journal nodes, promotions, and deletion receipts.
 * Device cursors are global. Only the active companion receives new witnessed facts, never copies of past device history.
 * Corrupt storage blocks writes. Cursor-only checkpoints save periodically, while owner edits and memories save immediately.
 */
export class CompanionMemoryRepository {
  static validateBackup(value: unknown) { return parse(companionMemoryArchiveSchema, value) }

  private archive: CompanionMemoryArchive = { version: 1, entries: [], relationships: [], cursors: [], seenSources: [], forgottenSources: [], rewards: [] }
  private activePersona: string | null = null
  private storageError: string | null = null
  private blocked = false
  private dirty = false
  private loading: Promise<void> | undefined
  private queue: Promise<void> = Promise.resolve()
  private lastSavedAt = 0
  private mutationEpoch = 0
  private recallPolicyEpoch = 0
  private readonly observedCharacters = new Set<string>()
  private readonly recallScenes = new Map<MemoryCharacter['game'], JournalRecallScene>()
  // Final pre-display checks issue short-lived delivery proofs. A scene change does not undo already displayed text.
  private readonly recallProofs = new Map<string, { ticket: string, expiresAt: number, scene: string, loginId: string, row: CharacterAffinityArchive, deliveredAt?: number }>()
  private readonly adventureSources = new Map<MemoryCharacter['game'], BridgeStatus>()
  private readonly online = new Map<MemoryCharacter['game'], { character: MemoryCharacter, name: string, realm: string, seenAt: number, level: number, map: number, zone: string }>()

  constructor(private readonly filePath: string) {}

  /** Loads once. Call before exposing a management snapshot or starting device observations. */
  load() {
    this.loading ??= this.loadFile()
    return this.loading
  }

  /** Changes runtime ownership only. Selecting a card does not replay device history or award growth. */
  setActivePersona(personaId: string | null) {
    return this.enqueue(async () => {
      await this.load()
      if (this.activePersona !== personaId)
        this.recallScenes.clear()
      this.activePersona = personaId === null ? null : parse(memoryScopeSchema, { personaId }).personaId
    })
  }

  /** Returns only the bound card and optional character, including management flags for hidden and expired entries. */
  read(input: MemoryScope): CompanionMemoryState {
    const scope = parse(memoryScopeSchema, input)
    const entries = this.archive.entries.filter(entry => entry.personaId === scope.personaId
      && (!scope.character || entry.character === null || sameCharacter(entry.character, scope.character)))
    const relationship = scope.character ? this.readAffinity(scope.character) : null
    const now = Date.now()
    const completedAgreements = relationship && this.archive.affinities?.find(row => sameCharacter(row.character, relationship.character))?.agreements?.flatMap(row =>
      row.status === 'completed' && row.target && row.mapId && row.updatedAt <= now && now - row.updatedAt < 86_400_000
        ? [{ id: row.id, title: row.title, target: row.target, mapId: row.mapId, at: row.updatedAt }]
        : [])
    return { personaId: scope.personaId, entries: structuredClone(entries).map(entry => entry.expiresAt !== null && entry.expiresAt <= now ? { ...entry, expired: true } : entry), relationship, storageError: this.storageError, capacity: this.capacity(scope.personaId), ...(completedAgreements?.length ? { completedAgreements } : {}) }
  }

  /** Polling admission status never serializes remembered text or complete equipment records. */
  readCapacity(input: Pick<MemoryScope, 'personaId'>): MemoryCapacity {
    return this.capacity(parse(memoryScopeSchema, input).personaId)
  }

  journalCharacters() {
    const now = Date.now()
    return [...this.online.values()].filter(owner => Math.abs(now - owner.seenAt) <= 5000).map(({ character, name, realm }) => ({ character: { ...character }, name, realm }))
  }

  /** Current names survive offline browsing. Existing level archives supply labels for older journals. */
  listJournalCharacters(known: Omit<JournalReaderCharacter, 'online'>[] = []): JournalReaderCharacter[] {
    if (this.blocked)
      throw new Error('memory-storage-blocked')
    const online = this.journalCharacters()
    return (this.archive.affinities ?? []).map((row) => {
      const live = online.find(item => sameCharacter(item.character, row.character))
      const history = known.find(item => sameCharacter(item.character, row.character))
      const name = live?.name || row.profile?.name || history?.name || this.archive.entries.findLast(item =>
        item.characterName && item.character && sameCharacter(item.character, row.character))?.characterName || ''
      return {
        character: { ...row.character },
        name,
        realm: live?.realm || row.profile?.realm || history?.realm || '',
        online: !!live,
        updatedAt: Math.max(row.updatedAt, history?.updatedAt ?? 0),
      }
    }).sort((a, b) => Number(b.online) - Number(a.online) || b.updatedAt - a.updatedAt || a.name.localeCompare(b.name))
  }

  private adventureSource(character: MemoryCharacter, now: number) {
    const active = this.online.get(character.game)
    if (active && sameCharacter(active.character, character) && Math.abs(now - active.seenAt) <= 5000)
      return this.adventureSources.get(character.game)
  }

  readAdventure(input: MemoryCharacter) {
    const character = parse(memoryCharacterSchema, input)
    return this.enqueue(async () => {
      await this.load()
      const row = this.archive.affinities?.find(item => sameCharacter(item.character, character))
      if (this.blocked || !row)
        throw new Error('adventure-unavailable')
      const now = Date.now()
      return structuredClone(readAdventure(row, this.adventureSource(character, now), now))
    })
  }

  changeAdventure(input: AdventureChange) {
    const character = parse(memoryCharacterSchema, input.character)
    const action = parse(adventureActionSchema, input.action)
    return this.mutate(() => {
      const row = this.archive.affinities?.find(item => sameCharacter(item.character, character))
      if (!row)
        throw new Error('missing-character')
      changeAdventure(row, action, Date.now())
      this.dirty = true
    })
  }

  claimAdventure(input: { character: MemoryCharacter, login: string }) {
    const character = parse(memoryCharacterSchema, input.character)
    const login = parse(moneyIdSchema, input.login)
    return this.enqueue(async () => {
      await this.load()
      const now = Date.now()
      const row = this.archive.affinities?.find(item => sameCharacter(item.character, character))
      const source = this.adventureSource(character, now)
      if (this.blocked || !row || !source)
        return null
      const notice = claimAdventure(row, source, login, now)
      if (notice) {
        this.dirty = true
        await this.save(true)
      }
      return structuredClone(notice)
    })
  }

  readAgreements(input: MemoryCharacter) {
    const character = parse(memoryCharacterSchema, input)
    return this.enqueue(async () => {
      await this.load()
      if (this.blocked)
        throw new Error('memory-storage-blocked')
      const now = Date.now()
      const source = this.adventureSource(character, now)
      const rows = this.archive.affinities?.find(item => sameCharacter(item.character, character))?.agreements ?? []
      return structuredClone(rows.map(row => agreementView(row, source, now)))
    })
  }

  changeAgreement(input: { character: MemoryCharacter, command: AgreementCommand }) {
    const character = parse(memoryCharacterSchema, input.character)
    const command = parse(agreementCommandSchema, input.command)
    return this.mutate((): AgreementResult => {
      const row = this.archive.affinities?.find(item => sameCharacter(item.character, character))
      if (!row)
        return 'missing'
      const now = Date.now()
      const source = this.adventureSource(character, now)
      const current = source?.snapshot
      const known = row.nodes.flatMap(({ fact }) => fact.kind === 'location' ? [{ map: fact.map, zone: fact.zone }] : [])
      if (current?.map && current.zone)
        known.push(current)
      const result = changeAgreement(row.agreements ??= [], command, known, source, now)
      if (result === 'saved')
        this.dirty = true
      return result
    })
  }

  readJournal(input: JournalPageRequest) {
    if (this.blocked)
      throw new Error('memory-storage-blocked')
    const request = parse(journalPageRequestSchema, input)
    const row = this.archive.affinities?.find(item => sameCharacter(item.character, request.character))
    const page = readJournalPage(row, row ? this.readAffinity(request.character) : null, request)
    for (const entry of page.rows) {
      if (supportsJournalRecall(entry.fact) && !recallBlockedByCard(this.archive, this.activePersona, entry.id))
        entry.recallEnabled = row?.recalls?.find(item => item.id === entry.id)?.enabled ?? true
    }
    return page
  }

  pendingMilestone(game: MemoryCharacter['game']): MilestoneNotice | undefined {
    const live = this.online.get(game)
    const scene = this.recallScenes.get(game)
    if (this.blocked || this.storageError || !live || !scene?.login || scene.characterKey !== hash([live.character]) || Math.abs(Date.now() - live.seenAt) > 5000)
      return
    const row = this.archive.affinities?.find(item => sameCharacter(item.character, live.character))
    const promotion = row?.promotions.find(item => item.loginId === scene.login && !item.acknowledged)
    if (promotion)
      return { character: { ...live.character }, loginId: scene.login, level: promotion.level, occurredAt: promotion.occurredAt }
  }

  claimMilestone(input: MilestoneNotice) {
    const request = parse(milestoneNoticeSchema, input)
    return this.mutate(() => {
      const pending = this.pendingMilestone(request.character.game)
      if (!pending || !sameCharacter(request.character, pending.character) || request.loginId !== pending.loginId || request.occurredAt !== pending.occurredAt || request.level !== pending.level)
        return false
      const row = this.archive.affinities!.find(item => sameCharacter(item.character, request.character))!
      row.promotions.find(item => item.level === request.level)!.acknowledged = true
      this.dirty = true
      return true
    })
  }

  async searchJournal(input: JournalQuery) {
    await this.load()
    if (this.blocked)
      throw new Error('memory-storage-blocked')
    const query = parse(journalQuerySchema, input)
    const row = this.archive.affinities?.find(item => sameCharacter(item.character, query.character))
    return row ? queryJournal(row, query) : []
  }

  async journalAnchor(reference: string) {
    await this.load()
    if (this.blocked)
      throw new Error('memory-storage-blocked')
    return resolveJournalAnchor(this.archive.affinities ?? [], parse(journalReferenceSchema, reference))
  }

  setJournalAnnotation(input: JournalAnnotationChange) {
    const { character, id, revision, expected, value } = parse(journalAnnotationChangeSchema, input)
    return this.mutate(() => {
      const row = this.archive.affinities?.find(item => sameCharacter(item.character, character))
      if (!row || journalEntryRevision(row, id) !== revision)
        return false
      const node = row.nodes.find(item => item.sourceId === id)
      if (value.allowNoteRecall && (!value.note || (node && !supportsJournalRecall(node.fact))))
        return false
      const prior = row.annotations?.find(item => item.id === id) ?? emptyJournalAnnotation
      const matches = (other: JournalAnnotation) => prior.note === other.note && prior.favorite === other.favorite && prior.allowNoteRecall === other.allowNoteRecall
      if (matches(value))
        return true
      if (!matches(expected) || (value.allowNoteRecall && prior.note !== value.note))
        return false
      row.annotations = row.annotations?.filter(item => item.id !== id) ?? []
      if (value.note || value.favorite)
        row.annotations.push({ id, ...value })
      this.dirty = true
      return true
    })
  }

  /** Applies one character-wide choice without changing journal content, comments or earned interactions. */
  setJournalRecallEnabled(input: JournalRecallSetting) {
    const request = parse(journalRecallSettingSchema, input)
    return this.mutate(() => {
      const row = this.archive.affinities?.find(item => sameCharacter(item.character, request.character))
      if (!row || journalEntryRevision(row, request.id) !== request.revision
        || row.nodes.some(item => item.sourceId === request.id && !supportsJournalRecall(item.fact))
        || recallBlockedByCard(this.archive, this.activePersona, request.id)) {
        return false
      }
      const existing = row.recalls?.find(item => item.id === request.id)
      if ((existing?.enabled ?? true) === request.enabled)
        return true
      if (existing)
        existing.enabled = request.enabled
      else (row.recalls ??= []).push({ id: request.id, enabled: request.enabled })
      this.recallPolicyEpoch++
      this.dirty = true
      return true
    })
  }

  private recallCandidate(scope: JournalRecallScope, id?: string) {
    const scene = this.recallScenes.get(scope.character.game)
    const now = Date.now()
    if (this.blocked || this.storageError || scope.personaId !== this.activePersona || !this.online.has(scope.character.game) || !scene?.available || Math.abs(now - scene.seenAt) > 5000
      || scene.characterKey !== hash([scope.character]) || scope.session !== scene.session || scope.map !== scene.map
      || scope.instanceType !== scene.instanceType || scope.instanceID !== scene.instanceID) {
      return null
    }
    const row = this.archive.affinities?.find(item => sameCharacter(item.character, scope.character))
    return row && chooseJournalRecall(row, this.archive, scope, scene, now, this.recallPolicyEpoch, id)
  }

  getJournalRecall(input: JournalRecallScope) {
    const scope = parse(journalRecallScopeSchema, input)
    return this.enqueue(async () => {
      await this.load()
      const recall = this.recallCandidate(scope)?.recall
      if (!recall)
        return null
      const row = this.archive.affinities!.find(item => sameCharacter(item.character, scope.character))!
      const original = queryJournal(row, { character: scope.character, id: recall.id })[0]
      return original ? { ...recall, source: { reference: original.reference, day: original.day } } : null
    })
  }

  checkJournalRecall(input: JournalRecallTicket) {
    const ticket = parse(journalRecallTicketSchema, input)
    return this.enqueue(async () => {
      await this.load()
      const candidate = this.recallCandidate(ticket, ticket.id)
      const now = Date.now()
      for (const [token, proof] of this.recallProofs) {
        if (proof.expiresAt <= now)
          this.recallProofs.delete(token)
      }
      if (!candidate || candidate.recall.token !== ticket.token)
        return false
      const row = this.archive.affinities!.find(item => sameCharacter(item.character, ticket.character))!
      this.recallProofs.set(ticket.token, { ticket: hash([ticket]), row, scene: candidate.scene, loginId: candidate.loginId, expiresAt: now + 120_000 })
      return true
    })
  }

  /** Only a displayed line consumes a topic. The archive atomically saves the cooldown across companion cards and process restarts. */
  markJournalRecall(input: JournalRecallTicket) {
    const ticket = parse(journalRecallTicketSchema, input)
    return this.mutate(() => {
      const proof = this.recallProofs.get(ticket.token)
      const now = Date.now()
      if (!proof || proof.ticket !== hash([ticket]) || proof.expiresAt < now || !this.archive.affinities?.includes(proof.row))
        return false
      // A failed atomic rename retained the in-memory write and the proof. mutate() retries that exact write on a second ACK.
      if (proof.deliveredAt !== undefined)
        return true
      const choices = proof.row.recalls ??= []
      if (choices.some(choice => choice.receipt?.loginId === proof.loginId))
        return false
      const existing = choices.find(item => item.id === ticket.id)
      if (existing?.receipt && now - existing.receipt.at < 7 * 24 * 60 * 60 * 1000)
        return false
      const receipt = { at: now, scene: proof.scene, loginId: proof.loginId }
      proof.deliveredAt = now
      if (existing)
        existing.receipt = receipt
      else choices.push({ id: ticket.id, enabled: true, receipt })
      this.dirty = true
      return true
    }).then((accepted) => {
      if (accepted)
        this.recallProofs.delete(ticket.token)
      return accepted
    })
  }

  getJournalComment(input: JournalCommentRequest) {
    if (this.blocked)
      throw new Error('memory-storage-blocked')
    const key = parse(journalCommentRequestSchema, input)
    const row = this.archive.affinities?.find(item => sameCharacter(item.character, key.character))
    if (!row || journalEntryRevision(row, key.id) !== key.revision)
      return null
    return row.comments?.find(item => item.id === key.id && item.revision === key.revision
      && item.locale === key.locale && item.personaKey === key.personaKey)?.text ?? null
  }

  saveJournalComment(input: JournalSaveComment) {
    const { character, ...comment } = parse(journalSaveCommentSchema, input)
    return this.mutate(() => {
      const row = this.archive.affinities?.find(item => sameCharacter(item.character, character))
      if (!row || journalEntryRevision(row, comment.id) !== comment.revision)
        return null
      const comments = row.comments ??= []
      const existing = comments.find(item => item.id === comment.id && item.locale === comment.locale && item.personaKey === comment.personaKey)
      if (existing?.revision === comment.revision)
        return existing.text
      if (existing)
        Object.assign(existing, comment)
      else comments.push(comment)
      this.dirty = true
      return comment.text
    })
  }

  /** Only an explicit selection from the desktop may save text. One exchange belongs to one game character. */
  selectChat(input: SelectJournalChat) {
    const request = parse(selectJournalChatSchema, input)
    return this.mutate(() => {
      const now = Date.now()
      const owner = this.online.get(request.character.game)
      if (!owner || !this.activePersona || !sameCharacter(owner.character, request.character) || Math.abs(now - owner.seenAt) > 5000)
        throw new Error('memory-game-login-required')
      const sourceId = hash(['selected-chat', request.chatSessionId, request.messageId])
      if (this.archive.seenSources.includes(sourceId)) {
        const row = this.archive.affinities?.find(row => row.nodes.some(node => node.sourceId === sourceId))
        if (row && !sameCharacter(row.character, request.character))
          throw new Error('memory-chat-already-bound')
        return false
      }
      return this.recordWitness(request.character, null, {
        sourceId,
        occurredAt: now,
        characterLevel: owner.level,
        name: '',
        fact: { kind: 'selected-chat', userText: request.userText, assistantText: request.assistantText },
      })
    })
  }

  /** Changes future admission only. Lowering the limit never deletes existing preferences or collections. */
  setLimit(input: SetMemoryLimit) {
    const request = parse(setMemoryLimitSchema, input)
    return this.mutate(() => {
      const capacities = this.archive.capacities ??= []
      const current = capacities.find(row => row.personaId === request.personaId)
      if (current)
        current.limit = request.limit
      else capacities.push(request)
      this.dirty = true
    }).then(() => this.read({ personaId: request.personaId }))
  }

  /** Atomically consumes one local-calendar-day notice across renderers and restarts. Failed persistence grants no display permission. */
  claimNotice(input: ClaimMemoryNotice) {
    const request = parse(claimMemoryNoticeSchema, input)
    const epoch = this.mutationEpoch
    return this.enqueue(async () => {
      await this.load()
      if (epoch !== this.mutationEpoch)
        throw new Error('memory-reset')
      if (this.blocked)
        throw new Error('memory-storage-blocked')
      if (request.kind === 'capacity-full' && !this.capacity(request.personaId).full)
        return false
      const day = localDay(Date.now())
      const previous = this.archive.noticeReceipts
      const receipt = previous?.find(row => row.personaId === request.personaId && row.kind === request.kind)
      // Clock rollback cannot allow another notice from a day already consumed.
      if (receipt && receipt.day >= day)
        return false
      const previousDirty = this.dirty
      this.archive.noticeReceipts = [
        ...(previous?.filter(row => row.personaId !== request.personaId || row.kind !== request.kind) ?? []),
        { ...request, day },
      ]
      this.dirty = true
      if (!await this.save(true)) {
        this.archive.noticeReceipts = previous
        this.dirty = previousDirty
        throw new Error('memory-write-failed')
      }
      return true
    })
  }

  /** Saves owner text or an explicitly confirmed inference. An extraction retry with the same source cannot revive a forgotten entry. */
  remember(input: RememberMemory) {
    const request = parse(rememberMemorySchema, input)
    return this.mutate(() => {
      const sourceId = request.sourceId ? hash(['owner', request.personaId, request.sourceId]) : null
      if (sourceId && this.archive.forgottenSources.includes(hash([request.personaId, sourceId])))
        return undefined
      const existing = sourceId && this.archive.entries.find(entry => entry.personaId === request.personaId && entry.sourceId === sourceId)
      if (existing)
        return structuredClone(existing)
      if (request.kind === 'session-goal') {
        const cursor = this.archive.cursors.find(row => request.character && sameCharacter(row.character, request.character))
        if (!request.gameSessionId || cursor?.gameSessionId !== request.gameSessionId)
          throw new Error('memory-game-login-required')
      }
      const sameText = request.text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ')
      const duplicate = request.kind === 'experience'
        ? undefined
        : this.archive.entries.find(entry => entry.personaId === request.personaId
          && entry.kind === request.kind && entry.fact === null && !entry.expired
          && ((entry.character === null && request.character === undefined)
            || (entry.character !== null && request.character !== undefined && sameCharacter(entry.character, request.character)))
          && (request.kind !== 'session-goal' || entry.gameSessionId === request.gameSessionId)
          && entry.text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ') === sameText)
      if (duplicate) {
        if (sourceId && !this.archive.seenSources.includes(sourceId)) {
          this.archive.seenSources.push(sourceId)
          this.dirty = true
        }
        return structuredClone(duplicate)
      }
      // Alias receipts also survive forgetting or pruning the one deduplicated preference.
      if (sourceId && this.archive.seenSources.includes(sourceId))
        return undefined
      if (request.kind === 'preference' || request.collected)
        this.requireCapacity(request.personaId)
      if (sourceId)
        this.archive.seenSources.push(sourceId)
      if (request.kind === 'session-goal') {
        this.expireGoals(entry => entry.personaId === request.personaId && entry.character !== null && request.character !== undefined
          && sameCharacter(entry.character, request.character) && entry.gameSessionId === request.gameSessionId)
      }
      const now = Date.now()
      const entry = parse(companionMemoryEntrySchema, {
        id: randomUUID(),
        personaId: request.personaId,
        character: request.character ?? null,
        characterName: request.characterName ?? null,
        kind: request.kind,
        source: request.source,
        sourceId,
        text: request.text.trim(),
        fact: null,
        occurredAt: now,
        updatedAt: now,
        collected: request.collected,
        suppressed: false,
        gameSessionId: request.gameSessionId ?? null,
        chatSessionId: request.chatSessionId ?? null,
        expiresAt: request.expiresAt ?? null,
        expired: false,
      })
      this.archive.entries.push(entry)
      this.dirty = true
      return structuredClone(entry)
    })
  }

  /** Edits owner text without changing the source evidence or another companion's entry. */
  edit(input: EditMemory) {
    const request = parse(editMemorySchema, input)
    return this.mutate(() => {
      const entry = this.findEntry(request)
      if (!entry || entry.fact !== null)
        return false
      entry.text = request.text.trim()
      entry.updatedAt = Date.now()
      this.dirty = true
      return true
    })
  }

  /** Retains an entry beyond the ordinary limit. Removing an equipment collection drops that separate copy. */
  collect(input: CollectMemory) {
    const request = parse(collectMemorySchema, input)
    if (!request.collected) {
      return this.changeEntry(request, (entry) => {
        if (entry.kind === 'equipment')
          this.removeEntry(entry)
        else entry.collected = false
      })
    }
    return this.changeEntry(request, (entry) => {
      if (entry.kind !== 'preference' && !entry.collected)
        this.requireCapacity(request.personaId)
      entry.collected = true
    })
  }

  /** Changes proactive eligibility while keeping the fact and its reward receipts. */
  suppress(input: SuppressMemory) {
    const request = parse(suppressMemorySchema, input)
    return this.changeEntry(request, (entry) => {
      entry.suppressed = request.suppressed
      this.recallPolicyEpoch++
    })
  }

  /** Deletes one conversational memory and preserves its source tombstone. The character keeps its earned affinity. */
  forget(input: MemoryEntryAction) {
    const request = parse(memoryEntryActionSchema, input)
    return this.mutate(() => {
      const entry = this.findEntry(request)
      if (!entry)
        return false
      this.removeEntry(entry)
      this.recallPolicyEpoch++
      return true
    })
  }

  /** Equipment reaches long-term memory only through this explicit owner collection operation. */
  collectEquipment(input: CollectEquipmentMemory) {
    const request = parse(collectEquipmentMemorySchema, input)
    if (request.record.guid !== request.character.guid)
      return Promise.reject(new Error('memory-equipment-character'))
    return this.mutate(() => {
      const sourceId = hash(['equipment', request.character, request.record.session, request.record.id])
      const existing = this.archive.entries.find(entry => entry.personaId === request.personaId && entry.sourceId === sourceId)
      if (existing)
        return structuredClone(existing)
      this.requireCapacity(request.personaId)
      const now = Date.now()
      const entry = parse(companionMemoryEntrySchema, {
        id: randomUUID(),
        personaId: request.personaId,
        character: request.character,
        characterName: request.characterName ?? null,
        kind: 'equipment',
        source: 'user',
        sourceId,
        text: request.text.trim(),
        fact: { kind: 'equipment', record: request.record },
        occurredAt: now,
        updatedAt: now,
        collected: true,
        suppressed: false,
        gameSessionId: request.gameSessionId ?? null,
        chatSessionId: request.chatSessionId ?? null,
        expiresAt: null,
        expired: false,
      })
      this.archive.entries.push(entry)
      this.dirty = true
      return structuredClone(entry)
    })
  }

  /** Invalidates goals for one real game login. A conversation thread never identifies a game session. */
  expireSessionGoals(input: ExpireSessionGoals) {
    const request = parse(expireSessionGoalsSchema, input)
    return this.mutate(() => this.expireGoals(entry => entry.personaId === request.personaId
      && (!request.character || (entry.character !== null && sameCharacter(entry.character, request.character)))
      && (!request.gameSessionId || entry.gameSessionId === request.gameSessionId)))
  }

  /** Consumes trusted main-process evidence once. Baselines, reconnects, demos, gaps, and stale frames grant no witnessed growth. */
  observe(input: MemoryObservation) {
    const epoch = this.mutationEpoch
    return this.enqueue(async () => {
      await this.load()
      if (this.blocked || epoch !== this.mutationEpoch)
        return
      const bridge = input.bridge
      const now = Date.now()
      const previousScene = this.recallScenes.get(input.game)
      const wasOnline = this.online.has(input.game)
      this.online.delete(input.game)
      this.adventureSources.delete(input.game)
      if (input.error || !bridge || bridge.error || bridge.status !== 'live' || bridge.source !== 'screen'
        || bridge.config.paused
        || (bridge.game !== undefined && bridge.game !== input.game) || !bridge.instanceId
        || bridge.ageSeconds === null || bridge.ageSeconds < 0 || bridge.ageSeconds > 5) {
        return
      }
      const parsed = safeParse(snapshotSchema, bridge.snapshot)
      if (!parsed.success)
        return
      const snapshot = parsed.output
      const identity = safeParse(memoryCharacterSchema, { game: input.game, account: snapshot.account, guid: snapshot.guid })
      if (!identity.success || !snapshot.session)
        return
      const character = identity.output
      // The decoder session changes on /reload. Only the capability's login ID proves a real game login.
      const gameSessionId = typeof snapshot.loginId === 'string' ? snapshot.loginId : null
      if (!snapshot.online) {
        this.recallScenes.delete(input.game)
        if (gameSessionId !== null)
          this.expireGoals(entry => entry.character !== null && sameCharacter(entry.character, character) && entry.gameSessionId === gameSessionId)
        await this.save(true)
        return
      }
      const characterId = hash([character])
      const firstObservation = !this.observedCharacters.has(characterId)
      this.observedCharacters.add(characterId)
      const levels = input.levels?.storageError ? undefined : input.levels?.characters.find(row => row.account === character.account && row.guid === character.guid)
      // The level repository checks the matching character progress frame. Use its level only after a fresh observation.
      const characterLevel = levels && levels.lastSeen <= now && now - levels.lastSeen <= 5000 ? levels.currentLevel : snapshot.level
      const levelId = levels?.records.at(-1)?.id ?? 0
      const eventId = Math.max(bridge.eventCursor, ...bridge.events.map(event => event.id))
      const cursor = this.archive.cursors.find(row => sameCharacter(row.character, character))
      if (cursor?.bridgeInstanceId === bridge.instanceId && cursor.frameSessionId === snapshot.session
        && (snapshot.seq < cursor.seq || snapshot.tick < cursor.tick)) {
        return
      }
      const seenAt = Date.parse(bridge.lastSeen ?? '')
      let agreementsChanged = false
      if (Number.isFinite(seenAt) && Math.abs(now - seenAt) <= 5000) {
        this.adventureSources.set(input.game, bridge)
        this.online.set(input.game, { character, name: snapshot.name, realm: snapshot.realm, seenAt, level: characterLevel, map: snapshot.map, zone: snapshot.zone })
        const row = this.archive.affinities?.find(item => sameCharacter(item.character, character))
        if (row?.agreements && snapshot.online && gameSessionId)
          agreementsChanged = observeAgreements(row.agreements, bridge, now)
        if (agreementsChanged)
          this.dirty = true
        this.recallScenes.set(input.game, observeRecallScene(previousScene, row, characterId, bridge, snapshot, seenAt, eventId, wasOnline))
      }
      const batch: Witness[] = []
      let intakeChanged = agreementsChanged
      if (this.activePersona) {
        const row = this.affinityArchive(character)
        if (this.adventureSources.has(input.game) && observeAdventure(row, bridge, { ...snapshot, level: characterLevel }, now))
          this.dirty = true
        if (snapshot.name && (snapshot.name !== row.profile?.name || snapshot.realm !== row.profile?.realm)) {
          row.profile = { name: snapshot.name, realm: snapshot.realm }
          this.dirty = true
          intakeChanged = true
        }
        const archive = matchingArchiveRecord(bridge.archive?.journal, snapshot, now)
        if (archive) {
          const previous = row.journalCursor
          if (!previous || (archive.session === previous.session ? archive.id > previous.id : archive.observedAt >= previous.observedAt)) {
            for (const entry of archive.data.entries) {
              if (entry.updatedAt <= archive.observedAt + 5)
                batch.push(outingWitness(character, snapshot.name, entry))
            }
            row.journalCursor = { session: archive.session, id: archive.id, observedAt: archive.observedAt }
            this.dirty = true
            intakeChanged = true
          }
        }
        intakeChanged = this.equippedUpgrades(bridge, character, snapshot, characterLevel, now, batch) || intakeChanged
      }
      const reset = firstObservation || !cursor || cursor.bridgeInstanceId !== bridge.instanceId || cursor.frameSessionId !== snapshot.session || cursor.gameSessionId !== gameSessionId
        || now < cursor.observedAt || now - cursor.observedAt > 5000
      if (reset) {
        if (gameSessionId !== null && (!cursor || cursor.gameSessionId !== gameSessionId))
          this.expireGoals(entry => entry.character !== null && sameCharacter(entry.character, character) && entry.gameSessionId !== gameSessionId)
        const next = { character, bridgeInstanceId: bridge.instanceId, gameSessionId, frameSessionId: snapshot.session, seq: snapshot.seq, tick: snapshot.tick, eventId, levelId, observedAt: now }
        if (cursor)
          Object.assign(cursor, next)
        else this.archive.cursors.push(next)
        // A baseline has no new level or zone event. Its replayable journal still carries verified encounters.
        this.recordBatch(character, gameSessionId, batch)
        this.updateAffinity(character, characterLevel, now)
        this.dirty = true
        await this.save(true)
        return
      }
      if (!cursor)
        return
      this.expireGoals(entry => entry.expiresAt !== null && entry.expiresAt <= now)
      for (const record of levels?.records ?? []) {
        if (cursor.levelId === 0 || record.id <= cursor.levelId || record.source !== 'live' || record.fromLevel === null || record.level <= record.fromLevel)
          continue
        const sourceId = hash(['level', character, record.id])
        batch.push({ sourceId, name: snapshot.name, occurredAt: record.recordedAt, characterLevel: record.level, fact: { kind: 'level', fromLevel: record.fromLevel, level: record.level, durationMs: record.durationMs } })
      }
      for (const event of bridge.events) {
        const eventSnapshot = event.snapshot
        if (event.id <= cursor.eventId || event.type !== 'zone' || event.demo || !eventSnapshot?.online
          || eventSnapshot.guid !== character.guid || eventSnapshot.account !== character.account || eventSnapshot.session !== snapshot.session || eventSnapshot.map <= 0) {
          continue
        }
        const sourceId = hash(['location', character, snapshot.session, bridge.instanceId, event.id])
        const eventTime = Date.parse(event.timestamp)
        const occurredAt = Number.isFinite(eventTime) && eventTime >= 0 ? Math.min(eventTime, now) : now
        batch.push({ sourceId, name: eventSnapshot.name, occurredAt, characterLevel: eventSnapshot.level, fact: { kind: 'location', map: eventSnapshot.map, zone: eventSnapshot.zone, instanceType: eventSnapshot.instanceType ?? 'unknown' } })
      }
      const witnessed = this.recordBatch(character, gameSessionId, batch)
      if (cursor.seq !== snapshot.seq || cursor.tick !== snapshot.tick || cursor.eventId !== eventId || cursor.levelId !== levelId) {
        Object.assign(cursor, { seq: snapshot.seq, tick: snapshot.tick, eventId: Math.max(cursor.eventId, eventId), levelId: Math.max(cursor.levelId, levelId), observedAt: now })
        this.dirty = true
      }
      this.prune()
      const levelChanged = this.updateAffinity(character, characterLevel, now)
      await this.save(witnessed || levelChanged || intakeChanged || this.storageError !== null)
    })
  }

  /** Writes pending cursor checkpoints and waits for all accepted owner operations before backup or exit. */
  flush() {
    return this.enqueue(async () => {
      await this.load()
      await this.save(true)
    })
  }

  /** Produces the validated durable snapshot after pending observations drain. Backup errors never masquerade as an empty archive. */
  async serializeBackup() {
    await this.flush()
    if (this.blocked || this.storageError)
      throw new Error('memory-backup-unavailable')
    return JSON.stringify(parse(companionMemoryArchiveSchema, this.archive))
  }

  /**
   * Invalidates queued mutations, drains an in-flight write, then saves an empty archive.
   * The caller cancels extraction tasks not yet submitted to this repository before clearing data.
   */
  clear() {
    this.mutationEpoch++
    return this.enqueue(async () => {
      await this.load()
      this.archive = { version: 1, entries: [], relationships: [], cursors: [], seenSources: [], forgottenSources: [], rewards: [] }
      this.observedCharacters.clear()
      this.online.clear()
      this.adventureSources.clear()
      this.recallScenes.clear()
      this.recallProofs.clear()
      this.blocked = false
      this.storageError = null
      this.dirty = true
      if (!await this.save(true))
        throw new Error('memory-write-failed')
    })
  }

  private findEntry(request: MemoryEntryAction) {
    return this.archive.entries.find(entry => entry.personaId === request.personaId && entry.id === request.id)
  }

  private capacity(personaId: string): MemoryCapacity {
    const limit = this.archive.capacities?.find(row => row.personaId === personaId)?.limit ?? memoryCapacityDefaults.limit
    let used = 0
    for (const entry of this.archive.entries) {
      if (entry.personaId === personaId && (entry.kind === 'preference' || entry.collected))
        used++
    }
    return { limit, used, full: used >= limit }
  }

  private requireCapacity(personaId: string) {
    if (this.capacity(personaId).full)
      throw new Error('memory-capacity-full')
  }

  private changeEntry(request: MemoryEntryAction, change: (entry: CompanionMemoryEntry) => void) {
    return this.mutate(() => {
      const entry = this.findEntry(request)
      if (!entry)
        return false
      change(entry)
      entry.updatedAt = Date.now()
      this.dirty = true
      return true
    })
  }

  private removeEntry(entry: CompanionMemoryEntry) {
    if (entry.sourceId) {
      const receipt = hash([entry.personaId, entry.sourceId])
      if (!this.archive.forgottenSources.includes(receipt))
        this.archive.forgottenSources.push(receipt)
    }
    this.archive.entries = this.archive.entries.filter(candidate => candidate !== entry)
    this.dirty = true
  }

  private expireGoals(matches: (entry: CompanionMemoryEntry) => boolean) {
    let changed = 0
    for (const entry of this.archive.entries) {
      if (entry.kind === 'session-goal' && !entry.expired && matches(entry)) {
        entry.expired = true
        entry.updatedAt = Date.now()
        this.dirty = true
        changed++
      }
    }
    return changed
  }

  private readAffinity(character: MemoryCharacter): CharacterAffinity {
    const row = this.archive.affinities?.find(candidate => sameCharacter(candidate.character, character))
    if (!row)
      return initialAffinity(character)
    return { character, level: row.level, interactions: row.interactions, characterLevel: row.characterLevel, updatedAt: row.updatedAt }
  }

  private affinityArchive(character: MemoryCharacter) {
    const affinities = this.archive.affinities ??= []
    let row = affinities.find(candidate => sameCharacter(candidate.character, character))
    if (!row) {
      // A delayed model reply cannot target a new journal after reset, even when the addon replays the same fact.
      row = { ...initialAffinity(character), journalId: randomUUID(), nodes: [], promotions: [] }
      affinities.push(row)
      this.dirty = true
    }
    return row
  }

  /** A comparison identifies an acquisition. Only an item GUID in its target slot proves that specific copy was worn. */
  private equippedUpgrades(bridge: BridgeStatus, character: MemoryCharacter, snapshot: Snapshot, characterLevel: number, now: number, batch: Witness[]) {
    const row = this.affinityArchive(character)
    let changed = false
    if (!bridge.equipmentComparisonError && !bridge.equipmentError) {
      for (const comparison of bridge.equipmentComparisons) {
        if (comparison.assessment.verdict !== 'upgrade' || !comparison.usable || comparison.slot < 1
          || comparison.session !== snapshot.session || comparison.guid !== character.guid) {
          continue
        }
        const item = bridge.equipment?.find(record => record.id === comparison.id && record.guid === character.guid && record.session === comparison.session
          && record.itemID === comparison.candidate.itemID && record.observedAt === comparison.observedAt && record.source === 'bag_added')
        if (!item?.itemGUID || !item.observedAt || item.observedAt * 1000 > now + 5000 || comparison.observedAt * 1000 > now + 5000)
          continue
        if (row.pendingUpgrades?.some(candidate => candidate.itemGUID === item.itemGUID)
          || this.archive.seenSources.includes(hash(['equipped-upgrade', character, item.itemGUID]))) {
          continue
        }
        const pending = row.pendingUpgrades ??= []
        pending.push({ itemGUID: item.itemGUID, slot: comparison.slot, itemID: item.itemID, name: comparison.candidate.name, session: item.session, acquisitionId: item.id, acquiredAt: item.observedAt * 1000 })
        changed = true
      }
    }
    const loadout = bridge.equipmentLoadoutError ? undefined : matchingArchiveRecord(bridge.equipmentLoadout, snapshot, now)
    const swaps = bridge.equipmentSwapError ? [] : bridge.equipmentSwaps
    if ((loadout || swaps?.length) && row.pendingUpgrades?.length) {
      row.pendingUpgrades = row.pendingUpgrades.filter((candidate) => {
        // The addon's confirmed result is emitted only after reading this acquisition's GUID back from the target slot.
        const swap = swaps?.find(swap => swap.st === 'equipped' && swap.r === 'confirmed' && swap.g === character.guid
          && swap.s === snapshot.session && swap.s === candidate.session && swap.e === candidate.acquisitionId && swap.item === candidate.itemID
          && swap.slot === candidate.slot && swap.at * 1000 >= candidate.acquiredAt && swap.at * 1000 <= now + 5000)
        const worn = loadout?.slots.find(slot => slot.slot === candidate.slot && slot.state === 'equipped')?.item
        const observed = loadout && worn?.itemGUID === candidate.itemGUID && worn.itemID === candidate.itemID ? loadout.observedAt : undefined
        const occurredAt = (swap?.at ?? observed ?? 0) * 1000
        if (!occurredAt || occurredAt < candidate.acquiredAt)
          return true
        const { itemGUID, slot, itemID, name } = candidate
        batch.push({ name: snapshot.name, occurredAt, characterLevel, sourceId: hash(['equipped-upgrade', character, itemGUID]), fact: { kind: 'equipped-upgrade', itemGUID, slot, itemID, name } })
        changed = true
        return false
      })
    }
    if (changed)
      this.dirty = true
    return changed
  }

  /** A node belongs to the stage before promotion. A live level alone can unlock a previously full stage. */
  private updateAffinity(character: MemoryCharacter, characterLevel: number, now: number, node?: Omit<JournalNode, 'stage'>) {
    if (!this.activePersona)
      return false
    const row = this.affinityArchive(character)
    const map = node?.fact.kind === 'location' ? node.fact.map : undefined
    const newNode = node && (map === undefined || !row.nodes.some(previous => previous.fact.kind === 'location' && previous.fact.map === map))
    if (newNode) {
      row.nodes.push({ ...node, stage: row.level })
      row.interactions++
    }
    if (!newNode && (characterLevel === 0 || characterLevel === row.characterLevel))
      return false
    if (characterLevel > 0)
      row.characterLevel = characterLevel
    row.updatedAt = now
    const requirement = affinityRequirement(row.level)
    if (requirement && row.interactions >= requirement.interactions && row.characterLevel >= requirement.characterLevel) {
      row.level = row.level + 1 as AffinityLevel
      const live = this.online.get(character.game)
      const scene = this.recallScenes.get(character.game)
      const loginId = live && sameCharacter(live.character, character) && Math.abs(now - live.seenAt) <= 5000 && scene?.characterKey === hash([character]) ? scene.login : undefined
      row.promotions.push({ level: row.level, occurredAt: now, characterLevel: row.characterLevel, interactions: row.interactions, ...(loginId ? { loginId } : {}) })
      row.interactions = 0
    }
    this.dirty = true
    return true
  }

  private recordBatch(character: MemoryCharacter, gameSessionId: string | null, batch: Witness[]) {
    // Events from separate streams may arrive together. Use the observed level to order tied timestamps around a promotion.
    batch.sort((a, b) => a.occurredAt - b.occurredAt || a.characterLevel - b.characterLevel
      || Number(b.fact.kind === 'level') - Number(a.fact.kind === 'level'))
    let changed = false
    for (const witness of batch)
      changed = this.recordWitness(character, gameSessionId, witness) || changed
    return changed
  }

  private reviseOuting(character: MemoryCharacter, witness: Witness) {
    const next = witness.fact
    if (!this.activePersona || (next.kind !== 'instance-run' && next.kind !== 'outdoor-death'))
      return false
    const row = this.archive.affinities?.find(row => sameCharacter(row.character, character))
    const node = row?.nodes.find(node => node.sourceId === witness.sourceId)
    if (!node || !row)
      return false
    const prior = node.fact
    if ((prior.kind !== 'instance-run' && prior.kind !== 'outdoor-death') || prior.kind !== next.kind
      || next.updatedAt < prior.updatedAt || next.deaths < prior.deaths) {
      return false
    }
    if (prior.kind === 'instance-run' && next.kind === 'instance-run'
      && (prior.runId !== next.runId || (prior.completed && !next.completed))) {
      return false
    }
    if (JSON.stringify(prior) === JSON.stringify(next))
      return false
    node.fact = structuredClone(next)
    if (row.comments?.length)
      row.comments = row.comments.filter(item => item.id !== node.sourceId)
    row.updatedAt = Date.now()
    this.dirty = true
    return true
  }

  private recordWitness(character: MemoryCharacter, gameSessionId: string | null, witness: Witness) {
    const { sourceId, name, occurredAt, fact, characterLevel } = witness
    if (this.archive.seenSources.includes(sourceId))
      return this.reviseOuting(character, witness)
    this.archive.seenSources.push(sourceId)
    this.dirty = true
    const personaId = this.activePersona
    if (!personaId || this.archive.forgottenSources.includes(hash([personaId, sourceId])))
      return false
    const now = Date.now()
    this.updateAffinity(character, characterLevel, now, { sourceId, occurredAt, fact: structuredClone(fact) })
    // Legacy conversational memories keep their historical level and location entries independently of recall selection.
    if (fact.kind !== 'level' && fact.kind !== 'location')
      return true
    this.archive.entries.push(parse(companionMemoryEntrySchema, {
      id: randomUUID(),
      personaId,
      character,
      characterName: name,
      kind: 'experience',
      source: 'game-live',
      sourceId,
      text: '',
      fact,
      occurredAt,
      updatedAt: now,
      collected: false,
      suppressed: false,
      gameSessionId,
      chatSessionId: null,
      expiresAt: null,
      expired: false,
    }))
    return true
  }

  private prune() {
    const byPersona = new Map<string, CompanionMemoryEntry[]>()
    for (const entry of this.archive.entries) {
      if (entry.kind === 'preference' || entry.collected)
        continue
      const rows = byPersona.get(entry.personaId)
      if (rows)
        rows.push(entry)
      else byPersona.set(entry.personaId, [entry])
    }
    const discarded = new Set<string>()
    for (const entries of byPersona.values()) {
      for (const entry of entries.slice(0, Math.max(0, entries.length - 100))) {
        discarded.add(entry.id)
        // Once the suppressed row ages out, retain that card's choice for the surviving journal fact.
        if (entry.suppressed && entry.sourceId) {
          const receipt = hash([entry.personaId, entry.sourceId])
          if (!this.archive.forgottenSources.includes(receipt))
            this.archive.forgottenSources.push(receipt)
        }
      }
    }
    if (discarded.size) {
      this.archive.entries = this.archive.entries.filter(entry => !discarded.has(entry.id))
      this.dirty = true
    }
  }

  private mutate<T>(operation: () => T) {
    const epoch = this.mutationEpoch
    return this.enqueue(async () => {
      await this.load()
      if (epoch !== this.mutationEpoch)
        throw new Error('memory-reset')
      if (this.blocked)
        throw new Error('memory-storage-blocked')
      const result = operation()
      this.prune()
      if (!await this.save(true))
        throw new Error('memory-write-failed')
      return result
    })
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation)
    this.queue = result.then(() => {}, () => {})
    return result
  }

  private async loadFile() {
    try {
      this.archive = parse(companionMemoryArchiveSchema, JSON.parse(await readFile(this.filePath, 'utf8')))
      this.lastSavedAt = Date.now()
    }
    catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT')
        return
      this.blocked = true
      this.storageError = `memory-read: ${errorMessageFrom(error) ?? ''}`
    }
  }

  private async save(force: boolean) {
    if (this.blocked)
      return false
    if (!this.dirty || (!force && Date.now() - this.lastSavedAt < 60_000))
      return true
    const temporary = `${this.filePath}.${randomUUID()}.tmp`
    try {
      const valid = parse(companionMemoryArchiveSchema, this.archive)
      await mkdir(dirname(this.filePath), { recursive: true })
      const handle = await open(temporary, 'wx', 0o600)
      try {
        await handle.writeFile(JSON.stringify(valid), 'utf8')
        await handle.sync()
      }
      finally { await handle.close() }
      await rename(temporary, this.filePath)
      this.dirty = false
      this.storageError = null
      this.lastSavedAt = Date.now()
      return true
    }
    catch (error) {
      this.storageError = `memory-write: ${errorMessageFrom(error) ?? ''}`
      return false
    }
    finally { await rm(temporary, { force: true }).catch(() => {}) }
  }
}
