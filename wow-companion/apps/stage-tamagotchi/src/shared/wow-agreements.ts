import type { InferOutput } from 'valibot'

import { array, boolean, check, integer, literal, maxLength, maxValue, minLength, minValue, nullable, number, optional, picklist, pipe, regex, strictObject, string, trim, variant } from 'valibot'

const text = pipe(string(), trim(), minLength(1), maxLength(500))
const id = pipe(string(), minLength(1), maxLength(160))
const revision = pipe(number(), integer(), minValue(1))
const mapName = nullable(pipe(string(), trim(), minLength(1), maxLength(160)))

const positive = (maximum: number) => pipe(number(), integer(), minValue(1), maxValue(maximum))
const gameId = positive(2147483647)
export const agreementGoalSchema = variant('kind', [
  strictObject({ kind: literal('level'), amount: positive(255) }),
  strictObject({ kind: literal('gold'), amount: positive(Math.floor(Number.MAX_SAFE_INTEGER / 10000)) }),
  strictObject({ kind: literal('item'), itemId: gameId, amount: gameId }),
  strictObject({ kind: literal('quest'), questId: gameId }),
  strictObject({ kind: literal('profession'), profession: pipe(string(), regex(/\S/), maxLength(192)), amount: positive(65535) }),
])
export type AgreementGoal = InferOutput<typeof agreementGoalSchema>

export const agreementSchema = pipe(strictObject({
  id,
  revision,
  title: text,
  target: mapName,
  goal: optional(agreementGoalSchema),
  mapId: nullable(pipe(number(), integer(), minValue(1))),
  observedOutside: boolean(),
  status: picklist(['active', 'completed', 'cancelled']),
  createdAt: number(),
  updatedAt: number(),
}), check(row => !row.goal || (row.target === null && row.mapId === null && !row.observedOutside)))
export type Agreement = InferOutput<typeof agreementSchema>
/** Live progress belongs to a single reading. It never enters a saved agreement. */
export interface AgreementView extends Agreement {
  progress?: { current: number, target: number }
  canConfirm?: boolean
}
export const agreementsSchema = pipe(array(agreementSchema), check(rows =>
  new Set(rows.map(row => row.id)).size === rows.length && rows.filter(row => row.status === 'active').length <= 3))

export const agreementCommandSchema = pipe(strictObject({
  operation: picklist(['create', 'edit', 'complete', 'cancel']),
  id,
  revision: nullable(revision),
  title: nullable(text),
  target: mapName,
  goal: optional(nullable(agreementGoalSchema)),
}), check(command => !command.goal || command.target === null))
export type AgreementCommand = InferOutput<typeof agreementCommandSchema>
export type AgreementResult = 'saved' | 'full' | 'stale' | 'missing' | 'map-required' | 'ambiguous-map' | 'tracking'
