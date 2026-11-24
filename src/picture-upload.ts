import { validateImage } from './storage'

const elements = new Set(
  'svg g path rect circle ellipse line polyline polygon defs linearGradient radialGradient stop title desc'.split(
    ' ',
  ),
)
const attributes = new Set(
  'xmlns viewBox width height x y x1 x2 y1 y2 cx cy r rx ry d points fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin opacity transform offset stop-color stop-opacity id gradientUnits gradientTransform fx fy preserveAspectRatio'.split(
    ' ',
  ),
)

async function safeSvg(file: File) {
  if (file.size > 512_000) throw new Error('SVG exceeds 512 KB.')
  const source = await file.text()
  if (/<!DOCTYPE|<!ENTITY|<\?/i.test(source.replace(/^\s*<\?xml[^?]*\?>/, '')))
    throw new Error('Unsupported XML.')
  const xml = new DOMParser().parseFromString(source, 'image/svg+xml')
  const root = xml.documentElement
  if (
    root.localName !== 'svg' ||
    root.namespaceURI !== 'http://www.w3.org/2000/svg'
  )
    throw new Error('Invalid SVG.')
  const nodes = Array.from(xml.querySelectorAll('*'))
  if (nodes.length > 2000) throw new Error('SVG is too complex.')
  for (const node of nodes) {
    if (
      !elements.has(node.localName) ||
      node.namespaceURI !== root.namespaceURI
    )
      throw new Error('Unsupported SVG element.')
    for (const attr of Array.from(node.attributes)) {
      if (
        !attributes.has(attr.name) ||
        (/url\s*\(/i.test(attr.value) && !/^url\(#[\w.-]+\)$/.test(attr.value))
      )
        throw new Error('Unsupported SVG attribute.')
    }
  }
  const viewBox = root
    .getAttribute('viewBox')
    ?.trim()
    .split(/[ ,]+/)
    .map(Number)
  const width = viewBox?.[2] ?? parseFloat(root.getAttribute('width') ?? '300')
  const height =
    viewBox?.[3] ?? parseFloat(root.getAttribute('height') ?? '150')
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  )
    throw new Error('Invalid SVG dimensions.')
  if (!viewBox) root.setAttribute('viewBox', `0 0 ${width} ${height}`)
  const factor = 768 / Math.max(width, height)
  root.setAttribute('width', String(Math.max(1, Math.round(width * factor))))
  root.setAttribute('height', String(Math.max(1, Math.round(height * factor))))
  return new Blob([new XMLSerializer().serializeToString(root)], {
    type: 'image/svg+xml',
  })
}

function raster(
  contextSource: CanvasImageSource,
  width: number,
  height: number,
) {
  const factor = Math.min(1, 1200 / Math.max(width, height))
  const canvas = new OffscreenCanvas(
    Math.max(1, Math.round(width * factor)),
    Math.max(1, Math.round(height * factor)),
  )
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Image processing unavailable.')
  context.drawImage(contextSource, 0, 0, canvas.width, canvas.height)
  return canvas.convertToBlob({ type: 'image/webp', quality: 0.88 })
}

export async function prepareArtwork(file: File) {
  if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) {
    const url = URL.createObjectURL(await safeSvg(file))
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      return await raster(image, image.naturalWidth, image.naturalHeight)
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  await validateImage(file)
  const bitmap = await createImageBitmap(file)
  try {
    if (Math.max(bitmap.width, bitmap.height) <= 1200 && file.size < 1_000_000)
      return file
    return await raster(bitmap, bitmap.width, bitmap.height)
  } finally {
    bitmap.close()
  }
}
