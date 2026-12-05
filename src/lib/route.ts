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
