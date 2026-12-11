import type { JournalEntry } from '../../../shared/wow-companion-journal-reader'
import type { CharacterAffinityArchive } from '../../../shared/wow-companion-memory'
import type { JournalAnswer, JournalAnswerFact, JournalQuery } from '../../../shared/wow-journal-question'

import { createHash } from 'node:crypto'

import { journalEntryRevision, localDay } from './wow-journal-reader'

function journalKey(row: CharacterAffinityArchive) {
  return createHash('sha256').update(JSON.stringify([row.character.game, row.character.account, row.character.guid, row.journalId])).digest('hex')
}

// Project only game facts. Selected conversations and model comments never enter a journal search.
function project(fact: JournalEntry['fact']): JournalAnswerFact | undefined {
  switch (fact.kind) {
    case 'level': return { kind: fact.kind, level: fact.level }
    case 'location': return { kind: fact.kind, label: fact.zone, map: fact.map }
    case 'equipped-upgrade': return { kind: fact.kind, label: fact.name ?? undefined, equipment: [{ name: fact.name ?? '', slot: fact.slot, itemID: fact.itemID }] }
    case 'instance-run': return { kind: fact.instanceType, label: fact.zone, completed: fact.completed, deaths: fact.deaths, equipment: fact.equipment.map(({ slot, name, itemID }) => ({ slot, name, itemID })) }
    case 'outdoor-death': return { kind: fact.kind, label: fact.zone, map: fact.map, deaths: fact.deaths }
    case 'promotion': return { kind: fact.kind, level: fact.level }
  }
}

export function queryJournal(row: CharacterAffinityArchive, query: JournalQuery): JournalAnswer[] {
  const term = (query.term ?? '').trim().normalize('NFKC').toLowerCase()
  const matches: Omit<JournalAnswer, 'revision' | 'reference'>[] = []
  const add = (id: string, occurredAt: number, fact: JournalEntry['fact']) => {
    if (query.id && query.id !== id)
      return
    const day = fact.kind === 'outdoor-death' ? fact.day : localDay(occurredAt)
    if (query.day && query.day !== day)
      return
    const data = project(fact)
    if (!data || (query.kind && query.kind !== data.kind) || (query.firstClear && data.completed !== true))
      return
    const labels = [data.label, data.level?.toString(), ...data.equipment?.map(item => item.name) ?? []]
    if (term && !labels.some(label => label?.normalize('NFKC').toLowerCase().includes(term)))
      return
    matches.push({ id, occurredAt, day, fact: data })
  }
  for (const node of row.nodes)
    add(node.sourceId, node.occurredAt, node.fact)
  for (const item of row.promotions)
    add(`promotion-${item.level}`, item.occurredAt, { kind: 'promotion', ...item })
  const key = journalKey(row)
  return matches.sort((a, b) => (query.oldest || query.firstClear ? 1 : -1) * (a.occurredAt - b.occurredAt)).slice(0, query.firstClear ? 1 : 8).map(item => ({
    ...item,
    revision: journalEntryRevision(row, item.id)!,
    reference: `${key}.${item.id}`,
    ...(query.id === item.id && query.includeNote ? { note: row.annotations?.find(entry => entry.id === item.id)?.note || undefined } : {}),
  }))
}

export function resolveJournalAnchor(rows: CharacterAffinityArchive[], reference: string) {
  const [key, id] = reference.split('.')
  const row = rows.find(candidate => journalKey(candidate) === key)
  if (!row || !id)
    return null
  const entry = queryJournal(row, { character: row.character, id })[0]
  return entry ? { id, day: entry.day, character: { ...row.character } } : null
}
