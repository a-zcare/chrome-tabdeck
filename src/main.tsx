import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { createRoot } from 'react-dom/client'
import {
  canonicalURL,
  defaults,
  emptyLibrary,
  type VisualLibrary,
  id,
  newTile,
  panels,
  pos,
  safeURL,
  type Deck,
  type Profile,
  type Tile,
  type Group,
  type Note,
  type Panel,
} from './model'
import { catalogURL, localImageRefs, visualOf } from './appearance'
import { suggestLogo } from './logo-suggestion'
import { readDeck, watchDeck, mutateDeck, extension, recover } from './storage'
import {
  readCalendar,
  calendarEntries,
  blankGoogle,
  type Entry,
} from './calendar'
import { birthdayDate, difference, localDay, plus } from './dates'
import { Lang, Modal, useText } from './ui'
import { Settings, panelName, themeColors } from './settings'
import { Workspace } from './workspace'
import { Bookmarks, flatten, useBookmarks } from './bookmarks'
import { Search } from './search'
import { Agenda, CalendarView, Today } from './calendar-ui'
import { GroupEditor, NoteEditor, TileEditor } from './editor'
import type { Format } from './import-source'
import { QuickAdd, SaveTabs, TabSet } from './everyday'
import './style.css'

const moduleIcon = { bookmarks: 'bookmark', calendar: 'calendar', notes: 'notebook-pen' } as const

const params = new URLSearchParams(location.search)
const side = params.has('side')
const calendarPage = params.has('calendar')
const profileOf = (deck: Deck) =>
  deck.profiles.find((p) => p.id === deck.active)!
const upsert = <T extends { id: string }>(items: T[], value: T) => {
  const index = items.findIndex((i) => i.id === value.id)
  if (index < 0) items.push(value)
  else items[index] = value
}
const TransferUI = lazy(() =>
  import('./transfer-ui').then((module) => ({ default: module.TransferUI })),
)
const AppearanceEditor = lazy(() => import('./appearance-editor'))
const Help = lazy(() => import('./help'))
type Dialog =
  | { kind: 'settings' | 'profiles' | 'help'; initialTab?: string }
  | { kind: 'transfer'; initial?: Format }
  | { kind: 'quick'; tile: Tile }
  | { kind: 'tab-set'; group: Group }
  | { kind: 'save-tabs'; tabs: chrome.tabs.Tab[] }
  | { kind: 'calendar'; date?: string; forceDay?: boolean }
  | { kind: 'event'; entry: Entry }
  | { kind: 'tile' | 'appearance'; tile: Tile }
  | { kind: 'group'; group: Group }
  | { kind: 'note'; note: Note; readOnly?: boolean }
  | { kind: 'leave-edits' }
function App() {
  const [deck, setDeck] = useState(defaults)
  const [settingsPreview, setSettingsPreview] = useState<Deck>()
  const [ready, setReady] = useState(false)
  const [fatal, setFatal] = useState(false)
  useEffect(() => {
    let mounted = true
    const unsubscribe = watchDeck(setDeck)
    void readDeck()
      .then((d) => {
        if (mounted) {
          setDeck(d)
          setReady(true)
        }
      })
      .catch(() => {
        if (mounted) setFatal(true)
      })
    return () => {
      mounted = false
      unsubscribe()
    }
  }, [])
  const localeDeck = settingsPreview ?? deck
  useEffect(() => {
    document.documentElement.lang = localeDeck.preferences.language
  }, [localeDeck.preferences.language])
  if (!ready)
    return (
      <main className="loading">
        {fatal ? <RecoveryPage /> : 'Top Deck'}
      </main>
    )
  return (
    <Lang.Provider value={localeDeck.preferences.language}>
      <Shell deck={deck} setDeck={setDeck} settingsPreview={settingsPreview} setSettingsPreview={setSettingsPreview} />
    </Lang.Provider>
  )
}
function RecoveryPage() {
  const [status,setStatus]=useState('')
  const [readable,setReadable]=useState<number>()
  useEffect(()=>{void chrome.storage.local.get(['deck','recovery']).then(({deck,recovery})=>{
    const count=(value:unknown)=>value&&typeof value==='object'&&'profiles' in value&&Array.isArray(value.profiles)?value.profiles.reduce((n,p)=>n+(p&&typeof p==='object'&&'tiles' in p&&Array.isArray(p.tiles)?p.tiles.length:0),0):0
    setReadable(count(deck)); if(!count(deck)) setReadable(count(recovery))
  }).catch(()=>setStatus('Top Deck cannot read local extension storage.'))},[])
  const download=async()=>{const values=await chrome.storage.local.get(['deck','recovery','failedDeck']);const blob=new Blob([JSON.stringify({format:'tabdeck-recovery-diagnostic-v1',deck:values.deck,recovery:values.recovery,failedDeck:values.failedDeck},null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='tabdeck-recovery.json';a.click();URL.revokeObjectURL(a.href);setStatus('Available workspace data exported. Keep this file private.')}
  return <main className="loading stack recovery"><h1>Top Deck · Recovery</h1><p>Workspace settings could not be read. Your original data has not been overwritten.</p><p>Readable tile records: {readable ?? 'checking…'}</p><div className="button-row"><button onClick={()=>location.reload()}>Retry startup</button><button onClick={()=>void download().catch((e)=>setStatus(String(e)))}>Export available data</button><button onClick={()=>void recover().then(()=>location.reload()).catch((e)=>setStatus(String(e)))}>Restore last working copy</button></div><p role="status">{status}</p></main>
}
type CalendarMode = 'today' | 'week' | 'month'
function CalendarWidget({day,deck,data,mode,setMode,open,configure,editing}:{editing:boolean;day:string;deck:Deck;data:Awaited<ReturnType<typeof readCalendar>>;mode:CalendarMode;setMode:(mode:CalendarMode)=>void;open:()=>void;configure:()=>void}) {
  const t=useText(); const [cursor,setCursor]=useState(day); const [selected,setSelected]=useState(day)
  useEffect(()=>{setCursor(day);setSelected(day)},[day])
  const from=mode==='today'?cursor:mode==='week'?cursor:cursor.slice(0,7)+'-01'
  const to=mode==='today'?cursor:mode==='week'?plus(cursor,6):`${cursor.slice(0,7)}-${new Date(Date.UTC(+cursor.slice(0,4),+cursor.slice(5,7),0)).getUTCDate()}`
  const entries=calendarEntries(deck,data,{from,to})
  const move = (direction: number) => {
    const next = mode === 'month'
      ? new Date(Date.UTC(+cursor.slice(0, 4), +cursor.slice(5, 7) - 1 + direction, 1)).toISOString().slice(0, 10)
      : plus(cursor, direction * (mode === 'week' ? 7 : 1))
    setCursor(next)
    setSelected(next)
  }
  const monthCells=()=>{const y=+cursor.slice(0,4),m=+cursor.slice(5,7),first=new Date(Date.UTC(y,m-1,1));const offset=(first.getUTCDay()+(deck.preferences.monday?6:0))%7;const count=new Date(Date.UTC(y,m,0)).getUTCDate();return Array.from({length:Math.ceil((offset+count)/7)*7},(_,i)=>{const n=i-offset+1;return n<1||n>count?'':`${cursor.slice(0,7)}-${String(n).padStart(2,'0')}`})}
  const marked=new Set(entries.map(entry=>entry.date))
  const fmt=(value:string,opts:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat(deck.preferences.language,{timeZone:'UTC',...opts}).format(new Date(`${value}T00:00:00Z`))
  const periodLabel = mode === 'month' ? fmt(cursor,{month:'long',year:'numeric'}) : mode === 'week' ? `${fmt(cursor,{day:'numeric',month:'short'})} – ${fmt(plus(cursor,6),{day:'numeric',month:'short',year:cursor.slice(0,4)!==plus(cursor,6).slice(0,4)?'numeric':undefined})}` : fmt(cursor,{weekday:'short',day:'numeric',month:'short'})
  const googleReady = data.google.selected.length > 0
  const googleConnected = data.google.calendars.length > 0
  return <div className="calendar-widget">
    <div className="calendar-nav">
      <button aria-label={t('Previous period', 'Предыдущий период')} onClick={() => move(-1)}>‹</button>
      <strong className="calendar-period">{periodLabel}</strong>
      <button aria-label={t('Next period', 'Следующий период')} onClick={() => move(1)}>›</button>
      <button className="calendar-today" onClick={() => { setCursor(day); setSelected(day) }}>{t('Today', 'Сегодня')}</button>
    </div>
    <select className="calendar-mode" aria-label={t('Panel calendar view', 'Вид календаря в панели')} value={mode} onChange={(event) => setMode(event.target.value as CalendarMode)}>
      <option value="today">{t('Day', 'День')}</option>
      <option value="week">{t('Week', 'Неделя')}</option>
      <option value="month">{t('Month', 'Месяц')}</option>
    </select>
    <div className="calendar-source-status" role="status">
      <span className={googleConnected ? 'connected-dot' : 'local-dot'} aria-hidden="true" />
      {!googleConnected ? t('Local events · Google not connected', 'Локальные события · Google не подключён')
        : !googleReady ? t('Google Calendar · select calendars', 'Google Календарь · выберите календари')
        : !data.google.updated ? t('Google Calendar · connected', 'Google Календарь · подключён')
        : `${t('Google Calendar · updated', 'Google Календарь · обновлено')} ${new Intl.DateTimeFormat(deck.preferences.language, {
          hour: '2-digit', minute: '2-digit', timeZone: deck.preferences.zone,
        }).format(data.google.updated)}`}
      {editing && !googleReady && <button type="button" onClick={configure}>{googleConnected ? t('Choose calendars', 'Выбрать календари') : t('Connect', 'Подключить')}</button>}
      {googleReady && data.google.coverage && <small>{t('Cached', 'Кэш')}: {data.google.coverage.from}–{data.google.coverage.to}</small>}
    </div>
    {mode==='month'&&<div className="mini-month" aria-label={cursor.slice(0,7)}>{Array.from({length:7},(_,i)=>{const start=deck.preferences.monday?1:0;const value=new Intl.DateTimeFormat(deck.preferences.language,{weekday:'narrow',timeZone:'UTC'}).format(new Date(Date.UTC(2023,0,start+i)));return <small key={'weekday-'+i}>{value}</small>})}{monthCells().map((date,i)=>date?<button key={date} className={`${date===selected?'selected-day':''} ${marked.has(date)?'has-event':''}`} aria-label={date} onClick={()=>setSelected(date)}>{+date.slice(-2)}</button>:<span key={'blank-'+i}/>)}</div>}
    {mode==='month'&&<small className="muted">{selected}</small>}
    <Agenda entries={mode==='month'?entries.filter(entry=>entry.date===selected):entries} deck={deck}/>
    <button className="calendar-expand" onClick={open}>{t('Expand calendar','Развернуть календарь')} ↗</button></div>
}
function orderedPanels(profile: Profile) {
  const result = [...profile.panels]
  const bookmarks = result.findIndex((panel) => panel.id === 'bookmarks')
  const calendar = result.findIndex((panel) => panel.id === 'calendar')
  if ((bookmarks < calendar) !== profile.calendarUnderBookmarks) {
    const [entry] = result.splice(calendar, 1)
    result.splice(bookmarks, 0, entry)
  }
  return result
}

function Shell({ deck, setDeck, settingsPreview, setSettingsPreview }: { deck: Deck; setDeck: (d: Deck) => void; settingsPreview?: Deck; setSettingsPreview: (d?: Deck) => void }) {
  const t = useText()
  const [onboarding, setOnboarding] = useState(false)
  const [undoTile, setUndoTile] = useState<() => void>()
  const [undoMove, setUndoMove] = useState<() => void>()
  const [undoAppearance, setUndoAppearance] = useState<{
    profileId: string
    tiles: Tile[]
  }>()
  const [undoBulk,setUndoBulk]=useState<{profileId:string;tiles:Tile[]}>()
  const [draft, setDraft] = useState<{ base: Deck; data: Deck }>()
  const [dialog, setDialog] = useState<Dialog>()
  const [activeOverlay, setOverlay] = useState<Panel>()
  const overlayTrigger = useRef<HTMLButtonElement>(null)
  const [focus, setFocus] = useState(false)
  const [message, setMessage] = useState('')
  const [quickMenu, setQuickMenu] = useState(false)
  const [now, setNow] = useState(new Date())
  const [width, setWidth] = useState(innerWidth)
  const [systemDark, setSystemDark] = useState(
    matchMedia('(prefers-color-scheme: dark)').matches,
  )
  const [data, setData] = useState<Awaited<ReturnType<typeof readCalendar>>>({
    google: blankGoogle,
    holidays: {},
    ics: [],
  })
  const working = settingsPreview ?? draft?.data ?? deck
  const profile = profileOf(working)
  const pref = working.preferences
  const day = localDay(pref.zone, now)
  const fail = useCallback(
    (error: unknown) =>
      setMessage(
        typeof error === 'string'
          ? error
          : error instanceof Error && error.name !== 'ZodError'
            ? error.message
            : 'Top Deck could not save the change. Check the values and try again.',
      ),
    [],
  )
  const bookmarks = useBookmarks(fail)
  const links = useMemo(() => flatten(bookmarks.tree), [bookmarks.tree])
  const close = () => setDialog(undefined)
  const closeSettings = () => {
    setSettingsPreview(undefined)
    setDialog(undefined)
    requestAnimationFrame(() => document.getElementById('top-deck-settings-trigger')?.focus())
  }
  const openSettings = (initialTab = 'layout') => {
    setQuickMenu(false)
    setDialog({ kind: 'settings', initialTab })
  }
  const requestLeaveEditing = () => setDialog({ kind: 'leave-edits' })
  const discardEditing = () => {
    setDraft(undefined)
    setUndoAppearance(undefined)
    setUndoMove(undefined)
    setUndoTile(undefined)
    setDialog(undefined)
  }
  useEffect(() => {
    if (!extension || side || calendarPage) return
    let active = true
    let receivedChange = false
    const onChange: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area !== 'local' || !changes.onboarding) return
      receivedChange = true
      setOnboarding(changes.onboarding.newValue === true)
    }
    chrome.storage.onChanged.addListener(onChange)
    void chrome.storage.local.get('onboarding').then((value) => {
      if (active && !receivedChange) setOnboarding(value.onboarding === true)
    }).catch(fail)
    return () => {
      active = false
      chrome.storage.onChanged.removeListener(onChange)
    }
  }, [side, calendarPage])
  const finishOnboarding = () => {
    setOnboarding(false)
    if (extension) void chrome.storage.local.set({ onboarding: false })
  }
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      const mode = deck.preferences.pinnedShortcut ?? 'off'
      if (
        mode === 'off' ||
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey !== (mode === 'alt') ||
        event.shiftKey !== (mode === 'shift') ||
        !/^Digit[1-9]$/.test(event.code)
      )
        return
      if (
        document.querySelector('dialog[open]') ||
        (event.target instanceof HTMLElement &&
          event.target.closest('input,textarea,select,[contenteditable]'))
      )
        return
      const tile = profileOf(deck).tiles.filter((tile) => tile.favorite)[
        Number(event.code.slice(-1)) - 1
      ]
      if (!tile) return
      event.preventDefault()
      document
        .querySelector<HTMLButtonElement>(
          `[data-tile-id="${CSS.escape(tile.id)}"]`,
        )
        ?.focus()
    }
    addEventListener('keydown', shortcut)
    return () => removeEventListener('keydown', shortcut)
  }, [deck])
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const resize = () => setWidth(innerWidth)
    const scheme = () => setSystemDark(media.matches)
    addEventListener('resize', resize)
    media.addEventListener('change', scheme)
    const interval = setInterval(
      () =>
        setNow((previous) => {
          const current = Date.now()
          return Math.floor(+previous / 60000) === Math.floor(current / 60000)
            ? previous
            : new Date(current)
        }),
      1000,
    )
    return () => {
      removeEventListener('resize', resize)
      media.removeEventListener('change', scheme)
      clearInterval(interval)
    }
  }, [])
  useEffect(() => {
    let mounted = true
    const refresh = () =>
      void readCalendar()
        .then((d) => {
          if (mounted) setData(d)
        })
        .catch(fail)
    refresh()
    const changed: Parameters<
      typeof chrome.storage.onChanged.addListener
    >[0] = (changes, area) => {
      if (
        area === 'local' &&
        (changes.google || changes.holidays || changes.ics)
      )
        refresh()
    }
    if (extension) chrome.storage.onChanged.addListener(changed)
    return () => {
      mounted = false
      if (extension) chrome.storage.onChanged.removeListener(changed)
    }
  }, [fail])
  const update = (change: (d: Deck) => void, checkpoint = false) => {
    if (draft) {
      setDraft((current) => {
        if (!current) return current
        const data = structuredClone(current.data)
        change(data)
        return { ...current, data }
      })
    } else
      void mutateDeck((d) => {
        change(d)
        return d
      }, checkpoint).catch(fail)
  }
  const updateProfile = (change: (p: Profile) => void) =>
    update((d) => change(profileOf(d)))
  const saveSettings = async (next: Deck) => {
    const mergeSettings = (current: Deck) => {
      current.preferences = structuredClone(next.preferences)
      current.active = next.active
      current.countries = structuredClone(next.countries)
      current.holidayTypes = structuredClone(next.holidayTypes)
      current.regions = structuredClone(next.regions)
      current.birthdays = structuredClone(next.birthdays)
      current.countdowns = structuredClone(next.countdowns)
      const previous = new Map(current.profiles.map((entry) => [entry.id, entry]))
      current.profiles = next.profiles.map((changed) => {
        const old = previous.get(changed.id)
        if (!old) return structuredClone(changed)
        return {
          ...old,
          name: changed.name,
          theme: structuredClone(changed.theme),
          layout: changed.layout,
          compact: changed.compact,
          panels: structuredClone(changed.panels),
          tilesOnly: changed.tilesOnly,
          expandedBookmarks: structuredClone(changed.expandedBookmarks),
          bookmarksCollapsed: changed.bookmarksCollapsed,
          calendarCollapsed: changed.calendarCollapsed,
          calendarUnderBookmarks: changed.calendarUnderBookmarks,
          calendarMode: changed.calendarMode,
          noteFilter: changed.noteFilter,
          tileSizing: structuredClone(changed.tileSizing),
          uniformTiles: changed.uniformTiles,
          showGroups: changed.showGroups,
          showClock: changed.showClock,
          showPanels: changed.showPanels,
          showProfileSwitcher: changed.showProfileSwitcher,
        }
      })
      return current
    }
    if (draft) {
      setDraft((current) => current ? { ...current, data: mergeSettings(structuredClone(current.data)) } : current)
    } else {
      try {
        await mutateDeck(mergeSettings)
      } catch (error) {
        fail(error)
        throw error
      }
    }
    setSettingsPreview(undefined)
  }
  const library = { ...(deck.visualLibrary ?? emptyLibrary()) }
  const pictures = new Map(
    library.images.map((picture) => [picture.id, picture]),
  )
  for (const tile of working.profiles.flatMap((profile) => profile.tiles))
    for (const ref of localImageRefs(tile)) {
      if (!pictures.has(ref.local))
        pictures.set(ref.local, { id: ref.local, name: tile.title })
    }
  library.images = [...pictures.values()]
  const updateLibrary = (change: (library: VisualLibrary) => void) => {
    void mutateDeck((data) => {
      change((data.visualLibrary ??= emptyLibrary()))
      return data
    }).catch(fail)
  }
  const applyAppearance = (
    tiles: Tile[],
    record = true,
    profileId = profile.id,
  ) => {
    if (record && tiles.length > 1)
      setUndoAppearance({
        profileId,
        tiles: profile.tiles
          .filter((t) => tiles.some((changed) => changed.id === t.id))
          .map((t) => ({ ...t, ...visualOf(t) })),
      })
    update((d) => {
      const active = d.profiles.find((p) => p.id === profileId)
      if (!active) return
      for (const changed of tiles) {
        const target = active.tiles.find((tile) => tile.id === changed.id)
        if (target)
          Object.assign(target, {
            style: changed.style,
            appearance: changed.appearance,
            image: changed.image,
          })
      }
    }, tiles.length > 1)
  }
  const bulkApply = (ids:string[], change:{group:string;tag:string;fill:string;border:string}) => {
    const before=profile.tiles.filter((tile)=>ids.includes(tile.id)).map((tile)=>structuredClone(tile))
    setUndoBulk({profileId:profile.id,tiles:before})
    update((d)=>{const owner=d.profiles.find((p)=>p.id===profile.id);if(!owner)return;for(const tile of owner.tiles.filter((entry)=>ids.includes(entry.id))){tile.group=change.group||undefined;if(change.tag&&!tile.tags.includes(change.tag))tile.tags.push(change.tag);tile.style.fill=change.fill;tile.style.border=change.border;if(tile.appearance&&tile.appearance.background.kind!=='image')tile.appearance.background.color=change.fill}},true)
  }
  const undoBulkChange = () => {
    if (!undoBulk) return
    const saved = undoBulk.tiles
    update((d) => {
      const owner = d.profiles.find((p) => p.id === undoBulk.profileId)
      if (!owner) return
      for (const original of saved) {
        const index = owner.tiles.findIndex((tile) => tile.id === original.id)
        if (index >= 0) owner.tiles[index] = structuredClone(original)
      }
    }, true)
    setUndoBulk(undefined)
  }
  const newNote = (title = '') => {
    if (draft) setDialog({ kind: 'note', note: { id: id(), title, body: '', tags: [] } })
  }
  const editNote = (note: Note) => {
    if (draft) setDialog({ kind: 'note', note })
  }
  const openNote = (id: string) => {
    const note = working.notes.find((n) => n.id === id)
    if (note) setDialog({ kind: 'note', note, readOnly: true })
  }
  const openTile = (tile: Tile) => {
    if (!draft || !tile.note) {
      void mutateDeck((d) => {
        const item = d.profiles
          .find((p) => p.id === profile.id)
          ?.tiles.find((t) => t.id === tile.id)
        if (item) item.opened = Date.now()
        return d
      }).catch(fail)
    }
    if (tile.note) {
      openNote(tile.note)
      return
    }
    if (tile.blank) window.open(tile.url, '_blank', 'noopener,noreferrer')
    else location.assign(tile.url)
  }
  const addTile = (title = '', url = '') => {
    const tile = newTile(title, url, profile.tiles.length)
    setDialog({ kind: 'tile', tile })
  }
  const quick = (title = '', url = '') =>
    setDialog({
      kind: 'quick',
      tile: newTile(title, url, profile.tiles.length),
    })
  const openCalendar = (date?: string, forceDay = false) => {
    if (pref.calendarTab && !calendarPage)
      window.open(
        location.pathname +
          '?calendar' +
          (forceDay ? '&view=day' : '') +
          (date ? '&date=' + encodeURIComponent(date) : ''),
        '_blank',
        'noopener',
      )
    else setDialog({ kind: 'calendar', date, forceDay })
  }
  const togglePanel = (key: Panel) => {
    const panel = profile.panels.find((p) => p.id === key)!
    updateProfile((p) => {
      const item = p.panels.find((v) => v.id === key)!
      item.visible = !item.visible
      if (item.visible) p.showPanels = true
      p.tilesOnly = false
    })
    setOverlay(panel.side === 'overlay' && !panel.visible ? key : undefined)
  }
  const switchProfile = (key: string) => {
    update((d) => {
      d.active = key
    })
    setOverlay(undefined)
  }
  const profileName = (p: Profile) =>
    ({
      work: t('Work', 'Работа'),
      study: t('Study', 'Учёба'),
      personal: t('Home', 'Дом'),
    })[p.name] ?? p.name
  const [bg, ink, accent] =
    profile.theme.mode === 'custom'
      ? [profile.theme.bg, profile.theme.ink, profile.theme.accent]
      : themeColors[
          profile.theme.mode === 'system'
            ? systemDark
              ? 'dark'
              : 'light'
            : profile.theme.mode
        ]
  const style = {
    '--bg': bg,
    '--td-font-scale': pref.textSize === 'xlarge' ? '1.24' : pref.textSize === 'large' ? '1.12' : '1',
    '--theme-line': profile.theme.surface?.border,
    '--theme-shadow': profile.theme.surface?.shadow
      ? '0 12px 30px #0006'
      : undefined,
    '--theme-padding':
      profile.theme.surface?.padding === undefined
        ? undefined
        : profile.theme.surface.padding + 'px',
    '--theme-opacity':
      profile.theme.surface?.opacity === undefined
        ? undefined
        : profile.theme.surface.opacity / 100,
    '--ink': ink,
    '--accent': accent,
    colorScheme:
      profile.theme.mode === 'paper' ||
      profile.theme.mode === 'light' ||
      (profile.theme.mode === 'system' && !systemDark)
        ? 'light'
        : 'dark',
  } as CSSProperties
  const compact = width < 720 || side
  const locale = pref.language === 'ru' ? 'ru-RU' : 'en-GB'
  const datePart = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...options, timeZone: pref.zone }).format(
      now,
    )
  const panelBody = (key: Panel) => {
    if (key === 'bookmarks')
      return (
        <Bookmarks
          data={bookmarks}
          editing={!!draft}
          folders={working.folders}
          setFolders={(folders) =>
            update((d) => {
              d.folders = folders
            })
          }
          expanded={profile.expandedBookmarks}
          setExpanded={(expanded) => updateProfile((p) => { p.expandedBookmarks = expanded })}
          save={addTile}
          fail={fail}
        />
      )
    if (key === 'calendar')
      return (
        <CalendarWidget
          day={day}
          deck={working}
          data={data}
          mode={profile.calendarMode}
          editing={!!draft}
          setMode={(mode) => updateProfile((p) => { p.calendarMode = mode })}
          open={() => openCalendar()}
          configure={() => openSettings('calendar')}
        />
      )
    const group = profile.groups.find((item) => item.id === profile.notesGroup)
    const filter = profile.noteFilter ?? { source: 'all', tag: '' }
    const tags = [...new Set(working.notes.flatMap((note) => note.tags))].sort()
    const linkedNotes = new Set<string>()
    const groupNotes = new Set<string>()
    const noteLogos = new Map<string, string>()
    for (const tile of profile.tiles) {
      if (!tile.note) continue
      linkedNotes.add(tile.note)
      if (group && tile.group === group.id) groupNotes.add(tile.note)
      if (!noteLogos.has(tile.note) && safeURL(tile.url)) {
        const logo = suggestLogo(tile.url)
        if (logo) noteLogos.set(tile.note, logo.id)
      }
    }
    const notes = working.notes.filter((note) =>
      (!group || note.id === group.note || groupNotes.has(note.id)) &&
      (!filter.tag || note.tags.includes(filter.tag)) &&
      (filter.source === 'all' || linkedNotes.has(note.id) === (filter.source === 'linked')))
    return (
      <div className="stack">
        {draft && <>
          <button onClick={() => newNote()}>{t('New note', 'Новая заметка')}</button>
          <div className="notes-group-filter">
            <label htmlFor="notes-panel-group">{t('Notes group', 'Группа заметок')}</label>
            <select id="notes-panel-group" value={group?.id ?? ''} onChange={(event) => {
              const selection = event.currentTarget.value
              updateProfile((item) => { item.notesGroup = selection || undefined })
            }}>
              <option value="">{t('All notes', 'Все заметки')}</option>
              {profile.groups.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </div>
          <details>
            <summary>{t('Note sources and tags', 'Источники и теги заметок')}</summary>
            <label>{t('Source', 'Источник')}<select value={filter.source} onChange={(event) => {
              const source = event.target.value as typeof filter.source
              updateProfile((item) => { item.noteFilter = { ...filter, source } })
            }}>
              <option value="all">{t('All notes', 'Все заметки')}</option>
              <option value="linked">{t('Linked to tiles in this profile', 'Связанные с плитками профиля')}</option>
              <option value="standalone">{t('Other notes', 'Остальные заметки')}</option>
            </select></label>
            <label>{t('Tag', 'Тег')}<select value={filter.tag} onChange={(event) => {
              const tag = event.target.value
              updateProfile((item) => { item.noteFilter = { ...filter, tag } })
            }}>
              <option value="">{t('All tags', 'Все теги')}</option>
              {[...new Set([...tags, filter.tag])].filter(Boolean).map((tag) => <option key={tag}>{tag}</option>)}
            </select></label>
          </details>
        </>}
        {!notes.length && <p className="muted">{t('No notes to show', 'Нет заметок для отображения')}</p>}
        {notes.map((note) => {
          const logo = noteLogos.get(note.id)
          return (
            <div className="note-row" key={note.id}>
              <button className="note-preview note-single-line" title={note.title} onClick={() => openNote(note.id)}>
                <span className="note-icon bookmark-favicon" aria-hidden="true">
                  <span>▤</span>
                  {logo && <img
                    key={logo}
                    src={catalogURL(logo)}
                    alt=""
                    onLoad={(event) => { event.currentTarget.dataset.loaded = 'true' }}
                    onError={(event) => { event.currentTarget.hidden = true }}
                  />}
                </span>
                <strong>{note.title}</strong>
              </button>
              {draft && <button className="note-edit" aria-label={t('Edit note', 'Изменить заметку') + ' · ' + note.title} onClick={() => editNote(note)}>✎</button>}
            </div>
          )
        })}
      </div>
    )
  }
  const visiblePanels = profile.tilesOnly || focus || !profile.showPanels
    ? []
    : orderedPanels(profile).filter((panel) => panel.visible)
  const opensAsOverlay = (panel: Profile['panels'][number]) => width < 720 || panel.side === 'overlay'
  const isCollapsed = (key: Panel) => key === 'bookmarks'
    ? profile.bookmarksCollapsed
    : key === 'calendar' && profile.calendarCollapsed
  const toggleCollapsed = (key: Panel) => updateProfile((item) => {
    if (key === 'bookmarks') item.bookmarksCollapsed = !item.bookmarksCollapsed
    if (key === 'calendar') item.calendarCollapsed = !item.calendarCollapsed
  })
  const renderPanels = (sideName: Profile['panels'][number]['side']) => {
    const entries = visiblePanels.filter((panel) => panel.side === sideName && !opensAsOverlay(panel))
    if (!entries.length) return null
    return (
        <div className={`panels panels-${sideName} ${sideName === 'right' && width >= 720 ? 'topdeck-rail' : ''}`}>
        {entries.map((panel) => (
            <aside
              className="panel"
              key={panel.id}
              id={`module-${panel.id}`}
              tabIndex={-1}
              hidden={!draft && isCollapsed(panel.id)}
              aria-label={panelName(panel.id, t)}
              style={{ '--panel-size': panel.size + 'px' } as CSSProperties}
            >
              {(panel.id !== 'bookmarks' || profile.bookmarksCollapsed) && (panel.id !== 'calendar' || profile.calendarCollapsed) ? null : <div className="panel-head">
                <h2>
                  {panel.id === 'calendar'
                    ? t('Calendar', 'Календарь')
                    : panelName(panel.id, t)}
                </h2>
                {draft && <button
                  className="collapse-panel"
                  title={t('Collapse section','Свернуть раздел')}
                  aria-label={t('Collapse section','Свернуть раздел')}
                  onClick={() => updateProfile((p) => { if (panel.id === 'bookmarks') p.bookmarksCollapsed = true; if (panel.id === 'calendar') p.calendarCollapsed = true })}
                >⌄</button>}
                {draft && <button
                  aria-label={
                    t('Hide', 'Скрыть') + ' ' + panelName(panel.id, t)
                  }
                  onClick={() => togglePanel(panel.id)}
                >
                  ×
                </button>}
              </div>}
              {draft && panel.id === 'bookmarks' && profile.bookmarksCollapsed && <button className="rail-expand" onClick={() => updateProfile((p) => {p.bookmarksCollapsed=false})}>{panelName(panel.id,t)} <span>›</span></button>}
              {draft && panel.id === 'calendar' && profile.calendarCollapsed && <button className="rail-expand" onClick={() => updateProfile((p) => {p.calendarCollapsed=false})}>{panelName(panel.id,t)} <span>›</span></button>}
              {!(panel.id === 'bookmarks' && profile.bookmarksCollapsed) && !(panel.id === 'calendar' && profile.calendarCollapsed) && panelBody(panel.id)}
            </aside>
          ),
        )}
      </div>
    )
  }
  const actions = [
    ...(['dark', 'light', 'system', 'neon', 'graphite', 'midnight', 'paper'] as const).map(
      (mode) => ({
        label: t('Switch theme', 'Сменить тему') + ' · ' + mode,
        run: () =>
          updateProfile((p) => {
            p.theme.mode = mode
          }),
      }),
    ),
    ...(draft ? [{ label: t('New note', 'Новая заметка'), run: () => newNote() }] : []),
    { label: t('Add tile', 'Добавить плитку'), run: () => quick() },
    {
      label: t('Calendar today', 'Календарь на сегодня'),
      run: () => openCalendar(day, true),
    },
    {
      label: t('Change profile', 'Сменить профиль'),
      run: () => setDialog({ kind: 'profiles' }),
    },
    ...panels.map((key) => ({
      label:
        (profile.panels.find((p) => p.id === key)?.visible
          ? t('Hide panel', 'Скрыть панель')
          : t('Show panel', 'Показать панель')) +
        ' · ' +
        panelName(key, t),
      run: () => togglePanel(key),
    })),
  ]
  const quickSave = async () => {
    try {
      const page = (await chrome.runtime.sendMessage('active-page')) as
        { title?: string; url?: string } | undefined
      if (!page?.url || !safeURL(page.url)) {
        quick()
        setMessage(
          t(
            'Open the side panel on a web page to capture its URL.',
            'Откройте боковую панель на сайте, чтобы получить его адрес.',
          ),
        )
        return
      }
      quick(page.title ?? page.url, page.url)
    } catch (e) {
      fail(e)
    }
  }
  const saveOpenTabs = async () => {
    try {
      const granted = await chrome.permissions.request({ permissions: ['tabs'] })
      if (!granted) return setMessage(t('Allow tab access to choose open tabs.', 'Разрешите доступ к вкладкам, чтобы выбрать страницы.'))
      const tabs = (await chrome.tabs.query({ currentWindow: true })).filter((tab) => tab.id !== undefined && tab.url && safeURL(tab.url))
      setDialog({ kind: 'save-tabs', tabs })
    } catch (error) { fail(error) }
  }
  const beginEditing = () => {
    finishOnboarding()
    void readDeck().then((latest) => {
      setDeck(latest)
      setDraft({ base: latest, data: structuredClone(latest) })
    }).catch(fail)
  }
  const saveEditing = () => {
    if (!draft) return
    void mutateDeck(
                        (current) => ({
                          ...draft.data,
                          visualLibrary: current.visualLibrary,
                        }),
                        true,
                        (current) =>
                          JSON.stringify({
                            ...current,
                            visualLibrary: undefined,
                          }) ===
                          JSON.stringify({
                            ...draft.base,
                            visualLibrary: undefined,
                          }),
                      )
                        .then((d) => {
                          setDeck(d)
                          setDraft(undefined)
                          setUndoAppearance(undefined)
                          setUndoMove(undefined)
                          setUndoTile(undefined)
                        })
                        .catch(fail)
  }
  const next = calendarEntries(working, data, {
    from: day,
    to: plus(day, 30),
  }).find(
    (e) => e.type === 'events' && (!e.endTime || Date.parse(e.endTime) >= +now),
  )
  const own = working.birthdays.find((b) => b.own)
  return (
    <main className="app" lang={pref.language} data-theme={profile.theme.mode} data-text-size={pref.textSize ?? 'normal'} style={style}>
      <header className="topbar">
        <div className="brand">
          <img src="icon.png" alt="" />
          <strong>Top Deck</strong>
        </div>
        {!calendarPage && pref.showProfilesInHeader !== false && profile.showProfileSwitcher && <select className="profile-switcher" aria-label={t('Profile','Профиль')} value={profile.id} onChange={(e)=>switchProfile(e.target.value)}>{working.profiles.map((entry)=><option key={entry.id} value={entry.id}>{profileName(entry)}</option>)}</select>}
        {!calendarPage && profile.showClock && <div className="compact-clock" aria-label={datePart({dateStyle:'full'})}>{pref.clock.time && <time dateTime={now.toISOString()}>{datePart({hour:'2-digit',minute:'2-digit',hour12:!pref.hour24})}</time>}<span>{[pref.clock.weekday ? datePart({weekday:'short'}) : '',pref.clock.date ? datePart({day:'numeric'}) : '',pref.clock.month ? datePart({month:'short'}) : ''].filter(Boolean).join(' ')}</span></div>}
        {!calendarPage && <Search className="top-search"
              deck={working} profile={profile} setProfile={switchProfile} data={data} day={day}
              bookmarks={links} bookmarksAvailable={bookmarks.allowed}
              openSettings={() => openSettings('calendar')}
              openTile={openTile} openNote={(n) => openNote(n.id)} newNote={draft ? newNote : undefined}
              openEvent={(entry) => setDialog({ kind: 'event', entry })} actions={actions} fail={fail} />}
        <div className="top-actions">
          {!calendarPage && <button className={`edit-switch ${draft?'is-editing':''}`} type="button" role="switch" aria-checked={!!draft} aria-label={t('Edit workspace', 'Редактирование')} onClick={draft ? requestLeaveEditing : beginEditing}><span aria-hidden="true" /><b>{t('Edit','Правки')}</b></button>}
          {!calendarPage && visiblePanels.map((panel) => {
            const label = panelName(panel.id, t)
            const popup = opensAsOverlay(panel)
            return <button
              key={panel.id}
              className="module-trigger"
              type="button"
              aria-label={label}
              title={label}
              aria-haspopup={popup ? 'dialog' : undefined}
              aria-controls={popup ? undefined : `module-${panel.id}`}
              aria-expanded={popup ? activeOverlay === panel.id : panel.id === 'notes' ? undefined : !isCollapsed(panel.id)}
              onClick={(event) => {
                if (popup) {
                  overlayTrigger.current = event.currentTarget
                  setOverlay(panel.id)
                } else if (panel.id === 'notes') {
                  document.getElementById('module-notes')?.focus()
                } else {
                  toggleCollapsed(panel.id)
                }
              }}
            ><span aria-hidden="true" style={{ maskImage: `url("catalog/icon-${moduleIcon[panel.id]}.svg")` }} /></button>
          })}
          <button onClick={() => setQuickMenu((open) => !open)} aria-label={t('Workspace actions', 'Действия рабочего пространства')} aria-expanded={quickMenu} title={t('Workspace actions', 'Действия рабочего пространства')} id="top-deck-actions-trigger">⋯</button>
          <button onClick={() => openSettings()} aria-label={t('Settings', 'Настройки')} title={t('Settings', 'Настройки')} id="top-deck-settings-trigger">⚙</button>
          {quickMenu && <div className="quick-menu" role="group" aria-label={t('Workspace actions','Действия рабочего пространства')} onKeyDown={(event)=>{if (event.key === 'Escape') { setQuickMenu(false); document.getElementById('top-deck-actions-trigger')?.focus() }}}>
            <label className="profile-menu-label">{t('Profile','Профиль')}<select value={profile.id} onChange={(e)=>switchProfile(e.target.value)}>{working.profiles.map((p)=><option key={p.id} value={p.id}>{profileName(p)}</option>)}</select></label>
            <button onClick={()=>openSettings()}>{t('Settings','Настройки')}</button>
            <button onClick={()=>{if(draft){requestLeaveEditing()}else{beginEditing()}setQuickMenu(false)}}>{draft?t('Finish editing','Завершить редактирование'):t('Edit tiles','Редактировать плитки')}</button>
            <button onClick={()=>{quick();setQuickMenu(false)}}>{t('Add site','Добавить сайт')}</button>
            <button disabled={!!draft} onClick={()=>{setDialog({kind:'transfer'});setQuickMenu(false)}}>{t('Import & backup','Импорт и копии')}</button>
            {extension && <button onClick={()=>{void quickSave();setQuickMenu(false)}}>{t('Save current page','Сохранить текущую страницу')}</button>}
            {extension && <button onClick={()=>{void saveOpenTabs();setQuickMenu(false)}}>{t('Save open tabs to a group','Сохранить открытые вкладки в группу')}</button>}
            <button onClick={()=>{setFocus(!focus);setQuickMenu(false)}}>{focus?t('Exit focus','Выйти из фокуса'):t('Focus mode','Режим фокуса')}</button>
            <button onClick={()=>{updateProfile((p)=>{p.tilesOnly=!p.tilesOnly});setQuickMenu(false)}}>{profile.tilesOnly?t('Show panels','Показать панели'):t('Tiles only','Только плитки')}</button>
            {draft&&panels.map((key)=><button key={key} onClick={()=>{togglePanel(key);setQuickMenu(false)}}>{profile.panels.find(p=>p.id===key)?.visible?t('Hide panel','Скрыть панель'):t('Show panel','Показать панель')} · {panelName(key,t)}</button>)}
            <button onClick={()=>{setDialog({kind:'help'});setQuickMenu(false)}}>{t('Help','Помощь')}</button>
          </div>}
        </div>
      </header>
      {message && (
        <div className="notice status" role="alert">
          {message}
          <button
            onClick={() => setMessage('')}
            aria-label={t('Dismiss message', 'Закрыть сообщение')}
          >
            ×
          </button>
        </div>
      )}
      {undoBulk && !draft && <div className="notice bulk-undo" role="status"><span>{t('Bulk change applied','Массовое изменение применено')} · {undoBulk.tiles.length}</span><button onClick={undoBulkChange}>{t('Undo bulk change','Отменить массовое изменение')}</button></div>}
      {calendarPage ? (
        <div className="calendar-page">
          <h1>{t('Calendar', 'Календарь')}</h1>
          <CalendarView
            day={day}
            forceDay={params.get('view') === 'day'}
            initial={
              /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') ?? '')
                ? params.get('date')!
                : undefined
            }
            deck={working}
            data={data}
            fail={fail}
          />
        </div>
      ) : (
        <>
          <div className={`workspace-bar ${draft ? 'editing-toolbar' : ''}`}>
            <h1>{t('Workspace', 'Рабочее пространство')}</h1>
            <div className="button-row">
              {extension && (
                <button onClick={() => void quickSave()}>
                  {t('Save page', 'Сохранить страницу')}
                </button>
              )}
              {extension && <button onClick={() => void saveOpenTabs()}>{t('Save open tabs to a group','Сохранить вкладки в группу')}</button>}
              <button className="primary" onClick={() => quick()}>
                {t('Add site', 'Добавить сайт')}
              </button>
              <button onClick={() => addTile()}>+ {t('Tile', 'Плитка')}</button>
              <button
                onClick={() => draft ? requestLeaveEditing() : beginEditing()}
              >
                {draft
                  ? t('Cancel edits', 'Отменить правки')
                  : t('Customize', 'Настроить')}
              </button>
              {draft && undoAppearance?.profileId === profile.id && (
                <button
                  onClick={() => {
                    applyAppearance(
                      undoAppearance.tiles,
                      false,
                      undoAppearance.profileId,
                    )
                    setUndoAppearance(undefined)
                  }}
                >
                  {t('Undo group appearance', 'Отменить оформление группы')}
                </button>
              )}
              {undoBulk?.profileId===profile.id && <button onClick={undoBulkChange}>{t('Undo bulk change','Отменить массовое изменение')} ({undoBulk.tiles.length})</button>}
              {draft && (
                <>
                  <button
                    onClick={() =>
                      setDialog({
                        kind: 'group',
                        group: {
                          id: id(),
                          name: '',
                          style: {},
                          collapsed: false,
                          pos: { ...pos(profile.groups.length), w: 6, h: 5 },
                        },
                      })
                    }
                  >
                    {t('Add group', 'Добавить группу')}
                  </button>
                  <button className="primary" onClick={saveEditing}
                  >
                    {t('Save edits', 'Сохранить правки')}
                  </button>
                </>
              )}

            </div>
          </div>
          {draft && (
            <section className="edit-modules" aria-label={t('Workspace modules', 'Модули вкладки')}>
              <h2>{t('Workspace modules', 'Модули вкладки')}</h2>
              <div className="edit-module-list">
                {orderedPanels(profile).map((panel, index, ordered) => {
                  const key = panel.id
                  const label = panelName(key, t)
                  return (
                    <div className="edit-module" key={key}>
                      <div className="edit-module-heading">
                        <span className="edit-module-icon" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{key === 'bookmarks' ? <><path d="M3 7h7l2 2h9v10H3z"/><path d="M7 13h10M7 16h7"/></> : key === 'calendar' ? <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01"/></> : <><path d="M7 3h8l5 5v13H7z"/><path d="M15 3v5h5M10 13h7M10 17h7"/></>}</svg></span>
                        <strong>{label}</strong>
                        <button className="edit-module-switch" type="button" role="switch" aria-checked={panel.visible} aria-label={label + ' · ' + t('Visible', 'Видимость')} onClick={() => togglePanel(key)}>
                          <span className="edit-switch-track" aria-hidden="true"><i /></span>
                          <small>{panel.visible ? t('On', 'Вкл') : t('Off', 'Выкл')}</small>
                        </button>
                      </div>
                      {panel.visible && <div className="edit-module-placement" role="group" aria-label={label + ' · ' + t('Side', 'Сторона')}>
                        <button type="button" aria-pressed={panel.side === 'left'} onClick={() => updateProfile((item) => { item.panels.find((entry) => entry.id === key)!.side = 'left' })}>{t('Left', 'Слева')}</button>
                        <button type="button" aria-pressed={panel.side === 'right'} onClick={() => updateProfile((item) => { item.panels.find((entry) => entry.id === key)!.side = 'right' })}>{t('Right', 'Справа')}</button>
                      </div>}
                      {panel.visible && <div className="module-order" role="group" aria-label={label + ' · ' + t('Order', 'Порядок')}>
                        {([-1, 1] as const).map((direction) => {
                          const other = ordered[index + direction]
                          const action = direction === -1 ? t('Move up', 'Выше') : t('Move down', 'Ниже')
                          return <button key={direction} type="button" disabled={!other} aria-label={action + ' · ' + label} onClick={() => updateProfile((item) => {
                            const next = orderedPanels(item)
                            const [moved] = next.splice(index, 1)
                            next.splice(index + direction, 0, moved)
                            item.panels = next
                            item.calendarUnderBookmarks = next.findIndex((entry) => entry.id === 'bookmarks') < next.findIndex((entry) => entry.id === 'calendar')
                          })}>{direction === -1 ? '↑ ' : '↓ '}{action}</button>
                        })}
                      </div>}
                      {key === 'calendar' && panel.visible && profile.panels.find((item) => item.id === 'bookmarks')?.visible && profile.panels.find((item) => item.id === 'bookmarks')?.side === panel.side && (
                        <label className="edit-module-below"><input type="checkbox" checked={profile.calendarUnderBookmarks} onChange={(event) => updateProfile((item) => { item.calendarUnderBookmarks = event.target.checked })} />{t('Place below bookmarks', 'Разместить под закладками')}</label>
                      )}
                    </div>
                  )
                })}
              </div>
            </section>
          )}
          {renderPanels('top')}
          <div className="workspace-body">
            {!compact && renderPanels('left')}
            <div className="workspace-main">
              {onboarding && (
                <section className="panel stack welcome">
                  <h2>
                    {t('Get started with Top Deck', 'Начало работы с Top Deck')}
                  </h2>
                  <div className="button-row">
                    {(
                      [
                        [
                          t(
                            'Move from another extension',
                            'Перенести из другого расширения',
                          ),
                          'auto',
                        ],
                        [
                          t(
                            'Import browser bookmarks',
                            'Импортировать закладки браузера',
                          ),
                          'Chrome',
                        ],
                        [t('Restore Top Deck', 'Восстановить Top Deck'), 'ZIP'],
                      ] as const
                    ).map(([label, initial]) => (
                      <button
                        key={initial}
                        onClick={() => {
                          finishOnboarding()
                          setDialog({ kind: 'transfer', initial })
                        }}
                      >
                        {label}
                      </button>
                    ))}
                    <button className="primary" onClick={finishOnboarding}>
                      {t(
                        'Start with a ready layout',
                        'Начать с готовой раскладки',
                      )}
                    </button>
                    <button onClick={finishOnboarding}>
                      {t('Skip setup', 'Пропустить настройку')}
                    </button>
                    <button onClick={() => setDialog({kind:'help'})}>{t('Show the quick tour','Пройти краткое обучение')}</button>
                  </div>
                </section>
              )}
              {undoTile && (
                <button
                  onClick={() => {
                    undoTile()
                    setUndoTile(undefined)
                  }}
                >
                  {t('Undo tile removal', 'Отменить удаление плитки')}
                </button>
              )}
              {draft && undoMove && (
                <button
                  onClick={() => {
                    undoMove()
                    setUndoMove(undefined)
                  }}
                >
                  {t('Undo move', 'Отменить перемещение')}
                </button>
              )}
              <Workspace
                profile={profile}
                edit={!!draft}
                compact={compact}
                focus={focus}
                update={updateProfile}
                open={openTile}
                editGroup={(group) => setDialog({ kind: 'group', group })}
                note={openNote}
                editTile={(tile) => setDialog({ kind: 'tile', tile })}
                openSet={(group) => setDialog({ kind: 'tab-set', group })}
                move={(change) => {
                  const before = structuredClone(profile)
                  setUndoMove(
                    () => () =>
                      updateProfile((p) => {
                        const restore = <
                          T extends { id: string; pos: Tile['pos'] },
                        >(
                          items: T[],
                          old: T[],
                        ) =>
                          items
                            .map((item) => {
                              const previous = old.find((x) => x.id === item.id)
                              return previous
                                ? { ...item, pos: previous.pos }
                                : item
                            })
                            .sort((a, b) => {
                              const order = (item: T) => {
                                const n = old.findIndex((x) => x.id === item.id)
                                return n < 0 ? Infinity : n
                              }
                              return order(a) - order(b)
                            })
                        p.tiles = restore(p.tiles, before.tiles).map((tile) => {
                          const old = before.tiles.find((x) => x.id === tile.id)
                          return old ? { ...tile, group: old.group } : tile
                        })
                        p.groups = restore(p.groups, before.groups)
                      }),
                  )
                  updateProfile(change)
                }}
                editAppearance={(tile) =>
                  setDialog({ kind: 'appearance', tile })
                }
                bulkApply={bulkApply}
              />
              {focus && (
                <section className="panel">
                  <h2>{t('Next event', 'Ближайшее событие')}</h2>
                  <Agenda entries={next ? [next] : []} deck={working} />
                </section>
              )}
              {!focus && working.countdowns.some((x) => !x.disabled) && (
                <div className="countdowns">
                  {working.countdowns
                    .filter((x) => !x.disabled)
                    .map((x) => (
                      <article
                        className="card"
                        key={x.id}
                        style={{ borderColor: x.color }}
                      >
                        <strong>{x.title}</strong>
                        <span>
                          {difference(day, x.date)} {t('days', 'дн.')} ·{' '}
                          {x.date}
                        </span>
                      </article>
                    ))}
                </div>
              )}
              {!focus &&
                pref.horoscope &&
                own &&
                birthdayDate(own, +day.slice(0, 4), pref.leap) === day && (
                  <p className="notice">
                    {t(
                      'Birthday horoscope: the stars favor one less open tab.',
                      'Гороскоп на день рождения: звёзды советуют закрыть одну вкладку.',
                    )}
                  </p>
                )}
            </div>
            {!compact && renderPanels('right')}
          </div>
          {compact && width >= 720 && (
            <>
              {renderPanels('left')}
              {renderPanels('right')}
            </>
          )}
          {renderPanels('bottom')}
        </>
      )}
      {activeOverlay &&
        !dialog &&
        visiblePanels.some((panel) => panel.id === activeOverlay && opensAsOverlay(panel)) && (
          <Modal
            size={profile.panels.find((p) => p.id === activeOverlay)?.size}
            title={panelName(activeOverlay, t)}
            close={() => { setOverlay(undefined); requestAnimationFrame(() => overlayTrigger.current?.focus()) }}
          >
            {panelBody(activeOverlay)}
          </Modal>
        )}
      {dialog?.kind === 'leave-edits' && <Modal title={t('Unsaved edits','Несохранённые правки')} close={close}>
        <div className="stack leave-edit-confirm"><p>{t('Save your changes before leaving edit mode?','Сохранить изменения перед выходом из режима правок?')}</p><div className="button-row"><button className="primary" onClick={()=>{saveEditing();setDialog(undefined)}}>{t('Save changes','Сохранить изменения')}</button><button className="danger" onClick={discardEditing}>{t('Discard edits','Отменить правки')}</button><button onClick={close}>{t('Continue editing','Продолжить редактирование')}</button></div></div>
      </Modal>}
      {dialog?.kind === 'settings' && (
        <Settings
          day={day}
          deck={working}
          profile={profile}
          close={closeSettings}
          save={saveSettings}
          preview={setSettingsPreview}
          data={data}
          fail={fail}
          help={() => setDialog({kind:'help'})}
          initialTab={dialog.initialTab}
          transfer={() => setDialog({kind:'transfer'})}
        />
      )}
      {dialog?.kind === 'help' && <Suspense fallback={null}><Help close={close}/></Suspense>}
      {dialog?.kind === 'transfer' && (
        <Suspense fallback={null}>
          <TransferUI
            key={dialog.initial}
            deck={deck}
            profile={profile}
            close={close}
            fail={fail}
            initial={dialog.initial}
          />
        </Suspense>
      )}
      {dialog?.kind === 'quick' && (
        <QuickAdd
          initial={dialog.tile}
          profile={profile}
          close={close}
          details={(tile) => setDialog({ kind: 'tile', tile })}
          save={(tile) => {
            updateProfile((p) => p.tiles.push(tile))
            close()
          }}
        />
      )}
      {dialog?.kind === 'tab-set' && (
        <TabSet
          title={dialog.group.name}
          tiles={profile.tiles.filter(
            (tile) => tile.group === dialog.group.id && safeURL(tile.url),
          )}
          close={close}
          open={(tiles) => {
            if (extension)
              void (async () => {
                for (const tile of tiles)
                  await chrome.tabs.create({ url: tile.url, active: false })
              })().catch(fail)
            else
              for (const tile of tiles)
                window.open(tile.url, '_blank', 'noopener,noreferrer')
          }}
        />
      )}
      {dialog?.kind === 'save-tabs' && <SaveTabs tabs={dialog.tabs} profiles={deck.profiles} close={close} save={(profileId,name,tabs)=>{
        const owner=deck.profiles.find((p)=>p.id===profileId)
        if(!owner) return {added:0,skipped:tabs.length}
        const groupId=id(), existing=new Set(owner.tiles.map((tile)=>canonicalURL(tile.url)))
        const fresh:chrome.tabs.Tab[]=[]; let skipped=0
        for(const tab of tabs){const key=canonicalURL(tab.url??'');if(!key||existing.has(key)){skipped++;continue}existing.add(key);fresh.push(tab)}
        const added=fresh.length
        update((d)=>{const p=d.profiles.find((entry)=>entry.id===profileId);if(!p)return;p.groups.push({id:groupId,name,collapsed:false,style:{},pos:{...pos(p.groups.length),w:12,h:5}});for(const tab of fresh){const url=tab.url??'';const tile=newTile(tab.title||url,url,p.tiles.length);tile.group=groupId;p.tiles.push(tile)}},true)
        setMessage(t('Saved: '+added+' · skipped duplicates: '+skipped,'Сохранено: '+added+' · пропущено дубликатов: '+skipped))
        return {added,skipped}
      }}/>}
      {dialog?.kind === 'calendar' && (
        <Modal title={t('Calendar', 'Календарь')} close={close}>
          <CalendarView
            day={day}
            forceDay={dialog.forceDay}
            initial={dialog.date}
            deck={working}
            data={data}
            fail={fail}
          />
        </Modal>
      )}
      {dialog?.kind === 'event' && (
        <Modal title={dialog.entry.title} close={close}>
          <Agenda entries={[dialog.entry]} deck={working} />
        </Modal>
      )}
      {dialog?.kind === 'profiles' && (
        <Modal title={t('Change profile', 'Сменить профиль')} close={close}>
          <div className="button-row">
            {working.profiles.map((p) => (
              <button
                key={p.id}
                onClick={() => {
                  switchProfile(p.id)
                  close()
                }}
              >
                {profileName(p)}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {dialog?.kind === 'appearance' && (
        <Suspense
          fallback={
            <Modal
              title={t('Tile appearance', 'Оформление плитки')}
              close={close}
            >
              {t('Loading…', 'Загрузка…')}
            </Modal>
          }
        >
          <AppearanceEditor
            key={dialog.tile.id}
            tile={dialog.tile}
            peers={profile.tiles}
            library={library}
            close={close}
            updateLibrary={updateLibrary}
            save={(visual, targets) => {
              applyAppearance([{ ...dialog.tile, ...visual }, ...targets])
              close()
            }}
          />
        </Suspense>
      )}
      {dialog?.kind === 'tile' && (
        <TileEditor
          key={dialog.tile.id}
          tile={dialog.tile}
          profile={profile}
          close={close}
          bookmarks={links}
          profiles={working.profiles}
          library={library}
          updateLibrary={updateLibrary}
          save={(tile, profileId) => {
            update((d) => {
              const target = d.profiles.find((p) => p.id === profileId)
              if (target) upsert(target.tiles, tile)
            })
            close()
          }}
          remove={() => {
            const index = profile.tiles.findIndex(
              (tile) => tile.id === dialog.tile.id,
            )
            const removed = profile.tiles[index]
            if (removed)
              setUndoTile(
                () => () =>
                  update((d) => {
                    const target = d.profiles.find((p) => p.id === profile.id)
                    if (
                      target &&
                      !target.tiles.some((tile) => tile.id === removed.id)
                    )
                      target.tiles.splice(index, 0, {
                        ...removed,
                        group: target.groups.some(
                          (group) => group.id === removed.group,
                        )
                          ? removed.group
                          : undefined,
                      })
                  }),
              )
            updateProfile((p) => {
              p.tiles = p.tiles.filter((tile) => tile.id !== dialog.tile.id)
            })
            close()
          }}
        />
      )}
      {dialog?.kind === 'group' && (
        <GroupEditor
          key={dialog.group.id}
          group={dialog.group}
          notes={working.notes}
          close={close}
          save={(group) => {
            updateProfile((p) => upsert(p.groups, group))
            close()
          }}
          remove={
            profile.groups.some((g) => g.id === dialog.group.id)
              ? () => {
                  updateProfile((p) => {
                    p.groups = p.groups.filter((g) => g.id !== dialog.group.id)
                    if (p.notesGroup === dialog.group.id) delete p.notesGroup
                    for (const tile of p.tiles)
                      if (tile.group === dialog.group.id) delete tile.group
                  })
                  close()
                }
              : undefined
          }
        />
      )}
      {dialog?.kind === 'note' && (dialog.readOnly || !draft) && (
        <Modal title={dialog.note.title || t('Note', 'Заметка')} close={close}>
          <article className="note-reader">
            <p>{dialog.note.body}</p>
            {dialog.note.tags.length > 0 && (
              <div className="note-tags">{dialog.note.tags.map((tag) => <span key={tag}>#{tag}</span>)}</div>
            )}
            <footer>
              {draft && <button className="primary" onClick={() => editNote(dialog.note)}>{t('Edit note', 'Изменить заметку')}</button>}
              <button onClick={close}>{t('Close', 'Закрыть')}</button>
            </footer>
          </article>
        </Modal>
      )}
      {dialog?.kind === 'note' && !dialog.readOnly && draft && (
        <NoteEditor
          key={dialog.note.id}
          note={dialog.note}
          close={close}
          save={(note, pin) => {
            update((d) => {
              upsert(d.notes, note)
              const profile = profileOf(d)
              if (pin && !profile.tiles.some((t) => t.note === note.id))
                profile.tiles.push({
                  ...newTile(note.title, '', profile.tiles.length),
                  note: note.id,
                })
            })
            close()
          }}
          remove={
            working.notes.some((n) => n.id === dialog.note.id)
              ? () => {
                  const noteId = dialog.note.id
                  update((d) => {
                    d.notes = d.notes.filter((n) => n.id !== noteId)
                    for (const p of d.profiles) {
                      p.tiles = p.tiles.filter((t) => t.note !== noteId)
                      for (const g of p.groups)
                        if (g.note === noteId) delete g.note
                    }
                  }, true)
                  close()
                }
              : undefined
          }
        />
      )}
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
