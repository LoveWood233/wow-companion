import type { InferOutput } from 'valibot'

import { array, boolean, check, integer, literal, maxLength, maxValue, minValue, number, picklist, pipe, regex, strictObject, string, variant } from 'valibot'

const unsigned = pipe(number(), integer(), minValue(0), maxValue(2147483647))
const positive = pipe(unsigned, minValue(1))
const timestamp = pipe(number(), integer(), minValue(1), maxValue(4102444800))
const encoder = new TextEncoder()
const label = pipe(string(), maxLength(192), check(value => value.trim().length > 0 && encoder.encode(value).length <= 192
  && [...value].every((character) => {
    const point = character.codePointAt(0)!
    return point >= 32 && (point < 0xD800 || point > 0xDFFF)
  })))
const common = {
  id: pipe(string(), maxLength(80), regex(/^[\w-]+$/)),
  at: timestamp,
  updatedAt: timestamp,
  level: pipe(positive, maxValue(255)),
  map: unsigned,
  zone: label,
  deaths: unsigned,
}
export const journalDateSchema = pipe(string(), regex(/^\d{4}-\d{2}-\d{2}$/), check((day) => {
  const date = new Date(`${day}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day
}))
const wornItem = strictObject({ slot: pipe(positive, maxValue(19)), itemID: positive, name: label })

/** The addon sends cumulative revisions of each outing. The event time is independent of transport replay. */
const observation = pipe(variant('kind', [
  strictObject({ ...common, kind: literal('outdoor-death'), deaths: positive, map: positive, day: journalDateSchema }),
  strictObject({
    ...common,
    kind: literal('instance-run'),
    instanceID: positive,
    difficultyID: unsigned,
    instanceType: picklist(['party', 'raid']),
    completed: boolean(),
    equipment: pipe(array(wornItem), maxLength(19), check(items => new Set(items.map(item => item.slot)).size === items.length)),
  }),
]), check(row => row.at <= row.updatedAt && (row.kind !== 'instance-run' || row.instanceType === 'raid' || row.completed)))
export type JournalObservation = InferOutput<typeof observation>

/** Older plugins omit this section. A replay contains at most twelve distinct local journal records. */
export const journalBatchSchema = strictObject({
  entries: pipe(array(observation), maxLength(12), check(rows => new Set(rows.map(row => row.id)).size === rows.length)),
})
