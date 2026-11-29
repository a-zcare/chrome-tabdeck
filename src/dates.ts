import { Temporal } from '@js-temporal/polyfill'
import type { Birthday, Deck } from './model'
export type Range = { from: string; to: string }
export const localDay = (zone: string, now = new Date()) =>
  Temporal.Instant.from(now.toISOString())
    .toZonedDateTimeISO(zone)
    .toPlainDate()
    .toString()
export const plus = (day: string, n: number) =>
  Temporal.PlainDate.from(day).add({ days: n }).toString()
export const difference = (from: string, to: string) =>
  Temporal.PlainDate.from(from).until(to).days
export const midnight = (day: string, zone: string) =>
  Temporal.PlainDate.from(day).toZonedDateTime(zone).toInstant().toString()
export function viewRange(
  day: string,
  view: Deck['preferences']['view'],
  monday: boolean,
): Range {
  const date = Temporal.PlainDate.from(day)
  if (view === 'day') return { from: day, to: day }
  if (view === 'week') {
    const from = plus(day, -((date.dayOfWeek - (monday ? 1 : 0) + 7) % 7))
    return { from, to: plus(from, 6) }
  }
  return {
    from: date.with({ day: 1 }).toString(),
    to: date.with({ day: date.daysInMonth }).toString(),
  }
}
export function birthdayDate(
  b: Birthday,
  year: number,
  leap: Deck['preferences']['leap'],
) {
  if (b.year && year < b.year) return
  const date = Temporal.PlainDate.from({ year, month: b.month, day: b.day })
  if (date.day === b.day) return date.toString()
  if (leap === 'feb28') return date.toString()
  if (leap === 'mar1') return date.add({ days: 1 }).toString()
}
export function validRange(range: Range) {
  try {
    return (
      difference(range.from, range.to) >= 0 &&
      difference(range.from, range.to) <= 366
    )
  } catch {
    return false
  }
}


export const zonedInputToInstant = (input: string, zone: string, disambiguation: 'reject' | 'compatible' = 'reject') =>
  Temporal.PlainDateTime.from(input)
    .toZonedDateTime(zone, { disambiguation })
    .toInstant()
    .toString()

export const instantToZonedInput = (value: string, zone: string) =>
  Temporal.Instant.from(value).toZonedDateTimeISO(zone).toPlainDateTime()
    .toString({ smallestUnit: 'minute' })
