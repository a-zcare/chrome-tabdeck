import { useState } from 'react'
import { backup, download, type Transfer } from './transfer'
import {
  makeTemplate,
  emptyLibrary,
  id,
  type Deck,
  type Profile,
} from './model'
import { mutateDeck, recover, saveImages } from './storage'
import { ImportSource, type Format } from './import-source'
import {
  duplicateCount,
  mergeLinks,
  type Imported,
  type DuplicateRule,
} from './import-links'
import { prepareArtwork } from './picture-upload'
import { Modal, Check, Options, useText } from './ui'
export function TransferUI({
  deck,
  profile,
  close,
  fail,
  initial = 'auto',
}: {
  deck: Deck
  profile: Profile
  close: () => void
  fail: (e: unknown) => void
  initial?: Format
}) {
  const t = useText()
  const [notes, setNotes] = useState(false)
  const [birthdays, setBirthdays] = useState(false)
  const [pending, setPending] = useState<Transfer>()
  const [links, setLinks] = useState<Imported>()
  const [rule, setRule] = useState<DuplicateRule>('skip')
  const [excluded, setExcluded] = useState(new Set<string>())
  const [attachments, setAttachments] = useState(
    new Map<string, { id: string; blob: Blob }>(),
  )
  const [profileName, setProfileName] = useState('')
  const [limit, setLimit] = useState(25)
  const [summary, setSummary] = useState<{ imported: number; skipped: number; updated: number; undone?: boolean }>()
  const preview = links ?? (pending?.kind === 'night' ? pending : undefined)
  const unsupported =
    preview?.issues.filter((issue) => /URL$|unsupported value$/.test(issue))
      .length ?? 0
  const included = preview?.tiles.filter((tile) => !excluded.has(tile.id)) ?? []
  const resetPreview = () => {
    setExcluded(new Set())
    setAttachments(new Map())
    setLimit(25)
  }
  const [busy, setBusy] = useState(false)
  const run = async (work: () => Promise<void>) => {
    setBusy(true)
    try {
      await work()
    } catch {
      fail(
        t(
          'Transfer failed. Check the file format or recovery point and try again.',
          'Не удалось перенести данные. Проверьте формат файла или наличие точки восстановления.',
        ),
      )
    } finally {
      setBusy(false)
    }
  }
  const apply = (mode: 'merge' | 'replace' | 'new') =>
    void run(async () => {
      if (!pending && !preview) return
      const outcome = { imported: 0, skipped: 0, updated: 0 }
      if (preview && attachments.size) {
        await saveImages(
          new Map(
            included.flatMap((tile) => {
              const attached = attachments.get(tile.id)
              return attached ? [[attached.id, attached.blob]] : []
            }),
          ),
        )
      }
      if (pending?.kind === 'backup') await saveImages(pending.images)
      await mutateDeck((data) => {
        if (pending?.kind === 'backup') {
          outcome.imported = pending.deck.profiles.reduce((sum, p) => sum + p.tiles.length, 0)
          return pending.deck
        }
        const active = data.profiles.find((p) => p.id === profile.id)
        if (!active) throw new Error('Profile has changed.')
        if (preview) {
          const destination: Profile =
            mode === 'new'
              ? {
                  ...structuredClone(active),
                  id: id(),
                  name: profileName.trim(),
                  tiles: [],
                  groups: [],
                }
              : active
          const applied = mergeLinks(
            destination,
            {
              ...preview,
              tiles: included.map((tile) => {
                const attached = attachments.get(tile.id)
                return attached
                  ? { ...tile, image: { local: attached.id } }
                  : tile
              }),
            },
            rule,
            mode === 'replace',
          )
          outcome.imported = applied.added + applied.updated
          outcome.updated = applied.updated
          outcome.skipped = applied.skipped + preview.tiles.length - included.length + unsupported
          if (mode === 'new') {
            data.profiles.push(destination)
            data.active = destination.id
          }
        } else if (pending?.kind === 'tabdeck-template') {
          const { theme, layout, compact, panels } = pending
          Object.assign(active, { theme, layout, compact, panels })
          if (pending.tilePresets?.length) {
            const library = (data.visualLibrary ??= emptyLibrary())
            const offset = library.presets.length
            library.presets.push(
              ...pending.tilePresets
                .slice(0, 50 - offset)
                .map((visual, index) => ({
                  id: id(),
                  name:
                    t('Imported style', 'Импортированный стиль') +
                    ' ' +
                    (offset + index + 1),
                  visual,
                })),
            )
          }
        }
        return data
      }, true)
      if (pending?.kind === 'tabdeck-template' && !preview) close()
      else setSummary(outcome)
    })
  return (
    <Modal
      title={t('Import & backup', 'Импорт и резервные копии')}
      close={close}
    >
      <section className="stack">
        <h3>{t('Export', 'Экспорт')}</h3>
        <Check
          label={t('Include notes', 'Включить заметки')}
          value={notes}
          set={setNotes}
        />
        <Check
          label={t('Include birthdays', 'Включить дни рождения')}
          value={birthdays}
          set={setBirthdays}
        />
        <div className="button-row">
          <button
            disabled={busy}
            onClick={() =>
              void run(async () =>
                download(
                  'tabdeck-backup.zip',
                  Uint8Array.from(await backup(deck, notes, birthdays)),
                  'application/zip',
                ),
              )
            }
          >
            {t('Download backup ZIP', 'Скачать архив ZIP')}
          </button>
          <button
            disabled={busy}
            onClick={() =>
              download(
                'tabdeck-template.json',
                JSON.stringify(
                  makeTemplate(profile, deck.visualLibrary?.presets),
                  null,
                  2,
                ),
                'application/json',
              )
            }
          >
            {t('Export appearance template', 'Экспорт шаблона оформления')}
          </button>
        </div>
        {!summary && <h3>{t('Import preview', 'Предпросмотр импорта')}</h3>}
        {!summary && <ImportSource
          deck={deck}
          profileId={profile.id}
          initial={initial}
          busy={busy}
          run={run}
          setPending={(value) => {
            setPending(value)
            setSummary(undefined)
            resetPreview()
          }}
          setLinks={(value) => {
            setLinks(value)
            setSummary(undefined)
            resetPreview()
          }}
        />}
        {summary && (
          <section className="stack" role="status" aria-live="polite">
            <h3>{summary.undone ? t('Import undone', 'Импорт отменён') : t('Import complete', 'Импорт завершён')}</h3>
            <p>{t('Imported', 'Перенесено')}: {summary.imported} · {t('Skipped', 'Пропущено')}: {summary.skipped}{summary.updated ? ` · ${t('Updated', 'Обновлено')}: ${summary.updated}` : ''}</p>
            <div className="button-row">
              {!summary.undone && <button onClick={() => void run(async () => { await recover(); setSummary((current) => current ? { ...current, undone: true } : current) })}>{t('Undo import', 'Отменить импорт')}</button>}
              <button onClick={close}>{t('Close import summary', 'Закрыть сводку')}</button>
            </div>
          </section>
        )}
        {!summary && preview && (
          <>
            <p>
              {preview.groups.length} {t('groups', 'групп')} · {included.length}{' '}
              {t('tiles', 'плиток')} ·{' '}
              {
                included.filter(
                  (tile) =>
                    tile.image ||
                    tile.appearance?.symbol.image ||
                    tile.appearance?.background.image ||
                    attachments.has(tile.id) ||
                    preview.external[tile.id],
                ).length
              }{' '}
              {t('images', 'изображений')} · {t('Duplicates', 'Дубликаты')}:{' '}
              {duplicateCount(included, profile.tiles)}
            </p>
            <div className="import-table">
              <ul>
                {preview.tiles.slice(0, limit).map((tile) => (
                  <li key={tile.id}>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={!excluded.has(tile.id)}
                        onChange={(e) => {
                          const next = new Set(excluded)
                          if (e.target.checked) next.delete(tile.id)
                          else next.add(tile.id)
                          setExcluded(next)
                        }}
                      />
                      {tile.title} · {tile.url}{' '}
                      {preview.groups.find((g) => g.id === tile.group)?.name &&
                        ' · ' +
                          preview.groups.find((g) => g.id === tile.group)?.name}
                    </label>
                  </li>
                ))}
              </ul>
            </div>
            {preview.tiles.length > limit && (
              <button onClick={() => setLimit(limit + 25)}>
                {t('Show more links', 'Показать ещё ссылки')}
              </button>
            )}
            <p>
              {t('Manual fixes', 'Ручные правки')}: {preview.issues.length} ·{' '}
              {t('Unsupported', 'Неподдерживаемые')}: {unsupported} ·{' '}
              {t('Errors and image issues', 'Ошибки и проблемы с картинками')}:{' '}
              {preview.issues.length - unsupported}
            </p>
            {!!preview.issues.length && (
              <details>
                <summary>
                  {t(
                    'Unsupported records and errors',
                    'Неподдерживаемые записи и ошибки',
                  )}
                </summary>
                <ul>
                  {preview.issues.slice(0, 100).map((issue, i) => (
                    <li key={i}>{issue}</li>
                  ))}
                </ul>
              </details>
            )}
            {pending?.kind === 'night' && (
              <p>
                {t(
                  'Theme and unsupported nightTab effects require manual setup.',
                  'Тему и неподдерживаемые эффекты nightTab нужно настроить вручную.',
                )}
              </p>
            )}
            {!!Object.keys(preview.external).length && (
              <details>
                <summary>
                  {t('External pictures', 'Внешние изображения')} ·{' '}
                  {Object.keys(preview.external).length}
                </summary>
                <p>
                  {t(
                    'Open a source to save its image, then attach a local copy below.',
                    'Откройте источник, сохраните изображение и прикрепите локальную копию ниже.',
                  )}
                </p>
                <div className="import-table">
                  {included
                    .filter((tile) => preview.external[tile.id])
                    .map((tile) => (
                      <div className="item-row" key={tile.id}>
                        <a
                          href={preview.external[tile.id]}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {tile.title} ↗
                        </a>
                        <input
                          aria-label={
                            t('Local copy', 'Локальная копия') +
                            ' · ' +
                            tile.title
                          }
                          type="file"
                          accept="image/*"
                          disabled={busy}
                          onChange={(e) => {
                            const file = e.target.files?.[0]
                            e.target.value = ''
                            if (file)
                              void run(async () => {
                                const blob = await prepareArtwork(file)
                                setAttachments((prev) =>
                                  new Map(prev).set(tile.id, {
                                    id: id(),
                                    blob,
                                  }),
                                )
                              })
                          }}
                        />
                        {attachments.has(tile.id) && '✓'}
                      </div>
                    ))}
                </div>
              </details>
            )}
            <Options
              label={t('Duplicate rule', 'Правило дубликатов')}
              value={rule}
              items={['skip', 'both', 'update']}
              set={setRule}
            />
            <div className="button-row">
              <button
                disabled={busy || !included.length}
                onClick={() => apply('merge')}
              >
                {t(
                  'Merge into current profile',
                  'Объединить в текущем профиле',
                )}
              </button>
              <button
                disabled={busy || !included.length}
                onClick={() => apply('replace')}
              >
                {t('Replace tiles and groups', 'Заменить плитки и группы')}
              </button>
            </div>
            <label>
              {t('New profile name', 'Имя нового профиля')}
              <input
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                maxLength={64}
              />
            </label>
            <button
              disabled={busy || !included.length || !profileName.trim()}
              onClick={() => apply('new')}
            >
              {t('Import into a new profile', 'Импортировать в новый профиль')}
            </button>
          </>
        )}
        {!summary && pending?.kind === 'backup' && (
          <>
            <p>
              {pending.deck.profiles.length} {t('profiles', 'профилей')} ·{' '}
              {pending.deck.profiles.reduce((n, p) => n + p.tiles.length, 0)}{' '}
              {t('tiles', 'плиток')} · {pending.images.size}{' '}
              {t('images', 'изображений')} · {pending.deck.notes.length}{' '}
              {t('notes', 'заметок')} · {pending.deck.birthdays.length}{' '}
              {t('birthdays', 'дней рождения')}
            </p>
            <button disabled={busy} onClick={() => apply('replace')}>
              {t(
                'Restore and replace workspace',
                'Восстановить с заменой пространства',
              )}
            </button>
          </>
        )}
        {!summary && pending?.kind === 'tabdeck-template' && (
          <>
            {!!pending.tilePresets?.length && (
              <p>
                {t('Tile styles', 'Стили плиток')}: {pending.tilePresets.length}
              </p>
            )}
            <p>
              {pending.theme.mode} · {pending.layout} · {pending.compact}
            </p>
            <div className="swatches">
              {[pending.theme.bg, pending.theme.ink, pending.theme.accent].map(
                (x, i) => (
                  <span key={i} style={{ background: x }} />
                ),
              )}
            </div>
            <button disabled={busy} onClick={() => apply('merge')}>
              {t('Apply template', 'Применить шаблон')}
            </button>
          </>
        )}
        {!summary && <button
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await recover()
              close()
            })
          }
        >
          {t('Restore recovery point', 'Вернуть точку восстановления')}
        </button>}
      </section>
    </Modal>
  )
}
