import type { Place, SearchResult, TripPayload } from './types'

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error((data as { error?: string }).error || `Request failed (${res.status})`)
  return data as T
}

export const api = {
  createTrip: (b: { title: string; startDate: string | null; days: number }) =>
    req<{ editToken: string; viewToken: string }>('/api/trips', { method: 'POST', body: JSON.stringify(b) }),
  getTrip: (token: string, since?: number) =>
    req<TripPayload | { unchanged: true; rev: number }>(`/api/trips/${token}${since ? `?since=${since}` : ''}`),
  updateTrip: (token: string, b: { title?: string; startDate?: string | null; days?: number }) =>
    req<{ ok: boolean }>(`/api/trips/${token}`, { method: 'PATCH', body: JSON.stringify(b) }),
  addPlace: (token: string, b: Partial<Place> & { name: string; lat: number; lng: number }) =>
    req<{ place: Place }>(`/api/trips/${token}/places`, { method: 'POST', body: JSON.stringify(b) }),
  updatePlace: (token: string, id: string, b: Partial<Pick<Place, 'name' | 'notes' | 'time'>>) =>
    req<{ ok: boolean }>(`/api/trips/${token}/places/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  deletePlace: (token: string, id: string) => req<{ ok: boolean }>(`/api/trips/${token}/places/${id}`, { method: 'DELETE' }),
  reorder: (token: string, moves: { id: string; day: number | null; position: number }[]) =>
    req<{ ok: boolean }>(`/api/trips/${token}/reorder`, { method: 'POST', body: JSON.stringify({ moves }) }),
  search: (q: string, near?: { lat: number; lng: number }) =>
    req<{ results: SearchResult[] }>(`/api/search?q=${encodeURIComponent(q)}${near ? `&lat=${near.lat}&lng=${near.lng}` : ''}`),
  resolve: (url: string) => req<{ finalUrl: string }>(`/api/resolve?url=${encodeURIComponent(url)}`),
}

// ---- Locally remembered trips (so you can find them again on this device) ----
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
  upsert(t: SavedTrip) {
    const rest = this.list().filter((x) => x.token !== t.token)
    localStorage.setItem(KEY, JSON.stringify([t, ...rest]))
  },
  remove(token: string) {
    localStorage.setItem(KEY, JSON.stringify(this.list().filter((x) => x.token !== token)))
  },
}
