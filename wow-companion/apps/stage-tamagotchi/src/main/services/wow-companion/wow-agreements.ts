import type { Agreement, AgreementCommand, AgreementResult } from '../../../shared/wow-agreements'

interface Place { map: number, zone: string }

function sameName(a: string, b: string) {
  return a.trim().normalize('NFKC').toLowerCase() === b.trim().normalize('NFKC').toLowerCase()
}

function matches(row: Agreement, place: Place) {
  return row.mapId !== null ? row.mapId === place.map : !!row.target && sameName(row.target, place.zone)
}

/** Resolve a place from this character's observed maps. A new name can bind to a future live map. */
export function changeAgreement(rows: Agreement[], command: AgreementCommand, known: Place[], current: Place | undefined, now: number): AgreementResult {
  const row = rows.find(item => item.id === command.id)
  if (command.operation === 'create') {
    if (row)
      return row.title === command.title && row.target === command.target ? 'saved' : 'stale'
    if (rows.filter(item => item.status === 'active').length >= 3)
      return 'full'
  }
  else {
    if (!row)
      return 'missing'
    if (row.revision !== command.revision || row.status !== 'active')
      return 'stale'
    if (command.operation === 'cancel' || command.operation === 'complete') {
      if (command.operation === 'complete' && row.target)
        return 'map-required'
      row.status = command.operation === 'cancel' ? 'cancelled' : 'completed'
      row.updatedAt = now
      row.revision++
      return 'saved'
    }
  }
  if (!command.title)
    return 'missing'
  const placeIds = new Set(known.filter(place => command.target && sameName(command.target, place.zone)).map(place => place.map))
  if (placeIds.size > 1)
    return 'ambiguous-map'
  if (command.operation === 'create' && rows.some(item => item.status === 'active' && sameName(item.title, command.title!)
    && sameName(item.target ?? '', command.target ?? ''))) {
    return 'saved'
  }
  const retainTarget = row?.target === command.target
  const updated: Agreement = {
    id: command.id,
    revision: (row?.revision ?? 0) + 1,
    title: command.title,
    target: command.target,
    mapId: (retainTarget ? row?.mapId : null) ?? [...placeIds][0] ?? null,
    observedOutside: retainTarget && !!row?.observedOutside,
    createdAt: row?.createdAt ?? now,
    updatedAt: now,
    status: 'active',
  }
  if (command.target && current?.map && current.zone)
    updated.observedOutside ||= !matches(updated, current)
  if (row)
    Object.assign(row, updated)
  else rows.push(updated)
  return 'saved'
}

/** An initial snapshot at the destination cannot prove the player traveled there after making the agreement. */
export function observeAgreements(rows: Agreement[], current: Place, now: number) {
  let changed = false
  if (current.map <= 0 || !current.zone.trim())
    return false
  for (const row of rows) {
    if (row.status !== 'active' || !row.target)
      continue
    if (matches(row, current)) {
      if (!row.observedOutside)
        continue
      row.mapId = current.map
      row.status = 'completed'
      row.updatedAt = now
      row.revision++
      changed = true
    }
    else if (!row.observedOutside) {
      row.observedOutside = true
      changed = true
    }
  }
  return changed
}
