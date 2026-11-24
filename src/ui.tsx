import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties,
} from 'react'
import { readImage } from './storage'
import type { Style, Tile } from './model'
export const Lang = createContext<'en' | 'ru'>('en')
export const useText = () => {
  const lang = useContext(Lang)
  return (en: string, ru: string) => (lang === 'ru' ? ru : en)
}
export const tags = (s: string) =>
  s
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
export function Modal({
  title,
  close,
  children,
  size,
}: {
  title: string
  close: () => void
  children: ReactNode
  size?: number
}) {
  const t = useText()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className="modal"
      style={size ? { width: `min(${size}px,94vw)` } : undefined}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      aria-label={title}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          close()
        }
      }}
    >
      <div className="panel-head">
        <h2>{title}</h2>
        <button autoFocus onClick={close} aria-label={t('Close', 'Закрыть')}>
          ×
        </button>
      </div>
      {children}
    </dialog>
  )
}
export function Check({
  label,
  value,
  set,
}: {
  label: string
  value: boolean
  set: (value: boolean) => void
}) {
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => set(e.target.checked)}
      />
      {label}
    </label>
  )
}
export function Options<T extends string>({
  value,
  items,
  set,
  label,
}: {
  value: T
  items: readonly T[]
  set: (v: T) => void
  label: string
}) {
  const t = useText()
  return (
    <label>
      {label}
      <select
        aria-label={label}
        value={value}
        onChange={(e) => set(e.target.value as T)}
      >
        {items.map((v) => (
          <option key={v} value={v}>
            {t(v, translations[v] ?? v)}
          </option>
        ))}
      </select>
    </label>
  )
}
const translations: Record<string, string> = {
  grid: 'Сетка',
  list: 'Список',
  free: 'Свободно',
  light: 'Светлая',
  dark: 'Тёмная',
  system: 'Системная',
  custom: 'Своя',
  neon: 'Неон',
  graphite: 'Графит',
  paper: 'Бумага',
  left: 'Слева',
  right: 'Справа',
  top: 'Сверху',
  bottom: 'Снизу',
  overlay: 'Поверх',
  hidden: 'Скрыть',
  hover: 'При наведении',
  square: 'Квадрат',
  rectangle: 'Прямоугольник',
  rounded: 'Скруглённая',
  circle: 'Круг',
  cover: 'Заполнить',
  contain: 'Вписать',
  day: 'День',
  week: 'Неделя',
  month: 'Месяц',
  feb28: '28 февраля',
  mar1: '1 марта',
  leap: 'Только в високосные годы',
  tiles: 'Плитки',
  notes: 'Заметки',
  bookmarks: 'Закладки',
  calendar: 'Календарь',
  birthdays: 'Дни рождения',
  holidays: 'Праздники',
  events: 'События',
  all: 'Все',
}
export function useImage(image: Tile['image'], preview?: Blob) {
  const [url, set] = useState('')
  const key = image && 'local' in image ? image.local : undefined
  useEffect(() => {
    let active = true
    let url = ''
    set('')
    void (
      preview
        ? Promise.resolve(preview)
        : key
          ? readImage(key)
          : Promise.resolve(undefined)
    )
      .then((blob) => {
        if (active && blob) {
          url = URL.createObjectURL(blob)
          set(url)
        }
      })
      .catch(() => {})
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [key, preview])
  return preview || key
    ? url
    : image && 'gallery' in image
      ? 'gallery/' + image.gallery
      : ''
}
export const colors = (s: Style): CSSProperties => ({
  backgroundColor: s.fill,
  color: s.text,
  borderColor: s.border,
  boxShadow: s.shadow ? '0 12px 30px #0006' : undefined,
})
export function Cover({ tile, preview }: { tile: Tile; preview?: Blob }) {
  const url = useImage(tile.image, preview)
  return (
    <span
      className={`cover shape-${tile.style.shape ?? 'rounded'} label-${tile.style.label ?? 'bottom'}`}
      style={colors(tile.style)}
    >
      <span className="picture">
        {url ? (
          <img
            src={url}
            draggable={false}
            alt=""
            style={{
              objectFit: tile.style.fit,
              objectPosition: `${tile.style.x ?? 50}% ${tile.style.y ?? 50}%`,
            }}
          />
        ) : (
          <span aria-hidden="true">{tile.title.slice(0, 2).toUpperCase()}</span>
        )}
      </span>
      <span className="tile-label">{tile.title}</span>
    </span>
  )
}
export function StyleForm({
  value,
  set,
  full = true,
}: {
  value: Style
  set: (v: Style) => void
  full?: boolean
}) {
  const t = useText()
  const update = <K extends keyof Style>(key: K, valueAtKey: Style[K]) =>
    set({ ...value, [key]: valueAtKey })
  return (
    <div className="form-grid">
      {full && (
        <>
          <Options
            value={value.shape ?? 'rounded'}
            items={['square', 'rectangle', 'rounded', 'circle']}
            set={(v) => update('shape', v)}
            label={t('Shape', 'Форма')}
          />
          <Options
            value={value.label ?? 'bottom'}
            items={['top', 'bottom', 'overlay', 'hover', 'hidden']}
            set={(v) => update('label', v)}
            label={t('Label position', 'Подпись')}
          />
          <Options
            value={value.fit ?? 'cover'}
            items={['cover', 'contain']}
            set={(v) => update('fit', v)}
            label={t('Image fit', 'Кадрирование')}
          />
          {(['x', 'y'] as const).map((axis) => (
            <label key={axis}>
              {t('Crop', 'Кадр')} {axis.toUpperCase()}
              <input
                type="range"
                min="0"
                max="100"
                value={value[axis] ?? 50}
                onChange={(e) => update(axis, +e.target.value)}
              />
            </label>
          ))}
        </>
      )}
      {(['fill', 'text', 'border'] as const).map((key, i) => (
        <label key={key}>
          {
            [
              t('Background', 'Подложка'),
              t('Text color', 'Цвет текста'),
              t('Border', 'Рамка'),
            ][i]
          }
          <input
            type="color"
            value={value[key] ?? '#27354e'}
            onChange={(e) => update(key, e.target.value)}
          />
        </label>
      ))}
      <Check
        label={t('Shadow', 'Тень')}
        value={!!value.shadow}
        set={(v) => update('shadow', v)}
      />
      <button type="button" onClick={() => set({})}>
        {t('Reset style', 'Сбросить оформление')}
      </button>
    </div>
  )
}
