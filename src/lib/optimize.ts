import { closeAt, nextOpen, toMinutes, type DayRanges } from './hours'
import { haversineKm } from './geo'

export interface Stop {
  id: string
  lat: number
  lng: number
  time: string | null // fixed arrival time "HH:MM" (pins the stop in the schedule)
  duration: number // minutes spent there
  hours: DayRanges | null
}

export type Issue = 'closed' | 'late' | 'closes-early' | null

export interface Visit {
  idx: number
  arrive: number // minutes since midnight
  depart: number
  travel: number // minutes from the previous stop
  wait: number
  issue: Issue
}

/** Walk through a day in the given order and work out arrival times and problems. */
export function timeline(order: number[], stops: Stop[], M: number[][], startMin: number, weekday: number | null): Visit[] {
  const out: Visit[] = []
  let cur = startMin
  let prev = -1
  for (const idx of order) {
    const s = stops[idx]
    const travel = prev < 0 ? 0 : M[prev][idx] / 60
    let arrive = cur + travel
    let wait = 0
    let issue: Issue = null
    if (s.time) {
      const t = toMinutes(s.time)
      if (arrive < t) (wait += t - arrive, (arrive = t))
      else if (arrive > t + 10) issue = 'late'
    }
    if (s.hours && weekday !== null) {
      const open = nextOpen(s.hours, weekday, arrive)
      if (open === null) issue = 'closed'
      else {
        wait += open - arrive
        arrive = open
        if (arrive + s.duration > closeAt(s.hours, weekday, arrive) + 0.5) issue ??= 'closes-early'
      }
    }
    const depart = arrive + s.duration
    out.push({ idx, arrive, depart, travel, wait, issue })
    cur = depart
    prev = idx
  }
  return out
}

export function cost(order: number[], stops: Stop[], M: number[][], startMin: number, weekday: number | null): number {
  let c = 0
  for (const v of timeline(order, stops, M, startMin, weekday)) {
    c += v.travel * 60 + v.wait * 18 + (v.issue ? 100_000 : 0)
  }
  return c
}

function* permutations<T>(items: T[]): Generator<T[]> {
  if (items.length <= 1) return void (yield items)
  for (let i = 0; i < items.length; i++) {
    const rest = [...items.slice(0, i), ...items.slice(i + 1)]
    for (const p of permutations(rest)) yield [items[i], ...p]
  }
}

export interface OptimizeOptions {
  fixedStart: boolean // keep the current first stop first (e.g. your hotel)
  fixedEnd?: boolean // keep the last stop last (e.g. back to the hotel)
  startMin: number // when the day starts
  weekday: number | null // 0 = Monday; null when the trip has no dates
}

/**
 * Best visiting order for one day. Exact (brute force) up to 8 free stops, otherwise nearest-neighbour
 * followed by 2-opt / relocate local search. Fixed-time stops and opening hours are part of the cost,
 * so the result avoids closed places and keeps appointments reachable where possible.
 */
export function optimizeOrder(stops: Stop[], M: number[][], o: OptimizeOptions): number[] {
  const n = stops.length
  const all = Array.from({ length: n }, (_, i) => i)
  if (n <= 2) return all
  const head = o.fixedStart ? [0] : []
  const tail = o.fixedEnd && n - head.length > 1 ? [n - 1] : []
  const free = all.slice(head.length, n - tail.length)
  const c = (order: number[]) => cost(order, stops, M, o.startMin, o.weekday)

  if (free.length <= 8) {
    let best = all
    let bestCost = Infinity
    for (const p of permutations(free)) {
      const order = [...head, ...p, ...tail]
      const v = c(order)
      if (v < bestCost) (bestCost = v, (best = order))
    }
    return best
  }

  // Nearest neighbour start
  const left = new Set(free)
  const order = [...head]
  let cur = head.length ? 0 : free[0]
  if (!head.length) (order.push(cur), left.delete(cur))
  while (left.size) {
    let next = -1
    for (const j of left) if (next < 0 || M[cur][j] < M[cur][next]) next = j
    order.push(next)
    left.delete(next)
    cur = next
  }
  order.push(...tail)
  let best = c(order)
  const lo = head.length
  const hi = n - tail.length
  for (let pass = 0; pass < 40; pass++) {
    let improved = false
    for (let i = lo; i < hi - 1; i++) {
      for (let j = i + 1; j < hi; j++) {
        const cand = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)]
        const v = c(cand)
        if (v + 1e-6 < best) (order.splice(0, n, ...cand), (best = v), (improved = true))
      }
    }
    for (let i = lo; i < hi; i++) {
      for (let j = lo; j < hi; j++) {
        if (i === j) continue
        const cand = [...order]
        const [x] = cand.splice(i, 1)
        cand.splice(j, 0, x)
        const v = c(cand)
        if (v + 1e-6 < best) (order.splice(0, n, ...cand), (best = v), (improved = true))
      }
    }
    if (!improved) break
  }
  return order
}

// ---------- Grouping places into days by proximity ----------

interface Pt {
  id: string
  lat: number
  lng: number
}

/** Balanced k-means: at most `cap` per cluster. Deterministic (farthest-point initialisation). */
export function clusterPlaces(points: Pt[], k: number, cap: number): Pt[][] {
  k = Math.max(1, Math.min(k, points.length))
  if (!points.length) return []
  const centers: Pt[] = [points[0]]
  while (centers.length < k) {
    let far = points[0]
    let farD = -1
    for (const p of points) {
      const d = Math.min(...centers.map((c) => haversineKm(p, c)))
      if (d > farD) (farD = d, (far = p))
    }
    centers.push(far)
  }
  let cs = centers.map((c) => ({ lat: c.lat, lng: c.lng }))
  let groups: Pt[][] = []
  for (let iter = 0; iter < 25; iter++) {
    groups = cs.map(() => [])
    // assign nearest-first so the closest pairs claim capacity first
    const pairs = points.flatMap((p, pi) => cs.map((c, ci) => ({ pi, ci, d: haversineKm(p, c) }))).sort((a, b) => a.d - b.d)
    const placed = new Set<number>()
    for (const { pi, ci } of pairs) {
      if (placed.has(pi) || groups[ci].length >= cap) continue
      groups[ci].push(points[pi])
      placed.add(pi)
    }
    for (let pi = 0; pi < points.length; pi++) if (!placed.has(pi)) groups.reduce((a, b) => (a.length <= b.length ? a : b)).push(points[pi]) // cap too small: spill
    const next = groups.map((g, i) => (g.length ? { lat: g.reduce((a, p) => a + p.lat, 0) / g.length, lng: g.reduce((a, p) => a + p.lng, 0) / g.length } : cs[i]))
    const moved = next.some((n, i) => Math.abs(n.lat - cs[i].lat) + Math.abs(n.lng - cs[i].lng) > 1e-7)
    cs = next
    if (!moved) break
  }
  // Order clusters into a travel chain starting from the one closest to `points[0]`'s side: nearest-neighbour on centroids
  const idx = groups.map((_, i) => i).filter((i) => groups[i].length)
  const chain: number[] = []
  let cur = idx.reduce((a, b) => (cs[a].lat + cs[a].lng <= cs[b].lat + cs[b].lng ? a : b))
  const rest = new Set(idx)
  while (rest.size) {
    chain.push(cur)
    rest.delete(cur)
    let nx = -1
    for (const j of rest) if (nx < 0 || haversineKm(cs[cur], cs[j]) < haversineKm(cs[cur], cs[nx])) nx = j
    if (nx < 0) break
    cur = nx
  }
  return chain.map((i) => groups[i])
}

/** Add a copy of stop `from` as a new last stop (e.g. "back to the hotel") to a travel-time matrix. */
export function withReturn(M: number[][], from: number): number[][] {
  const out = M.map((row, i) => [...row, M[i][from]])
  out.push([...M[from], 0])
  return out
}
