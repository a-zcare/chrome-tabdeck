import entries from './catalog.json'
export const catalog = entries
const normalize = (s: string) => s.normalize('NFKC').toLowerCase().trim()
const index = entries.map((entry) => ({
  entry,
  tokens: normalize(
    [
      entry.name,
      entry.id,
      entry.category,
      ...entry.aliases,
      ...entry.domains,
    ].join(' '),
  ),
}))
export function searchCatalog(query: string) {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  return index
    .filter(({ tokens }) => words.every((word) => tokens.includes(word)))
    .map(({ entry }) => entry)
}
