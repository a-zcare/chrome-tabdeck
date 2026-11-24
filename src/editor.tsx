import { useState, type ReactNode } from 'react'
import type { Tile, Group, Profile, Note } from './model'
import { id, safeURL } from './model'
import { saveImages, validateImage } from './storage'
import { Cover, Check, StyleForm, Modal, tags, useText } from './ui'
import gallery from './gallery.json'

export function TileEditor({
  tile,
  profile,
  close,
  save,
  remove,
  bookmarks,
  profiles,
}: {
  tile: Tile
  profile: Profile
  close: () => void
  save: (tile: Tile, profileId: string) => void
  remove: () => void
  bookmarks: { title: string; url: string }[]
  profiles: Profile[]
}) {
  const t = useText()
  const [value, set] = useState(tile)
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
      await validateImage(file)
      setFile(file)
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
        save({ ...entry, image: { local: key } }, target)
      } else save(entry, target)
    } catch {
      setError(
        t('Image could not be saved.', 'Не удалось сохранить изображение.'),
      )
    } finally {
      setBusy(false)
    }
  }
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
                        ? t('Personal', 'Личное')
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
        </div>
        <div
          className="image-edit"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            void upload(e.dataTransfer.files[0])
          }}
        >
          <Cover tile={value} preview={file} />
          <div>
            <label>
              {t(
                'Choose or drop an image',
                'Выберите или перетащите изображение',
              )}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                onChange={(e) => void upload(e.target.files?.[0])}
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setFile(undefined)
                update({ image: undefined })
              }}
            >
              {t('Remove image', 'Убрать изображение')}
            </button>
            <details>
              <summary>{t('Built-in gallery', 'Встроенная галерея')}</summary>
              <div className="gallery">
                {gallery.map((name) => (
                  <button
                    key={name}
                    type="button"
                    aria-label={name}
                    onClick={() => {
                      setFile(undefined)
                      update({ image: { gallery: name } })
                    }}
                  >
                    <img src={'gallery/' + name} alt="" loading="lazy" />
                  </button>
                ))}
              </div>
            </details>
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
        <footer>
          <button
            type="submit"
            className="primary"
            disabled={
              busy || Boolean(duplicate.length + matching.length && !ack)
            }
          >
            {t('Save tile', 'Сохранить плитку')}
          </button>
          {profile.tiles.some((v) => v.id === tile.id) && (
            <button type="button" onClick={remove}>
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
        <StyleForm
          full={false}
          value={value.style}
          set={(style) => set({ ...value, style })}
        />
        <footer>
          <button className="primary">
            {t('Save group', 'Сохранить группу')}
          </button>
          {remove && (
            <button type="button" onClick={remove}>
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
        <footer>
          <button className="primary">
            {t('Save note', 'Сохранить заметку')}
          </button>
          {remove && (
            <button type="button" onClick={remove}>
              {t('Delete note', 'Удалить заметку')}
            </button>
          )}
        </footer>
      </form>
    </Modal>
  )
}
