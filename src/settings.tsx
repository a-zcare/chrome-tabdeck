import { useState } from 'react'
import { panels, sources, type Deck, type Profile } from './model'
import { Check, Modal, Options, useText } from './ui'
import { CalendarSettings } from './calendar-ui'
import type { readCalendar } from './calendar'
export const themeColors: Record<string, [string, string, string]> = {
  dark: ['#101622', '#edf3ff', '#a4f0ce'],
  light: ['#e9eff7', '#14223a', '#16664e'],
  neon: ['#160d27', '#faf0ff', '#75ffdd'],
  graphite: ['#202124', '#eeeeee', '#b5c6dc'],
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
}: {
  deck: Deck
  profile: Profile
  close: () => void
  update: (fn: (d: Deck) => void) => void
  updateProfile: (fn: (p: Profile) => void) => void
  data: Awaited<ReturnType<typeof readCalendar>>
  day: string
  fail: (e: unknown) => void
}) {
  const t = useText()
  const pref = deck.preferences
  const [tab, setTab] = useState('appearance')
  const [zone, setZone] = useState(pref.zone)
  return (
    <Modal title={t('Settings', 'Настройки')} close={close}>
      <nav className="button-row">
        {[
          ['appearance', t('Appearance', 'Оформление')],
          ['panels', t('Panels', 'Панели')],
          ['search', t('Search & clock', 'Поиск и часы')],
          ['calendar', t('Calendar', 'Календарь')],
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
          <Options
            label={t('Wide layout', 'Широкая раскладка')}
            value={profile.layout}
            items={['grid', 'list', 'free']}
            set={(v) =>
              updateProfile((p) => {
                p.layout = v
              })
            }
          />
          <Options
            label={t('Compact layout', 'Компактная раскладка')}
            value={profile.compact}
            items={['grid', 'list']}
            set={(v) =>
              updateProfile((p) => {
                p.compact = v
              })
            }
          />
        </section>
      )}
      {tab === 'panels' && (
        <section className="stack">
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
