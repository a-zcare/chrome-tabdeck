import { useState } from 'react'
import {
  fromChrome,
  fromLinks,
  fromProfile,
  parseHTML,
  delimited,
  jsonTables,
  mapLinks,
  mappingFields,
  type Imported,
  type Mapping,
  type Table,
} from './import-links'
import { inspectFile, parseBackup, type Transfer } from './transfer'
import { Options, useText } from './ui'
import type { Deck } from './model'

const formats = [
  'auto',
  'nightTab',
  'HTML',
  'JSON',
  'CSV',
  'TSV',
  'ZIP',
  'Chrome',
  'URLs',
  'Top Deck',
] as const
export type Format = (typeof formats)[number]
export function ImportSource({
  deck,
  profileId,
  initial,
  busy,
  run,
  setPending,
  setLinks,
}: {
  deck: Deck
  profileId: string
  initial: Format
  busy: boolean
  run: (work: () => Promise<void>) => Promise<void>
  setPending: (value?: Transfer) => void
  setLinks: (value?: Imported) => void
}) {
  const t = useText()
  const [format, setFormat] = useState<Format>(initial)
  const [tables, setTables] = useState<Record<string, Table>>({})
  const [tableKey, setTableKey] = useState('')
  const [mapping, setMapping] = useState<Mapping>({})
  const [urls, setUrls] = useState('')
  const [folder, setFolder] = useState('')
  const [tree, setTree] = useState<chrome.bookmarks.BookmarkTreeNode[]>([])
  const [selected, setSelected] = useState(new Set<string>())
  const [sourceProfile, setSourceProfile] = useState('')
  const reset = () => {
    setPending()
    setLinks()
    setTables({})
    setTableKey('')
    setMapping({})
  }
  const selectTable = (key: string, table: Table) => {
    setTableKey(key)
    const hints = {
      url: /^(url|uri|link|address|value|href)$/i,
      title: /^(title|name)$/i,
      folder: /^(folder|collection|group|path|@parent)$/i,
      tags: /^tags?$/i,
      label: /^(caption|label)$/i,
      image: /^(image|cover|icon)$/i,
      order: /^(order|position|index)$/i,
    }
    setMapping(
      Object.fromEntries(
        mappingFields.map((field) => [
          field,
          table.columns.find((col) => hints[field].test(col)),
        ]),
      ),
    )
  }
  const read = async (file: File) => {
    reset()
    const ext = file.name.split('.').pop()?.toLowerCase()
    const signature = new Uint8Array(await file.slice(0, 4).arrayBuffer())
    if (
      format === 'ZIP' ||
      (format === 'auto' &&
        (ext === 'zip' ||
          (signature[0] === 80 &&
            signature[1] === 75 &&
            signature[2] === 3 &&
            signature[3] === 4)))
    ) {
      if (file.size > 160_000_000) throw new Error('Backup exceeds 160 MB.')
      setPending({
        kind: 'backup',
        ...(await parseBackup(new Uint8Array(await file.arrayBuffer()))),
      })
      return
    }
    if (file.size > 16_000_000) throw new Error('Import file is over 16 MB.')
    const text = await file.text()
    const head = text.trimStart()
    const detected =
      format === 'auto'
        ? ext === 'html' || ext === 'htm' || /^<!doctype.*bookmark/i.test(head)
          ? 'HTML'
          : ext === 'csv'
            ? 'CSV'
            : ext === 'tsv'
              ? 'TSV'
              : head.startsWith('{') || head.startsWith('[')
                ? 'JSON'
                : ext === 'txt'
                  ? 'URLs'
                  : 'JSON'
        : format
    if (detected === 'URLs') {
      setFormat('URLs')
      setUrls(text)
      return
    }
    if (detected === 'HTML') {
      setLinks(parseHTML(text))
      return
    }
    if (detected === 'nightTab') {
      const transfer = await inspectFile(file)
      if (transfer.kind !== 'night') throw new Error('Expected nightTab.')
      setPending(transfer)
      return
    }
    let next: Record<string, Table>
    if (detected === 'CSV' || detected === 'TSV')
      next = { Sheet: delimited(text, detected === 'CSV' ? '' : '\t') }
    else {
      const value = JSON.parse(text)
      if (
        value?.nightTab ||
        value?.nighttab ||
        value?.kind === 'tabdeck-template'
      ) {
        setPending(await inspectFile(file))
        return
      }
      next = jsonTables(value)
    }
    setTables(next)
    const key = Object.keys(next)[0]
    selectTable(key, next[key])
  }
  const table = tables[tableKey]
  const folderTree = (nodes: chrome.bookmarks.BookmarkTreeNode[]) =>
    nodes
      .filter((node) => !node.url)
      .map((node) => (
        <div key={node.id} className="import-folder">
          {node.title && (
            <label className="check">
              <input
                type="checkbox"
                checked={selected.has(node.id)}
                onChange={(e) => {
                  const next = new Set(selected)
                  if (e.target.checked) next.add(node.id)
                  else next.delete(node.id)
                  setSelected(next)
                  setLinks()
                }}
              />
              {node.title}
            </label>
          )}
          <div>{folderTree(node.children ?? [])}</div>
        </div>
      ))
  return (
    <div className="stack">
      <Options
        label={t('Import source', 'Источник импорта')}
        value={format}
        items={formats}
        set={(next) => {
          reset()
          setFormat(next)
        }}
      />
      {!['Chrome', 'URLs', 'Top Deck'].includes(format) && (
        <input
          type="file"
          accept=".zip,.json,.csv,.tsv,.html,.htm,.txt"
          aria-label={t('Backup or nightTab file', 'Архив или файл nightTab')}
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void run(() => read(file))
          }}
        />
      )}
      {format === 'Chrome' && (
        <>
          <button
            disabled={busy}
            onClick={() =>
              void run(async () => {
                if (
                  !(await chrome.permissions.request({
                    permissions: ['bookmarks'],
                  }))
                )
                  throw new Error('Bookmarks permission declined.')
                setTree(await chrome.bookmarks.getTree())
              })
            }
          >
            {t('Read Chrome folders', 'Прочитать папки Chrome')}
          </button>
          <div className="import-table">{folderTree(tree)}</div>
          <button
            disabled={!selected.size || busy}
            onClick={() => setLinks(fromChrome(tree, selected))}
          >
            {t('Preview selected folders', 'Предпросмотр выбранных папок')}
          </button>
        </>
      )}
      {format === 'URLs' && (
        <>
          <label>
            {t('One link per line', 'Одна ссылка на строку')}
            <textarea
              value={urls}
              onChange={(e) => {
                setUrls(e.target.value)
                setLinks()
              }}
            />
          </label>
          <label>
            {t('Shared group', 'Общая группа')}
            <input
              value={folder}
              onChange={(e) => {
                setFolder(e.target.value)
                setLinks()
              }}
            />
          </label>
          <button
            disabled={!urls.trim()}
            onClick={() =>
              setLinks(
                fromLinks(
                  urls
                    .split(/\r?\n/)
                    .map((s) => s.trim())
                    .filter(Boolean)
                    .map((line) => ({
                      url: line.match(/https?:\/\/\S+/i)?.[0] ?? line,
                      folder,
                    })),
                ),
              )
            }
          >
            {t('Preview pasted links', 'Предпросмотр списка')}
          </button>
        </>
      )}
      {format === 'Top Deck' && (
        <>
          <label>
            {t('Source profile', 'Исходный профиль')}
            <select
              aria-label={t('Source profile', 'Исходный профиль')}
              value={sourceProfile}
              onChange={(e) => {
                setSourceProfile(e.target.value)
                setLinks()
              }}
            >
              <option value="">—</option>
              {deck.profiles
                .filter((p) => p.id !== profileId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </select>
          </label>
          <button
            disabled={!sourceProfile}
            onClick={() => {
              const profile = deck.profiles.find((p) => p.id === sourceProfile)
              if (profile) setLinks(fromProfile(profile))
            }}
          >
            {t('Preview profile', 'Предпросмотр профиля')}
          </button>
        </>
      )}
      {table && (
        <>
          <h3>{t('Map columns', 'Сопоставление полей')}</h3>
          {Object.keys(tables).length > 1 && (
            <label>
              {t('Data collection', 'Коллекция данных')}
              <select
                value={tableKey}
                onChange={(e) => {
                  setLinks()
                  selectTable(e.target.value, tables[e.target.value])
                }}
              >
                {Object.keys(tables).map((key) => (
                  <option key={key}>{key}</option>
                ))}
              </select>
            </label>
          )}
          <div className="import-table">
            <table>
              <thead>
                <tr>
                  {table.columns.slice(0, 20).map((col) => (
                    <th key={col}>{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.slice(0, 4).map((row, i) => (
                  <tr key={i}>
                    {table.columns.slice(0, 20).map((col) => (
                      <td key={col}>{row[col]?.slice(0, 140)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="form-grid">
            {mappingFields.map((field, i) => (
              <label key={field}>
                {
                  [
                    t('URL', 'URL'),
                    t('Title', 'Название'),
                    t('Folder', 'Папка'),
                    t('Tags', 'Теги'),
                    t('Label', 'Подпись'),
                    t('Image', 'Картинка'),
                    t('Order', 'Порядок'),
                  ][i]
                }
                <select
                  aria-label={t('Map', 'Сопоставить') + ' ' + field}
                  value={mapping[field] ?? ''}
                  onChange={(e) => {
                    setLinks()
                    setMapping({
                      ...mapping,
                      [field]: e.target.value || undefined,
                    })
                  }}
                >
                  <option value="">—</option>
                  {table.columns.map((col) => (
                    <option key={col}>{col}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <button
            disabled={!mapping.url}
            onClick={() => setLinks(mapLinks(table, mapping))}
          >
            {t('Preview mapped links', 'Предпросмотр сопоставления')}
          </button>
        </>
      )}
    </div>
  )
}
