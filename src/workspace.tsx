import { useMemo, useState, type DragEvent, type CSSProperties } from 'react'
import type { Group, Profile, Tile } from './model'
import { Cover, colors, useText } from './ui'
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
  openSet,
  move,
}: Props) {
  const t = useText()
  const [drag, setDrag] = useState<Drag>()
  const layout = compact ? profile.compact : profile.layout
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
          ? styleFor(tile.pos)
          : ({ '--width': tile.pos.w, '--height': tile.pos.h } as CSSProperties)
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
        onClick={() => (edit ? editTile(tile) : open(tile))}
      >
        <Cover tile={groupStyle(group, tile)} />
        {tile.favorite && !tile.appearance?.badge.visible && (
          <span className="favorite" aria-hidden="true">
            ★
          </span>
        )}
      </button>
      {edit && (
        <>
          <button
            className="tile-appearance-action"
            aria-label={t('Appearance', 'Оформление') + ' · ' + tile.title}
            onClick={() => editAppearance(tile)}
          >
            {t('Appearance', 'Оформление')}
          </button>
          {position(tile, 'tile')}
        </>
      )}
    </div>
  )
  return (
    <div
      className={`workspace ${layout} ${edit ? 'editing' : ''}`}
      onDragOver={dragover}
      onDrop={(e) => drop(e)}
    >
      {(tileGroups.get(undefined) ?? [])
        .filter(visible)
        .map((t) => tileView(t))}
      {profile.groups.map((g) => {
        const members = tileGroups.get(g.id) ?? []
        const tiles = focus ? members.filter(visible) : members
        if (focus && !tiles.length) return null
        return (
          <section
            className="group"
            key={g.id}
            style={{
              ...colors(g.style),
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
                {members.some((tile) => tile.url) && (
                  <button onClick={() => openSet(g)}>
                    {t('Open tab set', 'Открыть набор вкладок')}
                  </button>
                )}
                {g.note && (
                  <button onClick={() => note(g.note!)}>
                    {t('Note', 'Заметка')}
                  </button>
                )}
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
                {edit && (
                  <button onClick={() => editGroup(g)}>
                    {t('Edit', 'Изменить')}
                  </button>
                )}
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
      })}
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
