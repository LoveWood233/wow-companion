import type { InferInput, InferOutput } from 'valibot'

import type { BridgeStatus, GameVersion } from './wow-companion'
import type { LevelHistoryState } from './wow-companion-level-history'

import { array, boolean, check, integer, literal, maxLength, maxValue, minLength, minValue, nullable, number, optional, picklist, pipe, regex, strictObject, string, trim, variant } from 'valibot'

import { adventureSchema } from './wow-adventure'
import { agreementsSchema } from './wow-agreements'
import { gameVersionSchema } from './wow-companion'
import { equipmentSchema } from './wow-companion-equipment'
import { moneyIdSchema } from './wow-companion-gold'

const identity = pipe(string(), minLength(1), maxLength(160))
const label = pipe(string(), maxLength(256))
const count = pipe(number(), integer(), minValue(0), maxValue(Number.MAX_SAFE_INTEGER))
const timestamp = pipe(count, maxValue(8_640_000_000_000_000))
const digest = pipe(string(), check(value => /^[a-f0-9]{64}$/.test(value)))
const ownerText = pipe(string(), trim(), minLength(1), maxLength(2000))

/** Long-term limits apply to preferences and collections, independently of the ordinary 100-entry retention rule. */
export const memoryCapacityDefaults = Object.freeze({ limit: 1000, minimum: 100, maximum: 100_000 })
const capacityLimit = pipe(number(), integer(), minValue(memoryCapacityDefaults.minimum), maxValue(memoryCapacityDefaults.maximum))
const noticeKind = picklist(['context-limited', 'capacity-full'])
const capacitySchema = strictObject({ personaId: identity, limit: capacityLimit })
const noticeReceiptSchema = strictObject({
  personaId: identity,
  kind: noticeKind,
  day: pipe(string(), check(value => /^\d{4}-\d{2}-\d{2}$/.test(value))),
})

export const setMemoryLimitSchema = capacitySchema
export type SetMemoryLimit = InferOutput<typeof setMemoryLimitSchema>
export const claimMemoryNoticeSchema = strictObject({ personaId: identity, kind: noticeKind })
export type ClaimMemoryNotice = InferOutput<typeof claimMemoryNoticeSchema>
export type MemoryNoticeKind = ClaimMemoryNotice['kind']

/** Persona-wide admission status contains no remembered text or game evidence. */
export interface MemoryCapacity {
  limit: number
  used: number
  full: boolean
}

/** The game scopes account and character identifiers. A login session never changes this identity. */
export const memoryCharacterSchema = strictObject({ game: gameVersionSchema, account: identity, guid: identity })
export type MemoryCharacter = InferOutput<typeof memoryCharacterSchema>

/** Structured game evidence stays separate from text written or confirmed by the owner. */
const witnessedFacts = [
  strictObject({ kind: literal('level'), fromLevel: nullable(pipe(count, maxValue(255))), level: pipe(count, minValue(1), maxValue(255)), durationMs: nullable(count) }),
  strictObject({ kind: literal('location'), map: pipe(count, minValue(1)), zone: label, instanceType: picklist(['none', 'party', 'raid', 'pvp', 'arena', 'scenario', 'unknown']) }),
] as const
export const memoryFactSchema = variant('kind', [
  ...witnessedFacts,
  strictObject({ kind: literal('equipment'), record: equipmentSchema }),
])
export type MemoryFact = InferOutput<typeof memoryFactSchema>

/** Saved facts belong to one companion card and optionally one Warcraft character. */
export const companionMemoryEntrySchema = pipe(strictObject({
  id: identity,
  personaId: identity,
  character: nullable(memoryCharacterSchema),
  characterName: nullable(label),
  kind: picklist(['preference', 'experience', 'session-goal', 'equipment']),
  source: picklist(['user', 'confirmed-inference', 'game-live', 'game-gap', 'game-baseline']),
  sourceId: nullable(digest),
  text: pipe(string(), maxLength(2000)),
  fact: nullable(memoryFactSchema),
  occurredAt: timestamp,
  updatedAt: timestamp,
  collected: boolean(),
  suppressed: boolean(),
  /** This is the real game login, not an wow-companion conversation ID. */
  gameSessionId: nullable(identity),
  /** Optional provenance only. It does not control the lifetime of a game goal. */
  chatSessionId: nullable(identity),
  expiresAt: nullable(timestamp),
  expired: boolean(),
}), check(entry => Boolean(entry.text.trim()) || entry.fact !== null, 'A memory requires text or evidence'), check(entry => entry.kind !== 'session-goal' || (entry.character !== null && entry.gameSessionId !== null), 'A game goal requires a character and game session'), check(entry => entry.kind !== 'equipment' || (entry.collected && entry.fact?.kind === 'equipment'), 'Equipment memories require an explicit collection'))
export type CompanionMemoryEntry = InferOutput<typeof companionMemoryEntrySchema>

/** Version 1 retains historical card scores for backup. They do not identify the character that earned them. */
const companionRelationshipSchema = strictObject({
  personaId: identity,
  points: count,
  visitedLocations: array(digest),
  updatedAt: timestamp,
})
const affinityLevel = picklist([1, 2, 3, 4, 5, 6])
export type AffinityLevel = InferOutput<typeof affinityLevel>

export function affinityRequirement(level: AffinityLevel) {
  return level === 6 ? null : { interactions: 25 + 25 * level, characterLevel: 10 * level }
}

const affinityProgressFields = {
  character: memoryCharacterSchema,
  level: affinityLevel,
  interactions: count,
  characterLevel: pipe(count, maxValue(255)),
  updatedAt: timestamp,
}
const slot = pipe(count, minValue(1), maxValue(19))
const itemId = pipe(count, minValue(1), maxValue(2147483647))
const journalItem = { slot, itemID: itemId, name: label }
const pendingUpgradeSchema = strictObject({ ...journalItem, itemGUID: identity, session: identity, acquisitionId: itemId, acquiredAt: timestamp })
const journalFacts = [
  ...witnessedFacts,
  strictObject({ kind: literal('equipped-upgrade'), ...journalItem, itemGUID: identity }),
  strictObject({ kind: literal('outdoor-death'), day: pipe(string(), regex(/^\d{4}-\d{2}-\d{2}$/)), map: itemId, zone: label, deaths: pipe(count, minValue(1)), updatedAt: timestamp }),
  strictObject({ kind: literal('instance-run'), runId: identity, instanceID: itemId, instanceType: picklist(['party', 'raid']), difficultyID: count, zone: label, deaths: count, completed: boolean(), equipment: pipe(array(strictObject(journalItem)), maxLength(19)), updatedAt: timestamp }),
  strictObject({ kind: literal('selected-chat'), userText: ownerText, assistantText: ownerText }),
] as const
export const selectJournalChatSchema = strictObject({
  character: memoryCharacterSchema,
  chatSessionId: identity,
  messageId: identity,
  userText: ownerText,
  assistantText: ownerText,
})
export type SelectJournalChat = InferOutput<typeof selectJournalChatSchema>
export const journalNodeSchema = strictObject({
  sourceId: digest,
  stage: affinityLevel,
  occurredAt: timestamp,
  fact: variant('kind', journalFacts),
})
const promotionSchema = strictObject({
  loginId: optional(moneyIdSchema),
  acknowledged: optional(boolean()),
  level: affinityLevel,
  occurredAt: timestamp,
  characterLevel: pipe(count, minValue(1), maxValue(255)),
  interactions: count,
})

export const journalEntryIdSchema = pipe(string(), regex(/^(?:[a-f0-9]{64}|promotion-[2-6])$/))
export const milestoneNoticeSchema = strictObject({
  character: memoryCharacterSchema,
  loginId: moneyIdSchema,
  level: affinityLevel,
  occurredAt: timestamp,
})
export type MilestoneNotice = InferOutput<typeof milestoneNoticeSchema>
const annotationFields = {
  note: pipe(string(), trim(), check(text => Array.from(text).length <= 500)),
  favorite: boolean(),
  allowNoteRecall: boolean(),
}
export const journalAnnotationSchema = strictObject(annotationFields)
export type JournalAnnotation = InferOutput<typeof journalAnnotationSchema>
export const emptyJournalAnnotation: Readonly<JournalAnnotation> = Object.freeze({ note: '', favorite: false, allowNoteRecall: false })
export const journalAnnotationChangeSchema = strictObject({
  character: memoryCharacterSchema,
  id: journalEntryIdSchema,
  revision: digest,
  expected: journalAnnotationSchema,
  value: journalAnnotationSchema,
})
export type JournalAnnotationChange = InferOutput<typeof journalAnnotationChangeSchema>
export const journalCommentFields = {
  id: journalEntryIdSchema,
  revision: digest,
  locale: pipe(string(), trim(), minLength(1), maxLength(32)),
  personaKey: identity,
}
export const journalCommentTextSchema = ownerText

/** Nodes and promotions survive the separate 100-entry conversational memory limit. */
const characterAffinitySchema = pipe(strictObject({
  ...affinityProgressFields,
  journalId: optional(identity),
  profile: optional(strictObject({ name: label, realm: label })),
  adventure: optional(adventureSchema),
  agreements: optional(agreementsSchema),
  nodes: array(journalNodeSchema),
  promotions: array(promotionSchema),
  annotations: optional(array(strictObject({ id: journalEntryIdSchema, ...annotationFields }))),
  comments: optional(array(strictObject({ ...journalCommentFields, text: journalCommentTextSchema }))),
  recalls: optional(array(strictObject({
    id: journalEntryIdSchema,
    enabled: boolean(),
    receipt: optional(strictObject({ at: timestamp, scene: pipe(string(), minLength(1), maxLength(36)), loginId: optional(moneyIdSchema) })),
  }))),
  pendingUpgrades: optional(array(pendingUpgradeSchema)),
  journalCursor: optional(strictObject({ session: identity, id: itemId, observedAt: timestamp })),
}), check((row) => {
  const nodeIds = new Set<string>()
  const maps = new Set<number>()
  const counts = [0, 0, 0, 0, 0, 0, 0]
  for (const node of row.nodes) {
    if (nodeIds.has(node.sourceId) || node.stage > row.level)
      return false
    nodeIds.add(node.sourceId)
    if (node.fact.kind === 'location') {
      if (maps.has(node.fact.map))
        return false
      maps.add(node.fact.map)
    }
    else if (node.fact.kind === 'level' && (node.fact.fromLevel === null || node.fact.level <= node.fact.fromLevel)) {
      return false
    }
    counts[node.stage] = counts[node.stage]! + 1
  }
  if (row.recalls?.length) {
    const eligible = new Set(row.nodes.filter(node => node.fact.kind !== 'selected-chat').map(node => node.sourceId))
    row.promotions.forEach(item => eligible.add(`promotion-${item.level}`))
    if (new Set(row.recalls.map(item => item.id)).size !== row.recalls.length || !row.recalls.every(item => eligible.has(item.id)))
      return false
  }
  if (row.annotations?.length) {
    const ids = new Set([...nodeIds, ...row.promotions.map(item => `promotion-${item.level}`)])
    const chats = new Set(row.nodes.filter(node => node.fact.kind === 'selected-chat').map(node => node.sourceId))
    for (const item of row.annotations) {
      if (!ids.delete(item.id) || (!item.note && !item.favorite) || (item.allowNoteRecall && (!item.note || chats.has(item.id))))
        return false
    }
  }
  if (row.comments?.length) {
    const keys = new Set<string>()
    for (const comment of row.comments) {
      const key = JSON.stringify([comment.id, comment.locale, comment.personaKey])
      if (keys.has(key) || (!nodeIds.has(comment.id) && !row.promotions.some(item => comment.id === `promotion-${item.level}`)))
        return false
      keys.add(key)
    }
  }
  return counts[row.level] === row.interactions && row.promotions.length === row.level - 1 && row.promotions.every((promotion, index) => {
    const previous = index + 1 as AffinityLevel
    const requirement = affinityRequirement(previous)
    return promotion.level === previous + 1 && requirement !== null && promotion.characterLevel >= requirement.characterLevel
      && promotion.interactions === counts[previous] && promotion.interactions >= requirement.interactions
  })
}, 'Inconsistent character affinity history'))
export type CharacterAffinityArchive = InferOutput<typeof characterAffinitySchema>
export type CharacterAffinity = Pick<CharacterAffinityArchive, keyof typeof affinityProgressFields>

const affinityJournals = pipe(array(characterAffinitySchema), check((rows) => {
  return new Set(rows.map(row => JSON.stringify([row.character.game, row.character.account, row.character.guid]))).size === rows.length
}, 'Duplicate character journal'))

const observationCursorSchema = strictObject({
  character: memoryCharacterSchema,
  bridgeInstanceId: identity,
  gameSessionId: nullable(identity),
  frameSessionId: identity,
  seq: count,
  tick: count,
  eventId: count,
  levelId: count,
  observedAt: timestamp,
})

const rewardSchema = strictObject({
  sourceId: digest,
  personaId: identity,
  kind: picklist(['level', 'first-location']),
  points: count,
  day: pipe(string(), check(value => /^\d{4}-\d{2}-\d{2}$/.test(value))),
})

/** One durable snapshot commits memories, deduplication receipts, and relationship changes together. */
export const companionMemoryArchiveSchema = pipe(strictObject({
  version: literal(1),
  entries: array(companionMemoryEntrySchema),
  relationships: array(companionRelationshipSchema),
  cursors: array(observationCursorSchema),
  seenSources: array(digest),
  forgottenSources: array(digest),
  rewards: array(rewardSchema),
  // Version 1 supports files without character journals. Card-wide points cannot seed a character journal.
  affinities: optional(affinityJournals),
  // Version 1 permanently supports archives without policy fields: default capacity and no consumed notices.
  capacities: optional(array(capacitySchema)),
  noticeReceipts: optional(array(noticeReceiptSchema)),
}), check(value => new Set(value.entries.map(entry => entry.id)).size === value.entries.length, 'Duplicate memory identity'), check(value => new Set(value.relationships.map(entry => entry.personaId)).size === value.relationships.length, 'Duplicate relationship identity'), check(value => new Set(value.cursors.map(entry => JSON.stringify(entry.character))).size === value.cursors.length, 'Duplicate character cursor'), check(value => new Set(value.seenSources).size === value.seenSources.length && new Set(value.forgottenSources).size === value.forgottenSources.length, 'Duplicate memory receipt'), check(value => new Set(value.rewards.map(entry => `${entry.personaId}:${entry.sourceId}`)).size === value.rewards.length, 'Duplicate relationship reward'), check(value => !value.capacities || new Set(value.capacities.map(row => row.personaId)).size === value.capacities.length, 'Duplicate memory capacity'), check(value => !value.noticeReceipts || new Set(value.noticeReceipts.map(row => `${row.personaId}:${row.kind}`)).size === value.noticeReceipts.length, 'Duplicate memory notice'), check((value) => {
  const ordinary = new Map<string, number>()
  for (const entry of value.entries) {
    if (entry.kind === 'preference' || entry.collected)
      continue
    const count = (ordinary.get(entry.personaId) ?? 0) + 1
    if (count > 100)
      return false
    ordinary.set(entry.personaId, count)
  }
  return true
}, 'Too many ordinary memories'), check((archive) => {
  if (!archive.affinities?.length)
    return true
  const seen = new Set(archive.seenSources)
  return archive.affinities.every(row => row.nodes.every(node => seen.has(node.sourceId)))
}, 'Missing interaction receipt'))
export type CompanionMemoryArchive = InferOutput<typeof companionMemoryArchiveSchema>

/** The desktop binds the persona and character before calling memory operations. */
export const memoryScopeSchema = strictObject({ personaId: identity, character: optional(memoryCharacterSchema) })
export type MemoryScope = InferOutput<typeof memoryScopeSchema>

export const rememberMemorySchema = strictObject({
  personaId: identity,
  character: optional(memoryCharacterSchema),
  characterName: optional(label),
  kind: picklist(['preference', 'experience', 'session-goal']),
  text: ownerText,
  source: optional(picklist(['user', 'confirmed-inference']), 'user'),
  sourceId: optional(pipe(string(), minLength(1), maxLength(512))),
  gameSessionId: optional(identity),
  chatSessionId: optional(identity),
  expiresAt: optional(timestamp),
  collected: optional(boolean(), false),
})
export type RememberMemory = InferInput<typeof rememberMemorySchema>

export const memoryEntryActionSchema = strictObject({ personaId: identity, id: identity })
export type MemoryEntryAction = InferOutput<typeof memoryEntryActionSchema>
export const editMemorySchema = strictObject({ personaId: identity, id: identity, text: ownerText })
export type EditMemory = InferOutput<typeof editMemorySchema>
export const collectMemorySchema = strictObject({ personaId: identity, id: identity, collected: boolean() })
export type CollectMemory = InferOutput<typeof collectMemorySchema>
export const suppressMemorySchema = strictObject({ personaId: identity, id: identity, suppressed: boolean() })
export type SuppressMemory = InferOutput<typeof suppressMemorySchema>
export const collectEquipmentMemorySchema = strictObject({
  personaId: identity,
  character: memoryCharacterSchema,
  characterName: optional(label),
  record: equipmentSchema,
  text: optional(pipe(string(), maxLength(2000)), ''),
  gameSessionId: optional(identity),
  chatSessionId: optional(identity),
})
export type CollectEquipmentMemory = InferInput<typeof collectEquipmentMemorySchema>

/** Management reads include suppressed and expired rows. Conversation selection must filter both flags. */
export interface CompanionMemoryState {
  personaId: string
  completedAgreements?: { id: string, title: string, target: string, mapId: number, at: number }[]
  entries: CompanionMemoryEntry[]
  relationship: CharacterAffinity | null
  storageError: string | null
  /** Every repository read supplies this persona-wide count, even when its entries are scoped to one character. */
  capacity?: MemoryCapacity
}

/** Main supplies validated device observations once, independently of renderer speech and timer owners. */
export interface MemoryObservation {
  game: GameVersion
  bridge: BridgeStatus | null
  levels?: LevelHistoryState
  error?: string | null
}

export const expireSessionGoalsSchema = strictObject({
  personaId: identity,
  character: optional(memoryCharacterSchema),
  gameSessionId: optional(identity),
})
export type ExpireSessionGoals = InferOutput<typeof expireSessionGoalsSchema>
