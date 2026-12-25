import type { BridgeStatus } from '../../../shared/wow-companion'
import type { CharacterAffinityArchive } from '../../../shared/wow-companion-memory'

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { parse } from 'valibot'
import { describe, expect, it, onTestFinished } from 'vitest'

import { adventureSchema } from '../../../shared/wow-adventure'
import { loadoutBridgeFixture } from '../../../shared/wow-companion-loadout.test-helper'
import { changeAdventure, claimAdventure, observeAdventure, readAdventure } from './wow-adventure'
import { CompanionMemoryRepository } from './wow-companion-memory'

const thursday = Date.parse('2026-12-10T07:00:00+08:00')

function fixture(now = thursday) {
  const bridge = loadoutBridgeFixture()
  const player = bridge.snapshot!
  player.loginId = 'real-login'
  player.combatEnds = 0
  const character = { game: 'retail' as const, account: player.account, guid: player.guid }
  const row: CharacterAffinityArchive = { character, level: 1, interactions: 0, characterLevel: 80, updatedAt: now, nodes: [], promotions: [] }
  const bags: NonNullable<BridgeStatus['inventory']> = { v: 1, guid: player.guid, session: player.session, id: 1, observedAt: Math.floor(now / 1000), source: 'bags', bank: 'unknown', complete: true, items: [{ itemID: 9, quantity: 2 }] }
  const observe = (stamp = now) => observeAdventure(row, bridge, player, stamp)
  const claim = () => claimAdventure(row, bridge, player.loginId!, now)
  const read = (stamp = now) => readAdventure(row, bridge, stamp)
  observe()
  return { bridge, player, character, row, bags, observe, claim, read }
}

describe('adventure journal', () => {
  it('keeps the brief across reconnect, reload, backup and app restart, then summarizes the last visit', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'wow-adventure-'))
    onTestFinished(() => rm(dir, { recursive: true, force: true }))
    const { bridge, player, character } = fixture(Date.now())
    const path = join(dir, 'memory.json')
    const start = async () => {
      const memory = new CompanionMemoryRepository(path)
      await memory.setActivePersona('companion')
      await memory.observe({ game: 'retail', bridge })
      return memory
    }
    const memory = await start()
    const command = { character, login: player.loginId! }
    await memory.changeAdventure({ character, action: { type: 'add', title: 'Go fishing', daily: false } })
    const claims = await Promise.all([memory.claimAdventure(command), memory.claimAdventure(command)])
    expect(claims.filter(Boolean)).toEqual([{ welcome: true, previous: null, missing: [], open: 1 }])
    expect(await memory.serializeBackup()).toContain('Go fishing')
    player.session = 'changed'
    const restarted = await start()
    expect(await restarted.claimAdventure(command)).toBeNull()
    expect((await restarted.readAdventure(character)).tasks[0]?.title).toBe('Go fishing')
    player.loginId = 'next'
    player.zone = 'Coast'
    await restarted.observe({ game: 'retail', bridge })
    expect(await restarted.claimAdventure({ character, login: 'next' })).toMatchObject({ previous: { zone: 'City', level: 80 } })
    await expect(restarted.readAdventure({ ...character, game: 'forever' })).rejects.toThrow()
    expect(() => restarted.changeAdventure({ character, action: { type: 'add', title: '  ', daily: true } })).toThrow()
  })

  it('does not treat partial, expired, wrong-session, foreign or failed bag samples as a shortage', () => {
    const { row, bridge, bags, read, claim } = fixture()
    changeAdventure(row, { type: 'supply', itemID: 9, title: 'Tea', minimum: 5 }, thursday)
    expect(claim()?.welcome).toBe(true)
    for (const patch of [{ complete: false }, { session: 'another' }, { guid: 'other' }, { observedAt: bags.observedAt - 181 }, { observedAt: bags.observedAt + 10 }]) {
      bridge.inventory = { ...bags, ...patch }
      expect(read().supplies[0]?.count).toBeNull()
      expect(claim()).toBeNull()
    }
    bridge.inventory = bags
    bridge.inventoryError = 'transfer'
    expect(claim()).toBeNull()
    bridge.inventoryError = null
    expect(claim()?.missing).toEqual([{ title: 'Tea', deficit: 3 }])
    expect(claim()).toBeNull()
  })

  it('defers in combat, deduplicates a shortage and rearms after restocking before a new dungeon', () => {
    const { row, player, bridge, bags, observe, claim } = fixture()
    changeAdventure(row, { type: 'supply', itemID: 9, title: 'Tea', minimum: 5 }, thursday)
    bridge.inventory = bags
    player.combat = true
    expect(claim()).toBeNull()
    player.combat = false
    expect(claim()?.missing).toHaveLength(1)
    player.instanceType = 'party'
    observe()
    expect(claim()).toBeNull()
    player.instanceType = 'none'
    bags.items[0]!.quantity = 6
    observe()
    bags.items = []
    observe()
    expect(claim()).toBeNull()
    player.instanceType = 'raid'
    observe()
    expect(claim()?.missing[0]?.deficit).toBe(5)
    changeAdventure(row, { type: 'forget', itemID: 9 }, thursday)
    expect(parse(adventureSchema, row.adventure).supplies).toHaveLength(0)
  })

  it('resets only repeating tasks on the next server date and refuses late edits', () => {
    const { row, read } = fixture()
    for (const daily of [true, false])
      changeAdventure(row, { type: 'add', daily, title: 'Travel' }, thursday)
    const page = read()
    for (const task of page.tasks)
      changeAdventure(row, { type: 'check', day: page.today, id: task.id, done: true }, thursday)
    const tomorrow = thursday + 17 * 3600000
    expect(read(tomorrow - 1).tasks.map(task => task.done)).toEqual([true, true])
    expect(read(tomorrow).tasks.map(task => task.done)).toEqual([false, true])
    expect(() => changeAdventure(row, { type: 'check', day: page.today, id: page.tasks[0]!.id, done: true }, tomorrow)).toThrow()
  })

  it('uses Thursday as the adjustable fallback and honors realm reset over local time', () => {
    const { row, bridge, read, observe } = fixture()
    expect(read().reports[0]?.start).toBe(thursday)
    expect(read(thursday - 1).reports[0]?.end).toBe(thursday)
    changeAdventure(row, { type: 'fallback', weekday: 4, hour: 7, minute: 30 }, thursday)
    expect(read().reports[0]?.end).toBe(thursday + 1800000)
    const reset = thursday + 7200000
    bridge.calendar = { day: '2026-12-10', items: [], nextWeeklyResetAt: reset / 1000, serverUtcOffsetMinutes: 540 }
    observe()
    expect(read().useServerReset).toBe(true)
    expect(read().offset).toBe(540)
    expect(read().reports[0]?.end).toBe(reset)
    expect(read(reset).reports[0]?.start).toBe(reset)
    expect(read(reset + 86400000).calendar).toBeNull()
  })

  it('separates weekly wallet movements, journal milestones and completed agreements at the exact boundary', () => {
    const { row, read, observe, player } = fixture(thursday - 1000)
    player.copper = 20
    observe(thursday)
    player.copper = 12
    observe(thursday + 2000)
    row.nodes.push({ sourceId: 'a'.repeat(64), occurredAt: thursday - 1, stage: 1, fact: { kind: 'location', map: 1, zone: 'Valley', instanceType: 'none' } })
    row.agreements = [{ id: 'trip', title: 'Reach City', target: null, mapId: null, observedOutside: false, status: 'completed', createdAt: thursday - 30, updatedAt: thursday, revision: 1 }]
    const [current, last] = read(thursday + 2000).reports
    expect(current).toMatchObject({ netCopper: -8, completed: ['Reach City'], maps: [] })
    expect(last).toMatchObject({ netCopper: null, completed: [], maps: ['Valley'] })
  })
})
