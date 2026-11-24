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
