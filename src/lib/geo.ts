// Coordinate helpers. The app stores WGS-84 everywhere (what OpenStreetMap uses).
// Inside mainland China, Google/Amap/Apple data uses GCJ-02, a deliberately shifted
// system, so coordinates have to be converted at the edges.

const A = 6378245.0
const EE = 0.00669342162296594323

export function outOfChinaRect(lat: number, lng: number): boolean {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271
}

type Poly = [number, number][] // [lng, lat]
function inPolygon(lat: number, lng: number, poly: Poly): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
// Rough outlines of neighbours that the simple rectangle would count as China
const NORTH_VIETNAM: Poly = [[102.1, 21.0], [102.1, 22.45], [102.6, 22.7], [103.5, 22.65], [104.0, 22.55], [104.4, 22.75], [104.8, 22.9], [105.4, 23.3], [105.9, 22.95], [106.7, 22.85], [106.6, 22.35], [107.3, 21.75], [108.1, 21.5], [108.1, 21.0]]
const MONGOLIA: Poly = [[87.8, 49.2], [92, 50.7], [98, 51.9], [102, 51.6], [107, 50.3], [110, 49.3], [114.5, 50.2], [116.6, 49.85], [117.8, 49.5], [119.0, 48.0], [119.9, 46.7], [117.4, 46.6], [114.0, 45.4], [111.9, 43.7], [110.0, 42.6], [105.0, 41.6], [100.0, 42.6], [96.4, 42.7], [95.3, 44.2], [93.5, 45.0], [90.9, 45.3], [90.7, 46.6], [90.0, 47.8], [88.7, 48.5]]

/** Mainland China only (excludes Hong Kong, Macau, Taiwan, which use WGS-84). Approximate near borders. */
export function inMainlandChina(lat: number, lng: number): boolean {
  if (outOfChinaRect(lat, lng)) return false
  const inBox = (a: number, b: number, c: number, d: number) => lat >= a && lat <= b && lng >= c && lng <= d
  if (inBox(21.8, 25.4, 119.3, 122.1)) return false // Taiwan
  if (inBox(22.15, 22.51, 113.83, 114.45)) return false // Hong Kong (Shenzhen starts at about 22.52)
  if (inBox(22.1, 22.22, 113.52, 113.6)) return false // Macau
  // South of about 21°N only Hainan and the Leizhou peninsula are China (SE Asia, the Philippines are not)
  if (lat < 21.1 && !inBox(18.1, 20.2, 108.5, 111.3) && !inBox(20.2, 21.5, 109.5, 111.1)) return false
  if (inPolygon(lat, lng, NORTH_VIETNAM)) return false
  if (inPolygon(lat, lng, MONGOLIA)) return false
  if (lng > 123.5 && lat < 40) return false // Japan / Korea side
  if (lng > 129.5 && lat > 40) return false // Russia / Korea north
  if (lng < 97.3 && lat < 28) return false // Myanmar / India / Nepal / Bhutan
  if (lng < 98.5 && lat < 24) return false // Myanmar (Shan state)
  if (lng < 73.6) return false // Central Asia
  if (lng < 80.5 && lat > 42) return false // Kazakhstan / Kyrgyzstan
  if (lng < 79 && lat < 36) return false // Pakistan / India (Kashmir)
  if (lat > 49.5 && lng < 118) return false // Russia (Siberia)
  return true
}

function transformLat(x: number, y: number): number {
  let r = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x))
  r += ((20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2) / 3
  r += ((20 * Math.sin(y * Math.PI) + 40 * Math.sin((y / 3) * Math.PI)) * 2) / 3
  r += ((160 * Math.sin((y / 12) * Math.PI) + 320 * Math.sin((y * Math.PI) / 30)) * 2) / 3
  return r
}

function transformLng(x: number, y: number): number {
  let r = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x))
  r += ((20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2) / 3
  r += ((20 * Math.sin(x * Math.PI) + 40 * Math.sin((x / 3) * Math.PI)) * 2) / 3
  r += ((150 * Math.sin((x / 12) * Math.PI) + 300 * Math.sin((x / 30) * Math.PI)) * 2) / 3
  return r
}

export function wgs84ToGcj02(lat: number, lng: number): { lat: number; lng: number } {
  if (!inMainlandChina(lat, lng)) return { lat, lng }
  let dLat = transformLat(lng - 105, lat - 35)
  let dLng = transformLng(lng - 105, lat - 35)
  const radLat = (lat / 180) * Math.PI
  let magic = Math.sin(radLat)
  magic = 1 - EE * magic * magic
  const sqrtMagic = Math.sqrt(magic)
  dLat = (dLat * 180) / (((A * (1 - EE)) / (magic * sqrtMagic)) * Math.PI)
  dLng = (dLng * 180) / ((A / sqrtMagic) * Math.cos(radLat) * Math.PI)
  return { lat: lat + dLat, lng: lng + dLng }
}

/** Inverse of wgs84ToGcj02 via fixed-point iteration (sub-metre accuracy). */
export function gcj02ToWgs84(lat: number, lng: number): { lat: number; lng: number } {
  if (!inMainlandChina(lat, lng)) return { lat, lng }
  let wLat = lat
  let wLng = lng
  for (let i = 0; i < 5; i++) {
    const g = wgs84ToGcj02(wLat, wLng)
    wLat += lat - g.lat
    wLng += lng - g.lng
  }
  return { lat: wLat, lng: wLng }
}

export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(s))
}

export interface MapLink {
  label: string
  url: string
}

/**
 * "Open in maps" link: Google Maps everywhere (a plain URL, no API key, free) except
 * mainland China, where Google is unreliable and shifted, so we link Amap instead.
 */
export function openInMapsLink(p: { name: string; address: string; lat: number; lng: number }): MapLink {
  if (inMainlandChina(p.lat, p.lng)) {
    const g = wgs84ToGcj02(p.lat, p.lng)
    const url = `https://uri.amap.com/marker?position=${g.lng.toFixed(6)},${g.lat.toFixed(6)}&name=${encodeURIComponent(p.name)}&coordinate=gaode&callnative=1`
    return { label: 'Open in Amap', url }
  }
  const query = [p.name, p.address].filter(Boolean).join(', ') || `${p.lat},${p.lng}`
  return { label: 'Open in Google Maps', url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}` }
}

export function googleMapsLink(p: { name: string; address: string; lat: number; lng: number }): MapLink {
  const query = [p.name, p.address].filter(Boolean).join(', ') || `${p.lat},${p.lng}`
  return { label: 'Google Maps', url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}` }
}

/** Turn-by-turn directions: Google Maps outside mainland China, Amap inside. */
export function directionsLink(p: { name: string; lat: number; lng: number }, mode: 'walk' | 'ride'): MapLink {
  if (inMainlandChina(p.lat, p.lng)) {
    const g = wgs84ToGcj02(p.lat, p.lng)
    return { label: 'Directions in Amap', url: `https://uri.amap.com/navigation?to=${g.lng.toFixed(6)},${g.lat.toFixed(6)},${encodeURIComponent(p.name)}&mode=${mode === 'walk' ? 'walk' : 'car'}&coordinate=gaode&callnative=1` }
  }
  return { label: 'Directions in Google Maps', url: `https://www.google.com/maps/dir/?api=1&destination=${p.lat.toFixed(6)},${p.lng.toFixed(6)}&travelmode=${mode === 'walk' ? 'walking' : 'driving'}` }
}

/** The phrase "Please take me here" in the local language, for showing to a driver. */
export function takeMeHerePhrase(lat: number, lng: number): { text: string; language: string } {
  if (inMainlandChina(lat, lng) || (lat > 21.8 && lat < 25.4 && lng > 119.3 && lng < 122.1) || (lat > 22.1 && lat < 22.6 && lng > 113.8 && lng < 114.5)) return { text: '请带我去这里', language: 'Chinese' }
  if (lat > -11.5 && lat < 6.5 && lng > 94.5 && lng < 141.5) return { text: 'Tolong antar saya ke sini', language: 'Indonesian' }
  return { text: 'Please take me here', language: 'English' }
}
