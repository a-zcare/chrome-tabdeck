import { lazy, Suspense, useState, type ReactNode } from 'react'
import type { Tile, Group, Profile, Note, VisualLibrary } from './model'
import { id, safeURL } from './model'
import { saveImages } from './storage'
import { Cover, Check, StyleForm, Modal, tags, useText } from './ui'
import { prepareArtwork } from './picture-upload'
import { suggestLogo } from './logo-suggestion'
import { tileAppearance } from './appearance'
const AppearanceEditor = lazy(() => import('./appearance-editor'))

export function TileEditor({
  tile,
  profile,
  close,
  save,
  remove,
  bookmarks,
  profiles,
  library,
  updateLibrary,
}: {
  tile: Tile
  profile: Profile
  close: () => void
  save: (tile: Tile, profileId: string) => void
  remove: () => void
  bookmarks: { title: string; url: string }[]
  profiles: Profile[]
  library: VisualLibrary
  updateLibrary: (change: (library: VisualLibrary) => void) => void
}) {
  const t = useText()
  const [appearanceOpen, setAppearanceOpen] = useState(false)
  const [value, set] = useState(tile)
  const [filename, setFilename] = useState('')
  const [file, setFile] = useState<Blob>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [ack, setAck] = useState(false)
  const [target, setTarget] = useState(profile.id)
  const chosen = profiles.find((p) => p.id === target) ?? profile
  const update = (change: Partial<Tile>) => set({ ...value, ...change })
  const upload = async (file: File | undefined) => {
    if (!file) return
    try {
      setFile(await prepareArtwork(file))
      setFilename(file.name.slice(0, 180))
      setError('')
    } catch {
      setError(
        t(
          'Invalid image or file over 20 MB.',
          'Недопустимое изображение или файл больше 20 МБ.',
        ),
      )
    }
  }
  const duplicate = chosen.tiles.filter(
    (other) => other.id !== tile.id && sameURL(other.url, value.url),
  )
  const logo = suggestLogo(value.url)
  const matching = bookmarks.filter((other) => sameURL(other.url, value.url))
  const submit = async () => {
    if (!value.title.trim() || (!value.note && !safeURL(value.url))) {
      setError(
        t(
          'Enter a name and an HTTP(S) URL.',
          'Введите название и адрес HTTP(S).',
        ),
      )
      return
    }
    if ((duplicate.length || matching.length) && !ack) return
    setBusy(true)
    const entry = target === profile.id ? value : { ...value, id: id() }
    try {
      if (file) {
        const key = id()
        await saveImages(new Map([[key, file]]))
        updateLibrary((l) => l.images.push({ id: key, name: filename }))
        save({ ...entry, image: { local: key }, appearance: undefined }, target)
      } else save(entry, target)
    } catch {
      setError(
        t('Image could not be saved.', 'Не удалось сохранить изображение.'),
      )
    } finally {
      setBusy(false)
    }
  }
  if (appearanceOpen)
    return (
      <Suspense
        fallback={
          <Modal
            title={t('Tile appearance', 'Оформление плитки')}
            close={() => setAppearanceOpen(false)}
          >
            {t('Loading…', 'Загрузка…')}
          </Modal>
        }
      >
        <AppearanceEditor
          tile={value}
          library={library}
          peers={chosen.tiles}
          allowGroup={false}
          close={() => setAppearanceOpen(false)}
          updateLibrary={updateLibrary}
          save={(visual) => {
            setFile(undefined)
            update(visual)
            setAppearanceOpen(false)
          }}
        />
      </Suspense>
    )
  return (
    <Modal title={t('Tile', 'Плитка')} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div className="form-grid">
          <label>
            {t('Name', 'Название')}
            <input
              value={value.title}
              onChange={(e) => update({ title: e.target.value })}
            />
          </label>
          <label>
            {t('Display caption', 'Подпись плитки')}
            <input
              value={value.caption ?? ''}
              placeholder={value.title}
              onChange={(e) => update({ caption: e.target.value || undefined })}
            />
          </label>
          {!value.note && (
            <label>
              URL
              <input
                type="url"
                value={value.url}
                onChange={(e) => {
                  update({ url: e.target.value })
                  setAck(false)
                }}
              />
            </label>
          )}
          <label>
            {t('Save to profile', 'Сохранить в профиль')}
            <select
              value={target}
              onChange={(e) => {
                setTarget(e.target.value)
                update({
                  group: e.target.value === profile.id ? tile.group : undefined,
                })
                setAck(false)
              }}
            >
              {profiles.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name === 'work'
                    ? t('Work', 'Работа')
                    : p.name === 'study'
                      ? t('Study', 'Учёба')
                      : p.name === 'personal'
                        ? t('Home', 'Дом')
                        : p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('Group', 'Группа')}
            <select
              aria-label={t('Group', 'Группа')}
              value={value.group ?? ''}
              onChange={(e) => update({ group: e.target.value || undefined })}
            >
              <option value="">{t('Ungrouped', 'Без группы')}</option>
              {chosen.groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('Tags', 'Теги')}
            <input
              defaultValue={value.tags.join(', ')}
              onChange={(e) => update({ tags: tags(e.target.value) })}
            />
          </label>
          <Check
            label={t('Favorite', 'Избранное')}
            value={value.favorite}
            set={(favorite) => update({ favorite })}
          />
          <Check
            label={t('Read later', 'На потом')}
            value={value.later}
            set={(later) => update({ later })}
          />
          <Check
            label={t('Open in a new tab', 'Открывать в новой вкладке')}
            value={value.blank}
            set={(blank) => update({ blank })}
          />
          <label>{t('Tile size override','Размер плитки')}<select aria-label={t('Tile size override','Размер плитки')} value={value.sizing?.size ?? 'inherit'} onChange={(e)=>update({sizing:e.target.value==='inherit'?undefined:{...value.sizing,size:e.target.value as NonNullable<Tile['sizing']>['size']}})}><option value="inherit">{t('Inherit','Наследовать')}</option>{(['small','medium','large','custom'] as const).map((size)=><option value={size} key={size}>{t(size==='small'?'Small':size==='medium'?'Medium':size==='large'?'Large':'Custom',size==='small'?'Маленькая':size==='medium'?'Средняя':size==='large'?'Большая':'Своя')}</option>)}</select></label>
          {value.sizing?.size==='custom'&&<div className="form-grid">{(['width','height','gap'] as const).map((key)=><label key={key}>{t(key==='width'?'Width':key==='height'?'Height':'Spacing',key==='width'?'Ширина':key==='height'?'Высота':'Отступ')}<input type="number" min={key==='gap'?0:48} max={280} value={value.sizing?.[key]??(key==='gap'?9:96)} onChange={(e)=>update({sizing:{...value.sizing,[key]:Math.max(key==='gap'?0:48,Math.min(280,+e.target.value||48))}})}/></label>)}<button type="button" onClick={()=>update({sizing:undefined})}>{t('Reset to inherited','Сбросить к наследуемому')}</button></div>}
        </div>
        <div
          className="image-edit"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            void upload(e.dataTransfer.files[0])
          }}
        >
          <Cover
            tile={file ? { ...value, appearance: undefined } : value}
            preview={file}
          />
          <div>
            <label>
              {t(
                'Choose or drop an image',
                'Выберите или перетащите изображение',
              )}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/svg+xml"
                onChange={(e) => void upload(e.target.files?.[0])}
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setFile(undefined)
                update({ image: undefined, appearance: undefined })
              }}
            >
              {t('Remove image', 'Убрать изображение')}
            </button>
            {logo && !file && (
              <button
                type="button"
                onClick={() => {
                  const appearance = tileAppearance(value)
                  update({
                    image: undefined,
                    appearance: {
                      ...appearance,
                      symbol: { kind: 'logo', asset: logo.id, visible: true },
                    },
                  })
                }}
              >
                {t('Use suggested logo', 'Выбрать логотип по адресу')} ·{' '}
                {logo.name}
              </button>
            )}
            <button type="button" onClick={() => setAppearanceOpen(true)}>
              {t('Appearance', 'Оформление')}
            </button>
          </div>
        </div>
        <StyleForm value={value.style} set={(style) => update({ style })} />
        {duplicate.length + matching.length > 0 && (
          <div className="notice">
            <p>
              {t('Matches', 'Совпадения')}:{' '}
              {[...duplicate, ...matching].map((d) => d.title).join(', ')}
            </p>
            {duplicate.length > 0 && (
              <button type="button" onClick={close}>
                {t('Keep the existing tile', 'Оставить существующую плитку')}
              </button>
            )}
            <Check
              label={t('Save a separate tile', 'Сохранить отдельную плитку')}
              value={ack}
              set={setAck}
            />
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        <footer className="dialog-actions">
          <button
            type="submit"
            className="primary"
            disabled={
              busy || Boolean(duplicate.length + matching.length && !ack)
            }
          >
            {t('Save tile', 'Сохранить плитку')}
          </button>
          <button type="button" onClick={close}>{t('Cancel', 'Отмена')}</button>
          {profile.tiles.some((v) => v.id === tile.id) && (
            <button className="danger" type="button" onClick={remove}>
              {t('Delete tile', 'Удалить плитку')}
            </button>
          )}
        </footer>
      </form>
    </Modal>
  )
}
function sameURL(a: string, b: string) {
  if (!safeURL(a) || !safeURL(b)) return false
  const first = new URL(a),
    second = new URL(b)
  first.hash = ''
  second.hash = ''
  return first.href === second.href
}
export function GroupEditor({
  group,
  notes,
  close,
  save,
  remove,
}: {
  group: Group
  notes: Note[]
  close: () => void
  save: (g: Group) => void
  remove?: () => void
}) {
  const t = useText()
  const [value, set] = useState(group)
  return (
    <Modal title={t('Group', 'Группа')} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save(value)
        }}
      >
        <label>
          {t('Name', 'Название')}
          <input
            required
            value={value.name}
            onChange={(e) => set({ ...value, name: e.target.value })}
          />
        </label>
        <label>
          {t('Attached note', 'Прикреплённая заметка')}
          <select
            value={value.note ?? ''}
            onChange={(e) =>
              set({ ...value, note: e.target.value || undefined })
            }
          >
            <option value="">—</option>
            {notes.map((n) => (
              <option key={n.id} value={n.id}>
                {n.title}
              </option>
            ))}
          </select>
        </label>
        <label>{t('Group tile size override','Размер плиток группы')}<select aria-label={t('Group tile size override','Размер плиток группы')} value={value.sizing?.size ?? 'inherit'} onChange={(e)=>set({...value,sizing:e.target.value==='inherit'?undefined:{...value.sizing,size:e.target.value as NonNullable<Group['sizing']>['size']}})}><option value="inherit">{t('Inherit','Наследовать')}</option>{(['small','medium','large','custom'] as const).map((size)=><option value={size} key={size}>{t(size==='small'?'Small':size==='medium'?'Medium':size==='large'?'Large':'Custom',size==='small'?'Маленькая':size==='medium'?'Средняя':size==='large'?'Большая':'Своя')}</option>)}</select></label>
        {value.sizing?.size==='custom'&&<div className="form-grid">{(['width','height','gap'] as const).map((key)=><label key={key}>{t(key==='width'?'Width':key==='height'?'Height':'Spacing',key==='width'?'Ширина':key==='height'?'Высота':'Отступ')}<input type="number" min={key==='gap'?0:48} max={280} value={value.sizing?.[key]??(key==='gap'?9:96)} onChange={(e)=>set({...value,sizing:{...value.sizing,[key]:Math.max(key==='gap'?0:48,Math.min(280,+e.target.value||48))}})}/></label>)}<button type="button" onClick={()=>set({...value,sizing:undefined})}>{t('Reset to inherited','Сбросить к наследуемому')}</button></div>}
        <StyleForm
          full={false}
          value={value.style}
          set={(style) => set({ ...value, style })}
        />
        <footer className="dialog-actions">
          <button className="primary">
            {t('Save group', 'Сохранить группу')}
          </button>
          <button type="button" onClick={close}>{t('Cancel', 'Отмена')}</button>
          {remove && (
            <button className="danger" type="button" onClick={remove}>
              {t('Ungroup tiles', 'Разгруппировать плитки')}
            </button>
          )}
        </footer>
      </form>
    </Modal>
  )
}
export function NoteEditor({
  note,
  close,
  save,
  remove,
  children,
}: {
  note: Note
  close: () => void
  save: (n: Note, pin: boolean) => void
  remove?: () => void
  children?: ReactNode
}) {
  const t = useText()
  const [value, set] = useState(note)
  const [pin, setPin] = useState(false)
  return (
    <Modal title={t('Note', 'Заметка')} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save(value, pin)
        }}
      >
        <label>
          {t('Title', 'Название')}
          <input
            required
            value={value.title}
            onChange={(e) => set({ ...value, title: e.target.value })}
          />
        </label>
        <label>
          {t('Text', 'Текст')}
          <textarea
            value={value.body}
            onChange={(e) => set({ ...value, body: e.target.value })}
          />
        </label>
        <label>
          {t('Tags', 'Теги')}
          <input
            defaultValue={value.tags.join(', ')}
            onChange={(e) => set({ ...value, tags: tags(e.target.value) })}
          />
        </label>
        <Check
          label={t('Pin as a tile', 'Закрепить плиткой')}
          value={pin}
          set={setPin}
        />
        {children}
        <footer className="dialog-actions">
          <button className="primary">
            {t('Save note', 'Сохранить заметку')}
          </button>
          <button type="button" onClick={close}>{t('Cancel', 'Отмена')}</button>
          {remove && (
            <button className="danger" type="button" onClick={remove}>
              {t('Delete note', 'Удалить заметку')}
            </button>
          )}
        </footer>
      </form>
    </Modal>
  )
}
