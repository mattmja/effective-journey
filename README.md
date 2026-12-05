# Trip Planner

A free, Wanderlog-style collaborative trip planner. **Hard rule: nothing here may cost money** (the only paid item is your `.my.id` domain).

## What it does (Phase 1)
- Create a trip, share an **edit link** or a **view-only link** (no accounts).
- Day-by-day itinerary plus an "Ideas" list, with drag-and-drop between days.
- Interactive OpenStreetMap map (OpenFreeMap vector tiles): numbered pins per day, route lines, per-day filter.
- Place search (Photon, with Nominatim as fallback), or paste a Google Maps / Amap / OSM link or coordinates.
- "Open in Google Maps" on every place. Inside mainland China it opens Amap instead.
- Changes from other people show up within about 5 seconds (polling).

Roadmap: Phase 2 budget + settle-up per currency, reservations, checklists. Phase 3 route optimizer, travel times (OSRM), opening hours, offline PWA with cached city maps.

## Stack (all free tier, no credit card)
Vite + React + Tailwind, MapLibre GL, dnd-kit, Hono on Cloudflare Workers, D1 (SQLite).

## China notes
- Coordinates are stored as WGS-84 (what OSM uses). Google and Amap use shifted GCJ-02 inside mainland China; links and Amap buttons are converted automatically (`src/lib/geo.ts`).
- Plain coordinates you type are assumed WGS-84.
- Don't use `*.workers.dev` for China; put a `.my.id` domain on Cloudflare. Reachability from China can still vary, hence the offline PWA planned for Phase 3.

## Develop
```bash
npm install
npm run build            # creates dist/ (wrangler needs it)
npm run db:local         # create the local D1 schema
npm run dev:worker       # API + built app on http://localhost:8787
npm run dev              # Vite dev server with HMR, proxies /api to :8787
npm test
```

## Deploy (free)
```bash
npx wrangler login
npx wrangler d1 create trips          # copy the database_id into wrangler.jsonc
npm run db:remote
npm run deploy
```
Then add your `.my.id` domain in Cloudflare (Workers & Pages -> your worker -> Settings -> Domains).
Do not enable R2 (it requires a card on file).

## Security model
Whoever has the edit link can edit; the view link is read-only. Tokens are 24 random characters. There are no accounts or passwords to leak, so treat the edit link like a password.
