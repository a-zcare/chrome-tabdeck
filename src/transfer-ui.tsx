import { useState } from 'react'
import { backup, parseBackup } from './transfer'
import { download } from './file-download'
import type { Deck } from './model'
import { mutateDeck, readDeck, recover, saveImages } from './storage'
import { Check, Modal, useText } from './ui'

export type BackupAction = 'export' | 'restore'

export function TransferUI({ action, close }: { action: BackupAction; close: () => void }) {
  const t = useText()
  const [notes, setNotes] = useState(true)
  const [birthdays, setBirthdays] = useState(true)
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof parseBackup>>>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<'restored' | 'undone'>()
  const run = async (work: () => Promise<void>, fallback: string) => {
    setBusy(true)
    setError('')
    try { await work() }
    catch (error) {
      const message = error instanceof Error ? error.message : ''
      setError(message === 'Unsupported Top Deck backup version.'
        ? t('This backup version is unsupported.', 'Версия резервной копии не поддерживается.')
        : fallback)
    } finally { setBusy(false) }
  }
  const counts = (deck: Deck) => [
    [t('Profiles', 'Профили'), deck.profiles.length],
    [t('Tiles', 'Плитки'), deck.profiles.reduce((sum, profile) => sum + profile.tiles.length, 0)],
    [t('Groups', 'Группы'), deck.profiles.reduce((sum, profile) => sum + profile.groups.length, 0)],
    [t('Notes', 'Заметки'), deck.notes.length],
    [t('Local events', 'Локальные события'), deck.localEvents?.length ?? 0],
    [t('Calendar files', 'Файлы календаря'), deck.calendarFiles?.length ?? 0],
  ] as const
  return <Modal title={action === 'export' ? t('Export Top Deck', 'Экспорт Top Deck') : t('Restore Top Deck', 'Восстановление Top Deck')} close={() => { if (!busy) close() }}>
    <section className="stack backup-flow" aria-busy={busy}>
      {error && <p className="notice" role="alert">{error}</p>}
      {action === 'export' ? <>
        <p>{t('Download your workspace, settings, local calendar and images as a ZIP file.', 'Скачайте рабочее пространство, настройки, локальный календарь и изображения в ZIP.')}</p>
        <Check label={t('Include notes', 'Включить заметки')} value={notes} set={setNotes} />
        <Check label={t('Include birthdays', 'Включить дни рождения')} value={birthdays} set={setBirthdays} />
        <button className="primary" disabled={busy} onClick={() => void run(async () => {
          download('top-deck-backup.zip', Uint8Array.from(await backup(await readDeck(), notes, birthdays)), 'application/zip')
        }, t('Export failed. Check that your local images are available.', 'Не удалось создать архив. Проверьте доступность локальных изображений.'))}>
          {t('Download backup ZIP', 'Скачать архив ZIP')}
        </button>
      </> : result ? <>
        <p role="status">{result === 'restored' ? t('Workspace restored', 'Рабочее пространство восстановлено') : t('Previous workspace restored', 'Предыдущее рабочее пространство восстановлено')}</p>
        <div className="button-row">
          {result === 'restored' && <button disabled={busy} onClick={() => void run(async () => {
            await recover()
            setResult('undone')
          }, t('Could not restore the recovery point.', 'Не удалось вернуть точку восстановления.'))}>{t('Undo restore', 'Отменить восстановление')}</button>}
          <button disabled={busy} onClick={close}>{t('Done', 'Готово')}</button>
        </div>
      </> : <>
        <label>{t('Top Deck backup file', 'Файл резервной копии Top Deck')}
          <input type="file" accept=".zip,application/zip" disabled={busy} onChange={(event) => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            setPreview(undefined)
            if (file) void run(async () => {
              if (file.size > 160_000_000) throw new Error()
              setPreview(await parseBackup(new Uint8Array(await file.arrayBuffer())))
            }, t('Choose an intact Top Deck or TabDeck backup ZIP (up to 160 MB).', 'Выберите целый ZIP-архив Top Deck или TabDeck размером до 160 МБ.'))
          }} />
        </label>
        {preview && <>
          <h3>{t('Restore preview', 'Предпросмотр восстановления')}</h3>
          <p>{t('Top Deck / TabDeck backup format', 'Формат копии Top Deck / TabDeck')} · v{preview.version}</p>
          <dl className="backup-counts">
            {[...counts(preview.deck), [t('Images', 'Изображения'), preview.images.size] as const].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
          </dl>
          <p>{t('Restoring replaces all Top Deck profiles, settings and local calendar data. Chrome bookmarks stay in Chrome. You can undo the restore using the recovery point.', 'Восстановление заменит все профили, настройки и локальный календарь Top Deck. Закладки Chrome остаются в браузере. Восстановление можно отменить через точку восстановления.')}</p>
          <button className="primary" disabled={busy} onClick={() => void run(async () => {
            await saveImages(preview.images)
            await mutateDeck(() => preview.deck, true)
            setResult('restored')
          }, t('Restore failed. Your current workspace is still available.', 'Восстановление не удалось. Текущее рабочее пространство доступно.'))}>{t('Restore and replace workspace', 'Восстановить и заменить рабочее пространство')}</button>
        </>}
      </>}
    </section>
  </Modal>
}
