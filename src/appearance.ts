import type { Appearance, ArtworkRef, PresetStyle, Tile } from './model'

export const catalogURL = (id: string) => 'catalog/' + id + '.svg'

export function tileAppearance(tile: PresetStyle): Appearance {
  if (tile.appearance) return structuredClone(tile.appearance)
  return {
    background: {
      visible: true,
      kind: tile.image ? 'image' : 'color',
      color: tile.style.fill,
      image: tile.image,
      x: tile.style.x,
      y: tile.style.y,
    },
    symbol: { visible: !tile.image, kind: 'letter' },
    label: { visible: tile.style.label !== 'hidden' },
    badge: { visible: false, text: '' },
  }
}

export function visualOf(tile: PresetStyle): PresetStyle {
  return structuredClone({
    style: tile.style,
    image: tile.image,
    appearance: tile.appearance,
  })
}

export function applyVisual(
  target: Tile,
  source: PresetStyle,
  copySymbol: boolean,
): Tile {
  if (copySymbol && !source.appearance)
    return { ...target, ...visualOf(source) }
  const appearance = tileAppearance(source)
  if (!copySymbol) {
    const previous = tileAppearance(target)
    appearance.symbol = previous.symbol
    if (!source.appearance) appearance.background = previous.background
  }
  return {
    ...target,
    style: structuredClone(source.style),
    image: undefined,
    appearance,
  }
}

export function localImageRefs(visual: PresetStyle): { local: string }[] {
  return [
    visual.image,
    visual.appearance?.background.image,
    visual.appearance?.symbol.image,
  ].filter(
    (ref): ref is Extract<ArtworkRef, { local: string }> =>
      !!ref && 'local' in ref,
  )
}
