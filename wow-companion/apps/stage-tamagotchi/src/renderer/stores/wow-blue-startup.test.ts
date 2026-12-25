import type { BlueBrief, BluePlayer } from '../../shared/wow-blue-posts'

import { describe, expect, it, vi } from 'vitest'

import { loadoutStateFixture } from '../../shared/wow-companion-loadout.test-helper'
import { BlueStartup, liveBluePlayer, shortBlueChange } from './wow-blue-startup'

const now = Date.parse('2026-12-13T00:00:00+08:00')
function fixture() {
  const state = loadoutStateFixture()
  state.bridge!.lastSeen = new Date(now).toISOString()
  state.bridge!.snapshot!.loginId = '1797087600-12-123456'
  return state
}

function reply(player: BluePlayer | null): BlueBrief | null {
  return player && {
    personal: { ...player, source: 'china', url: 'https://wow.blizzard.cn/news/1/', publishedAt: now - 86400000, changes: ['防护 · 伤害提高 8%。'] },
    startedAt: now,
    fingerprint: 'abc',
  }
}

describe('live character at launch', () => {
  it('rejects demo, stale, incomplete, offline and paused observations', () => {
    const state = fixture()
    expect(liveBluePlayer(state, now)?.player.token).toBe('WARRIOR')
    expect(liveBluePlayer(state, now + 5001)).toBeUndefined()
    const bridge = state.bridge!
    expect(liveBluePlayer({ ...state, bridge: { ...bridge, needsProfile: true } }, now)).toBeUndefined()
    expect(liveBluePlayer({ ...state, bridge: { ...bridge, source: 'demo' } }, now)).toBeUndefined()
    bridge.config.paused = true
    expect(liveBluePlayer(state, now)).toBeUndefined()
    bridge.config.paused = false
    bridge.snapshot!.online = false
    expect(liveBluePlayer(state, now)).toBeUndefined()
  })

  it('does not announce a login that started after the app', async () => {
    const state = fixture()
    state.bridge!.snapshot!.loginId = `${Math.floor((now + 10000) / 1000)}-1-123456`
    const live = liveBluePlayer(state, now)
    const startup = new BlueStartup(async player => reply(player))
    startup.observe(live, now)
    await Promise.resolve()
    expect(startup.ready(live, [], now)).toBeUndefined()
  })

  it('updates the report after a switch but discards the delayed response for the previous login', async () => {
    const first = liveBluePlayer(fixture(), now)!
    const next = fixture()
    Object.assign(next.bridge!.snapshot!, { guid: 'different', name: 'Two', class: 'MAGE' })
    const second = liveBluePlayer(next, now)!
    const wait = Promise.withResolvers<BlueBrief | null>()
    const sync = vi.fn((player: BluePlayer | null) => player?.token === 'WARRIOR' ? wait.promise : Promise.resolve(reply(player)))
    const startup = new BlueStartup(sync)
    startup.observe(first, now)
    startup.observe(second, now)
    startup.observe(second, now)
    wait.resolve(reply(first.player))
    await Promise.resolve()
    expect(startup.ready(second, [], now)?.personal.name).toBe('Two')
    expect(startup.ready(first, [], now)).toBeUndefined()
    startup.reset()
    expect(sync).toHaveBeenCalledTimes(3)
    expect(sync).toHaveBeenLastCalledWith(null)
  })

  it('holds while occupied, expires in combat, and scopes each receipt to a single character', async () => {
    const live = liveBluePlayer(fixture(), now)!
    const startup = new BlueStartup(async player => reply(player))
    startup.observe(live, now)
    await Promise.resolve()
    for (const field of ['combat', 'dead', 'afk'] as const) {
      live.snapshot[field] = true
      expect(startup.ready(live, [], now)).toBeUndefined()
      live.snapshot[field] = false
    }
    const notice = startup.ready(live, [], now)!
    expect(notice.personal.token).toBe('WARRIOR')
    expect(startup.ready(live, [notice.receipt], now)).toBeUndefined()
    const other = fixture()
    other.bridge!.snapshot!.guid = 'new'
    const next = liveBluePlayer(other, now)!
    startup.observe(next, now)
    await Promise.resolve()
    expect(startup.ready(next, [notice.receipt], now)).toBeDefined()
    expect(startup.ready(next, [], now + 180000)).toBeUndefined()
  })

  it('does not replay on reconnect and keeps numeric facts in short captions', async () => {
    const live = liveBluePlayer(fixture(), now)!
    const startup = new BlueStartup(async player => reply(player))
    startup.observe(live, now)
    await Promise.resolve()
    const item = startup.ready(live, [], now)!
    expect(shortBlueChange({ ...item.personal, changes: ['简短说明。', ...item.personal.changes] })).toContain('8%')
    startup.delivered()
    startup.observe(undefined, now)
    startup.observe(live, now)
    await Promise.resolve()
    expect(startup.ready(live, [], now)).toBeUndefined()
  })
})
