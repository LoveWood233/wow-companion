import type { BridgeStatus, Snapshot } from '../../../shared/wow-companion'
import type { JournalEntry } from '../../../shared/wow-companion-journal-reader'
import type { JournalRecall, JournalRecallFact, JournalRecallScope } from '../../../shared/wow-companion-journal-recall'
import type { CharacterAffinityArchive, CompanionMemoryArchive } from '../../../shared/wow-companion-memory'

import { createHash, randomUUID } from 'node:crypto'

import { journalResponseEvent } from '../../../shared/wow-companion-journal-recall'
import { journalReplyCountsLosses } from '../../../shared/wow-journal-losses'

type JournalNode = CharacterAffinityArchive['nodes'][number]
interface Visit { key: string, known: Set<string> }

/** A loading-screen gap needs a new matching zone event. A baseline or a decoder reconnect alone cannot prove a return. */
export interface JournalRecallScene {
  epoch: string
  characterKey: string
  bridgeId: string
  login: string | null
  session: string
  map: number
  instanceType: string
  instanceID: number
  seenAt: number
  eventId: number
  available: boolean
  level: number
  mapVisit?: Visit
  instanceVisit?: Visit
  pendingInstanceVisit?: Visit
}

export function observeRecallScene(previous: JournalRecallScene | undefined, row: CharacterAffinityArchive | undefined, characterKey: string, bridge: BridgeStatus, snapshot: Snapshot, seenAt: number, eventId: number, continuous: boolean): JournalRecallScene {
  const scene: JournalRecallScene = {
    epoch: '',
    characterKey,
    bridgeId: bridge.instanceId!,
    login: snapshot.loginId ?? null,
    session: snapshot.session,
    map: snapshot.map,
    instanceType: snapshot.instanceType ?? 'unknown',
    instanceID: snapshot.instanceID ?? 0,
    seenAt,
    eventId,
    available: !snapshot.combat && !snapshot.dead,
    level: snapshot.level,
  }
  if (!previous || previous.characterKey !== scene.characterKey || previous.bridgeId !== scene.bridgeId || previous.session !== scene.session
    || previous.login !== scene.login || seenAt < previous.seenAt) {
    scene.epoch = randomUUID()
    return scene
  }
  const adjacent = continuous && seenAt - previous.seenAt <= 5000
  scene.eventId = Math.max(previous.eventId, eventId)
  if (!adjacent) {
    const witnessedArrival = bridge.events.some((event) => {
      const arrival = event.snapshot
      const at = Date.parse(event.timestamp)
      return event.id > previous.eventId && event.type === 'zone' && !event.demo && arrival?.online
        && at >= previous.seenAt && at <= seenAt + 5000
        && arrival.guid === snapshot.guid && arrival.account === snapshot.account && arrival.session === snapshot.session
        && arrival.map === scene.map && arrival.instanceType === scene.instanceType
        && (arrival.instanceID ?? 0) === scene.instanceID
    })
    if (!witnessedArrival) {
      scene.epoch = randomUUID()
      return scene
    }
  }
  // Capture only entries that already existed on arrival. A delayed first-visit event cannot prove a past visit.
  const knownVisit = (matches: (node: JournalNode) => boolean): Visit => ({
    key: randomUUID(),
    known: new Set(row?.nodes.filter(matches).map(node => node.sourceId)),
  })
  const sameInstance = previous.instanceType === scene.instanceType && previous.instanceID === scene.instanceID
  scene.epoch = adjacent && sameInstance && previous.map === scene.map && previous.available === scene.available ? previous.epoch : randomUUID()
  if (adjacent && sameInstance && previous.map === scene.map)
    scene.mapVisit = previous.mapVisit
  else if (previous.map > 0 && scene.map > 0 && previous.map !== scene.map && previous.instanceType !== 'unknown' && scene.instanceType === 'none')
    scene.mapVisit = knownVisit(({ fact }) => (fact.kind === 'location' || fact.kind === 'outdoor-death') && fact.map === scene.map)
  if (adjacent && sameInstance) {
    scene.instanceVisit = previous.instanceVisit
    scene.pendingInstanceVisit = previous.pendingInstanceVisit
  }
  else if (adjacent && scene.instanceID && previous.pendingInstanceVisit && previous.instanceType === scene.instanceType) {
    scene.instanceVisit = previous.pendingInstanceVisit
  }
  else if (!scene.instanceID && (scene.instanceType === 'party' || scene.instanceType === 'raid') && previous.instanceType === 'none') {
    // The type and ID can arrive on separate snapshots. Freeze known facts now, then require the exact ID before selecting one.
    scene.pendingInstanceVisit = knownVisit(({ fact }) => fact.kind === 'instance-run' && fact.instanceType === scene.instanceType)
  }
  else if (!sameInstance && scene.instanceID && (previous.instanceType === 'none' || previous.instanceID > 0)) {
    scene.instanceVisit = knownVisit(({ fact }) => fact.kind === 'instance-run' && fact.instanceID === scene.instanceID && fact.instanceType === scene.instanceType)
  }
  return scene
}

/** Legacy memory suppression and explicit deletion remain authoritative for the card that owns those choices. */
export function recallBlockedByCard(archive: CompanionMemoryArchive, personaId: string | null, sourceId: string) {
  if (!personaId || sourceId.startsWith('promotion-'))
    return false
  const forgotten = createHash('sha256').update(JSON.stringify([personaId, sourceId])).digest('hex')
  return archive.forgottenSources.includes(forgotten) || archive.entries.some(item => item.sourceId === sourceId && item.personaId === personaId && item.suppressed)
}

/** Reflect only facts with enough structured evidence for a future scene; older map entries can lack an observed instance type. */
export function supportsJournalRecall(fact: JournalEntry['fact']) {
  switch (fact.kind) {
    case 'level':
    case 'promotion': return true
    case 'location': return fact.instanceType === 'none' && !!fact.zone
    case 'outdoor-death':
    case 'instance-run': return !!fact.zone
    case 'equipped-upgrade': return !!fact.name
    case 'selected-chat': return false
  }
}

export interface JournalRecallCandidate {
  recall: JournalRecall
  scene: string
  loginId: string
}

/** Select from allowlisted facts only. Conversations, generated commentary, arbitrary memory text and death counts never enter the projection. */
export function chooseJournalRecall(row: CharacterAffinityArchive, archive: CompanionMemoryArchive, scope: JournalRecallScope, scene: JournalRecallScene, now: number, policyEpoch: number, requestedId?: string): JournalRecallCandidate | null {
  const loginId = scene.login
  if (!loginId || row.recalls?.some(choice => choice.receipt?.loginId === loginId))
    return null
  const day = 24 * 60 * 60 * 1000
  const annotations = new Map(row.annotations?.map(item => [item.id, item]))
  let best: JournalRecallCandidate | null = null
  let priority = -1
  let recordedAt = -1
  const consider = (id: string, fact: JournalRecallFact, at: number, rank: number, visit?: Visit) => {
    if ((requestedId && id !== requestedId) || at > now || rank < priority || (rank === priority && at <= recordedAt)
      || (visit ? !visit.known.has(id) : now - at > day)) {
      return
    }
    const response = journalResponseEvent(fact)
    if (response && scope.silentEvents?.includes(response))
      return
    const key = visit?.key ?? 'recent'
    const annotation = annotations.get(id)
    if (scope.favoritesOnly && !annotation?.favorite)
      return
    const ownerNote = annotation?.allowNoteRecall && !journalReplyCountsLosses(fact, annotation.note) ? annotation.note : undefined
    const policy = row.recalls?.find(item => item.id === id)
    if (policy?.enabled === false
      || (policy?.receipt && (now - policy.receipt.at < 7 * day || policy.receipt.scene === key))
      || recallBlockedByCard(archive, scope.personaId, id)) {
      return
    }
    const token = createHash('sha256').update(JSON.stringify([row.journalId, scene.epoch, policyEpoch, scope.personaId, key, id, row.level, fact, ownerNote, scope.favoritesOnly === true])).digest('hex')
    best = { recall: { id, token, stage: row.level, fact, ...(ownerNote ? { ownerNote } : {}) }, scene: key, loginId }
    priority = rank
    recordedAt = at
  }
  for (const node of row.nodes) {
    const { fact, sourceId, occurredAt } = node
    if ((requestedId && sourceId !== requestedId) || !supportsJournalRecall(fact))
      continue
    switch (fact.kind) {
      case 'instance-run':
        if (scene.instanceVisit && fact.instanceID === scene.instanceID && fact.instanceType === scene.instanceType)
          consider(sourceId, { kind: fact.kind, zone: fact.zone, instanceType: fact.instanceType, completed: fact.completed, hadDeaths: fact.deaths > 0 }, occurredAt, 6, scene.instanceVisit)
        break
      case 'outdoor-death':
        if (scene.mapVisit && scene.instanceType === 'none' && fact.map === scene.map)
          consider(sourceId, { kind: fact.kind, zone: fact.zone }, occurredAt, 5, scene.mapVisit)
        break
      case 'location':
        if (scene.mapVisit && scene.instanceType === 'none' && fact.map === scene.map)
          consider(sourceId, { kind: fact.kind, zone: fact.zone }, occurredAt, 4, scene.mapVisit)
        break
      case 'equipped-upgrade':
        consider(sourceId, { kind: fact.kind, item: fact.name }, occurredAt, 2)
        break
      case 'level':
        if (scene.level === fact.level)
          consider(sourceId, { kind: fact.kind, level: fact.level }, occurredAt, 1)
        break
    }
  }
  const promotion = row.promotions.at(-1)
  if (promotion)
    consider(`promotion-${promotion.level}`, { kind: 'promotion', level: promotion.level }, promotion.occurredAt, 3)
  return best
}
