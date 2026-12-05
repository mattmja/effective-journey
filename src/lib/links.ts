import { gcj02ToWgs84, outOfChinaRect } from './geo'

export interface ParsedPlace {
  lat: number // WGS-84
  lng: number
  name?: string
}

const SHORT_HOSTS = ['maps.app.goo.gl', 'goo.gl', 'surl.amap.com', 'a.amap.com']

/** Hosts the Worker is allowed to follow redirects on (prevents it being used as an open proxy). */
export const RESOLVE_ALLOWED_HOSTS = [
  ...SHORT_HOSTS,
  'google.com',
  'www.google.com',
  'maps.google.com',
  'consent.google.com',
  'google.cn',
  'www.google.cn',
  'amap.com',
  'www.amap.com',
  'uri.amap.com',
  'ditu.amap.com',
  'openstreetmap.org',
  'www.openstreetmap.org',
  'osm.org',
]

export function validLatLng(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
}

/** "-6.2088, 106.8456" or "-6.2088 106.8456" (treated as WGS-84). */
export function parseCoordinates(text: string): ParsedPlace | null {
  const m = text.trim().match(/^(-?\d{1,2}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)$/)
  if (!m) return null
  const lat = Number(m[1])
  const lng = Number(m[2])
  return validLatLng(lat, lng) ? { lat, lng } : null
}

export function isUrl(text: string): boolean {
  return /^https?:\/\//i.test(text.trim())
}

export function isShortLink(text: string): boolean {
  try {
    const host = new URL(text.trim()).hostname
    return SHORT_HOSTS.includes(host)
  } catch {
    return false
  }
}

/** Google Maps / Amap / OSM full URLs. Google & Amap use GCJ-02 inside mainland China, so convert. */
export function parseMapUrl(raw: string): ParsedPlace | null {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return null
  }
  const host = url.hostname.replace(/^www\./, '')
  const full = decodeURIComponent(url.pathname + url.search + url.hash)

  const nameMatch = url.pathname.match(/\/maps\/place\/([^/@]+)/)
  const name = nameMatch ? decodeURIComponent(nameMatch[1]).replace(/\+/g, ' ') : undefined

  // OpenStreetMap
  if (host === 'openstreetmap.org' || host === 'osm.org') {
    const mlat = url.searchParams.get('mlat')
    const mlon = url.searchParams.get('mlon')
    if (mlat && mlon && validLatLng(+mlat, +mlon)) return { lat: +mlat, lng: +mlon }
    const h = url.hash.match(/map=\d+\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/)
    if (h && validLatLng(+h[1], +h[2])) return { lat: +h[1], lng: +h[2] }
    return null
  }

  // Amap: position=lng,lat (GCJ-02) or q=lat,lng / p=...,lat,lng
  if (host.endsWith('amap.com')) {
    const pos = url.searchParams.get('position') || url.searchParams.get('p')?.split(',').slice(-2).reverse().join(',')
    if (pos) {
      const [lng, lat] = pos.split(',').map(Number)
      if (validLatLng(lat, lng)) return { ...gcj02ToWgs84(lat, lng), name: url.searchParams.get('name') || undefined }
    }
    return null
  }

  // Google: prefer the precise place pin (!3d..!4d..), fall back to the viewport centre (@lat,lng),
  // then ?q=lat,lng / ?query=lat,lng / ?ll=
  let lat: number | undefined
  let lng: number | undefined
  const pin = full.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/)
  const at = full.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/)
  if (pin) [lat, lng] = [+pin[1], +pin[2]]
  else if (at) [lat, lng] = [+at[1], +at[2]]
  else {
    for (const key of ['q', 'query', 'll', 'destination']) {
      const c = url.searchParams.get(key)
      const parsed = c && parseCoordinates(c.replace(/\s/g, ''))
      if (parsed) {
        [lat, lng] = [parsed.lat, parsed.lng]
        break
      }
    }
  }
  if (lat === undefined || lng === undefined || !validLatLng(lat, lng)) return null
  // Google coordinates inside mainland China are GCJ-02
  if (!outOfChinaRect(lat, lng)) {
    const w = gcj02ToWgs84(lat, lng)
    return { ...w, name }
  }
  return { lat, lng, name }
}

/** Pull the destination out of Google's consent redirect: consent.google.com/...?continue=<url> */
export function unwrapConsent(urlStr: string): string {
  try {
    const u = new URL(urlStr)
    if (u.hostname === 'consent.google.com') return u.searchParams.get('continue') || urlStr
  } catch {
    /* ignore */
  }
  return urlStr
}
