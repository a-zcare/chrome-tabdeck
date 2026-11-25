import { useState } from 'react'
import { LocalCalendarActions } from './calendar-local-ui'
import {
  calendarEntries,
  connectGoogle,
  GoogleCalendarError,
  disconnectGoogle,
  readCalendar,
  refreshGoogle,
  refreshHolidays,
  updateGoogle,
  overlaps,
  type Entry,
} from './calendar'
import { difference, plus, validRange, viewRange, type Range } from './dates'
import { id, type Deck, type Birthday } from './model'
import { Check, Options, useText } from './ui'
type Data = Awaited<ReturnType<typeof readCalendar>>
type Update = (fn: (d: Deck) => void) => void
function googleMessage(error: unknown, t: ReturnType<typeof useText>) {
  if (!(error instanceof GoogleCalendarError)) return t('Google Calendar is unavailable. Try again.', 'Google Календарь недоступен. Повторите попытку.')
  switch (error.stage) {
    case 'configuration': return t('Configure the OAuth client in the release manifest first.', 'Сначала настройте OAuth-клиент в манифесте сборки.')
    case 'permission': return t('Grant Chrome access to Google Calendar and reconnect.', 'Разрешите Chrome доступ к Google Календарю и подключитесь снова.')
    case 'account': return t('Could not authorize a Google account. Sign in to Chrome and try again.', 'Не удалось авторизовать аккаунт Google. Войдите в Chrome и повторите попытку.')
    case 'token': return t('Google authorization expired or was revoked. Reconnect your account.', 'Авторизация Google истекла или была отозвана. Подключите аккаунт снова.')
    case 'calendars':
    case 'events': {
      const action = error.stage === 'calendars' ? t('Could not load the calendar list.', 'Не удалось загрузить список календарей.')
        : t('Could not load events. Cached events remain available.', 'Не удалось загрузить события. События из кэша доступны.')
      return error.status ? action + ' HTTP ' + error.status : action
    }
  }
}

export function Agenda({ entries, deck }: { entries: Entry[]; deck: Deck }) {
  const t = useText()
  const fmt = new Intl.DateTimeFormat(deck.preferences.language, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: !deck.preferences.hour24,
    timeZone: deck.preferences.zone,
  })
  return entries.length ? (
    <ul className="agenda">
      {entries.map((e) => (
        <li
          key={e.id}
          style={{ '--event-color': e.color } as React.CSSProperties}
        >
          <div>
            {e.url ? (
              <a href={e.url} target="_blank" rel="noreferrer">
                {e.title}
              </a>
            ) : (
              e.title
            )}
          </div>
          <small>
            {e.startTime
              ? fmt.format(new Date(e.startTime))
              : t('All day', 'Весь день')}{' '}
            · {e.date}
            {e.end && e.end !== e.date ? ' → ' + e.end : ''} · {e.source}
            {e.country ? ' · ' + e.country : ''}
            {e.originalDate
              ? ' · ' +
                t('Original date', 'Дата праздника') +
                ' ' +
                e.originalDate
              : ''}
          </small>
        </li>
      ))}
    </ul>
  ) : (
    <p className="muted">{t('Nothing scheduled', 'В расписании пусто')}</p>
  )
}
export function Today({
  day,
  deck,
  data,
  open,
}: {
  day: string
  deck: Deck
  data: Data
  open: () => void
}) {
  const t = useText()
  const entries = calendarEntries(deck, data, { from: day, to: day }).filter(
    (e) => deck.preferences.today[e.type],
  )
  return (
    <>
      <p className="date-chip">
        {day} · {deck.preferences.zone}
      </p>
      <Agenda entries={entries} deck={deck} />
      <button onClick={open}>
        {t('Open calendar', 'Открыть календарь')} ↗
      </button>
    </>
  )
}
export function CalendarView({
  day,
  initial,
  forceDay,
  deck,
  data,
  update,
}: {
  day: string
  initial?: string
  forceDay?: boolean
  deck: Deck
  data: Data
  update: Update
}) {
  const t = useText()
  const [date, setDate] = useState(
    initial && validRange({ from: initial, to: initial }) ? initial : day,
  )
  const [view, setView] = useState(forceDay ? 'day' : deck.preferences.view)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<{ message: string; reconnect: boolean }>()
  const range = viewRange(date, view, deck.preferences.monday)
  const entries = calendarEntries(deck, data, range)
  const calendarStart =
    view === 'month'
      ? viewRange(range.from, 'week', deck.preferences.monday).from
      : range.from
  const calendarEnd =
    view === 'month'
      ? viewRange(range.to, 'week', deck.preferences.monday).to
      : range.to
  const weekLabel = (i: number) =>
    new Intl.DateTimeFormat(deck.preferences.language, {
      weekday: 'short',
      timeZone: 'UTC',
    }).format(new Date(plus(calendarStart, i) + 'T12:00:00Z'))
  const cache =
    data.google.zone === deck.preferences.zone
      ? data.google.coverage
      : undefined
  const refresh = async (reconnect = false) => {
    setWorking(true)
    setError(undefined)
    try {
      if (reconnect) await connectGoogle()
      await refreshGoogle(range, deck.preferences.zone)
    } catch (e) {
      setError({
        message: googleMessage(e, t),
        reconnect: Boolean(globalThis.chrome?.runtime?.getManifest?.().oauth2),
      })
    } finally {
      setWorking(false)
    }
  }
  const move = (sign: number) =>
    setDate(plus(sign < 0 ? range.from : range.to, sign))
  const period = new Intl.DateTimeFormat(deck.preferences.language, {
    ...(view === 'month' ? { month: 'long', year: 'numeric' } : { dateStyle: 'medium' }),
    timeZone: 'UTC',
  })
  const heading = view === 'week'
    ? period.formatRange(new Date(range.from + 'T12:00Z'), new Date(range.to + 'T12:00Z'))
    : period.format(new Date(date + 'T12:00Z'))
  return (
    <section className="calendar-workspace stack">
      <header className="calendar-heading">
        <h3>{heading}</h3><span>{deck.preferences.zone}</span>
      </header>
      <div className="button-row calendar-nav">
        <button
          aria-label={t('Previous period', 'Предыдущий период')}
          onClick={() => move(-1)}
        >
          ←
        </button>
        <button onClick={() => setDate(day)}>{t('Today', 'Сегодня')}</button>
        <button
          aria-label={t('Next period', 'Следующий период')}
          onClick={() => move(1)}
        >
          →
        </button>
        <input
          aria-label={t('Calendar date', 'Дата календаря')}
          type="date"
          value={date}
          onChange={(e) => {
            if (validRange({ from: e.target.value, to: e.target.value })) setDate(e.target.value)
          }}
        />
        <Options
          label={t('View', 'Вид')}
          value={view}
          items={['day', 'week', 'month']}
          set={setView}
        />
        {!!data.google.selected.length && (
          <button disabled={working} onClick={() => void refresh()}>
            {t('Refresh Google', 'Обновить Google')}
          </button>
        )}
      </div>
      {error && <div className="notice calendar-error" role="alert">
        <span>{error.message}</span>
        {error.reconnect && <button disabled={working} onClick={() => void refresh(true)}>{t('Reconnect Google', 'Подключить Google снова')}</button>}
      </div>}
      {cache && <p className="muted">{t('Cached Google coverage', 'Кэш Google')} · {cache.from} → {cache.to}</p>}
      <LocalCalendarActions date={date} deck={deck} update={update} />
      {view === 'day' ? (
        <Agenda deck={deck} entries={entries} />
      ) : (
        <div className={'calendar-grid ' + view}>
          {Array.from({ length: 7 }, (_, i) => (
            <span className="weekday muted" key={'weekday-' + i}>
              {weekLabel(i)}
            </span>
          ))}
          {Array.from(
            { length: difference(calendarStart, calendarEnd) + 1 },
            (_, i) => {
              const date = plus(calendarStart, i)
              if (date < range.from || date > range.to)
                return (
                  <article
                    className="outside-month"
                    key={date}
                    aria-hidden="true"
                  />
                )
              const events = entries.filter((entry) => overlaps(entry, { from: date, to: date }))
              return (
                <article key={date} data-selected={date === day}>
                  <button
                    aria-current={date === day ? 'date' : undefined}
                    aria-label={period.format(new Date(date + 'T12:00Z')) + ' · ' + date + ' · ' + t('Events', 'События') + ' ' + events.length}
                    onClick={() => {
                      setDate(date)
                      setView('day')
                    }}
                  >
                    {Number(date.slice(-2))}
                  </button>
                  {events.length > 0 && <span className="compact-calendar-marker" aria-hidden="true">{events.length}</span>}
                  {events.map((e) => (
                    <div key={e.id} className="calendar-cell-entry">
                      {e.url ? (
                        <a href={e.url} target="_blank" rel="noreferrer">{e.title}</a>
                      ) : e.title}
                    </div>
                  ))}
                </article>
              )
            },
          )}
        </div>
      )}
    </section>
  )
}
export function CalendarSettings({
  day,
  deck,
  data,
  update,
  fail,
}: {
  day: string
  deck: Deck
  data: Data
  update: Update
  fail: (e: unknown) => void
}) {
  const t = useText()
  const [country, setCountry] = useState('')
  const [range, setRange] = useState<Range>({
    from: day.slice(0, 4) + '-01-01',
    to: day.slice(0, 4) + '-12-31',
  })
  const [busy, setBusy] = useState(false)
  const [googleError, setGoogleError] = useState<string>()
  const [googleWorking, setGoogleWorking] = useState(false)
  const run = async (fn: () => Promise<unknown>, google = false) => {
    if (google) { setGoogleError(undefined); setGoogleWorking(true) }
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      if (google) setGoogleError(googleMessage(e, t))
      else fail(e)
    } finally {
      setBusy(false)
      if (google) setGoogleWorking(false)
    }
  }
  const regions = [
    ...new Set(
      Object.values(data.holidays).flatMap((c) =>
        c.entries.flatMap((e) => e.regions ?? []),
      ),
    ),
  ]
  const categories = [
    ...new Set(
      [
        ...Object.values(data.holidays).flatMap((c) => c.entries),
        ...data.ics,
      ].flatMap((e) => e.categories ?? []),
    ),
  ]
  const newBirthday = (): Birthday => ({
    id: id(),
    name: '',
    month: 1,
    day: 1,
    own: false,
    remind: false,
  })
  const [b, setBirthday] = useState(newBirthday)
  const [count, setCount] = useState({ title: '', date: day, color: '#a4f0ce' })
  const toggle = (values: string[], key: string, on: boolean) =>
    on ? [...new Set([...values, key])] : values.filter((v) => v !== key)
  const pref = deck.preferences
  return (
    <div className="stack">
      <h3>Google Calendar</h3>
      <p role="status">{googleWorking ? t('Working with Google Calendar…', 'Обращение к Google Календарю…')
        : data.google.calendars.length ? t('Connected', 'Подключён')
        : globalThis.chrome?.runtime?.getManifest?.().oauth2 ? t('Not connected', 'Не подключён')
        : t('This build requires a Google OAuth client to connect.', 'Для подключения в этой сборке нужен клиент Google OAuth.')}</p>
      <div className="button-row">
        <button disabled={busy} onClick={() => void run(connectGoogle, true)}>
          {data.google.calendars.length || googleError ? t('Reconnect Google', 'Подключить Google снова') : t('Connect Google', 'Подключить Google')}
        </button>
        {!!data.google.calendars.length && (
          <button disabled={busy} onClick={() => void run(disconnectGoogle, true)}>
            {t('Disconnect and clear cache', 'Отключить и очистить кэш')}
          </button>
        )}
        {!!data.google.selected.length && (
          <button
            disabled={busy}
            onClick={() =>
              void run(() =>
                refreshGoogle({ from: day, to: plus(day, 35) }, pref.zone), true,
              )
            }
          >
            {t('Refresh next 36 days', 'Обновить ближайшие 36 дней')}
          </button>
        )}
      </div>
      {googleError && <p role="alert">{t('Google Calendar error', 'Ошибка Google Календаря')} · {googleError}</p>}
      {data.google.calendars.map((c) => (
        <div className="button-row" key={c.id}>
          <Check
            label={c.summary}
            value={data.google.selected.includes(c.id)}
            set={(v) =>
              void run(() =>
                updateGoogle((g) => ({
                  ...g,
                  selected: toggle(g.selected, c.id, v),
                })),
              )
            }
          />
          <Check
            label={t('Holiday calendar', 'Календарь праздников')}
            value={data.google.holidayIds.includes(c.id)}
            set={(v) =>
              void run(() =>
                updateGoogle((g) => ({
                  ...g,
                  holidayIds: toggle(g.holidayIds, c.id, v),
                })),
              )
            }
          />
          <input
            type="color"
            aria-label={c.summary}
            value={data.google.colors[c.id] ?? c.backgroundColor ?? '#a4f0ce'}
            onChange={(e) => {
              const color = e.target.value
              void run(() =>
                updateGoogle((g) => ({
                  ...g,
                  colors: { ...g.colors, [c.id]: color },
                })),
              )
            }}
          />
        </div>
      ))}
      <Options
        label={t('Default view', 'Вид по умолчанию')}
        value={pref.view}
        items={['day', 'week', 'month']}
        set={(view) =>
          update((d) => {
            d.preferences.view = view
          })
        }
      />
      <Check
        label={t(
          'Open calendar in a new tab',
          'Открывать календарь в новой вкладке',
        )}
        value={pref.calendarTab}
        set={(v) =>
          update((d) => {
            d.preferences.calendarTab = v
          })
        }
      />
      {(['events', 'holidays', 'birthdays'] as const).map((key, i) => (
        <Check
          key={key}
          label={
            [
              t('Today: events', 'Сегодня: события'),
              t('Today: holidays', 'Сегодня: праздники'),
              t('Today: birthdays', 'Сегодня: дни рождения'),
            ][i]
          }
          value={pref.today[key]}
          set={(v) =>
            update((d) => {
              d.preferences.today[key] = v
            })
          }
        />
      ))}
      <h3>{t('Holidays', 'Праздники')}</h3>
      <form
        className="button-row"
        onSubmit={(e) => {
          e.preventDefault()
          if (!deck.countries.some((c) => c.code === country))
            update((d) => {
              d.countries.push({ code: country, color: '#88b8fd' })
            })
          setCountry('')
        }}
      >
        <label>
          {t('Two-letter country code', 'Двухбуквенный код страны')}
          <input
            required
            pattern="[A-Z]{2}"
            placeholder="LV"
            value={country}
            maxLength={2}
            onChange={(e) => setCountry(e.target.value.toUpperCase())}
          />
        </label>
        <button>{t('Add country', 'Добавить страну')}</button>
      </form>
      {deck.countries.map((c) => (
        <div className="item-row" key={c.code}>
          <span>{c.code}</span>
          <input
            type="color"
            aria-label={c.code}
            value={c.color}
            onChange={(e) => {
              const color = e.target.value
              update((d) => {
                const target = d.countries.find((x) => x.code === c.code)
                if (target) target.color = color
              })
            }}
          />
          <button
            onClick={() =>
              update((d) => {
                d.countries = d.countries.filter((x) => x.code !== c.code)
              })
            }
          >
            {t('Remove', 'Убрать')}
          </button>
        </div>
      ))}
      <div className="button-row">
        <label>
          {t('From', 'С')}
          <input
            type="date"
            value={range.from}
            onChange={(e) => setRange({ ...range, from: e.target.value })}
          />
        </label>
        <label>
          {t('Through', 'По')}
          <input
            type="date"
            value={range.to}
            onChange={(e) => setRange({ ...range, to: e.target.value })}
          />
        </label>
        <button
          disabled={busy}
          onClick={() => void run(() => refreshHolidays(deck.countries, range))}
        >
          {t('Fetch Nager.Date', 'Загрузить из Nager.Date')}
        </button>
      </div>
      <p className="muted">
        {t('Cached country and year coverage', 'Страны и годы в офлайн-кэше')}:{' '}
        {Object.keys(data.holidays).sort().join(', ') || '—'}
      </p>
      {categories.map((key) => (
        <Check
          label={key}
          key={key}
          value={deck.holidayTypes.includes(key)}
          set={(v) =>
            update((d) => {
              d.holidayTypes = toggle(d.holidayTypes, key, v)
            })
          }
        />
      ))}
      {regions.map((key) => (
        <Check
          label={key}
          key={key}
          value={deck.regions.includes(key)}
          set={(v) =>
            update((d) => {
              d.regions = toggle(d.regions, key, v)
            })
          }
        />
      ))}
      <h3>{t('Birthdays', 'Дни рождения')}</h3>
      {deck.birthdays.map((x) => (
        <div key={x.id} className="item-row">
          <button onClick={() => setBirthday(x)}>
            {x.name} · {x.day}/{x.month}
          </button>
          <button
            onClick={() =>
              update((d) => {
                d.birthdays = d.birthdays.filter((v) => v.id !== x.id)
              })
            }
          >
            {t('Remove', 'Убрать')}
          </button>
        </div>
      ))}
      <form
        className="form-grid"
        onSubmit={(e) => {
          e.preventDefault()
          update((d) => {
            d.birthdays = [...d.birthdays.filter((v) => v.id !== b.id), b]
          })
          setBirthday(newBirthday())
        }}
      >
        <label>
          {t('Name', 'Имя')}
          <input
            required
            value={b.name}
            onChange={(e) => setBirthday({ ...b, name: e.target.value })}
          />
        </label>
        {(['day', 'month', 'year'] as const).map((k, i) => (
          <label key={k}>
            {
              [
                t('Day', 'День'),
                t('Month', 'Месяц'),
                t('Year (optional)', 'Год (необязательно)'),
              ][i]
            }
            <input
              type="number"
              min="1"
              max={[31, 12, 9999][i]}
              required={k !== 'year'}
              value={b[k] ?? ''}
              onChange={(e) =>
                setBirthday({
                  ...b,
                  [k]: e.target.value === '' ? undefined : +e.target.value,
                })
              }
            />
          </label>
        ))}
        <Check
          value={b.own}
          set={(own) => setBirthday({ ...b, own })}
          label={t('My birthday', 'Мой день рождения')}
        />
        <Check
          value={b.remind}
          set={(remind) => setBirthday({ ...b, remind })}
          label={t('Remind me', 'Напомнить')}
        />
        <button>{t('Save birthday', 'Сохранить день рождения')}</button>
      </form>
      <Options
        label={t(
          'February 29 in other years',
          '29 февраля в невисокосные годы',
        )}
        value={pref.leap}
        items={['feb28', 'mar1', 'leap']}
        set={(leap) =>
          update((d) => {
            d.preferences.leap = leap
          })
        }
      />
      <Check
        value={pref.horoscope}
        set={(v) =>
          update((d) => {
            d.preferences.horoscope = v
          })
        }
        label={t(
          'Playful horoscope for my birthday',
          'Шуточный гороскоп для моего дня рождения',
        )}
      />
      <h3>{t('Countdowns', 'Отсчёты')}</h3>
      {deck.countdowns.map((x) => (
        <div className="item-row" key={x.id}>
          <span>
            {x.title} · {x.date}
          </span>
          <Check
            label={t('Show countdown', 'Показывать отсчёт')}
            value={!x.disabled}
            set={(visible) =>
              update((d) => {
                const item = d.countdowns.find(
                  (candidate) => candidate.id === x.id,
                )
                if (item) item.disabled = !visible
              })
            }
          />
          <button
            onClick={() =>
              update((d) => {
                d.countdowns = d.countdowns.filter((v) => v.id !== x.id)
              })
            }
          >
            {t('Remove', 'Убрать')}
          </button>
        </div>
      ))}
      <form
        className="button-row"
        onSubmit={(e) => {
          e.preventDefault()
          update((d) => {
            d.countdowns.push({ ...count, id: id() })
          })
          setCount({ ...count, title: '' })
        }}
      >
        <input
          required
          aria-label={t('Countdown title', 'Название отсчёта')}
          value={count.title}
          onChange={(e) => setCount({ ...count, title: e.target.value })}
        />
        <input
          required
          type="date"
          aria-label={t('Target date', 'Целевая дата')}
          value={count.date}
          onChange={(e) => setCount({ ...count, date: e.target.value })}
        />
        <input
          type="color"
          aria-label={t('Countdown color', 'Цвет отсчёта')}
          value={count.color}
          onChange={(e) => setCount({ ...count, color: e.target.value })}
        />
        <button>{t('Add countdown', 'Добавить отсчёт')}</button>
      </form>
    </div>
  )
}
