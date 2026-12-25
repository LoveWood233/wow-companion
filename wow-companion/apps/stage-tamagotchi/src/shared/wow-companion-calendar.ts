import { array, check, integer, maxLength, maxValue, minValue, nullable, number, object, optional, picklist, pipe, regex, string } from 'valibot'

/** A complete first-login calendar batch, dated by the game server. Old bridges omit this optional observation. */
export const calendarBatchSchema = object({
  day: pipe(string(), regex(/^\d{4}-\d{2}-\d{2}$/)),
  /** Unix seconds. The realm reports its next reset, including regional and seasonal changes. */
  nextWeeklyResetAt: optional(pipe(number(), integer(), minValue(1), maxValue(4102444800))),
  /** Minutes east of UTC at observation time. Omit the offset when the realm clock is unavailable. */
  serverUtcOffsetMinutes: optional(pipe(number(), integer(), minValue(-720), maxValue(840), check(value => value % 15 === 0))),
  items: pipe(array(object({
    title: pipe(string(), maxLength(160)),
    action: picklist(['start', 'end', 'personal_start', 'personal_end', 'reset', 'reset_soon']),
    when: pipe(string(), regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)),
  })), maxLength(32)),
})

export const calendarSchema = optional(nullable(calendarBatchSchema))
