import { inMainlandChina } from './geo'

export interface Country {
  code: string
  name: string
  numbers: { label: string; number: string }[]
  tip?: string
}

// Emergency numbers for the places Pergiyuk users mostly go. 112 also works from most mobile phones.
type Box = [number, number, number, number] // lat min, lat max, lng min, lng max
type Poly = [number, number][] // [lng, lat] corners

// Rough outlines where a box would swallow a neighbour (Malaysia sits between Sumatra and Kalimantan)
const PENINSULAR_MY: Poly = [[100.1, 6.45], [101.1, 5.75], [101.8, 5.8], [102.6, 6.3], [103.5, 4.6], [104.4, 2.6], [104.4, 1.35], [103.6, 1.25], [102.25, 2.2], [101.3, 2.6], [100.6, 3.9], [100.2, 5.3], [99.6, 6.5]]
const MY_BORNEO: Poly = [[109.6, 2.1], [109.6, 1.5], [110.4, 0.85], [111.8, 1.0], [112.6, 1.5], [113.6, 1.2], [114.6, 2.0], [115.2, 3.0], [115.6, 4.2], [117.0, 4.2], [118.0, 4.3], [119.4, 5.0], [119.4, 7.4], [116.5, 7.2], [115.0, 4.9], [113.9, 4.6], [111.5, 2.9]]
function inPoly(lat: number, lng: number, poly: Poly): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

const COUNTRIES: (Country & { box: Box[]; poly?: Poly[] })[] = [
  { code: 'HK', name: 'Hong Kong', box: [[22.15, 22.51, 113.83, 114.45]], numbers: [{ label: 'Police, fire, ambulance', number: '999' }] },
  { code: 'MO', name: 'Macau', box: [[22.1, 22.22, 113.52, 113.6]], numbers: [{ label: 'Police, fire, ambulance', number: '999' }] },
  { code: 'TW', name: 'Taiwan', box: [[21.8, 25.4, 119.3, 122.1]], numbers: [{ label: 'Police', number: '110' }, { label: 'Fire and ambulance', number: '119' }] },
  { code: 'SG', name: 'Singapore', box: [[1.15, 1.48, 103.6, 104.1]], numbers: [{ label: 'Police', number: '999' }, { label: 'Ambulance and fire', number: '995' }] },
  { code: 'CN', name: 'China', box: [], numbers: [{ label: 'Police', number: '110' }, { label: 'Ambulance', number: '120' }, { label: 'Fire', number: '119' }, { label: 'Traffic accident', number: '122' }], tip: 'Operators often speak only Chinese: show the hotel card below to someone nearby for help.' },
  { code: 'MY', name: 'Malaysia', box: [], poly: [PENINSULAR_MY, MY_BORNEO], numbers: [{ label: 'Police, fire, ambulance', number: '999' }, { label: 'From a mobile phone', number: '112' }] },
  { code: 'ID', name: 'Indonesia', box: [[-11.2, 6.2, 94.7, 141.1]], numbers: [{ label: 'All emergencies', number: '112' }, { label: 'Police', number: '110' }, { label: 'Ambulance', number: '118' }, { label: 'Fire', number: '113' }] },
  { code: 'TH', name: 'Thailand', box: [[5.6, 20.5, 97.3, 105.7]], numbers: [{ label: 'Police', number: '191' }, { label: 'Ambulance', number: '1669' }, { label: 'Fire', number: '199' }, { label: 'Tourist police (English)', number: '1155' }] },
  { code: 'VN', name: 'Vietnam', box: [[8.4, 23.4, 102.1, 109.5]], numbers: [{ label: 'Police', number: '113' }, { label: 'Fire', number: '114' }, { label: 'Ambulance', number: '115' }] },
  { code: 'KR', name: 'South Korea', box: [[33, 38.7, 124.5, 129.6]], numbers: [{ label: 'Police', number: '112' }, { label: 'Fire and ambulance', number: '119' }, { label: 'Tourist help line', number: '1330' }] },
  { code: 'JP', name: 'Japan', box: [[24, 45.6, 122.9, 146]], numbers: [{ label: 'Police', number: '110' }, { label: 'Fire and ambulance', number: '119' }] },
]

/** Best guess of the country at a point (only for the countries above). HK/MO/TW are checked before China. */
export function countryAt(lat: number, lng: number): Country | null {
  for (const c of COUNTRIES) {
    if (c.code === 'CN' ? inMainlandChina(lat, lng) : c.box.some(([a, b, x, y]) => lat >= a && lat <= b && lng >= x && lng <= y) || !!c.poly?.some((p) => inPoly(lat, lng, p))) {
      const { box: _box, poly: _poly, ...rest } = c
      void _box; void _poly
      return rest
    }
  }
  return null
}

/** Countries a trip visits, in order of first appearance. */
export function tripCountries(points: { lat: number; lng: number }[]): Country[] {
  const seen = new Map<string, Country>()
  for (const p of points) {
    const c = countryAt(p.lat, p.lng)
    if (c && !seen.has(c.code)) seen.set(c.code, c)
  }
  return [...seen.values()]
}
