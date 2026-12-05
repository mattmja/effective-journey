// Pergiyuk service worker: app shell + map tiles for offline use. API calls are never intercepted
// (the app keeps its own local copy of each trip and queues edits).
const SHELL = 'pergiyuk-shell-v1'
const TILES = 'pergiyuk-tiles-v1'
const TILE_HOSTS = ['tiles.openfreemap.org']
const MAX_TILE_ENTRIES = 6000

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (![SHELL, TILES].includes(k)) await caches.delete(k)
    await self.clients.claim()
  })())
})

async function trim(cache) {
  const keys = await cache.keys()
  if (keys.length > MAX_TILE_ENTRIES) for (const k of keys.slice(0, keys.length - MAX_TILE_ENTRIES)) await cache.delete(k)
}

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)

  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith('/api/')) return
    if (req.mode === 'navigate') {
      // Network first so deploys show up immediately; offline we serve the cached single-page app.
      event.respondWith((async () => {
        try {
          const res = await fetch(req)
          if (res.ok) (await caches.open(SHELL)).put('/index.html', res.clone())
          return res
        } catch {
          return (await caches.match('/index.html')) || new Response('Offline', { status: 503 })
        }
      })())
      return
    }
    // Hashed build assets, icons, manifest: cache first
    event.respondWith((async () => {
      const hit = await caches.match(req)
      if (hit) return hit
      const res = await fetch(req)
      if (res.ok) (await caches.open(SHELL)).put(req, res.clone())
      return res
    })())
    return
  }

  if (TILE_HOSTS.includes(url.hostname)) {
    const isTile = /\.(pbf|mvt|png|webp|jpg)$/.test(url.pathname) && !url.pathname.includes('/sprite')
    event.respondWith((async () => {
      const cache = await caches.open(TILES)
      const hit = await cache.match(req)
      if (hit && isTile) return hit // tiles are immutable per version: cache first
      const refresh = fetch(req).then((res) => {
        if (res.ok) { cache.put(req, res.clone()); if (Math.random() < 0.02) trim(cache) }
        return res
      })
      if (hit) { refresh.catch(() => {}); return hit } // style/sprites/glyphs: stale-while-revalidate
      return refresh
    })())
  }
})
