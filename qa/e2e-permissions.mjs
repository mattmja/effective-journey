// Run against `npm run dev:worker` (after `npm run build` and `npm run db:local`):
//   npm i -D playwright axe-core && mkdir -p qa/out && node qa/e2e-permissions.mjs
import { createRequire } from 'module'
const { chromium } = createRequire(import.meta.url)(process.env.PW || 'playwright')
const B = 'http://localhost:8787'
const b = await chromium.launch()
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true })
await ctx.route('https://tiles.openfreemap.org/**', r => r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ version: 8, sources: {}, layers: [] }) }))
const page = await ctx.newPage()
const ok = (name, cond) => console.log(cond ? '✓' : '✗ FAIL', name)

await page.goto(B + '/'); await page.fill('#title', 'QA trip'); await page.click('text=Create trip'); await page.waitForURL(/\/t\//)
const edit = page.url().split('/t/')[1]
const post = (path, body) => page.evaluate(([p, b]) => fetch(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json()), [`/api/trips/${edit}${path}`, body])
for (const [n, la, ln] of [['A', 1, 1], ['B', 2, 2], ['C', 3, 3]]) await post('/places', { name: n, lat: la, lng: ln, day: 1 })
await page.waitForSelector('button[aria-label^="C,"]', { timeout: 15000 })

// keyboard reorder: focus C's handle, space, up, space
const handle = page.locator('button[aria-label^="Reorder C"]')
await handle.focus(); await page.keyboard.press('Space'); await page.waitForTimeout(300); await page.keyboard.press('ArrowUp'); await page.waitForTimeout(400); await page.keyboard.press('Space')
await page.waitForTimeout(1500)
let names = (await page.evaluate(t => fetch(`/api/trips/${t}`).then(r => r.json()), edit)).places.filter(p => p.day === 1).sort((a, b) => a.position - b.position).map(p => p.name)
ok('keyboard reorder works: ' + names.join(','), names.join(',') !== 'A,B,C')

// move to day via place sheet
await page.click('button[aria-label^="A,"]'); await page.waitForSelector('role=dialog'); await page.waitForTimeout(300)
await page.selectOption('#pmove', '2'); await page.waitForTimeout(1200)
let a = (await page.evaluate(t => fetch(`/api/trips/${t}`).then(r => r.json()), edit)).places.find(p => p.name === 'A')
ok('"Move to" day 2 works', a.day === 2)

// export
await page.click('button[aria-label^="Trip menu"]'); await page.waitForSelector('role=dialog'); await page.waitForTimeout(300)
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('text=Download a backup')])
ok('export downloads ' + dl.suggestedFilename(), dl.suggestedFilename().endsWith('.json'))
const viewToken = await page.evaluate(t => fetch(`/api/trips/${t}/share`).then(r => r.json()).then(d => d.viewToken), edit)
await page.keyboard.press('Escape')

// view-only experience
const vp = await ctx.newPage()
await vp.goto(`${B}/t/${viewToken}`); await vp.waitForSelector('text=view-only link')
ok('view-only: no search box', await vp.locator('#addq').count() === 0)
ok('view-only: no reorder handles', await vp.locator('button[aria-label^="Reorder"]').count() === 0)
await vp.click('button[aria-label^="B,"]'); await vp.waitForSelector('role=dialog'); await vp.waitForTimeout(300)
ok('view-only: place sheet fields disabled', await vp.locator('#pname').isDisabled())
ok('view-only: no remove button', await vp.locator('text=Remove place').count() === 0)
const w = await vp.evaluate(t => fetch(`/api/trips/${t}/places`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"name":"x","lat":1,"lng":1}' }).then(r => r.status), viewToken)
ok('view-only: server refuses writes (403)', w === 403)
await vp.close()

// bad link
const bad = await ctx.newPage(); await bad.goto(`${B}/t/doesnotexist123`); await bad.waitForSelector('role=alert')
ok('unknown trip shows an error', (await bad.locator('role=alert').innerText()).includes('not found'))

// delete trip
page.on('dialog', d => d.accept(d.type() === 'prompt' ? 'DELETE' : undefined))
await page.click('button[aria-label^="Trip menu"]'); await page.waitForSelector('role=dialog'); await page.waitForTimeout(300)
await page.click('text=Delete trip for everyone'); await page.waitForURL(B + '/', { timeout: 10000 })
const gone = await page.evaluate(t => fetch(`/api/trips/${t}`).then(r => r.status), edit)
ok('trip deleted on the server (404)', gone === 404)

// limits
const r2 = await page.evaluate(() => fetch('/api/trips', { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'x'.repeat(400000) }).then(r => r.status))
ok('oversized request rejected (413)', r2 === 413)
const hdr = await page.evaluate(() => fetch('/api/trips/zzz').then(r => [r.headers.get('cache-control'), r.headers.get('x-content-type-options')]))
ok('API responses are no-store + nosniff: ' + hdr.join(' / '), hdr[0] === 'no-store' && hdr[1] === 'nosniff')
await b.close()
