import type { BridgeStatus, Snapshot } from '../../../shared/wow-companion'
import type { EquipmentRecord } from '../../../shared/wow-companion-equipment'
import type { JournalObservation } from '../../../shared/wow-companion-journal'
import type { LevelHistoryRecord } from '../../../shared/wow-companion-level-history'
import type { MemoryObservation } from '../../../shared/wow-companion-memory'

import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

import { parse } from 'valibot'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { comparisonFixture } from '../../../shared/wow-companion-comparison.test-helper'
import { equipmentSchema } from '../../../shared/wow-companion-equipment'
import { loadoutFixture } from '../../../shared/wow-companion-loadout.test-helper'
import { CompanionMemoryRepository } from './wow-companion-memory'

vi.mock('node:fs/promises', async (importOriginal) => {
  const filesystem = await importOriginal<typeof import('node:fs/promises')>()
  return { ...filesystem, rename: vi.fn(filesystem.rename) }
})

const character = { game: 'retail' as const, account: 'account-1', guid: 'Player-1' }
const scope = { personaId: 'ranger', character }

function level(id: number, value: number, source: LevelHistoryRecord['source'] = 'live'): LevelHistoryRecord {
  return { id, fromLevel: id === 1 ? null : value - 1, level: value, recordedAt: Date.now(), source, durationMs: source === 'live' ? 1000 : null, durationBasis: source === 'live' ? 'complete' : 'unknown' }
}

function observation(seq: number, records: LevelHistoryRecord[], options: { map?: number, event?: number, bridgeId?: string, snapshot?: Partial<Snapshot> } = {}): MemoryObservation {
  const snapshot: Snapshot = {
    v: 3,
    session: 'frames-1',
    seq,
    tick: seq * 100,
    guid: character.guid,
    name: 'Ranger',
    realm: 'Realm',
    level: records.at(-1)?.level ?? 10,
    class: 'HUNTER',
    faction: 'Horde',
    race: 'Blood Elf',
    spec: 1,
    map: options.map ?? 1,
    zone: 'Forest',
    combat: false,
    dead: false,
    online: true,
    account: character.account,
    moneyEpoch: 'money-1',
    copper: 1000,
    earned: 0,
    spent: 0,
    px: null,
    py: null,
    loginId: 'login-1',
    combatEnds: 0,
    ...options.snapshot,
  }
  const bridge: BridgeStatus = {
    instanceId: options.bridgeId ?? 'bridge-1',
    status: 'live',
    source: 'screen',
    snapshot,
    lastSeen: new Date().toISOString(),
    ageSeconds: 0,
    eventCursor: options.event ?? 0,
    events: options.event ? [{ id: options.event, type: 'zone', timestamp: new Date().toISOString(), title: '', detail: '', snapshot, demo: false }] : [],
    equipment: [],
    equipmentComparisons: [],
    equipmentComparisonError: null,
    equipmentLoadout: null,
    equipmentLoadoutError: null,
    inventory: null,
    inventoryReceivedAt: null,
    inventoryError: null,
    quests: null,
    questsReceivedAt: null,
    questsError: null,
    talents: null,
    talentsReceivedAt: null,
    talentsError: null,
    config: { x: 0, y: 0, cellSize: 1, pollMs: 750, paused: false },
    error: null,
  }
  return { game: 'retail', bridge, levels: { characters: [{ account: character.account, guid: character.guid, name: 'Ranger', realm: 'Realm', currentLevel: snapshot.level, firstSeen: Date.now(), lastSeen: Date.now(), records }], storageError: null } }
}

async function visitMaps(repository: CompanionMemoryRepository, records: LevelHistoryRecord[], first: number, last: number, game: MemoryObservation['game'] = 'retail') {
  for (let start = first; start <= last; start += 10) {
    const end = Math.min(start + 9, last)
    const state = observation(end + 1, records, { event: end, map: end + 1000 })
    const event = state.bridge?.events[0]
    if (!state.bridge || !event?.snapshot)
      throw new Error('Missing zone event')
    const frame = event.snapshot
    state.bridge.events = Array.from({ length: end - start + 1 }, (_, offset) => ({
      ...event,
      id: start + offset,
      snapshot: { ...frame, map: start + offset + 1000 },
    }))
    await repository.observe({ ...state, game })
  }
}

function equipment(): EquipmentRecord {
  return parse(equipmentSchema, {
    v: 1,
    id: 1,
    session: 'frames-1',
    guid: character.guid,
    itemID: 123,
    itemGUID: 'Item-123',
    link: 'item:123',
    name: 'Helm',
    type: 'Armor',
    subtype: 'Mail',
    equipLoc: 'INVTYPE_HEAD',
    quality: 4,
    itemLevel: 100,
    requiredLevel: 10,
    stats: [],
    tooltip: [],
    quantity: 1,
    observedAt: 1793600000,
    source: 'bag_added',
    infoComplete: true,
    statsComplete: true,
    tooltipComplete: true,
    truncated: false,
  })
}

describe('companion memory repository', () => {
  let directory: string
  let path: string
  let memory: CompanionMemoryRepository

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-02T04:00:00Z'))
    directory = await mkdtemp(join(tmpdir(), 'wow-companion-wow-memory-'))
    path = join(directory, 'memory.json')
    memory = new CompanionMemoryRepository(path)
    await memory.load()
    await memory.setActivePersona(scope.personaId)
  })

  afterEach(async () => {
    vi.useRealTimers()
    const target = resolve(directory)
    if (!target.startsWith(resolve(tmpdir(), 'wow-companion-wow-memory-')))
      throw new Error('Refusing to remove a path outside the memory test prefix')
    await rm(target, { recursive: true, force: true })
  })

  it('persists three agreements per character and completes only witnessed destinations across logins', async () => {
    const forever = { ...character, game: 'forever' as const }
    const records = [level(1, 10, 'baseline')]
    const observe = async (seq: number, zone: string, map: number, loginId = 'login-1') => {
      await memory.observe({ ...observation(seq, records, { snapshot: { map, zone, loginId, session: loginId } }), game: 'forever' })
    }
    await observe(1, 'Forest', 64)
    const create = (id: string, target: string | null = null) => ({
      character: forever,
      command: { operation: 'create' as const, id, title: id, target, revision: null },
    })
    const first = create('Return to the forest', 'Forest')
    const subjective = create('Watch the sunrise')
    expect(await Promise.all([first, subjective, create('Swim'), create('Fourth')].map(input => memory.changeAgreement(input))))
      .toEqual(['saved', 'saved', 'saved', 'full'])
    expect(await memory.changeAgreement(first)).toBe('saved')
    await observe(2, 'Forest', 64)
    expect((await memory.readAgreements(forever))[0].status).toBe('active')
    await observe(3, 'Coast', 12)
    expect(await memory.changeAgreement({ character: forever, command: { ...first.command, revision: 1, operation: 'complete' } })).toBe('map-required')
    const restarted = new CompanionMemoryRepository(path)
    await restarted.setActivePersona('another-pet')
    expect(await restarted.readAgreements(character)).toEqual([])
    const freshLogin = observation(1, records, { snapshot: { zone: 'Forest', map: 64, session: 'new-session', loginId: 'new-login' } })
    await restarted.observe({ ...freshLogin, game: 'forever', error: 'signal lost' })
    expect((await restarted.readAgreements(forever))[0].status).toBe('active')
    await restarted.observe({ ...freshLogin, game: 'forever' })
    expect((await restarted.readAgreements(forever))[0]).toMatchObject({ status: 'completed', mapId: 64 })
    expect(restarted.read({ personaId: 'another-pet', character: forever }).completedAgreements).toHaveLength(1)
    expect(await restarted.changeAgreement(create('Fourth'))).toBe('saved')
    expect(await restarted.changeAgreement({ character: forever, command: { ...subjective.command, revision: 1, operation: 'edit', title: 'Watch the moonrise' } })).toBe('saved')
    expect(await restarted.changeAgreement({ character: forever, command: { ...subjective.command, revision: 1, operation: 'complete' } })).toBe('stale')
    expect(await restarted.changeAgreement({ character: forever, command: { ...subjective.command, revision: 2, operation: 'complete' } })).toBe('saved')
    expect(await restarted.changeAgreement({ character: forever, command: { ...create('Swim').command, revision: 1, operation: 'cancel' } })).toBe('saved')
    expect((await restarted.readAgreements(forever)).map(row => row.status)).toEqual(['completed', 'completed', 'cancelled', 'active'])
    expect(restarted.readJournal({ character: forever }).progress?.interactions).toBe(0)
  })

  it('keeps progress ephemeral and rejects another character, delayed packets and simulated observations', async () => {
    const records = [level(1, 10, 'baseline')]
    await memory.observe(observation(1, records))
    const goal = { kind: 'level' as const, amount: 15 }
    const command = { operation: 'create' as const, id: 'level', title: 'Reach level 15', revision: null, target: null, goal }
    expect(await memory.changeAgreement({ character, command })).toBe('saved')
    const complete = { character, command: { ...command, operation: 'complete' as const, revision: 1 } }
    expect(await memory.changeAgreement(complete)).toBe('tracking')
    expect((await memory.readAgreements(character))[0]).toMatchObject({ progress: { current: 10, target: 15 }, canConfirm: false })

    const replay = observation(2, records, { snapshot: { level: 15 } })
    const bridge = replay.bridge!
    for (const input of [
      { ...replay, error: 'connection lost' },
      { ...replay, bridge: null },
      { ...replay, bridge: { ...bridge, source: 'demo' as const } },
      { ...replay, bridge: { ...bridge, ageSeconds: 6 } },
      { ...replay, bridge: { ...bridge, lastSeen: new Date(Date.now() - 5100).toISOString() } },
      { ...replay, bridge: { ...bridge, config: { ...bridge.config, paused: true } } },
      observation(2, records, { snapshot: { level: 15, account: 'other-account' } }),
      observation(2, records, { snapshot: { level: 15, guid: 'other-player' } }),
      observation(2, records, { snapshot: { level: 15, loginId: undefined, combatEnds: undefined } }),
      { ...replay, game: 'forever' as const },
    ]) {
      await memory.observe(input)
      expect((await memory.readAgreements(character))[0]?.status).toBe('active')
    }
    await memory.observe(observation(3, records))
    await memory.observe(replay)
    expect((await memory.readAgreements(character))[0]?.status).toBe('active')
    await memory.observe(observation(4, records, { snapshot: { level: 15 } }))
    expect((await memory.readAgreements(character))[0]).toMatchObject({ status: 'completed', revision: 2 })
    expect(await memory.changeAgreement(complete)).toBe('stale')
    const saved = CompanionMemoryRepository.validateBackup(JSON.parse(await memory.serializeBackup()))
    const entry = saved.affinities?.find(item => item.character.guid === character.guid && item.character.account === character.account && item.character.game === character.game)
    expect(entry?.agreements?.[0]?.goal).toEqual(goal)
    expect(entry?.agreements?.[0]).not.toHaveProperty('progress')
    expect(entry?.agreements?.[0]).not.toHaveProperty('canConfirm')
    const restarted = new CompanionMemoryRepository(path)
    expect((await restarted.readAgreements(character))[0]?.status).toBe('completed')
    expect((await restarted.readAdventure(character)).reports[0]?.completed).toEqual(['Reach level 15'])
    vi.setSystemTime(Date.now() + 7 * 86_400_000)
    const nextWeek = await restarted.readAdventure(character)
    expect(nextWeek.reports[0]?.completed).toEqual([])
    expect(nextWeek.reports[1]?.completed).toEqual(['Reach level 15'])
  })

  it('allows explicit confirmation after evidence expires, including a map without claiming a witnessed visit', async () => {
    await memory.observe(observation(1, [level(1, 10, 'baseline')]))
    for (const values of [{ id: 'wallet', target: null, goal: { kind: 'gold' as const, amount: 10 } }, { id: 'map', target: 'Forest' }]) {
      const command = { ...values, operation: 'create' as const, title: values.id, revision: null }
      expect(await memory.changeAgreement({ character, command })).toBe('saved')
    }
    vi.setSystemTime(Date.now() + 6000)
    for (const row of await memory.readAgreements(character)) {
      expect(row.canConfirm).toBe(true)
      expect(row.progress).toBeUndefined()
      const command = { operation: 'complete' as const, title: null, target: null, revision: row.revision, id: row.id }
      expect(await memory.changeAgreement({ character, command })).toBe('saved')
    }
    expect((await memory.readAgreements(character)).map(row => row.status)).toEqual(['completed', 'completed'])
    expect((await memory.readAdventure(character)).reports[0]?.completed).toEqual(['wallet', 'map'])
    expect(memory.read(scope).completedAgreements).toBeUndefined()
  })

  it('browses each character offline and uses historical labels for an archive created before names were saved', async () => {
    const records = [level(1, 10, 'baseline')]
    await memory.observe(observation(1, records))
    await visitMaps(memory, records, 1, 1)
    const other = { ...character, game: 'forever' as const }
    const otherState = observation(1, records, { snapshot: { name: 'River Moon', realm: 'Infinite' } })
    await memory.observe({ ...otherState, game: other.game })
    expect(memory.listJournalCharacters().filter(item => item.online)).toHaveLength(2)
    const restarted = new CompanionMemoryRepository(path)
    await restarted.load()
    expect(restarted.listJournalCharacters()).toEqual(expect.arrayContaining([
      { character: other, name: 'River Moon', realm: 'Infinite', updatedAt: Date.now(), online: false },
      { character, name: 'Ranger', realm: 'Realm', updatedAt: Date.now(), online: false },
    ]))
    expect(restarted.readJournal({ character }).rows).toHaveLength(1)
    expect(restarted.readJournal({ character: other }).rows).toHaveLength(0)
    const unknown = { ...character, account: 'other-account' }
    expect(restarted.readJournal({ character: unknown })).toMatchObject({ progress: null, day: null, rows: [] })
    const backup = CompanionMemoryRepository.validateBackup(JSON.parse(await restarted.serializeBackup()))
    for (const row of backup.affinities!)
      delete row.profile
    await writeFile(path, JSON.stringify(backup))
    const older = new CompanionMemoryRepository(path)
    await older.load()
    expect(older.listJournalCharacters([{ character: other, name: 'River Moon', realm: 'Infinite', updatedAt: 15 }])).toEqual(expect.arrayContaining([
      expect.objectContaining({ character: other, name: 'River Moon', realm: 'Infinite' }),
      expect.objectContaining({ character, name: 'Ranger' }),
    ]))
  })

  it('keeps personal notes local until specifically allowed and invalidates a revoked model ticket', async () => {
    const records = [level(1, 10, 'baseline')]
    await memory.observe(observation(1, records))
    records.push(level(2, 11))
    await memory.observe(observation(2, records))
    const { id, revision } = memory.readJournal({ character }).rows[0]!
    const request = { ...scope, session: 'frames-1', map: 1, instanceType: 'unknown', instanceID: 0 }
    const blank = { note: '', favorite: false, allowNoteRecall: false }
    const privateNote = { ...blank, note: 'Only this note can be shared.', favorite: true }
    const key = { character, id, revision }
    expect(await memory.setJournalAnnotation({ ...key, expected: blank, value: privateNote })).toBe(true)
    expect(await memory.setJournalAnnotation({ ...key, expected: blank, value: { ...blank, note: 'Stale writer' } })).toBe(false)
    const favorites = { ...request, favoritesOnly: true }
    expect(await memory.getJournalRecall(favorites)).not.toHaveProperty('ownerNote')
    const permitted = { ...privateNote, allowNoteRecall: true }
    expect(await memory.setJournalAnnotation({ ...key, expected: privateNote, value: permitted })).toBe(true)
    const recalled = await memory.getJournalRecall(favorites)
    expect(recalled?.ownerNote).toBe(privateNote.note)
    const ticket = { ...favorites, id, token: recalled!.token }
    expect(await memory.checkJournalRecall(ticket)).toBe(true)
    await memory.setJournalAnnotation({ ...key, expected: permitted, value: privateNote })
    expect(await memory.checkJournalRecall(ticket)).toBe(false)
    await memory.setJournalAnnotation({ ...key, expected: privateNote, value: blank })
    expect(await memory.getJournalRecall(favorites)).toBeNull()
    expect(await memory.getJournalRecall(request)).not.toBeNull()
    expect(memory.readJournal({ character }).rows[0]?.annotation).toBeUndefined()
    expect(memory.readJournal({ character }).progress?.interactions).toBe(1)
  })

  it('paginates favorite pages across days, keeps stars separate from saved conversations, and restores them from backup', async () => {
    const levelHistory = [level(1, 10, 'baseline')]
    await memory.observe(observation(1, levelHistory))
    const expected = { note: '', allowNoteRecall: false, favorite: false }
    const ids: string[] = []
    for (let i = 0; i < 22; i++) {
      vi.setSystemTime(new Date(2026, 10, 2 + Math.floor(i / 12), 12, i))
      await memory.observe(observation(i + 2, levelHistory))
      await memory.selectChat({ character, chatSessionId: 'thread', messageId: `turn-${i}`, userText: 'private words', assistantText: 'private reply' })
      const { id, revision } = memory.readJournal({ character }).rows[0]!
      ids.push(id)
      const value = { note: i === 0 ? '🌲'.repeat(500) : '', allowNoteRecall: false, favorite: true }
      expect(await memory.setJournalAnnotation({ character, id, revision, expected, value })).toBe(true)
      if (i === 0) {
        expect(await memory.setJournalAnnotation({ character, id, revision, expected: value, value: { ...value, allowNoteRecall: true } })).toBe(false)
        expect(() => memory.setJournalAnnotation({ character, id, revision, expected: value, value: { ...value, note: '🌲'.repeat(501) } })).toThrow()
      }
    }
    const stored = CompanionMemoryRepository.validateBackup(JSON.parse(await memory.serializeBackup()))
    await writeFile(path, JSON.stringify(stored))
    const restored = new CompanionMemoryRepository(path)
    await restored.load()
    const first = restored.readJournal({ character, favoritesOnly: true })
    const second = restored.readJournal({ character, favoritesOnly: true, after: first.next! })
    expect(first.day).toBeNull()
    expect(first.rows).toHaveLength(20)
    expect(second.rows).toHaveLength(2)
    expect([...first.rows, ...second.rows].map(item => item.id)).toEqual(ids.reverse())
    expect(second.rows.at(-1)?.annotation?.note).toHaveLength(1000)
    expect(restored.readJournal({ character: { ...character, guid: 'Player-else' }, favoritesOnly: true }).rows).toEqual([])
  })

  it('claims a real promotion exactly once in its character login and keeps its original journal entry after a restart', async () => {
    const records = [level(1, 10, 'baseline')]
    await memory.observe(observation(1, records))
    await visitMaps(memory, records, 1, 50)
    const notice = memory.pendingMilestone('retail')!
    expect(notice).toMatchObject({ level: 2, character, loginId: 'login-1' })
    expect(await memory.claimMilestone({ ...notice, loginId: 'different-login' })).toBe(false)
    expect(await Promise.all([memory.claimMilestone(notice), memory.claimMilestone(notice)])).toEqual([true, false])
    const restored = new CompanionMemoryRepository(path)
    await restored.setActivePersona('ranger')
    await restored.observe(observation(52, records))
    expect(restored.pendingMilestone('retail')).toBeUndefined()
    expect(restored.readJournal({ character }).rows.find(row => row.id === 'promotion-2')?.fact).toMatchObject({ level: 2, interactions: 50 })
  })

  it('keeps an unpresented promotion as a journal entry when the next game login begins', async () => {
    const records = [level(1, 10, 'baseline')]
    await memory.observe(observation(1, records))
    await visitMaps(memory, records, 1, 50)
    const notice = memory.pendingMilestone('retail')!
    await memory.observe(observation(52, records, { snapshot: { loginId: 'login-2' } }))
    expect(memory.pendingMilestone('retail')).toBeUndefined()
    expect(await memory.claimMilestone(notice)).toBe(false)
  })

  it('pages tied timestamps around a milestone without duplicate entries after a new interaction', async () => {
    vi.setSystemTime(new Date(2026, 10, 2, 14))
    const records = [level(1, 10, 'baseline')]
    await memory.observe(observation(1, records))
    await visitMaps(memory, records, 1, 51)
    const page = memory.readJournal({ character })
    expect(page).toMatchObject({ day: '2026-11-02', days: ['2026-11-02'], progress: { level: 2, interactions: 1 } })
    expect(page.rows).toHaveLength(20)
    expect((await memory.getJournalRecall({ ...scope, session: 'frames-1', map: 1051, instanceID: 0, instanceType: 'unknown' }))?.fact).toEqual({ kind: 'promotion', level: 2 })
    expect(page.rows.slice(0, 3)).toMatchObject([
      { stage: 2, fact: { kind: 'location', map: 1051 } },
      { id: 'promotion-2', stage: 2, fact: { kind: 'promotion', level: 2, interactions: 50 } },
      { stage: 1, fact: { kind: 'location', map: 1050 } },
    ])
    await visitMaps(memory, records, 52, 52)
    const second = memory.readJournal({ character, day: page.day!, after: page.next! })
    const third = memory.readJournal({ character, day: page.day!, after: second.next! })
    expect(third.next).toBeNull()
    expect(third.rows).toHaveLength(12)
    const focused = memory.readJournal({ character, day: page.day!, focus: third.rows[5]!.id })
    expect(focused.rows.map(item => item.id)).toContain(third.rows[5]!.id)
    expect(focused.rows.map(item => item.id)).not.toContain(page.rows[0]!.id)
    expect(new Set([...page.rows, ...second.rows, ...third.rows].map(row => row.id)).size).toBe(52)
    expect(() => memory.readJournal({ character, day: '2026-02-30' })).toThrow()
    vi.setSystemTime(new Date(2026, 10, 3, 14))
    await memory.observe(observation(54, records))
    await visitMaps(memory, records, 54, 54)
    expect(memory.readJournal({ character })).toMatchObject({ days: ['2026-11-03', '2026-11-02'], day: '2026-11-03', next: null })
    expect(memory.readJournal({ character, day: '2026-11-02', after: 'promotion-6' }).rows).toEqual([])
  })

  it('retains tailored comments with backups and invalidates delayed responses on fact updates and reset', async () => {
    const at = Date.now() / 1000
    const event: JournalObservation = { id: 'field', at, updatedAt: at, level: 10, map: 63, zone: 'Ashenvale', deaths: 1, kind: 'outdoor-death', day: '2026-11-01' }
    async function ingest(repository: CompanionMemoryRepository, deaths: number) {
      const state = observation(deaths, [level(1, 10, 'baseline')])
      state.bridge!.archive = { journal: { v: 1, session: 'frames-1', guid: character.guid, id: deaths, observedAt: at, section: 'journal', data: { entries: [{ ...event, deaths }] } } }
      await repository.observe(state)
    }
    await ingest(memory, 1)
    const first = memory.readJournal({ character })
    expect(first.day).toBe(event.day)
    const { id, revision } = first.rows[0]!
    const key = { character, id, revision, locale: 'zh-Hans', personaKey: 'gentle' }
    const simultaneous = await Promise.all([
      memory.saveJournalComment({ ...key, text: '明天我们再来。' }),
      memory.saveJournalComment({ ...key, text: '另一个窗口的回复。' }),
    ])
    expect(simultaneous).toEqual(['明天我们再来。', '明天我们再来。'])
    expect(memory.getJournalComment({ ...key, locale: 'en' })).toBeNull()
    expect(memory.getJournalComment({ ...key, personaKey: 'brisk' })).toBeNull()
    expect(memory.getJournalComment({ ...key, character: { ...character, account: 'other' } })).toBeNull()
    const backup = CompanionMemoryRepository.validateBackup(JSON.parse(await memory.serializeBackup()))
    await writeFile(path, JSON.stringify(backup))
    const restored = new CompanionMemoryRepository(path)
    await restored.setActivePersona('other')
    expect(restored.getJournalComment(key)).toBe('明天我们再来。')
    await ingest(restored, 2)
    const revised = restored.readJournal({ character }).rows[0]!
    expect(revised.id).toBe(id)
    expect(revised.revision).not.toBe(revision)
    expect(await restored.saveJournalComment({ ...key, text: 'Stale' })).toBeNull()
    expect(restored.getJournalComment(key)).toBeNull()
    expect(await restored.serializeBackup()).not.toContain('明天我们再来')
    expect(await restored.saveJournalComment({ ...key, revision: revised.revision, text: 'New' })).toBe('New')
    expect(restored.readJournal({ character }).progress?.interactions).toBe(1)
    await restored.clear()
    expect(await restored.saveJournalComment({ ...key, revision: revised.revision, text: 'Late' })).toBeNull()
    expect(restored.listJournalCharacters()).toEqual([])
    await ingest(restored, 2)
    expect(restored.readJournal({ character }).rows[0]?.id).toBe(id)
    expect(await restored.saveJournalComment({ ...key, revision: revised.revision, text: 'Before reset' })).toBeNull()
  })

  it('recalls a return to the same map only after witnessing departure, and keeps seven-day delivery receipts across cards and restart', async () => {
    const records = [level(1, 10, 'baseline')]
    const request = { ...scope, session: 'frames-1', map: 63, instanceType: 'none', instanceID: 0 }
    let loginId = 'login-1'
    function outdoor(seq: number, map: number, event?: number) {
      return observation(seq, records, { map, event, snapshot: { instanceType: 'none', loginId } })
    }
    await memory.observe(outdoor(1, 1))
    await memory.observe(outdoor(2, 63, 1))
    expect(await memory.getJournalRecall(request)).toBeNull()
    await memory.observe(outdoor(3, 1))
    await memory.observe(outdoor(4, 63))
    const topic = await memory.getJournalRecall(request)
    expect(topic?.fact).toEqual({ kind: 'location', zone: 'Forest' })
    expect(await memory.getJournalRecall({ ...request, instanceType: 'party' })).toBeNull()
    const ticket = { ...request, id: topic!.id, token: topic!.token }
    expect(await memory.markJournalRecall(ticket)).toBe(false)
    expect(await memory.checkJournalRecall(ticket)).toBe(true)
    await memory.observe(outdoor(5, 1))
    expect(await memory.checkJournalRecall(ticket)).toBe(false)
    // The renderer showed the line just before the map changed; its ACK still belongs to the original visit.
    expect(await memory.markJournalRecall(ticket)).toBe(true)
    expect(await memory.markJournalRecall(ticket)).toBe(false)
    const start = Date.now()
    const restarted = new CompanionMemoryRepository(path)
    await restarted.setActivePersona('mage')
    const mage = { ...request, personaId: 'mage' }
    loginId = 'login-2'
    vi.setSystemTime(start + 7 * 86_400_000 - 1000)
    await restarted.observe(outdoor(6, 1))
    await restarted.observe(outdoor(7, 63))
    expect(await restarted.getJournalRecall(mage)).toBeNull()
    vi.setSystemTime(start + 7 * 86_400_000)
    await restarted.observe(outdoor(8, 1))
    await restarted.observe(outdoor(9, 63))
    const again = await restarted.getJournalRecall(mage)
    expect(again?.id).toBe(topic?.id)
    expect(again?.token).not.toBe(topic?.token)
    expect(await restarted.getJournalRecall(request)).toBeNull()
    expect(await restarted.checkJournalRecall(ticket)).toBe(false)
    await restarted.observe({ game: 'retail', bridge: null })
    await restarted.observe(outdoor(10, 63))
    expect(await restarted.getJournalRecall(mage)).toBeNull()
  })

  describe('proactive journal memories per real game login', () => {
    const foreverCharacter = { ...character, game: 'forever' as const }
    const forest = { ...scope, character: foreverCharacter, map: 63, session: 'frames-1', instanceType: 'none', instanceID: 0 }
    const coast = { ...forest, map: 42 }
    const frame = (seq: number, map: number, options: { event?: number, bridgeId?: string, snapshot?: Partial<Snapshot> } = {}) => ({
      ...observation(seq, [level(1, 10, 'baseline')], { map, ...options, snapshot: { instanceType: 'none', ...options.snapshot } }),
      game: 'forever' as const,
    })

    beforeEach(async () => {
      await memory.observe(frame(1, 1))
      await memory.observe(frame(2, forest.map, { event: 1 }))
      await memory.observe(frame(3, coast.map, { event: 2 }))
      await memory.observe(frame(4, forest.map))
    })

    const openGround = { ...forest, map: 1 }
    async function recordFreshEvent(kind: 'level' | 'equipped-upgrade' | 'promotion') {
      const state = frame(100, openGround.map, { snapshot: { level: 11 } })
      const bridge = state.bridge!
      if (kind === 'level') {
        state.levels!.characters[0]!.records.push(level(2, 11))
      }
      else if (kind === 'equipped-upgrade') {
        const item = { ...equipment(), observedAt: Date.now() / 1000 }
        const comparison = comparisonFixture({ slot: 1, session: item.session, observedAt: item.observedAt })
        comparison.candidate.itemID = item.itemID
        comparison.candidate.name = item.name!
        bridge.equipment = [item]
        bridge.equipmentComparisons = [comparison]
        bridge.equipmentLoadout = loadoutFixture({ session: item.session, guid: foreverCharacter.guid, observedAt: item.observedAt })
        bridge.equipmentLoadout.slots[0]!.item!.itemGUID = item.itemGUID
      }
      else {
        // The two visits in beforeEach already count towards this character's first 50 interactions.
        await visitMaps(memory, [], 3, 50, 'forever')
      }
      await memory.observe(state)
    }

    describe.each(['level', 'equipped-upgrade', 'promotion'] as const)('a recent %s and a past visit', (kind) => {
      it.each(['recent', 'visit'] as const)('spends the only slot on %s when two prechecked responses arrive together', async (first) => {
        await recordFreshEvent(kind)
        const recent = await memory.getJournalRecall(openGround)
        expect(recent?.fact.kind).toBe(kind)
        const recentTicket = { ...openGround, id: recent!.id, token: recent!.token }
        expect(await memory.checkJournalRecall(recentTicket)).toBe(true)
        await memory.observe(frame(101, forest.map, { snapshot: { level: 11 } }))
        const visit = await memory.getJournalRecall(forest)
        expect(visit?.fact.kind).toBe('location')
        const visitTicket = { ...forest, id: visit!.id, token: visit!.token }
        expect(await memory.checkJournalRecall(visitTicket)).toBe(true)
        const tickets = first === 'recent' ? [recentTicket, visitTicket] : [visitTicket, recentTicket]
        expect(await Promise.all(tickets.map(ticket => memory.markJournalRecall(ticket)))).toEqual([true, false])

        // Both topics have fresh evidence again. Neither may start another generation in this login.
        await memory.observe(frame(102, openGround.map, { snapshot: { level: 11 } }))
        expect(await memory.getJournalRecall(openGround)).toBeNull()
        await memory.observe(frame(103, forest.map, { snapshot: { level: 11 } }))
        expect(await memory.getJournalRecall(forest)).toBeNull()
      })
    })

    it('reads recent-event receipts from previous versions with or without a verified login ID', async () => {
      await recordFreshEvent('level')
      const first = await memory.getJournalRecall(openGround)
      const ticket = { ...openGround, id: first!.id, token: first!.token }
      expect(await memory.checkJournalRecall(ticket)).toBe(true)
      expect(await memory.markJournalRecall(ticket)).toBe(true)
      const archive = CompanionMemoryRepository.validateBackup(JSON.parse(await memory.serializeBackup()))
      const receipt = archive.affinities![0]!.recalls![0]!.receipt!
      expect(receipt).toMatchObject({ scene: 'recent', loginId: 'login-1' })
      for (const knownLogin of [true, false]) {
        if (!knownLogin)
          delete receipt.loginId
        await writeFile(path, JSON.stringify(archive))
        const restored = new CompanionMemoryRepository(path)
        await restored.setActivePersona(scope.personaId)
        await restored.observe(frame(101, openGround.map, { snapshot: { level: 11 } }))
        expect(await restored.getJournalRecall(openGround)).toBeNull()
        await restored.observe(frame(102, forest.map, { snapshot: { level: 11 } }))
        const recall = await restored.getJournalRecall(forest)
        if (knownLogin)
          expect(recall).toBeNull()
        else
          expect(recall?.fact.kind).toBe('location')
      }
    })

    it('shares one delivered memory between different places, even with overlapping tickets', async () => {
      const first = await memory.getJournalRecall(forest)
      const firstTicket = { ...forest, id: first!.id, token: first!.token }
      expect(await memory.checkJournalRecall(firstTicket)).toBe(true)
      await memory.observe(frame(5, coast.map))
      const second = await memory.getJournalRecall(coast)
      expect(second?.fact.kind).toBe('location')
      expect(second?.id).not.toBe(first!.id)
      const secondTicket = { ...coast, id: second!.id, token: second!.token }
      expect(await memory.checkJournalRecall(secondTicket)).toBe(true)
      expect(await Promise.all([memory.markJournalRecall(firstTicket), memory.markJournalRecall(secondTicket)])).toEqual([true, false])
      expect(await memory.getJournalRecall(coast)).toBeNull()
      expect(memory.readJournal({ character: foreverCharacter }).progress?.interactions).toBe(2)
      vi.setSystemTime(Date.now() + 8 * 86_400_000)
      await memory.observe(frame(6, coast.map))
      await memory.observe(frame(7, forest.map))
      expect(await memory.getJournalRecall(forest)).toBeNull()
    })

    it('requires a measured login ID even when an older plugin reports a valid return', async () => {
      const olderPlugin = { snapshot: { loginId: undefined, combatEnds: undefined } }
      await memory.observe(frame(5, coast.map, olderPlugin))
      await memory.observe(frame(6, forest.map, olderPlugin))
      expect(await memory.getJournalRecall(forest)).toBeNull()
      await memory.observe(frame(7, coast.map))
      await memory.observe(frame(8, forest.map))
      expect((await memory.getJournalRecall(forest))?.fact.kind).toBe('location')
    })

    it('keeps the limit after a pet change, UI reload, bridge reconnect and desktop restart', async () => {
      const first = await memory.getJournalRecall(forest)
      const ticket = { ...forest, id: first!.id, token: first!.token }
      expect(await memory.checkJournalRecall(ticket)).toBe(true)
      expect(await memory.markJournalRecall(ticket)).toBe(true)
      await memory.setActivePersona('mage')
      const mage = { ...coast, personaId: 'mage' }
      await memory.observe(frame(5, coast.map))
      expect(await memory.getJournalRecall(mage)).toBeNull()

      const reload = { snapshot: { session: 'frames-2' } }
      await memory.observe(frame(1, forest.map, reload))
      await memory.observe(frame(2, coast.map, reload))
      expect(await memory.getJournalRecall({ ...mage, session: 'frames-2' })).toBeNull()

      const reconnect = { ...reload, bridgeId: 'bridge-2' }
      await memory.observe({ game: 'forever', bridge: null })
      await memory.observe(frame(3, forest.map, reconnect))
      await memory.observe(frame(4, coast.map, reconnect))
      expect(await memory.getJournalRecall({ ...mage, session: 'frames-2' })).toBeNull()
      const restarted = new CompanionMemoryRepository(path)
      await restarted.setActivePersona('mage')
      await restarted.observe(frame(5, forest.map, reconnect))
      await restarted.observe(frame(6, coast.map, reconnect))
      expect(await restarted.getJournalRecall({ ...mage, session: 'frames-2' })).toBeNull()

      const nextLogin = { snapshot: { loginId: 'login-2', session: 'frames-new' } }
      await restarted.observe(frame(1, coast.map, nextLogin))
      expect(await restarted.getJournalRecall({ ...mage, session: 'frames-new' })).toBeNull()
      await restarted.observe(frame(2, forest.map, nextLogin))
      expect(await restarted.getJournalRecall({ ...forest, personaId: 'mage', session: 'frames-new' })).toBeNull()
      await restarted.observe(frame(3, coast.map, nextLogin))
      expect((await restarted.getJournalRecall({ ...mage, session: 'frames-new' }))?.fact.kind).toBe('location')
    })

    it('charges a late receipt to its original login and keeps another character independent', async () => {
      const first = await memory.getJournalRecall(forest)
      const oldTicket = { ...forest, id: first!.id, token: first!.token }
      expect(await memory.checkJournalRecall(oldTicket)).toBe(true)
      const nextLogin = { snapshot: { loginId: 'login-2' } }
      await memory.observe(frame(5, forest.map, nextLogin))
      expect(await memory.markJournalRecall(oldTicket)).toBe(true)
      await memory.observe(frame(6, coast.map, nextLogin))
      const second = await memory.getJournalRecall(coast)
      const newTicket = { ...coast, id: second!.id, token: second!.token }
      expect(await memory.checkJournalRecall(newTicket)).toBe(true)
      expect(await memory.markJournalRecall(newTicket)).toBe(true)

      const guid = 'Player-2'
      const snapshot = { guid, loginId: 'login-2' }
      await memory.observe(frame(7, 1, { snapshot }))
      await memory.observe(frame(8, coast.map, { snapshot, event: 3 }))
      await memory.observe(frame(9, 1, { snapshot }))
      await memory.observe(frame(10, coast.map, { snapshot }))
      expect((await memory.getJournalRecall({ ...coast, character: { ...foreverCharacter, guid } }))?.fact.kind).toBe('location')
    })

    it('reads an older delivery receipt without assigning it to a guessed login', async () => {
      const first = await memory.getJournalRecall(forest)
      const ticket = { ...forest, id: first!.id, token: first!.token }
      expect(await memory.checkJournalRecall(ticket)).toBe(true)
      expect(await memory.markJournalRecall(ticket)).toBe(true)
      const archive = CompanionMemoryRepository.validateBackup(JSON.parse(await memory.serializeBackup()))
      const receipt = archive.affinities![0]!.recalls![0]!.receipt!
      expect(receipt.loginId).toBe('login-1')
      delete receipt.loginId
      await writeFile(path, JSON.stringify(archive))
      const restored = new CompanionMemoryRepository(path)
      await restored.setActivePersona(scope.personaId)
      await restored.observe(frame(5, 1))
      await restored.observe(frame(6, forest.map))
      expect(await restored.getJournalRecall(forest)).toBeNull()
      await restored.observe(frame(7, coast.map))
      expect((await restored.getJournalRecall(coast))?.fact.kind).toBe('location')
    })
  })

  it('excludes saved conversations, comments and counts from death and instance recall and requires matching measured identity', async () => {
    const at = Date.now() / 1000
    const records = [level(1, 25, 'baseline')]
    const outdoor = { ...scope, session: 'frames-1', map: 63, instanceID: 0, instanceType: 'none' }
    const inside = { ...outdoor, map: 48, instanceID: 500, instanceType: 'raid' }
    const state = observation(1, records, { map: 63, snapshot: { instanceType: 'none' } })
    const field: JournalObservation = { id: 'field', at, updatedAt: at, level: 25, map: 63, zone: 'Forest', deaths: 37, kind: 'outdoor-death', day: '2026-11-02' }
    const raid: JournalObservation = { id: 'raid-1', at, updatedAt: at, level: 25, deaths: 37, kind: 'instance-run', map: 48, zone: 'Cavern', instanceType: 'raid', instanceID: 500, difficultyID: 1, completed: false, equipment: [] }
    state.bridge!.archive = { journal: { v: 1, session: 'frames-1', guid: character.guid, id: 1, observedAt: at, section: 'journal', data: { entries: [field, raid] } } }
    await memory.observe(state)
    await memory.selectChat({ character, chatSessionId: 'private', messageId: 'message', userText: 'private excerpt', assistantText: 'private reply' })
    const page = memory.readJournal({ character })
    const journalChat = page.rows.find(item => item.fact.kind === 'selected-chat')!
    expect(journalChat.recallEnabled).toBeUndefined()
    expect(await memory.setJournalRecallEnabled({ character, id: journalChat.id, revision: journalChat.revision, enabled: true })).toBe(false)
    const death = page.rows.find(item => item.fact.kind === 'outdoor-death')!
    await memory.saveJournalComment({ character, id: death.id, revision: death.revision, locale: 'en', personaKey: 'mage', text: 'private note' })
    const annotation = { note: 'scope this note to the chosen entry', favorite: false, allowNoteRecall: false }
    expect(await memory.setJournalAnnotation({ character, id: death.id, revision: death.revision, expected: { note: '', favorite: false, allowNoteRecall: false }, value: annotation })).toBe(true)
    const publicResults = await memory.searchJournal({ character, includeNote: true })
    expect(publicResults.map(row => row.id)).not.toContain(journalChat.id)
    expect(JSON.stringify(publicResults)).not.toContain('private')
    expect(JSON.stringify(publicResults)).not.toContain(annotation.note)
    expect((await memory.searchJournal({ character, id: death.id, includeNote: true }))[0]?.note).toBe(annotation.note)
    expect(await memory.searchJournal({ character: { ...character, account: 'elsewhere' }, id: death.id, includeNote: true })).toEqual([])
    const [source] = await memory.searchJournal({ character, kind: 'outdoor-death', term: 'ForesT', day: field.day })
    expect(source?.fact.deaths).toBe(37)
    expect(await memory.journalAnchor(source!.reference)).toEqual({ character, id: death.id, day: field.day })
    expect(await memory.getJournalRecall(outdoor)).toBeNull()
    await memory.observe(observation(2, records, { map: 48, snapshot: { instanceType: 'raid', instanceID: 499 } }))
    expect(await memory.getJournalRecall(inside)).toBeNull()
    await memory.observe(observation(3, records, { map: 48, snapshot: { instanceType: 'raid', instanceID: 500 } }))
    expect((await memory.getJournalRecall(inside))?.fact).toEqual({ kind: 'instance-run', zone: 'Cavern', instanceType: 'raid', completed: false, hadDeaths: true })
    await memory.observe(observation(4, records, { map: 63, snapshot: { instanceType: 'none' } }))
    expect((await memory.getJournalRecall(outdoor))?.fact).toEqual({ kind: 'outdoor-death', zone: 'Forest' })
    expect((await memory.getJournalRecall({ ...outdoor, silentEvents: ['death'] }))?.fact?.kind).not.toBe('outdoor-death')
    expect((await memory.getJournalRecall(outdoor))?.source).toEqual({ reference: source!.reference, day: field.day })
    expect(await memory.getJournalRecall({ ...outdoor, character: { ...character, account: 'another' } })).toBeNull()
    expect(await memory.getJournalRecall({ ...outdoor, session: 'stale' })).toBeNull()
    await memory.observe(observation(5, records, { map: 63, snapshot: { instanceType: 'none', combat: true } }))
    expect(await memory.getJournalRecall(outdoor)).toBeNull()
    // A long loading screen can separate the measured outdoor scene, instance type and eventual numeric instance ID.
    await memory.observe({ game: 'retail', bridge: null })
    vi.setSystemTime(Date.now() + 15_000)
    await memory.observe(observation(6, records, { map: 48, event: 6, snapshot: { instanceType: 'raid', instanceID: null } }))
    expect(await memory.getJournalRecall({ ...inside, instanceID: 0 })).toBeNull()
    await memory.observe(observation(7, records, { map: 48, snapshot: { instanceType: 'raid', instanceID: 500 } }))
    expect((await memory.getJournalRecall(inside))?.fact).toMatchObject({ kind: 'instance-run', completed: false, hadDeaths: true })
    expect(await memory.searchJournal({ character, kind: 'raid', firstClear: true, term: 'Cavern' })).toEqual([])
    const clears = observation(8, records, { map: 48, snapshot: { instanceType: 'raid', instanceID: 500 } })
    const next = Date.now() / 1000
    clears.bridge!.archive = { journal: { v: 1, session: 'frames-1', guid: character.guid, id: 2, observedAt: next, section: 'journal', data: { entries: [
      { ...raid, id: 'first-clear', completed: true, at: next - 1, updatedAt: next - 1, deaths: 3 },
      { ...raid, id: 'later-clear', completed: true, at: next, updatedAt: next, deaths: 1 },
    ] } } }
    await memory.observe(clears)
    const firstClear = await memory.searchJournal({ character, kind: 'raid', firstClear: true, term: 'Cavern' })
    expect(firstClear).toHaveLength(1)
    expect(firstClear[0]?.fact).toMatchObject({ completed: true, deaths: 3 })
  })

  it('honors journal controls and legacy suppression and deletion, preserves progress, and retries a failed delivery write', async () => {
    const records = [level(1, 10, 'baseline')]
    await memory.observe(observation(1, records))
    records.push(level(2, 11))
    await memory.observe(observation(2, records))
    const request = { ...scope, session: 'frames-1', map: 1, instanceType: 'unknown', instanceID: 0 }
    const page = memory.readJournal({ character })
    const { id, revision } = page.rows[0]!
    const choice = { id, revision, character }
    const initial = await memory.getJournalRecall(request)
    expect(initial?.fact).toEqual({ kind: 'level', level: 11 })
    const stale = { ...request, id, token: initial!.token }
    expect(await memory.checkJournalRecall(stale)).toBe(true)
    expect(await memory.setJournalRecallEnabled({ ...choice, enabled: false })).toBe(true)
    expect(memory.readJournal({ character }).rows[0]?.recallEnabled).toBe(false)
    expect(await memory.getJournalRecall(request)).toBeNull()
    expect(await memory.setJournalRecallEnabled({ ...choice, enabled: true })).toBe(true)
    expect(await memory.checkJournalRecall(stale)).toBe(false)
    const legacy = memory.read(scope).entries[0]!
    await memory.suppress({ id: legacy.id, suppressed: true, personaId: scope.personaId })
    expect(await memory.getJournalRecall(request)).toBeNull()
    expect(memory.readJournal({ character }).rows[0]?.recallEnabled).toBeUndefined()
    await memory.suppress({ personaId: scope.personaId, id: legacy.id, suppressed: false })
    const next = await memory.getJournalRecall(request)
    const ticket = { ...request, id, token: next!.token }
    expect(await memory.checkJournalRecall(ticket)).toBe(true)
    vi.mocked(rename).mockRejectedValueOnce(new Error('disk busy'))
    await expect(memory.markJournalRecall(ticket)).rejects.toThrow('memory-write-failed')
    expect(await memory.markJournalRecall(ticket)).toBe(true)
    expect(await memory.getJournalRecall(request)).toBeNull()
    await memory.forget({ personaId: scope.personaId, id: legacy.id })
    expect(await memory.setJournalRecallEnabled({ ...choice, enabled: true })).toBe(false)
    expect(memory.readJournal({ character }).progress).toEqual(page.progress)
    const persisted = CompanionMemoryRepository.validateBackup(JSON.parse(await memory.serializeBackup()))
    expect(persisted.affinities?.[0]?.recalls?.[0]?.receipt?.at).toBe(Date.now())
    await memory.clear()
    expect(await memory.markJournalRecall(stale)).toBe(false)
    expect(await memory.setJournalRecallEnabled({ ...choice, enabled: false })).toBe(false)
  })

  it('counts a live increase or first observed map once and preserves the count across offline time', async () => {
    const records = [level(1, 10, 'baseline')]
    await memory.observe(observation(1, records))
    expect(memory.read(scope).entries).toHaveLength(0)
    records.push(level(2, 11))
    await memory.observe(observation(2, records, { event: 1, map: 2 }))
    expect(memory.read(scope).relationship).toMatchObject({ level: 1, interactions: 2 })
    records.push(level(3, 15, 'gap'))
    await memory.observe(observation(3, records, { event: 1, map: 2 }))
    expect(memory.read(scope).relationship?.interactions).toBe(2)
    records.push(level(4, 16))
    await memory.observe(observation(4, records, { event: 2, map: 2 }))
    expect(memory.read(scope).relationship?.interactions).toBe(3)
    records.push(level(5, 17))
    await memory.observe(observation(5, records, { event: 3, map: 3 }))
    expect(memory.read(scope).relationship?.interactions).toBe(5)
    vi.setSystemTime(new Date('2026-11-04T04:00:00Z'))
    await memory.observe(observation(6, records, { event: 3, map: 3 }))
    expect(memory.read(scope).relationship?.interactions).toBe(5)
    records.push(level(6, 18))
    await memory.observe(observation(7, records, { event: 3, map: 3 }))
    records.push(level(7, 19))
    await memory.observe(observation(8, records, { event: 3, map: 3 }))
    expect(memory.read(scope).relationship).toMatchObject({ level: 1, interactions: 7 })
    const saved = CompanionMemoryRepository.validateBackup(JSON.parse(await readFile(path, 'utf8')))
    expect(saved.affinities?.[0]?.nodes).toHaveLength(7)
  })

  it('merges daily deaths, retains the first party clear and records each raid visit despite missed packets and replays', async () => {
    const at = Date.now() / 1000
    const death = { id: 'field-1', at, updatedAt: at, level: 25, map: 63, zone: 'Ashenvale', deaths: 1, kind: 'outdoor-death', day: '2026-11-02' } as const
    const run = { id: 'party-1', at, updatedAt: at, level: 25, map: 48, zone: 'Blackfathom', deaths: 4, kind: 'instance-run', instanceID: 48, instanceType: 'party', difficultyID: 1, equipment: [{ slot: 5, itemID: 123, name: 'Mail' }], completed: true } as const
    const party: JournalObservation = { ...run, equipment: [...run.equipment] }
    const raid: JournalObservation = { ...party, id: 'raid-1', instanceID: 409, instanceType: 'raid', completed: false, deaths: 0 }
    async function ingest(repository: CompanionMemoryRepository, seq: number, revision: number, entries: JournalObservation[]) {
      const state = observation(seq, [level(1, 25, 'baseline')])
      state.bridge!.archive = { journal: { v: 1, session: 'frames-1', guid: character.guid, id: revision, observedAt: at, section: 'journal', data: { entries } } }
      await repository.observe(state)
    }
    await ingest(memory, 1, 1, [death, party, raid])
    await ingest(memory, 2, 2, [{ ...death, deaths: 3 }, { ...party, id: 'party-2', deaths: 9 }, { ...raid, deaths: 4 }, { ...raid, id: 'raid-2' }])
    await ingest(memory, 3, 1, [death, party, raid])
    const restarted = new CompanionMemoryRepository(path)
    await restarted.setActivePersona('mage')
    await ingest(restarted, 4, 3, [{ ...death, id: 'field-2', day: '2026-11-03', at: at + 86_400, updatedAt: at + 86_400 }])
    // A future entry cannot be proven by today's archive.
    expect(restarted.read(scope).relationship?.interactions).toBe(4)
    vi.setSystemTime(Date.now() + 86_400_000)
    const next = observation(5, [level(1, 25, 'baseline')])
    next.bridge!.archive = { journal: { v: 1, session: 'frames-1', guid: character.guid, id: 4, observedAt: at + 86_400, section: 'journal', data: { entries: [{ ...death, day: '2026-11-03', at: at + 86_400, updatedAt: at + 86_400 }] } } }
    await restarted.observe(next)
    const saved = CompanionMemoryRepository.validateBackup(JSON.parse(await restarted.serializeBackup()))
    expect(saved.affinities?.[0]?.interactions).toBe(5)
    expect(saved.affinities?.[0]?.nodes.map(node => node.fact)).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'outdoor-death', day: death.day, deaths: 3 }),
      expect.objectContaining({ kind: 'instance-run', runId: 'party-1', deaths: 4, equipment: party.equipment }),
      expect.objectContaining({ kind: 'instance-run', runId: 'raid-1', deaths: 4, completed: false }),
      expect.objectContaining({ kind: 'instance-run', runId: 'raid-2', deaths: 0 }),
    ]))
  })

  it('keeps a pending proven upgrade across login and requires the actual acquired copy in the compared slot', async () => {
    const at = Date.now() / 1000
    const first = observation(1, [level(1, 25, 'baseline')])
    const helm = { ...equipment(), observedAt: at }
    const compare = comparisonFixture({ slot: 1, session: helm.session, observedAt: at })
    compare.candidate.itemID = helm.itemID
    compare.candidate.name = 'Helm'
    first.bridge!.equipment = [helm]
    first.bridge!.equipmentComparisons = [compare]
    const old = loadoutFixture({ session: helm.session, guid: character.guid, observedAt: at - 1 })
    first.bridge!.equipmentLoadout = old
    await memory.observe(first)
    expect(memory.read(scope).relationship?.interactions).toBe(0)
    const restarted = new CompanionMemoryRepository(path)
    await restarted.setActivePersona('mage')
    const second = observation(1, [level(1, 25, 'baseline')], { snapshot: { session: 'next-login' } })
    const worn = loadoutFixture({ session: 'next-login', observedAt: at + 1, reason: 'equipment_changed' })
    second.bridge!.equipmentLoadout = worn
    worn.slots[0]!.item!.itemGUID = 'Item-other'
    await restarted.observe(second)
    expect(restarted.read(scope).relationship?.interactions).toBe(0)
    worn.slots[0]!.item!.itemGUID = helm.itemGUID
    await restarted.observe(second)
    await restarted.observe(second)
    expect(restarted.read(scope).relationship?.interactions).toBe(1)
    const saved = CompanionMemoryRepository.validateBackup(JSON.parse(await restarted.serializeBackup()))
    expect(saved.affinities?.[0]?.nodes[0]?.fact).toEqual({ kind: 'equipped-upgrade', name: 'Helm', slot: 1, itemID: 123, itemGUID: helm.itemGUID })
    const request = { character, personaId: 'mage', session: 'next-login', map: 1, instanceType: 'unknown', instanceID: 0 }
    vi.setSystemTime(Date.now() + 1000)
    expect((await restarted.getJournalRecall(request))?.fact).toEqual({ kind: 'equipped-upgrade', item: 'Helm' })
    vi.setSystemTime(Date.now() + 86_400_001)
    await restarted.observe(observation(2, [level(1, 25, 'baseline')], { snapshot: { session: 'next-login' } }))
    expect(await restarted.getJournalRecall(request)).toBeNull()
  })

  it('binds one explicitly selected exchange to a fresh character without exposing it as conversation context', async () => {
    await memory.observe(observation(1, [level(1, 25, 'baseline')]))
    const selected = { character, chatSessionId: 'chat-1', messageId: 'user-1', userText: 'I like Ashenvale.', assistantText: 'Let us stay a while.' }
    expect(memory.journalCharacters()).toEqual([{ character, name: 'Ranger', realm: 'Realm' }])
    expect(await memory.selectChat(selected)).toBe(true)
    expect(await memory.selectChat(selected)).toBe(false)
    expect(memory.read(scope).entries).toEqual([])
    const other = { ...character, guid: 'Player-2' }
    await memory.observe(observation(2, [level(1, 25, 'baseline')], { snapshot: { guid: other.guid } }))
    await expect(memory.selectChat(selected)).rejects.toThrow('memory-game-login-required')
    await expect(memory.selectChat({ ...selected, character: other })).rejects.toThrow('memory-chat-already-bound')
    vi.setSystemTime(Date.now() + 5100)
    expect(memory.journalCharacters()).toEqual([])
    await expect(memory.selectChat({ ...selected, character: other, messageId: 'user-2' })).rejects.toThrow('memory-game-login-required')
    const saved = CompanionMemoryRepository.validateBackup(JSON.parse(await memory.serializeBackup()))
    expect(saved.affinities?.find(row => row.character.guid === character.guid)?.nodes[0]?.fact).toEqual({ kind: 'selected-chat', userText: selected.userText, assistantText: selected.assistantText })
  })

  it('accepts a GUID-verified game equip receipt only for its matching upgrade acquisition', async () => {
    const at = Date.now() / 1000
    const frame = observation(1, [level(1, 25, 'baseline')])
    const item = { ...equipment(), observedAt: at }
    const comparison = comparisonFixture({ slot: 1, session: item.session, observedAt: at })
    comparison.candidate.itemID = item.itemID
    const equipped = { v: 1 as const, kind: 'swap' as const, s: item.session, g: character.guid, id: 1, e: item.id, st: 'equipped' as const, r: 'confirmed' as const, at, slot: comparison.slot, item: item.itemID, old: 99 }
    const bridge = frame.bridge!
    bridge.equipmentSwaps = [equipped]
    bridge.equipment = [{ ...item, itemGUID: null }]
    bridge.equipmentComparisons = [comparison]
    await memory.observe(frame)
    bridge.equipment = [item]
    bridge.equipmentComparisons = [{ ...comparison, assessment: { verdict: 'review', reason: 'unknown_spec' } }]
    await memory.observe(frame)
    bridge.equipmentComparisons = [comparison]
    bridge.equipmentSwaps = [{ ...equipped, e: item.id + 1 }, { ...equipped, id: 2, st: 'declined', r: 'user' }]
    await memory.observe(frame)
    expect(memory.read(scope).relationship?.interactions).toBe(0)
    bridge.equipmentSwaps = [equipped]
    await memory.observe(frame)
    await memory.observe(frame)
    expect(memory.read(scope).relationship?.interactions).toBe(1)
  })

  it('keeps all eighty visits at level one and resets progress when the character reaches level ten', async () => {
    const records = [level(1, 9, 'baseline')]
    await memory.observe(observation(1, records))
    await visitMaps(memory, records, 1, 80)
    expect(memory.read(scope).relationship).toMatchObject({ level: 1, characterLevel: 9, interactions: 80 })
    const restarted = new CompanionMemoryRepository(path)
    await restarted.load()
    await restarted.setActivePersona(scope.personaId)
    await restarted.observe(observation(81, records, { event: 80, map: 1080 }))
    records.push(level(2, 10))
    const levelUp = observation(82, records, { event: 80, map: 1080 })
    await Promise.all([restarted.observe(levelUp), restarted.observe(levelUp)])
    expect(restarted.read(scope).relationship).toMatchObject({ level: 2, characterLevel: 10, interactions: 0 })
    const backup = CompanionMemoryRepository.validateBackup(JSON.parse(await restarted.serializeBackup()))
    const saved = backup.affinities?.[0]
    expect(saved?.nodes).toHaveLength(81)
    expect(saved?.nodes.every(node => node.stage === 1)).toBe(true)
    expect(saved?.promotions).toEqual([expect.objectContaining({ level: 2, interactions: 81, characterLevel: 10 })])
    const afterPromotion = new CompanionMemoryRepository(path)
    await afterPromotion.load()
    await afterPromotion.setActivePersona('mage')
    await afterPromotion.observe(levelUp)
    await afterPromotion.observe(observation(83, records, { event: 81, map: 1081 }))
    expect(afterPromotion.read(scope).relationship).toMatchObject({ level: 2, interactions: 1 })
  })

  it('keeps an earlier map visit in its original stage when a single update also delivers the level gate', async () => {
    const records = [level(1, 9, 'baseline')]
    await memory.observe(observation(1, records))
    await visitMaps(memory, records, 1, 50)
    vi.setSystemTime(Date.now() + 2000)
    records.push(level(2, 10))
    const batch = observation(52, records, { event: 51, map: 1051 })
    const event = batch.bridge?.events[0]
    if (!event?.snapshot)
      throw new Error('Missing earlier visit')
    event.timestamp = new Date(Date.now() - 1000).toISOString()
    event.snapshot = { ...event.snapshot, level: 9 }
    await memory.observe(batch)
    expect(memory.read(scope).relationship).toMatchObject({ level: 2, interactions: 0 })
    const backup = CompanionMemoryRepository.validateBackup(JSON.parse(await memory.serializeBackup()))
    expect(backup.affinities?.[0]?.nodes.slice(-2)).toMatchObject([
      { stage: 1, fact: { kind: 'location', map: 1051 } },
      { stage: 1, fact: { kind: 'level', level: 10 } },
    ])
    expect(backup.affinities?.[0]?.promotions).toEqual([expect.objectContaining({ level: 2, interactions: 52 })])
  })

  it('unlocks from a fresh reconnect level without creating an extra interaction or crediting a stale snapshot', async () => {
    const records = [level(1, 9, 'baseline')]
    await memory.observe(observation(1, records))
    await visitMaps(memory, records, 1, 50)
    const stale = observation(50, records, { event: 49, snapshot: { level: 10 } })
    await memory.observe(stale)
    expect(memory.read(scope).relationship).toMatchObject({ level: 1, interactions: 50 })
    const reconnected = new CompanionMemoryRepository(path)
    await reconnected.setActivePersona('mage')
    records.push(level(2, 10, 'gap'))
    const baseline = observation(1, records, { bridgeId: 'new-bridge' })
    await reconnected.observe(baseline)
    await reconnected.observe(baseline)
    expect(reconnected.read(scope).relationship).toMatchObject({ level: 2, interactions: 0 })
    const backup = CompanionMemoryRepository.validateBackup(JSON.parse(await reconnected.serializeBackup()))
    expect(backup.affinities?.[0]?.nodes).toHaveLength(50)
    expect(backup.affinities?.[0]?.promotions).toHaveLength(1)
  })

  it('starts a level 35 character at one, meets both gates at each promotion, and stops at level six', async () => {
    const records = [level(1, 35, 'baseline')]
    await memory.observe(observation(1, records))
    expect(memory.read(scope).relationship).toMatchObject({ level: 1, interactions: 0 })
    await visitMaps(memory, records, 1, 49)
    expect(memory.read(scope).relationship).toMatchObject({ level: 1, interactions: 49 })
    await visitMaps(memory, records, 50, 50)
    expect(memory.read(scope).relationship).toMatchObject({ level: 2, interactions: 0 })
    await visitMaps(memory, records, 51, 125)
    expect(memory.read(scope).relationship).toMatchObject({ level: 3, interactions: 0 })
    await visitMaps(memory, records, 126, 225)
    expect(memory.read(scope).relationship).toMatchObject({ level: 4, interactions: 0 })
    await visitMaps(memory, records, 226, 350)
    expect(memory.read(scope).relationship).toMatchObject({ level: 4, interactions: 125 })
    records.push(level(2, 40, 'gap'))
    await memory.observe(observation(351, records, { event: 350, map: 1350 }))
    expect(memory.read(scope).relationship).toMatchObject({ level: 5, interactions: 0 })
    records.push(level(3, 50, 'gap'))
    await visitMaps(memory, records, 351, 499)
    expect(memory.read(scope).relationship).toMatchObject({ level: 5, interactions: 149 })
    await visitMaps(memory, records, 500, 501)
    expect(memory.read(scope).relationship?.level).toBe(6)
    const backup = CompanionMemoryRepository.validateBackup(JSON.parse(await memory.serializeBackup()))
    expect(backup.affinities?.[0]?.nodes).toHaveLength(501)
    expect(backup.affinities?.[0]?.nodes.at(-1)?.stage).toBe(6)
    expect(backup.affinities?.[0]?.promotions.map(row => row.level)).toEqual([2, 3, 4, 5, 6])
    expect(backup.entries).toHaveLength(100)
  })

  it('isolates characters, accounts and game versions even when their maps and frame IDs match', async () => {
    const records = [level(1, 35, 'baseline')]
    for (const owner of [character, { ...character, guid: 'Player-2' }, { ...character, account: 'other-account' }, { ...character, game: 'forever' as const }]) {
      expect(memory.read({ ...scope, character: owner }).relationship).toMatchObject({ level: 1, interactions: 0 })
      for (const seq of [1, 2]) {
        const state = observation(seq, records, { event: seq - 1, map: 100, snapshot: { account: owner.account, guid: owner.guid } })
        await memory.observe({ ...state, game: owner.game })
      }
      expect(memory.read({ ...scope, character: owner }).relationship).toMatchObject({ character: owner, interactions: 1 })
    }
    const backup = CompanionMemoryRepository.validateBackup(JSON.parse(await memory.serializeBackup()))
    expect(backup.affinities).toHaveLength(4)
    expect(memory.read(scope).relationship?.interactions).toBe(1)
  })

  it('restores a pending promotion exactly once after a failed atomic save', async () => {
    const records = [level(1, 10, 'baseline')]
    await memory.observe(observation(1, records))
    await visitMaps(memory, records, 1, 49)
    const before = await readFile(path, 'utf8')
    const nextMap = observation(51, records, { event: 50, map: 1050 })
    vi.mocked(rename).mockRejectedValueOnce(new Error('Disk temporarily busy'))
    await memory.observe(nextMap)
    expect(await readFile(path, 'utf8')).toBe(before)
    expect(memory.read(scope).storageError).not.toBeNull()
    await memory.observe(nextMap)
    await memory.flush()
    const restarted = new CompanionMemoryRepository(path)
    await restarted.load()
    expect(restarted.read(scope).relationship).toMatchObject({ level: 2, interactions: 0 })
    const backup = CompanionMemoryRepository.validateBackup(JSON.parse(await restarted.serializeBackup()))
    expect(backup.affinities?.[0]?.nodes).toHaveLength(50)
    expect(backup.affinities?.[0]?.promotions).toHaveLength(1)
  })

  it('keeps legacy memories without treating shared persona points as a character interaction count', async () => {
    const pref = await memory.remember({ personaId: 'ranger', kind: 'preference', text: 'I like exploring.' })
    const old = CompanionMemoryRepository.validateBackup(JSON.parse(await memory.serializeBackup()))
    const legacy = { ...old, relationships: [{ personaId: 'ranger', points: 300, visitedLocations: [], updatedAt: Date.now() }] }
    delete legacy.affinities
    await writeFile(path, JSON.stringify(legacy))
    const restored = new CompanionMemoryRepository(path)
    await restored.load()
    expect(restored.read(scope).storageError).toBeNull()
    expect(restored.read(scope).entries[0]?.id).toBe(pref?.id)
    expect(restored.read(scope).relationship).toMatchObject({ level: 1, interactions: 0 })
    await restored.setActivePersona(scope.personaId)
    const records = [level(1, 35, 'baseline')]
    await restored.observe(observation(1, records))
    await visitMaps(restored, records, 1, 1)
    expect(restored.read(scope).relationship).toMatchObject({ level: 1, interactions: 1 })
    const saved = CompanionMemoryRepository.validateBackup(JSON.parse(await restored.serializeBackup()))
    expect(saved.relationships).toEqual(legacy.relationships)
  })

  it('does not replay existing history after restart, reconnect, missing level capability, or a card switch', async () => {
    const records = [level(1, 10, 'baseline')]
    await memory.observe(observation(1, records))
    records.push(level(2, 11))
    const current = observation(2, records, { event: 1, map: 2 })
    await memory.observe(current)
    const restarted = new CompanionMemoryRepository(path)
    await restarted.load()
    await restarted.setActivePersona('ranger')
    await restarted.observe(current)
    await restarted.observe(observation(3, records, { event: 1, map: 2, bridgeId: 'new-bridge' }))
    expect(restarted.read(scope).relationship?.interactions).toBe(2)
    await restarted.setActivePersona('mage')
    await restarted.observe(observation(3, records, { event: 1, map: 2, bridgeId: 'new-bridge' }))
    expect(restarted.read({ personaId: 'mage' }).entries).toHaveLength(0)
    await restarted.observe(observation(4, records, { event: 2, map: 3, bridgeId: 'new-bridge' }))
    expect(restarted.read({ personaId: 'mage' }).entries).toHaveLength(1)
    expect(restarted.read({ personaId: 'mage' }).relationship).toBeNull()
    expect(restarted.read({ personaId: 'mage', character }).relationship?.interactions).toBe(3)
    expect(restarted.read(scope).relationship?.interactions).toBe(3)
    const missing = new CompanionMemoryRepository(join(directory, 'missing.json'))
    await missing.setActivePersona('ranger')
    const noLevels = observation(1, records)
    delete noLevels.levels
    await missing.observe(noLevels)
    await missing.observe(observation(2, records))
    expect(missing.read(scope).relationship?.interactions).toBe(0)
  })

  it('keeps suppression separate from deletion and prevents forgotten sources from returning', async () => {
    const entry = await memory.remember({ personaId: 'ranger', kind: 'preference', text: 'Quiet during raids.', sourceId: 'chat:1:turn:1' })
    expect(entry).toBeDefined()
    if (!entry)
      throw new Error('Preference was not saved')
    expect(await memory.suppress({ personaId: 'ranger', id: entry.id, suppressed: true })).toBe(true)
    expect(memory.read(scope).entries[0]?.text).toBe('Quiet during raids.')
    expect(memory.read(scope).entries[0]?.suppressed).toBe(true)
    expect(await memory.edit({ personaId: 'mage', id: entry.id, text: 'Changed.' })).toBe(false)
    expect(await memory.forget({ personaId: 'mage', id: entry.id })).toBe(false)
    expect(memory.read({ personaId: 'mage' }).entries).toHaveLength(0)
    expect(await memory.forget({ personaId: 'ranger', id: entry.id })).toBe(true)
    const restarted = new CompanionMemoryRepository(path)
    await restarted.load()
    expect(await restarted.remember({ personaId: 'ranger', kind: 'preference', text: 'Quiet during raids.', sourceId: 'chat:1:turn:1' })).toBeUndefined()
    expect(restarted.read(scope).entries).toHaveLength(0)
    expect(await restarted.remember({ personaId: 'ranger', kind: 'preference', text: 'Quiet during raids.', sourceId: 'chat:2:turn:1' })).toBeDefined()
  })

  it('forgets a game fact without rolling back growth and ignores its replay after restart', async () => {
    const records = [level(1, 10, 'baseline')]
    await memory.observe(observation(1, records))
    records.push(level(2, 11))
    const current = observation(2, records)
    await memory.observe(current)
    const entry = memory.read(scope).entries[0]!
    await memory.forget({ personaId: 'ranger', id: entry.id })
    const restarted = new CompanionMemoryRepository(path)
    await restarted.load()
    await restarted.setActivePersona('ranger')
    await restarted.observe(current)
    expect(restarted.read(scope).entries).toHaveLength(0)
    expect(restarted.read(scope).relationship?.interactions).toBe(1)
  })

  it('retains one hundred ordinary entries per card while preserving preferences and explicit equipment collections', async () => {
    await memory.remember({ personaId: 'ranger', kind: 'preference', text: 'Exploration.' })
    const collected = await memory.remember({ personaId: 'ranger', kind: 'experience', text: 'An important trip.', collected: true })
    const gear = await memory.collectEquipment({ personaId: 'ranger', character, record: equipment() })
    await Promise.all(Array.from({ length: 101 }, (_, index) => memory.remember({ personaId: 'ranger', character, kind: 'experience', text: `Trip ${index}` })))
    await memory.remember({ personaId: 'mage', kind: 'experience', text: 'Another card.' })
    const entries = memory.read(scope).entries
    expect(entries.filter(entry => entry.kind !== 'preference' && !entry.collected)).toHaveLength(100)
    expect(entries.some(entry => entry.text === 'Trip 0')).toBe(false)
    expect(entries.some(entry => entry.text === 'Trip 100')).toBe(true)
    expect(entries.some(entry => entry.id === collected?.id)).toBe(true)
    expect(entries.some(entry => entry.id === gear.id)).toBe(true)
    expect(entries.some(entry => entry.kind === 'preference')).toBe(true)
    expect(memory.read({ personaId: 'mage' }).entries).toHaveLength(1)
    const otherCharacter = { ...character, guid: 'Player-2' }
    expect(memory.read({ personaId: 'ranger', character: otherCharacter }).entries).toHaveLength(2)
  })

  it('never automatically copies equipment observations into long-term memory', async () => {
    const records = [level(1, 10, 'baseline')]
    const initial = observation(1, records)
    if (!initial.bridge)
      throw new Error('Missing test bridge')
    initial.bridge.equipment = [equipment()]
    await memory.observe(initial)
    await memory.observe({ ...initial, bridge: { ...initial.bridge, snapshot: { ...initial.bridge.snapshot!, seq: 2, tick: 200 } } })
    expect(memory.read(scope).entries).toHaveLength(0)
    expect(memory.read(scope).relationship?.interactions).toBe(0)
    const saved = await memory.collectEquipment({ personaId: 'ranger', character, record: equipment() })
    expect(memory.read(scope).entries[0]?.collected).toBe(true)
    expect(memory.read(scope).entries[0]?.gameSessionId).toBeNull()
    await memory.collect({ personaId: 'ranger', id: saved.id, collected: false })
    expect(memory.read(scope).entries).toHaveLength(0)
  })

  it('binds goals to real login IDs, retains them across reload, and expires them on a new game login', async () => {
    const records = [level(1, 10, 'baseline')]
    await memory.observe(observation(1, records))
    const goal = await memory.remember({ personaId: 'ranger', character, kind: 'session-goal', text: 'Reach the next town.', gameSessionId: 'login-1', chatSessionId: 'chat-thread-1' })
    expect(goal?.expired).toBe(false)
    await memory.observe(observation(2, records, { snapshot: { session: 'frames-2' } }))
    expect(memory.read(scope).entries[0]?.expired).toBe(false)
    await memory.observe(observation(3, records, { snapshot: { session: 'frames-3', loginId: 'login-2' } }))
    expect(memory.read(scope).entries[0]?.expired).toBe(true)
    await expect(memory.remember({ personaId: 'ranger', character, kind: 'session-goal', text: 'Stale goal.', gameSessionId: 'login-1' })).rejects.toThrow('memory-game-login-required')
    expect(memory.read(scope).relationship?.interactions).toBe(0)
  })

  it('does not substitute a decoder session for missing login telemetry', async () => {
    const legacy = observation(1, [level(1, 10, 'baseline')])
    if (!legacy.bridge?.snapshot)
      throw new Error('Missing test snapshot')
    delete legacy.bridge.snapshot.loginId
    delete legacy.bridge.snapshot.combatEnds
    await memory.observe(legacy)
    await expect(memory.remember({ personaId: 'ranger', character, kind: 'session-goal', text: 'A goal.', gameSessionId: 'frames-1' })).rejects.toThrow('memory-game-login-required')
    const saved = CompanionMemoryRepository.validateBackup(JSON.parse(await memory.serializeBackup()))
    expect(saved.cursors[0]?.gameSessionId).toBeNull()
  })

  it('invalidates queued work and clears character interactions with all other memory data', async () => {
    const records = [level(1, 10, 'baseline')]
    await memory.observe(observation(1, records))
    records.push(level(2, 11))
    await memory.observe(observation(2, records))
    expect(memory.read(scope).entries).toHaveLength(1)
    expect(memory.read(scope).relationship?.interactions).toBe(1)
    const pending = memory.remember({ personaId: 'ranger', kind: 'preference', text: 'An old queued write.' })
    const cleared = memory.clear()
    const results = await Promise.allSettled([pending, cleared])
    expect(results[0].status).toBe('rejected')
    expect(results[1].status).toBe('fulfilled')
    expect(memory.read(scope).relationship).toMatchObject({ level: 1, interactions: 0 })
    const archive = CompanionMemoryRepository.validateBackup(JSON.parse(await memory.serializeBackup()))
    expect(archive.entries).toHaveLength(0)
    expect(archive.relationships).toHaveLength(0)
    expect(archive.seenSources).toHaveLength(0)
    expect(archive.cursors).toHaveLength(0)
    expect(archive.rewards).toHaveLength(0)
  })

  it('preserves corrupt files and reports a real write failure without producing a partial backup', async () => {
    const corruptPath = join(directory, 'corrupt.json')
    await writeFile(corruptPath, '{broken', 'utf8')
    const corrupt = new CompanionMemoryRepository(corruptPath)
    await corrupt.load()
    await expect(corrupt.remember({ personaId: 'ranger', kind: 'preference', text: 'No overwrite.' })).rejects.toThrow('memory-storage-blocked')
    expect(await readFile(corruptPath, 'utf8')).toBe('{broken')
    expect(corrupt.read(scope).storageError).not.toBeNull()
    const collisionPath = join(directory, 'collision.json')
    const collision = new CompanionMemoryRepository(collisionPath)
    await collision.load()
    await mkdir(collisionPath)
    await expect(collision.remember({ personaId: 'ranger', kind: 'preference', text: 'Retry after fixing storage.' })).rejects.toThrow('memory-write-failed')
    await expect(collision.serializeBackup()).rejects.toThrow('memory-backup-unavailable')
  })

  it('preserves the previous durable snapshot when atomic replacement fails and retries all pending facts', async () => {
    await memory.remember({ personaId: 'ranger', kind: 'preference', text: 'Previously saved.' })
    const previous = await readFile(path, 'utf8')
    vi.mocked(rename).mockRejectedValueOnce(new Error('Replacement temporarily unavailable'))
    await expect(memory.remember({ personaId: 'ranger', kind: 'preference', text: 'Keep the pending change.' })).rejects.toThrow('memory-write-failed')
    expect(await readFile(path, 'utf8')).toBe(previous)
    expect(memory.read(scope).storageError).not.toBeNull()
    const recovered = CompanionMemoryRepository.validateBackup(JSON.parse(await memory.serializeBackup()))
    expect(recovered.entries.map(entry => entry.text)).toEqual(['Previously saved.', 'Keep the pending change.'])
    expect(memory.read(scope).storageError).toBeNull()
  })

  it('rejects edits of witnessed and collected game facts without changing their records or saved bytes', async () => {
    const records = [level(1, 10, 'baseline')]
    await memory.observe(observation(1, records))
    records.push(level(2, 11))
    await memory.observe(observation(2, records))
    const upgrade = memory.read(scope).entries[0]!
    const collected = await memory.collectEquipment({ personaId: 'ranger', character, record: equipment(), text: 'Kept for its appearance.' })
    const before = await memory.serializeBackup()
    expect(await memory.edit({ personaId: 'ranger', id: upgrade.id, text: 'I reached level 255.' })).toBe(false)
    expect(await memory.edit({ personaId: 'ranger', id: collected.id, text: 'A different item.' })).toBe(false)
    const after = memory.read(scope).entries
    expect(after.find(entry => entry.id === upgrade.id)).toEqual(upgrade)
    expect(after.find(entry => entry.id === collected.id)).toEqual(collected)
    expect(await readFile(path, 'utf8')).toBe(before)
  })

  it('rejects whitespace-only text before it changes memory data or consumes source receipts', async () => {
    const original = await memory.remember({ personaId: 'ranger', kind: 'preference', text: 'Keep this preference.' })
    if (!original)
      throw new Error('Preference was not saved')
    const before = await memory.serializeBackup()
    for (const [index, text] of ['   ', '\n\t', '\u3000'].entries()) {
      expect(() => memory.remember({ personaId: 'ranger', kind: 'preference', text, sourceId: `blank-${index}` })).toThrow()
      expect(() => memory.edit({ personaId: 'ranger', id: original.id, text })).toThrow()
    }
    expect(memory.read(scope).entries).toEqual([original])
    expect(await readFile(path, 'utf8')).toBe(before)
    expect(await memory.remember({ personaId: 'ranger', kind: 'preference', text: 'A valid retry.', sourceId: 'blank-0' })).toBeDefined()
  })

  it('deduplicates normalized preferences and keeps both source aliases forgotten across a restart', async () => {
    const first = { personaId: 'ranger', kind: 'preference' as const, text: 'ＱＵＩＥＴ　ＤＵＲＩＮＧ　ＲＡＩＤＳ', sourceId: 'preference-original' }
    const alias = { ...first, text: 'quiet \t during \n raids', sourceId: 'preference-alias' }
    const saved = await memory.remember(first)
    const duplicate = await memory.remember(alias)
    expect(saved).toBeDefined()
    expect(duplicate?.id).toBe(saved?.id)
    expect(memory.read(scope).entries).toHaveLength(1)
    if (!saved)
      throw new Error('Preference was not saved')
    await memory.forget({ personaId: 'ranger', id: saved.id })
    const restarted = new CompanionMemoryRepository(path)
    await restarted.load()
    expect(await restarted.remember(first)).toBeUndefined()
    expect(await restarted.remember(alias)).toBeUndefined()
    expect(restarted.read(scope).entries).toHaveLength(0)
  })

  it('deduplicates a goal for the same login and expires only that character previous goal when its goal changes', async () => {
    const records = [level(1, 10, 'baseline')]
    const otherCharacter = { ...character, guid: 'Player-2' }
    const otherObservation = observation(1, records, { snapshot: { guid: otherCharacter.guid, loginId: 'login-other' } })
    if (otherObservation.levels)
      otherObservation.levels.characters = otherObservation.levels.characters.map(row => ({ ...row, guid: otherCharacter.guid }))
    await memory.observe(otherObservation)
    const otherGoal = await memory.remember({ personaId: 'ranger', character: otherCharacter, kind: 'session-goal', text: 'Explore the forest.', gameSessionId: 'login-other', sourceId: 'other-goal' })
    await memory.observe(observation(1, records))
    const original = await memory.remember({ personaId: 'ranger', character, kind: 'session-goal', text: 'Reach the town.', gameSessionId: 'login-1', sourceId: 'goal-original' })
    const duplicate = await memory.remember({ personaId: 'ranger', character, kind: 'session-goal', text: 'REACH  THE TOWN.', gameSessionId: 'login-1', sourceId: 'goal-alias' })
    expect(duplicate?.id).toBe(original?.id)
    expect(memory.read(scope).entries).toHaveLength(1)
    const current = await memory.remember({ personaId: 'ranger', character, kind: 'session-goal', text: 'Collect some herbs.', gameSessionId: 'login-1', sourceId: 'goal-current' })
    const all = memory.read({ personaId: 'ranger' }).entries
    expect(all.find(entry => entry.id === original?.id)?.expired).toBe(true)
    expect(all.find(entry => entry.id === current?.id)?.expired).toBe(false)
    expect(all.find(entry => entry.id === otherGoal?.id)?.expired).toBe(false)
    expect(all).toHaveLength(3)
    expect(memory.read(scope).relationship?.interactions).toBe(0)
  })

  it('keeps separate user experiences across messages instead of promoting or merging them as lasting preferences', async () => {
    const first = await memory.remember({ personaId: 'ranger', character, kind: 'experience', text: 'This armor took a long time to find.', sourceId: 'experience-1' })
    const second = await memory.remember({ personaId: 'ranger', character, kind: 'experience', text: 'This armor took a long time to find.', sourceId: 'experience-2' })
    expect(first?.id).not.toBe(second?.id)
    const entries = memory.read(scope).entries
    expect(entries).toHaveLength(2)
    expect(entries.every(entry => entry.kind === 'experience' && !entry.collected && entry.fact === null)).toBe(true)
    expect(memory.read(scope).relationship?.interactions).toBe(0)
  })

  it('does not revive a pruned goal through either source alias or replace the current goal during replay', async () => {
    await memory.observe(observation(1, [level(1, 10, 'baseline')]))
    const first = { personaId: 'ranger', character, kind: 'session-goal' as const, text: 'An early goal.', gameSessionId: 'login-1', sourceId: 'early-original' }
    const alias = { ...first, sourceId: 'early-alias' }
    await memory.remember(first)
    await memory.remember(alias)
    await Promise.all(Array.from({ length: 100 }, (_, index) => memory.remember({ ...first, text: `Goal ${index}`, sourceId: `goal-${index}` })))
    expect(memory.read(scope).entries).toHaveLength(100)
    expect(memory.read(scope).entries.some(entry => entry.text === first.text)).toBe(false)
    const restarted = new CompanionMemoryRepository(path)
    await restarted.load()
    expect(await restarted.remember(first)).toBeUndefined()
    expect(await restarted.remember(alias)).toBeUndefined()
    expect(restarted.read(scope).entries).toHaveLength(100)
    expect(restarted.read(scope).entries.filter(entry => !entry.expired).map(entry => entry.text)).toEqual(['Goal 99'])
  })

  it('uses the default capacity for original version 1 archives and persists a persona limit without deleting memories', async () => {
    await memory.remember({ personaId: 'ranger', kind: 'preference', text: 'Keep this preference.' })
    const original = JSON.parse(await readFile(path, 'utf8'))
    expect(original.capacities).toBeUndefined()
    expect(original.noticeReceipts).toBeUndefined()
    const restarted = new CompanionMemoryRepository(path)
    await restarted.load()
    expect(restarted.read(scope).capacity).toEqual({ limit: 1000, used: 1, full: false })
    await restarted.setLimit({ personaId: 'ranger', limit: 2000 })
    const updated = new CompanionMemoryRepository(path)
    await updated.load()
    expect(updated.read(scope).capacity).toEqual({ limit: 2000, used: 1, full: false })
    expect(updated.read(scope).entries[0]?.text).toBe('Keep this preference.')
    expect(updated.read({ personaId: 'another-card' }).capacity).toEqual({ limit: 1000, used: 0, full: false })
    for (const limit of [0, 99, 100.5, 100_001, Number.NaN])
      expect(() => updated.setLimit({ personaId: 'ranger', limit })).toThrow()
    expect(updated.read(scope).capacity?.limit).toBe(2000)
  })

  it('refuses only new long-term entries when full and preserves deduplication, editing and retry after expansion', async () => {
    await memory.setLimit({ personaId: 'ranger', limit: 100 })
    const first = await memory.remember({ personaId: 'ranger', kind: 'preference', text: 'Preference 0', sourceId: 'original' })
    if (!first)
      throw new Error('Preference was not saved')
    await Promise.all(Array.from({ length: 99 }, (_, index) => memory.remember({ personaId: 'ranger', kind: 'preference', text: `Preference ${index + 1}` })))
    const before = await memory.serializeBackup()
    expect(memory.read(scope).capacity).toEqual({ limit: 100, used: 100, full: true })
    await expect(memory.remember({ personaId: 'ranger', kind: 'preference', text: 'Overflow preference.', sourceId: 'retry-after-expansion' })).rejects.toThrow('memory-capacity-full')
    expect(await readFile(path, 'utf8')).toBe(before)
    expect((await memory.remember({ personaId: 'ranger', kind: 'preference', text: 'PREFERENCE 0', sourceId: 'alias-at-capacity' }))?.id).toBe(first.id)
    expect(await memory.edit({ personaId: 'ranger', id: first.id, text: 'An edited preference.' })).toBe(true)
    expect(await memory.collect({ personaId: 'ranger', id: first.id, collected: true })).toBe(true)
    await memory.remember({ personaId: 'ranger', character, kind: 'experience', text: 'An ordinary experience still fits.' })
    expect(memory.read(scope).entries).toHaveLength(101)
    await memory.setLimit({ personaId: 'ranger', limit: 101 })
    expect(await memory.remember({ personaId: 'ranger', kind: 'preference', text: 'Overflow preference.', sourceId: 'retry-after-expansion' })).toBeDefined()
    expect(memory.read(scope).capacity).toEqual({ limit: 101, used: 101, full: true })
    expect(memory.read(scope).storageError).toBeNull()
  })

  it('counts collections once and across a persona characters while protecting existing entries after a limit reduction', async () => {
    await Promise.all(Array.from({ length: 100 }, (_, index) => memory.remember({ personaId: 'ranger', kind: 'preference', text: `Preference ${index}` })))
    const ordinary = await memory.remember({ personaId: 'ranger', character, kind: 'experience', text: 'An ordinary battle.' })
    if (!ordinary)
      throw new Error('Experience was not saved')
    const collected = await memory.collectEquipment({ personaId: 'ranger', character, record: equipment(), text: 'Keep this equipment.' })
    await memory.setLimit({ personaId: 'ranger', limit: 100 })
    expect(memory.read({ personaId: 'ranger', character: { ...character, guid: 'another-character' } }).capacity).toEqual({ limit: 100, used: 101, full: true })
    expect(memory.read(scope).entries).toHaveLength(102)
    await expect(memory.collect({ personaId: 'ranger', id: ordinary.id, collected: true })).rejects.toThrow('memory-capacity-full')
    await expect(memory.collectEquipment({ personaId: 'ranger', character, record: { ...equipment(), id: 2 }, text: 'Another item.' })).rejects.toThrow('memory-capacity-full')
    expect((await memory.collectEquipment({ personaId: 'ranger', character, record: equipment(), text: 'Duplicate item.' })).id).toBe(collected.id)
    expect(memory.read(scope).entries.find(entry => entry.id === ordinary.id)?.collected).toBe(false)
    expect(await memory.collect({ personaId: 'ranger', id: collected.id, collected: false })).toBe(true)
    expect(memory.read(scope).capacity?.used).toBe(100)
    const preference = memory.read(scope).entries.find(entry => entry.kind === 'preference')!
    expect(await memory.forget({ personaId: 'ranger', id: preference.id })).toBe(true)
    expect(await memory.collect({ personaId: 'ranger', id: ordinary.id, collected: true })).toBe(true)
    expect(memory.read(scope).capacity?.used).toBe(100)
    expect(await memory.remember({ personaId: 'another-card', kind: 'preference', text: 'An independent preference.' })).toBeDefined()
    expect(memory.read({ personaId: 'another-card' }).capacity?.used).toBe(1)
  })

  it('claims each notice once per local day across simultaneous windows, process restarts and clock rollback', async () => {
    const request = { personaId: 'ranger', kind: 'context-limited' as const }
    expect(await Promise.all([memory.claimNotice(request), memory.claimNotice(request)])).toEqual([true, false])
    expect(await memory.claimNotice({ ...request, kind: 'capacity-full' })).toBe(false)
    const restarted = new CompanionMemoryRepository(path)
    await restarted.load()
    expect(await restarted.claimNotice(request)).toBe(false)
    expect(await restarted.claimNotice({ ...request, personaId: 'another-card' })).toBe(true)
    vi.setSystemTime(new Date('2026-11-03T04:00:00Z'))
    expect(await restarted.claimNotice(request)).toBe(true)
    vi.setSystemTime(new Date('2026-11-02T04:00:00Z'))
    expect(await restarted.claimNotice(request)).toBe(false)
    const backup = CompanionMemoryRepository.validateBackup(JSON.parse(await restarted.serializeBackup()))
    expect(backup.noticeReceipts).toHaveLength(2)
  })

  it('requires actual full capacity for a capacity notice and permits it once independently from the context notice', async () => {
    await memory.setLimit({ personaId: 'ranger', limit: 100 })
    await Promise.all(Array.from({ length: 100 }, (_, index) => memory.remember({ personaId: 'ranger', kind: 'preference', text: `Preference ${index}` })))
    expect(await memory.claimNotice({ personaId: 'ranger', kind: 'context-limited' })).toBe(true)
    expect(await memory.claimNotice({ personaId: 'ranger', kind: 'capacity-full' })).toBe(true)
    expect(await memory.claimNotice({ personaId: 'ranger', kind: 'capacity-full' })).toBe(false)
    await memory.setLimit({ personaId: 'ranger', limit: 200 })
    vi.setSystemTime(new Date('2026-11-03T04:00:00Z'))
    expect(await memory.claimNotice({ personaId: 'ranger', kind: 'capacity-full' })).toBe(false)
  })

  it('grants no notice on a failed atomic write and retries after storage recovery', async () => {
    await memory.remember({ personaId: 'ranger', kind: 'preference', text: 'A durable preference.' })
    const previous = await readFile(path, 'utf8')
    const request = { personaId: 'ranger', kind: 'context-limited' as const }
    vi.mocked(rename).mockRejectedValueOnce(new Error('Replacement temporarily unavailable'))
    await expect(memory.claimNotice(request)).rejects.toThrow('memory-write-failed')
    expect(await readFile(path, 'utf8')).toBe(previous)
    expect(await memory.claimNotice(request)).toBe(true)
    expect(await memory.claimNotice(request)).toBe(false)
    expect(memory.read(scope).storageError).toBeNull()
  })

  it('validates and backs up capacity policy and notice receipts, then resets both with all data', async () => {
    await memory.setLimit({ personaId: 'ranger', limit: 200 })
    await memory.claimNotice({ personaId: 'ranger', kind: 'context-limited' })
    const backup = CompanionMemoryRepository.validateBackup(JSON.parse(await memory.serializeBackup()))
    expect(backup.capacities).toEqual([{ personaId: 'ranger', limit: 200 }])
    expect(backup.noticeReceipts?.[0]?.kind).toBe('context-limited')
    expect(() => CompanionMemoryRepository.validateBackup({ ...backup, capacities: [{ personaId: 'ranger', limit: 0 }] })).toThrow()
    expect(() => CompanionMemoryRepository.validateBackup({ ...backup, capacities: [...backup.capacities!, ...backup.capacities!] })).toThrow()
    expect(() => CompanionMemoryRepository.validateBackup({ ...backup, noticeReceipts: [...backup.noticeReceipts!, ...backup.noticeReceipts!] })).toThrow()
    await memory.clear()
    expect(memory.read(scope).capacity).toEqual({ limit: 1000, used: 0, full: false })
    expect(await memory.claimNotice({ personaId: 'ranger', kind: 'context-limited' })).toBe(true)
    const empty = CompanionMemoryRepository.validateBackup(JSON.parse(await memory.serializeBackup()))
    expect(empty.capacities).toBeUndefined()
    expect(empty.entries).toHaveLength(0)
  })
})
