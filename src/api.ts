import type { Expense, Payment, Place, SearchResult, Traveler, TripPayload } from './types'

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
  updateTrip: (token: string, b: { title?: string; startDate?: string | null; days?: number; homeCurrency?: string | null }) =>
    req<{ ok: boolean }>(`/api/trips/${token}`, { method: 'PATCH', body: JSON.stringify(b) }),
  addPlace: (token: string, b: Partial<Place> & { name: string; lat: number; lng: number }) =>
    req<{ place: Place }>(`/api/trips/${token}/places`, { method: 'POST', body: JSON.stringify(b) }),
  updatePlace: (token: string, id: string, b: Partial<Pick<Place, 'name' | 'notes' | 'time'>>) =>
    req<{ ok: boolean }>(`/api/trips/${token}/places/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  deletePlace: (token: string, id: string) => req<{ ok: boolean }>(`/api/trips/${token}/places/${id}`, { method: 'DELETE' }),
  reorder: (token: string, moves: { id: string; day: number | null; position: number }[]) =>
    req<{ ok: boolean }>(`/api/trips/${token}/reorder`, { method: 'POST', body: JSON.stringify({ moves }) }),
  addTraveler: (token: string, name: string) =>
    req<{ traveler: Traveler }>(`/api/trips/${token}/travelers`, { method: 'POST', body: JSON.stringify({ name }) }),
  renameTraveler: (token: string, id: string, name: string) =>
    req<{ ok: boolean }>(`/api/trips/${token}/travelers/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
  deleteTraveler: (token: string, id: string) => req<{ ok: boolean }>(`/api/trips/${token}/travelers/${id}`, { method: 'DELETE' }),
  saveExpense: (token: string, e: Expense) =>
    req<{ ok: boolean }>(`/api/trips/${token}/expenses/${e.id}`, { method: 'PUT', body: JSON.stringify(e) }),
  deleteExpense: (token: string, id: string) => req<{ ok: boolean }>(`/api/trips/${token}/expenses/${id}`, { method: 'DELETE' }),
  savePayment: (token: string, p: Payment) =>
    req<{ ok: boolean }>(`/api/trips/${token}/payments/${p.id}`, { method: 'PUT', body: JSON.stringify(p) }),
  deletePayment: (token: string, id: string) => req<{ ok: boolean }>(`/api/trips/${token}/payments/${id}`, { method: 'DELETE' }),
  fx: (from: string, to: string, date: string) =>
    req<{ rate: number; source: string; date: string }>(`/api/fx?from=${from}&to=${to}&date=${date}`),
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
