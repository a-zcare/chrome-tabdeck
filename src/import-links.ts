import { parse, type DefaultTreeAdapterMap } from 'parse5'
import Papa from 'papaparse'
import {
  canonicalURL,
  id,
  newTile,
  pos,
  safeURL,
  type Group,
  type Profile,
  type Tile,
} from './model'
import { artwork } from './transfer'

export type Imported = {
  groups: Group[]
  tiles: Tile[]
  issues: string[]
  external: Record<string, string>
}
type InputLink = {
  url: string
  title?: string
  folder?: string
  tags?: string[]
  label?: string
  image?: string
  order?: number
}
export function fromLinks(links: InputLink[]): Imported {
  const groups = new Map<string, Group>()
  const result: Imported = { groups: [], tiles: [], issues: [], external: {} }
  for (const link of [...links].sort(
    (a, b) => (a.order ?? Infinity) - (b.order ?? Infinity),
  )) {
    if (!safeURL(link.url)) {
      result.issues.push((link.title || link.url || '—') + ' · URL')
      continue
    }
    const folder = link.folder?.trim()
    if (folder && !groups.has(folder))
      groups.set(folder, {
        id: id(),
        name: folder,
        style: {},
        collapsed: false,
        pos: { ...pos(groups.size), w: 6, h: 5 },
      })
    const tile = newTile(
      link.title?.trim() || new URL(link.url).hostname,
      link.url,
      result.tiles.length,
    )
    tile.group = folder ? groups.get(folder)?.id : undefined
    tile.tags = link.tags ?? []
    if (
      link.label &&
      ['top', 'bottom', 'overlay', 'hover', 'hidden'].includes(link.label)
    )
      tile.style.label = link.label as Tile['style']['label']
    else if (link.label) tile.caption = link.label
    if (link.image) {
      tile.image = artwork(link.image)
      if (!tile.image && safeURL(link.image))
        result.external[tile.id] = link.image
      else if (!tile.image) result.issues.push(tile.title + ' · image')
    }
    result.tiles.push(tile)
  }
  result.groups = [...groups.values()]
  return result
}
type HtmlNode = DefaultTreeAdapterMap['node']
const children = (node: HtmlNode) =>
  'childNodes' in node ? node.childNodes : []
const tag = (node: HtmlNode) => ('tagName' in node ? node.tagName : '')
const text = (node: HtmlNode): string =>
  'value' in node ? node.value : children(node).map(text).join('')
const attr = (node: HtmlNode, name: string) =>
  'attrs' in node ? node.attrs.find((a) => a.name === name)?.value : undefined
export function parseHTML(input: string): Imported {
  if (!/NETSCAPE-Bookmark-file-1|<dl[\s>]/i.test(input))
    throw new Error('No Netscape bookmark list.')
  const links: InputLink[] = []
  const walk = (nodes: HtmlNode[], path: string[]) => {
    let folder: string | undefined
    for (const node of nodes) {
      switch (tag(node)) {
        case 'h3':
          folder = text(node).trim()
          break
        case 'a':
          links.push({
            url: attr(node, 'href') ?? '',
            title: text(node),
            folder: path.join(' › '),
            tags: splitTags(attr(node, 'tags') ?? ''),
            image: attr(node, 'icon_uri') ?? attr(node, 'icon'),
          })
          break
        case 'dl':
          walk(children(node), folder ? [...path, folder] : path)
          folder = undefined
          break
        case 'dt':
          for (const child of children(node)) {
            if (tag(child) === 'h3') folder = text(child).trim()
            else if (tag(child) === 'dl') {
              walk(children(child), folder ? [...path, folder] : path)
              folder = undefined
            } else walk([child], path)
          }
          break
        default:
          walk(children(node), path)
      }
    }
  }
  walk([parse(input)], [])
  if (!links.length) throw new Error('No bookmarks found.')
  return fromLinks(links)
}
type Bookmark = chrome.bookmarks.BookmarkTreeNode
export function fromChrome(tree: Bookmark[], selected: Set<string>): Imported {
  const links: InputLink[] = []
  const visit = (nodes: Bookmark[], path: string[], inside: boolean) => {
    for (const node of nodes) {
      if (node.url) {
        if (inside)
          links.push({
            url: node.url,
            title: node.title,
            folder: path.join(' › '),
          })
        continue
      }
      visit(
        node.children ?? [],
        node.title ? [...path, node.title] : path,
        inside || selected.has(node.id),
      )
    }
  }
  visit(tree, [], false)
  return fromLinks(links)
}
export const mappingFields = [
  'url',
  'title',
  'folder',
  'tags',
  'label',
  'image',
  'order',
] as const
export type Mapping = Partial<Record<(typeof mappingFields)[number], string>>
export type Table = {
  rows: Record<string, string>[]
  columns: string[]
  issues: string[]
}
const stringify = (v: unknown): string =>
  typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
    ? String(v)
    : Array.isArray(v)
      ? v.map(stringify).filter(Boolean).join(', ')
      : ''
function flattenRow(value: unknown, prefix = ''): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, v]) => {
      const name = prefix ? prefix + '.' + key : key
      return v && typeof v === 'object' && !Array.isArray(v)
        ? Object.entries(flattenRow(v, name))
        : [[name, stringify(v)]]
    }),
  )
}
export function jsonTables(value: unknown): Record<string, Table> {
  const entries = new Map<string, Table>()
  const walk = (input: unknown, path: string, depth: number, parent = '') => {
    if (
      depth > 12 ||
      (!entries.has(path) && entries.size >= 40) ||
      !input ||
      typeof input !== 'object'
    )
      return
    if (Array.isArray(input)) {
      const rows = input.flatMap((x) =>
        typeof x === 'string'
          ? [{ value: x }]
          : x && typeof x === 'object' && !Array.isArray(x)
            ? [flattenRow(x)]
            : [],
      )
      if (rows.length) {
        const table = entries.get(path) ?? { rows: [], columns: [], issues: [] }
        table.rows.push(
          ...rows.map((row) => (parent ? { ...row, '@parent': parent } : row)),
        )
        table.columns = [
          ...new Set([
            ...table.columns,
            ...rows.flatMap((row) => Object.keys(row)),
            ...(parent ? ['@parent'] : []),
          ]),
        ]
        for (let i = 0; i < input.length; i++)
          if (
            typeof input[i] !== 'string' &&
            (!input[i] ||
              typeof input[i] !== 'object' ||
              Array.isArray(input[i]))
          )
            table.issues.push(`Row ${i + 1} · unsupported value`)
        entries.set(path, table)
      }
      for (const child of input)
        if (child && typeof child === 'object' && !Array.isArray(child))
          walk(child, path + '[]', depth + 1, parent)
    } else {
      const object = input as Record<string, unknown>
      const name =
        typeof object.name === 'string'
          ? object.name
          : typeof object.title === 'string'
            ? object.title
            : ''
      const nested = name ? [parent, name].filter(Boolean).join(' › ') : parent
      for (const [key, value] of Object.entries(object))
        if (value && typeof value === 'object')
          walk(value, path + '.' + key, depth + 1, nested)
    }
  }
  walk(value, '$', 0)
  if (!entries.size) throw new Error('No mapped records in JSON.')
  const ranked = [...entries].sort(
    (a, b) =>
      Number(b[1].columns.some((c) => /url|link|href/i.test(c))) -
      Number(a[1].columns.some((c) => /url|link|href/i.test(c))),
  )
  return Object.fromEntries(ranked)
}

export function delimited(input: string, delimiter: string): Table {
  const { data, errors } = Papa.parse<string[]>(input, {
    delimiter,
    skipEmptyLines: 'greedy',
  })
  if (errors.some((error) => error.type === 'Quotes') || data.length < 2)
    throw new Error('Invalid quoted rows or missing header.')
  const headers = data[0].map((value, i) => value.trim() || `Column ${i + 1}`)
  const columns = headers.map((value, i) =>
    headers.indexOf(value) === i ? value : `${value} (${i + 1})`,
  )
  return {
    columns,
    rows: data
      .slice(1)
      .map((row) =>
        Object.fromEntries(columns.map((name, i) => [name, row[i] ?? ''])),
      ),
    issues: data
      .slice(1)
      .flatMap((row, i) =>
        row.length === columns.length
          ? []
          : [`Row ${i + 2} · unexpected number of fields`],
      ),
  }
}
const splitTags = (value: string) =>
  value
    .split(/[,;|]/)
    .map((token) => token.trim())
    .filter(Boolean)
export function mapLinks(table: Table, mapping: Mapping): Imported {
  const preview = fromLinks(
    table.rows.map((row) => {
      const fields = Object.fromEntries(
        mappingFields.map((field) => [field, row[mapping[field] ?? ''] ?? '']),
      )
      return {
        ...fields,
        url: fields.url.trim(),
        tags: splitTags(fields.tags),
        order:
          fields.order.trim() && Number.isFinite(Number(fields.order))
            ? Number(fields.order)
            : undefined,
      }
    }),
  )
  return { ...preview, issues: [...table.issues, ...preview.issues] }
}
export function fromProfile(profile: Profile): Imported {
  return {
    groups: structuredClone(profile.groups),
    tiles: structuredClone(profile.tiles),
    issues: [],
    external: {},
  }
}
export type DuplicateRule = 'skip' | 'both' | 'update'
export function duplicateCount(tiles: Tile[], existing: Tile[]) {
  const seen = new Set(
    existing.map((tile) => canonicalURL(tile.url)).filter(Boolean),
  )
  let count = 0
  for (const tile of tiles) {
    const key = canonicalURL(tile.url)
    if (!key) continue
    if (seen.has(key)) count++
    seen.add(key)
  }
  return count
}
export function mergeLinks(
  profile: Profile,
  imported: Imported,
  rule: DuplicateRule,
  replace: boolean,
) {
  let added = 0
  let updated = 0
  let skipped = 0
  if (replace) {
    profile.tiles = []
    profile.groups = []
  }
  const groupIds = new Map<string, string>()
  const addedGroupIds = new Set<string>()
  for (const group of imported.groups) {
    const existing = profile.groups.find((g) => g.name === group.name)
    const target = existing?.id ?? id()
    groupIds.set(group.id, target)
    if (!existing) {
      profile.groups.push({ ...group, id: target })
      addedGroupIds.add(target)
    }
  }
  const byURL = new Map(
    profile.tiles.flatMap((tile) =>
      tile.url ? [[canonicalURL(tile.url), tile] as const] : [],
    ),
  )
  const noteIds = new Set(
    profile.tiles.map((tile) => tile.note).filter(Boolean),
  )
  for (const tile of imported.tiles) {
    const url = canonicalURL(tile.url)
    const match = url ? byURL.get(url) : undefined
    if (
      (match && rule === 'skip') ||
      (!url && tile.note && noteIds.has(tile.note) && rule !== 'both')
    ) {
      skipped++
      continue
    }
    const next = {
      ...tile,
      id: match && rule === 'update' ? match.id : id(),
      group: tile.group ? groupIds.get(tile.group) : undefined,
    }
    if (match && rule === 'update') {
      Object.assign(match, next, { pos: match.pos, opened: match.opened })
      updated++
    } else {
      profile.tiles.push(next)
      if (url) byURL.set(url, next)
      if (tile.note) noteIds.add(tile.note)
      added++
    }
  }
  const used = new Set(profile.tiles.map((tile) => tile.group))
  profile.groups = profile.groups.filter(
    (group) => !addedGroupIds.has(group.id) || used.has(group.id),
  )
  return { added, updated, skipped }
}
