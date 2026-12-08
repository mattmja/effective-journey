import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { HttpError, api, flushQueue, pendingCount, savedTrips, tripCache } from '../api'
import { navigate } from '../App'
import type { ChecklistItem, Expense, Payment, Place, Reservation, SearchResult, Traveler, TripMeta, TripPayload } from '../types'
import BookingsPane from './BookingsPane'
import ItineraryPane from './ItineraryPane'
import MoneyPane from './MoneyPane'
import TripMenu from './TripMenu'
import { Icon, Segmented, useToast } from './ui'

// The map library is the biggest part of the app, so it only loads when the map is first shown
const MapView = lazy(() => import('./MapView'))

type Tab = 'plan' | 'map' | 'money' | 'info'
const TABS: { id: Tab; label: string; icon: () => React.ReactElement }[] = [
  { id: 'plan', label: 'Itinerary', icon: Icon.list },
  { id: 'map', label: 'Map', icon: Icon.map },
  { id: 'money', label: 'Expenses', icon: Icon.money },
  { id: 'info', label: 'Bookings', icon: Icon.ticket },
]

// Free Workers plan = 100k requests/day, so polling slows down when nobody is touching the app.
const POLL_ACTIVE_MS = 8000
const POLL_IDLE_MS = 30000

export default function TripPage({ token }: { token: string }) {
  const toast = useToast()
  const [trip, setTrip] = useState<TripMeta | null>(null)
  const [places, setPlaces] = useState<Place[]>([])
  const [travelers, setTravelers] = useState<Traveler[]>([])
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [payments, setPayments] = useState<Payment[]>([])
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [checklist, setChecklist] = useState<ChecklistItem[]>([])
  const [error, setError] = useState('')
  const [offline, setOffline] = useState(false)
  const [pending, setPending] = useState(pendingCount())
  const [tab, setTab] = useState<Tab>('plan')
  const [mapDay, setMapDay] = useState<number | 'all'>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [mapSeen, setMapSeen] = useState(() => window.matchMedia('(min-width: 1024px)').matches)
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => { if (tab === 'map') setMapSeen(true) }, [tab])
  const inflight = useRef(0)
  const rev = useRef(0)
  const dragging = useRef(false)
  const lastActive = useRef(Date.now())
  const loaded = useRef(false)

  const apply = useCallback((p: TripPayload, fromCache = false) => {
    loaded.current = true
    rev.current = fromCache ? 0 : p.trip.rev
    setTrip(p.trip)
    setPlaces(p.places)
    setTravelers(p.travelers ?? [])
    setExpenses(p.expenses ?? [])
    setPayments(p.payments ?? [])
    setReservations(p.reservations ?? [])
    setChecklist(p.checklist ?? [])
    savedTrips.upsert({ token, title: p.trip.title, canEdit: p.trip.canEdit })
    document.title = `${p.trip.title} · Pergiyuk`
    if (!fromCache) tripCache.save(token, p)
  }, [token])

  const load = useCallback(async (force = false) => {
    if (pendingCount() > 0) {
      // our own unsent edits would be overwritten by the server copy; just make sure something is on screen
      const cached = !loaded.current && tripCache.load(token)
      if (cached) apply(cached, true)
      return
    }
    try {
      const r = await api.getTrip(token, force ? undefined : rev.current)
      setOffline(false)
      setError('')
      if ('unchanged' in r) return
      apply(r)
    } catch (e) {
      if (e instanceof HttpError) {
        setError(e.message) // e.g. 404: wrong link
      } else {
        setOffline(true)
        const cached = !loaded.current && tripCache.load(token)
        if (cached) apply(cached, true)
      }
    }
  }, [token, apply])

  // Adaptive polling + refresh when the app regains focus or connectivity
  useEffect(() => {
    let timer = 0
    const tick = async () => {
      const idle = Date.now() - lastActive.current > 60_000
      if (document.visibilityState === 'visible' && inflight.current === 0 && !dragging.current) {
        if (pendingCount() > 0) await sync()
        else await load()
      }
      timer = window.setTimeout(tick, idle ? POLL_IDLE_MS : POLL_ACTIVE_MS)
    }
    const sync = async () => {
      const r = await flushQueue()
      setPending(pendingCount())
      if (r.applied) toast(`${r.applied} offline change${r.applied === 1 ? '' : 's'} synced`)
      if (r.rejected) toast(`${r.rejected} change${r.rejected === 1 ? ' was' : 's were'} rejected by the server`)
      await load(true)
    }
    const bump = () => (lastActive.current = Date.now())
    const wake = () => { bump(); if (document.visibilityState === 'visible') sync() }
    if (pendingCount() > 0) sync()
    else load(true)
    timer = window.setTimeout(tick, POLL_ACTIVE_MS)
    window.addEventListener('pointerdown', bump)
    window.addEventListener('keydown', bump)
    window.addEventListener('online', wake)
    document.addEventListener('visibilitychange', wake)
    const onQ = () => setPending(pendingCount())
    window.addEventListener('queue-changed', onQ)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pointerdown', bump)
      window.removeEventListener('keydown', bump)
      window.removeEventListener('online', wake)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('queue-changed', onQ)
    }
  }, [load]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Apply a change locally right away, send it, then reconcile with the server. */
  async function mutate(optimistic: () => void, request: () => Promise<unknown>) {
    optimistic()
    inflight.current++
    try {
      await request()
    } catch (e) {
      setError((e as Error).message)
      toast((e as Error).message)
    } finally {
      inflight.current--
      setPending(pendingCount())
      await load(true)
    }
  }
  const act = (request: () => Promise<unknown>) => mutate(() => {}, request)

  const canEdit = trip?.canEdit ?? false
  const isOffline = offline || (pending > 0 && !navigator.onLine)
  const byId = useMemo(() => new Map(places.map((p) => [p.id, p])), [places])

  const addPlace = (r: SearchResult, day: number | null) =>
    mutate(
      () => setPlaces((ps) => [...ps, { id: `tmp-${Date.now()}`, day, position: 999, name: r.name, address: r.address, lat: r.lat, lng: r.lng, time: null, notes: '', duration: 60, hours: null, osm: r.osm ?? null }]),
      () => api.addPlace(token, { name: r.name, address: r.address, lat: r.lat, lng: r.lng, day, osm: r.osm ?? undefined }),
    )
  const patchPlace = (id: string, patch: Partial<Pick<Place, 'name' | 'notes' | 'time' | 'duration' | 'hours'>>) =>
    mutate(() => setPlaces((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p))), () => api.updatePlace(token, id, patch))
  const removePlace = (id: string) => {
    const gone = places.find((p) => p.id === id)
    mutate(() => setPlaces((ps) => ps.filter((p) => p.id !== id)), () => api.deletePlace(token, id))
    if (gone) {
      toast(`Removed "${gone.name}"`, {
        label: 'Undo',
        run: () => mutate(() => setPlaces((ps) => [...ps, gone]), () => api.addPlace(token, { name: gone.name, address: gone.address, lat: gone.lat, lng: gone.lng, day: gone.day, time: gone.time, notes: gone.notes, duration: gone.duration, hours: gone.hours, osm: gone.osm ?? undefined } as never)),
      })
    }
  }
  const movePlaces = (moves: { id: string; day: number | null; position: number }[]) =>
    mutate(() => setPlaces((ps) => ps.map((p) => { const m = moves.find((x) => x.id === p.id); return m ? { ...p, day: m.day, position: m.position } : p })), () => api.reorder(token, moves))

  if (error && !trip) {
    return (
      <div className="mx-auto max-w-md p-6 text-center" role="alert">
        <p className="text-danger">{error}</p>
        <button className="btn mt-4" onClick={() => navigate('/')}>Back home</button>
      </div>
    )
  }
  if (!trip) {
    return <div className="p-6 text-secondary" role="status">{offline ? 'You are offline and this trip is not saved on this device yet.' : 'Loading…'}</div>
  }

  const plan = (
    <ItineraryPane
      token={token} trip={trip} places={places} byId={byId} canEdit={canEdit} selectedId={selectedId} onSelect={setSelectedId}
      mapDay={mapDay} offline={isOffline}
      onAdd={addPlace} onPatch={patchPlace} onRemove={removePlace} onMove={movePlaces}
      setDragging={(d) => (dragging.current = d)}
    />
  )
  const money = <MoneyPane token={token} trip={trip} travelers={travelers} expenses={expenses} payments={payments} act={act} />
  const info = <BookingsPane token={token} trip={trip} reservations={reservations} checklist={checklist} setReservations={setReservations} setChecklist={setChecklist} act={act} />
  const left = tab === 'money' ? money : tab === 'info' ? info : plan

  return (
    <div className="flex h-full flex-col">
      <header className="navbar flex items-center gap-1 px-2">
        <button className="btn-plain" onClick={() => navigate('/')} aria-label="All trips"><Icon.chevronLeft /></button>
        <h1 className="min-w-0 flex-1 truncate text-center text-[1.0625rem] font-semibold">{trip.title}</h1>
        <button className="btn-plain" onClick={() => setMenuOpen(true)} aria-label="Trip menu, share and settings"><Icon.more /></button>
      </header>

      {(isOffline || pending > 0) && (
        <div role="status" className="bg-warn-bg px-4 py-2 text-sm text-warn">
          {isOffline ? 'Offline: showing the copy saved on this device.' : 'Syncing…'}
          {pending > 0 && ` ${pending} change${pending === 1 ? '' : 's'} will sync when you're back online.`}
        </div>
      )}
      {error && trip && <div role="alert" className="bg-warn-bg px-4 py-2 text-sm text-danger">{error}</div>}

      <div className="hidden border-b border-separator bg-surface px-3 py-2 lg:block">
        <Segmented<Tab> label="Section" value={tab === 'map' ? 'plan' : tab} onChange={setTab} options={[{ value: 'plan', label: 'Itinerary' }, { value: 'money', label: 'Expenses' }, { value: 'info', label: 'Bookings' }]} />
      </div>

      <div className="min-h-0 flex-1 lg:flex">
        <main id="main" className={`h-full overflow-y-auto overscroll-contain lg:block lg:w-[30rem] lg:shrink-0 lg:border-r lg:border-separator ${tab === 'map' ? 'hidden' : ''}`}>{left}</main>
        <div className={`h-full lg:block lg:flex-1 ${tab === 'map' ? '' : 'hidden'}`}>
          {mapSeen && (
            <Suspense fallback={<div className="p-6 text-secondary" role="status">Loading map…</div>}>
              <MapView places={places} visibleDay={mapDay} setVisibleDay={setMapDay} days={trip.days} selectedId={selectedId} onSelect={setSelectedId} active={tab === 'map'} />
            </Suspense>
          )}
        </div>
      </div>

      <nav className="tabbar lg:hidden" role="tablist" aria-label="Sections">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
            <t.icon />
            {t.label}
          </button>
        ))}
      </nav>

      {menuOpen && <TripMenu token={token} trip={trip} places={places} travelers={travelers} expenses={expenses} payments={payments} reservations={reservations} checklist={checklist} act={act} onClose={() => setMenuOpen(false)} />}
    </div>
  )
}
