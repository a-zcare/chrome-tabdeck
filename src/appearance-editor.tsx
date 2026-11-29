import { useMemo, useState } from 'react'
import { applyVisual, catalogURL, tileAppearance, visualOf } from './appearance'
import { searchCatalog } from './catalog-search'
import { suggestLogo } from './logo-suggestion'
import { prepareArtwork } from './picture-upload'
import { saveImages } from './storage'
import {
  id,
  safeURL,
  type Appearance,
  type PresetStyle,
  type Tile,
  type VisualLibrary,
} from './model'
import {
  Check,
  Cover,
  Modal,
  Options,
  StyleForm,
  useImage,
  useText,
} from './ui'
import gallery from './gallery.json'
import './appearance-editor.css'

export type EditorProps = {
  allowGroup?: boolean
  tile: Tile
  library: VisualLibrary
  peers: Tile[]
  close: () => void
  save: (visual: PresetStyle, targets: Tile[]) => void
  updateLibrary: (change: (library: VisualLibrary) => void) => void
}
type Section = 'brands' | 'icons' | 'images' | 'favorite' | 'recent'
type Card = {
  key: string
  name: string
  category: string
  asset?: string
  image?: Tile['image']
}
const sections: Section[] = ['brands', 'icons', 'images', 'favorite', 'recent']
function Thumbnail({ card }: { card: Card }) {
  const picture = useImage(card.image, undefined, 36)
  return (
    <img
      alt=""
      loading="lazy"
      width="36"
      height="36"
      {...(card.asset ? { src: catalogURL(card.asset) } : picture)}
    />
  )
}
export default function AppearanceEditor({
  tile,
  library,
  peers,
  close,
  save,
  updateLibrary,
  allowGroup = true,
}: EditorProps) {
  const t = useText()
  const [visual, setVisual] = useState(() => visualOf(tile))
  const [section, setSection] = useState<Section>('brands')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [page, setPage] = useState(0)
  const [copySymbol, setCopySymbol] = useState(false)
  const [groupPreview, setGroupPreview] = useState(false)
  const [copySource, setCopySource] = useState('')
  const [presetName, setPresetName] = useState('')
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const [destination, setDestination] = useState<'symbol' | 'background'>(
    'symbol',
  )
  const appearance = tileAppearance(visual)
  const shown = { ...tile, ...visual }
  const edit = (next: Appearance) =>
    setVisual({ ...visual, appearance: next, image: undefined })
  const updateLayer = <K extends keyof Appearance>(
    key: K,
    patch: Partial<Appearance[K]>,
  ) => edit({ ...appearance, [key]: { ...appearance[key], ...patch } })
  const logo = suggestLogo(tile.url)
  const modeNames = {
    logo: t('Logo', 'Логотип'),
    icon: t('Icon', 'Иконка'),
    letter: t('Letter', 'Буква'),
    emoji: t('Emoji', 'Эмодзи'),
    image: t('Picture', 'Картинка'),
  }
  const sectionNames = [
    t('Brands', 'Бренды'),
    t('Pictograms', 'Пиктограммы'),
    t('My pictures', 'Мои картинки'),
    t('Favorites', 'Избранное'),
    t('Recent', 'Недавние'),
  ]
  const symbols = useMemo(
    () =>
      searchCatalog(query).map((x) => ({
        key: x.id,
        name: x.name,
        category: x.category,
        asset: x.id,
      })),
    [query],
  )
  const pictures: Card[] = [
    ...library.images.map((image) => ({
      key: 'local:' + image.id,
      name: image.name,
      category: t('Uploads', 'Загрузки'),
      image: { local: image.id },
    })),
    ...gallery.map((name) => ({
      key: 'gallery:' + name,
      name: name.replace(/\.webp$/, ''),
      category: t('Built-in', 'Встроенные'),
      image: { gallery: name },
    })),
  ].filter((x) => x.name.toLowerCase().includes(query.trim().toLowerCase()))
  const pool: Card[] =
    section === 'brands'
      ? symbols.filter((x) => x.key.startsWith('brand-'))
      : section === 'icons'
        ? symbols.filter((x) => x.key.startsWith('icon-'))
        : section === 'images'
          ? pictures
          : (section === 'favorite'
              ? library.favorite
              : library.recent
            ).flatMap((key) => {
              const item = [...symbols, ...pictures].find((x) => x.key === key)
              return item ? [item] : []
            })
  const categories = [...new Set(pool.map((x) => x.category))]
  const results = pool.filter((card) => !category || card.category === category)
  const remember = (key: string) =>
    updateLibrary((l) => {
      l.recent = [key, ...l.recent.filter((v) => v !== key)].slice(0, 40)
    })
  const select = (card: Card) => {
    if (card.image && destination === 'background')
      updateLayer('background', {
        kind: 'image',
        visible: true,
        image: card.image,
      })
    else
      updateLayer(
        'symbol',
        card.asset
          ? {
              kind: card.asset.startsWith('brand-') ? 'logo' : 'icon',
              asset: card.asset,
              visible: true,
            }
          : { kind: 'image', image: card.image, visible: true },
      )
    remember(card.key)
  }
  const upload = async (file?: File) => {
    if (!file || uploading) return
    setUploading(true)
    setError('')
    try {
      const image = await prepareArtwork(file)
      const key = id()
      await saveImages(new Map([[key, image]]))
      updateLibrary((l) => {
        l.images.push({ id: key, name: file.name.slice(0, 180) })
      })
      select({
        key: 'local:' + key,
        name: file.name,
        category: '',
        image: { local: key },
      })
      setSection('images')
      setQuery('')
      setCategory('')
      setPage(0)
    } catch {
      setError(
        t(
          'Use a supported image under 20 MB or a simple SVG under 512 KB.',
          'Выберите изображение до 20 МБ или простой SVG до 512 КБ.',
        ),
      )
    } finally {
      setUploading(false)
    }
  }
  const useFavicon = async () => {
    setUploading(true)
    setError('')
    try {
      const permission = await chrome.permissions.request({
        permissions: ['favicon'],
      })
      if (!permission) throw new Error('Permission declined')
      const url = new URL(chrome.runtime.getURL('_favicon/'))
      url.searchParams.set('pageUrl', tile.url)
      url.searchParams.set('size', '64')
      const response = await fetch(url)
      if (!response.ok) throw new Error('Favicon unavailable')
      const blob = await response.blob()
      const filename = new URL(tile.url).hostname + '.png'
      const image = await prepareArtwork(
        new File([blob], filename, { type: 'image/png' }),
      )
      const key = id()
      await saveImages(new Map([[key, image]]))
      updateLibrary((l) => l.images.push({ id: key, name: filename }))
      updateLayer('symbol', {
        kind: 'image',
        image: { local: key },
        visible: true,
      })
      remember('local:' + key)
    } catch {
      setError(
        t(
          'The browser could not provide a site icon.',
          'Chrome не смог получить значок сайта.',
        ),
      )
    } finally {
      setUploading(false)
    }
  }
  const slider = (
    label: string,
    min: number,
    max: number,
    value: number,
    set: (v: number) => void,
  ) => (
    <label>
      {label}
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => set(+e.target.value)}
      />
    </label>
  )
  const swatch = (label: string, value: string, set: (v: string) => void) => (
    <label>
      {label}
      <input type="color" value={value} onChange={(e) => set(e.target.value)} />
    </label>
  )
  const pickMode = (kind: Appearance['symbol']['kind']) => {
    updateLayer('symbol', {
      kind,
      visible: true,
      text:
        kind === appearance.symbol.kind ? appearance.symbol.text : undefined,
    })
    setDestination('symbol')
    if (kind === 'logo' || kind === 'icon' || kind === 'image') {
      setSection(
        kind === 'logo' ? 'brands' : kind === 'icon' ? 'icons' : 'images',
      )
      setCategory('')
      setQuery('')
      setPage(0)
    }
  }
  return (
    <Modal
      title={t('Tile appearance', 'Оформление плитки')}
      close={close}
      onPaste={(event) => {
        const file = Array.from(event.clipboardData.files).find((candidate) =>
          candidate.type.startsWith('image/'),
        )
        if (file) {
          event.preventDefault()
          void upload(file)
        }
      }}
    >
      <div className="appearance-editor">
        <div className="appearance-preview">
          <Cover tile={shown} />
          <small>{t('Preview', 'Предпросмотр')}</small>
        </div>
        <section className="appearance-controls stack">
          <div
            className="button-row"
            aria-label={t('Main symbol', 'Основной символ')}
          >
            {(Object.keys(modeNames) as (keyof typeof modeNames)[]).map(
              (kind) => (
                <button
                  key={kind}
                  aria-pressed={
                    appearance.symbol.kind === kind && appearance.symbol.visible
                  }
                  onClick={() => pickMode(kind)}
                >
                  {modeNames[kind]}
                </button>
              ),
            )}
          </div>
          {logo && (
            <button
              onClick={() =>
                select({
                  key: logo.id,
                  asset: logo.id,
                  name: logo.name,
                  category: '',
                })
              }
            >
              {t('Suggested', 'По адресу')}: {logo.name}
            </button>
          )}
          {['letter', 'emoji'].includes(appearance.symbol.kind) && (
            <label>
              {t('Letter, initials or emoji', 'Буква, инициалы или эмодзи')}
              <input
                value={appearance.symbol.text ?? ''}
                maxLength={32}
                placeholder={tile.title.slice(0, 1)}
                onChange={(e) =>
                  updateLayer('symbol', { text: e.target.value })
                }
              />
            </label>
          )}
          <div className="button-row">
            {sections.map((key, i) => (
              <button
                key={key}
                aria-pressed={section === key}
                onClick={() => {
                  setSection(key)
                  setCategory('')
                  setPage(0)
                }}
              >
                {sectionNames[i]}
              </button>
            ))}
          </div>
          <label>
            {t('Search artwork', 'Поиск по каталогу')}
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setCategory('')
                setPage(0)
              }}
            />
          </label>
          {categories.length > 1 && (
            <label>
              {t('Category', 'Категория')}
              <select
                aria-label={t('Category', 'Категория')}
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value)
                  setPage(0)
                }}
              >
                <option value="">{t('All', 'Все')}</option>
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          )}
          <div className="appearance-results">
            {results.slice(page * 18, (page + 1) * 18).map((card) => (
              <div className="appearance-card" key={card.key}>
                <button className="catalog-choice" onClick={() => select(card)}>
                  <Thumbnail card={card} />
                  <span>{card.name}</span>
                </button>
                <button
                  aria-label={t('Favorite', 'Избранное') + ' · ' + card.name}
                  aria-pressed={library.favorite.includes(card.key)}
                  onClick={() =>
                    updateLibrary((l) => {
                      l.favorite = l.favorite.includes(card.key)
                        ? l.favorite.filter((id) => id !== card.key)
                        : [...l.favorite, card.key]
                    })
                  }
                >
                  ★
                </button>
              </div>
            ))}
          </div>
          {!results.length && (
            <small>{t('No matching artwork', 'Ничего не найдено')}</small>
          )}
          {results.length > 18 && (
            <div className="button-row">
              <button disabled={!page} onClick={() => setPage(page - 1)}>
                {t('Previous', 'Назад')}
              </button>
              <small>
                {page + 1} / {Math.ceil(results.length / 18)}
              </small>
              <button
                disabled={(page + 1) * 18 >= results.length}
                onClick={() => setPage(page + 1)}
              >
                {t('Next', 'Дальше')}
              </button>
            </div>
          )}
          {section === 'images' && (
            <div
              className="stack appearance-upload"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                void upload(e.dataTransfer.files[0])
              }}
            >
              <Options
                label={t('Place picture on', 'Поместить картинку в')}
                items={['symbol', 'background']}
                value={destination}
                set={setDestination}
              />
              {safeURL(tile.url) && globalThis.chrome?.permissions && (
                <button disabled={uploading} onClick={() => void useFavicon()}>
                  {t(
                    'Use site icon from Chrome',
                    'Взять значок сайта из Chrome',
                  )}
                </button>
              )}
              <label>
                {t(
                  'Upload or drop an image',
                  'Загрузить или перетащить картинку',
                )}
                <input
                  type="file"
                  disabled={uploading}
                  accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/svg+xml"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ''
                    void upload(file)
                  }}
                />
              </label>
            </div>
          )}
          {error && <p role="alert">{error}</p>}
        </section>
        <details className="appearance-wide">
          <summary>{t('Advanced', 'Дополнительно')}</summary>
          <div className="stack">
            <div className="form-grid">
              <Check
                label={t('Show background', 'Показывать фон')}
                value={appearance.background.visible}
                set={(visible) => updateLayer('background', { visible })}
              />
              <Check
                label={t('Show symbol', 'Показывать символ')}
                value={appearance.symbol.visible}
                set={(visible) => updateLayer('symbol', { visible })}
              />
              <Check
                label={t('Show label', 'Показывать подпись')}
                value={appearance.label.visible}
                set={(visible) => updateLayer('label', { visible })}
              />
              <Check
                label={t('Show corner badge', 'Показывать метку')}
                value={appearance.badge.visible}
                set={(visible) => updateLayer('badge', { visible })}
              />
              <Options
                label={t('Background type', 'Тип фона')}
                value={appearance.background.kind}
                items={['color', 'gradient', 'image']}
                set={(kind) => {
                  updateLayer('background', { kind, visible: true })
                  if (kind === 'image') {
                    setSection('images')
                    setDestination('background')
                    setQuery('')
                    setCategory('')
                    setPage(0)
                  }
                }}
              />
              {swatch(
                t('Background color', 'Цвет фона'),
                appearance.background.color ?? '#263650',
                (color) => updateLayer('background', { color }),
              )}
              {appearance.background.kind === 'gradient' &&
                swatch(
                  t('Gradient end', 'Второй цвет градиента'),
                  appearance.background.second ?? '#101622',
                  (second) => updateLayer('background', { second }),
                )}
              {appearance.symbol.kind === 'icon' &&
                swatch(
                  t('Icon color', 'Цвет иконки'),
                  appearance.symbol.color ?? '#ffffff',
                  (color) => updateLayer('symbol', { color }),
                )}
              {swatch(
                t('Label backing', 'Подложка подписи'),
                appearance.label.backing ?? '#101622',
                (backing) => updateLayer('label', { backing }),
              )}
              {appearance.label.backing && (
                <button
                  onClick={() => updateLayer('label', { backing: undefined })}
                >
                  {t('Clear label backing', 'Убрать подложку')}
                </button>
              )}
              <label>
                {t('Corner badge', 'Метка в углу')}
                <input
                  maxLength={24}
                  value={appearance.badge.text}
                  onChange={(e) =>
                    updateLayer('badge', {
                      text: e.target.value,
                      visible: true,
                    })
                  }
                />
              </label>
              {(['symbol', 'background'] as const)
                .filter(
                  (key) =>
                    key === 'symbol' || appearance.background.kind === 'image',
                )
                .flatMap((key) =>
                  (['scale', 'x', 'y'] as const).map((field) => (
                    <div key={key + field}>
                      {slider(
                        (key === 'symbol'
                          ? t('Symbol', 'Символ')
                          : t('Background', 'Фон')) +
                          ' · ' +
                          field.toUpperCase(),
                        field === 'scale' ? 20 : 0,
                        field === 'scale' ? 200 : 100,
                        appearance[key][field] ??
                          (field === 'scale'
                            ? key === 'symbol'
                              ? 62
                              : 100
                            : 50),
                        (v) => updateLayer(key, { [field]: v }),
                      )}
                    </div>
                  )),
                )}
            </div>
            <StyleForm
              value={visual.style}
              set={(style) =>
                setVisual({
                  ...visual,
                  style,
                  appearance: {
                    ...appearance,
                    label: {
                      ...appearance.label,
                      visible:
                        style.label === 'hidden'
                          ? false
                          : visual.style.label === 'hidden'
                            ? true
                            : appearance.label.visible,
                    },
                  },
                })
              }
            />
            <label>
              {t('Copy appearance from', 'Копировать оформление из')}
              <select
                aria-label={t(
                  'Copy appearance from',
                  'Копировать оформление из',
                )}
                value={copySource}
                onChange={(e) => setCopySource(e.target.value)}
              >
                <option value="">—</option>
                {peers
                  .filter((p) => p.id !== tile.id)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                {library.presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({t('preset', 'пресет')})
                  </option>
                ))}
              </select>
            </label>
            <div className="button-row">
              <button
                disabled={!copySource}
                onClick={() => {
                  const source =
                    peers.find((p) => p.id === copySource) ??
                    library.presets.find((p) => p.id === copySource)?.visual
                  if (!source) return
                  const background = tileAppearance(source).background
                  setVisual({
                    ...visual,
                    image: undefined,
                    appearance: { ...appearance, background },
                    style: {
                      ...visual.style,
                      fill: source.style.fill,
                      border: source.style.border,
                      radius: source.style.radius,
                      shadow: source.style.shadow,
                    },
                  })
                }}
              >
                {t('Copy background and border', 'Скопировать фон и рамку')}
              </button>
              <button
                disabled={!copySource}
                onClick={() => {
                  const source =
                    peers.find((p) => p.id === copySource) ??
                    library.presets.find((p) => p.id === copySource)?.visual
                  if (source)
                    setVisual(visualOf(applyVisual(shown, source, true)))
                }}
              >
                {t('Copy all appearance', 'Скопировать всё оформление')}
              </button>
            </div>
            <div className="button-row">
              <label>
                {t('Preset name', 'Название пресета')}
                <input
                  maxLength={60}
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                />
              </label>
              <button
                disabled={!presetName.trim() || library.presets.length >= 50}
                onClick={() => {
                  updateLibrary((l) =>
                    l.presets.push({
                      id: id(),
                      name: presetName.trim(),
                      visual: visualOf(visual),
                    }),
                  )
                  setPresetName('')
                }}
              >
                {t('Save preset', 'Сохранить пресет')}
              </button>
            </div>
          </div>
        </details>
        {groupPreview && (
          <section className="appearance-wide stack">
            <h3>{t('Group preview', 'Предпросмотр группы')}</h3>
            <div className="group-appearance-preview">
              {peers
                .filter((p) => p.id !== tile.id && p.group === tile.group)
                .slice(0, 8)
                .map((p) => (
                  <Cover key={p.id} tile={applyVisual(p, visual, copySymbol)} />
                ))}
            </div>
            <Check
              label={t('Include main symbol', 'Включить основной символ')}
              value={copySymbol}
              set={setCopySymbol}
            />
            <div className="button-row">
              <button onClick={() => setGroupPreview(false)}>
                {t('Back', 'Назад')}
              </button>
              <button
                className="primary"
                onClick={() =>
                  save(
                    visual,
                    peers
                      .filter((p) => p.id !== tile.id && p.group === tile.group)
                      .map((p) => applyVisual(p, visual, copySymbol)),
                  )
                }
              >
                {t('Confirm group changes', 'Подтвердить для группы')}
              </button>
            </div>
          </section>
        )}
        <footer className="button-row appearance-wide">
          <button
            className="primary"
            disabled={uploading}
            onClick={() => save(visual, [])}
          >
            {t('Done', 'Готово')}
          </button>
          <button onClick={close}>{t('Cancel', 'Отмена')}</button>
          <button onClick={() => setVisual({ style: {} })}>
            {t('Reset appearance', 'Сбросить оформление')}
          </button>
          {allowGroup &&
            tile.group &&
            peers.some((p) => p.id !== tile.id && p.group === tile.group) && (
              <button
                disabled={uploading}
                onClick={() => setGroupPreview(true)}
              >
                {t('Apply to group', 'Применить к группе')}
              </button>
            )}
        </footer>
      </div>
    </Modal>
  )
}
