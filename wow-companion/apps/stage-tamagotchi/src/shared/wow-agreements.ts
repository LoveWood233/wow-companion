import type { InferOutput } from 'valibot'

import { array, boolean, check, integer, maxLength, minLength, minValue, nullable, number, picklist, pipe, strictObject, string, trim } from 'valibot'

const text = pipe(string(), trim(), minLength(1), maxLength(500))
const id = pipe(string(), minLength(1), maxLength(160))
const revision = pipe(number(), integer(), minValue(1))
const mapName = nullable(pipe(string(), trim(), minLength(1), maxLength(160)))

export const agreementSchema = strictObject({
  id,
  revision,
  title: text,
  target: mapName,
  mapId: nullable(pipe(number(), integer(), minValue(1))),
  observedOutside: boolean(),
  status: picklist(['active', 'completed', 'cancelled']),
  createdAt: number(),
  updatedAt: number(),
})
export type Agreement = InferOutput<typeof agreementSchema>
export const agreementsSchema = pipe(array(agreementSchema), check(rows =>
  new Set(rows.map(row => row.id)).size === rows.length && rows.filter(row => row.status === 'active').length <= 3))

export const agreementCommandSchema = strictObject({
  operation: picklist(['create', 'edit', 'complete', 'cancel']),
  id,
  revision: nullable(revision),
  title: nullable(text),
  target: mapName,
})
export type AgreementCommand = InferOutput<typeof agreementCommandSchema>
export type AgreementResult = 'saved' | 'full' | 'stale' | 'missing' | 'map-required' | 'ambiguous-map'
