import { useEffect, useId, useRef, useState } from 'react'
import {
  calendarEntries,
  readCalendar,
  refreshGoogle,
  type Entry,
} from './calendar'
import { plus, validRange, type Range } from './dates'
import {
  safeURL,
  sources,
  type Deck,
  type Profile,
  type Tile,
  type Note,
} from './model'
import { Check, Options, useText } from './ui'
type Action = { label: string; run: () => void; detail?: string; url?: string }
type Props = {
  deck: Deck
  profile: Profile
  data: Awaited<ReturnType<typeof readCalendar>>
  day: string
  bookmarks: { title: string; url: string }[]
  openTile: (t: Tile) => void
  openNote: (n: Note) => void
  newNote: (title: string) => void
  openEvent: (e: Entry) => void
  actions: Action[]
  fail: (e: unknown) => void
}
export function Search({
  deck,
  profile,
  data,
  day,
  bookmarks,
  openTile,
  openNote,
  newNote,
  openEvent,
  actions,
  fail,
}: Props) {
  const t = useText()
  const uid = useId()
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [selection, setSelection] = useState(-1)
  const [busy, setBusy] = useState(false)
  const [kind, setKind] = useState<(typeof sources)[number] | 'all'>('all')
  const [tag, setTag] = useState('')
  const [group, setGroup] = useState('')
  const [favorites, setFavorites] = useState(false)
  const [recent, setRecent] = useState(false)
  const [later, setLater] = useState(false)
  const [range, setRange] = useState<Range>()
  const phrase = query
    .trim()
    .toLocaleLowerCase()
    .replace(/[?!.]+$/, '')
  const tomorrow = [
    'завтра',
    'tomorrow',
    'что у меня завтра',
    'what do i have tomorrow',
    'what is on tomorrow',
  ].includes(phrase)
  const today = ['сегодня', 'today'].includes(phrase)
  const week = ['следующие 7 дней', 'next 7 days'].includes(phrase)
  const dateQuery = tomorrow || today || week
  const activeRange = tomorrow
    ? { from: plus(day, 1), to: plus(day, 1) }
    : today
      ? { from: day, to: day }
      : week
        ? { from: day, to: plus(day, 6) }
        : (range ?? { from: day, to: plus(day, 6) })
  const command = query.startsWith('>')
  const needle = (command ? query.slice(1) : dateQuery ? '' : query)
    .trim()
    .toLocaleLowerCase()
  const match = (value: string) =>
    needle
      .split(/\s+/)
      .every((word) => value.toLocaleLowerCase().includes(word))
  const tagMatch = (values: string[]) =>
    !tag || values.some((v) => v.toLowerCase() === tag.toLowerCase())
  const show = (source: (typeof sources)[number]) =>
    deck.preferences.sources[source] &&
    (kind === 'all' || kind === source) &&
    (!dateQuery || ['events', 'birthdays', 'holidays'].includes(source)) &&
    (!range ||
      source === 'events' ||
      source === 'birthdays' ||
      source === 'holidays') &&
    (!(favorites || recent || later || group) || source === 'tiles') &&
    (!tag || source === 'tiles' || source === 'notes')
  const results: Action[] = []
  if (command) results.push(...actions.filter((a) => match(a.label)))
  else if (expanded) {
    if (show('tiles'))
      for (const tile of profile.tiles) {
        if (
          tagMatch(tile.tags) &&
          (!group || group === tile.group) &&
          (!favorites || tile.favorite) &&
          (!later || tile.later) &&
          (!recent || (tile.opened ?? 0) >= Date.now() - 7 * 86400000) &&
          match([tile.title, tile.url, ...tile.tags].join(' '))
        )
          results.push({
            label: tile.title,
            detail: t('Tile', 'Плитка'),
            url: tile.url || undefined,
            run: () => openTile(tile),
          })
      }
    if (show('notes'))
      for (const note of deck.notes)
        if (
          tagMatch(note.tags) &&
          match([note.title, note.body, ...note.tags].join(' '))
        )
          results.push({
            label: note.title,
            detail: t('Note', 'Заметка'),
            run: () => openNote(note),
          })
    if (show('bookmarks'))
      for (const b of bookmarks)
        if (match(b.title + ' ' + b.url))
          results.push({
            label: b.title || b.url,
            detail: 'Chrome',
            url: b.url,
            run: () => window.open(b.url, '_blank', 'noopener,noreferrer'),
          })
    for (const entry of calendarEntries(deck, data, activeRange))
      if (show(entry.type) && match(entry.title + ' ' + entry.source))
        results.push({
          label: entry.title,
          url: entry.url,
          detail: entry.date + ' · ' + entry.source,
          run: () => openEvent(entry),
        })
    if (needle) {
      const score = (item: Action) => {
        if (item.label.trim().toLocaleLowerCase() === needle) return 2
        if (
          item.url &&
          safeURL(item.url) &&
          new URL(item.url).hostname
            .replace(/^www\./, '')
            .toLocaleLowerCase() === needle.replace(/^www\./, '')
        )
          return 1
        return 0
      }
      results.sort((a, b) => score(b) - score(a))
    }
    if (needle && !dateQuery)
      results.push(
        {
          label: t('New note', 'Новая заметка') + ' · ' + query,
          run: () => newNote(query),
        },
        {
          label: t('Search with Google', 'Искать в Google'),
          run: () =>
            window.open(
              'https://www.google.com/search?q=' + encodeURIComponent(query),
              '_blank',
              'noopener,noreferrer',
            ),
        },
      )
  }
  const visible = results.slice(0, 30)
  const choose = (i: number) => {
    visible[i]?.run()
    setExpanded(false)
  }
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.key !== deck.preferences.shortcut ||
        document.querySelector('dialog[open]')
      )
        return
      if (
        (e.target as HTMLElement | null)?.closest(
          'input,textarea,select,[contenteditable]',
        )
      )
        return
      e.preventDefault()
      input.current?.focus()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [deck.preferences.shortcut])
  useEffect(
    () => setSelection(-1),
    [query, kind, tag, group, favorites, recent, later, range],
  )
  const google = data.google
  const coverage =
    google.coverage && google.zone === deck.preferences.zone
      ? `${google.coverage.from} → ${google.coverage.to}`
      : '—'
  return (
    <div
      className="search"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setExpanded(false)
      }}
    >
      <label className="search-box">
        <span aria-hidden="true">⌕</span>
        <input
          ref={input}
          role="combobox"
          aria-label={t('Search workspace', 'Поиск по рабочему пространству')}
          aria-expanded={expanded}
          aria-controls={uid}
          aria-activedescendant={
            expanded && visible[selection] ? uid + '-' + selection : undefined
          }
          value={query}
          onFocus={() => setExpanded(true)}
          onChange={(e) => {
            setQuery(e.target.value)
            setExpanded(true)
          }}
          placeholder={t(
            'Search anything or type >',
            'Поиск или команда через >',
          )}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              setExpanded(false)
              input.current?.blur()
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              setExpanded(true)
              setSelection((i) =>
                visible.length
                  ? i < 0
                    ? e.key === 'ArrowDown'
                      ? 0
                      : visible.length - 1
                    : (i + (e.key === 'ArrowDown' ? 1 : -1) + visible.length) %
                      visible.length
                  : 0,
              )
            }
            if (e.key === 'Enter' && expanded) {
              e.preventDefault()
              choose(Math.max(0, selection))
            }
          }}
        />
        <kbd>{deck.preferences.shortcut}</kbd>
      </label>
      {expanded && (
        <div className="search-pop">
          {!command && (
            <>
              <div className="filters">
                <Options
                  value={kind}
                  items={['all', ...sources]}
                  set={setKind}
                  label={t('Type', 'Тип')}
                />
                <label>
                  {t('Tag', 'Тег')}
                  <input value={tag} onChange={(e) => setTag(e.target.value)} />
                </label>
                <label>
                  {t('Group', 'Группа')}
                  <select
                    value={group}
                    onChange={(e) => setGroup(e.target.value)}
                  >
                    <option value="">{t('All', 'Все')}</option>
                    {profile.groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                </label>
                <Check
                  label={t('Favorites', 'Избранное')}
                  value={favorites}
                  set={setFavorites}
                />
                <Check
                  label={t('Recent', 'Недавние')}
                  value={recent}
                  set={setRecent}
                />
                <Check
                  label={t('Read later', 'На потом')}
                  value={later}
                  set={setLater}
                />
              </div>
              <div className="button-row">
                {[
                  [t('Today', 'Сегодня'), 0, 0],
                  [t('Tomorrow', 'Завтра'), 1, 1],
                  [t('Next 7 days', 'Следующие 7 дней'), 0, 6],
                ].map(([label, a, b]) => (
                  <button
                    key={label}
                    onClick={() =>
                      setRange({ from: plus(day, +a), to: plus(day, +b) })
                    }
                  >
                    {label}
                  </button>
                ))}
                <button onClick={() => setRange(undefined)}>
                  {t('Clear dates', 'Очистить даты')}
                </button>
              </div>
              <div className="filters">
                <label>
                  {t('From', 'С')}
                  <input
                    type="date"
                    value={range?.from ?? ''}
                    onChange={(e) =>
                      setRange({
                        from: e.target.value,
                        to: range?.to || e.target.value,
                      })
                    }
                  />
                </label>
                <label>
                  {t('Through', 'По')}
                  <input
                    type="date"
                    value={range?.to ?? ''}
                    onChange={(e) =>
                      setRange({
                        from: range?.from || e.target.value,
                        to: e.target.value,
                      })
                    }
                  />
                </label>
              </div>
              <p className="muted">
                {validRange(activeRange)
                  ? `${activeRange.from} → ${activeRange.to} · ${deck.preferences.zone}`
                  : t('Invalid date range', 'Некорректный диапазон')}{' '}
                · {t('Cached Google coverage', 'Кэш Google')}: {coverage}
              </p>
              {!!google.selected.length && (
                <button
                  disabled={busy || !validRange(activeRange)}
                  onClick={() => {
                    setBusy(true)
                    void refreshGoogle(activeRange, deck.preferences.zone)
                      .catch(fail)
                      .finally(() => setBusy(false))
                  }}
                >
                  {t(
                    'Refresh Google for this range',
                    'Обновить Google за этот период',
                  )}
                </button>
              )}
            </>
          )}
          <div role="listbox" id={uid}>
            {visible.map((a, i) => (
              <button
                type="button"
                role="option"
                aria-selected={i === selection}
                id={uid + '-' + i}
                key={i}
                onMouseEnter={() => setSelection(i)}
                onClick={() => choose(i)}
              >
                <span>{a.label}</span>
                <small>{a.detail}</small>
              </button>
            ))}
          </div>
          {visible[selection]?.url && (
            <button
              onClick={() =>
                void navigator.clipboard
                  .writeText(visible[selection].url!)
                  .catch(fail)
              }
            >
              {t('Copy selected URL', 'Скопировать выбранный URL')}
            </button>
          )}
          {!visible.length && <p>{t('No results', 'Ничего не найдено')}</p>}
        </div>
      )}
    </div>
  )
}
