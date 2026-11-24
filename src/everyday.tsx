import { useState } from 'react'
import {
  canonicalURL,
  newTile,
  safeURL,
  type Profile,
  type Tile,
} from './model'
import { suggestLogo } from './logo-suggestion'
import { tileAppearance, catalogURL } from './appearance'
import { Check, Modal, useText } from './ui'

export function QuickAdd({
  initial,
  profile,
  close,
  save,
  details,
}: {
  initial: Tile
  profile: Profile
  close: () => void
  save: (tile: Tile) => void
  details: (tile: Tile) => void
}) {
  const t = useText()
  const [address, addressTo] = useState(initial.url)
  const [title, titleTo] = useState(initial.title)
  const [duplicate, allowDuplicate] = useState(false)
  const raw = address.trim()
  const url = raw && !/^[a-z][a-z\d+.-]*:/i.test(raw) ? 'https://' + raw : raw
  const valid = safeURL(url) && !!new URL(url).hostname
  const logo = valid ? suggestLogo(url) : undefined
  const match =
    valid &&
    profile.tiles.some((tile) => canonicalURL(tile.url) === canonicalURL(url))
  const name =
    title.trim() ||
    logo?.name ||
    (valid ? new URL(url).hostname.replace(/^www\./, '') : '')
  const tile = { ...newTile(name, url, profile.tiles.length), id: initial.id }
  if (logo) {
    const appearance = tileAppearance(tile)
    tile.appearance = {
      ...appearance,
      symbol: { visible: true, kind: 'logo', asset: logo.id },
    }
  }
  return (
    <Modal title={t('Add site', 'Добавить сайт')} close={close} size={480}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid && (!match || duplicate)) save(tile)
        }}
      >
        <label>
          URL
          <input
            autoFocus
            value={address}
            placeholder="https://example.com"
            onChange={(e) => {
              addressTo(e.target.value)
              allowDuplicate(false)
            }}
          />
        </label>
        <label>
          {t('Name', 'Название')}
          <input
            value={title}
            placeholder={name}
            onChange={(e) => titleTo(e.target.value)}
          />
        </label>
        {valid && (
          <div className="button-row">
            {logo ? (
              <img width="24" height="24" src={catalogURL(logo.id)} alt="" />
            ) : (
              <span aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
            )}
            <span>{name}</span>
          </div>
        )}
        {match && (
          <div className="notice">
            <p>
              {t(
                'This URL is already in this profile.',
                'Этот URL уже есть в профиле.',
              )}
            </p>
            <Check
              label={t('Save a separate tile', 'Сохранить отдельную плитку')}
              value={duplicate}
              set={allowDuplicate}
            />
          </div>
        )}
        <div className="button-row">
          <button
            className="primary"
            disabled={!valid || (match && !duplicate)}
          >
            {t('Save site', 'Сохранить сайт')}
          </button>
          <button type="button" disabled={!valid} onClick={() => details(tile)}>
            {t('Edit details', 'Настроить детали')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
export function TabSet({
  title,
  tiles,
  close,
  open,
}: {
  title: string
  tiles: Tile[]
  close: () => void
  open: (tiles: Tile[]) => void
}) {
  const t = useText()
  const [selected, set] = useState(() => new Set(tiles.map((tile) => tile.id)))
  return (
    <Modal title={t('Open tab set', 'Открыть набор вкладок')} close={close}>
      <div className="stack">
        <h3>{title}</h3>
        <div className="import-table">
          {tiles.map((tile) => (
            <Check
              key={tile.id}
              label={tile.title}
              value={selected.has(tile.id)}
              set={(on) =>
                set((old) => {
                  const next = new Set(old)
                  if (on) next.add(tile.id)
                  else next.delete(tile.id)
                  return next
                })
              }
            />
          ))}
        </div>
        <p>
          {t('Tabs to open', 'Будет открыто вкладок')}: {selected.size}
        </p>
        <button
          className="primary"
          disabled={!selected.size}
          onClick={() => {
            open(tiles.filter((tile) => selected.has(tile.id)))
            close()
          }}
        >
          {t('Open selected tabs', 'Открыть выбранные вкладки')}
        </button>
      </div>
    </Modal>
  )
}

export function SaveTabs({ tabs, profiles, close, save }: {
  tabs: chrome.tabs.Tab[]
  profiles: Profile[]
  close: () => void
  save: (profileId: string, name: string, selected: chrome.tabs.Tab[]) => { added: number; skipped: number }
}) {
  const t = useText()
  const [selected, setSelected] = useState(() => new Set(tabs.map((tab) => tab.id!)))
  const [profile, setProfile] = useState(profiles[0]?.id ?? '')
  const [name, setName] = useState('Open tabs')
  const known = new Set(profiles.find((p) => p.id === profile)?.tiles.map((tile) => canonicalURL(tile.url)) ?? [])
  let duplicates = 0
  for (const tab of tabs) if (selected.has(tab.id!)) {
    const key = canonicalURL(tab.url ?? '')
    if (!key || known.has(key)) duplicates++
    else known.add(key)
  }
  return (
    <Modal title={t('Save open tabs to a group','Сохранить открытые вкладки в группу')} close={close}>
      <div className="stack">
        <label>{t('Group name','Название группы')}<input value={name} onChange={(e)=>setName(e.target.value)} /></label>
        <label>{t('Profile','Профиль')}<select value={profile} onChange={(e)=>setProfile(e.target.value)}>{profiles.map((p)=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <div className="import-table">{tabs.map((tab)=><Check key={tab.id} label={tab.title || tab.url || ''} value={selected.has(tab.id!)} set={(on)=>setSelected((old)=>{const next=new Set(old);if(on)next.add(tab.id!);else next.delete(tab.id!);return next})}/>)}</div>
        <p>{t('Selected','Выбрано')}: {selected.size} · {t('Duplicates will be skipped','Дубликаты будут пропущены')}: {duplicates}</p>
        <button className="primary" disabled={!name.trim()||!selected.size} onClick={()=>{save(profile,name.trim(),tabs.filter((tab)=>selected.has(tab.id!)));close()}}>{t('Save group','Сохранить группу')}</button>
      </div>
    </Modal>
  )
}
