import type { Agreement, AgreementGoal } from '../../../shared/wow-agreements'
import type { BridgeStatus } from '../../../shared/wow-companion'

import { safeParse } from 'valibot'
import { describe, expect, it } from 'vitest'

import { agreementCommandSchema, agreementsSchema } from '../../../shared/wow-agreements'
import { loadoutBridgeFixture } from '../../../shared/wow-companion-loadout.test-helper'
import { agreementView, changeAgreement, observeAgreements } from './wow-agreements'

const now = Date.parse('2026-12-12T13:00:00Z')
const stamp = new Date(now).toISOString()
const header = { id: 1, v: 1 as const, guid: 'Player-1', session: 'login', observedAt: now / 1000 }
const skill = { id: 171, name: 'Alchemy', rank: 75, maxRank: 100 }

function source(): BridgeStatus {
  const bridge = loadoutBridgeFixture()
  return {
    ...bridge,
    lastSeen: stamp,
    snapshot: { ...bridge.snapshot!, loginId: 'adventure-1', combatEnds: 0, level: 10, copper: 129999 },
    inventoryReceivedAt: stamp,
    inventory: { ...header, complete: true, bank: 'unknown', source: 'bags', items: [{ itemID: 123, quantity: 5 }] },
    questsReceivedAt: stamp,
    quests: {
      ...header,
      source: 'quest-log',
      log: { complete: true, truncated: false, total: 0, entries: [] },
      completion: {
        source: 'session-events',
        scope: 'unknown',
        complete: false,
        truncated: false,
        total: null,
        ids: [],
        turnIns: [{ questID: 42, observedAt: header.observedAt }],
      },
    },
    archive: { professions: { ...header, section: 'professions', data: { entries: [skill] } } },
  }
}

function active(goal: AgreementGoal): Agreement {
  return {
    id: 'test',
    revision: 1,
    title: 'An agreement',
    target: null,
    mapId: null,
    observedOutside: false,
    status: 'active',
    createdAt: now - 10_000,
    updatedAt: now - 10_000,
    goal,
  }
}

const goals: AgreementGoal[] = [
  { kind: 'level', amount: 10 },
  { kind: 'gold', amount: 12 },
  { kind: 'item', itemId: 123, amount: 5 },
  { kind: 'quest', questId: 42 },
  { kind: 'profession', profession: 'Alchemy', amount: 75 },
  { kind: 'profession', profession: '171', amount: 75 },
]

describe('character agreement tracking', () => {
  it.each(goals)('completes a verified $kind target once and releases its slot', (goal) => {
    const row = active(goal)
    expect(observeAgreements([row], source(), now)).toBe(true)
    expect(row).toMatchObject({ status: 'completed', revision: 2, updatedAt: now })
    expect(observeAgreements([row], source(), now + 100)).toBe(false)
    expect(row.revision).toBe(2)
    expect(safeParse(agreementsSchema, [row]).success).toBe(true)
  })

  it('uses fresh progress records over older profile values and stops on ambiguous evidence', () => {
    const bridge = source()
    const rows = [active({ kind: 'level', amount: 15 }), active({ kind: 'gold', amount: 13 })]
    expect(observeAgreements(rows, bridge, now)).toBe(false)
    expect(agreementView(rows[1]!, bridge, now).progress).toEqual({ current: 12, target: 13 })
    bridge.lowFrequency = true
    bridge.snapshot!.profileObservedAt = now - 6000
    bridge.archive = { progress: { ...header, section: 'progress', data: { level: 15, copper: '130000', moneyEpoch: 'epoch' } } }
    const progress = bridge.archive.progress!
    progress.session = 'other'
    expect(observeAgreements(rows, bridge, now)).toBe(false)
    progress.session = header.session
    progress.observedAt -= 181
    expect(observeAgreements(rows, bridge, now)).toBe(false)
    progress.observedAt = header.observedAt
    bridge.archiveError = 'incomplete'
    expect(observeAgreements(rows, bridge, now)).toBe(false)
    delete bridge.archiveError
    progress.data.moneyEpoch = 'different'
    expect(observeAgreements(rows, bridge, now)).toBe(true)
    expect(rows.map(row => row.status)).toEqual(['completed', 'active'])
    progress.data.moneyEpoch = 'epoch'
    expect(observeAgreements(rows, bridge, now)).toBe(true)
    expect(rows[1]!.status).toBe('completed')
  })

  it('does not extend profile, inventory, profession or quest timestamps on a new heartbeat', () => {
    const bridge = source()
    bridge.lowFrequency = true
    bridge.snapshot!.profileObservedAt = now - 6000
    bridge.inventory!.observedAt -= 181
    bridge.quests!.observedAt -= 181
    bridge.archive!.professions!.observedAt -= 181
    const rows = goals.map(active)
    expect(observeAgreements(rows, bridge, now)).toBe(false)
    for (const row of rows) {
      const view = agreementView(row, bridge, now)
      expect(view.progress).toBeUndefined()
      expect(view.canConfirm).toBe(true)
    }
  })

  it('requires complete bags and a single matched profession with a valid skill rank', () => {
    const rows = [active({ kind: 'item', itemId: 123, amount: 4 }), active({ kind: 'profession', profession: 'Alchemy', amount: 15 })]
    const bridge = source()
    bridge.inventory!.complete = false
    const professions = bridge.archive!.professions!
    professions.data.entries = [skill, { ...skill, id: 999 }]
    expect(observeAgreements(rows, bridge, now)).toBe(false)
    professions.data.entries = [{ ...skill, maxRank: 0 }]
    bridge.inventory!.complete = true
    bridge.inventory!.guid = 'Other'
    expect(observeAgreements(rows, bridge, now)).toBe(false)
    bridge.inventory!.guid = header.guid
    bridge.inventoryError = 'transfer'
    professions.session = 'different'
    professions.data.entries = [skill]
    expect(observeAgreements(rows, bridge, now)).toBe(false)
    bridge.inventoryError = null
    bridge.inventory!.items = [{ itemID: 124, quantity: 999 }]
    expect(agreementView(rows[0]!, bridge, now).progress).toEqual({ current: 0, target: 4 })
  })

  it('ignores account-wide flags, old turn-ins and quests merely ready to hand in', () => {
    const row = active({ kind: 'quest', questId: 42 })
    const bridge = source()
    const quests = bridge.quests!
    quests.completion = {
      source: 'completed-api',
      scope: 'unknown',
      complete: true,
      truncated: false,
      total: 1,
      ids: [42],
      turnIns: [{ questID: 42, observedAt: header.observedAt - 30 }],
    }
    quests.log.total = 1
    quests.log.entries.push({ questID: 42, level: null, title: null, header: null, readyForTurnIn: true, failed: false, objectivesComplete: true, objectives: [] })
    expect(observeAgreements([row], bridge, now)).toBe(false)
    expect(agreementView(row, bridge, now).progress).toEqual({ current: 0, target: 1 })
    quests.completion.turnIns[0]!.observedAt = header.observedAt
    bridge.questsError = 'incomplete'
    expect(observeAgreements([row], bridge, now)).toBe(false)
    bridge.questsError = null
    quests.guid = 'Other'
    expect(observeAgreements([row], bridge, now)).toBe(false)
  })

  it('rejects mixed goals and invalid quantities, and allows editing back to manual mode', () => {
    const create = { operation: 'create' as const, title: 'Supplies', id: 'a', revision: null, target: null }
    for (const amount of [-1, 0, 1.5, Infinity, 256])
      expect(safeParse(agreementCommandSchema, { ...create, goal: { kind: 'level', amount } }).success).toBe(false)
    expect(safeParse(agreementCommandSchema, { ...create, target: 'Town', goal: goals[0] }).success).toBe(false)
    const rows: Agreement[] = []
    expect(changeAgreement(rows, { ...create, goal: goals[0] }, [], undefined, now)).toBe('saved')
    expect(changeAgreement(rows, { ...create, goal: goals[1] }, [], undefined, now)).toBe('stale')
    expect(changeAgreement(rows, { ...create, id: 'b', goal: goals[1] }, [], undefined, now)).toBe('saved')
    expect(rows).toHaveLength(2)
    expect(changeAgreement(rows, { ...create, operation: 'edit', goal: null, revision: 1 }, [], undefined, now)).toBe('saved')
    expect(rows[0]!.goal).toBeUndefined()
    expect(observeAgreements([rows[0]!], source(), now)).toBe(false)
  })
})
