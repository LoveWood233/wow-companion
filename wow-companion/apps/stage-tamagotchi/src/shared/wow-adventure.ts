import type { InferOutput } from 'valibot'

import type { MemoryCharacter } from './wow-companion-memory'

import { array, boolean, integer, literal, maxLength, maxValue, minLength, minValue, nullable, number, pipe, strictObject, string, trim, variant } from 'valibot'

import { calendarBatchSchema } from './wow-companion-calendar'
import { copperSchema, moneyIdSchema } from './wow-companion-gold'

const bounded = (min: number, max: number) => pipe(number(), integer(), minValue(min), maxValue(max))
const id = pipe(string(), minLength(1), maxLength(64))
const title = pipe(string(), trim(), minLength(1), maxLength(96))
const item = bounded(1, 2147483647)
const quantity = bounded(1, 999999)
const moment = bounded(0, 8640000000000000)
const fallback = { weekday: bounded(0, 6), hour: bounded(0, 23), minute: bounded(0, 59) }
const position = strictObject({ level: bounded(0, 255), zone: pipe(string(), maxLength(256)) })
const wallet = strictObject({ firstAt: moment, lastAt: moment, first: copperSchema, last: copperSchema })
const supply = { itemID: item, title, minimum: quantity }

/** Stored inside one character journal. Wallet samples span at most one server hour each. */
export const adventureSchema = strictObject({
  login: nullable(moneyIdSchema),
  current: position,
  previous: nullable(position),
  shown: boolean(),
  dungeon: nullable(string()),
  tasks: pipe(array(strictObject({ id, title, doneOn: nullable(string()), daily: boolean() })), maxLength(60)),
  supplies: pipe(array(strictObject({ ...supply, pending: boolean(), notified: boolean() })), maxLength(30)),
  calendar: nullable(calendarBatchSchema),
  reset: nullable(moment),
  offset: bounded(-840, 840),
  fallback: strictObject(fallback),
  wallet: pipe(array(wallet), maxLength(1100)),
})

export type Adventure = InferOutput<typeof adventureSchema>

export const adventureActionSchema = variant('type', [
  strictObject({ type: literal('add'), title, daily: boolean() }),
  strictObject({ type: literal('check'), id, done: boolean(), day: string() }),
  strictObject({ type: literal('remove'), id }),
  strictObject({ type: literal('supply'), ...supply }),
  strictObject({ type: literal('forget'), itemID: item }),
  strictObject({ type: literal('fallback'), ...fallback }),
])

export type AdventureAction = InferOutput<typeof adventureActionSchema>
export interface AdventureChange {
  character: MemoryCharacter
  action: AdventureAction
}

export interface AdventureReport {
  start: number
  end: number
  levels: number
  maps: string[]
  gear: string[]
  completed: string[]
  favorites: number
  netCopper: number | null
  runs: number
}

export interface AdventurePage {
  today: string
  offset: number
  useServerReset: boolean
  fallback: Adventure['fallback']
  current: Adventure['current']
  previous: Adventure['previous']
  calendar: Adventure['calendar']
  tasks: Array<{ id: string, title: string, done: boolean, daily: boolean }>
  supplies: Array<{ itemID: number, title: string, minimum: number, count: number | null }>
  lockouts: Array<{ id: number, name: string, resetAt: number }>
  reports: AdventureReport[]
}

export interface AdventureNotice {
  welcome: boolean
  previous: Adventure['previous']
  open: number
  missing: Array<{ title: string, deficit: number }>
}
