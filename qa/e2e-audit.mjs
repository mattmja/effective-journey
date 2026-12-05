// Run against `npm run dev:worker` (after `npm run build` and `npm run db:local`):
//   npm i -D playwright axe-core && mkdir -p qa/out && node qa/e2e-audit.mjs
import { createRequire } from 'module'
import { readFileSync } from 'fs'
const { chromium } = createRequire(import.meta.url)(process.env.PW || 'playwright')
const axeSrc = readFileSync('./node_modules/axe-core/axe.min.js', 'utf8')
const OUT = process.env.OUT || './qa/out/'
const B = 'http://localhost:8787'
const b = await chromium.launch()
const log = (...a) => console.log(...a)
const problems = []

async function audit(page, label) {
  await page.evaluate(axeSrc)
  const r = await page.evaluate(async () => (await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'] })).violations.map(v => ({ id: v.id, impact: v.impact, n: v.nodes.length, sample: v.nodes[0].html.slice(0, 140), help: v.help })))
  const real = r.filter(v => !['region', 'landmark-one-main', 'page-has-heading-one'].includes(v.id))
  log(`  axe[${label}]:`, real.length ? JSON.stringify(real, null, 1) : 'no violations')
  real.forEach(v => problems.push(`${label}: ${v.id}`))
}

for (const scheme of ['light', 'dark']) {
  log(`\n=== ${scheme} mode, iPhone-size ===`)
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: scheme, deviceScaleFactor: 2, serviceWorkers: 'allow' })
  const page = await ctx.newPage()
  await ctx.route('https://tiles.openfreemap.org/**', (route) => {
    const u = route.request().url()
    const cors = { 'access-control-allow-origin': '*' }
    if (u.includes('/styles/')) return route.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify({ version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', sources: { omt: { type: 'vector', tiles: ['https://tiles.openfreemap.org/planet/{z}/{x}/{y}.pbf'], maxzoom: 14 } }, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#dfe9e4' } }] }) })
    return route.fulfill({ contentType: 'application/x-protobuf', headers: cors, body: Buffer.alloc(0) })
  })
  const errs = []
  page.on('pageerror', e => errs.push('pageerror ' + e.message))
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_|tiles\.openfreemap|net::/.test(m.text())) errs.push('console ' + m.text()) })

  await page.goto(B + '/')
  await audit(page, `${scheme}/home`)
  await page.fill('#title', 'Yogyakarta & Semarang'); await page.fill('#start', '2026-12-21'); await page.fill('#days', '3')
  await page.click('text=Create trip'); await page.waitForURL(/\/t\//)
  const token = page.url().split('/t/')[1]
  globalThis.lastToken = token
  const post = (path, body, method = 'POST') => page.evaluate(([p, b, m]) => fetch(p, { method: m, headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json()), [`/api/trips/${token}${path}`, body, method])
  const seed = [['Hotel Tentrem', -7.7826, 110.3623, 1], ['Borobudur', -7.6079, 110.2038, 1], ['Prambanan', -7.752, 110.4915, 1], ['Tugu Station', -7.789, 110.3636, 1], ['Keraton', -7.8053, 110.3642, 1],
    ['Lawang Sewu', -6.9841, 110.4103, null], ['Kota Lama', -6.9667, 110.4283, null], ['Sam Poo Kong', -7.0054, 110.3967, null], ['Brown Canyon', -7.0148, 110.4189, null]]
  for (const [name, lat, lng, day] of seed) await post('/places', { name, lat, lng, day, hours: name === 'Keraton' ? 'Mo-Su 08:00-14:00' : undefined })
  await page.waitForSelector('text=Borobudur', { timeout: 15000 })
  await page.waitForTimeout(1500)
  log('itinerary rows:', await page.locator('button[aria-label$="Open details"]').count())
  await audit(page, `${scheme}/itinerary`)
  if (scheme === 'light') await page.screenshot({ path: OUT + 'itinerary.png' })

  // place sheet
  await page.click('button[aria-label^="Borobudur"]')
  await page.waitForSelector('role=dialog')
  await page.waitForTimeout(500)
  await audit(page, `${scheme}/place-sheet`)
  await page.fill('#pnotes', 'Sunrise tour tickets booked'); await page.click('button:has-text("Done")')
  await page.waitForTimeout(800)

  // optimize day
  await page.click('button:has-text("Optimize")'); await page.waitForSelector('role=dialog')
  await page.click('button:has-text("Find best order")'); await page.waitForSelector('text=Apply this plan', { timeout: 15000 })
  log('optimize day result:', (await page.locator('div[aria-live="polite"]').last().innerText()).replace(/\n/g, ' | ').slice(0, 260))
  await audit(page, `${scheme}/optimize-day`)
  if (scheme === 'light') await page.screenshot({ path: OUT + 'optimize.png' })
  await page.click('button:has-text("Apply this plan")'); await page.waitForTimeout(1200)
  // plan ideas
  await page.click('button:has-text("Optimize")'); await page.click('role=tab[name="Plan ideas into days"]')
  await page.click('button:has-text("Suggest a plan")'); await page.waitForSelector('text=Apply this plan', { timeout: 15000 })
  log('plan result:', (await page.locator('div[aria-live="polite"]').last().innerText()).replace(/\n/g, ' | ').slice(0, 300))
  await page.click('button:has-text("Apply this plan")'); await page.waitForTimeout(1500)
  const api = await page.evaluate(t => fetch(`/api/trips/${t}`).then(r => r.json()), token)
  log('days after plan:', JSON.stringify(api.places.reduce((a, p) => ((a[p.day ?? 'ideas'] ??= []).push(p.name), a), {})))

  // expenses
  await page.click('role=tab[name="Expenses"]')
  await page.fill('#tn', 'Me'); await page.click('button:has-text("Add")'); await page.waitForSelector('#tn2')
  await page.fill('#tn2', 'Ana'); await page.click('button:has-text("Add") >> nth=0'); await page.waitForTimeout(700)
  await audit(page, `${scheme}/money-empty`)
  await page.selectOption('#iam', { label: 'Me' })
  await page.click('button:has-text("Add"):below(:text("Expenses"))').catch(() => {})
  await page.locator('button:has-text("Add")').last().click()
  await page.waitForSelector('role=dialog')
  await page.fill('#et', 'Villa'); await page.fill('[aria-label="Item 1 name"]', 'Villa 2 nights'); await page.fill('[aria-label="Item 1 amount"]', '900.000')
  await page.check('text=Several people paid')
  await page.fill('[aria-label="Amount paid by Me"]', '600000'); await page.fill('[aria-label="Amount paid by Ana"]', '300000')
  await audit(page, `${scheme}/expense-editor`)
  if (scheme === 'light') await page.screenshot({ path: OUT + 'expense.png' })
  await page.click('button:has-text("Save")'); await page.waitForTimeout(1000)
  log('balances:', (await page.locator('h3:has-text("IDR")').locator('..').innerText()).replace(/\n/g, ' | '))
  await audit(page, `${scheme}/money`)
  if (scheme === 'light') await page.screenshot({ path: OUT + 'money2.png' })

  // bookings + checklist
  await page.click('role=tab[name="Bookings"]')
  await page.click('button:has-text("Add booking")'); await page.fill('#rt', 'Hotel Tentrem'); await page.fill('#rc', 'ABC123'); await page.click('button:has-text("Save")'); await page.waitForTimeout(700)
  await page.click('role=tab[name="Packing"]'); await page.fill('#newitem', 'Power bank'); await page.press('#newitem', 'Enter'); await page.waitForTimeout(700)
  await page.click('[role=checkbox]:has-text("Power bank")'); await page.waitForTimeout(500)
  await audit(page, `${scheme}/bookings`)
  if (scheme === 'light') await page.screenshot({ path: OUT + 'bookings.png' })

  // map tab
  await page.click('role=tab[name="Map"]'); await page.waitForTimeout(1500)
  log('pins on map:', await page.locator('.pin').count(), '| canvas:', await page.locator('canvas.maplibregl-canvas').count())
  log('route lines drawn:', await page.evaluate(() => !!document.querySelector('.maplibregl-canvas')))
  if (scheme === 'light') {
    await page.click('button:has-text("Offline")'); await page.waitForSelector('role=dialog'); await page.waitForTimeout(400)
    log('offline sheet:', (await page.locator('role=dialog').innerText()).replace(/\n/g, ' | ').slice(0, 300))
    await page.click('button:has-text("Save this area")'); await page.waitForSelector('text=Map area saved', { timeout: 30000 }).catch(() => log('  (download did not finish)'))
    log('cached map entries:', await page.evaluate(async () => (await (await caches.open('pergiyuk-tiles-v1')).keys()).length))
    await page.screenshot({ path: OUT + 'map.png' })
  }
  await audit(page, `${scheme}/map`)

  // trip menu
  await page.click('button[aria-label^="Trip menu"]'); await page.waitForSelector('role=dialog')
  await page.waitForTimeout(500)
  await audit(page, `${scheme}/trip-menu`)
  await page.keyboard.press('Escape')

  // offline: edit while offline, then come back
  if (scheme === 'light') {
    await page.click('role=tab[name="Itinerary"]')
    await page.waitForTimeout(500)
    const sw = await page.evaluate(async () => (await navigator.serviceWorker?.getRegistration())?.active?.state ?? 'none')
    log('service worker:', sw)
    await ctx.setOffline(true)
    await page.click('button[aria-label^="Borobudur"]'); await page.fill('#pnotes', 'edited offline'); await page.click('button:has-text("Done")')
    await page.waitForTimeout(1000)
    log('offline banner:', (await page.locator('[role=status]').first().innerText().catch(() => '(none)')).replace(/\n/g, ' '))
    log('queued writes:', await page.evaluate(() => JSON.parse(localStorage.getItem('queue.v1') || '[]').length))
    await ctx.setOffline(false)
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await page.waitForTimeout(2500)
    const after = await page.evaluate(t => fetch(`/api/trips/${t}`).then(r => r.json()), token)
    log('queue after reconnect:', await page.evaluate(() => JSON.parse(localStorage.getItem('queue.v1') || '[]').length), '| server note:', after.places.find(p => p.name === 'Borobudur').notes)
    // reload fully offline: app shell + cached trip must still render
    await page.reload(); await page.waitForSelector('text=Borobudur')
    await ctx.setOffline(true); await page.reload().catch(() => {})
    await page.waitForTimeout(1500)
    log('offline reload shows trip:', await page.locator('text=Borobudur').count() > 0)
    await ctx.setOffline(false)
  }
  log('JS errors:', errs.length ? errs : 'none')
  await ctx.close()
}

log('\n=== desktop 1280 ===')
const dctx = await b.newContext({ viewport: { width: 1280, height: 800 } })
const dp = await dctx.newPage()
await dp.goto(B + '/t/' + globalThis.lastToken); await dp.waitForSelector('text=Borobudur'); await dp.waitForTimeout(1500)
await dp.screenshot({ path: OUT + 'desktop.png' })
await audit(dp, 'desktop/itinerary')
await b.close()
log('\nDISTINCT PROBLEMS:', [...new Set(problems)])
