import { deckSchema, defaults, migrateLegacyQuickLinks, omniboxSourcesSchema, type Deck } from './model'

const storageKey = 'deck'
let preview = defaults()
const previewListeners = new Set<(deck: Deck) => void>()
export const extension = Boolean(globalThis.chrome?.storage?.local)

export async function readDeck(): Promise<Deck> {
  if (!extension) return preview
  const { deck, omniboxSources } = await chrome.storage.local.get([storageKey, 'omniboxSources'])
  if (deck === undefined) return defaults()
  const migrated = migrateLegacyQuickLinks(deck)
  const parsed = deckSchema.parse(migrated.value)
  if (!parsed.preferences.omniboxSources) {
    const legacy = omniboxSourcesSchema.safeParse(omniboxSources)
    if (legacy.success) parsed.preferences.omniboxSources = legacy.data
  }
  if (migrated.migrated) await chrome.storage.local.set({ deck: parsed })
  return parsed
}
export function watchDeck(listener: (deck: Deck) => void) {
  if (!extension) {
    previewListeners.add(listener)
    return () => {
      previewListeners.delete(listener)
    }
  }
  const onChange: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (
    changes,
    area,
  ) => {
    if (area !== 'local' || !changes.deck) return
    const parsed = deckSchema.safeParse(changes.deck.newValue)
    if (parsed.success) listener(parsed.data)
  }
  chrome.storage.onChanged.addListener(onChange)
  return () => chrome.storage.onChanged.removeListener(onChange)
}

export async function mutateDeck(
  change: (deck: Deck) => Deck,
  checkpoint = false,
  matches?: (current: Deck) => boolean,
  publishSync = true,
) {
  return navigator.locks.request('tabdeck-deck', async () => {
    const current = await readDeck()
    if (matches && !matches(current))
      throw new Error(
        'Workspace changed in another tab. Reopen the editor and retry.',
      )
    const next = change(structuredClone(current))
    if (extension && next.preferences.sync && !current.preferences.sync) {
      const { preferences } = await chrome.storage.sync.get('preferences')
      if (typeof preferences === 'object' && preferences) {
        const patch = Object.fromEntries(
          Object.entries(preferences).filter(([key]) =>
            [
              'language',
              'hour24',
              'monday',
              'zone',
              'clock',
              'shortcut',
            ].includes(key),
          ),
        )
        const parsed = deckSchema.safeParse({
          ...next,
          preferences: { ...next.preferences, ...patch },
        })
        if (parsed.success) next.preferences = parsed.data.preferences
      }
    }
    const deck = deckSchema.parse(next)
    if (!checkpoint && JSON.stringify(current) === JSON.stringify(deck))
      return current
    if (extension) {
      await chrome.storage.local.set<{ deck: Deck; recovery?: Deck }>(
        checkpoint ? { deck, recovery: current } : { deck },
      )
      if (deck.preferences.sync && publishSync) {
        const { language, hour24, monday, zone, clock, shortcut } =
          deck.preferences
        await chrome.storage.sync
          .set({
            preferences: { language, hour24, monday, zone, clock, shortcut },
          })
          .catch(() => {})
      }
    } else {
      preview = deck
      previewListeners.forEach((listener) => listener(deck))
    }
    return deck
  })
}
export async function recover() {
  if (!extension) throw new Error('Recovery is available in Chrome.')
  await navigator.locks.request('tabdeck-deck', async () => {
    const { recovery, deck: current } = await chrome.storage.local.get(['recovery', storageKey])
    const parsed = deckSchema.safeParse(recovery)
    if (!parsed.success) throw new Error('No recovery point.')
    const previous = deckSchema.safeParse(current)
    await chrome.storage.local.set({ deck: parsed.data, recovery: previous.success ? previous.data : recovery, ...(previous.success ? {} : { failedDeck: current }) })
  })
}
let database: Promise<IDBDatabase> | undefined
function db() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('tabdeck-images', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('images')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return database
}
export async function readImage(key: string): Promise<Blob | undefined> {
  return new Promise((resolve, reject) => {
    void db()
      .then((database) => {
        const request = database
          .transaction('images')
          .objectStore('images')
          .get(key)
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      .catch(reject)
  })
}
export async function saveImages(images: Map<string, Blob>) {
  const database = await db()
  return new Promise<void>((resolve, reject) => {
    const tx = database.transaction('images', 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    const store = tx.objectStore('images')
    images.forEach((image, key) => store.put(image, key))
  })
}
export async function validateImage(blob: Blob, max = 20 * 1024 * 1024) {
  if (
    !blob.size ||
    blob.size > max ||
    ![
      'image/png',
      'image/jpeg',
      'image/webp',
      'image/gif',
      'image/avif',
    ].includes(blob.type)
  )
    throw new Error('Use a PNG, JPEG, WebP, GIF or AVIF under 20 MB.')
  const image = await createImageBitmap(blob)
  image.close()
}
