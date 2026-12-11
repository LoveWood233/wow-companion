import type { InferOutput } from 'valibot'

import type { AffinityLevel, CharacterAffinity, CharacterAffinityArchive, JournalAnnotation, MemoryCharacter } from './wow-companion-memory'

import { boolean, optional, strictObject } from 'valibot'

import { journalDateSchema } from './wow-companion-journal'
import { journalCommentFields, journalCommentTextSchema, journalEntryIdSchema, memoryCharacterSchema } from './wow-companion-memory'

export const journalPageRequestSchema = strictObject({ character: memoryCharacterSchema, day: optional(journalDateSchema), after: optional(journalEntryIdSchema), favoritesOnly: optional(boolean()), focus: optional(journalEntryIdSchema) })
export type JournalPageRequest = InferOutput<typeof journalPageRequestSchema>

const commentKey = { character: memoryCharacterSchema, ...journalCommentFields }
export const journalCommentRequestSchema = strictObject(commentKey)
export const journalSaveCommentSchema = strictObject({ ...commentKey, text: journalCommentTextSchema })
export type JournalCommentRequest = InferOutput<typeof journalCommentRequestSchema>
export type JournalSaveComment = InferOutput<typeof journalSaveCommentSchema>

export interface JournalReaderCharacter {
  character: MemoryCharacter
  name: string
  realm: string
  online: boolean
  updatedAt: number
}

type PromotionFact = Omit<CharacterAffinityArchive['promotions'][number], 'occurredAt'> & { kind: 'promotion' }
export interface JournalEntry {
  id: string
  recallEnabled?: boolean
  annotation?: JournalAnnotation
  revision: string
  occurredAt: number
  stage: AffinityLevel
  fact: CharacterAffinityArchive['nodes'][number]['fact'] | PromotionFact
}

export interface JournalPage {
  progress: CharacterAffinity | null
  days: string[]
  day: string | null
  rows: JournalEntry[]
  next: string | null
}
