import { Hono } from 'hono'
import { RESOLVE_ALLOWED_HOSTS, unwrapConsent, validLatLng } from '../src/lib/links'
import type { Place, SearchResult, TripMeta } from '../src/types'

type Env = { Bindings: { DB: D1Database } }
const app = new Hono<Env>()

const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'
function randomId(len: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(len))
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('')
}

interface TripRow {
  id: string
  edit_token: string
  view_token: string
  title: string
  start_date: string | null
  days: number
  rev: number
}

async function loadTrip(db: D1Database, token: string): Promise<{ row: TripRow; canEdit: boolean } | null> {
  const row = await db
    .prepare('SELECT id, edit_token, view_token, title, start_date, days, rev FROM trips WHERE edit_token = ?1 OR view_token = ?1')
    .bind(token)
    .first<TripRow>()
  return row ? { row, canEdit: row.edit_token === token } : null
}

const touch = (db: D1Database, tripId: string) =>
  db.prepare('UPDATE trips SET rev = rev + 1, updated_at = ?2 WHERE id = ?1').bind(tripId, Date.now())

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '')
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const isTime = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)

function toMeta(row: TripRow, canEdit: boolean): TripMeta {
  return { title: row.title, startDate: row.start_date, days: row.days, rev: row.rev, canEdit }
}

// ---------- Trips ----------

app.post('/api/trips', async (c) => {
  const body = await c.req.json().catch(() => ({}))
  const title = str(body.title, 120).trim() || 'Untitled trip'
  const days = Math.min(60, Math.max(1, Math.floor(Number(body.days)) || 3))
  const startDate = isDate(body.startDate) ? body.startDate : null
  const id = randomId(12)
  const editToken = randomId(24)
  const viewToken = randomId(24)
  const now = Date.now()
  await c.env.DB.prepare(
    'INSERT INTO trips (id, edit_token, view_token, title, start_date, days, rev, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,1,?7,?7)',
  )
    .bind(id, editToken, viewToken, title, startDate, days, now)
    .run()
  return c.json({ editToken, viewToken })
})

app.get('/api/trips/:token', async (c) => {
  const found = await loadTrip(c.env.DB, c.req.param('token'))
  if (!found) return c.json({ error: 'Trip not found' }, 404)
  const since = Number(c.req.query('since'))
  if (since && since === found.row.rev) return c.json({ unchanged: true, rev: found.row.rev })
  const { results } = await c.env.DB.prepare(
    'SELECT id, day, position, name, address, lat, lng, time, notes FROM places WHERE trip_id = ?1 ORDER BY day IS NOT NULL, day, position',
  )
    .bind(found.row.id)
    .all<Place>()
  return c.json({ trip: toMeta(found.row, found.canEdit), places: results })
})

app.patch('/api/trips/:token', async (c) => {
  const found = await loadTrip(c.env.DB, c.req.param('token'))
  if (!found) return c.json({ error: 'Trip not found' }, 404)
  if (!found.canEdit) return c.json({ error: 'View-only link' }, 403)
  const b = await c.req.json().catch(() => ({}))
  const title = typeof b.title === 'string' ? b.title.slice(0, 120).trim() || found.row.title : found.row.title
  const startDate = 'startDate' in b ? (isDate(b.startDate) ? b.startDate : null) : found.row.start_date
  const days = b.days !== undefined ? Math.min(60, Math.max(1, Math.floor(Number(b.days)) || found.row.days)) : found.row.days
  const stmts = [
    c.env.DB.prepare('UPDATE trips SET title = ?2, start_date = ?3, days = ?4 WHERE id = ?1').bind(found.row.id, title, startDate, days),
  ]
  if (days < found.row.days) {
    // Days removed: move their places back to the ideas list rather than deleting them
    stmts.push(c.env.DB.prepare('UPDATE places SET day = NULL, position = position + 1000 WHERE trip_id = ?1 AND day > ?2').bind(found.row.id, days))
  }
  stmts.push(touch(c.env.DB, found.row.id))
  await c.env.DB.batch(stmts)
  return c.json({ ok: true })
})

app.get('/api/trips/:token/share', async (c) => {
  const found = await loadTrip(c.env.DB, c.req.param('token'))
  if (!found) return c.json({ error: 'Trip not found' }, 404)
  if (!found.canEdit) return c.json({ error: 'View-only link' }, 403)
  return c.json({ viewToken: found.row.view_token })
})

// ---------- Places ----------

app.post('/api/trips/:token/places', async (c) => {
  const found = await loadTrip(c.env.DB, c.req.param('token'))
  if (!found) return c.json({ error: 'Trip not found' }, 404)
  if (!found.canEdit) return c.json({ error: 'View-only link' }, 403)
  const b = await c.req.json().catch(() => ({}))
  const name = str(b.name, 200).trim()
  const lat = Number(b.lat)
  const lng = Number(b.lng)
  if (!name || !validLatLng(lat, lng)) return c.json({ error: 'Invalid place' }, 400)
  const day = b.day === null || b.day === undefined ? null : Math.floor(Number(b.day))
  if (day !== null && (!(day >= 1) || day > found.row.days)) return c.json({ error: 'Invalid day' }, 400)
  const last = await c.env.DB.prepare('SELECT COALESCE(MAX(position), -1) AS p FROM places WHERE trip_id = ?1 AND day IS ?2')
    .bind(found.row.id, day)
    .first<{ p: number }>()
  const place: Place = {
    id: randomId(12),
    day,
    position: (last?.p ?? -1) + 1,
    name,
    address: str(b.address, 300),
    lat,
    lng,
    time: isTime(b.time) ? b.time : null,
    notes: str(b.notes, 2000),
  }
  await c.env.DB.batch([
    c.env.DB.prepare(
      'INSERT INTO places (id, trip_id, day, position, name, address, lat, lng, time, notes, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)',
    ).bind(place.id, found.row.id, place.day, place.position, place.name, place.address, place.lat, place.lng, place.time, place.notes, Date.now()),
    touch(c.env.DB, found.row.id),
  ])
  return c.json({ place })
})

app.patch('/api/trips/:token/places/:id', async (c) => {
  const found = await loadTrip(c.env.DB, c.req.param('token'))
  if (!found) return c.json({ error: 'Trip not found' }, 404)
  if (!found.canEdit) return c.json({ error: 'View-only link' }, 403)
  const b = await c.req.json().catch(() => ({}))
  const sets: string[] = []
  const vals: unknown[] = []
  if (typeof b.name === 'string' && b.name.trim()) (sets.push('name = ?'), vals.push(b.name.slice(0, 200).trim()))
  if (typeof b.notes === 'string') (sets.push('notes = ?'), vals.push(b.notes.slice(0, 2000)))
  if ('time' in b) (sets.push('time = ?'), vals.push(isTime(b.time) ? b.time : null))
  if (!sets.length) return c.json({ error: 'Nothing to update' }, 400)
  sets.push('updated_at = ?')
  vals.push(Date.now())
  const res = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE places SET ${sets.join(', ')} WHERE id = ? AND trip_id = ?`).bind(...vals, c.req.param('id'), found.row.id),
    touch(c.env.DB, found.row.id),
  ])
  return c.json({ ok: (res[0].meta.changes ?? 0) > 0 })
})

app.delete('/api/trips/:token/places/:id', async (c) => {
  const found = await loadTrip(c.env.DB, c.req.param('token'))
  if (!found) return c.json({ error: 'Trip not found' }, 404)
  if (!found.canEdit) return c.json({ error: 'View-only link' }, 403)
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM places WHERE id = ?1 AND trip_id = ?2').bind(c.req.param('id'), found.row.id),
    touch(c.env.DB, found.row.id),
  ])
  return c.json({ ok: true })
})

/** Apply many (day, position) moves in one go after a drag-and-drop. */
app.post('/api/trips/:token/reorder', async (c) => {
  const found = await loadTrip(c.env.DB, c.req.param('token'))
  if (!found) return c.json({ error: 'Trip not found' }, 404)
  if (!found.canEdit) return c.json({ error: 'View-only link' }, 403)
  const b = await c.req.json().catch(() => ({}))
  const moves: { id: string; day: number | null; position: number }[] = Array.isArray(b.moves) ? b.moves.slice(0, 500) : []
  const stmts = []
  for (const m of moves) {
    const day = m.day === null ? null : Math.floor(Number(m.day))
    if (typeof m.id !== 'string' || (day !== null && (!(day >= 1) || day > found.row.days)) || !Number.isFinite(m.position)) {
      return c.json({ error: 'Invalid move' }, 400)
    }
    stmts.push(
      c.env.DB.prepare('UPDATE places SET day = ?3, position = ?4, updated_at = ?5 WHERE id = ?1 AND trip_id = ?2').bind(
        m.id, found.row.id, day, Math.floor(m.position), Date.now(),
      ),
    )
  }
  if (!stmts.length) return c.json({ ok: true })
  stmts.push(touch(c.env.DB, found.row.id))
  await c.env.DB.batch(stmts)
  return c.json({ ok: true })
})

// ---------- Place search (Photon, fallback Nominatim), cached at the edge ----------

const UA = 'trip-planner/0.1 (personal trip planning app)'

interface PhotonFeature {
  geometry: { coordinates: [number, number] }
  properties: Record<string, string | undefined>
}

function photonAddress(p: Record<string, string | undefined>): string {
  const street = [p.street, p.housenumber].filter(Boolean).join(' ')
  return [street, p.district, p.city || p.county, p.state, p.country].filter(Boolean).join(', ')
}

async function searchPlaces(q: string, lat?: number, lng?: number): Promise<SearchResult[]> {
  const bias = lat !== undefined && lng !== undefined ? `&lat=${lat}&lon=${lng}` : ''
  try {
    const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=8&lang=en${bias}`, { headers: { 'User-Agent': UA } })
    if (r.ok) {
      const data = (await r.json()) as { features: PhotonFeature[] }
      const out = data.features.map((f) => ({
        name: f.properties.name || f.properties.street || q,
        address: photonAddress(f.properties),
        lat: f.geometry.coordinates[1],
        lng: f.geometry.coordinates[0],
      }))
      if (out.length) return out
    }
  } catch {
    /* fall through to Nominatim */
  }
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&accept-language=en&q=${encodeURIComponent(q)}`, {
    headers: { 'User-Agent': UA },
  })
  if (!r.ok) throw new Error(`Geocoder error ${r.status}`)
  const data = (await r.json()) as { name?: string; display_name: string; lat: string; lon: string }[]
  return data.map((d) => ({ name: d.name || d.display_name.split(',')[0], address: d.display_name, lat: +d.lat, lng: +d.lon }))
}

app.get('/api/search', async (c) => {
  const q = (c.req.query('q') || '').trim().slice(0, 200)
  if (q.length < 2) return c.json({ results: [] })
  const lat = c.req.query('lat') ? Number(c.req.query('lat')) : undefined
  const lng = c.req.query('lng') ? Number(c.req.query('lng')) : undefined
  // Round the bias so nearby searches share cache entries
  const rl = lat !== undefined && lng !== undefined && validLatLng(lat, lng) ? [Math.round(lat), Math.round(lng)] : []
  const cacheKey = new Request(`https://cache.invalid/search?q=${encodeURIComponent(q.toLowerCase())}&b=${rl.join(',')}`)
  const cache = (caches as unknown as { default: Cache }).default
  const hit = await cache.match(cacheKey)
  if (hit) return hit
  try {
    const results = await searchPlaces(q, rl[0], rl[1])
    const res = new Response(JSON.stringify({ results }), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' },
    })
    c.executionCtx.waitUntil(cache.put(cacheKey, res.clone()))
    return res
  } catch (e) {
    return c.json({ error: 'Search is unavailable right now, try again in a moment', results: [] }, 502)
  }
})

// ---------- Resolve short map links (maps.app.goo.gl etc.) ----------

app.get('/api/resolve', async (c) => {
  let current = c.req.query('url') || ''
  for (let hop = 0; hop < 6; hop++) {
    let u: URL
    try {
      u = new URL(current)
    } catch {
      return c.json({ error: 'Invalid URL' }, 400)
    }
    if (u.protocol !== 'https:' || !RESOLVE_ALLOWED_HOSTS.includes(u.hostname)) {
      return c.json({ finalUrl: current })
    }
    let r: Response
    try {
      r = await fetch(current, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (compatible; trip-planner)' } })
    } catch {
      return c.json({ error: "Couldn't open that link. Paste coordinates instead." }, 502)
    }
    const loc = r.headers.get('Location')
    if (r.status >= 300 && r.status < 400 && loc) {
      current = unwrapConsent(new URL(loc, current).toString())
      continue
    }
    break
  }
  return c.json({ finalUrl: current })
})

app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))

export default app
