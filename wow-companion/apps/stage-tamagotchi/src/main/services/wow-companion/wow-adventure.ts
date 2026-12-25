import type { Adventure, AdventureAction, AdventureNotice, AdventurePage, AdventureReport } from '../../../shared/wow-adventure'
import type { BridgeStatus, Snapshot } from '../../../shared/wow-companion'
import type { CharacterAffinityArchive } from '../../../shared/wow-companion-memory'

import { randomUUID } from 'node:crypto'

import { matchingArchiveRecord } from '../../../shared/wow-companion-character-archive'

const hour = 3600000
const day = 24 * hour
const week = 7 * day

/** The server supplies Unix seconds and UTC offsets in minutes. Journals store milliseconds. */
function adventureClock(record: Adventure, now: number) {
  const shift = record.offset * 60000
  const date = new Date(now + shift)
  const today = date.toISOString().slice(0, 10)
  const { weekday, hour: h, minute } = record.fallback
  const fallback = Date.parse(`${today}T00:00:00Z`) - shift + h * hour + minute * 60000
    + (weekday - date.getUTCDay()) * day
  const useServerReset = record.reset !== null && record.reset > now && record.reset - now <= 8 * day
  // Just after reset the next calendar can arrive late. Preserve the boundary we directly observed.
  const anchor = record.reset !== null && (useServerReset || (now >= record.reset && now - record.reset < week)) ? record.reset : fallback
  return { today, start: anchor + Math.floor((now - anchor) / week) * week, useServerReset }
}

function newAdventure(): Adventure {
  return {
    login: null,
    current: { level: 0, zone: '' },
    previous: null,
    shown: false,
    dungeon: null,
    tasks: [],
    supplies: [],
    calendar: null,
    reset: null,
    offset: 480,
    fallback: { weekday: 4, hour: 7, minute: 0 },
    wallet: [],
  }
}

function inventory(bridge: BridgeStatus | undefined, now: number) {
  const player = bridge?.snapshot
  if (!bridge || !player || bridge.inventoryError)
    return
  const bags = matchingArchiveRecord(bridge.inventory, player, now)
  if (bags?.complete && (bridge.lowFrequency || now - bags.observedAt * 1000 <= 180000))
    return new Map(bags.items.map(row => [row.itemID, row.quantity]))
}

function trackBalance(record: Adventure, copper: number, now: number) {
  const last = record.wallet.at(-1)
  const { start } = adventureClock(record, now)
  const bucket = (at: number) => Math.floor((at - start) / hour)
  if (last && now >= last.lastAt && bucket(now) === bucket(last.firstAt)) {
    if (last.last === copper)
      return false
    last.lastAt = now
    last.last = copper
  }
  else {
    record.wallet.push({ firstAt: now, lastAt: now, first: copper, last: copper })
    if (record.wallet.length > 1100)
      record.wallet.shift()
  }
  return true
}

/** Only the trusted real-login observation path calls this. Reconnecting does not start a new visit. */
export function observeAdventure(row: CharacterAffinityArchive, bridge: BridgeStatus, player: Snapshot, now: number) {
  if (!player.loginId)
    return false
  const record = row.adventure ??= newAdventure()
  const login = record.login !== player.loginId
  let changed = login
  if (login) {
    record.previous = record.current.level ? record.current : null
    record.login = player.loginId
    record.shown = false
    record.dungeon = null
  }
  if (record.current.level !== player.level || record.current.zone !== player.zone) {
    record.current = { level: player.level, zone: player.zone }
    changed = true
  }

  const scene = player.instanceType
  const inside = scene === 'party' || scene === 'raid' || scene === 'scenario'
  const entering = inside && (!record.dungeon || (!!player.instanceID && record.dungeon !== String(player.instanceID)))
  if (entering || (scene === 'none' && record.dungeon)) {
    record.dungeon = inside ? String(player.instanceID ?? scene) : null
    changed = true
  }
  const counts = record.supplies.length ? inventory(bridge, now) : undefined
  for (const rule of record.supplies) {
    if (login)
      rule.notified = false
    if (login || entering)
      rule.pending = true
    if (counts && (counts.get(rule.itemID) ?? 0) >= rule.minimum && (rule.notified || rule.pending)) {
      rule.notified = rule.pending = false
      changed = true
    }
  }

  const schedule = matchingArchiveRecord(bridge.archive?.schedule, player, now)?.data
  const calendar = bridge.calendar ?? schedule
  if (calendar) {
    const offset = calendar.serverUtcOffsetMinutes
    if (offset !== undefined && offset !== record.offset && Math.abs(offset) <= 840) {
      record.offset = offset
      changed = true
    }
    const reset = (calendar.nextWeeklyResetAt ?? 0) * 1000
    if (reset > now && reset <= now + 8 * day && (!record.reset || Math.abs(record.reset - reset) > 30000)) {
      record.reset = reset
      changed = true
    }
    if (record.calendar?.day !== calendar.day || JSON.stringify(record.calendar.items) !== JSON.stringify(calendar.items)) {
      record.calendar = structuredClone(calendar)
      changed = true
    }
  }
  if (player.copper !== null && trackBalance(record, player.copper, now))
    changed = true
  return changed
}

function done(task: Adventure['tasks'][number], today: string) {
  return task.daily ? task.doneOn === today : task.doneOn !== null
}

/** The main process serializes these edits with game observations and notice receipts. */
export function changeAdventure(row: CharacterAffinityArchive, action: AdventureAction, now: number) {
  const record = row.adventure ??= newAdventure()
  switch (action.type) {
    case 'add':
      if (record.tasks.length >= 60)
        throw new Error('task-limit')
      record.tasks.push({ id: randomUUID(), title: action.title, doneOn: null, daily: action.daily })
      break
    case 'check': {
      const task = record.tasks.find(item => item.id === action.id)
      if (!task || action.day !== adventureClock(record, now).today)
        throw new Error('expired-task')
      task.doneOn = action.done ? action.day : null
      break
    }
    case 'remove':
      record.tasks = record.tasks.filter(item => item.id !== action.id)
      break
    case 'supply': {
      const rule = record.supplies.find(item => item.itemID === action.itemID)
      const values = { title: action.title, minimum: action.minimum, itemID: action.itemID, pending: true, notified: false }
      if (rule)
        Object.assign(rule, values)
      else if (record.supplies.length < 30)
        record.supplies.push(values)
      else
        throw new Error('supply-limit')
      break
    }
    case 'forget':
      record.supplies = record.supplies.filter(item => item.itemID !== action.itemID)
      break
    case 'fallback':
      record.fallback = { weekday: action.weekday, hour: action.hour, minute: action.minute }
  }
}

function weekly(row: CharacterAffinityArchive, record: Adventure, start: number): AdventureReport {
  const end = start + week
  const inside = (when: number) => when >= start && when < end
  const nodes = row.nodes.filter(node => inside(node.occurredAt))
  const favorites = new Set(row.annotations?.filter(entry => entry.favorite).map(entry => entry.id))
  const balances = record.wallet.filter(entry => inside(entry.firstAt) || inside(entry.lastAt))
  const first = balances[0]
  const last = balances.at(-1)
  const from = first && (inside(first.firstAt) ? first.first : first.last)
  const to = last && (inside(last.lastAt) ? last.last : last.first)
  return {
    start,
    end,
    levels: nodes.filter(node => node.fact.kind === 'level').length,
    maps: nodes.flatMap(({ fact }) => fact.kind === 'location' ? [fact.zone] : []),
    gear: nodes.flatMap(({ fact }) => fact.kind === 'equipped-upgrade' ? [fact.name] : []),
    completed: row.agreements?.filter(item => item.status === 'completed' && inside(item.updatedAt)).map(item => item.title) ?? [],
    favorites: nodes.filter(node => favorites.has(node.sourceId)).length,
    runs: nodes.filter(node => node.fact.kind === 'instance-run' && node.fact.completed).length,
    netCopper: from !== undefined && to !== undefined && first && last && first.firstAt !== last.lastAt ? to - from : null,
  }
}

/** Calendar entries are dated by the server. Offline reports never imply that the bags are empty. */
export function readAdventure(row: CharacterAffinityArchive, bridge: BridgeStatus | undefined, now: number): AdventurePage {
  const record = row.adventure ?? newAdventure()
  const { today, start, useServerReset } = adventureClock(record, now)
  const counts = inventory(bridge, now)
  const lockouts = bridge?.snapshot && matchingArchiveRecord(bridge.archive?.lockouts, bridge.snapshot, now)
  return {
    today,
    offset: record.offset,
    useServerReset,
    fallback: record.fallback,
    current: record.current,
    previous: record.previous,
    tasks: record.tasks.map(item => ({ id: item.id, title: item.title, daily: item.daily, done: done(item, today) })),
    supplies: record.supplies.map(({ itemID, title, minimum }) => ({ itemID, title, minimum, count: counts ? (counts.get(itemID) ?? 0) : null })),
    calendar: record.calendar?.day === today ? record.calendar : null,
    lockouts: lockouts?.data.entries.filter(entry => entry.locked && entry.resetAt * 1000 > now) ?? [],
    reports: [weekly(row, record, start), weekly(row, record, start - week)],
  }
}

/** One brief per login. Unconfirmed supplies stay pending until a complete bag snapshot arrives. */
export function claimAdventure(row: CharacterAffinityArchive, bridge: BridgeStatus, login: string, now: number): AdventureNotice | null {
  const record = row.adventure
  const player = bridge.snapshot
  if (!record || !player || player.combat || player.dead || player.afk || record.login !== login || player.loginId !== login)
    return null
  const counts = inventory(bridge, now)
  const missing: AdventureNotice['missing'] = []
  for (const rule of record.supplies) {
    if (counts && rule.pending && !rule.notified) {
      const deficit = rule.minimum - (counts.get(rule.itemID) ?? 0)
      if (deficit > 0) {
        missing.push({ title: rule.title, deficit })
        rule.notified = true
        rule.pending = false
      }
    }
  }
  if (record.shown && !missing.length)
    return null
  const welcome = !record.shown
  record.shown = true
  const { today } = adventureClock(record, now)
  const goals = row.agreements?.filter(item => item.status === 'active').length ?? 0
  return { welcome, previous: record.previous, open: record.tasks.filter(item => !done(item, today)).length + goals, missing }
}
