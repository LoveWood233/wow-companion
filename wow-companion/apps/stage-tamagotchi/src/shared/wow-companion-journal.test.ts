import { safeParse } from 'valibot'
import { describe, expect, it } from 'vitest'

import { characterArchiveSchema } from './wow-companion-character-archive'
import { journalBatchSchema } from './wow-companion-journal'

const common = { id: 'visit-1', at: 1796853600, updatedAt: 1796853660, level: 26, map: 63, zone: '灰谷', deaths: 1 }
const death = { ...common, kind: 'outdoor-death', day: '2026-12-10' }
const party = { ...common, kind: 'instance-run', instanceType: 'party', difficultyID: 1, instanceID: 48, completed: true, equipment: [] }

describe('journal transport', () => {
  it('reads older archives and the versioned journal section', () => {
    expect(safeParse(characterArchiveSchema, {}).success).toBe(true)
    const journal = { v: 1, section: 'journal', session: 'session-1', guid: 'Player-1', id: 1, observedAt: common.updatedAt, data: { entries: [party] } }
    expect(safeParse(characterArchiveSchema, { journal }).output).toEqual({ journal })
    expect(safeParse(characterArchiveSchema, { journal: { ...journal, observedAt: common.at - 1 } }).success).toBe(false)
  })

  it('accepts a raid in progress and a cumulative outdoor death count', () => {
    const entries = [{ ...party, instanceType: 'raid', map: 0, completed: false }, { ...death, id: 'day-map', deaths: 3 }]
    expect(safeParse(journalBatchSchema, { entries }).output).toEqual({ entries })
  })

  it.each([
    [party, party],
    [{ ...party, completed: false }],
    [{ ...party, updatedAt: common.at - 1 }],
    [{ ...party, equipment: [1, 2].map(itemID => ({ slot: 1, itemID, name: 'Helmet' })) }],
    [{ ...death, day: '2026-02-30' }],
    [{ ...death, map: 0 }],
    [{ ...death, deaths: 0 }],
    Array.from({ length: 13 }, (_, index) => ({ ...party, id: String(index) })),
  ].map(entries => ({ entries })))('rejects inconsistent or oversized batches ($entries.length rows)', (batch) => {
    expect(safeParse(journalBatchSchema, batch).success).toBe(false)
  })
})
