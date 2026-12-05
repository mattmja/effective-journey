import { Hono } from 'hono'
import { RESOLVE_ALLOWED_HOSTS, unwrapConsent, validLatLng } from '../src/lib/links'
import { validateExpense } from '../src/lib/expense'
import type { Expense, Payment, Place, SearchResult, Traveler, TripMeta } from '../src/types'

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
  home_currency: string | null
}

async function loadTrip(db: D1Database, token: string): Promise<{ row: TripRow; canEdit: boolean } | null> {
  const row = await db
    .prepare('SELECT id, edit_token, view_token, title, start_date, days, rev, home_currency FROM trips WHERE edit_token = ?1 OR view_token = ?1')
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
  return { title: row.title, startDate: row.start_date, days: row.days, rev: row.rev, canEdit, homeCurrency: row.home_currency }
}

function rowToExpense(r: Record<string, unknown>): Expense {
  return {
    id: r.id as string, title: r.title as string, date: r.date as string, currency: r.currency as string,
    payerId: r.payer_id as string, category: r.category as string, notes: r.notes as string,
    items: JSON.parse(r.items as string), adjustments: JSON.parse(r.adjustments as string), rate: (r.rate as number | null) ?? null,
  }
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
  const [tr, ex, pa] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT id, name FROM travelers WHERE trip_id = ?1 ORDER BY position').bind(found.row.id),
    c.env.DB.prepare('SELECT * FROM expenses WHERE trip_id = ?1 ORDER BY date, updated_at').bind(found.row.id),
    c.env.DB.prepare('SELECT id, from_id, to_id, amount, currency, date, rate FROM payments WHERE trip_id = ?1 ORDER BY date, updated_at').bind(found.row.id),
  ])
  const expenses = (ex.results as Record<string, unknown>[]).map(rowToExpense)
  const payments = (pa.results as Record<string, unknown>[]).map((r) => ({
    id: r.id, fromId: r.from_id, toId: r.to_id, amount: r.amount, currency: r.currency, date: r.date, rate: r.rate,
  })) as Payment[]
  return c.json({ trip: toMeta(found.row, found.canEdit), places: results, travelers: tr.results as unknown as Traveler[], expenses, payments })
})

app.patch('/api/trips/:token', async (c) => {
  const found = await loadTrip(c.env.DB, c.req.param('token'))
  if (!found) return c.json({ error: 'Trip not found' }, 404)
  if (!found.canEdit) return c.json({ error: 'View-only link' }, 403)
  const b = await c.req.json().catch(() => ({}))
  const title = typeof b.title === 'string' ? b.title.slice(0, 120).trim() || found.row.title : found.row.title
  const startDate = 'startDate' in b ? (isDate(b.startDate) ? b.startDate : null) : found.row.start_date
  const days = b.days !== undefined ? Math.min(60, Math.max(1, Math.floor(Number(b.days)) || found.row.days)) : found.row.days
  const home = 'homeCurrency' in b ? (typeof b.homeCurrency === 'string' && /^[A-Z]{3}$/.test(b.homeCurrency) ? b.homeCurrency : null) : found.row.home_currency
  const stmts = [
    c.env.DB.prepare('UPDATE trips SET title = ?2, start_date = ?3, days = ?4, home_currency = ?5 WHERE id = ?1').bind(found.row.id, title, startDate, days, home),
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

// ---------- Travelers, expenses, payments ----------

const ID_RE = /^[a-z0-9-]{6,40}$/
type Guard = { row: TripRow } | Response

async function editable(c: { env: Env['Bindings']; req: { param(k: string): string }; json: (b: unknown, s?: 400 | 403 | 404 | 409) => Response }): Promise<Guard> {
  const found = await loadTrip(c.env.DB, c.req.param('token'))
  if (!found) return c.json({ error: 'Trip not found' }, 404)
  if (!found.canEdit) return c.json({ error: 'View-only link' }, 403)
  return { row: found.row }
}

app.post('/api/trips/:token/travelers', async (c) => {
  const g = await editable(c)
  if (g instanceof Response) return g
  const b = await c.req.json().catch(() => ({}))
  const name = str(b.name, 60).trim()
  if (!name) return c.json({ error: 'Name required' }, 400)
  const count = await c.env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(MAX(position), -1) AS p FROM travelers WHERE trip_id = ?1').bind(g.row.id).first<{ n: number; p: number }>()
  if ((count?.n ?? 0) >= 30) return c.json({ error: 'Too many travelers' }, 400)
  const traveler: Traveler = { id: randomId(10), name }
  await c.env.DB.batch([
    c.env.DB.prepare('INSERT INTO travelers (id, trip_id, name, position) VALUES (?1,?2,?3,?4)').bind(traveler.id, g.row.id, name, (count?.p ?? -1) + 1),
    touch(c.env.DB, g.row.id),
  ])
  return c.json({ traveler })
})

app.patch('/api/trips/:token/travelers/:id', async (c) => {
  const g = await editable(c)
  if (g instanceof Response) return g
  const name = str((await c.req.json().catch(() => ({}))).name, 60).trim()
  if (!name) return c.json({ error: 'Name required' }, 400)
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE travelers SET name = ?3 WHERE id = ?1 AND trip_id = ?2').bind(c.req.param('id'), g.row.id, name),
    touch(c.env.DB, g.row.id),
  ])
  return c.json({ ok: true })
})

app.delete('/api/trips/:token/travelers/:id', async (c) => {
  const g = await editable(c)
  if (g instanceof Response) return g
  const id = c.req.param('id')
  const [ex, pa] = await c.env.DB.batch([
    c.env.DB.prepare('SELECT payer_id, items FROM expenses WHERE trip_id = ?1').bind(g.row.id),
    c.env.DB.prepare('SELECT from_id, to_id FROM payments WHERE trip_id = ?1').bind(g.row.id),
  ])
  const used =
    (ex.results as { payer_id: string; items: string }[]).some((e) => e.payer_id === id || e.items.includes(`"${id}"`)) ||
    (pa.results as { from_id: string; to_id: string }[]).some((p) => p.from_id === id || p.to_id === id)
  if (used) return c.json({ error: 'This person is part of expenses or payments. Remove those first (or just rename them).' }, 409)
  await c.env.DB.batch([c.env.DB.prepare('DELETE FROM travelers WHERE id = ?1 AND trip_id = ?2').bind(id, g.row.id), touch(c.env.DB, g.row.id)])
  return c.json({ ok: true })
})

app.put('/api/trips/:token/expenses/:id', async (c) => {
  const g = await editable(c)
  if (g instanceof Response) return g
  const id = c.req.param('id')
  if (!ID_RE.test(id)) return c.json({ error: 'Bad id' }, 400)
  const b = (await c.req.json().catch(() => null)) as Expense | null
  if (!b || !Array.isArray(b.items) || !Array.isArray(b.adjustments) || b.items.length > 200 || b.adjustments.length > 20) return c.json({ error: 'Invalid expense' }, 400)
  const { results } = await c.env.DB.prepare('SELECT id FROM travelers WHERE trip_id = ?1').bind(g.row.id).all<{ id: string }>()
  const e: Expense = {
    id, title: str(b.title, 200), date: str(b.date, 10), currency: str(b.currency, 3), payerId: str(b.payerId, 40),
    category: str(b.category, 40), notes: str(b.notes, 2000), rate: b.rate && b.rate > 0 ? Number(b.rate) : null,
    items: b.items.map((i) => ({ id: str(i.id, 40), name: str(i.name, 200), amount: Number(i.amount), mode: i.mode, shares: i.shares ?? {} })),
    adjustments: b.adjustments.map((a) => ({ id: str(a.id, 40), label: str(a.label, 80), amount: Number(a.amount) })),
  }
  if (!e.items.every((i) => ['equal', 'units', 'exact'].includes(i.mode) && Object.values(i.shares).every((v) => Number.isFinite(v)))) return c.json({ error: 'Invalid item' }, 400)
  const err = validateExpense(e, results.map((r) => r.id))
  if (err) return c.json({ error: err }, 400)
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO expenses (id, trip_id, title, date, currency, payer_id, category, notes, items, adjustments, rate, updated_at)
       VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)
       ON CONFLICT(id) DO UPDATE SET title=excluded.title, date=excluded.date, currency=excluded.currency, payer_id=excluded.payer_id,
         category=excluded.category, notes=excluded.notes, items=excluded.items, adjustments=excluded.adjustments, rate=excluded.rate, updated_at=excluded.updated_at
       WHERE expenses.trip_id = excluded.trip_id`,
    ).bind(e.id, g.row.id, e.title, e.date, e.currency, e.payerId, e.category, e.notes, JSON.stringify(e.items), JSON.stringify(e.adjustments), e.rate, Date.now()),
    touch(c.env.DB, g.row.id),
  ])
  return c.json({ ok: true })
})

app.delete('/api/trips/:token/expenses/:id', async (c) => {
  const g = await editable(c)
  if (g instanceof Response) return g
  await c.env.DB.batch([c.env.DB.prepare('DELETE FROM expenses WHERE id = ?1 AND trip_id = ?2').bind(c.req.param('id'), g.row.id), touch(c.env.DB, g.row.id)])
  return c.json({ ok: true })
})

app.put('/api/trips/:token/payments/:id', async (c) => {
  const g = await editable(c)
  if (g instanceof Response) return g
  const id = c.req.param('id')
  const b = (await c.req.json().catch(() => null)) as Payment | null
  if (!b || !ID_RE.test(id) || !Number.isSafeInteger(b.amount) || b.amount <= 0 || !/^[A-Z]{3}$/.test(b.currency) || !isDate(b.date) || b.fromId === b.toId) {
    return c.json({ error: 'Invalid payment' }, 400)
  }
  const { results } = await c.env.DB.prepare('SELECT id FROM travelers WHERE trip_id = ?1').bind(g.row.id).all<{ id: string }>()
  const ids = new Set(results.map((r) => r.id))
  if (!ids.has(b.fromId) || !ids.has(b.toId)) return c.json({ error: 'Unknown person' }, 400)
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO payments (id, trip_id, from_id, to_id, amount, currency, date, rate, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)
       ON CONFLICT(id) DO UPDATE SET from_id=excluded.from_id, to_id=excluded.to_id, amount=excluded.amount, currency=excluded.currency,
         date=excluded.date, rate=excluded.rate, updated_at=excluded.updated_at WHERE payments.trip_id = excluded.trip_id`,
    ).bind(id, g.row.id, b.fromId, b.toId, b.amount, b.currency, b.date, b.rate && b.rate > 0 ? b.rate : null, Date.now()),
    touch(c.env.DB, g.row.id),
  ])
  return c.json({ ok: true })
})

app.delete('/api/trips/:token/payments/:id', async (c) => {
  const g = await editable(c)
  if (g instanceof Response) return g
  await c.env.DB.batch([c.env.DB.prepare('DELETE FROM payments WHERE id = ?1 AND trip_id = ?2').bind(c.req.param('id'), g.row.id), touch(c.env.DB, g.row.id)])
  return c.json({ ok: true })
})

// ---------- Exchange rates: Frankfurter (ECB, historical) then Yahoo Finance (unofficial) ----------

async function fetchRate(from: string, to: string, date: string): Promise<{ rate: number; source: string; date: string }> {
  try {
    const r = await fetch(`https://api.frankfurter.dev/v1/${date}?base=${from}&symbols=${to}`, { headers: { 'User-Agent': UA } })
    if (r.ok) {
      const d = (await r.json()) as { date: string; rates: Record<string, number> }
      if (d.rates?.[to] > 0) return { rate: d.rates[to], source: 'ECB via Frankfurter', date: d.date }
    }
  } catch { /* try Yahoo */ }
  // Yahoo's chart endpoint is unofficial (no API key) and may change; look back 7 days for weekends/holidays
  const t = Date.parse(date + 'T00:00:00Z') / 1000
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${from}${to}=X?period1=${t - 7 * 86400}&period2=${t + 86400}&interval=1d`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; pergiyuk)' },
  })
  if (!r.ok) throw new Error(`Yahoo ${r.status}`)
  const d = (await r.json()) as { chart: { result?: { timestamp: number[]; indicators: { quote: { close: (number | null)[] }[] } }[] } }
  const res = d.chart.result?.[0]
  const closes = res?.indicators.quote[0].close ?? []
  for (let i = closes.length - 1; i >= 0; i--) {
    if (closes[i]) return { rate: closes[i] as number, source: 'Yahoo Finance', date: new Date(res!.timestamp[i] * 1000).toISOString().slice(0, 10) }
  }
  throw new Error('No rate found')
}

app.get('/api/fx', async (c) => {
  const from = (c.req.query('from') || '').toUpperCase()
  const to = (c.req.query('to') || '').toUpperCase()
  let date = c.req.query('date') || ''
  if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to) || !isDate(date)) return c.json({ error: 'Bad request' }, 400)
  if (from === to) return c.json({ rate: 1, source: 'same currency', date })
  const today = new Date().toISOString().slice(0, 10)
  if (date > today) date = today
  const cache = (caches as unknown as { default: Cache }).default
  const key = new Request(`https://cache.invalid/fx/${from}/${to}/${date}`)
  const hit = await cache.match(key)
  if (hit) return hit
  try {
    const out = await fetchRate(from, to, date)
    const res = new Response(JSON.stringify(out), { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${date < today ? 604800 : 3600}` } })
    c.executionCtx.waitUntil(cache.put(key, res.clone()))
    return res
  } catch {
    return c.json({ error: `Couldn't get a ${from}→${to} rate. Enter one manually.` }, 502)
  }
})

app.all('/api/*', (c) => c.json({ error: 'Not found' }, 404))

export default app
