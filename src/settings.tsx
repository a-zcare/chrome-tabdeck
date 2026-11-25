import type { BackupAction } from './transfer-ui'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { defaults, id, panels, sources, type Deck, type Profile } from './model'
import { Check, Modal, useText } from './ui'
import { CalendarSettings } from './calendar-ui'
import type { readCalendar } from './calendar'

export const themeColors: Record<string, [string, string, string]> = {
  dark: ['#11161d', '#f2f4f7', '#88c0d0'],
  light: ['#eef2f4', '#18232b', '#326b72'],
  neon: ['#160d27', '#faf0ff', '#75ffdd'],
  graphite: ['#1d2428', '#eef2f1', '#94c9bb'],
  midnight: ['#121a28', '#e9edf5', '#8bb8ff'],
  paper: ['#f5f1e8', '#252c2a', '#416c60'],
}
const themeLabels: Record<string, [string, string]> = {
  graphite: ['Graphite', 'Графит'], neon: ['Neon', 'Неон'],
  midnight: ['Midnight', 'Полночь'], paper: ['Paper', 'Бумага'],
  light: ['Light', 'Светлая'], dark: ['Dark', 'Тёмная'], system: ['System', 'Как в системе'],
}
const getProfile = (deck: Deck): Profile => deck.profiles.find((p) => p.id === deck.active)!
const profileLabel = (profile: Profile, t: ReturnType<typeof useText>) => {
  if (profile.id === 'work' && profile.name === 'work') return t('Work', 'Работа')
  if (profile.id === 'study' && profile.name === 'study') return t('Study', 'Учёба')
  if ((profile.id === 'personal' && profile.name === 'personal') || profile.id === 'home') return t('Home', 'Дом')
  return profile.name
}
const sectionFor = (value?: string) => ({
  appearance: 'appearance', panels: 'sidebar', general: 'appearance', transfer: 'import',
  calendar: 'calendar',
}[value ?? ''] ?? value ?? 'layout')

export function Settings({
  deck,
  profile: initialProfile,
  close,
  save,
  preview,
  data,
  day,
  fail,
  help,
  initialTab,
  editing,
  transfer,
}: {
  deck: Deck
  profile: Profile
  close: () => void
  save: (deck: Deck) => void | Promise<void>
  preview: (deck?: Deck) => void
  data: Awaited<ReturnType<typeof readCalendar>>
  day: string
  fail: (e: unknown) => void
  help: () => void
  initialTab?: string
  editing: boolean
  transfer: (action: BackupAction) => void
}) {
  const t = useText()
  const [working, setWorking] = useState(() => structuredClone(deck))
  const original = useRef(JSON.stringify(deck))
  const [saving, setSaving] = useState(false)
  const [askLeave, setAskLeave] = useState(false)
  const [tab, setTab] = useState(sectionFor(initialTab ?? 'layout'))
  const [zone, setZone] = useState(working.preferences.zone)
  const omniboxSources = working.preferences.omniboxSources ?? ['tiles', 'bookmarks']
  const profile = getProfile(working)
  const pref = working.preferences
  const update = (change: (d: Deck) => void) => {
    const next = structuredClone(working)
    change(next)
    setWorking(next)
    preview(next)
  }
  const updateProfile = (change: (p: Profile) => void) => update((d) => change(getProfile(d)))

  useEffect(() => {
    const reveal = () => {
      const nav = document.querySelector<HTMLElement>('.settings-nav')
      const item = nav?.querySelector<HTMLElement>('[aria-current="page"]')
      item?.scrollIntoView({ block: 'nearest' })
    }
    reveal()
    addEventListener('resize', reveal)
    return () => removeEventListener('resize', reveal)
  }, [tab])

  const resetSection = () => {
    const base = defaults()
    update((d) => {
      const target = getProfile(d)
      const defaultProfile = base.profiles[0]
      if (tab === 'layout') {
        target.layout = 'compact'
        target.compact = 'compact'
        target.tileSizing = structuredClone(defaultProfile.tileSizing)
        target.uniformTiles = defaultProfile.uniformTiles
        target.showGroups = defaultProfile.showGroups
      } else if (tab === 'appearance') {
        target.theme = structuredClone(defaultProfile.theme)
        target.showClock = defaultProfile.showClock
        const basePreferences = base.preferences
        d.preferences.language = basePreferences.language
        d.preferences.textSize = basePreferences.textSize
        d.preferences.clock = structuredClone(basePreferences.clock)
        d.preferences.hour24 = basePreferences.hour24
        d.preferences.monday = basePreferences.monday
        d.preferences.zone = basePreferences.zone
      } else if (tab === 'sidebar') {
        target.panels = structuredClone(defaultProfile.panels)
        target.calendarUnderBookmarks = true
        target.calendarMode = 'today'
      } else if (tab === 'search') {
        const defaultsForPreferences = base.preferences
        d.preferences.advancedSearch = defaultsForPreferences.advancedSearch
        d.preferences.contextHints = defaultsForPreferences.contextHints
        d.preferences.sync = defaultsForPreferences.sync
        d.preferences.sources = structuredClone(defaultsForPreferences.sources)
        d.preferences.searchDefaults = undefined
        d.preferences.shortcut = defaultsForPreferences.shortcut
        d.preferences.pinnedShortcut = 'off'
        d.preferences.omniboxSources = ['tiles', 'bookmarks']
      }
    })
    if (tab === 'appearance') setZone(base.preferences.zone)
  }

  const closeWithoutSaving = () => {
    preview(undefined)
    close()
  }
  const commit = async () => {
    if (saving) return
    setSaving(true)
    try {
      await save(working)
      preview(undefined)
      close()
    } catch (error) {
      fail(error)
      setSaving(false)
    }
  }
  const backupLocked = editing || JSON.stringify(working) !== original.current
  const openTransfer = (action: BackupAction) => {
    preview(undefined)
    close()
    transfer(action)
  }
  const closeRequest = () => {
    if (JSON.stringify(working) !== original.current) setAskLeave(true)
    else closeWithoutSaving()
  }
  const createProfile = () => update((d) => {
    const base = structuredClone(getProfile(d))
    base.id = id()
    base.name = t('New profile', 'Новый профиль')
    base.tiles = []
    base.groups = []
    base.expandedBookmarks = []
    base.bookmarksCollapsed = false
    base.calendarCollapsed = false
    d.profiles.push(base)
    d.active = base.id
  })
  const nav = [
    ['layout', t('Layout', 'Раскладка')],
    ['appearance', t('Appearance', 'Оформление')],
    ['sidebar', t('Panels', 'Панели')],
    ['profiles', t('Profiles', 'Профили')],
    ['search', t('Search', 'Поиск')],
    ['calendar', t('Calendar', 'Календарь')],
    ['import', t('Backup', 'Резервная копия')],
    ['help', t('Help', 'Помощь')],
    ['about', t('About', 'О расширении')],
  ] as const

  return (
    <Modal title={t('Settings', 'Настройки')} subtitle={profileLabel(profile, t)} close={closeRequest} className="settings-modal settings-drawer">
      <div className="settings-body">
        <nav className="settings-nav" aria-label={t('Settings sections', 'Разделы настроек')}>
          {nav.map(([key, label]) => <button key={key} type="button" aria-current={tab === key ? 'page' : undefined} onClick={() => setTab(key)}><span>{label}</span><span className="settings-nav-chevron" aria-hidden="true">›</span></button>)}
        </nav>
        <div className="settings-content">
          {tab === 'layout' && <section className="stack settings-section">
            <header className="section-title-row"><div><h3>{t('Tiles & grid', 'Плитки и сетка')}</h3><small className="muted">{t('Profile', 'Профиль')}: {profileLabel(profile, t)}</small></div></header>
            <fieldset className="choice-field"><legend>{t('Tile layout', 'Вид плиток')}</legend><div className="layout-choice-grid" role="group" aria-label={t('Tile layout', 'Вид плиток')}>{(['tiles', 'list', 'free'] as const).map((value) => { const selected = (profile.layout === 'list' ? 'list' : profile.layout === 'free' ? 'free' : 'tiles') === value; return <button key={value} type="button" className={`layout-choice${selected ? ' selected' : ''}`} aria-pressed={selected} onClick={() => updateProfile((p) => { p.layout = value === 'list' ? 'list' : value === 'free' ? 'free' : 'compact'; if (value !== 'free') p.compact = value === 'list' ? 'list' : 'compact' })}><span className={`layout-choice-art art-${value}`} aria-hidden="true"><i/><i/><i/><i/></span><strong>{value === 'tiles' ? t('Tiles', 'Плитки') : value === 'list' ? t('List', 'Список') : t('Free placement', 'Свободная раскладка')}</strong></button> })}</div></fieldset>
            <fieldset className="choice-field"><legend>{t('Tile size', 'Размер плиток')}</legend><div className="sizing-choices" role="group" aria-label={t('Tile size', 'Размер плиток')}>{(['small','medium','large','custom'] as const).map((size) => <button type="button" key={size} aria-pressed={profile.tileSizing.size === size} onClick={() => updateProfile((p) => { p.tileSizing.size = size })}><span className={`size-art size-${size}`} aria-hidden="true"><i /></span>{size === 'small' ? t('Small','Маленькие') : size === 'medium' ? t('Medium','Средние') : size === 'large' ? t('Large','Большие') : t('Custom','Свой размер')}</button>)}</div></fieldset>
            <Check label={t('Show groups', 'Показывать группы')} value={profile.showGroups} set={(value) => updateProfile((p) => { p.showGroups = value })} />
            <Check label={t('Use one size for all tiles', 'Один размер для всех плиток')} value={profile.uniformTiles ?? false} set={(value) => updateProfile((p) => { p.uniformTiles = value })} />
            {profile.tileSizing.size === 'custom' && <div className="form-grid custom-size-fields">{(['width', 'height', 'gap'] as const).map((key) => <label key={key}>{key === 'width' ? t('Width (px)', 'Ширина (пикс.)') : key === 'height' ? t('Height (px)', 'Высота (пикс.)') : t('Spacing (px)', 'Отступы (пикс.)')}<input aria-label={key === 'width' ? t('Width (px)', 'Ширина (пикс.)') : key === 'height' ? t('Height (px)', 'Высота (пикс.)') : t('Spacing (px)', 'Отступы (пикс.)')} type="number" min={key === 'gap' ? 0 : 48} max={280} value={profile.tileSizing[key]} onChange={(e) => { const value = Math.max(key === 'gap' ? 0 : 48, Math.min(280, +e.target.value || 0)); updateProfile((p) => { p.tileSizing[key] = value }) }} /></label>)}</div>}
            <fieldset className="choice-field"><legend>{t('Columns', 'Колонки')}</legend><div className="segmented-choices" role="group" aria-label={t('Columns', 'Колонки')}><button type="button" aria-pressed={profile.tileSizing.columns === 'auto'} onClick={() => updateProfile((p) => { p.tileSizing.columns = 'auto' })}>{t('Auto', 'Авто')}</button><button type="button" aria-pressed={profile.tileSizing.columns !== 'auto'} onClick={() => updateProfile((p) => { p.tileSizing.columns = typeof p.tileSizing.columns === 'number' ? p.tileSizing.columns : 4 })}>{t('Fixed number', 'Заданное число')}</button></div></fieldset>
            {profile.tileSizing.columns !== 'auto' && <label>{t('Number of columns', 'Число колонок')}<select aria-label={t('Number of columns', 'Число колонок')} value={profile.tileSizing.columns} onChange={(e) => { const value = +e.target.value; updateProfile((p) => { p.tileSizing.columns = value }) }}>{Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}</select></label>}
            {profile.tileSizing.columns === 'auto' && <p className="muted setting-hint">{t('Auto — the number of columns follows the window width.', 'Авто — число колонок зависит от ширины окна.')}</p>}
            <div className="tile-sizing-preview" aria-label={t('Live preview', 'Предпросмотр')} style={{ '--preview-columns': profile.tileSizing.columns === 'auto' ? 4 : profile.tileSizing.columns, '--td-tile-width': (profile.tileSizing.size === 'custom' ? profile.tileSizing.width : profile.tileSizing.size === 'small' ? 72 : profile.tileSizing.size === 'medium' ? 96 : 136) + 'px', '--td-tile-height': (profile.tileSizing.size === 'custom' ? profile.tileSizing.height : profile.tileSizing.size === 'small' ? 82 : profile.tileSizing.size === 'medium' ? 108 : 148) + 'px', '--td-tile-gap': profile.tileSizing.gap + 'px' } as CSSProperties}>{Array.from({ length: Math.min(12, profile.tileSizing.columns === 'auto' ? 4 : profile.tileSizing.columns) }, (_, i) => <span key={i} />)}</div>
          </section>}

          {tab === 'appearance' && <section className="stack settings-section">
            <h3>{t('Themes', 'Темы')}</h3>
            <div className="theme-swatches" role="group" aria-label={t('Choose a theme', 'Выберите тему')}>
              {(['graphite', 'neon', 'midnight', 'paper', 'light', 'dark', 'system', 'custom'] as const).map((mode) => { const colors = mode === 'custom' ? [profile.theme.bg, profile.theme.ink, profile.theme.accent] : themeColors[mode === 'system' ? 'graphite' : mode]; return <button type="button" key={mode} aria-pressed={profile.theme.mode === mode} onClick={() => updateProfile((p) => { p.theme.mode = mode })} title={mode === 'custom' ? t('Custom theme', 'Своя тема') : t(...themeLabels[mode])}><span className="theme-art" aria-hidden="true" style={{ background: colors[0], color: colors[1], borderColor: colors[1] }}><i /><i /><i style={{ background: colors[2] }} /></span><small>{mode === 'custom' ? t('Custom', 'Своя') : t(...themeLabels[mode])}</small></button> })}
            </div>
            {profile.theme.mode === 'custom' && <div className="form-grid custom-colors">{(['bg', 'ink', 'accent'] as const).map((key, i) => <label key={key}>{[t('Background', 'Фон'), t('Text', 'Текст'), t('Accent', 'Акцент')][i]}<input type="color" value={profile.theme[key]} onChange={(e) => { const value = e.target.value; updateProfile((p) => { p.theme[key] = value }) }} /></label>)}</div>}
            <details className="settings-details"><summary>{t('Advanced appearance', 'Дополнительно')}</summary><div className="stack advanced-settings"><label>{t('Borders', 'Рамки')}<input type="color" value={profile.theme.surface?.border ?? '#41506a'} onChange={(e) => { const value = e.target.value; updateProfile((p) => { p.theme.surface = { ...p.theme.surface, border: value } }) }} /></label><label>{t('Transparency', 'Прозрачность')}<input type="range" min="10" max="100" value={profile.theme.surface?.opacity ?? 100} onChange={(e) => { const value = +e.target.value; updateProfile((p) => { p.theme.surface = { ...p.theme.surface, opacity: value } }) }} /></label><label>{t('Surface spacing', 'Отступы панелей')}<input type="range" min="0" max="32" value={profile.theme.surface?.padding ?? 14} onChange={(e) => { const value = +e.target.value; updateProfile((p) => { p.theme.surface = { ...p.theme.surface, padding: value } }) }} /></label><Check label={t('Shadows', 'Тени')} value={profile.theme.surface?.shadow ?? false} set={(value) => updateProfile((p) => { p.theme.surface = { ...p.theme.surface, shadow: value } })} /></div></details>
            <label>{t('Language', 'Язык')}<select aria-label={t('Language', 'Язык')} value={pref.language} onChange={(e) => { const value = e.target.value as 'en' | 'ru'; update((d) => { d.preferences.language = value }) }}><option value="en">English</option><option value="ru">Русский</option></select></label>
            <label>{t('Text size', 'Размер текста')}<select aria-label={t('Text size', 'Размер текста')} value={pref.textSize ?? 'normal'} onChange={(e) => { const value = e.target.value as 'normal' | 'large' | 'xlarge'; update((d) => { d.preferences.textSize = value }) }}><option value="normal">{t('Normal', 'Обычный')}</option><option value="large">{t('Large', 'Крупный')}</option><option value="xlarge">{t('Extra large', 'Очень крупный')}</option></select></label>
            <details className="settings-details"><summary>{t('Clock and date', 'Часы и дата')}</summary><div className="stack advanced-settings">
            <Check label={t('24-hour clock', '24-часовой формат')} value={pref.hour24} set={(value) => update((d) => { d.preferences.hour24 = value })} />
            {(['time', 'date', 'month', 'weekday'] as const).map((key, i) => <Check key={key} label={[t('Show time', 'Показывать часы'), t('Show day of month', 'Показывать число'), t('Show month', 'Показывать месяц'), t('Show weekday', 'Показывать день недели')][i]} value={profile.showClock && pref.clock[key]} set={(value) => { if (!profile.showClock && value) updateProfile((p) => { p.showClock = true }); update((d) => { d.preferences.clock[key] = value }) }} />)}
            <Check label={t('Show clock and date', 'Показывать часы и дату')} value={profile.showClock} set={(value) => updateProfile((p) => { p.showClock = value })} />
            <Check label={t('Start week on Monday', 'Начинать неделю с понедельника')} value={pref.monday} set={(value) => update((d) => { d.preferences.monday = value })} />
            <form className="button-row" onSubmit={(e) => { e.preventDefault(); try { new Intl.DateTimeFormat('en', { timeZone: zone }); update((d) => { d.preferences.zone = zone }) } catch { fail(t('Invalid time zone', 'Некорректный часовой пояс')) } }}><label>{t('Time zone', 'Часовой пояс')}<input required value={zone} onChange={(e) => setZone(e.target.value)} /></label><button>{t('Apply time zone', 'Применить часовой пояс')}</button></form>
            </div></details>
          </section>}

          {tab === 'sidebar' && <section className="stack settings-section">
            <h3>{t('Panels', 'Панели')}</h3>
            {profile.panels.map((panel, i) => <article className="card sidebar-setting" key={panel.id}>
              <Check label={panelName(panel.id, t)} value={panel.visible} set={(value) => updateProfile((p) => { p.panels[i].visible = value })} />
              {panel.id === 'calendar' && <><Check label={t('Calendar below bookmarks', 'Календарь под закладками')} value={profile.calendarUnderBookmarks} set={(value) => updateProfile((p) => { p.calendarUnderBookmarks = value })} /><label>{t('Calendar view', 'Вид календаря')}<select aria-label={t('Calendar view', 'Вид календаря')} value={profile.calendarMode} onChange={(e) => { const value = e.target.value as Profile['calendarMode']; updateProfile((p) => { p.calendarMode = value }) }}><option value="today">{t('Today', 'Сегодня')}</option><option value="week">{t('Week', 'Неделя')}</option><option value="month">{t('Month', 'Месяц')}</option></select></label><button type="button" onClick={() => setTab('calendar')}>{t('Configure calendar', 'Настроить календарь')}</button></>}
              <details><summary>{t('Position and size', 'Положение и размер')}</summary><div className="stack"><label>{t('Placement', 'Положение')}<select aria-label={panelName(panel.id, t) + ' · ' + t('Placement', 'Положение')} value={panel.side} onChange={(e) => { const value = e.target.value as typeof panel.side; updateProfile((p) => { p.panels[i].side = value }) }}>{(['left', 'right', 'top', 'bottom', 'overlay'] as const).map((side) => <option key={side} value={side}>{t(side === 'left' ? 'Left' : side === 'right' ? 'Right' : side === 'top' ? 'Top' : side === 'bottom' ? 'Bottom' : 'Overlay', side === 'left' ? 'Слева' : side === 'right' ? 'Справа' : side === 'top' ? 'Сверху' : side === 'bottom' ? 'Снизу' : 'Поверх страницы')}</option>)}</select></label><label>{t('Panel width', 'Ширина панели')}<input type="range" min="180" max="900" value={panel.size} onChange={(e) => { const value = +e.target.value; updateProfile((p) => { p.panels[i].size = value }) }} /></label></div></details>
            </article>)}
            <Check label={t('Show right panel area', 'Показывать область панели')} value={profile.showPanels} set={(value) => updateProfile((p) => { p.showPanels = value })} />
          </section>}

          {tab === 'profiles' && <section className="stack settings-section">
            <h3>{t('Profiles', 'Профили')}</h3>
            <div className="profile-cards" role="group" aria-label={t('Active profile', 'Активный профиль')}>
              {working.profiles.map((entry) => (
                <button key={entry.id} type="button" aria-pressed={entry.id === working.active}
                  onClick={() => update((d) => { d.active = entry.id })}>
                  <span className="profile-card-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.7">
                      {entry.id === 'work' ? <path d="M4 6h16v11H4zm-2 14h20"/> : entry.id === 'personal' ? <path d="m3 11 9-8 9 8M6 9v11h12V9m-8 11v-6h4v6"/> : entry.id === 'study' ? <path d="m2 9 10-5 10 5-10 5zM6 11v5c4 3 8 3 12 0v-5"/> : <path d="M3 6h7l2 2h9v11H3z"/>}
                    </svg>
                  </span>
                  <strong>{profileLabel(entry, t)}</strong>
                  {entry.id === working.active && <small>{t('Active', 'Активный')}</small>}
                </button>
              ))}
            </div>
            <Check label={t('Show profiles in the top bar', 'Показывать профили в верхней строке')} value={pref.showProfilesInHeader !== false && profile.showProfileSwitcher} set={(value) => update((d) => { d.preferences.showProfilesInHeader = true; getProfile(d).showProfileSwitcher = value })} />
            <label>{t('Profile name', 'Название профиля')}<input aria-label={t('Profile name', 'Название профиля')} value={profile.name} onChange={(e) => { const value = e.target.value; updateProfile((p) => { p.name = value }) }} /></label>
            <button type="button" onClick={createProfile}>{t('Create profile', 'Создать профиль')}</button>
            <p className="muted setting-hint">{t('Each profile keeps its own layout, theme and visible panels. Links can be reused across profiles.', 'В каждом профиле свои раскладка, тема и панели. Ссылки можно использовать в нескольких профилях.')}</p>
          </section>}

          {tab === 'search' && <section className="stack settings-section">
            <h3>{t('Search', 'Поиск')}</h3>
            <p className="muted">{t('Choose which local sources appear in search.', 'Выберите, какие локальные источники участвуют в поиске.')}</p>
            <Check label={t('Advanced search', 'Расширенный поиск')} value={pref.advancedSearch ?? false} set={(value) => update((d) => { d.preferences.advancedSearch = value })} />
            {sources.map((key, i) => <Check key={key} label={[t('Tiles', 'Плитки'), t('Chrome bookmarks', 'Закладки Chrome'), t('Notes', 'Заметки'), t('Birthdays', 'Дни рождения'), t('Holidays', 'Праздники'), t('Calendar events', 'События календаря')][i]} value={pref.sources[key]} set={(value) => update((d) => { d.preferences.sources[key] = value })} />)}
            {sources.map((key, i) => <Check key={'default-' + key} label={t('Default: ', 'По умолчанию: ') + [t('Tiles', 'Плитки'), t('Chrome bookmarks', 'Закладки Chrome'), t('Notes', 'Заметки'), t('Birthdays', 'Дни рождения'), t('Holidays', 'Праздники'), t('Calendar events', 'События календаря')][i]} value={pref.searchDefaults?.includes(key) ?? false} set={(value) => update((d) => { const next = new Set(d.preferences.searchDefaults ?? []); if (value) next.add(key); else next.delete(key); d.preferences.searchDefaults = [...next] })} />)}
            <Check label={t('Show search examples', 'Показывать примеры поиска')} value={pref.contextHints ?? true} set={(value) => update((d) => { d.preferences.contextHints = value })} />
            <label>{t('Search shortcut', 'Клавиша поиска')}<select aria-label={t('Search shortcut', 'Клавиша поиска')} value={pref.shortcut} onChange={(e) => { const value = e.target.value; update((d) => { d.preferences.shortcut = value }) }}>{['/', '?', 'F2', 'F4', 'F8'].map((key) => <option key={key}>{key}</option>)}</select></label>
            <label>{t('Favorite tile shortcut', 'Клавиши избранных плиток')}<select aria-label={t('Favorite tile shortcut', 'Клавиши избранных плиток')} value={pref.pinnedShortcut ?? 'off'} onChange={(e) => { const value = e.target.value as 'off' | 'alt' | 'shift'; update((d) => { d.preferences.pinnedShortcut = value }) }}><option value="off">{t('Off', 'Выключено')}</option><option value="alt">Alt + 1–9</option><option value="shift">Shift + 1–9</option></select></label>
            <details><summary>{t('Address bar search (td)', 'Поиск в адресной строке (td)')}</summary><p className="muted">{t('Tiles and Chrome bookmarks are enabled by default. Notes and cached events can be added here.', 'Плитки и закладки Chrome включены по умолчанию. Здесь можно добавить заметки и кэшированные события.')}</p>{(['tiles', 'bookmarks', 'notes', 'events'] as const).map((key, i) => <Check key={key} label={[t('Tiles', 'Плитки'), t('Chrome bookmarks', 'Закладки Chrome'), t('Notes', 'Заметки'), t('Cached calendar events', 'События из кэша')][i]} value={omniboxSources.includes(key)} set={(value) => update((d) => { d.preferences.omniboxSources = value ? [...new Set([...omniboxSources, key])] : omniboxSources.filter((item) => item !== key) })} />)}</details>
            <details><summary>{t('More options', 'Дополнительно')}</summary><Check label={t('Sync basic preferences through Chrome', 'Синхронизировать основные настройки через Chrome')} value={pref.sync} set={(value) => update((d) => { d.preferences.sync = value })} /></details>
          </section>}

          {tab === 'calendar' && <section className="stack settings-section"><button className="back-link" type="button" onClick={() => setTab('sidebar')}>← {t('Back to sidebar', 'Назад к боковой панели')}</button><CalendarSettings day={day} deck={working} data={data} update={update} fail={fail} /></section>}

          {tab === 'import' && <section className="stack settings-section">
            <h3>{t('Backup', 'Резервная копия')}</h3>
            <p>{t('Save your workspace as a ZIP or preview a Top Deck or TabDeck backup before replacing your current workspace.', 'Сохраните рабочее пространство в ZIP или просмотрите архив Top Deck или TabDeck перед восстановлением.')}</p>
            {backupLocked && <p className="muted">{t('Save or cancel your changes before opening a backup action.', 'Сохраните или отмените изменения перед работой с архивом.')}</p>}
            <div className="backup-actions">
              <button className="primary" disabled={backupLocked} onClick={() => openTransfer('export')}>{t('Export Top Deck', 'Экспорт Top Deck')}</button>
              <button disabled={backupLocked} onClick={() => openTransfer('restore')}>{t('Restore Top Deck', 'Восстановить Top Deck')}</button>
            </div>
          </section>}

          {tab === 'help' && <section className="stack settings-section"><h3>{t('Help', 'Помощь')}</h3><p>{t('Use the short tour to learn the workspace. You can restart it at any time.', 'Краткое обучение поможет освоиться. Его можно пройти повторно в любое время.')}</p><button className="primary" type="button" onClick={() => { preview(undefined); help() }}>{t('Start or repeat quick tour', 'Запустить или повторить обучение')}</button><h4>{t('Search examples', 'Примеры поиска')}</h4><p>{t('notes: interview · bookmarks: docker · calendar: tomorrow · profile:Work github · tag:devops linux · > new note', 'заметки: интервью · закладки: docker · календарь: завтра · профиль:Работа github · тег:devops linux · > новая заметка')}</p><h4>{t('Keyboard', 'Клавиатура')}</h4><p>Tab · Enter · ↑ / ↓ · Escape · {pref.shortcut}</p></section>}
          {tab === 'about' && <section className="stack settings-section">
            <h3>{t('About Top Deck', 'О Top Deck')}</h3>
            <p>{t('A local workspace for your Chrome new tab.', 'Локальное рабочее пространство для новой вкладки Chrome.')}</p>
            <p className="muted">{t('Version', 'Версия')} {globalThis.chrome?.runtime?.getManifest?.().version}</p>
          </section>}
        </div>
      </div>
      <footer className="settings-footer">
        {['layout', 'appearance', 'sidebar', 'search'].includes(tab) ? <button type="button" onClick={resetSection}>{t('Reset section', 'Сбросить раздел')}</button> : <span />}
        <span className="footer-spacer" />
        <button type="button" disabled={saving} onClick={closeWithoutSaving}>{t('Cancel', 'Отмена')}</button>
        <button type="button" className="primary" disabled={saving} onClick={() => void commit()}>{saving ? t('Saving…', 'Сохранение…') : t('Apply', 'Применить')}</button>
      </footer>
      {askLeave && <div className="settings-leave-shade" role="alertdialog" aria-modal="true" aria-labelledby="settings-leave-title"><div className="settings-leave-card"><h3 id="settings-leave-title">{t('Unsaved settings', 'Есть несохранённые настройки')}</h3><p>{t('Save your changes, discard them, or continue editing.', 'Сохранить изменения, отменить их или продолжить настройку.')}</p><div className="settings-leave-actions"><button type="button" className="primary" onClick={() => void commit()}>{t('Save', 'Сохранить')}</button><button type="button" className="danger" onClick={closeWithoutSaving}>{t('Discard changes', 'Отменить правки')}</button><button type="button" onClick={() => setAskLeave(false)}>{t('Continue editing', 'Продолжить настройку')}</button></div></div></div>}
    </Modal>
  )
}

export const panelName = (id: (typeof panels)[number], t: ReturnType<typeof useText>) => ({
  bookmarks: t('Bookmarks', 'Закладки'), calendar: t('Calendar', 'Календарь'), notes: t('Notes', 'Заметки'),
})[id]
