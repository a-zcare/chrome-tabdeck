import { localCalendarEntries } from './local-calendar'
import { z } from 'zod'
import ICAL from 'ical.js'
import {
  birthdayDate,
  localDay,
  midnight,
  plus,
  validRange,
  type Range,
} from './dates'
import { safeURL, type Deck } from './model'
import { extension } from './storage'

export type Entry = {
  id: string
  title: string
  date: string
  end?: string
  startTime?: string
  endTime?: string
  url?: string
  source: string
  type: 'events' | 'holidays' | 'birthdays'
  country?: string
  color?: string
  categories?: string[]
  regions?: string[]
  originalDate?: string
}
type Calendar = { id: string; summary: string; backgroundColor?: string }
type Google = {
  calendars: Calendar[]
  selected: string[]
  holidayIds: string[]
  colors: Record<string, string>
  entries: Entry[]
  coverage?: Range
  zone?: string
  updated?: number
}
type HolidayCache = Record<string, { updated: number; entries: Entry[] }>
export const blankGoogle: Google = {
  calendars: [],
  selected: [],
  holidayIds: [],
  colors: {},
  entries: [],
}
export async function readCalendar() {
  if (!extension)
    return {
      google: blankGoogle,
      holidays: {} as HolidayCache,
      ics: [] as Entry[],
    }
  const { google, holidays, ics } = await chrome.storage.local.get([
    'google',
    'holidays',
    'ics',
  ])
  return {
    google: (google ?? blankGoogle) as Google,
    holidays: (holidays ?? {}) as HolidayCache,
    ics: (ics ?? []) as Entry[],
  }
}
export class GoogleCalendarError extends Error {
  constructor(
    readonly stage: 'configuration' | 'permission' | 'account' | 'token' | 'calendars' | 'events',
    message: string,
    readonly status?: number,
  ) { super(message) }
}

export async function withGoogleToken<T>(
  getToken: () => Promise<string>,
  clearToken: (token: string) => Promise<void>,
  request: (token: string) => Promise<T>,
) {
  const first = await getToken()
  try { return await request(first) }
  catch (error) {
    if (!(error instanceof GoogleCalendarError) || error.status !== 401) throw error
    await clearToken(first)
    const next = await getToken()
    try { return await request(next) }
    catch (error) {
      if (error instanceof GoogleCalendarError && error.status === 401) await clearToken(next)
      throw error
    }
  }
}
const googleHost = 'https://www.googleapis.com/*'
const event = z.object({
  id: z.string(),
  summary: z.string().optional(),
  status: z.string().optional(),
  htmlLink: z.string().optional(),
  start: z.object({
    date: z.iso.date().optional(),
    dateTime: z.string().optional(),
  }),
  end: z
    .object({ date: z.iso.date().optional(), dateTime: z.string().optional() })
    .optional(),
})
const calendar = z.object({
  id: z.string(),
  summary: z.string(),
  backgroundColor: z.string().optional(),
})
export async function googlePages<T>(
  path: string,
  token: string,
  schema: z.ZodType<T>,
  params: Record<string, string> = {},
  request = fetch,
) {
  const url = new URL('https://www.googleapis.com/calendar/v3/' + path)
  for (const [key, value] of Object.entries(params))
    url.searchParams.set(key, value)
  const stage = path === 'users/me/calendarList' ? 'calendars' : 'events'
  const result: T[] = []
  for (let i = 0; i < 100; i++) {
    const response = await request(url, {
      headers: { Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(15000),
    }).catch(() => { throw new GoogleCalendarError(stage, 'Google Calendar could not be reached.') })
    if (!response.ok) {
      throw new GoogleCalendarError(stage,
        'Google Calendar HTTP ' + response.status, response.status)
    }
    const page = z
      .object({
        items: z.array(schema).default([]),
        nextPageToken: z.string().optional(),
      })
      .safeParse(await response.json().catch(() => null))
    if (!page.success) throw new GoogleCalendarError(stage, 'Invalid Google Calendar response.')
    const { items, nextPageToken } = page.data
    result.push(...items)
    if (!nextPageToken) return result
    url.searchParams.set('pageToken', nextPageToken)
  }
  throw new GoogleCalendarError(stage, 'Google Calendar returned too many pages.')
}
async function token(interactive: boolean) {
  try {
    const result = await chrome.identity.getAuthToken({ interactive })
    if (result.token) return result.token
  } catch {
    throw new GoogleCalendarError(interactive ? 'account' : 'token', 'Google sign-in is unavailable.')
  }
  throw new GoogleCalendarError(interactive ? 'account' : 'token', 'Google OAuth token unavailable.')
}

const clearToken = (token: string) => chrome.identity.removeCachedAuthToken({ token })

export async function connectGoogle() {
  if (!globalThis.chrome?.runtime?.getManifest?.().oauth2)
    throw new GoogleCalendarError('configuration', 'Configure the OAuth client in the release manifest first.')
  let granted: boolean
  try {
    granted = await chrome.permissions.request({ permissions: ['identity'], origins: [googleHost] })
  } catch {
    throw new GoogleCalendarError('permission', 'Google Calendar permission is unavailable.')
  }
  if (!granted) throw new GoogleCalendarError('permission', 'Google Calendar permission declined.')
  const access = await token(true)
  return navigator.locks.request('tabdeck-google', async () => {
    const google = (await readCalendar()).google
    let cached: string | undefined = access
    const calendars = await withGoogleToken(() => {
      const first = cached
      cached = undefined
      return first ? Promise.resolve(first) : token(false)
    }, clearToken, (value) =>
      googlePages('users/me/calendarList', value, calendar),
    )
    const selected = google.selected.length
      ? google.selected.filter((id) => calendars.some((c) => c.id === id))
      : calendars.slice(0, 1).map((c) => c.id)
    await chrome.storage.local.set({
      google: {
        ...google,
        calendars,
        selected,
        entries: [],
        coverage: undefined,
        zone: undefined,
        updated: undefined,
      },
    })
  })
}
export function normalizeGoogle(
  input: unknown,
  calendar: Calendar,
  google: Google,
  zone: string,
): Entry | undefined {
  const item = event.parse(input)
  if (item.status === 'cancelled') return
  const date =
    item.start.date ??
    (item.start.dateTime && localDay(zone, new Date(item.start.dateTime)))
  if (!date) return
  const end = item.end?.date
    ? plus(item.end.date, -1)
    : item.end?.dateTime
      ? localDay(zone, new Date(Date.parse(item.end.dateTime) - 1))
      : date
  return {
    id: calendar.id + ':' + item.id,
    title: item.summary ?? 'Busy',
    date,
    end,
    startTime: item.start.dateTime,
    endTime: item.end?.dateTime,
    url: item.htmlLink && safeURL(item.htmlLink) ? item.htmlLink : undefined,
    source: calendar.summary,
    color: google.colors[calendar.id] ?? calendar.backgroundColor,
    type: google.holidayIds.includes(calendar.id) ? 'holidays' : 'events',
  }
}
export async function refreshGoogle(range: Range, zone: string) {
  if (!validRange(range)) throw new Error('Choose a range up to 367 days.')
  await navigator.locks.request('tabdeck-google', async () => {
    const google = (await readCalendar()).google
    if (!google.selected.length) return
    if (!await chrome.permissions.contains({ permissions: ['identity'], origins: [googleHost] }))
      throw new GoogleCalendarError('permission', 'Google Calendar permission is unavailable.')
    const entries = await withGoogleToken(() => token(false), clearToken, async (access) => {
      const items: Entry[] = []
      for (const c of google.calendars.filter((c) =>
        google.selected.includes(c.id),
      )) {
        const events = await googlePages(
          'calendars/' + encodeURIComponent(c.id) + '/events',
          access,
          event,
          {
            timeMin: midnight(plus(range.from, -1), zone),
            timeMax: midnight(plus(range.to, 2), zone),
            timeZone: zone,
            singleEvents: 'true',
            orderBy: 'startTime',
          },
        )
        for (const item of events) {
          const entry = normalizeGoogle(item, c, google, zone)
          if (entry && overlaps(entry, range)) items.push(entry)
        }
      }
      return items
    })
    await chrome.storage.local.set({
      google: {
        ...google,
        entries,
        coverage: range,
        zone,
        updated: Date.now(),
      },
    })
  })
}
export async function updateGoogle(update: (data: Google) => Google) {
  await navigator.locks.request('tabdeck-google', async () => {
    const { google } = await readCalendar()
    await chrome.storage.local.set({
      google: {
        ...update(google),
        entries: [],
        coverage: undefined,
        zone: undefined,
        updated: undefined,
      },
    })
  })
}
export async function disconnectGoogle() {
  await navigator.locks.request('tabdeck-google', async () => {
    await chrome.storage.local.remove('google')
    if (await chrome.permissions.contains({ permissions: ['identity'] })) {
      try {
        await chrome.identity.clearAllCachedAuthTokens()
      } finally {
        await chrome.permissions.remove({
          permissions: ['identity'],
          origins: [googleHost],
        })
      }
    }
  })
}
export const overlaps = (e: Entry, r: Range) =>
  e.date <= r.to && (e.end ?? e.date) >= r.from
const holiday = z.object({
  date: z.iso.date(),
  localName: z.string(),
  name: z.string(),
  types: z.array(z.string()),
  counties: z.array(z.string()).nullish(),
  observedDate: z.iso.date().optional(),
  actualDate: z.iso.date().optional(),
})
export interface HolidayProvider {
  name: string
  load(country: string, year: string): Promise<Entry[]>
}
const nager: HolidayProvider = {
  name: 'Nager.Date',
  async load(country, year) {
    const response = await fetch(
      `https://date.nager.at/api/v3/PublicHolidays/${year}/${country}`,
      { signal: AbortSignal.timeout(12000) },
    )
    if (!response.ok)
      throw new Error(`${country} ${year}: HTTP ${response.status}`)
    const entries = z.array(holiday).parse(await response.json())
    return entries.map((item, i) => ({
      id: `nager:${country}:${year}:${i}`,
      title: item.localName || item.name,
      date: item.observedDate ?? item.date,
      originalDate:
        item.actualDate ?? (item.observedDate ? item.date : undefined),
      source: 'Nager.Date',
      type: 'holidays',
      country,
      categories: item.types,
      regions: item.counties ?? [],
    }))
  },
}
export async function refreshHolidays(
  countries: Deck['countries'],
  range: Range,
  provider: HolidayProvider = nager,
) {
  if (!countries.length) throw new Error('Choose at least one country.')
  if (!validRange(range)) throw new Error('Choose a range up to 367 days.')
  const granted = await chrome.permissions.request({
    origins: ['https://date.nager.at/*'],
  })
  if (!granted) throw new Error('Holiday provider permission declined.')
  const years = [
    ...new Set([
      range.from.slice(0, 4),
      ...Array.from(
        {
          length: Number(range.to.slice(0, 4)) - Number(range.from.slice(0, 4)),
        },
        (_, i) => String(Number(range.from.slice(0, 4)) + i + 1),
      ),
    ]),
  ]
  const jobs = countries.flatMap(({ code }) =>
    years.map(async (year) => ({
      key: `${code} ${year}`,
      entries: await provider.load(code, year),
      updated: Date.now(),
    })),
  )
  const results = await Promise.allSettled(jobs)
  await navigator.locks.request('tabdeck-holidays', async () => {
    const { holidays } = await readCalendar()
    for (const result of results)
      if (result.status === 'fulfilled')
        holidays[result.value.key] = result.value
    await chrome.storage.local.set({ holidays })
  })
  if (results.some((r) => r.status === 'rejected'))
    throw new Error(
      'Some countries or years could not be refreshed. Cached coverage is listed below.',
    )
}
export function parseICS(
  text: string,
  label: string,
  range: Range,
  zone: string,
  country?: string,
): Entry[] {
  if (!validRange(range) || text.length > 4_000_000)
    throw new Error('Invalid ICS size or coverage.')
  const root = new ICAL.Component(ICAL.parse(text))
  for (const component of root.getAllSubcomponents('vtimezone')) {
    const timezone = new ICAL.Timezone(component)
    ICAL.TimezoneService.register(timezone)
  }
  const entries: Entry[] = []
  for (const component of root.getAllSubcomponents('vevent')) {
    const e = new ICAL.Event(component)
    const iterator = e.isRecurring() ? e.iterator() : undefined
    let start: ICAL.Time | undefined = iterator ? iterator.next() : e.startDate
    for (let i = 0; start && i < 50000; i++, start = iterator?.next()) {
      const date =
        start.isDate || start.zone === ICAL.Timezone.localTimezone
          ? start.toString().slice(0, 10)
          : localDay(zone, start.toJSDate())
      if (date > range.to) break
      if (date >= range.from) {
        const original = component.getFirstPropertyValue('x-original-date')
        entries.push({
          id: `${label}:${e.uid}:${date}`,
          date,
          title: e.summary || label,
          type: 'holidays',
          source: label,
          country,
          originalDate:
            typeof original === 'string' &&
            z.iso.date().safeParse(original).success
              ? original
              : undefined,
          categories: component
            .getAllProperties('categories')
            .flatMap((p) => p.getValues().map(String)),
        })
      }
    }
  }
  return entries
}
export function calendarEntries(
  deck: Deck,
  data: Awaited<ReturnType<typeof readCalendar>>,
  range: Range,
) {
  if (!validRange(range)) return []
  const birthday: Entry[] = []
  for (
    let year = Number(range.from.slice(0, 4));
    year <= Number(range.to.slice(0, 4));
    year++
  ) {
    for (const b of deck.birthdays) {
      const date = birthdayDate(b, year, deck.preferences.leap)
      if (date)
        birthday.push({
          id: b.id + ':' + year,
          title: b.name + (b.year ? ' · ' + (year - b.year) : ''),
          date,
          type: 'birthdays',
          source: 'Top Deck',
        })
    }
  }
  const countries = new Map(deck.countries.map((c) => [c.code, c.color]))
  return [
    ...localCalendarEntries(deck, range),
    ...birthday,
    ...Object.entries(data.holidays)
      .filter(([key]) => countries.has(key.slice(0, 2)))
      .flatMap(([, cache]) => cache.entries),
    ...data.ics,
    ...(data.google.zone === deck.preferences.zone ? data.google.entries : []),
  ]
    .filter(
      (e) =>
        overlaps(e, range) &&
        (e.type !== 'holidays' ||
          ((!e.country || countries.has(e.country)) &&
            (!deck.holidayTypes.length ||
              e.categories?.some((c) => deck.holidayTypes.includes(c))) &&
            (!deck.regions.length ||
              !e.regions?.length ||
              e.regions.some((r) => deck.regions.includes(r))))),
    )
    .map((e) => ({
      ...e,
      color: e.country ? countries.get(e.country) : e.color,
    }))
    .sort((a, b) =>
      (a.date + (a.startTime ?? '')).localeCompare(
        b.date + (b.startTime ?? ''),
      ),
    )
}
export async function scheduleBirthdays(deck: Deck) {
  if (!extension) return
  return navigator.locks.request('tabdeck-birthdays', async () => {
    const today = localDay(deck.preferences.zone)
    const year = Number(today.slice(0, 4))
    for (const alarm of await chrome.alarms.getAll())
      if (alarm.name.startsWith('birthday:'))
        await chrome.alarms.clear(alarm.name)
    for (const b of deck.birthdays.filter((b) => b.remind)) {
      for (let offset = 0; offset < 9; offset++) {
        const day = birthdayDate(b, year + offset, deck.preferences.leap)
        if (!day || day < today) continue
        const start =
          Date.parse(midnight(day, deck.preferences.zone)) + 9 * 3600000
        if (start <= Date.now()) continue
        await chrome.alarms.create('birthday:' + b.id, { when: start })
        break
      }
    }
  })
}
