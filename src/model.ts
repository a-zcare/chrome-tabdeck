import { z } from 'zod'
import gallery from './gallery.json'

export const id = () => crypto.randomUUID()
export const safeURL = (value: string) => {
  try {
    return ['https:', 'http:'].includes(new URL(value).protocol)
  } catch {
    return false
  }
}
export const canonicalURL = (value: string) => {
  if (!safeURL(value)) return ''
  const url = new URL(value)
  url.hash = ''
  return url.href
}
export const imageKey = z.string().regex(/^[0-9a-f-]{36}$/)
export const color = z.string().regex(/^#[0-9a-f]{6}$/i)
const day = z.iso.date()
const layout = z.enum(['compact', 'grid', 'list', 'free'])
const style = z.object({
  shape: z.enum(['square', 'rectangle', 'rounded', 'circle']).optional(),
  label: z.enum(['top', 'bottom', 'overlay', 'hover', 'hidden']).optional(),
  fill: color.optional(),
  text: color.optional(),
  border: color.optional(),
  shadow: z.boolean().optional(),
  opacity: z.number().min(10).max(100).optional(),
  padding: z.number().min(0).max(32).optional(),
  radius: z.number().min(0).max(60).optional(),
  fit: z.enum(['cover', 'contain']).optional(),
  x: z.number().min(0).max(100).optional(),
  y: z.number().min(0).max(100).optional(),
})
export type Style = z.infer<typeof style>
const theme = z.object({
  mode: z.enum([
    'dark',
    'light',
    'system',
    'custom',
    'neon',
    'graphite',
    'midnight',
    'paper',
  ]),
  bg: color,
  ink: color,
  accent: color,
  surface: style
    .pick({ border: true, shadow: true, opacity: true, padding: true })
    .optional(),
})
const position = z.object({
  x: z.number().int().min(0).max(47),
  y: z.number().int().min(0).max(999),
  w: z.number().int().min(1).max(12),
  h: z.number().int().min(1).max(12),
})
const sizing = z.object({
  size: z.enum(['small', 'medium', 'large', 'custom']),
  width: z.number().int().min(48).max(280),
  height: z.number().int().min(48).max(280),
  gap: z.number().int().min(0).max(32),
  columns: z.union([z.literal('auto'), z.number().int().min(1).max(12)]),
})
const sizingOverride = sizing.partial().omit({ columns: true })
export const panels = ['bookmarks', 'calendar', 'notes'] as const
export type Panel = (typeof panels)[number]
const panel = z.object({
  id: z.enum(panels),
  side: z.enum(['left', 'right', 'top', 'bottom', 'overlay']),
  visible: z.boolean(),
  size: z.number().int().min(180).max(900),
})
const note = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  tags: z.array(z.string()),
})
const group = z.object({
  id: z.string(),
  name: z.string(),
  collapsed: z.boolean(),
  style,
  note: z.string().optional(),
  sizing: sizingOverride.optional(),
  pos: position,
})
export const artworkRef = z.union([
  z.object({ gallery: z.string().refine((name) => gallery.includes(name)) }),
  z.object({ local: imageKey }),
])
export type ArtworkRef = z.infer<typeof artworkRef>
export const catalogID = z.string().regex(/^(brand|icon)-[a-z0-9-]{1,80}$/)
const layerPosition = {
  scale: z.number().min(20).max(200).optional(),
  x: z.number().min(0).max(100).optional(),
  y: z.number().min(0).max(100).optional(),
}
const appearance = z.object({
  background: z.object({
    visible: z.boolean(),
    kind: z.enum(['color', 'gradient', 'image']),
    color: color.optional(),
    second: color.optional(),
    image: artworkRef.optional(),
    ...layerPosition,
  }),
  symbol: z.object({
    visible: z.boolean(),
    kind: z.enum(['logo', 'icon', 'letter', 'emoji', 'image']),
    asset: catalogID.optional(),
    text: z.string().max(32).optional(),
    image: artworkRef.optional(),
    color: color.optional(),
    ...layerPosition,
  }),
  label: z.object({ visible: z.boolean(), backing: color.optional() }),
  badge: z.object({ visible: z.boolean(), text: z.string().max(24) }),
})
export type Appearance = z.infer<typeof appearance>
export const presetStyle = z.object({
  style,
  appearance: appearance.optional(),
  image: artworkRef.optional(),
})
export type PresetStyle = z.infer<typeof presetStyle>
const visualLibrary = z.object({
  images: z.array(z.object({ id: imageKey, name: z.string().max(180) })),
  favorite: z.array(z.string().max(100)),
  recent: z.array(z.string().max(100)).max(40),
  presets: z
    .array(
      z.object({
        id: z.string(),
        name: z.string().min(1).max(60),
        visual: presetStyle,
      }),
    )
    .max(50),
})
export type VisualLibrary = z.infer<typeof visualLibrary>
export const emptyLibrary = (): VisualLibrary => ({
  images: [],
  favorite: [],
  recent: [],
  presets: [],
})
const tile = z
  .object({
    id: z.string(),
    title: z.string(),
    caption: z.string().optional(),
    url: z.string().refine((value) => value === '' || safeURL(value)),
    note: z.string().optional(),
    group: z.string().optional(),
    tags: z.array(z.string()),
    favorite: z.boolean(),
    later: z.boolean(),
    image: artworkRef.optional(),
    appearance: appearance.optional(),
    sizing: sizingOverride.optional(),
    style,
    pos: position,
    opened: z.number().optional(),
    blank: z.boolean(),
  })
  .refine((item) => Boolean(item.url || item.note))
const profile = z.object({
  id: z.string(),
  name: z.string(),
  theme,
  layout,
  compact: z.enum(['compact', 'grid', 'list']).default('compact'),
  groups: z.array(group),
  tiles: z.array(tile),
  panels: z
    .array(panel)
    .length(3)
    .refine((items) => new Set(items.map((item) => item.id)).size === 3),
  tilesOnly: z.boolean(),
  expandedBookmarks: z.array(z.string()).default([]),
  bookmarksCollapsed: z.boolean().default(false),
  calendarCollapsed: z.boolean().default(false),
  calendarUnderBookmarks: z.boolean().default(true),
  notesGroup: z.string().optional(),
  noteFilter: z.object({
    source: z.enum(['all', 'linked', 'standalone']),
    tag: z.string(),
  }).optional(),
  calendarMode: z.enum(['today', 'week', 'month']).default('today'),
  // Older saved profiles without an explicit size keep their previous compact appearance.
  tileSizing: sizing.default({ size: 'small', width: 86, height: 92, gap: 9, columns: 'auto' }),
  showGroups: z.boolean().default(true),
  showClock: z.boolean().default(true),
  showPanels: z.boolean().default(true),
  uniformTiles: z.boolean().optional(),
  showProfileSwitcher: z.boolean().default(true),
})
const birthday = z
  .object({
    id: z.string(),
    name: z.string().min(1),
    month: z.number().int().min(1).max(12),
    day: z.number().int().min(1).max(31),
    year: z.number().int().min(1).max(9999).optional(),
    remind: z.boolean(),
    own: z.boolean(),
  })
  .refine(
    (item) =>
      day.safeParse(
        `${String(item.year ?? 2000).padStart(4, '0')}-${String(item.month).padStart(2, '0')}-${String(item.day).padStart(2, '0')}`,
      ).success,
  )
export const sources = [
  'tiles',
  'bookmarks',
  'notes',
  'birthdays',
  'holidays',
  'events',
] as const
export const omniboxSourceList = ['tiles', 'bookmarks', 'notes', 'events'] as const
export const omniboxSourcesSchema = z.array(z.enum(omniboxSourceList)).max(4)
const eventDateTime = z.union([day, z.iso.datetime()])
const localEvent = z.object({
  id: z.string(),
  title: z.string().trim().min(1).max(240),
  start: eventDateTime,
  end: eventDateTime,
}).refine(({ start, end }) => (start.length === 10) === (end.length === 10) && Date.parse(end) > Date.parse(start))
const calendarFile = z.object({
  id: z.string(),
  name: z.string().min(1).max(255),
  content: z.string().min(1).max(1_000_000),
})
export type LocalEvent = z.infer<typeof localEvent>
export type CalendarFile = z.infer<typeof calendarFile>

export const deckSchema = z
  .object({
    version: z.literal(1),
    active: z.string(),
    profiles: z.array(profile).min(1),
    preferences: z.object({
      showProfilesInHeader: z.boolean().optional(),
      omniboxSources: omniboxSourcesSchema.optional(),
      language: z.enum(['en', 'ru']),
      hour24: z.boolean(),
      monday: z.boolean(),
      zone: z.string().refine((zone) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: zone })
          return true
        } catch {
          return false
        }
      }),
      clock: z.object({
        time: z.boolean(),
        date: z.boolean(),
        month: z.boolean(),
        weekday: z.boolean(),
      }),
      sources: z.record(z.enum(sources), z.boolean()),
      advancedSearch: z.boolean().optional(),
      searchDefaults: z.array(z.enum(sources)).optional(),
      contextHints: z.boolean().optional(),
      textSize: z.enum(['normal', 'large', 'xlarge']).optional(),
      shortcut: z.string(),
      pinnedShortcut: z.enum(['off', 'alt', 'shift']).optional(),
      sync: z.boolean(),
      horoscope: z.boolean(),
      leap: z.enum(['feb28', 'mar1', 'leap']),
      today: z.object({
        events: z.boolean(),
        holidays: z.boolean(),
        birthdays: z.boolean(),
      }),
      view: z.enum(['day', 'week', 'month']),
      calendarTab: z.boolean(),
    }),
    visualLibrary: visualLibrary.optional(),
    notes: z.array(note),
    birthdays: z.array(birthday),
    localEvents: z.array(localEvent).max(5000).optional(),
    calendarFiles: z.array(calendarFile).max(24).refine((files) =>
      files.reduce((size, file) => size + file.content.length, 0) <= 2_000_000
    ).optional(),
    folders: z.array(z.string()),
    countdowns: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        date: day,
        color,
        disabled: z.boolean().optional(),
      }),
    ),
    countries: z.array(
      z.object({ code: z.string().regex(/^[A-Z]{2}$/), color }),
    ),
    holidayTypes: z.array(z.string()),
    regions: z.array(z.string()),
  })
  .superRefine((deck, ctx) => {
    const unique = (items: { id: string }[]) =>
      new Set(items.map((item) => item.id)).size === items.length
    if (
      !unique(deck.profiles) ||
      !unique(deck.notes) ||
      !unique(deck.birthdays) ||
      !unique(deck.localEvents ?? []) ||
      !unique(deck.calendarFiles ?? []) ||
      !unique(deck.countdowns) ||
      !deck.profiles.some((p) => p.id === deck.active)
    )
      ctx.addIssue({ code: 'custom', message: 'Invalid workspace identifiers' })
    for (const p of deck.profiles) {
      if (
        !unique(p.groups) ||
        !unique(p.tiles) ||
        p.tiles.some(
          (t) => t.group && !p.groups.some((g) => g.id === t.group),
        ) ||
        [...p.tiles, ...p.groups].some(
          (item) => item.note && !deck.notes.some((n) => n.id === item.note),
        )
      )
        ctx.addIssue({
          code: 'custom',
          message: 'Invalid group or note references',
        })
    }
  })
export type Deck = z.infer<typeof deckSchema>
export type Profile = Deck['profiles'][number]
export type Tile = Profile['tiles'][number]
export type Group = Profile['groups'][number]
export type Note = Deck['notes'][number]
export type Birthday = Deck['birthdays'][number]
/** Moves legacy Quick Links-only records into the profile's existing favorites. */
export function migrateLegacyQuickLinks(input: unknown): { value: unknown; migrated: number } {
  if (!input || typeof input !== 'object') return { value: input, migrated: 0 }
  const value = structuredClone(input) as Record<string, unknown>
  if (!Array.isArray(value.profiles)) return { value, migrated: 0 }
  let migrated = 0
  for (const rawProfile of value.profiles) {
    if (!rawProfile || typeof rawProfile !== 'object') continue
    const owner = rawProfile as Record<string, unknown>
    const rawQuickLinks = owner.quickLinks
    const quickLinks = Array.isArray(rawQuickLinks)
      ? rawQuickLinks
      : rawQuickLinks && typeof rawQuickLinks === 'object'
        ? ((rawQuickLinks as Record<string, unknown>).items ?? (rawQuickLinks as Record<string, unknown>).links ?? (rawQuickLinks as Record<string, unknown>).tiles)
        : []
    const entries = Array.isArray(quickLinks) ? [...quickLinks] : []
    if (Array.isArray(owner.panels)) {
      for (const entry of owner.panels) {
        if (!entry || typeof entry !== 'object' || (entry as Record<string, unknown>).id !== 'quickLinks') continue
        const section = entry as Record<string, unknown>
        const links = section.items ?? section.links ?? section.tiles
        if (Array.isArray(links)) entries.push(...links)
      }
      owner.panels = owner.panels.filter((entry) => !entry || typeof entry !== 'object' || (entry as Record<string, unknown>).id !== 'quickLinks')
      const currentPanels = owner.panels as Record<string, unknown>[]
      for (const id of ['bookmarks', 'calendar', 'notes']) {
        if (!currentPanels.some((entry) => entry.id === id))
          currentPanels.push({ id, side: 'right', visible: id !== 'notes', size: 310 })
      }
      owner.panels = currentPanels.slice(0, 3)
    }
    const tiles = Array.isArray(owner.tiles) ? owner.tiles : []
    const seen = new Set(
      tiles.flatMap((rawTile) => {
        if (!rawTile || typeof rawTile !== 'object') return []
        const url = (rawTile as Record<string, unknown>).url
        return typeof url === 'string' && safeURL(url) ? [canonicalURL(url)] : []
      }),
    )
    for (const item of entries) {
      if (typeof item === 'string') {
        const existing = tiles.find((tile) => tile && typeof tile === 'object' && (tile as Record<string, unknown>).id === item) as Record<string, unknown> | undefined
        if (existing && existing.favorite !== true) { existing.favorite = true; migrated++ }
        continue
      }
      if (!item || typeof item !== 'object') continue
      const record = item as Record<string, unknown>
      const url = [record.url, record.href, record.link].find((entry): entry is string => typeof entry === 'string' && safeURL(entry))
      if (!url || seen.has(canonicalURL(url))) continue
      const title = [record.title, record.name, record.label].find((entry): entry is string => typeof entry === 'string' && Boolean(entry.trim()))?.trim() || new URL(url).hostname
      const entry = newTile(title, url, tiles.length)
      entry.favorite = true
      if (Array.isArray(record.tags)) entry.tags = record.tags.filter((tag): tag is string => typeof tag === 'string')
      if (record.caption && typeof record.caption === 'string') entry.caption = record.caption
      if (record.image && typeof record.image === 'object') entry.image = record.image as Tile['image']
      if (record.style && typeof record.style === 'object') entry.style = record.style as Tile['style']
      tiles.push(entry)
      seen.add(canonicalURL(url))
      migrated++
    }
    owner.tiles = tiles
    delete owner.quickLinks
  }
  return { value, migrated }
}
export const pos = (i = 0) => ({
  x: (i % 6) * 2,
  y: Math.floor(i / 6) * 2,
  w: 2,
  h: 2,
})
export const newTile = (title: string, url: string, index = 0): Tile => ({
  id: id(),
  title,
  url,
  tags: [],
  favorite: false,
  later: false,
  blank: true,
  style: {},
  pos: pos(index),
})
export const defaultTheme: Profile['theme'] = {
  mode: 'dark',
  bg: '#101622',
  ink: '#edf3ff',
  accent: '#a4f0ce',
}
export const themeSchema = theme
export const templateSchema = z.object({
  version: z.literal(1),
  kind: z.literal('tabdeck-template'),
  theme,
  layout,
  compact: profile.shape.compact,
  panels: profile.shape.panels,
  tilePresets: z
    .array(
      presetStyle.refine((value) =>
        [
          value.image,
          value.appearance?.background.image,
          value.appearance?.symbol.image,
        ].every((ref) => !ref || 'gallery' in ref),
      ),
    )
    .max(50)
    .optional(),
})
export const makeTemplate = (
  { theme, layout, compact, panels }: Profile,
  presets: VisualLibrary['presets'] = [],
) =>
  templateSchema.parse({
    version: 1,
    kind: 'tabdeck-template',
    theme,
    layout,
    compact,
    panels,
    tilePresets: presets.length
      ? presets.map(({ visual }) => {
          const clean = structuredClone(visual)
          delete clean.image
          if (clean.appearance) {
            for (const layer of [
              clean.appearance.background,
              clean.appearance.symbol,
            ]) {
              if (layer.image) {
                delete layer.image
                if (layer.kind === 'image') layer.visible = false
              }
            }
            delete clean.appearance.symbol.text
            clean.appearance.badge = { text: '', visible: false }
          }
          return clean
        })
      : undefined,
  })
export function defaults(): Deck {
  const profiles: Profile[] = ['work', 'study', 'personal'].map((name, i) => ({
    id: name,
    name,
    theme: {
      ...defaultTheme,
      mode: i === 1 ? 'paper' : 'graphite',
    },
    layout: i === 1 ? 'list' : 'compact',
    compact: 'compact',
    groups: [],
    tiles: [],
    tilesOnly: false,
    expandedBookmarks: [],
    bookmarksCollapsed: false,
    calendarCollapsed: false,
    calendarUnderBookmarks: true,
    calendarMode: 'today',
    tileSizing: { size: 'large', width: 136, height: 148, gap: 12, columns: 'auto' },
    showGroups: true,
    showClock: true,
    showPanels: true,
    showProfileSwitcher: true,
    panels: [
      { id: 'bookmarks', side: 'right', visible: true, size: 310 },
      { id: 'calendar', side: 'right', visible: true, size: 310 },
      { id: 'notes', side: 'right', visible: false, size: 310 },
    ],
  }))
  const work = profiles[0]
  work.groups.push({
    id: 'tools',
    name: 'Tools',
    collapsed: false,
    style: {},
    pos: { x: 0, y: 0, w: 12, h: 7 },
  })
  work.tiles = [
    ['GitHub', 'https://github.com', 'github'],
    ['Google Calendar', 'https://calendar.google.com', 'google'],
    ['Gmail', 'https://mail.google.com', 'gmail'],
    ['Figma', 'https://figma.com', 'figma'],
    ['ChatGPT', 'https://chatgpt.com', 'chatgpt'],
    ['YouTube', 'https://youtube.com', 'youtube'],
  ].map(([title, url, image], i) => ({
    ...newTile(title, url, i),
    group: 'tools',
    image: { gallery: image + '.webp' },
  }))
  return {
    version: 1,
    active: 'work',
    profiles,
    notes: [],
    birthdays: [],
    countdowns: [],
    folders: [],
    countries: [],
    holidayTypes: [],
    regions: [],
    preferences: {
      language: 'en',
      textSize: 'normal',
      hour24: true,
      monday: true,
      zone: 'Europe/Riga',
      clock: { time: true, date: true, month: true, weekday: true },
      sources: {
        tiles: true,
        bookmarks: true,
        notes: true,
        birthdays: true,
        holidays: true,
        events: true,
      },
      shortcut: '/',
      sync: false,
      horoscope: false,
      leap: 'feb28',
      today: { events: true, birthdays: true, holidays: true },
      view: 'week',
      calendarTab: false,
    },
  }
}
