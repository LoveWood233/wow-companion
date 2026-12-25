import { parse, safeParse } from 'valibot'
import { expect, it } from 'vitest'

import { calendarSchema } from './wow-companion-calendar'
import { connectionSchema } from './wow-connection'

it.each(['window-minimized', 'window-occluded', 'grid-invalid', 'grid-unreadable'])('accepts connection diagnostics for %s', (reason) => {
  const value = {
    phase: 'blocked',
    reason,
    attempts: 1,
    consecutive: 0,
    lastFrameAt: null,
    calibratedAt: null,
    retrySeconds: 0,
    calibration: null,
  }
  expect(parse(connectionSchema, value)).toEqual(value)
  expect(safeParse(connectionSchema, { ...value, reason: 'unknown-error' }).success).toBe(false)
})

it('keeps old calendars and validates optional realm dates and offsets', () => {
  const original = { day: '2026-12-12', items: [] }
  expect(parse(calendarSchema, original)).toEqual(original)
  const timed = { ...original, nextWeeklyResetAt: 1797480000, serverUtcOffsetMinutes: -210 }
  expect(parse(calendarSchema, timed)).toEqual(timed)
  expect(safeParse(calendarSchema, { ...timed, nextWeeklyResetAt: 1797480000000 }).success).toBe(false)
  expect(safeParse(calendarSchema, { ...timed, serverUtcOffsetMinutes: 481 }).success).toBe(false)
  expect(safeParse(calendarSchema, { ...timed, serverUtcOffsetMinutes: 900 }).success).toBe(false)
})
