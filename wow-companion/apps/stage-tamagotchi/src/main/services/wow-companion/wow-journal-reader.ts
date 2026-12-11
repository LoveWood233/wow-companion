import type { JournalEntry, JournalPage, JournalPageRequest } from '../../../shared/wow-companion-journal-reader'
import type { CharacterAffinity, CharacterAffinityArchive } from '../../../shared/wow-companion-memory'

import { createHash } from 'node:crypto'

import { parse } from 'valibot'

import { journalNodeSchema } from '../../../shared/wow-companion-memory'

type Node = CharacterAffinityArchive['nodes'][number]
type Promotion = CharacterAffinityArchive['promotions'][number]
type Record = Node | Promotion

function id(record: Record) {
  return 'sourceId' in record ? record.sourceId : `promotion-${record.level}`
}

function entry(record: Record, journalId: string | undefined): JournalEntry {
  // Schema order keeps the content signature stable across a saved JSON round trip.
  const fact = 'fact' in record
    ? parse(journalNodeSchema, record).fact
    : { kind: 'promotion' as const, level: record.level, characterLevel: record.characterLevel, interactions: record.interactions }
  const fields = { id: id(record), occurredAt: record.occurredAt, stage: 'stage' in record ? record.stage : record.level, fact }
  const revision = createHash('sha256').update(JSON.stringify([journalId, fields])).digest('hex')
  return { ...fields, revision }
}

export function journalEntryRevision(row: CharacterAffinityArchive, entryId: string) {
  const record = entryId.startsWith('promotion-')
    ? row.promotions.find(item => id(item) === entryId)
    : row.nodes.find(item => item.sourceId === entryId)
  return record ? entry(record, row.journalId).revision : null
}

/** Preserve the plugin's local day for outdoor deaths, including after the desktop changes time zone. */
function recordDay(record: Record) {
  if ('fact' in record && record.fact.kind === 'outdoor-death')
    return record.fact.day
  return localDay(record.occurredAt)
}

export function localDay(timestamp: number) {
  const date = new Date(timestamp)
  return `${date.getFullYear().toString().padStart(4, '0')}-${(date.getMonth() + 1).toString().padStart(2, '0')}-${date.getDate().toString().padStart(2, '0')}`
}

export function readJournalPage(row: CharacterAffinityArchive | undefined, progress: CharacterAffinity | null, request: JournalPageRequest): JournalPage {
  const annotations = new Map(row?.annotations?.map(item => [item.id, item]))
  const byDay = new Map<string, Record[]>()
  const add = (record: Record) => {
    if (request.favoritesOnly && !annotations.get(id(record))?.favorite)
      return
    const key = recordDay(record)
    const records = byDay.get(key)
    if (records)
      records.push(record)
    else byDay.set(key, [record])
  }
  row?.nodes.forEach(add)
  row?.promotions.forEach(add)
  const days = [...byDay.keys()].sort().reverse()
  const day = request.favoritesOnly ? null : request.day ?? days[0] ?? null
  const records = request.favoritesOnly ? [...byDay.values()].flat() : byDay.get(day ?? '') ?? []
  // For equal times, show later-stage facts above their milestone, then the fact that earned it.
  records.reverse().sort((a, b) => b.occurredAt - a.occurredAt
    || ('stage' in b ? b.stage : b.level) - ('stage' in a ? a.stage : a.level)
    || Number('stage' in b) - Number('stage' in a))
  const anchor = request.after ? records.findIndex(item => id(item) === request.after) : -1
  const focused = request.focus && !request.after ? records.findIndex(item => id(item) === request.focus) : -1
  const start = focused >= 0 ? Math.floor(focused / 20) * 20 : request.after && anchor < 0 ? records.length : anchor + 1
  const page = records.slice(start, start + 20)
  const rows = page.map((record) => {
    const result = entry(record, row?.journalId)
    const annotation = annotations.get(result.id)
    if (annotation)
      result.annotation = { note: annotation.note, favorite: annotation.favorite, allowNoteRecall: annotation.allowNoteRecall }
    return result
  })
  return { progress, days, day, rows, next: start + page.length < records.length ? id(page[page.length - 1]!) : null }
}
