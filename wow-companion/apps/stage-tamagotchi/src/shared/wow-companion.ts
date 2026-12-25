import type { InferOutput } from 'valibot'

import type { EquipmentComparisonsState } from './wow-companion-equipment-comparisons'
import type { EquipmentHistoryState } from './wow-companion-equipment-history'
import type { GoldState } from './wow-companion-gold'
import type { ItemStorageSummary } from './wow-companion-item-storage'
import type { LevelHistoryState } from './wow-companion-level-history'
import type { EquipmentLoadoutsState } from './wow-companion-loadout'
import type { MilestoneNotice } from './wow-companion-memory'

import { array, boolean, check, finite, integer, literal, looseObject, maxLength, maxValue, minLength, minValue, nullable, number, object, optional, picklist, pipe, string, transform } from 'valibot'

import { calendarSchema } from './wow-companion-calendar'
import { characterArchiveSchema } from './wow-companion-character-archive'
import { equipmentSchema } from './wow-companion-equipment'
import { liveEquipmentComparisonSchema } from './wow-companion-equipment-comparisons'
import { equipmentOfferSchema } from './wow-companion-equipment-offer'
import { equipmentSwapsSchema } from './wow-companion-equipment-swaps'
import { copperSchema, moneyIdSchema } from './wow-companion-gold'
import { groupBuffSchema } from './wow-companion-group-buffs'
import { inventorySnapshotSchema } from './wow-companion-inventory'
import { equipmentLoadoutSchema } from './wow-companion-loadout'
import { questSnapshotSchema } from './wow-companion-quests'
import { talentSnapshotSchema } from './wow-companion-talents'
import { weaponSkillsSnapshotSchema } from './wow-companion-weapon-skills'
import { connectionSchema, transferSchema } from './wow-connection'

const count = pipe(number(), integer(), minValue(0), maxValue(Number.MAX_SAFE_INTEGER))
const mapCoordinate = pipe(number(), finite(), integer(), minValue(0), maxValue(10000))
const label = pipe(string(), maxLength(256))
const encoder = new TextEncoder()
const raceLabel = pipe(string(), minLength(1), check(value => encoder.encode(value).length <= 48, 'Race exceeds 48 UTF-8 bytes'), check(value => [...value].every((character) => {
  const point = character.codePointAt(0)!
  return point >= 32 && (point < 127 || point > 159) && (point < 0xD800 || point > 0xDFFF)
}), 'Race contains invalid text'))

/** A fixed profile selects the local decoder, settings, and ledger. Renderer input cannot select paths or ports. */
export const gameVersionSchema = picklist(['retail', 'forever'])
export type GameVersion = InferOutput<typeof gameVersionSchema>

export const gameProfiles = {
  retail: { port: 18765, protocol: 'WCP1', captureFile: 'bridge-config.json', settingsNamespace: 'wow-companion', goldFile: 'wow-companion-gold-v1.json', historyFile: 'wow-companion-equipment-history-v1.json', levelsFile: 'wow-companion-level-history-v1.json', comparisonsFile: 'wow-companion-equipment-comparisons-v1.json', loadoutsFile: 'wow-companion-loadouts-v1.json' },
  forever: { port: 18766, protocol: 'WCF1', captureFile: 'bridge-config-forever.json', settingsNamespace: 'wow-companion-forever', goldFile: 'wow-companion-forever-gold-v1.json', historyFile: 'wow-companion-forever-equipment-history-v1.json', levelsFile: 'wow-companion-forever-level-history-v1.json', comparisonsFile: 'wow-companion-forever-equipment-comparisons-v1.json', loadoutsFile: 'wow-companion-forever-loadouts-v1.json' },
} as const satisfies Record<GameVersion, object>

const snapshotFieldsSchema = looseObject({
  v: literal(3),
  session: label,
  // This pair spans one game login, including UI reloads and desktop reconnections. Session remains a transport identity.
  loginId: optional(moneyIdSchema),
  combatEnds: optional(pipe(number(), integer(), minValue(0), maxValue(2147483647))),
  seq: count,
  tick: count,
  // Unix milliseconds when the bridge first received the login profile. A pulse leaves this time unchanged.
  profileObservedAt: optional(count),
  guid: label,
  name: label,
  realm: label,
  level: pipe(count, maxValue(255)),
  class: label,
  faction: nullable(picklist(['Alliance', 'Horde', 'Neutral'])),
  race: nullable(raceLabel),
  weaponSkills: optional(weaponSkillsSnapshotSchema),
  spec: count,
  map: count,
  zone: label,
  // Scene observations are optional. Missing values do not identify an outdoor scene.
  instanceType: optional(picklist(['none', 'party', 'raid', 'pvp', 'arena', 'scenario', 'unknown'])),
  instanceID: optional(nullable(pipe(number(), integer(), minValue(1), maxValue(2147483647)))),
  // Snapshot v3 coordinates are additive. Earlier v3 senders omit both fields.
  // The map ID scopes the pair. Each integer is the normalized map fraction multiplied by 10,000.
  px: optional(nullable(mapCoordinate)),
  py: optional(nullable(mapCoordinate)),
  combat: boolean(),
  dead: boolean(),
  online: boolean(),
  afk: optional(boolean()),
  campfire: optional(boolean()),
  account: moneyIdSchema,
  moneyEpoch: moneyIdSchema,
  copper: nullable(copperSchema),
  earned: copperSchema,
  spent: copperSchema,
})

/** Validated observations from the local screen decoder. The outer bridge protocol identifies the game. */
export const snapshotSchema = pipe(snapshotFieldsSchema, check((snapshot) => {
  const hasX = Object.hasOwn(snapshot, 'px')
  const hasY = Object.hasOwn(snapshot, 'py')
  return (!hasX && !hasY) || (hasX && hasY && (
    (snapshot.px === null && snapshot.py === null)
    || (typeof snapshot.px === 'number' && typeof snapshot.py === 'number')
  ))
}, 'Map coordinates require both values or two nulls.'), check((snapshot) => {
  const hasLogin = Object.hasOwn(snapshot, 'loginId')
  const hasCount = Object.hasOwn(snapshot, 'combatEnds')
  return (!hasLogin && !hasCount) || (hasLogin && hasCount && typeof snapshot.loginId === 'string' && typeof snapshot.combatEnds === 'number')
}, 'Login progress requires both the login identity and combat count.'), check(snapshot => !snapshot.weaponSkills
  || (snapshot.weaponSkills.session === snapshot.session && snapshot.weaponSkills.guid === snapshot.guid), 'Weapon skills require the current character and session.'), check(snapshot => snapshot.instanceID == null
    || (snapshot.instanceType !== undefined && !['none', 'unknown'].includes(snapshot.instanceType)), 'Instance IDs require an observed instance type.'), transform((snapshot): InferOutput<typeof snapshotFieldsSchema> => {
  const { loginId, combatEnds, weaponSkills, afk, campfire, ...observations } = snapshot
  return {
    ...observations,
    ...(snapshot.online && afk !== undefined ? { afk } : {}),
    ...(snapshot.online && campfire !== undefined ? { campfire } : {}),
    ...(snapshot.online && loginId !== undefined && combatEnds !== undefined ? { loginId, combatEnds } : {}),
    ...(snapshot.online && weaponSkills !== undefined ? { weaponSkills } : {}),
    // An absent pair is unknown. Offline observations and unknown maps cannot retain a current position.
    px: snapshot.online && snapshot.map > 0 ? snapshot.px ?? null : null,
    py: snapshot.online && snapshot.map > 0 ? snapshot.py ?? null : null,
    ...(!snapshot.online && snapshot.instanceType !== undefined ? { instanceType: 'unknown' as const } : {}),
    ...(!snapshot.online && snapshot.instanceID !== undefined ? { instanceID: null } : {}),
  }
}))

const positiveEventInteger = pipe(number(), integer(), minValue(1), maxValue(2147483647))
const measuredLevel = pipe(count, minValue(1), maxValue(255))

export const eventSchema = pipe(object({
  id: count,
  type: picklist(['connected', 'level_up', 'zone', 'death', 'revive', 'combat_start', 'combat_end', 'offline', 'low_health', 'loot', 'level_gate']),
  playerLevel: optional(measuredLevel),
  minimumLevel: optional(measuredLevel),
  healthPercent: optional(pipe(count, maxValue(19))),
  itemId: optional(positiveEventInteger),
  // Older addons send uncategorized loot. The event log retains it without a notification.
  lootCategory: optional(picklist(['equipment', 'material', 'quest', 'other'])),
  itemName: optional(nullable(pipe(string(), minLength(1), maxLength(128)))),
  quantity: optional(positiveEventInteger),
  timestamp: string(),
  title: label,
  detail: pipe(string(), maxLength(2048)),
  snapshot: nullable(snapshotSchema),
  demo: boolean(),
}), check(event => event.type !== 'low_health' || event.healthPercent !== undefined, 'Low health requires a measured percentage.'), check(event => event.type !== 'loot'
  || (event.itemId !== undefined && event.itemName !== undefined && event.quantity !== undefined), 'Loot requires an item ID, an optional name, and a quantity.'), check(event => event.type !== 'level_gate'
    || (!event.demo && event.playerLevel !== undefined && event.minimumLevel !== undefined && event.playerLevel < event.minimumLevel
      && event.snapshot?.online === true && !event.snapshot.dead && event.snapshot.instanceType === 'none' && event.snapshot.map > 0), 'An area level warning requires measured levels and an outdoor destination.'))

export const captureSchema = object({
  x: pipe(number(), integer(), minValue(-32768), maxValue(32767)),
  y: pipe(number(), integer(), minValue(-32768), maxValue(32767)),
  cellSize: pipe(number(), integer(), minValue(1), maxValue(12)),
  pollMs: pipe(number(), integer(), minValue(100), maxValue(5000)),
  paused: boolean(),
})

export const bridgeSchema = looseObject({
  // The selected profile also checks these labels when the bridge supplies them.
  game: optional(gameVersionSchema),
  protocol: optional(picklist(['WCP1', 'WCF1'])),
  instanceId: label,
  status: picklist(['live', 'stale', 'waiting', 'demo', 'paused']),
  source: picklist(['screen', 'demo']),
  snapshot: nullable(snapshotSchema),
  lastSeen: nullable(string()),
  ageSeconds: nullable(pipe(number(), finite())),
  calendar: calendarSchema,
  groupBuff: groupBuffSchema,
  eventCursor: count,
  events: pipe(array(eventSchema), maxLength(500)),
  needsProfile: optional(literal(true)),
  lowFrequency: optional(literal(true)),
  archive: optional(characterArchiveSchema),
  // Published bridges without equipment support remain a supported source of character observations.
  equipment: optional(pipe(array(equipmentSchema), maxLength(10))),
  equipmentError: optional(nullable(pipe(string(), maxLength(2048)))),
  // Published bridges without confirmation results remain supported for their existing observations.
  equipmentSwaps: optional(equipmentSwapsSchema),
  equipmentSwapError: optional(nullable(pipe(string(), maxLength(2048)))),
  // Bridges without offers still provide character observations and equipment history.
  equipmentOffer: optional(nullable(equipmentOfferSchema)),
  equipmentOfferError: optional(nullable(pipe(string(), maxLength(2048)))),
  equipmentComparisons: pipe(array(liveEquipmentComparisonSchema), maxLength(10)),
  equipmentComparisonError: nullable(pipe(string(), maxLength(2048))),
  equipmentLoadout: nullable(equipmentLoadoutSchema),
  equipmentLoadoutError: nullable(pipe(string(), maxLength(2048))),
  inventory: nullable(inventorySnapshotSchema),
  inventoryReceivedAt: nullable(string()),
  inventoryError: nullable(pipe(string(), maxLength(2048))),
  quests: nullable(questSnapshotSchema),
  questsReceivedAt: nullable(string()),
  questsError: nullable(pipe(string(), maxLength(2048))),
  talents: nullable(talentSnapshotSchema),
  talentsReceivedAt: nullable(string()),
  talentsError: nullable(pipe(string(), maxLength(2048))),
  itemStorageRevision: optional(count),
  itemStorageError: optional(nullable(pipe(string(), maxLength(2048)))),
  config: captureSchema,
  error: nullable(string()),
  // Diagnostic reporting is a separate bridge capability. Sources without it still provide character observations.
  connection: optional(nullable(connectionSchema)),
  transfers: optional(pipe(array(transferSchema), maxLength(4))),
})

/** Persisted user choices. Demo forwarding is separate from synthetic capture. */
export const settingsSchema = object({
  enabled: boolean(),
  muted: boolean(),
  quietInCombat: boolean(),
  allowDemo: boolean(),
  levelUp: boolean(),
  zone: boolean(),
  death: boolean(),
  revive: boolean(),
  lootUpgrades: optional(boolean(), true),
  lootMaterials: optional(boolean(), false),
  lootQuestItems: optional(boolean(), false),
  cooldownSeconds: pipe(number(), integer(), minValue(0), maxValue(300)),
})

export type Snapshot = InferOutput<typeof snapshotSchema>
export type CompanionEvent = InferOutput<typeof eventSchema>
export type CaptureSettings = InferOutput<typeof captureSchema>
export type BridgeStatus = InferOutput<typeof bridgeSchema>
export type CompanionSettings = InferOutput<typeof settingsSchema>

export const defaultSettings: CompanionSettings = {
  enabled: true,
  muted: false,
  quietInCombat: true,
  allowDemo: false,
  levelUp: true,
  zone: true,
  death: true,
  revive: true,
  lootUpgrades: true,
  lootMaterials: false,
  lootQuestItems: false,
  cooldownSeconds: 20,
}

/** Main owns this cache. A null bridge or an error means no current game observation. */
export interface CompanionState {
  affinityMilestone?: MilestoneNotice
  game: GameVersion
  settings: CompanionSettings
  bridge: BridgeStatus | null
  error: string | null
  updatedAt: number
  gold: GoldState
  equipmentHistory: EquipmentHistoryState
  levelHistory: LevelHistoryState
  equipmentComparisons: EquipmentComparisonsState
  equipmentLoadouts: EquipmentLoadoutsState
  itemStorage?: ItemStorageSummary
}

export const demoSchema = object({
  enabled: boolean(),
  action: picklist(['none', 'level_up', 'zone', 'death', 'revive', 'combat']),
})

export type DemoRequest = InferOutput<typeof demoSchema>
