import { defaults, deckSchema } from './model'
import { scheduleBirthdays } from './calendar'
import { mutateDeck } from './storage'
import { parseSearchQuery } from './search-query'
import { localDay, plus } from './dates'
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
  const parsed = parseSearchQuery(text)
  const query = parsed.text.toLocaleLowerCase().trim()
  if (!text.trim()) return suggest([])
  void chrome.storage.local.get(['deck', 'omniboxSources', 'google', 'holidays', 'ics']).then(async ({ deck, omniboxSources, google, holidays, ics }) => {
    const data = deckSchema.safeParse(deck).data
    if (!data) return suggest([])
    const configured = new Set(data.preferences.omniboxSources ?? (Array.isArray(omniboxSources) ? omniboxSources as string[] : ['tiles', 'bookmarks']))
    const restrict = parsed.sources.length ? new Set(parsed.sources) : configured
    const sourceEnabled = (source: string) => {
      const setting = source === 'birthdays' || source === 'holidays' ? 'events' : source
      return configured.has(setting) && (data.preferences.sources as Record<string, boolean>)[source] === true && (restrict.has(source) || restrict.has(setting))
    }
    const activeProfile = data.profiles.find((p) => p.id === data.active) ?? data.profiles[0]
    const rawProfile = parsed.profile?.toLocaleLowerCase()
    const profileName = rawProfile ? ({ 'работа':'work','учёба':'study','учеба':'study','личное':'personal' } as Record<string,string>)[rawProfile] ?? rawProfile : undefined
    const profiles = profileName ? data.profiles.filter((p) => [p.name,p.id].some((v)=>v.toLocaleLowerCase()===profileName)) : [activeProfile]
    const items: (chrome.omnibox.SuggestResult & { score?: number })[] = []
    const matches = (haystack: string, source: string) => {
      const needle = [query, parsed.terms?.[source as keyof typeof parsed.terms]].filter(Boolean).join(' ').toLocaleLowerCase()
      return !needle || needle.split(/\s+/).every((part)=>haystack.toLocaleLowerCase().includes(part))
    }
    const push = (kind:string, id:string, title:string, detail:string, value:string, haystack:string) => {
      if (!matches(haystack,kind)) return
      const lower=haystack.toLocaleLowerCase(), needle=query
      const score = !needle ? 1 : lower.startsWith(needle) ? 100 : title.toLocaleLowerCase()===needle ? 120 : lower.includes(needle) ? 50 : 0
      items.push({content:`tabdeck-result:${encodeURIComponent(JSON.stringify({kind,id,value,query:text,title}))}`,description:`${escapeOmnibox(title)} <dim>· ${escapeOmnibox(detail)}</dim>`,score})
    }
    if (sourceEnabled('tiles')) for (const profile of profiles) for (const tile of profile?.tiles ?? []) {
      if (tile.url) push('tile',tile.id,tile.title,profile.name,tile.url,`${tile.title} ${tile.url} ${tile.tags.join(' ')}`)
    }
    if (sourceEnabled('notes')) for (const note of data.notes) push('note',note.id,note.title,'Top Deck · note',note.id,`${note.title} ${note.body} ${note.tags.join(' ')}`)
    if (sourceEnabled('events') || sourceEnabled('birthdays') || sourceEnabled('holidays')) {
      const cached = [
        ...(google && typeof google === 'object' && 'entries' in google && Array.isArray(google.entries) ? google.entries : []),
        ...(Array.isArray(ics) ? ics : []),
        ...(holidays && typeof holidays === 'object' ? Object.values(holidays).flatMap((v) => v && typeof v === 'object' && 'entries' in v && Array.isArray(v.entries) ? v.entries : []) : []),
      ] as { id?:string; title?: string; date?: string; source?: string; url?:string }[]
      const day = localDay(data.preferences.zone)
      const tomorrow = plus(day,1)
      for (const event of cached) {
        const type=event.source?.toLocaleLowerCase().includes('holiday')||event.source?.toLocaleLowerCase().includes('празд')?'holidays':event.source?.toLocaleLowerCase().includes('birthday')||event.source?.toLocaleLowerCase().includes('день рождения')?'birthdays':'events'
        if(!sourceEnabled(type) && !(type==='birthdays'&&sourceEnabled('events')) && !(type==='holidays'&&sourceEnabled('events'))) continue
        if (parsed.range==='tomorrow' && event.date?.slice(0,10)!==tomorrow) continue
        if (parsed.range==='today' && event.date?.slice(0,10)!==day) continue
        push('event',event.id??`${event.date}:${event.title}`,event.title??'Calendar event',`${event.source??'Calendar'} · cached`,event.url??`calendar:${query}`,`${event.title??''} ${event.date??''} ${event.source??''}`)
      }
    }
    if (sourceEnabled('bookmarks') && await chrome.permissions.contains({ permissions: ['bookmarks'] })) {
      const walk = (nodes: chrome.bookmarks.BookmarkTreeNode[]) => { for (const node of nodes) { if (node.url) push('bookmark',node.id,node.title||node.url,'Chrome',node.url,`${node.title} ${node.url}`); if (node.children) walk(node.children) } }
      try { walk(await chrome.bookmarks.getTree()) } catch { /* optional permission can be revoked while searching */ }
    }
    items.sort((a,b)=>(b.score??0)-(a.score??0))
    suggest(items.slice(0, 6).map(({score,...item})=>item))
  }).catch(() => suggest([]))
})
chrome.omnibox.onInputEntered.addListener((text, disposition) => {
  const route = (url:string) => {
    if(disposition==='currentTab') void chrome.tabs.query({active:true,currentWindow:true}).then(([tab])=>tab?.id===undefined?chrome.tabs.create({url}):chrome.tabs.update(tab.id,{url}))
    else void chrome.tabs.create({url, active: disposition !== 'newBackgroundTab'})
  }
  if(text.startsWith('tabdeck-result:')) {
    try {
      const result=JSON.parse(decodeURIComponent(text.slice('tabdeck-result:'.length))) as {kind:string;value:string;query:string;title:string}
      if(result.kind==='tile'||result.kind==='bookmark') { route(result.value); return }
      const search=result.kind==='note'?`notes:"${result.title.replaceAll('"','')}"`:`calendar:"${result.title.replaceAll('"','')}"`
      route(chrome.runtime.getURL('index.html?search='+encodeURIComponent(search)))
    } catch { route(chrome.runtime.getURL('index.html?search='+encodeURIComponent(text))) }
    return
  }
  const url = /^https?:\/\//i.test(text) ? text : ''
  if (url) {
    route(url)
    return
  }
  const target = chrome.runtime.getURL('index.html?search=' + encodeURIComponent(text))
  route(target)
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
        title: 'Top Deck',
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
