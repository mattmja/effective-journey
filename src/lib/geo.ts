// Coordinate helpers. The app stores WGS-84 everywhere (what OpenStreetMap uses).
// Inside mainland China, Google/Amap/Apple data uses GCJ-02, a deliberately shifted
// system, so coordinates have to be converted at the edges.

const A = 6378245.0
const EE = 0.00669342162296594323

export function outOfChinaRect(lat: number, lng: number): boolean {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271
}

/** Mainland China only (excludes Hong Kong, Macau, Taiwan, which use WGS-84). */
export function inMainlandChina(lat: number, lng: number): boolean {
  if (outOfChinaRect(lat, lng)) return false
  const inBox = (a: number, b: number, c: number, d: number) => lat >= a && lat <= b && lng >= c && lng <= d
  if (inBox(21.8, 25.4, 119.3, 122.1)) return false // Taiwan
  if (inBox(22.1, 22.6, 113.8, 114.5)) return false // Hong Kong
  if (inBox(22.1, 22.22, 113.52, 113.6)) return false // Macau
  // Rough exclusion of neighbours that fall inside the rectangle
  if (lat < 18 && lng > 108) return false // South China Sea / Philippines edge
  if (lng > 123.5 && lat < 40) return false // Japan / Korea side
  if (lng > 129.5 && lat > 40) return false // Russia / Korea north
  if (lng < 97.3 && lat < 28) return false // Myanmar / India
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
