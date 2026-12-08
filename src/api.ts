import type { ActivityEntry, NearbyResult, TripMeta, Version, ChecklistItem, Expense, Payment, Place, Reservation, SearchResult, Traveler, TripPayload } from './types'

// ---------- Offline write queue ----------
// Writes that fail because there is no connection are stored and replayed in order once we're back
// online. The UI applies them optimistically, so the app keeps working in a tunnel or abroad.
interface Queued {
  qid: string
  path: string
  method: string
  body?: string
  who?: string
}
const QKEY = 'queue.v1'
const readQueue = (): Queued[] => {
  try {
    return JSON.parse(localStorage.getItem(QKEY) || '[]')
  } catch {
    return []
  }
}
const writeQueue = (q: Queued[]) => {
  localStorage.setItem(QKEY, JSON.stringify(q))
  window.dispatchEvent(new Event('queue-changed'))
}
export const pendingCount = (): number => readQueue().length

export class HttpError extends Error {
  constructor(message: string, public status: number) {
    super(message)
  }
}

/** Which traveler this device is, per trip (chosen in Money or when liking a place). */
export const me = {
  get: (token: string) => localStorage.getItem(`me.${token}`) ?? '',
  set: (token: string, id: string) => { localStorage.setItem(`me.${token}`, id); window.dispatchEvent(new Event('me-changed')) },
}
const whoFor = (path: string) => { const m = path.match(/^\/api\/trips\/([a-z0-9]+)/); return m ? me.get(m[1]) : '' }

async function send(path: string, method: string, body?: string, who?: string): Promise<Response> {
  const headers: Record<string, string> = {}
  if (body) headers['Content-Type'] = 'application/json'
  if (who) headers['X-Traveler'] = who
  return fetch(path, { method, body, headers })
}

async function req<T>(path: string, init: { method?: string; body?: string } = {}): Promise<T> {
  const method = init.method ?? 'GET'
  let res: Response
  try {
    res = await send(path, method, init.body, method === 'GET' ? undefined : whoFor(path))
  } catch {
    if (method === 'GET') throw new Error('You appear to be offline')
    writeQueue([...readQueue(), { qid: Math.random().toString(36).slice(2), path, method, body: init.body, who: whoFor(path) }])
    return { queued: true } as T
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new HttpError((data as { error?: string }).error || `Request failed (${res.status})`, res.status)
  return data as T
}

let flushing = false
/** Replay queued writes. Returns how many were applied. Server-rejected writes are dropped (and counted). */
export async function flushQueue(): Promise<{ applied: number; rejected: number }> {
  if (flushing) return { applied: 0, rejected: 0 }
  flushing = true
  let applied = 0
  let rejected = 0
  try {
    for (;;) {
      const q = readQueue()
      if (!q.length) break
      const item = q[0]
      let res: Response
      try {
        res = await send(item.path, item.method, item.body, item.who)
      } catch {
        break // still offline
      }
      if (res.ok) applied++
      else if (res.status >= 500) break // try again later
      else rejected++
      writeQueue(readQueue().slice(1))
    }
  } finally {
    flushing = false
  }
  return { applied, rejected }
}

// ---------- Local copy of each trip (used when offline) ----------
export const tripCache = {
  save(token: string, payload: TripPayload) {
    try { localStorage.setItem(`trip.${token}`, JSON.stringify(payload)) } catch { /* quota */ }
  },
  load(token: string): TripPayload | null {
    try {
      const raw = localStorage.getItem(`trip.${token}`)
      return raw ? (JSON.parse(raw) as TripPayload) : null
    } catch {
      return null
    }
  },
  remove(token: string) {
    localStorage.removeItem(`trip.${token}`)
  },
}

const j = (b: unknown) => JSON.stringify(b)
const t = (token: string) => `/api/trips/${token}`

export const api = {
  createTrip: (b: { title: string; startDate: string | null; days: number }) =>
    req<{ editToken: string; viewToken: string }>('/api/trips', { method: 'POST', body: j(b) }),
  getTrip: (token: string, since?: number) =>
    req<TripPayload | { unchanged: true; rev: number }>(`${t(token)}${since ? `?since=${since}` : ''}`),
  getShare: (token: string) => req<{ viewToken: string }>(`${t(token)}/share`),
  updateTrip: (token: string, b: { title?: string; startDate?: string | null; days?: number; homeCurrency?: string | null; dayMeta?: TripMeta['dayMeta'] }) =>
    req<{ ok: boolean }>(t(token), { method: 'PATCH', body: j(b) }),
  deleteTrip: (token: string) => req<{ ok: boolean }>(t(token), { method: 'DELETE' }),

  addPlace: (token: string, b: Partial<Place> & { name: string; lat: number; lng: number }) =>
    req<{ place: Place }>(`${t(token)}/places`, { method: 'POST', body: j(b) }),
  updatePlace: (token: string, id: string, b: Partial<Pick<Place, 'name' | 'notes' | 'time' | 'duration' | 'hours'>>) =>
    req<{ ok: boolean }>(`${t(token)}/places/${id}`, { method: 'PATCH', body: j(b) }),
  deletePlace: (token: string, id: string) => req<{ ok: boolean }>(`${t(token)}/places/${id}`, { method: 'DELETE' }),
  /** Moves are sent in chunks: the free D1 tier allows only 50 queries per request. */
  async reorder(token: string, moves: { id: string; day: number | null; position: number }[]) {
    for (let i = 0; i < moves.length; i += 25) {
      await req<{ ok: boolean }>(`${t(token)}/reorder`, { method: 'POST', body: j({ moves: moves.slice(i, i + 25) }) })
    }
    return { ok: true }
  },

  addTraveler: (token: string, name: string) => req<{ traveler: Traveler }>(`${t(token)}/travelers`, { method: 'POST', body: j({ name }) }),
  renameTraveler: (token: string, id: string, name: string) => req<{ ok: boolean }>(`${t(token)}/travelers/${id}`, { method: 'PATCH', body: j({ name }) }),
  deleteTraveler: (token: string, id: string) => req<{ ok: boolean }>(`${t(token)}/travelers/${id}`, { method: 'DELETE' }),

  saveExpense: (token: string, e: Expense) => req<{ ok: boolean }>(`${t(token)}/expenses/${e.id}`, { method: 'PUT', body: j(e) }),
  deleteExpense: (token: string, id: string) => req<{ ok: boolean }>(`${t(token)}/expenses/${id}`, { method: 'DELETE' }),
  savePayment: (token: string, p: Payment) => req<{ ok: boolean }>(`${t(token)}/payments/${p.id}`, { method: 'PUT', body: j(p) }),
  deletePayment: (token: string, id: string) => req<{ ok: boolean }>(`${t(token)}/payments/${id}`, { method: 'DELETE' }),

  saveReservation: (token: string, r: Reservation) => req<{ ok: boolean }>(`${t(token)}/reservations/${r.id}`, { method: 'PUT', body: j(r) }),
  deleteReservation: (token: string, id: string) => req<{ ok: boolean }>(`${t(token)}/reservations/${id}`, { method: 'DELETE' }),
  saveChecklistItem: (token: string, i: ChecklistItem) => req<{ ok: boolean }>(`${t(token)}/checklist/${i.id}`, { method: 'PUT', body: j(i) }),
  deleteChecklistItem: (token: string, id: string) => req<{ ok: boolean }>(`${t(token)}/checklist/${id}`, { method: 'DELETE' }),

  activity: (token: string) => req<{ activity: ActivityEntry[]; versions: Version[] }>(`${t(token)}/activity`),
  restore: (token: string, id: number) => req<{ ok: boolean }>(`${t(token)}/restore/${id}`, { method: 'POST' }),
  vote: (token: string, placeId: string, travelerId: string, on: boolean) =>
    req<{ ok: boolean }>(`${t(token)}/places/${placeId}/votes/${travelerId}`, { method: on ? 'PUT' : 'DELETE' }),
  nearby: (lat: number, lng: number, kind: string) => req<{ results: NearbyResult[] }>(`/api/nearby?lat=${lat.toFixed(5)}&lng=${lng.toFixed(5)}&kind=${kind}`),
  weather: (lat: number, lng: number, start: string, end: string) => req<{ days: import('./lib/weather').DayWeather[] }>(`/api/weather?lat=${lat.toFixed(2)}&lng=${lng.toFixed(2)}&start=${start}&end=${end}`),
  localName: (lat: number, lng: number) => req<{ name: string; address: string }>(`/api/localname?lat=${lat.toFixed(6)}&lng=${lng.toFixed(6)}`),
  fx: (from: string, to: string, date: string) => req<{ rate: number; source: string; date: string }>(`/api/fx?from=${from}&to=${to}&date=${date}`),
  search: (q: string, near?: { lat: number; lng: number }) =>
    req<{ results: SearchResult[] }>(`/api/search?q=${encodeURIComponent(q)}${near ? `&lat=${near.lat}&lng=${near.lng}` : ''}`),
  resolve: (url: string) => req<{ finalUrl: string }>(`/api/resolve?url=${encodeURIComponent(url)}`),
}

// ---------- Locally remembered trips (so you can find them again on this device) ----------
export interface SavedTrip {
  token: string
  title: string
  canEdit: boolean
}
const KEY = 'trips.v1'
export const savedTrips = {
  list(): SavedTrip[] {
    try {
      return JSON.parse(localStorage.getItem(KEY) || '[]')
    } catch {
      return []
    }
  },
  upsert(trip: SavedTrip) {
    const rest = this.list().filter((x) => x.token !== trip.token)
    localStorage.setItem(KEY, JSON.stringify([trip, ...rest]))
  },
  remove(token: string) {
    localStorage.setItem(KEY, JSON.stringify(this.list().filter((x) => x.token !== token)))
    tripCache.remove(token)
  },
}
