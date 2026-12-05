// Offline map areas: we pre-fetch the vector tiles (plus style, sprites and a few glyph ranges) for
// the area on screen. The service worker (public/sw.js) stores every response from the tile host in
// Cache Storage, so MapLibre later finds them without a network.

export const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty'
export const TILE_CACHE = 'pergiyuk-tiles-v1'
export const MAX_TILES = 2500

export interface Bounds {
  west: number
  south: number
  east: number
  north: number
}

const lon2x = (lon: number, z: number) => Math.floor(((lon + 180) / 360) * 2 ** z)
const lat2y = (lat: number, z: number) => {
  const r = (lat * Math.PI) / 180
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z)
}

export function tilesFor(b: Bounds, minZ: number, maxZ: number): { z: number; x: number; y: number }[] {
  const out: { z: number; x: number; y: number }[] = []
  for (let z = minZ; z <= maxZ; z++) {
    const x0 = lon2x(b.west, z), x1 = lon2x(b.east, z)
    const y0 = lat2y(Math.min(b.north, 85), z), y1 = lat2y(Math.max(b.south, -85), z)
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push({ z, x, y })
  }
  return out
}

/** Largest max-zoom (<= 14) that keeps the tile count under the cap. */
export function pickMaxZoom(b: Bounds, minZ: number): number {
  let best = minZ
  for (let z = minZ; z <= 14; z++) {
    if (tilesFor(b, minZ, z).length <= MAX_TILES) best = z
    else break
  }
  return best
}

interface StyleJson {
  sprite?: string
  glyphs?: string
  sources: Record<string, { type: string; url?: string; tiles?: string[] }>
  layers: { layout?: { 'text-font'?: unknown } }[]
}

export async function downloadArea(b: Bounds, minZ: number, maxZ: number, onProgress: (done: number, total: number) => void, signal: AbortSignal): Promise<number> {
  const style = (await (await fetch(STYLE_URL, { signal })).json()) as StyleJson
  const src = Object.values(style.sources).find((s) => s.type === 'vector')
  if (!src) throw new Error('Map style has no vector source')
  const template = src.tiles?.[0] ?? ((await (await fetch(src.url!, { signal })).json()) as { tiles: string[] }).tiles[0]

  const urls: string[] = []
  if (style.sprite) for (const s of ['.json', '.png', '@2x.json', '@2x.png']) urls.push(style.sprite + s)
  if (style.glyphs) {
    const fonts = new Set<string>()
    for (const l of style.layers) {
      const f = l.layout?.['text-font']
      if (Array.isArray(f) && f.every((x) => typeof x === 'string')) fonts.add((f as string[]).join(','))
    }
    for (const font of fonts) for (const range of ['0-255', '256-511', '8192-8447']) urls.push(style.glyphs.replace('{fontstack}', encodeURIComponent(font)).replace('{range}', range))
  }
  for (const t of tilesFor(b, minZ, maxZ)) urls.push(template.replace('{z}', String(t.z)).replace('{x}', String(t.x)).replace('{y}', String(t.y)))
  if (urls.length > MAX_TILES + 200) throw new Error('Area too large')

  let done = 0
  let next = 0
  const worker = async () => {
    while (next < urls.length && !signal.aborted) {
      const url = urls[next++]
      try {
        await (await fetch(url, { signal })).arrayBuffer()
      } catch (e) {
        if (signal.aborted) throw e
        /* a missing tile (ocean, no data) is fine */
      }
      onProgress(++done, urls.length)
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  return urls.length
}

export async function clearOfflineMaps(): Promise<void> {
  await caches.delete(TILE_CACHE)
}

export async function storageEstimate(): Promise<{ usedMB: number; quotaMB: number } | null> {
  const e = await navigator.storage?.estimate?.()
  return e ? { usedMB: Math.round((e.usage ?? 0) / 1048576), quotaMB: Math.round((e.quota ?? 0) / 1048576) } : null
}
