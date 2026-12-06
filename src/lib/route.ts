import { haversineKm } from './geo'

export type Profile = 'car' | 'foot'

export interface Matrix {
  durations: number[][] // seconds
  distances: number[][] // metres
  estimated: boolean // true when we fell back to straight-line guesses
}

interface Pt {
  lat: number
  lng: number
}

const SPEED_KMH: Record<Profile, number> = { car: 30, foot: 4.5 } // city averages for the fallback
const mem = new Map<string, Matrix>()

export function estimateMatrix(pts: Pt[], profile: Profile): Matrix {
  const n = pts.length
  const durations = Array.from({ length: n }, () => Array<number>(n).fill(0))
  const distances = Array.from({ length: n }, () => Array<number>(n).fill(0))
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const km = haversineKm(pts[i], pts[j]) * 1.35 // roads are not straight
      distances[i][j] = km * 1000
      durations[i][j] = (km / SPEED_KMH[profile]) * 3600
    }
  return { durations, distances, estimated: true }
}

/** Real road travel times via our Worker (OSRM on OpenStreetMap data), cached; falls back to estimates. */
export async function getMatrix(pts: Pt[], profile: Profile): Promise<Matrix> {
  if (pts.length < 2) return estimateMatrix(pts, profile)
  const coords = pts.map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(';')
  const key = `mx.${profile}.${coords}`
  const hit = mem.get(key)
  if (hit) return hit
  try {
    const stored = localStorage.getItem(key)
    if (stored) {
      const m = JSON.parse(stored) as Matrix
      mem.set(key, m)
      return m
    }
  } catch { /* ignore */ }
  try {
    const r = await fetch(`/api/matrix?profile=${profile}&coords=${encodeURIComponent(coords)}`)
    if (!r.ok) throw new Error(String(r.status))
    const d = (await r.json()) as { durations: (number | null)[][]; distances: (number | null)[][] }
    const est = estimateMatrix(pts, profile)
    let patched = false
    const fix = (a: (number | null)[][], fb: number[][]) => a.map((row, i) => row.map((v, j) => (v == null ? (patched = true, fb[i][j]) : v)))
    const m: Matrix = { durations: fix(d.durations, est.durations), distances: fix(d.distances, est.distances), estimated: patched }
    mem.set(key, m)
    try { localStorage.setItem(key, JSON.stringify(m)) } catch { /* quota */ }
    return m
  } catch {
    return estimateMatrix(pts, profile)
  }
}

export function formatDuration(seconds: number): string {
  const m = Math.max(1, Math.round(seconds / 60))
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`
}

export const formatDistance = (metres: number): string => (metres < 950 ? `${Math.round(metres / 10) * 10} m` : `${(metres / 1000).toFixed(1)} km`)

// ---------- Choosing a travel mode per leg ----------
export interface Legs {
  car: Matrix
  foot: Matrix
}

/** Time to get a taxi/ride and get going, added to every ride. */
export const RIDE_OVERHEAD_S = 300
const WALK_MAX_S = 12 * 60

export async function getLegs(pts: Pt[]): Promise<Legs> {
  const [car, foot] = await Promise.all([getMatrix(pts, 'car'), getMatrix(pts, 'foot')])
  return { car, foot }
}

export type Mode = 'walk' | 'ride'
export interface Suggestion {
  mode: Mode
  seconds: number // door to door, for the suggested mode
  meters: number
  walkSeconds: number
  rideSeconds: number
  estimated: boolean
}

export function suggest(l: Legs, i: number, j: number): Suggestion {
  const walkSeconds = l.foot.durations[i][j]
  const rideSeconds = l.car.durations[i][j] + RIDE_OVERHEAD_S
  const mode: Mode = walkSeconds <= WALK_MAX_S || walkSeconds <= rideSeconds ? 'walk' : 'ride'
  return {
    mode,
    seconds: mode === 'walk' ? walkSeconds : rideSeconds,
    meters: mode === 'walk' ? l.foot.distances[i][j] : l.car.distances[i][j],
    walkSeconds,
    rideSeconds,
    estimated: l.car.estimated || l.foot.estimated,
  }
}

/** Matrix of the best door-to-door time for every pair: what the optimizer and schedule use. */
export function bestMatrix(l: Legs): Matrix {
  const n = l.car.durations.length
  const durations = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : suggest(l, i, j).seconds)))
  const distances = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : suggest(l, i, j).meters)))
  return { durations, distances, estimated: l.car.estimated || l.foot.estimated }
}
