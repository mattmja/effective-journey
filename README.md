# Pergiyuk

A free, Wanderlog-style collaborative trip planner. **Hard rule: nothing here may cost money** (the only paid item is the `.my.id` domain). It runs entirely on Cloudflare's free tier and free OpenStreetMap-based services. No Google Maps API, no accounts.

## Features
**Plan**
- Share an **edit link** or a **view-only link**. No accounts or passwords.
- Day-by-day itinerary plus an Ideas list. Drag and drop (touch, mouse, keyboard) or "Move to…".
- Interactive OpenStreetMap map (OpenFreeMap tiles): numbered pins, route lines, per-day filter, Chinese labels drawn with device fonts.
- Search places (Photon, Nominatim fallback), or paste a Google Maps / Amap / OSM link or coordinates. Short `maps.app.goo.gl` links are resolved by the Worker.
- Every place has **Open in Google Maps** (a plain URL, free). Inside mainland China it opens **Amap** instead; coordinates are converted between WGS-84 and GCJ-02 automatically.

**Optimize**
- Real travel times between stops (OSRM on OpenStreetMap data; drive or walk), with estimated arrival times.
- **Reorder a day** for the shortest travel (exact search up to 8 stops, 2-opt beyond), keeping fixed-time stops and avoiding closed places using OSM `opening_hours` (auto-fetched when the place came from search, editable).
- **Plan ideas into days**: balanced clustering by proximity, then optional ordering per day. Always a preview first.
- **Where you stay** per day (carries over to the next days): travel times and the optimizer start and end at the hotel.
- **Likes** on ideas (who wants to go where) and "Sort by likes".
- **Nearby**: food, cafés, shops, ATMs, toilets and pharmacies around any place (Overpass API on OpenStreetMap; works in China).
- Weather per day (Open-Meteo), today highlight, directions (Google Maps / Amap), "Show to driver" card in the local language.

**Money** (Splitwise/Tricount style)
- An expense has many items. Each item splits **equally**, **by units** (3 dumplings: 2 me, 1 Ana) or by **exact amounts**.
- Tax / service / tip / discount are shared in proportion to what each person ordered. Exact to the last unit.
- One or **several payers** per expense, categories, spending summary.
- Balances and the fewest suggested payments **per currency**; "Paid" records a payment (editable).
- Optional home-currency totals using the rate on each expense's date (Frankfurter/ECB, Yahoo Finance fallback, editable).
- **Settle everything in one currency** (one payment per person) using each expense's rate, or today's rate.
- **Quick add** ("I paid X, split equally"), currency converter, share balances as a message.

**Trip admin**
- Bookings (hotel, flight, train…) with confirmation numbers, packing list, to-do list.
- **Activity log** (who changed what, written by the server) with a "changed since you last looked" banner, and **automatic versions** (a full copy before edits, at most every 30 minutes, last 30 kept) that can be restored, undoably.
- **Emergency card**: local emergency numbers for the trip's countries, your hotels in the local language, private notes kept on the device only.
- Export: itinerary as text, calendar (.ics), print / PDF, backup (JSON). Delete trip.

**Offline / PWA**
- Installable. App shell, the last synced copy of each trip, and saved map areas work with no signal.
- Edits made offline are queued and synced automatically.
- Map → **Offline** saves the area on screen (vector tiles, up to ~2,500 tiles).

**Design / accessibility**
- Apple HIG-inspired: bottom tab bar, bottom sheets, 44 pt controls, 17 px text that follows the user's text size, safe-area insets, dark mode, reduced motion.
- Screen reader labels and announcements, keyboard reordering, focus trapping in sheets, WCAG AA contrast (axe-core reports zero violations in light, dark and desktop).

## Stack
Vite + React + Tailwind v4, MapLibre GL, dnd-kit, Hono on Cloudflare Workers, D1 (SQLite). No paid service, no API keys.

## Develop
```bash
npm install
npm run build            # creates dist/ (wrangler needs it)
npm run db:local         # apply D1 migrations locally
npm run dev:worker       # app + API on http://localhost:8787
npm run dev              # Vite with HMR, proxies /api to :8787
npm test                 # unit tests (money, splitting, optimizer, hours, GCJ-02)
```
End-to-end and accessibility audit (needs `playwright` and `axe-core`): see `qa/`.

## Deploy (free)
```bash
npx wrangler login
npx wrangler d1 create trips          # copy the database_id into wrangler.jsonc
npm run db:remote
npm run deploy
```
If `wrangler deploy` can't upload static assets (e.g. a CI token that only works through a proxy), use `npm run deploy:kv`: the built app is stored in a free KV namespace (`wrangler kv namespace create ASSETS`, then put its id in `wrangler.kv.jsonc`) and the Worker serves it with edge caching.

Then add your `.my.id` domain (Workers & Pages → pergiyuk → Settings → Domains). Don't rely on `*.workers.dev` from China. **Do not enable R2** (it needs a card on file); nothing here uses it.

## Free-tier budget
- Workers free plan: 100,000 requests/day. The app polls every 8 s while you use it, every 30 s when idle, and not at all in a background tab, so a handful of travellers stay far below that.
- D1 free plan: 50 queries per request (reorders are sent in batches of 25, leaving room for the activity log and the automatic version), 100k row writes/day. Plenty.
- Public services (Photon, Nominatim, OSRM, OpenFreeMap, Frankfurter, Open-Meteo, Overpass) are fair-use. Search, routing and FX responses are cached at the edge. If a service is down the app degrades (estimated travel times, manual rates).

## China notes
- Coordinates are stored as WGS-84. Google and Amap use GCJ-02 inside mainland China; links and the Amap button are converted (`src/lib/geo.ts`).
- Put the app on a custom domain. Cloudflare reachability from China varies, which is why offline mode exists. Save map areas **before** you travel.

## Security model and known limits
- Whoever has the edit link can edit; the view link is read-only. Names in the activity log come from the "I am" choice on each device, so they are a convenience, not proof of identity; versions let you undo anyone's edits. Tokens are 24 random characters; treat the edit link like a password. Pages are `noindex`, `Referrer-Policy: same-origin`, and API responses are `no-store`.
- No rate limiting on trip creation. If abused, add a free Cloudflare WAF rate-limiting rule for `POST /api/trips`.
- Offline edits are replayed in order; if the same trip was changed by someone else in the meantime the server version wins for conflicting fields (last write wins).
- The map style is light only; the UI follows the system dark mode.
