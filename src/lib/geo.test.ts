import { describe, expect, it } from 'vitest'
import { gcj02ToWgs84, haversineKm, inMainlandChina, openInMapsLink, wgs84ToGcj02 } from './geo'
import { parseCoordinates, parseMapUrl } from './links'

describe('GCJ-02', () => {
  it('shifts mainland coordinates by a few hundred metres and round-trips', () => {
    const wgs = { lat: 31.2304, lng: 121.4737 } // Shanghai
    const gcj = wgs84ToGcj02(wgs.lat, wgs.lng)
    const shift = haversineKm(wgs, gcj) * 1000
    expect(shift).toBeGreaterThan(100)
    expect(shift).toBeLessThan(900)
    const back = gcj02ToWgs84(gcj.lat, gcj.lng)
    expect(haversineKm(wgs, back) * 1000).toBeLessThan(1)
  })
  it('leaves non-mainland points untouched', () => {
    for (const [lat, lng] of [[-6.2088, 106.8456], [22.3193, 114.1694], [25.033, 121.5654], [35.6762, 139.6503]]) {
      expect(inMainlandChina(lat, lng)).toBe(false)
      expect(wgs84ToGcj02(lat, lng)).toEqual({ lat, lng })
    }
  })
})

describe('link parsing', () => {
  it('parses plain coordinates', () => {
    expect(parseCoordinates('-7.7956, 110.3695')).toEqual({ lat: -7.7956, lng: 110.3695 })
    expect(parseCoordinates('hello')).toBeNull()
  })
  it('prefers the !3d!4d pin in Google URLs', () => {
    const u = 'https://www.google.com/maps/place/Borobudur+Temple/@-7.6,110.2,17z/data=!3m1!4b1!4m6!3d-7.6079!4d110.2038'
    expect(parseMapUrl(u)).toEqual({ lat: -7.6079, lng: 110.2038, name: 'Borobudur Temple' })
  })
  it('converts GCJ-02 Google coordinates inside China', () => {
    const w = wgs84ToGcj02(31.2304, 121.4737)
    const p = parseMapUrl(`https://www.google.com/maps/@${w.lat},${w.lng},15z`)!
    expect(haversineKm(p, { lat: 31.2304, lng: 121.4737 }) * 1000).toBeLessThan(1)
  })
  it('parses OSM links', () => {
    expect(parseMapUrl('https://www.openstreetmap.org/?mlat=1.5&mlon=103.7')).toEqual({ lat: 1.5, lng: 103.7 })
  })
})

describe('openInMapsLink', () => {
  it('uses Google Maps outside mainland China and Amap inside', () => {
    expect(openInMapsLink({ name: 'Prambanan', address: 'Sleman', lat: -7.75, lng: 110.49 }).url).toContain('google.com/maps/search')
    expect(openInMapsLink({ name: 'The Bund', address: '', lat: 31.24, lng: 121.49 }).url).toContain('uri.amap.com')
  })
})

describe('mainland China detection', () => {
  const at = (lat: number, lng: number) => inMainlandChina(lat, lng)
  it('is true for Chinese cities', () => {
    for (const [lat, lng] of [[31.23, 121.47], [39.9, 116.4], [30.57, 104.07], [22.54, 114.06], [25.04, 102.7], [21.99, 100.8], [18.25, 109.5], [43.82, 87.62], [29.65, 91.1], [45.75, 126.65], [39.47, 75.99], [43.65, 111.97], [24.0, 97.85]]) expect(at(lat, lng), `${lat},${lng}`).toBe(true)
  })
  it('is false for neighbours', () => {
    for (const [lat, lng] of [[3.14, 101.69], [13.75, 100.5], [21.03, 105.85], [22.34, 103.84], [10.8, 106.7], [17.97, 102.6], [11.56, 104.92], [16.87, 96.2], [27.7, 85.3], [47.92, 106.92], [43.24, 76.9], [42.87, 74.6], [14.6, 120.98], [37.57, 126.98], [22.3, 114.17], [25.03, 121.56]]) expect(at(lat, lng), `${lat},${lng}`).toBe(false)
  })
})
