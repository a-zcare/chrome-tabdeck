import ICAL from 'ical.js'
import type { Entry } from './calendar'
import type { CalendarFile, Deck, LocalEvent } from './model'
import { localDay, plus, zonedInputToInstant, type Range } from './dates'

const blankCalendar = () => {
  const calendar = new ICAL.Component('vcalendar')
  calendar.addPropertyWithValue('prodid', '-//A-Z Care//Top Deck//EN')
  calendar.addPropertyWithValue('version', '2.0')
  return calendar
}

function parseCalendar(text: string) {
  const calendar = new ICAL.Component(ICAL.parse(text))
  if (calendar.name !== 'vcalendar' || calendar.getFirstPropertyValue('version') !== '2.0')
    throw new Error('Expected an iCalendar 2.0 file.')
  return calendar
}

function withTimezones<T>(calendar: ICAL.Component, work: () => T): T {
  const previous = new Map<string, ICAL.Timezone | undefined>()
  try {
    for (const component of calendar.getAllSubcomponents('vtimezone')) {
      const timezone = new ICAL.Timezone(component)
      if (!timezone.tzid || ['UTC', 'GMT', 'Z'].includes(timezone.tzid)) continue
      if (!previous.has(timezone.tzid)) previous.set(timezone.tzid, ICAL.TimezoneService.get(timezone.tzid))
      ICAL.TimezoneService.register(timezone)
    }
    return work()
  } finally {
    for (const [name, timezone] of previous) {
      if (timezone) ICAL.TimezoneService.register(timezone)
      else ICAL.TimezoneService.remove(name)
    }
  }
}

export function prepareCalendarFile(text: string) {
  if (text.length > 1_000_000) throw new Error('Calendar file exceeds the size limit.')
  const original = parseCalendar(text)
  const events = original.getAllSubcomponents('vevent')
  if (!events.length || events.length > 5000) throw new Error('Expected 1–5000 events.')
  const calendar = blankCalendar()
  withTimezones(original, () => {
    for (const event of events) {
      const entry = new ICAL.Event(event)
      if (!entry.uid || !entry.startDate) throw new Error('An event has no UID or start date.')
      entry.startDate.toString()
      entry.endDate.toString()
    }
  })
  for (const component of original.getAllSubcomponents()) {
    if (component.name === 'vevent' || component.name === 'vtimezone') calendar.addSubcomponent(component)
  }
  return { content: calendar.toString(), count: events.length }
}

function toEntry(event: LocalEvent, zone: string, source: string): Entry {
  const allDay = event.start.length === 10
  return {
    id: event.id,
    title: event.title,
    date: allDay ? event.start : localDay(zone, new Date(event.start)),
    end: allDay ? plus(event.end, -1) : localDay(zone, new Date(Date.parse(event.end) - 1)),
    startTime: allDay ? undefined : event.start,
    endTime: allDay ? undefined : event.end,
    source,
    type: 'events',
  }
}

function readFileEvents(file: CalendarFile, range: Range, zone: string): Entry[] {
  const calendar = parseCalendar(file.content)
  return withTimezones(calendar, () => {
    const toValue = (time: ICAL.Time, tzid?: string) => {
      if (time.isDate) return time.toString()
      if (time.zone === ICAL.Timezone.localTimezone)
        return zonedInputToInstant(time.toString(), tzid || zone, 'compatible')
      return time.toJSDate().toISOString()
    }
    const entries: Entry[] = []
    const components = calendar.getAllSubcomponents('vevent')
    const overrides = new Map<string, ICAL.Event[]>()
    for (const component of components) {
      const event = new ICAL.Event(component, { exceptions: [] })
      if (!event.isRecurrenceException()) continue
      const siblings = overrides.get(event.uid) ?? []
      siblings.push(event)
      overrides.set(event.uid, siblings)
    }
    const earliest = plus(range.from, -2)
    const latest = plus(range.to, 2)
    let steps = 0
    for (const component of components) {
      const event = new ICAL.Event(component, { exceptions: [] })
      if (event.isRecurrenceException() || component.getFirstPropertyValue('status') === 'CANCELLED') continue
      for (const exception of overrides.get(event.uid) ?? []) event.relateException(exception)
      const iterator = event.isRecurring() ? event.iterator() : undefined
      for (let start: ICAL.Time | undefined = iterator ? iterator.next() : event.startDate; start && steps < 50000; start = iterator?.next()) {
        steps++
        // Recurrence starts are ordered. The extra margin covers time-zone shifts.
        if (start.toString().slice(0, 10) > latest) break
        const occurrence = event.getOccurrenceDetails(start)
        if (occurrence.item.component.getFirstPropertyValue('status') === 'CANCELLED' ||
            occurrence.endDate.toString().slice(0, 10) < earliest) continue
        const timezone = occurrence.item.component.getFirstProperty('dtstart')?.getParameter('tzid')
        const tzid = typeof timezone === 'string' ? timezone : undefined
        const first = toValue(occurrence.startDate, tzid)
        const last = toValue(occurrence.endDate, tzid)
        const end = Date.parse(last) > Date.parse(first) ? last
          : first.length === 10 ? plus(first, 1) : new Date(Date.parse(first) + 1000).toISOString()
        const entry = toEntry({
          id: file.id + ':' + event.uid + ':' + start.toString(),
          title: occurrence.item.summary || file.name, start: first, end,
        }, zone, file.name)
        if (entry.date <= range.to && entry.end! >= range.from) entries.push(entry)
      }
    }
    return entries
  })
}

const fileCache = new WeakMap<CalendarFile, Map<string, Entry[]>>()

function cachedFileEntries(file: CalendarFile, range: Range, zone: string) {
  const key = [range.from, range.to, zone].join(' ')
  let cache = fileCache.get(file)
  if (!cache) {
    cache = new Map()
    fileCache.set(file, cache)
  }
  const cached = cache.get(key)
  if (cached) return cached
  let entries: Entry[]
  try { entries = readFileEvents(file, range, zone) }
  catch { entries = [] }
  if (cache.size >= 8) cache.delete(cache.keys().next().value!)
  cache.set(key, entries)
  return entries
}

export function localCalendarEntries(deck: Deck, range: Range) {
  const zone = deck.preferences.zone
  return [
    ...(deck.localEvents ?? []).map((event) => toEntry(event, zone, 'Top Deck')),
    ...(deck.calendarFiles ?? []).flatMap((file) => cachedFileEntries(file, range, zone)),
  ]
}

export function exportCalendar(deck: Deck) {
  const calendar = blankCalendar()
  const timezones = new Set<string>()
  for (const file of deck.calendarFiles ?? []) {
    for (const component of parseCalendar(file.content).getAllSubcomponents()) {
      if (component.name === 'vevent') calendar.addSubcomponent(component)
      if (component.name === 'vtimezone') {
        const name = String(component.getFirstPropertyValue('tzid'))
        if (!timezones.has(name)) calendar.addSubcomponent(component)
        timezones.add(name)
      }
    }
  }
  const asTime = (value: string) => value.length === 10
    ? ICAL.Time.fromDateString(value)
    : ICAL.Time.fromJSDate(new Date(value), true)
  for (const event of deck.localEvents ?? []) {
    const component = new ICAL.Component('vevent')
    component.addPropertyWithValue('uid', event.id + '@top-deck')
    component.addPropertyWithValue('dtstamp', ICAL.Time.fromJSDate(new Date(), true))
    component.addPropertyWithValue('summary', event.title)
    component.addPropertyWithValue('dtstart', asTime(event.start))
    component.addPropertyWithValue('dtend', asTime(event.end))
    calendar.addSubcomponent(component)
  }
  return calendar.toString() + '\r\n'
}
