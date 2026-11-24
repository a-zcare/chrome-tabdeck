import { defaults, deckSchema } from './model'
import { scheduleBirthdays } from './calendar'
import { mutateDeck } from './storage'
chrome.runtime.onInstalled.addListener(({ reason }) => {
  void navigator.locks.request('tabdeck-deck', async () => {
    const { deck } = await chrome.storage.local.get('deck')
    if (deck === undefined) {
      const first = defaults()
      if (reason === 'install')
        for (const profile of first.profiles)
          for (const panel of profile.panels) panel.visible = false
      await chrome.storage.local.set({
        deck: first,
        onboarding: reason === 'install',
      })
    }
  })
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false })
})
chrome.action.onClicked.addListener((tab) => {
  void chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {})
})
chrome.omnibox.onInputChanged.addListener((text, suggest) => {
  const query = text.trim().toLocaleLowerCase()
  if (!query) return suggest([])
  void chrome.storage.local.get(['deck', 'omniboxSources', 'google', 'holidays', 'ics']).then(async ({ deck, omniboxSources, google, holidays, ics }) => {
    const data = deckSchema.safeParse(deck).data
    if (!data) return suggest([])
    const allowed = Array.isArray(omniboxSources) ? omniboxSources as string[] : ['tiles', 'bookmarks']
    const items: chrome.omnibox.SuggestResult[] = []
    const profiles = data.profiles
    if (allowed.includes('tiles')) for (const profile of profiles) for (const tile of profile.tiles) {
      if (tile.url && `${tile.title} ${tile.url}`.toLocaleLowerCase().includes(query)) items.push({ content: tile.url, description: `${escapeOmnibox(tile.title)} <dim>· ${escapeOmnibox(profile.name)}</dim>` })
    }
    if (allowed.includes('notes')) for (const note of data.notes) if (`${note.title} ${note.body} ${note.tags.join(' ')}`.toLocaleLowerCase().includes(query)) items.push({ content: `notes: ${text}`, description: `${escapeOmnibox(note.title)} <dim>· TabDeck note</dim>` })
    if (allowed.includes('events')) {
      const cached = [
        ...(google && typeof google === 'object' && 'entries' in google && Array.isArray(google.entries) ? google.entries : []),
        ...(Array.isArray(ics) ? ics : []),
        ...(holidays && typeof holidays === 'object' ? Object.values(holidays).flatMap((v) => v && typeof v === 'object' && 'entries' in v && Array.isArray(v.entries) ? v.entries : []) : []),
      ] as { title?: string; date?: string; source?: string }[]
      for (const event of cached) if (`${event.title ?? ''} ${event.date ?? ''} ${event.source ?? ''}`.toLocaleLowerCase().includes(query)) items.push({ content: `calendar: ${query}`, description: `${escapeOmnibox(event.title ?? 'Calendar event')} <dim>· cached</dim>` })
    }
    if (allowed.includes('bookmarks') && await chrome.permissions.contains({ permissions: ['bookmarks'] })) {
      const walk = (nodes: chrome.bookmarks.BookmarkTreeNode[]) => { for (const node of nodes) { if (node.url && `${node.title} ${node.url}`.toLocaleLowerCase().includes(query)) items.push({ content: node.url, description: `${escapeOmnibox(node.title)} <dim>· Chrome</dim>` }); if (node.children) walk(node.children) } }
      try { walk(await chrome.bookmarks.getTree()) } catch { /* optional permission can be revoked while searching */ }
    }
    suggest(items.slice(0, 6))
  }).catch(() => suggest([]))
})
chrome.omnibox.onInputEntered.addListener((text, disposition) => {
  const url = /^https?:\/\//i.test(text) ? text : ''
  if (url) {
    const create = disposition === 'currentTab' ? chrome.tabs.update({ url }) : chrome.tabs.create({ url, active: disposition !== 'newBackgroundTab' })
    void create
    return
  }
  const target = chrome.runtime.getURL('index.html?search=' + encodeURIComponent(text))
  void chrome.tabs.create({ url: target, active: disposition !== 'newBackgroundTab' })
})
const escapeOmnibox = (value: string) => value.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || message !== 'active-page') return
  const windowId = sender.tab?.windowId
  const query =
    windowId === undefined
      ? { active: true, lastFocusedWindow: true }
      : { active: true, windowId }
  chrome.tabs
    .query(query)
    .then(([tab]) => respond(tab && { title: tab.title, url: tab.url }))
  return true
})
chrome.alarms.onAlarm.addListener((alarm) => {
  if (!alarm.name.startsWith('birthday:')) return
  void chrome.storage.local.get('deck').then(({ deck }) => {
    const data = deckSchema.safeParse(deck).data
    const birthday = data?.birthdays.find(
      (entry: { id: string }) => entry.id === alarm.name.slice(9),
    )
    if (birthday?.remind)
      void chrome.notifications.create({
        type: 'basic',
        iconUrl: 'icon.png',
        title: 'TabDeck',
        message: birthday.name,
      })
    if (data) void scheduleBirthdays(data).catch(() => {})
  })
})

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.deck) {
    const next = deckSchema.safeParse(changes.deck.newValue).data
    const previous = deckSchema.safeParse(changes.deck.oldValue).data
    if (
      next &&
      JSON.stringify([
        next.birthdays,
        next.preferences.zone,
        next.preferences.leap,
      ]) !==
        JSON.stringify([
          previous?.birthdays,
          previous?.preferences.zone,
          previous?.preferences.leap,
        ])
    )
      void scheduleBirthdays(next).catch(() => {})
  }
  if (area === 'sync' && changes.preferences?.newValue) {
    const raw = changes.preferences.newValue as Record<string, unknown>
    const allowed = Object.fromEntries(
      ['language', 'hour24', 'monday', 'zone', 'clock', 'shortcut']
        .filter((k) => k in raw)
        .map((k) => [k, raw[k]]),
    )
    void mutateDeck(
      (deck) => {
        if (deck.preferences.sync) Object.assign(deck.preferences, allowed)
        return deck
      },
      false,
      undefined,
      false,
    ).catch(() => {})
  }
})
chrome.runtime.onStartup.addListener(() => {
  void chrome.storage.local
    .get('deck')
    .then(({ deck }) => {
      const data = deckSchema.safeParse(deck).data
      if (data) return scheduleBirthdays(data)
    })
    .catch(() => {})
})
