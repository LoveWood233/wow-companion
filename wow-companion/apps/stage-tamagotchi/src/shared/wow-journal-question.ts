import type { InferOutput } from 'valibot'

import { boolean, maxLength, nullable, optional, picklist, pipe, regex, strictObject, string } from 'valibot'

import { journalDateSchema } from './wow-companion-journal'
import { journalEntryIdSchema, memoryCharacterSchema } from './wow-companion-memory'

export const journalQuestionKind = picklist(['level', 'location', 'equipped-upgrade', 'outdoor-death', 'party', 'raid', 'promotion'])
export const journalReferenceSchema = pipe(string(), regex(/^[a-f0-9]{64}\.(?:[a-f0-9]{64}|promotion-[2-6])$/))
export const journalQuerySchema = strictObject({
  character: memoryCharacterSchema,
  kind: optional(nullable(journalQuestionKind)),
  term: optional(pipe(string(), maxLength(128))),
  day: optional(nullable(journalDateSchema)),
  oldest: optional(boolean()),
  firstClear: optional(boolean()),
  id: optional(journalEntryIdSchema),
  includeNote: optional(boolean()),
})
export type JournalQuery = InferOutput<typeof journalQuerySchema>

export interface JournalAnswerFact {
  kind: InferOutput<typeof journalQuestionKind>
  label?: string
  level?: number
  map?: number
  deaths?: number
  completed?: boolean
  equipment?: { name: string, slot: number, itemID: number }[]
}

export interface JournalAnswer {
  id: string
  revision: string
  reference: string
  day: string
  occurredAt: number
  fact: JournalAnswerFact
  note?: string
}

export interface JournalAnchor {
  character: JournalQuery['character']
  day: string
  id: string
}
