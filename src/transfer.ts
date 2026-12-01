import { prepareCalendarFile } from './local-calendar'
import { localImageRefs } from './appearance'
import { z } from 'zod'
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import {
  deckSchema,
  imageKey,
  id,
  newTile,
  migrateLegacyQuickLinks,
  pos,
  safeURL,
  type Deck,
  type Group,
  type Tile,
} from './model'
import { readImage, validateImage } from './storage'
import gallery from './gallery.json'

const archiveSchema = z.object({
  kind: z.literal('tabdeck-backup'),
  version: z.literal(1),
  deck: deckSchema,
  images: z.record(imageKey, z.string()),
})
function imageRefs(deck: Deck) {
  return new Set([
    ...deck.profiles.flatMap((p) =>
      p.tiles.flatMap((tile) => localImageRefs(tile).map((ref) => ref.local)),
    ),
    ...(deck.visualLibrary?.images.map((image) => image.id) ?? []),
    ...(deck.visualLibrary?.presets.flatMap((preset) =>
      localImageRefs(preset.visual).map((ref) => ref.local),
    ) ?? []),
  ])
}
async function digest(bytes: Uint8Array) {
  const hash = await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes))
  return Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}
export async function backup(deck: Deck, notes: boolean, birthdays: boolean) {
  const data = structuredClone(deck)
  if (!notes) {
    data.notes = []
    for (const profile of data.profiles) {
      profile.tiles = profile.tiles.filter((t) => !t.note)
      for (const group of profile.groups) delete group.note
    }
  }
  if (!birthdays) data.birthdays = []
  data.preferences.sync = false
  const files: Record<string, Uint8Array> = {}
  const images: Record<string, string> = {}
  for (const key of imageRefs(data)) {
    const blob = await readImage(key)
    if (!blob) throw new Error('A referenced image is missing.')
    images[key] = blob.type
    files['images/' + key] = new Uint8Array(await blob.arrayBuffer())
  }
  files['tabdeck.json'] = strToU8(
    JSON.stringify({ kind: 'tabdeck-backup', version: 1, deck: data, images }),
  )
  files['integrity.json'] = strToU8(
    JSON.stringify(
      Object.fromEntries(
        await Promise.all(
          Object.entries(files).map(async ([path, bytes]) => [
            path,
            await digest(bytes),
          ]),
        ),
      ),
    ),
  )
  return zipSync(files, { level: 0 })
}
export async function parseBackup(bytes: Uint8Array) {
  let total = 0
  if (bytes.length > 160_000_000) throw new Error('Backup exceeds 160 MB.')
  const files = unzipSync(bytes, {
    filter(file) {
      total += file.originalSize
      if (total > 160_000_000)
        throw new Error('Expanded backup exceeds 160 MB.')
      return (
        ['tabdeck.json', 'integrity.json'].includes(file.name) ||
        /^images\/[0-9a-f-]{36}$/.test(file.name)
      )
    },
  })
  if (!files['tabdeck.json'] || !files['integrity.json']) throw new Error('Not a Top Deck backup.')
  const integrity = z
    .record(z.string(), z.string().regex(/^[0-9a-f]{64}$/))
    .parse(JSON.parse(strFromU8(files['integrity.json'])))
  const paths = Object.keys(files).filter((path) => path !== 'integrity.json')
  if (paths.length !== Object.keys(integrity).length)
    throw new Error('Backup entries are missing.')
  for (const path of paths)
    if (integrity[path] !== (await digest(files[path])))
      throw new Error('Backup integrity check failed.')
  const raw = JSON.parse(strFromU8(files['tabdeck.json'])) as Record<string, unknown>
  if (raw?.kind !== 'tabdeck-backup') throw new Error('Not a Top Deck backup.')
  if (raw.version !== 1) throw new Error('Unsupported Top Deck backup version.')
  const migrated = migrateLegacyQuickLinks(raw.deck)
  const value = archiveSchema.parse({ ...raw, deck: migrated.value })
  for (const file of value.deck.calendarFiles ?? []) prepareCalendarFile(file.content)
  const images = new Map<string, Blob>()
  const changes = new Map<string, string>()
  const makeBlob = (bytes: Uint8Array, type: string) =>
    new Blob([Uint8Array.from(bytes)], { type })
  for (const key of imageRefs(value.deck)) {
    if (!files['images/' + key] || !value.images[key])
      throw new Error('Missing backup image.')
    const blob = makeBlob(files['images/' + key], value.images[key])
    await validateImage(blob)
    const target = id()
    changes.set(key, target)
    images.set(target, blob)
  }
  const library = value.deck.visualLibrary
  const replace = (key: string) => changes.get(key)!
  for (const tile of value.deck.profiles.flatMap((profile) => profile.tiles)) {
    for (const ref of localImageRefs(tile)) ref.local = replace(ref.local)
  }
  if (library) {
    for (const preset of library.presets)
      for (const ref of localImageRefs(preset.visual))
        ref.local = replace(ref.local)
    for (const image of library.images) image.id = replace(image.id)
    const remap = (key: string) =>
      key.startsWith('local:') && changes.has(key.slice(6))
        ? 'local:' + replace(key.slice(6))
        : key
    library.favorite = library.favorite.map(remap)
    library.recent = library.recent.map(remap)
  }
  value.deck.preferences.sync = false
  return { deck: value.deck, images, version: value.version }
}
const rgb = z.object({
  r: z.number().min(0).max(255),
  g: z.number().min(0).max(255),
  b: z.number().min(0).max(255),
})
const link = z.object({
  url: z.string(),
  display: z
    .object({
      name: z
        .object({ text: z.string(), show: z.boolean().optional() })
        .optional(),
      visual: z
        .object({ image: z.object({ url: z.string() }).optional() })
        .optional(),
      order: z.string().optional(),
    })
    .optional(),
  background: z
    .object({
      show: z.boolean().optional(),
      image: z.object({ url: z.string() }).optional(),
    })
    .optional(),
  color: z.object({ by: z.string(), rgb: rgb.optional() }).optional(),
  shape: z
    .object({ wide: z.boolean().optional(), tall: z.boolean().optional() })
    .optional(),
  border: z.number().optional(),
})
const night = z
  .object({
    nightTab: z.literal(true).optional(),
    nighttab: z.literal(true).optional(),
    bookmark: z.array(
      z.object({
        name: z.object({ text: z.string() }),
        collapse: z.boolean().optional(),
        items: z.array(link),
      }),
    ),
  })
  .refine((value) => value.nightTab || value.nighttab)
export function artwork(value: string) {
  try {
    const url = new URL(value)
    // Accept only artwork hosted in our archived collection or active gallery.
    // In particular, do not treat unrelated GitHub URLs as trusted gallery assets.
    const path = url.pathname.toLowerCase()
    const old = path.includes('/a-zcare/browser-bookmarks/') ||
      (url.hostname === 'a-zcare.github.io' && path.includes('/browser-bookmarks/'))
    const current = path.startsWith('/a-zcare/chrome-tabdeck/') &&
      path.includes('/public/gallery/')
    if (
      !['a-zcare.github.io', 'raw.githubusercontent.com', 'github.com'].includes(url.hostname) ||
      !(old || current)
    )
      return
    const name = decodeURIComponent(url.pathname.split('/').pop()!).replace(
      /\.png$/i,
      '.webp',
    )
    const match = gallery.find(
      (entry) => entry.toLowerCase() === name.toLowerCase(),
    )
    if (match) return { gallery: match }
  } catch {
    /* Invalid image URL is reported in preview. */
  }
}
export function parseNight(input: unknown) {
  const data = night.parse(input)
  const groups: Group[] = []
  const tiles: Tile[] = []
  const issues: string[] = []
  const external: Record<string, string> = {}
  for (const item of data.bookmark) {
    const group: Group = {
      id: id(),
      name: item.name.text,
      collapsed: !!item.collapse,
      style: {},
      pos: pos(groups.length),
    }
    groups.push(group)
    for (const itemLink of item.items) {
      const title = itemLink.display?.name?.text || itemLink.url
      if (!safeURL(itemLink.url)) {
        issues.push(title + ' — URL')
        continue
      }
      const tile = newTile(title, itemLink.url, tiles.length)
      tile.group = group.id
      tile.style.label =
        itemLink.display?.name?.show === false
          ? 'hidden'
          : itemLink.display?.order === 'name-visual'
            ? 'top'
            : 'bottom'
      const image =
        (itemLink.background?.show && itemLink.background.image?.url) ||
        itemLink.display?.visual?.image?.url
      if (image) {
        tile.image = artwork(image)
        if (!tile.image) {
          issues.push(title + ' — image')
          // Do not preserve broken links to the old artwork repository.
          // Missing assets remain unassigned and are listed in issues.
          const archived = image.includes('/a-zcare/browser-bookmarks/')
          if (safeURL(image) && !archived) external[tile.id] = image
        }
      }
      if (itemLink.shape?.wide) {
        tile.style.shape = 'rectangle'
        tile.pos.w = 3
      }
      if (itemLink.shape?.tall) tile.pos.h = 3
      if (itemLink.border) tile.style.border = '#8091ab'
      const custom = itemLink.color?.by === 'custom' && itemLink.color.rgb
      if (custom)
        tile.style.fill =
          '#' +
          [custom.r, custom.g, custom.b]
            .map((c) => Math.round(c).toString(16).padStart(2, '0'))
            .join('')
      tiles.push(tile)
    }
  }
  return { groups, tiles, issues, external }
}
