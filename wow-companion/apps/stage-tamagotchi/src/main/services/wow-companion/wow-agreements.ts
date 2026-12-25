import type { Agreement, AgreementCommand, AgreementGoal, AgreementResult, AgreementView } from '../../../shared/wow-agreements'
import type { BridgeStatus, Snapshot } from '../../../shared/wow-companion'

interface Place { map: number, zone: string }

function sameName(a: string, b: string) {
  return a.trim().normalize('NFKC').toLowerCase() === b.trim().normalize('NFKC').toLowerCase()
}

function matches(row: Agreement, place: Place) {
  return row.mapId !== null ? row.mapId === place.map : !!row.target && sameName(row.target, place.zone)
}

/** The repository selects the account and character before it supplies a bridge. */
function livePlayer(bridge: BridgeStatus | undefined, now: number) {
  if (!bridge || bridge.source !== 'screen' || bridge.status !== 'live' || bridge.config.paused || bridge.error || bridge.needsProfile
    || !bridge.snapshot?.online || !bridge.snapshot.loginId || !bridge.snapshot.session || !bridge.instanceId
    || bridge.ageSeconds === null || !Number.isFinite(bridge.ageSeconds) || bridge.ageSeconds < 0 || bridge.ageSeconds > 5
    || (bridge.connection && (bridge.connection.phase !== 'connected' || bridge.connection.reason || bridge.connection.consecutive < 3))) {
    return
  }
  if (Math.abs(now - Date.parse(bridge.lastSeen ?? '')) <= 5000)
    return bridge.snapshot
}

// A heartbeat does not refresh an older inventory, progress or profession packet.
function recent(observedAt: number, now: number) {
  const age = now - observedAt * 1000
  return Number.isSafeInteger(observedAt) && observedAt > 0 && age >= -5000 && age <= 180_000
}

function belongsTo(record: { session: string, guid: string, observedAt: number }, player: Snapshot, now: number) {
  return record.session === player.session && record.guid === player.guid && recent(record.observedAt, now)
}

function received(timestamp: string | null, now: number) {
  const age = now - Date.parse(timestamp ?? '')
  return age >= -5000 && age <= 180_000
}

function measuredProgress(goal: AgreementGoal, updatedAt: number, bridge: BridgeStatus, player: Snapshot, now: number): AgreementView['progress'] {
  switch (goal.kind) {
    case 'level':
    case 'gold': {
      const record = bridge.archive?.progress
      if (bridge.archiveError || (record && !belongsTo(record, player, now)))
        return
      if (!record && (player.profileObservedAt !== undefined
        ? Math.abs(now - player.profileObservedAt) > 5000
        : bridge.lowFrequency)) {
        return
      }

      if (goal.kind === 'level') {
        const level = record ? record.data.level : player.level
        if (level && Number.isInteger(level) && level > 0 && level <= 255)
          return { current: level, target: goal.amount }
        return
      }
      if (record?.data.moneyEpoch && record.data.moneyEpoch !== player.moneyEpoch)
        return
      const copper = record ? (record.data.copper === undefined ? null : Number(record.data.copper)) : player.copper
      if (copper !== null && Number.isSafeInteger(copper) && copper >= 0)
        return { current: Math.floor(copper / 10000), target: goal.amount }
      return
    }
    case 'item': {
      const bags = bridge.inventory
      if (!bags?.complete || bags.source !== 'bags' || bridge.inventoryError || !belongsTo(bags, player, now)
        || !received(bridge.inventoryReceivedAt, now)) {
        return
      }
      const current = bags.items.find(item => item.itemID === goal.itemId)?.quantity ?? 0
      return { current, target: goal.amount }
    }
    case 'quest': {
      const quests = bridge.quests
      if (!quests || bridge.questsError || !belongsTo(quests, player, now) || !received(bridge.questsReceivedAt, now))
        return
      // Completion flags have unknown account scope. Only a new hand-in
      // event identifies this character, even if the flag list is truncated.
      const handIn = quests.completion.turnIns.find(item => item.questID === goal.questId)
      if (handIn && handIn.observedAt * 1000 > updatedAt && handIn.observedAt <= quests.observedAt && recent(handIn.observedAt, now))
        return { current: 1, target: 1 }
      if (quests.log.complete && !quests.log.truncated && quests.log.entries.some(entry => entry.questID === goal.questId))
        return { current: 0, target: 1 }
      return
    }
    case 'profession': {
      const record = bridge.archive?.professions
      if (!record || bridge.archiveError || !belongsTo(record, player, now))
        return
      const entries = record.data.entries.filter(entry => String(entry.id) === goal.profession || sameName(entry.name, goal.profession))
      const entry = entries[0]
      if (entries.length === 1 && entry && entry.maxRank > 0 && entry.rank <= entry.maxRank)
        return { current: entry.rank, target: goal.amount }
    }
  }
}

/** Return transient progress without copying it into the persistent character archive. */
export function agreementView(row: Agreement, bridge: BridgeStatus | undefined, now: number): AgreementView {
  if (row.status !== 'active')
    return { ...row }
  const player = livePlayer(bridge, now)
  const progress = row.goal && bridge && player ? measuredProgress(row.goal, row.updatedAt, bridge, player, now) : undefined
  const canConfirm = row.target ? !player?.map || !player.zone.trim() : !progress
  return { ...row, canConfirm, ...(progress && { progress }) }
}

/** Resolve a place from this character's observed maps. A new name can bind to a future live map. */
export function changeAgreement(rows: Agreement[], command: AgreementCommand, known: Place[], bridge: BridgeStatus | undefined, now: number): AgreementResult {
  const row = rows.find(item => item.id === command.id)
  const goal = command.goal === undefined && !command.target && command.operation === 'edit' ? row?.goal : command.goal ?? undefined
  const sameGoal = (item: Agreement) => JSON.stringify(item.goal) === JSON.stringify(goal)
  if (command.operation === 'create') {
    if (row)
      return row.title === command.title && row.target === command.target && sameGoal(row) ? 'saved' : 'stale'
    if (rows.filter(item => item.status === 'active').length >= 3)
      return 'full'
  }
  else {
    if (!row)
      return 'missing'
    if (row.revision !== command.revision || row.status !== 'active')
      return 'stale'
    if (command.operation === 'cancel' || command.operation === 'complete') {
      if (command.operation === 'complete') {
        if (!agreementView(row, bridge, now).canConfirm)
          return row.target ? 'map-required' : 'tracking'
        // A manual confirmation is not evidence of a witnessed map visit.
        row.mapId = null
      }
      row.status = command.operation === 'cancel' ? 'cancelled' : 'completed'
      row.updatedAt = now
      row.revision++
      return 'saved'
    }
  }
  const title = command.title
  if (!title)
    return 'missing'
  const placeIds = new Set(known.filter(place => command.target && sameName(command.target, place.zone)).map(place => place.map))
  if (placeIds.size > 1)
    return 'ambiguous-map'
  if (command.operation === 'create' && rows.some(item => item.status === 'active' && sameName(item.title, title)
    && sameName(item.target ?? '', command.target ?? '') && sameGoal(item))) {
    return 'saved'
  }
  const retainTarget = !!command.target && row?.target === command.target
  const updated: Agreement = {
    id: command.id,
    revision: (row?.revision ?? 0) + 1,
    title,
    target: command.target,
    ...(goal && { goal }),
    mapId: (retainTarget ? row?.mapId : null) ?? [...placeIds][0] ?? null,
    observedOutside: retainTarget && !!row?.observedOutside,
    createdAt: row?.createdAt ?? now,
    updatedAt: now,
    status: 'active',
  }
  const current = livePlayer(bridge, now)
  if (command.target && current?.map && current.zone.trim())
    updated.observedOutside ||= !matches(updated, current)
  if (row)
    rows[rows.indexOf(row)] = updated
  else rows.push(updated)
  return 'saved'
}

/** An initial snapshot at the destination cannot prove travel after making an agreement. */
export function observeAgreements(rows: Agreement[], bridge: BridgeStatus, now: number) {
  const current = livePlayer(bridge, now)
  if (!current)
    return false
  let changed = false
  for (const row of rows) {
    if (row.status !== 'active')
      continue
    if (row.goal) {
      const progress = measuredProgress(row.goal, row.updatedAt, bridge, current, now)
      if (!progress || progress.current < progress.target)
        continue
    }
    else {
      if (!row.target || current.map <= 0 || !current.zone.trim())
        continue
      if (!matches(row, current)) {
        if (!row.observedOutside) {
          row.observedOutside = true
          changed = true
        }
        continue
      }
      if (!row.observedOutside)
        continue
      row.mapId = current.map
    }
    row.status = 'completed'
    row.updatedAt = now
    row.revision++
    changed = true
  }
  return changed
}
