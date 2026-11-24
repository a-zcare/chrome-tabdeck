import { useEffect, useState, type CSSProperties } from 'react'
import { panels, sources, type Deck, type Profile } from './model'
import { Check, Modal, Options, useText } from './ui'
import { CalendarSettings } from './calendar-ui'
import type { readCalendar } from './calendar'
export const themeColors: Record<string, [string, string, string]> = {
  dark: ['#101622', '#edf3ff', '#a4f0ce'],
  light: ['#e9eff7', '#14223a', '#16664e'],
  neon: ['#160d27', '#faf0ff', '#75ffdd'],
  graphite: ['#202124', '#eeeeee', '#b5c6dc'],
  midnight: ['#111827', '#e5eaf4', '#8bb8ff'],
  paper: ['#f2ead8', '#382b1f', '#71511c'],
}
export function Settings({
  deck,
  profile,
  close,
  update,
  updateProfile,
  data,
  day,
  fail,
  help,
  initialTab,
  transfer,
}: {
  deck: Deck
  profile: Profile
  close: () => void
  update: (fn: (d: Deck) => void) => void
  updateProfile: (fn: (p: Profile) => void) => void
  data: Awaited<ReturnType<typeof readCalendar>>
  day: string
  fail: (e: unknown) => void
  help: () => void
  initialTab?: string
  transfer: () => void
}) {
  const t = useText()
  const pref = deck.preferences
  const [tab, setTab] = useState(initialTab ?? 'appearance')
  const [zone, setZone] = useState(pref.zone)
  const [omniboxSources, setOmniboxSources] = useState<string[]>(['tiles','bookmarks'])
  useEffect(() => { if (globalThis.chrome?.storage?.local) void globalThis.chrome.storage.local.get('omniboxSources').then((value) => { if (Array.isArray(value.omniboxSources)) setOmniboxSources(value.omniboxSources) }) }, [])
  return (
    <Modal title={t('Settings', 'Настройки')} close={close} className="settings-modal settings-drawer">
      <div className="settings-body"><nav className="settings-nav">
        {[
          ['appearance', t('Appearance', 'Оформление')],
          ['panels', t('Layout & panels', 'Раскладка и панели')],
          ['search', t('Search & clock', 'Поиск и часы')],
          ['calendar', t('Calendar', 'Календарь')],
          ['help', t('Help', 'Помощь')],
          ['transfer', t('Import & backup', 'Импорт и копии')],
          ['about', t('About extension', 'О расширении')],
        ].map(([key, label]) => (
          <button
            key={key}
            aria-pressed={tab === key}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </nav>
      <div className="settings-content">
      {tab === 'appearance' && (
        <section className="form-grid">
          <Options
            label={t('Language', 'Язык')}
            value={pref.language}
            items={['en', 'ru']}
            set={(v) =>
              update((d) => {
                d.preferences.language = v
              })
            }
          />
          <div className="theme-swatches" role="group" aria-label={t('Theme previews','Предпросмотр тем')}>
            {(['graphite','neon','midnight','paper','light','dark','system'] as const).map((mode)=><button type="button" key={mode} aria-pressed={profile.theme.mode===mode} onClick={()=>updateProfile((p)=>{p.theme.mode=mode})} title={mode}><span style={{background:themeColors[mode==='system'?'graphite':mode][0]}}/><span style={{background:themeColors[mode==='system'?'graphite':mode][2]}}/><small>{mode}</small></button>)}
          </div>
          <details className="settings-details">
            <summary>{t('Custom colors and surface', 'Свои цвета и оформление')}</summary>
            <div className="form-grid">
          <Options
            label={t('Theme', 'Тема')}
            value={profile.theme.mode}
            items={[
              'dark',
              'light',
              'system',
              'custom',
              'neon',
              'graphite',
              'midnight',
              'paper',
            ]}
            set={(v) =>
              updateProfile((p) => {
                p.theme.mode = v
              })
            }
          />
          {profile.theme.mode === 'custom' &&
            (['bg', 'ink', 'accent'] as const).map((key, i) => (
              <label key={key}>
                {
                  [
                    t('Background', 'Фон'),
                    t('Text', 'Текст'),
                    t('Accent', 'Акцент'),
                  ][i]
                }
                <input
                  type="color"
                  value={profile.theme[key]}
                  onChange={(e) => {
                    const color = e.target.value
                    updateProfile((p) => {
                      p.theme[key] = color
                    })
                  }}
                />
              </label>
            ))}
          <label>
            {t('Theme border', 'Рамка темы')}
            <input
              type="color"
              value={profile.theme.surface?.border ?? '#41506a'}
              onChange={(e) => {
                const border = e.target.value
                updateProfile((p) => {
                  p.theme.surface = { ...p.theme.surface, border }
                })
              }}
            />
          </label>
          {(['opacity', 'padding'] as const).map((key, index) => (
            <label key={key}>
              {index
                ? t('Theme padding', 'Отступ темы')
                : t('Panel opacity', 'Прозрачность панелей')}
              <input
                type="range"
                min={index ? 0 : 10}
                max={index ? 32 : 100}
                value={profile.theme.surface?.[key] ?? (index ? 14 : 100)}
                onChange={(e) => {
                  const value = +e.target.value
                  updateProfile((p) => {
                    p.theme.surface = { ...p.theme.surface, [key]: value }
                  })
                }}
              />
            </label>
          ))}
          <Check
            label={t('Theme shadows', 'Тени темы')}
            value={profile.theme.surface?.shadow ?? false}
            set={(shadow) =>
              updateProfile((p) => {
                p.theme.surface = { ...p.theme.surface, shadow }
              })
            }
          />
            </div>
          </details>
        </section>
      )}
      {tab === 'panels' && (
        <section className="stack">
          <article className="card stack">
            <h2>{t('Tile size and columns', 'Размер плиток и колонки')}</h2>
          <Options
            label={t('Wide layout', 'Широкая раскладка')}
            value={profile.layout}
            items={['compact', 'grid', 'list', 'free']}
            set={(v) =>
              updateProfile((p) => {
                p.layout = v
              })
            }
          />
          <Options
            label={t('Compact layout', 'Компактная раскладка')}
            value={profile.compact}
            items={['compact', 'grid', 'list']}
            set={(v) =>
              updateProfile((p) => {
                p.compact = v
              })
            }
          />
            <Options label={t('Tile size','Размер плиток')} value={profile.tileSizing.size} items={['small','medium','large','custom']} set={(size)=>updateProfile((p)=>{p.tileSizing.size=size})}/>
            {profile.tileSizing.size==='custom'&&<div className="form-grid">{(['width','height'] as const).map((key)=><label key={key}>{key==='width'?t('Tile width','Ширина плитки'):t('Tile height','Высота плитки')}<input type="number" min="48" max="280" value={profile.tileSizing[key]} onChange={(e)=>{const value=Math.max(48,Math.min(280,+e.target.value||48));updateProfile((p)=>{p.tileSizing[key]=value})}}/></label>)}<label>{t('Tile spacing','Отступы плиток')}<input type="number" min="0" max="32" value={profile.tileSizing.gap} onChange={(e)=>{const value=Math.max(0,Math.min(32,+e.target.value||0));updateProfile((p)=>{p.tileSizing.gap=value})}}/></label></div>}
            <label>{t('Columns','Колонки')}<select aria-label={t('Columns','Колонки')} value={profile.tileSizing.columns} onChange={(e)=>{const value=e.target.value;updateProfile((p)=>{p.tileSizing.columns=value==='auto'?'auto':Math.max(1,Math.min(12,+value))})}}><option value="auto">{t('Auto','Авто')}</option>{Array.from({length:12},(_,i)=><option key={i+1} value={i+1}>{i+1}</option>)}</select></label>
            <div className="tile-sizing-preview" aria-label={t('Live tile preview','Предпросмотр плиток')} style={{'--td-tile-width':(profile.tileSizing.size==='custom'?profile.tileSizing.width:profile.tileSizing.size==='small'?72:profile.tileSizing.size==='medium'?96:136)+'px','--td-tile-height':(profile.tileSizing.size==='custom'?profile.tileSizing.height:profile.tileSizing.size==='small'?82:profile.tileSizing.size==='medium'?108:148)+'px','--td-tile-gap':profile.tileSizing.gap+'px'} as CSSProperties}><span/><span/><span/></div>
            <Check label={t('Show groups','Показывать группы')} value={profile.showGroups} set={(v)=>updateProfile((p)=>{p.showGroups=v})}/>
            <Check label={t('Show clock and date','Показывать часы и дату')} value={profile.showClock} set={(v)=>updateProfile((p)=>{p.showClock=v})}/>
            <Check label={t('Show right panels','Показывать правую панель')} value={profile.showPanels} set={(v)=>updateProfile((p)=>{p.showPanels=v})}/>
            <Check label={t('Show profile switcher','Показывать быстрый выбор профиля')} value={profile.showProfileSwitcher} set={(v)=>updateProfile((p)=>{p.showProfileSwitcher=v})}/>
          </article>
          <Check label={t('Calendar below Chrome bookmarks','Календарь под закладками')} value={profile.calendarUnderBookmarks} set={(v)=>updateProfile((p)=>{p.calendarUnderBookmarks=v})}/>
          {profile.panels.map((p, i) => (
            <article key={p.id} className="card form-grid">
              <Check
                label={panelName(p.id, t)}
                value={p.visible}
                set={(v) =>
                  updateProfile((x) => {
                    x.panels[i].visible = v
                  })
                }
              />
              <Options
                label={t('Placement', 'Положение')}
                value={p.side}
                items={['left', 'right', 'top', 'bottom', 'overlay']}
                set={(v) =>
                  updateProfile((x) => {
                    x.panels[i].side = v
                  })
                }
              />
              <label>
                {t('Size', 'Размер')}
                <input
                  type="range"
                  min="180"
                  max="900"
                  value={p.size}
                  onChange={(e) => {
                    const size = +e.target.value
                    updateProfile((x) => {
                      x.panels[i].size = size
                    })
                  }}
                />
              </label>
              <div className="button-row">
                {[-1, 1].map((dir) => (
                  <button
                    key={dir}
                    disabled={i + dir < 0 || i + dir >= panels.length}
                    aria-label={
                      dir < 0
                        ? t('Move earlier', 'Сдвинуть назад')
                        : t('Move later', 'Сдвинуть вперёд')
                    }
                    onClick={() =>
                      updateProfile((x) => {
                        ;[x.panels[i], x.panels[i + dir]] = [
                          x.panels[i + dir],
                          x.panels[i],
                        ]
                      })
                    }
                  >
                    {dir < 0 ? '↑' : '↓'}
                  </button>
                ))}
              </div>
            </article>
          ))}
        </section>
      )}
      {tab === 'search' && (
        <section className="stack">
          <form
            className="button-row"
            onSubmit={(e) => {
              e.preventDefault()
              try {
                new Intl.DateTimeFormat('en', { timeZone: zone })
                update((d) => {
                  d.preferences.zone = zone
                })
              } catch {
                fail(
                  t('Invalid IANA time zone', 'Некорректный часовой пояс IANA'),
                )
              }
            }}
          >
            <label>
              {t('Time zone', 'Часовой пояс')}
              <input
                required
                value={zone}
                onChange={(e) => setZone(e.target.value)}
              />
            </label>
            <button>{t('Set time zone', 'Сохранить часовой пояс')}</button>
          </form>
          <Check
            label={t('24-hour clock', '24-часовой формат')}
            value={pref.hour24}
            set={(v) =>
              update((d) => {
                d.preferences.hour24 = v
              })
            }
          />
          <Check
            label={t('Start week on Monday', 'Начинать неделю с понедельника')}
            value={pref.monday}
            set={(v) =>
              update((d) => {
                d.preferences.monday = v
              })
            }
          />
          {(['time', 'date', 'month', 'weekday'] as const).map((key, i) => (
            <Check
              key={key}
              label={
                [
                  t('Clock', 'Часы'),
                  t('Day of month', 'Число месяца'),
                  t('Month', 'Месяц'),
                  t('Weekday', 'День недели'),
                ][i]
              }
              value={pref.clock[key]}
              set={(v) =>
                update((d) => {
                  d.preferences.clock[key] = v
                })
              }
            />
          ))}
          <Options
            label={t('Favorite tile shortcut', 'Клавиши избранных плиток')}
            value={pref.pinnedShortcut ?? 'off'}
            items={['off', 'alt', 'shift']}
            set={(value) =>
              update((d) => {
                d.preferences.pinnedShortcut = value
              })
            }
          />
          <label>
            {t('Search shortcut', 'Клавиша поиска')}
            <select
              value={pref.shortcut}
              onChange={(e) => {
                const key = e.target.value
                update((d) => {
                  d.preferences.shortcut = key
                })
              }}
            >
              {['/', '?', 'F2', 'F4', 'F8'].map((key) => (
                <option key={key}>{key}</option>
              ))}
            </select>
          </label>
          <h3>{t('Search sources', 'Источники поиска')}</h3>
          <p className="muted">{t('Default search area; leave all unchecked for all enabled sources.','Область поиска по умолчанию. Если ничего не выбрано, ищутся все включённые источники.')}</p>
          {sources.map((key,i)=><Check key={'default-'+key} value={pref.searchDefaults?.includes(key)??false} label={t('Default: '+['Tiles','Chrome bookmarks','Notes','Birthdays','Holidays','Events'][i],'По умолчанию: '+['Плитки','Закладки Chrome','Заметки','Дни рождения','Праздники','События'][i])} set={(v)=>update((d)=>{const next=new Set(d.preferences.searchDefaults??[]);if(v)next.add(key);else next.delete(key);d.preferences.searchDefaults=[...next]})}/>)}
          <Check label={t('Show contextual search examples','Показывать подсказки в поиске')} value={pref.contextHints??true} set={(v)=>update((d)=>{d.preferences.contextHints=v})}/>
          <h3>td · {t('Address bar search','Поиск в адресной строке')}</h3>
          <p className="muted">{t('Tiles and Chrome bookmarks are enabled by default. Notes and cached events can be added here.','Плитки и закладки Chrome включены по умолчанию. Здесь можно добавить заметки и кэшированные события.')}</p>
          {(['tiles','bookmarks','notes','events'] as const).map((key)=>{const labels:Record<string,[string,string]>={tiles:['Tiles','Плитки'],bookmarks:['Chrome bookmarks','Закладки Chrome'],notes:['Notes','Заметки'],events:['Cached events','События из кэша']};return <Check key={'omnibox-'+key} label={t(...labels[key])} value={omniboxSources.includes(key)} set={(v)=>{const next=new Set(omniboxSources);if(v)next.add(key);else next.delete(key);setOmniboxSources([...next]);if(globalThis.chrome?.storage?.local)void globalThis.chrome.storage.local.set({omniboxSources:[...next]})}}/>})}
          {sources.map((key, i) => (
            <Check
              key={key}
              value={pref.sources[key]}
              label={
                [
                  t('Tiles', 'Плитки'),
                  t('Chrome bookmarks', 'Закладки Chrome'),
                  t('Notes', 'Заметки'),
                  t('Birthdays', 'Дни рождения'),
                  t('Holidays', 'Праздники'),
                  t('Events', 'События'),
                ][i]
              }
              set={(v) =>
                update((d) => {
                  d.preferences.sources[key] = v
                })
              }
            />
          ))}
          <Check
            label={t(
              'Sync basic preferences through Chrome',
              'Синхронизировать основные настройки через Chrome',
            )}
            value={pref.sync}
            set={(v) =>
              update((d) => {
                d.preferences.sync = v
              })
            }
          />
        </section>
      )}
      {tab === 'calendar' && (
        <CalendarSettings
          day={day}
          deck={deck}
          data={data}
          update={update}
          fail={fail}
        />
      )}
      {tab === 'help' && <section className="stack">
        <p>{t('Quick tour, search examples, keyboard controls, import and recovery instructions.','Краткое обучение, примеры поиска, клавиши, инструкции по импорту и восстановлению.')}</p>
        <button className="primary" onClick={help}>{t('Start or repeat quick tour','Запустить или повторить обучение')}</button>
        <h3>{t('Search examples','Примеры поиска')}</h3><p>заметки: интервью · закладки: docker · календарь: завтра · профиль:Работа github · тег:devops linux · &gt; новая заметка</p>
        <h3>{t('Keyboard','Клавиатура')}</h3><p>↑ / ↓ · Enter · Escape · {pref.shortcut}</p>
        <p>{t('Import opens from the Transfer button. Preview rows and duplicate decisions before applying. Backups include local pictures; restore from Settings → Backup.','Импорт откройте кнопкой переноса. До применения проверьте предпросмотр и правила дубликатов. Резервная копия включает локальные картинки; восстановление доступно в Настройки → Резервная копия.')}</p>
      </section>}
      {tab === 'transfer' && <section className="stack"><h2>{t('Import & backup','Импорт и копии')}</h2><p>{t('Preview an import or create and restore a full local archive.','Просмотрите импорт или создайте и восстановите полный локальный архив.')}</p><button className="primary" onClick={transfer}>{t('Open import & backup','Открыть импорт и копии')}</button></section>}
      {tab === 'about' && <section className="stack"><h2>Top Deck</h2><p>{t('Compact personal workspace for Chrome new tabs. Local-first, no account required.','Компактное рабочее пространство для новых вкладок Chrome. Локальная работа без обязательной регистрации.')}</p><dl><dt>Manifest</dt><dd>V3</dd><dt>{t('Default time zone','Часовой пояс по умолчанию')}</dt><dd>Europe/Riga</dd></dl></section>}
      </div></div>
    </Modal>
  )
}
export const panelName = (
  id: (typeof panels)[number],
  t: ReturnType<typeof useText>,
) =>
  ({
    bookmarks: t('Bookmarks', 'Закладки'),
    calendar: t('Calendar', 'Календарь'),
    notes: t('Notes', 'Заметки'),
  })[id]
