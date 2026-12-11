import type { InferOutput } from 'valibot'

import type { JournalEntry } from './wow-companion-journal-reader'
import type { AffinityLevel } from './wow-companion-memory'

import { array, boolean, integer, maxLength, minLength, minValue, number, optional, picklist, pipe, strictObject, string } from 'valibot'

import { journalCommentFields, journalEntryIdSchema, memoryCharacterSchema } from './wow-companion-memory'

const identifier = pipe(string(), minLength(1), maxLength(160))
const area = pipe(number(), integer(), minValue(0))
export const responseEvents = ['level', 'death', 'equipment', 'promotion'] as const
export type ResponseEvent = typeof responseEvents[number]

export function journalResponseEvent(fact: JournalEntry['fact'] | JournalRecallFact): ResponseEvent | undefined {
  switch (fact.kind) {
    case 'level': return 'level'
    case 'equipped-upgrade': return 'equipment'
    case 'outdoor-death': return 'death'
    case 'promotion': return 'promotion'
    case 'instance-run': return ('deaths' in fact && fact.deaths > 0) || ('hadDeaths' in fact && fact.hadDeaths) ? 'death' : undefined
  }
}

const scope = { character: memoryCharacterSchema, personaId: identifier, session: identifier, map: area, instanceID: area, instanceType: identifier, favoritesOnly: optional(boolean()), silentEvents: optional(pipe(array(picklist(responseEvents)), maxLength(responseEvents.length))) }
export const journalRecallScopeSchema = strictObject(scope)
export const journalRecallTicketSchema = strictObject({ ...scope, id: journalEntryIdSchema, token: journalCommentFields.revision })
export const journalRecallSettingSchema = strictObject({ character: memoryCharacterSchema, id: journalEntryIdSchema, revision: journalCommentFields.revision, enabled: boolean() })
export type JournalRecallScope = InferOutput<typeof journalRecallScopeSchema>
export type JournalRecallTicket = InferOutput<typeof journalRecallTicketSchema>
export type JournalRecallSetting = InferOutput<typeof journalRecallSettingSchema>

/** The only projection of a journal entry that may accompany proactive model requests. */
export type JournalRecallFact
  = | { kind: 'level', level: number }
    | { kind: 'promotion', level: AffinityLevel }
    | { kind: 'location' | 'outdoor-death', zone: string }
    | { kind: 'instance-run', zone: string, instanceType: 'party' | 'raid', completed: boolean, hadDeaths: boolean }
    | { kind: 'equipped-upgrade', item: string }

export interface JournalRecall {
  source?: { reference: string, day: string }
  ownerNote?: string
  id: string
  token: string
  stage: AffinityLevel
  fact: JournalRecallFact
}
