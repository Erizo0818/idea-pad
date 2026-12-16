// Calendar days and months as text: `2026-12-20` and `2026-12`. A due date is a day on the
// calendar of the reader, so it has no time and no time zone.

export type Day = string
export type Month = string

const pad = (value: number, length = 2): string => String(value).padStart(length, '0')

/** The same day in UTC. All counting happens there, because UTC has no clock changes. */
const utc = (day: Day): Date => new Date(`${day}T00:00:00Z`)

export function isDay(value: unknown): value is Day {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = utc(value)
  // Why the second check: some engines turn `2026-02-30` into a day in March.
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value)
}

export function today(now: Date = new Date()): Day {
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export const monthOf = (day: Day): Month => day.slice(0, 7)

const FIRST_MONTH = 1 * 12
const LAST_MONTH = 9999 * 12 + 11

/** Stops at the years that a `Day` can name. */
export function addMonths(month: Month, count: number): Month {
  const wanted = Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1 + count
  const index = Math.min(Math.max(wanted, FIRST_MONTH), LAST_MONTH)
  return `${pad(Math.floor(index / 12), 4)}-${pad((index % 12) + 1)}`
}

/** Days from `from` to `to`. Negative when `to` is earlier. */
export function daysBetween(from: Day, to: Day): number {
  return Math.round((utc(to).getTime() - utc(from).getTime()) / 86_400_000)
}

/** The days of a month in weeks from Monday to Sunday. `null` is a cell outside the month. */
export function monthCells(month: Month): (Day | null)[] {
  const before = (utc(`${month}-01`).getUTCDay() + 6) % 7
  const days = Array.from({ length: 31 }, (_, index) => `${month}-${pad(index + 1)}`).filter(isDay)
  const after = (7 - ((before + days.length) % 7)) % 7
  return [...Array<null>(before).fill(null), ...days, ...Array<null>(after).fill(null)]
}

/** Why they are kept: it is slow to make one, and a list needs three for each row. */
const formats = new Map<string, Intl.DateTimeFormat>()

export function formatDay(locale: string, day: Day, options: Intl.DateTimeFormatOptions): string {
  const key = JSON.stringify([locale, options])
  let format = formats.get(key)
  if (!format) formats.set(key, (format = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' })))
  return format.format(utc(day))
}
