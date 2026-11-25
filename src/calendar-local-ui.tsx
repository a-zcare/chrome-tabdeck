import { useState } from 'react'
import { download } from './file-download'
import { exportCalendar, prepareCalendarFile } from './local-calendar'
import { instantToZonedInput, plus, zonedInputToInstant } from './dates'
import { id, type Deck, type LocalEvent } from './model'
import { Check, useText } from './ui'

type Update = (change: (deck: Deck) => void) => void

export function LocalCalendarActions({ date, deck, update }: { date: string; deck: Deck; update: Update }) {
  const t = useText()
  const [editing, setEditing] = useState<LocalEvent>()
  const [allDay, setAllDay] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const zone = deck.preferences.zone
  const files = deck.calendarFiles ?? []
  const startEditing = (entry?: LocalEvent) => {
    setError('')
    setMessage('')
    setAllDay(entry?.start.length === 10)
    setEditing(entry
      ? { ...entry, end: entry.end.length === 10 ? plus(entry.end, -1) : entry.end }
      : { id: id(), title: '', start: date + 'T09:00', end: date + 'T10:00' })
  }
  const inputValue = (value: string) => allDay ? value.slice(0, 10)
    : value.endsWith('Z') ? instantToZonedInput(value, zone)
    : value.length === 10 ? value + 'T09:00' : value
  const save = (event: LocalEvent) => {
    try {
      const first = inputValue(event.start)
      const last = inputValue(event.end)
      const start = allDay ? first : zonedInputToInstant(first, zone)
      const end = allDay ? plus(last, 1) : zonedInputToInstant(last, zone)
      if (!event.title.trim() || Date.parse(end) <= Date.parse(start)) throw new Error()
      update((data) => {
        const values = data.localEvents ??= []
        const index = values.findIndex((value) => value.id === event.id)
        const saved = { ...event, title: event.title.trim(), start, end }
        if (index === -1) values.push(saved)
        else values[index] = saved
      })
      setEditing(undefined)
      setError('')
    } catch {
      setError(t('Check the title, time zone and dates. The end must follow the start.', 'Проверьте название, часовой пояс и даты. Окончание должно быть после начала.'))
    }
  }
  const importFile = async (file: File) => {
    setLoading(true)
    setError('')
    setMessage('')
    try {
      if (file.size > 1_000_000) throw new Error()
      const { content, count } = prepareCalendarFile(await file.text())
      if (files.some((existing) => existing.content === content)) {
        setMessage(t('This calendar is already imported.', 'Этот календарь уже импортирован.'))
        return
      }
      if (files.length >= 24 || files.reduce((sum, item) => sum + item.content.length, content.length) > 2_000_000)
        throw new Error()
      const imported = { id: id(), name: file.name.slice(0, 255), content }
      update((next) => {
        const current = next.calendarFiles ??= []
        if (!current.some((item) => item.content === content)) current.push(imported)
      })
      setMessage(t('Events imported: ', 'Событий импортировано: ') + count)
    } catch {
      setError(t('Could not import this calendar. Choose an iCalendar 2.0 file with events, up to 1 MB.', 'Не удалось импортировать календарь. Выберите файл iCalendar 2.0 с событиями размером до 1 МБ.'))
    } finally { setLoading(false) }
  }
  const visible = (deck.localEvents ?? []).filter((entry) => {
    const first = entry.start.length === 10 ? entry.start : instantToZonedInput(entry.start, zone).slice(0, 10)
    const last = entry.end.length === 10 ? plus(entry.end, -1) : instantToZonedInput(entry.end, zone).slice(0, 10)
    return first <= date && last >= date
  })
  return <section className="local-calendar-tools" aria-label={t('Local calendar', 'Локальный календарь')}>
    <div className="button-row">
      <button className="primary" onClick={() => startEditing()}>{t('New event', 'Новое событие')}</button>
      <label className="calendar-import-button">{t('Import .ics', 'Импорт .ics')}
        <input type="file" accept=".ics,text/calendar" disabled={loading} onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void importFile(file)
        }}/>
      </label>
      <button onClick={() => {
        try {
          download('top-deck-calendar.ics', exportCalendar(deck), 'text/calendar;charset=utf-8')
          setError('')
        } catch { setError(t('Could not export the local calendar.', 'Не удалось экспортировать локальный календарь.')) }
      }}>{t('Export .ics', 'Экспорт .ics')}</button>
    </div>
    {editing && <form className="local-event-form" onSubmit={(event) => { event.preventDefault(); save(editing) }}>
      <label>{t('Event title', 'Название события')}<input autoFocus required maxLength={240} value={editing.title} onChange={(event) => setEditing({ ...editing, title: event.currentTarget.value })} /></label>
      <Check label={t('All day', 'Весь день')} value={allDay} set={(value) => {
        if (value && editing.end.endsWith('Z')) {
          const localEnd = instantToZonedInput(editing.end, zone)
          setEditing({ ...editing, start: inputValue(editing.start), end: localEnd })
        }
        setAllDay(value)
      }} />
      <div className="calendar-date-pair">
        <label>{t('Start', 'Начало')}<input required type={allDay ? 'date' : 'datetime-local'} value={inputValue(editing.start)} onChange={(event) => setEditing({ ...editing, start: event.currentTarget.value })} /></label>
        <label>{allDay ? t('Last day', 'Последний день') : t('End', 'Окончание')}<input required type={allDay ? 'date' : 'datetime-local'} value={inputValue(editing.end)} onChange={(event) => setEditing({ ...editing, end: event.currentTarget.value })} /></label>
      </div>
      <div className="button-row">
        <button className="primary" type="submit">{t('Save event', 'Сохранить событие')}</button>
        <button type="button" onClick={() => { setEditing(undefined); setError('') }}>{t('Cancel', 'Отмена')}</button>
      </div>
    </form>}
    {!!visible.length && <details className="local-calendar-manage">
      <summary>{t('Manage local events for this date', 'Локальные события на эту дату')}</summary>
      {visible.map((entry) => <div className="local-calendar-row" key={entry.id}><span>{entry.title}</span>
        <button onClick={() => startEditing(entry)}>{t('Edit', 'Изменить')}</button>
        <button onClick={() => update((next) => { next.localEvents = next.localEvents?.filter((item) => item.id !== entry.id) })}>{t('Delete', 'Удалить')}</button>
      </div>)}
    </details>}
    {!!files.length && <details className="local-calendar-manage">
      <summary>{t('Imported calendars', 'Импортированные календари')}</summary>
      {files.map((file) => <div className="local-calendar-row" key={file.id}><span>{file.name}</span>
        <button onClick={() => update((next) => { next.calendarFiles = next.calendarFiles?.filter((item) => item.id !== file.id) })}>{t('Remove', 'Убрать')}</button>
      </div>)}
    </details>}
    {message && <p role="status">{message}</p>}
    {error && <p className="notice" role="alert">{error}</p>}
  </section>
}
