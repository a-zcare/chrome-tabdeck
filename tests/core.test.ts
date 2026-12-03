import test from 'node:test'
import assert from 'node:assert/strict'
import { z } from 'zod'
import { zipSync, unzipSync, strFromU8, strToU8 } from 'fflate'
import { createHash } from 'node:crypto'
import { exportCalendar, localCalendarEntries, prepareCalendarFile } from '../src/local-calendar'
import { birthdayDate, localDay, midnight, viewRange } from '../src/dates'
import { deckSchema, defaults, makeTemplate, migrateLegacyQuickLinks } from '../src/model'
import { artwork, backup, parseBackup, parseNight } from '../src/transfer'
import {
  blankGoogle,
  calendarEntries,
  googlePages,
  normalizeGoogle,
  parseICS,
} from '../src/calendar'

test('Riga boundaries, DST and week start', () => {
  assert.equal(
    localDay('Europe/Riga', new Date('2026-11-24T22:15:00Z')),
    '2026-11-25',
  )
  assert.equal(midnight('2026-03-29', 'Europe/Riga'), '2026-03-28T22:00:00Z')
  assert.equal(midnight('2026-03-30', 'Europe/Riga'), '2026-03-29T21:00:00Z')
  assert.deepEqual(viewRange('2026-11-24', 'week', true), {
    from: '2026-11-23',
    to: '2026-11-29',
  })
  assert.deepEqual(viewRange('2026-11-24', 'week', false), {
    from: '2026-11-22',
    to: '2026-11-28',
  })
  const b = {
    id: '1',
    name: 'Leap',
    day: 29,
    month: 2,
    year: 2000,
    own: false,
    remind: false,
  }
  assert.equal(birthdayDate(b, 2026, 'feb28'), '2026-02-28')
  assert.equal(birthdayDate(b, 2026, 'mar1'), '2026-03-01')
  assert.equal(birthdayDate(b, 2026, 'leap'), undefined)
  assert.equal(birthdayDate(b, 2028, 'leap'), '2028-02-29')
})

test('profile layout migration keeps chosen layouts and tile data', () => {
  const previous = structuredClone(defaults()) as any
  const profile = previous.profiles[0]
  profile.layout = 'grid'
  profile.compact = 'list'
  profile.tiles[0].style = { shape: 'circle', fill: '#123456' }
  profile.expandedBookmarks = undefined
  profile.bookmarksCollapsed = undefined
  profile.calendarCollapsed = undefined
  profile.calendarUnderBookmarks = undefined
  profile.calendarMode = undefined
  profile.tileSizing = undefined
  previous.preferences.textSize = undefined
  const restored = deckSchema.parse(previous)
  assert.equal(restored.profiles[0].layout, 'grid')
  assert.equal(restored.profiles[0].compact, 'list')
  assert.deepEqual(restored.profiles[0].tiles[0].style, { shape: 'circle', fill: '#123456' })
  assert.deepEqual(restored.profiles[0].expandedBookmarks, [])
  assert.equal(restored.profiles[0].calendarMode, 'today')
  assert.equal(restored.profiles[0].calendarUnderBookmarks, true)
  assert.equal(defaults().profiles[0].layout, 'compact')
  assert.equal(defaults().profiles[0].tileSizing.size, 'large')
  assert.equal(restored.profiles[0].tileSizing.size, 'small')
  assert.deepEqual(
    [restored.profiles[0].tileSizing.width, restored.profiles[0].tileSizing.height, restored.profiles[0].tileSizing.gap],
    [86, 92, 9],
  )
  assert.equal(restored.profiles[0].showGroups, true)
  assert.equal(restored.preferences.textSize, undefined)
  assert.equal(defaults().preferences.textSize, 'normal')
})

test('legacy Quick Links migrate into profile favorites without URL duplicates', () => {
  const previous = structuredClone(defaults()) as any
  const profile = previous.profiles[0]
  const existing = profile.tiles[0]
  profile.quickLinks = [
    { title: 'Same link', url: existing.url },
    { name: 'New favorite', href: 'https://example.org/' },
  ]
  profile.panels.push({ id: 'quickLinks', items: [{ title: 'Panel link', url: 'https://panel.example/' }] })
  const migrated = migrateLegacyQuickLinks(previous)
  const restored = deckSchema.parse(migrated.value)
  assert.equal(migrated.migrated, 2)
  assert.equal(restored.profiles[0].panels.length, 3)
  assert.equal(restored.profiles[0].tiles.filter((tile) => tile.url === existing.url).length, 1)
  assert.equal(restored.profiles[0].tiles.find((tile) => tile.url === 'https://example.org/')?.favorite, true)
  assert.equal(restored.profiles[0].tiles.find((tile) => tile.url === 'https://panel.example/')?.favorite, true)
  assert.equal('quickLinks' in (restored.profiles[0] as any), false)
})

test('layout mode changes preserve explicit ordering and free positions', () => {
  const deck = structuredClone(defaults())
  const profile = deck.profiles[0]
  profile.tiles[0].pos = { x: 3, y: 5, w: 4, h: 2 }
  profile.groups[0].pos = { x: 2, y: 9, w: 8, h: 5 }
  const before = { tiles: profile.tiles.map((tile) => tile.pos), groups: profile.groups.map((group) => group.pos) }
  const tileOrder = profile.tiles.map((tile) => tile.id)
  const groupOrder = profile.groups.map((group) => group.id)
  for (const layout of ['grid', 'list', 'free', 'compact'] as const) profile.layout = layout
  assert.deepEqual(profile.tiles.map((tile) => tile.pos), before.tiles)
  assert.deepEqual(profile.groups.map((group) => group.pos), before.groups)
  assert.deepEqual(profile.tiles.map((tile) => tile.id), tileOrder)
  assert.deepEqual(profile.groups.map((group) => group.id), groupOrder)
})

test('nightTab shape, order, local images and unsupported URLs', () => {
  const old = {
    nightTab: true,
    version: '7.0.0',
    bookmark: [
      {
        name: { text: 'Demo' },
        collapse: true,
        items: [
          {
            url: 'https://example.org/',
            display: {
              name: { text: 'One', show: false },
              visual: {
                image: {
                  url: 'https://raw.githubusercontent.com/a-zcare/browser-bookmarks/main/github.png',
                },
              },
            },
          },
          { url: 'javascript:alert(1)' },
          {
            url: 'https://example.com/',
            background: {
              show: true,
              image: { url: 'https://example.com/a.png' },
            },
          },
        ],
      },
    ],
  }
  const result = parseNight(old)
  assert.equal(result.groups[0].collapsed, true)
  assert.deepEqual(
    result.tiles.map((t) => t.title),
    ['One', 'https://example.com/'],
  )
  assert.equal(result.tiles[0].style.label, 'hidden')
  assert.deepEqual(result.tiles[0].image, { gallery: 'github.webp' })
  assert.equal(result.issues.length, 2)
  assert.throws(() => parseNight({ nightTab: true, bookmark: [{}] }))
})

test('nightTab maps only known artwork from verified GitHub repositories', () => {
  assert.deepEqual(
    artwork('https://raw.githubusercontent.com/a-zcare/chrome-tabdeck/main/public/gallery/github.webp'),
    { gallery: 'github.webp' },
  )
  assert.deepEqual(
    artwork('https://raw.githubusercontent.com/a-zcare/browser-bookmarks/main/github.webp'),
    { gallery: 'github.webp' },
  )
  assert.equal(artwork('https://raw.githubusercontent.com/a-zcare/chrome-tabdeck/main/public/gallery/qwen.webp'), undefined)
  assert.equal(artwork('https://raw.githubusercontent.com/unrelated/chrome-tabdeck/main/public/gallery/github.webp'), undefined)
  assert.deepEqual(
    artwork('https://raw.githubusercontent.com/a-zcare/browser-bookmarks/main/qdrant.webp'),
    { gallery: 'qdrant.webp' },
  )

  const externalUrl = 'https://example.com/a-zcare/browser-bookmarks/main/github.webp'
  const missing = parseNight({
    nightTab: true,
    bookmark: [{
      name: { text: 'Image sources' },
      items: [
        'https://raw.githubusercontent.com/a-zcare/browser-bookmarks/main/unlisted-test-only.webp',
        'https://a-zcare.github.io/browser-bookmarks/unlisted-test-only.webp',
        externalUrl,
      ].map((url) => ({
        url: 'https://test.example/',
        display: { visual: { image: { url } } },
      })),
    }],
  })
  assert.equal(missing.tiles.length, 3)
  assert.ok(missing.tiles.every((tile) => tile.image === undefined))
  assert.equal(missing.issues.length, 3)
  assert.deepEqual(missing.external, { [missing.tiles[2].id]: externalUrl })
})

test('archive excludes optional private data and rejects damaged bytes', async () => {
  const deck = defaults()
  deck.notes.push({ id: 'a', title: 'private note', body: 'body', tags: [] })
  deck.birthdays.push({
    id: 'b',
    name: 'private birthday',
    month: 1,
    day: 2,
    remind: false,
    own: false,
  })
  deck.profiles[0].tiles.push({
    ...deck.profiles[0].tiles[0],
    id: 'pin',
    url: '',
    note: 'a',
  })
  const bytes = await backup(deck, false, false)
  const restored = await parseBackup(bytes)
  assert.equal(restored.deck.notes.length, 0)
  assert.equal(restored.deck.birthdays.length, 0)
  assert.equal(restored.deck.profiles[0].tiles.length, 6)
  const complete = await parseBackup(await backup(deck, true, true))
  assert.equal(complete.deck.notes[0].title, 'private note')
  assert.equal(complete.deck.birthdays[0].name, 'private birthday')
  assert.equal(complete.deck.profiles[0].tiles.at(-1)?.note, 'a')
  await assert.rejects(() => parseBackup(bytes.slice(0, 20)))
  assert.throws(() => deckSchema.parse({ ...deck, active: 'missing' }))
  const template = JSON.stringify(makeTemplate(deck.profiles[0]))
  for (const privateValue of [
    'https://',
    'private note',
    'private birthday',
    'github.webp',
    'token',
    'entries',
  ])
    assert.ok(!template.includes(privateValue))
})

test('Google pagination and normalization using synthetic responses', async () => {
  const seen: string[] = []
  const request: typeof fetch = async (url) => {
    const value = new URL(String(url))
    seen.push(value.searchParams.get('pageToken') ?? 'first')
    return Response.json(
      seen.length === 1
        ? { items: [{ id: 'one' }], nextPageToken: 'next' }
        : { items: [{ id: 'two' }] },
    )
  }
  assert.deepEqual(
    await googlePages(
      'calendars/demo/events',
      'fixture',
      z.object({ id: z.string() }),
      { singleEvents: 'true' },
      request,
    ),
    [{ id: 'one' }, { id: 'two' }],
  )
  assert.deepEqual(seen, ['first', 'next'])
  const cal = { id: 'demo', summary: 'Sample' }
  const allDay = normalizeGoogle(
    {
      id: 'original_20261201',
      summary: 'Recurring',
      start: { date: '2026-12-01' },
      end: { date: '2026-12-03' },
    },
    cal,
    blankGoogle,
    'Europe/Riga',
  )
  assert.equal(allDay?.end, '2026-12-02')
  const timed = normalizeGoogle(
    {
      id: 't',
      start: { dateTime: '2026-11-24T22:30:00Z' },
      end: { dateTime: '2026-11-24T23:00:00Z' },
    },
    cal,
    blankGoogle,
    'Europe/Riga',
  )
  assert.equal(timed?.date, '2026-11-25')
  assert.equal(
    normalizeGoogle(
      { id: 'old', status: 'cancelled', start: {} },
      cal,
      blankGoogle,
      'Europe/Riga',
    ),
    undefined,
  )
  await assert.rejects(
    () =>
      googlePages(
        'users/me/calendarList',
        'fixture',
        z.unknown(),
        {},
        async () => new Response(null, { status: 403 }),
      ),
    /403/,
  )
})

test('holiday providers combine countries, recurring ICS and observed days', () => {
  const deck = defaults()
  deck.countries = [
    { code: 'LV', color: '#888888' },
    { code: 'EE', color: '#abcdef' },
  ]
  const date = '2026-12-25'
  const range = { from: date, to: '2026-12-31' }
  const ics = parseICS(
    'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:anniversary\r\nSUMMARY:Example\r\nDTSTART;VALUE=DATE:20241226\r\nRRULE:FREQ=YEARLY\r\nX-ORIGINAL-DATE:2026-12-25\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n',
    'Official feed',
    range,
    'Europe/Riga',
  )
  assert.equal(ics[0].date, '2026-12-26')
  assert.equal(ics[0].originalDate, date)
  const entries = (country: string) => [
    {
      id: country,
      title: 'Christmas',
      date,
      source: 'Nager.Date',
      country,
      type: 'holidays' as const,
    },
  ]
  const list = calendarEntries(
    deck,
    {
      google: blankGoogle,
      ics,
      holidays: {
        'LV 2026': { updated: 0, entries: entries('LV') },
        'EE 2026': { updated: 0, entries: entries('EE') },
      },
    },
    range,
  )
  assert.equal(list.length, 3)
  assert.deepEqual(
    list.slice(0, 2).map((x) => x.color),
    ['#888888', '#abcdef'],
  )
})

test('catalog aliases and appearance copying preserve tile identity', async () => {
  const { searchCatalog } = await import('../src/catalog-search')
  const { suggestLogo } = await import('../src/logo-suggestion')
  const { applyVisual, tileAppearance } = await import('../src/appearance')
  for (const query of ['GitHub', 'github.com', 'гитхаб'])
    assert.ok(searchCatalog(query).some((entry) => entry.id === 'brand-github'))
  assert.equal(searchCatalog('bluetooth').length, 1)
  assert.equal(
    suggestLogo('https://mail.google.com/mail/u/0/')?.id,
    'brand-gmail',
  )
  assert.equal(
    suggestLogo('https://docs.google.com/spreadsheets/d/example')?.id,
    'brand-googlesheets',
  )
  assert.equal(suggestLogo('https://github.com.example.test'), undefined)
  const [first, second] = defaults().profiles[0].tiles
  const source = { ...first, appearance: tileAppearance(first) }
  source.appearance.symbol = {
    visible: true,
    kind: 'logo',
    asset: 'brand-github',
  }
  const target = {
    ...second,
    tags: ['keep'],
    appearance: tileAppearance(second),
  }
  target.appearance.symbol = { visible: true, kind: 'letter', text: 'T' }
  const copy = applyVisual(target, source, false)
  assert.equal(copy.url, target.url)
  assert.equal(copy.title, target.title)
  assert.deepEqual(copy.tags, ['keep'])
  assert.equal(copy.appearance?.symbol.text, 'T')
  assert.equal(
    applyVisual(target, source, true).appearance?.symbol.asset,
    'brand-github',
  )
})

test('Netscape and mapped imports retain folder paths, ordering and duplicate rules', async () => {
  const {
    parseHTML,
    delimited,
    jsonTables,
    mapLinks,
    mergeLinks,
    duplicateCount,
  } = await import('../src/import-links')
  const html = parseHTML(
    '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><H3>Parent</H3><DL><p><DT><H3>Child</H3><DL><p><DT><A HREF="https://fixture.test/a#old">A &amp; B</A><DT><A HREF="javascript:alert(1)">Bad</A></DL><p></DL><p></DL>',
  )
  assert.equal(html.groups[0].name, 'Parent › Child')
  assert.equal(html.tiles[0].title, 'A & B')
  assert.equal(html.issues.length, 1)
  const csv = mapLinks(
    delimited(
      'Destination,Caption,Collection,Labels,Rank\nhttps://fixture.test/a,Updated,Parent › Child,"one,two",2\nhttps://fixture.test/b,"Beta, comma",Parent,green,1',
      ',',
    ),
    {
      url: 'Destination',
      title: 'Caption',
      folder: 'Collection',
      tags: 'Labels',
      order: 'Rank',
    },
  )
  assert.deepEqual(
    csv.tiles.map((t) => t.title),
    ['Beta, comma', 'Updated'],
  )
  const target = defaults().profiles[0]
  mergeLinks(target, html, 'skip', false)
  assert.equal(duplicateCount(csv.tiles, target.tiles), 1)
  const old = target.tiles.find((t) => t.title === 'A & B')!
  mergeLinks(target, csv, 'update', false)
  assert.equal(target.tiles.find((t) => t.title === 'Updated')?.id, old.id)
  assert.deepEqual(target.tiles.find((t) => t.title === 'Updated')?.tags, [
    'one',
    'two',
  ])
  const length = target.tiles.length
  mergeLinks(target, csv, 'skip', false)
  assert.equal(target.tiles.length, length)
  mergeLinks(target, csv, 'both', false)
  assert.equal(target.tiles.length, length + 2)
  const records = Object.values(
    jsonTables({
      groups: [
        { name: 'First', items: [{ url: 'https://fixture.test/a' }] },
        { name: 'Second', items: [{ url: 'https://fixture.test/b' }] },
      ],
    }),
  )[0]
  assert.deepEqual(
    records.rows.map((row) => row['@parent']),
    ['First', 'Second'],
  )
  assert.throws(() => delimited('url,title\n"x,y', ','))
})


test('local calendar preserves all-day boundaries and resolves floating times in the chosen zone', () => {
  const deck = defaults()
  deck.preferences.zone = 'Europe/Riga'
  deck.localEvents = [{ id: 'multi-day', title: 'Leave', start: '2026-10-24', end: '2026-10-26' }]
  const { content } = prepareCalendarFile([
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Test//EN',
    'BEGIN:VEVENT', 'UID:floating', 'DTSTAMP:20261001T000000Z',
    'DTSTART:20261025T033000', 'DTEND:20261025T040000', 'SUMMARY:Check-in',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n'))
  deck.calendarFiles = [{ id: 'imported', name: 'fixture.ics', content }]
  const entries = localCalendarEntries(deck, { from: '2026-10-25', to: '2026-10-25' })
  assert.equal(entries.find((event) => event.title === 'Check-in')?.startTime, '2026-10-25T00:30:00Z')
  assert.equal(entries.find((event) => event.title === 'Leave')?.end, '2026-10-25')
  const exported = exportCalendar(deck)
  assert.match(exported, /DTEND;VALUE=DATE:20261026/)
  assert.match(exported, /UID:floating/)
})

test('Top Deck backup checks the archive version after integrity verification', async () => {
  const files = unzipSync(await backup(defaults(), true, true))
  const payload = JSON.parse(strFromU8(files['tabdeck.json']))
  payload.version = 42
  files['tabdeck.json'] = strToU8(JSON.stringify(payload))
  const integrity = JSON.parse(strFromU8(files['integrity.json']))
  integrity['tabdeck.json'] = createHash('sha256').update(files['tabdeck.json']).digest('hex')
  files['integrity.json'] = strToU8(JSON.stringify(integrity))
  await assert.rejects(parseBackup(zipSync(files)), /Unsupported Top Deck backup version/)
})
