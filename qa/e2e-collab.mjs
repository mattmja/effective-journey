// Hotels per day, likes, activity log + restore, emergency card, quick add, one-currency settling, nearby.
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.PW || 'playwright')
const axeSrc = require('fs').readFileSync(require.resolve('axe-core/axe.min.js', { paths: ['/opt/node-tools/node_modules', process.cwd() + '/node_modules'] }), 'utf8')
const BASE = process.env.BASE || 'http://localhost:8787'
let fail = 0
const ok = (c, m) => { console.log(c ? '✓' : '✗', m); if (!c) fail++ }
const call = async (path, method = 'GET', body, who) => {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(who ? { 'X-Traveler': who } : {}) }, body: body ? JSON.stringify(body) : undefined })
  return r.json()
}

async function makeTrip() {
const { editToken: tok } = await call('/api/trips', 'POST', { title: 'Collab', days: 3, startDate: new Date().toISOString().slice(0, 10) })
const T = `/api/trips/${tok}`
const { traveler: me } = await call(`${T}/travelers`, 'POST', { name: 'Me' })
const { traveler: ana } = await call(`${T}/travelers`, 'POST', { name: 'Ana' }, me.id)
const add = async (name, lat, lng, day, who) => (await call(`${T}/places`, 'POST', { name, lat, lng, day }, who)).place
const hotel = await add('Hotel Tentrem', -7.775, 110.367, null, me.id)
const kraton = await add('Keraton', -7.805, 110.364, 1, me.id)
await add('Prambanan', -7.752, 110.491, 1, me.id)
const idea = await add('Malioboro', -7.793, 110.366, null, ana.id)
await add('Taman Sari', -7.81, 110.359, null, ana.id)
await call(T, 'PATCH', { dayMeta: { 1: { base: hotel.id } } }, me.id)
await call(`${T}/places/${idea.id}/votes/${ana.id}`, 'PUT', null, ana.id)
const e1 = { id: 'exp-one-' + tok.slice(0, 8), title: 'Dinner', date: '2026-12-21', currency: 'IDR', payerId: me.id, category: 'food', notes: '', rate: 1, adjustments: [], items: [{ id: 'i1', name: 'Gudeg', amount: 200000, mode: 'equal', shares: { [me.id]: 1, [ana.id]: 1 } }] }
const e2 = { ...e1, id: 'exp-two-' + tok.slice(0, 8), title: 'Taxi', currency: 'SGD', payerId: ana.id, rate: 12000, items: [{ id: 'i2', name: 'Taxi', amount: 2000, mode: 'equal', shares: { [me.id]: 1, [ana.id]: 1 } }] }
await call(`${T}/expenses/${e1.id}`, 'PUT', e1, me.id)
await call(`${T}/expenses/${e2.id}`, 'PUT', e2, ana.id)
await call(T, 'PATCH', { homeCurrency: 'IDR' }, me.id)
await new Promise((r) => setTimeout(r, 300))
  return { tok, T, me, ana, hotel, idea }
}
// ---- API: activity, versions and an exact restore round-trip
let { tok, T, me, ana, hotel, idea } = await makeTrip()
const before = await call(T)
ok(before.votes.length === 1 && before.trip.dayMeta['1'].base === hotel.id, 'votes and hotels are stored')
let act = await call(`${T}/activity`)
ok(act.activity.some((a) => a.who === 'Ana' && a.text === 'added "Malioboro"'), `activity names who did what (${act.activity.length} entries)`)
ok(act.activity.some((a) => a.text === 'changed the hotels for each day'), 'hotel change logged')
ok(!act.activity.some((a) => /vote|like/.test(a.text)), 'likes are not logged as changes')
ok(act.versions.length === 1, `one automatic version so far (${act.versions.length})`)
// restore the oldest (empty) version, then restore the "before restoring" copy: must be identical to `before`
await call(`${T}/restore/${act.versions.at(-1).id}`, 'POST', null, me.id)
const empty = await call(T)
ok(empty.places.length === 0 && empty.expenses.length === 0, 'restored the empty first version')
act = await call(`${T}/activity`)
const pre = act.versions.find((v) => v.summary === 'Before restoring an older version')
ok(!!pre, 'current state was saved before restoring')
await call(`${T}/restore/${pre.id}`, 'POST', null, me.id)
const after = await call(T)
const norm = (p) => JSON.stringify({ ...p, trip: { ...p.trip, rev: 0 } })
ok(norm(after) === norm(before), 'restore round-trip is exact (places, expenses, votes, hotels, travelers)')
const vh = await call(`/api/trips/${before.trip.canEdit ? (await call(`${T}/share`)).viewToken : ''}/activity`)
ok(Array.isArray(vh.activity) && vh.versions.length === 0, 'view-only link sees activity but no versions')
ok((await fetch(`${BASE}/api/trips/${(await call(`${T}/share`)).viewToken}/restore/1`, { method: 'POST' })).status === 403, 'view-only link cannot restore')

// ---- UI
const b = await chromium.launch()
for (const scheme of ['light', 'dark']) {
  ;({ tok, T, me, ana, hotel, idea } = await makeTrip())
  console.log(`\n=== ${scheme} ===`)
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme })
  await ctx.route(/openfreemap/, (r) => r.abort())
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', (e) => errs.push(e.message))
  const axe = async (n) => {
    await page.waitForTimeout(500)
    await page.evaluate(axeSrc)
    const r = await page.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] }))
    ok(r.violations.length === 0, `axe ${scheme}/${n} ${r.violations.map((v) => v.id + ':' + v.nodes[0]?.html.slice(0, 90)).join(' | ')}`)
  }
  // "what changed" banner: pretend we last looked a minute before Ana's edits
  await page.goto(`${BASE}/t/${tok}`)
  await page.evaluate(([t, id]) => { localStorage.setItem(`seen.${t}`, String(Date.now() - 3600_000)); localStorage.setItem(`me.${t}`, id) }, [tok, me.id])
  await page.reload()
  await page.getByText(/made \d+ changes? since you last looked/).waitFor({ timeout: 8000 })
  const banner = await page.getByText(/since you last looked/).innerText()
  ok(/^Ana( and Someone)? made \d+ change/.test(banner), `banner shows changes by others only: ${banner}`)
  await page.getByRole('button', { name: 'See' }).click()
  await page.getByText('added "Malioboro"').first().waitFor()
  await axe('activity')
  await page.getByRole('tab', { name: 'Versions' }).click()
  await page.getByRole('button', { name: /Restore the version/ }).first().waitFor()
  await axe('versions')
  await page.getByRole('button', { name: 'Close' }).click()
  ok(await page.getByText(/since you last looked/).count() === 0, 'banner cleared after viewing')

  // hotel rows
  const day1 = page.locator('section[aria-label^="Day 1"]')
  ok(await day1.getByText('Start and end of the day').count() === 1, 'day 1 starts at the hotel')
  ok(await page.locator('section[aria-label^="Day 2"]').getByText('same as the day before').count() === 1, 'day 2 inherits the hotel')
  await page.waitForTimeout(800)
  ok(await day1.getByText(/Back at Hotel Tentrem ~\d\d:\d\d/).count() === 1, 'day 1 shows the return to the hotel')
  ok(await page.getByText('🏨 Where you stay').count() === 1, 'hotel marked in Ideas')
  await page.locator('section[aria-label^="Day 2"]').getByRole('button', { name: /Change where you stay/ }).click()
  await axe('hotel-picker')
  await page.getByRole('button', { name: /No hotel for this day/ }).click()
  await page.waitForTimeout(600)
  ok(await page.locator('section[aria-label^="Day 2"]').getByText('Set where you stay').count() === 1, 'hotel cleared for day 2')

  // likes
  const heart = page.getByRole('button', { name: /^Like Taman Sari/ })
  await heart.click()
  await page.waitForTimeout(500)
  ok((await heart.getAttribute('aria-pressed')) === 'true', 'liked an idea')
  ok(await page.getByRole('button', { name: 'Sort by likes' }).count() === 1, 'sort by likes offered')
  await heart.click() // unlike again so the next run starts the same
  await axe('itinerary')

  // nearby (Overpass may be blocked here: either results or a clear message)
  await page.getByRole('button', { name: /^Keraton/ }).first().click()
  await page.getByRole('button', { name: 'Nearby' }).click()
  await page.waitForFunction(() => /Looking around/.test(document.body.innerText) === false, null, { timeout: 30000 })
  ok(await page.locator('[role=alert], ul.list li').count() > 0, 'nearby shows results or an error')
  await axe('nearby')
  await page.getByRole('button', { name: 'Close' }).last().click()
  await page.getByRole('button', { name: 'Cancel' }).first().click()

  // emergency card
  await page.getByRole('button', { name: /Trip menu/ }).click()
  await page.getByText('Emergency card').click()
  await page.getByText('Indonesia').waitFor()
  ok(await page.locator('a[href="tel:112"]').count() === 1, 'Indonesian emergency numbers')
  await page.fill('#em-notes', 'Insurance 123')
  ok(await page.evaluate(() => localStorage.getItem('emergency.notes')) === 'Insurance 123', 'notes kept on the device')
  await axe('emergency')
  await page.getByRole('button', { name: 'Close' }).last().click()
  await page.getByRole('button', { name: 'Close' }).first().click()

  // money: one currency + quick add
  await page.getByRole('tab', { name: 'Expenses' }).click()
  await page.getByRole('tab', { name: 'All in one currency' }).click()
  await page.getByText('All currencies in IDR').waitFor()
  const card = await page.locator('.card', { hasText: 'All currencies in IDR' }).innerText()
  ok(/Ana gets back IDR 20,000|Me pays Ana IDR 20,000/.test(card.replace(/\s+/g, ' ')), `one payment in IDR: ${card.replace(/\s+/g, ' ').slice(0, 120)}`)
  await axe('money-one-currency')
  await page.getByRole('tab', { name: 'Each currency' }).click()
  const n0 = await page.locator('li button.row-btn').count()
  await page.fill('#qa-t', 'Parking ' + scheme)
  await page.fill('#qa-a', '10000')
  await page.selectOption('#qa-c', 'IDR')
  await page.getByRole('form', { name: 'Quick add' }).getByRole('button', { name: 'Add' }).click()
  await page.getByText('Parking ' + scheme).waitFor()
  ok(await page.locator('li button.row-btn').count() === n0 + 1, 'quick add created an expense')
  await axe('money')
  console.log('JS errors:', errs.length ? errs : 'none')
  if (errs.length) fail++
  await ctx.close()
}
await b.close()
process.exit(fail ? 1 : 0)
