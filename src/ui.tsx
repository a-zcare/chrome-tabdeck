import { ControlIcon } from './control-icons'
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type ClipboardEventHandler,
  type CSSProperties,
} from 'react'
import { readImage } from './storage'
import type { Style, Tile, Appearance } from './model'
import { catalogURL } from './appearance'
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
  onPaste,
  className,
  subtitle,
}: {
  title: string
  close: () => void
  children: ReactNode
  size?: number
  onPaste?: ClipboardEventHandler<HTMLDialogElement>
  className?: string
  subtitle?: string
}) {
  const t = useText()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className={`modal ${className ?? ''}`}
      style={size ? { width: `min(${size}px,94vw)` } : undefined}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      aria-label={title}
      onPaste={onPaste}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          close()
        }
      }}
    >
      <div className="panel-head">
        <div className="panel-title-stack"><h2>{title}</h2>{subtitle && <small className="muted">{subtitle}</small>}</div>
        <button autoFocus type="button" className="quiet-icon" onClick={close} aria-label={t('Close', 'Закрыть')} title={t('Close', 'Закрыть')}>
          <ControlIcon name="close" />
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
            {t(optionNames[v] ?? v, translations[v] ?? v)}
          </option>
        ))}
      </select>
    </label>
  )
}
const optionNames: Record<string, string> = {
  day: 'Day', week: 'Week', month: 'Month',
  auto: 'Detect automatically',
  URLs: 'Pasted links',
  skip: 'Skip',
  both: 'Keep both',
  update: 'Update existing',
  off: 'Off',
  alt: 'Alt + 1–9',
  shift: 'Shift + 1–9',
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
  color: 'Цвет',
  gradient: 'Градиент',
  image: 'Картинка',
  symbol: 'Символ',
  background: 'Фон',
  auto: 'Определить автоматически',
  URLs: 'Список ссылок',
  skip: 'Пропустить',
  both: 'Оставить обе',
  update: 'Обновить существующую',
}
export function useImage(image: Tile['image'], preview?: Blob, fallbackWidth = 512) {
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
  if (preview || key) return { src: url || undefined }
  if (!image || !('gallery' in image)) return {}
  const name = image.gallery
  const src = 'gallery/' + name
  return {
    src,
    srcSet: `gallery/96/${name} 96w, gallery/256/${name} 256w, ${src} 512w`,
    sizes: `auto, ${fallbackWidth}px`,
  }
}
function useVisibleArtwork() {
  const ref = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true)
        observer.disconnect()
      }
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  return { ref, visible }
}
export const colors = (s: Style): CSSProperties => ({
  backgroundColor: s.fill,
  color: s.text,
  borderColor: s.border,
  opacity: s.opacity === undefined ? undefined : s.opacity / 100,
  padding: s.padding === undefined ? undefined : s.padding + 'px',
  borderRadius: s.radius === undefined ? undefined : s.radius + 'px',
  boxShadow: s.shadow ? '0 12px 30px #0006' : undefined,
})
export function Cover({ tile, preview }: { tile: Tile; preview?: Blob }) {
  return tile.appearance ? (
    <LayeredCover tile={tile} appearance={tile.appearance} />
  ) : (
    <LegacyCover tile={tile} preview={preview} />
  )
}
function LegacyCover({ tile, preview }: { tile: Tile; preview?: Blob }) {
  const { ref, visible } = useVisibleArtwork()
  const picture = useImage(
    visible ? tile.image : undefined,
    visible ? preview : undefined,
  )
  return (
    <span
      ref={ref}
      className={`cover shape-${tile.style.shape ?? 'rounded'} label-${tile.style.label ?? 'bottom'}`}
      style={colors(tile.style)}
    >
      <span className="picture">
        {picture.src ? (
          <img
            loading="lazy"
            {...picture}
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
      <span className="tile-label"><span className="tile-label-text">{tile.caption ?? tile.title}</span></span>
    </span>
  )
}
function LayeredCover({
  tile,
  appearance,
}: {
  tile: Tile
  appearance: Appearance
}) {
  const { background, symbol, label, badge } = appearance
  const { ref, visible } = useVisibleArtwork()
  const back = useImage(
    visible && background.visible && background.kind === 'image'
      ? background.image
      : undefined,
  )
  const front = useImage(
    visible && symbol.visible && symbol.kind === 'image'
      ? symbol.image
      : undefined,
  )
  const asset =
    visible &&
    symbol.asset &&
    ((symbol.kind === 'icon' && symbol.asset.startsWith('icon-')) ||
      (symbol.kind === 'logo' && symbol.asset.startsWith('brand-')))
      ? catalogURL(symbol.asset)
      : ''
  const content =
    symbol.text ||
    (symbol.kind === 'letter'
      ? tile.title
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .map((word) => Array.from(word)[0]?.toUpperCase())
          .join('')
      : '')
  const x = symbol.x ?? 50,
    y = symbol.y ?? 50
  const place = {
    left: x + '%',
    top: y + '%',
    width: (symbol.scale ?? 62) + '%',
    height: (symbol.scale ?? 62) + '%',
    transform: `translate(-${x}%, -${y}%)`,
    color: symbol.color,
  }
  const under =
    background.kind === 'gradient'
      ? `linear-gradient(145deg,${background.color ?? '#263650'},${background.second ?? '#101622'})`
      : (background.color ?? tile.style.fill)
  return (
    <span
      ref={ref}
      className={`cover layered shape-${tile.style.shape ?? 'rounded'} label-${label.visible ? (tile.style.label === 'hidden' ? 'bottom' : (tile.style.label ?? 'bottom')) : 'hidden'}`}
      style={{ ...colors(tile.style), background: 'transparent' }}
    >
      <span
        className="layer-back"
        aria-hidden="true"
        hidden={!background.visible}
        style={{ background: under }}
      >
        {back.src && (
          <img
            {...back}
            loading="lazy"
            alt=""
            draggable={false}
            style={{
              objectFit: tile.style.fit ?? 'cover',
              objectPosition: `${background.x ?? 50}% ${background.y ?? 50}%`,
              transform: `scale(${(background.scale ?? 100) / 100})`,
              transformOrigin: `${background.x ?? 50}% ${background.y ?? 50}%`,
            }}
          />
        )}
      </span>
      {symbol.visible && (
        <span className="layer-symbol" aria-hidden="true" style={place}>
          {asset && symbol.kind === 'icon' ? (
            <span
              className="icon-mask"
              style={{ maskImage: `url(${asset})` }}
            />
          ) : asset || front.src ? (
            <img {...(asset ? { src: asset } : front)} loading="lazy" alt="" draggable={false} />
          ) : (
            <span
              style={{
                fontSize: `calc(${(symbol.scale ?? 62) / 62} * clamp(1rem, 5cqi, 3rem))`,
              }}
            >
              {content}
            </span>
          )}
        </span>
      )}
      <span className="tile-label" style={{ backgroundColor: label.backing }}>
        {tile.title}
      </span>
      {badge.visible && badge.text && (
        <span className="layer-badge" aria-hidden="true">
          {badge.text}
        </span>
      )}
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
      {(['opacity', 'padding', 'radius'] as const).map((key, i) => (
        <label key={key}>
          {
            [
              t('Opacity', 'Прозрачность'),
              t('Padding', 'Отступ'),
              t('Corner radius', 'Скругление'),
            ][i]
          }
          <input
            type="range"
            min={i === 0 ? 10 : 0}
            max={[100, 32, 60][i]}
            value={value[key] ?? [100, 0, 12][i]}
            onChange={(e) => update(key, +e.target.value)}
          />
        </label>
      ))}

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
