import { useState } from 'react'
import { backup, download, inspectFile, type Transfer } from './transfer'
import {
  makeTemplate,
  emptyLibrary,
  id,
  type Deck,
  type Profile,
} from './model'
import { mutateDeck, recover, saveImages } from './storage'
import { Modal, Check, useText } from './ui'
export function TransferUI({
  deck,
  profile,
  close,
  fail,
}: {
  deck: Deck
  profile: Profile
  close: () => void
  fail: (e: unknown) => void
}) {
  const t = useText()
  const [notes, setNotes] = useState(false)
  const [birthdays, setBirthdays] = useState(false)
  const [pending, setPending] = useState<Transfer>()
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
  const apply = (replace: boolean) =>
    void run(async () => {
      if (!pending) return
      if (pending.kind === 'backup') await saveImages(pending.images)
      await mutateDeck((data) => {
        if (pending.kind === 'backup') return pending.deck
        const active = data.profiles.find((p) => p.id === profile.id)
        if (!active) throw new Error('Profile has changed.')
        if (pending.kind === 'night') {
          active.tiles = [...(replace ? [] : active.tiles), ...pending.tiles]
          active.groups = [...(replace ? [] : active.groups), ...pending.groups]
        } else {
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
      close()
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
        <h3>{t('Import preview', 'Предпросмотр импорта')}</h3>
        <input
          type="file"
          accept=".zip,.json"
          aria-label={t('Backup or nightTab file', 'Архив или файл nightTab')}
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            setPending(undefined)
            if (file) void run(async () => setPending(await inspectFile(file)))
          }}
        />
        {pending?.kind === 'night' && (
          <>
            <p>
              {pending.groups.length} {t('groups', 'групп')} ·{' '}
              {pending.tiles.length} {t('tiles', 'плиток')}
            </p>
            <ul>
              {pending.groups.map((g) => (
                <li key={g.id}>
                  {g.name}
                  <ul>
                    {pending.tiles
                      .filter((v) => v.group === g.id)
                      .map((v) => (
                        <li key={v.id}>
                          {v.title} · {v.url}
                        </li>
                      ))}
                  </ul>
                </li>
              ))}
            </ul>
            <p>
              {t('Manual fixes', 'Ручные правки')}: {pending.issues.length}
            </p>
            {pending.issues.length > 0 && (
              <ul>
                {pending.issues.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            )}
            <p>
              {t(
                'Theme and unsupported nightTab effects require manual setup.',
                'Тему и неподдерживаемые эффекты nightTab нужно настроить вручную.',
              )}
            </p>
            <button disabled={busy} onClick={() => apply(false)}>
              {t('Merge into current profile', 'Объединить в текущем профиле')}
            </button>
            <button disabled={busy} onClick={() => apply(true)}>
              {t('Replace tiles and groups', 'Заменить плитки и группы')}
            </button>
          </>
        )}
        {pending?.kind === 'backup' && (
          <>
            <p>
              {pending.deck.profiles.length} {t('profiles', 'профилей')} ·{' '}
              {pending.deck.profiles.reduce((n, p) => n + p.tiles.length, 0)}{' '}
              {t('tiles', 'плиток')} · {pending.images.size}{' '}
              {t('images', 'изображений')} · {pending.deck.notes.length}{' '}
              {t('notes', 'заметок')} · {pending.deck.birthdays.length}{' '}
              {t('birthdays', 'дней рождения')}
            </p>
            <button disabled={busy} onClick={() => apply(true)}>
              {t(
                'Restore and replace workspace',
                'Восстановить с заменой пространства',
              )}
            </button>
          </>
        )}
        {pending?.kind === 'tabdeck-template' && (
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
            <button disabled={busy} onClick={() => apply(false)}>
              {t('Apply template', 'Применить шаблон')}
            </button>
          </>
        )}
        <button
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await recover()
              close()
            })
          }
        >
          {t('Restore recovery point', 'Вернуть точку восстановления')}
        </button>
      </section>
    </Modal>
  )
}
