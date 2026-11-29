import type { Profile } from './model'

export const tilePresets = {
  small: { width: 72, height: 82 },
  medium: { width: 108, height: 108 },
  large: { width: 164, height: 154 },
}

export function tileDimensions(base: Profile['tileSizing'], override?: Profile['tiles'][number]['sizing']) {
  const size = override?.size ?? base.size
  return size === 'custom'
    ? { width: override?.width ?? base.width, height: override?.height ?? base.height }
    : tilePresets[size]
}
