import { useMemo, useState, type DragEvent, type CSSProperties, type ReactNode, useRef } from 'react'
import type { Group, Profile, Tile } from './model'
import { Check, Cover, colors, useText } from './ui'
const styleFor = (value: Tile['pos']): CSSProperties => ({
  gridColumn: `${value.x + 1} / span ${value.w}`,
  gridRow: `${value.y + 1} / span ${value.h}`,
})
type Drag = { type: 'group' | 'tile'; id: string }
type Props = {
  profile: Profile
  edit: boolean
  compact: boolean
  focus: boolean
  update: (fn: (p: Profile) => void) => void
  open: (tile: Tile) => void
  editGroup: (group: Group) => void
  note: (id: string) => void
  editTile: (tile: Tile) => void
  openSet: (group: Group) => void
  move: (change: (profile: Profile) => void) => void
  editAppearance: (tile: Tile) => void
  bulkApply: (ids: string[], change: { group: string; tag: string; fill: string; border: string }) => void
}
function EntryActions({ label, children }: { label: string; children: ReactNode }) {
  const menu = useRef<HTMLDetailsElement>(null)
  const trigger = useRef<HTMLElement>(null)
  const dismiss = () => {
    if (menu.current) menu.current.open = false
  }
  return <details ref={menu} className="entry-actions"
    onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) dismiss()
    }}
    onKeyDown={(event) => {
      if (event.key !== 'Escape' || !menu.current?.open) return
      event.stopPropagation()
      event.preventDefault()
      trigger.current?.focus()
      dismiss()
    }}>
    <summary ref={trigger} aria-label={label} title={label}>⋯</summary>
    <div className="entry-actions-pop" onClick={(event) => {
      if (!(event.target instanceof Element) || !event.target.closest('button')) return
      trigger.current?.focus()
      dismiss()
    }}>{children}</div>
  </details>
}

export function Workspace({
  profile,
  edit,
  compact,
  focus,
  update,
  open,
  editGroup,
  note,
  editTile,
  editAppearance,
  bulkApply,
  openSet,
  move,
}: Props) {
  const t = useText()
  const [drag, setDrag] = useState<Drag>()
  const [selectMode,setSelectMode]=useState(false)
  const [selected,setSelected]=useState<Set<string>>(new Set())
  const [bulk,setBulk]=useState({group:'',tag:'',fill:'#24344d',border:'#a4f0ce'})
  const [preview,setPreview]=useState(false)
  const layout = compact ? profile.compact : profile.layout
  const baseSize = profile.tileSizing.size === 'small'
    ? { width: 72, height: 82, gap: profile.tileSizing.gap }
    : profile.tileSizing.size === 'medium'
      ? { width: 96, height: 108, gap: profile.tileSizing.gap }
      : profile.tileSizing.size === 'large'
        ? { width: 136, height: 148, gap: profile.tileSizing.gap }
        : { width: profile.tileSizing.width, height: profile.tileSizing.height, gap: profile.tileSizing.gap }
  const columns = compact || profile.tileSizing.columns === 'auto'
    ? 'repeat(auto-fill, minmax(var(--td-tile-width), 1fr))'
    : `repeat(${profile.tileSizing.columns}, minmax(0, 1fr))`
  const sizingStyle = (override?: Profile['tiles'][number]['sizing']): CSSProperties => {
    if (profile.uniformTiles) override = undefined
    const size = override?.size ?? profile.tileSizing.size
    const dimensions = size === 'small' ? { width: 72, height: 82 } : size === 'medium' ? { width: 96, height: 108 } : size === 'large' ? { width: 136, height: 148 } : { width: override?.width ?? profile.tileSizing.width, height: override?.height ?? profile.tileSizing.height }
    return {
      '--td-tile-width': dimensions.width + 'px',
      '--td-tile-height': dimensions.height + 'px',
      '--td-tile-gap': (override?.gap ?? baseSize.gap) + 'px',
      gridTemplateColumns: layout === 'list' ? 'minmax(0,1fr)' : layout === 'free' ? 'repeat(12,minmax(0,1fr))' : columns,
    } as CSSProperties
  }
  const visible = (tile: Tile) => !focus || tile.favorite
  const tileGroups = useMemo(() => {
    const groups = new Map<string | undefined, Tile[]>()
    for (const tile of profile.tiles) {
      const existing = groups.get(tile.group)
      if (existing) existing.push(tile)
      else groups.set(tile.group, [tile])
    }
    return groups
  }, [profile.tiles])

  const groupStyle = (group: Group | undefined, tile: Tile) => ({
    ...tile,
    style: { ...group?.style, ...tile.style },
  })
  const lift = (e: DragEvent, value: Drag) => {
    if (!edit) {
      e.preventDefault()
      return
    }
    e.stopPropagation()
    e.dataTransfer.setData('text/plain', value.id)
    e.dataTransfer.effectAllowed = 'move'
    setDrag(value)
  }
  const reorder = <T extends { id: string }>(
    items: T[],
    id: string,
    before?: string,
  ) => {
    if (id === before) return
    const index = items.findIndex((item) => item.id === id)
    if (index < 0) return
    const [item] = items.splice(index, 1)
    const place = before ? items.findIndex((item) => item.id === before) : -1
    items.splice(place < 0 ? items.length : place, 0, item)
  }
  const drop = (
    e: DragEvent,
    group?: string,
    before?: string,
    kind?: Drag['type'],
  ) => {
    if (!drag || !edit) return
    e.preventDefault()
    e.stopPropagation()
    const container = (e.currentTarget as HTMLElement).closest<HTMLElement>(
      '.free',
    )
    const rect = container?.getBoundingClientRect()
    move((p) => {
      if (drag.type === 'group') {
        if (kind === 'group') reorder(p.groups, drag.id, before)
        const entry = p.groups.find((g) => g.id === drag.id)
        if (entry && layout === 'free' && rect) {
          entry.pos.x = Math.min(
            12 - entry.pos.w,
            Math.max(
              0,
              Math.floor(((e.clientX - rect.left) * 12) / rect.width),
            ),
          )
          entry.pos.y = Math.min(
            999,
            Math.max(0, Math.floor((e.clientY - rect.top) / 48)),
          )
        }
        return
      }
      const tile = p.tiles.find((t) => t.id === drag.id)
      if (!tile) return
      tile.group = group
      if (before !== drag.id)
        reorder(p.tiles, drag.id, kind === 'tile' ? before : undefined)
      if (layout === 'free' && !group && rect) {
        tile.pos.x = Math.min(
          12 - tile.pos.w,
          Math.max(0, Math.floor(((e.clientX - rect.left) * 12) / rect.width)),
        )
        tile.pos.y = Math.min(
          999,
          Math.max(0, Math.floor((e.clientY - rect.top) / 48)),
        )
      }
    })
    setDrag(undefined)
  }
  const dragover = (e: DragEvent) => {
    if (edit && drag) e.preventDefault()
  }
  const position = (entry: Tile | Group, kind: Drag['type']) => (
    <div className="position">
      {(['x', 'y', 'w', 'h'] as const)
        .filter((key) => layout === 'free' || key === 'w' || key === 'h')
        .map((key) => (
          <label key={key}>
            {key.toUpperCase()}
            <input
              aria-label={entry.id + ' ' + key}
              type="number"
              min={key === 'x' || key === 'y' ? 0 : 1}
              max={key === 'y' ? 999 : key === 'x' ? 11 : 12}
              value={entry.pos[key]}
              onChange={(e) => {
                const value = e.target.valueAsNumber
                if (
                  !Number.isInteger(value) ||
                  value < +e.target.min ||
                  value > +e.target.max
                )
                  return
                update((p) => {
                  const moving = (kind === 'tile' ? p.tiles : p.groups).find(
                    (item) => item.id === entry.id,
                  )
                  if (moving) {
                    moving.pos[key] = value
                    moving.pos.x = Math.min(moving.pos.x, 12 - moving.pos.w)
                  }
                })
              }}
            />
          </label>
        ))}
    </div>
  )
  const tileView = (tile: Tile, group?: Group) => (
    <div
      className="tile-wrap"
      key={tile.id}
      draggable={edit}
      style={
        layout === 'free' && !group
          ? { ...styleFor(tile.pos), ...sizingStyle(tile.sizing) }
          : ({ '--width': tile.pos.w, '--height': tile.pos.h, ...sizingStyle(tile.sizing ?? group?.sizing) } as CSSProperties)
      }
      onDragStart={(e) => lift(e, { type: 'tile', id: tile.id })}
      onDragEnd={() => setDrag(undefined)}
      onDragOver={dragover}
      onDrop={(e) => drop(e, group?.id, tile.id, 'tile')}
    >
      <button
        className="tile"
        data-tile-id={tile.id}
        aria-label={tile.title || tile.url}
        style={preview&&selected.has(tile.id)?{outline:`2px solid ${bulk.border}`,background:bulk.fill}:undefined}
        onClick={() => (edit ? editTile(tile) : open(tile))}
      >
        <Cover tile={groupStyle(group, tile)} />
        {tile.favorite && !tile.appearance?.badge.visible && (
          <span className="favorite" aria-hidden="true">
            ★
          </span>
        )}
      </button>
      {edit && selectMode && <Check label={tile.title} value={selected.has(tile.id)} set={(on)=>setSelected((old)=>{const next=new Set(old);if(on)next.add(tile.id);else next.delete(tile.id);return next})}/>}
      {edit && (
        <>
          <EntryActions label={t('Tile actions', 'Действия с плиткой') + ' · ' + tile.title}>
            <button onClick={() => editTile(tile)}>{t('Edit tile', 'Изменить плитку')}</button>
            <button onClick={() => editAppearance(tile)}>{t('Appearance', 'Оформление')}</button>
          </EntryActions>
          {position(tile, 'tile')}
        </>
      )}
    </div>
  )
  const groupActions = (group: Group, members: Tile[]) => {
    const hasLinks = members.some((tile) => tile.url)
    if (!hasLinks && !group.note && !edit) return null
    return <EntryActions label={t('Group actions', 'Действия с группой') + ' · ' + group.name}>
      {hasLinks && <button onClick={() => openSet(group)}>{t('Open tab set', 'Открыть набор вкладок')}</button>}
      {group.note && <button onClick={() => note(group.note!)}>{t('Note', 'Заметка')}</button>}
      {edit && <button onClick={() => editGroup(group)}>{t('Edit', 'Изменить')}</button>}
    </EntryActions>
  }
  const groupView = (g: Group) => {
    const members = tileGroups.get(g.id) ?? []
    const tiles = focus ? members.filter(visible) : members
    if (focus && !tiles.length) return null
    if (!profile.showGroups) return null
    return <section className="group" key={g.id} style={{...colors(g.style), ...sizingStyle(g.sizing), ...(layout === 'free' ? styleFor(g.pos) : {})}} onDragOver={dragover} onDrop={(e) => drop(e, g.id, g.id, 'group')} onDragEnd={() => setDrag(undefined)}>
      <header className="panel-head"><h2 draggable={edit} onDragStart={(e) => lift(e, { type: 'group', id: g.id })}>{g.name === 'Tools' ? t('Tools', 'Инструменты') : g.name}</h2>
        <div className="button-row">
          <button aria-expanded={!g.collapsed} aria-label={g.collapsed ? t('Expand group', 'Развернуть группу') : t('Collapse group', 'Свернуть группу')} onClick={() => update((p) => {const entry = p.groups.find((v) => v.id === g.id);if (entry) entry.collapsed = !entry.collapsed})}>{g.collapsed ? '›' : '⌄'}</button>
          {groupActions(g, members)}</div></header>
      {edit && position(g, 'group')}{(!g.collapsed || focus) && <div className="group-items" style={sizingStyle(g.sizing)}>{tiles.map((tile) => tileView(tile, g))}</div>}
    </section>
  }
  const compactEntries = layout === 'compact' ? [
    ...profile.tiles.filter((tile) => !tile.group).map((item) => ({kind:'tile' as const, item})),
    ...(profile.showGroups ? profile.groups : []).map((item) => ({kind:'group' as const, item})),
  ].sort((a,b) => a.item.pos.y - b.item.pos.y) : []
  return (
    <div
      className={`workspace ${layout} ${edit ? 'editing' : ''}`}
      style={sizingStyle()}
      onDragOver={dragover}
      onDrop={(e) => drop(e)}
    >
      {edit && <div className="bulk-toolbar" style={{gridColumn:'1 / -1'}}><button aria-pressed={selectMode} onClick={()=>{setSelectMode((v)=>!v);setSelected(new Set());setPreview(false)}}>{selectMode?t('Done selecting','Завершить выбор'):t('Select tiles','Выбрать плитки')}</button>{selectMode&&<><strong>{t('Selected','Выбрано')}: {selected.size}</strong><label>{t('Group','Группа')}<select value={bulk.group} onChange={(e)=>setBulk({...bulk,group:e.target.value})}><option value="">{t('No group','Без группы')}</option>{profile.groups.map((g)=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label><label>{t('Add tag','Добавить тег')}<input value={bulk.tag} onChange={(e)=>setBulk({...bulk,tag:e.target.value})}/></label><label>{t('Background','Фон')}<input aria-label="Bulk background" type="text" inputMode="text" maxLength={7} pattern="#[0-9a-fA-F]{6}" value={bulk.fill} onChange={(e)=>setBulk({...bulk,fill:e.target.value})}/></label><label>{t('Border','Рамка')}<input aria-label="Bulk border" type="color" value={bulk.border} onChange={(e)=>setBulk({...bulk,border:e.target.value})}/></label><button disabled={!selected.size} onClick={()=>setPreview((v)=>!v)}>{preview?t('Cancel preview','Отменить просмотр'):t('Preview','Предпросмотр')}</button>{preview&&<button className="primary" onClick={()=>{bulkApply([...selected],bulk);setPreview(false);setSelected(new Set());setSelectMode(false)}}>{t('Apply to','Применить к')} {selected.size}</button>}</>}</div>}
      {layout === 'compact' ? compactEntries.map(({kind,item}) => kind === 'tile' ? (visible(item as Tile) ? tileView(item as Tile) : null) : groupView(item as Group)) : <>
      {(tileGroups.get(undefined) ?? []).filter(visible).map((t) => tileView(t))}
      {(profile.showGroups ? profile.groups : []).map((g) => {
        const members = tileGroups.get(g.id) ?? []
        const tiles = focus ? members.filter(visible) : members
        if (focus && !tiles.length) return null
        return (
          <section
            className="group"
            key={g.id}
            style={{
              ...colors(g.style),
              ...sizingStyle(g.sizing),
              ...(layout === 'free' ? styleFor(g.pos) : {}),
            }}
            onDragOver={dragover}
            onDrop={(e) => drop(e, g.id, g.id, 'group')}
            onDragEnd={() => setDrag(undefined)}
          >
            <header className="panel-head">
              <h2
                draggable={edit}
                onDragStart={(e) => lift(e, { type: 'group', id: g.id })}
              >
                {g.name === 'Tools' ? t('Tools', 'Инструменты') : g.name}
              </h2>
              <div className="button-row">
                <button
                  aria-expanded={!g.collapsed}
                  aria-label={
                    g.collapsed
                      ? t('Expand group', 'Развернуть группу')
                      : t('Collapse group', 'Свернуть группу')
                  }
                  onClick={() =>
                    update((p) => {
                      const entry = p.groups.find((v) => v.id === g.id)
                      if (entry) entry.collapsed = !entry.collapsed
                    })
                  }
                >
                  {g.collapsed ? '+' : '−'}
                </button>
                {groupActions(g, members)}
              </div>
            </header>
            {edit && position(g, 'group')}
            {(!g.collapsed || focus) && (
              <div className="group-items">
                {tiles.map((t) => tileView(t, g))}
              </div>
            )}
          </section>
        )
      })}</>}
      {edit && (
        <div
          className="drop-zone"
          onDragOver={dragover}
          onDrop={(e) => drop(e)}
        >
          {t(
            'Drop here to ungroup a tile',
            'Перетащите сюда, чтобы вынести плитку из группы',
          )}
        </div>
      )}
    </div>
  )
}
