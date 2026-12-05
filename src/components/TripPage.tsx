import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  DndContext, DragOverlay, PointerSensor, closestCorners, useDroppable, useSensor, useSensors,
  type DragEndEvent, type DragOverEvent, type DragStartEvent,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { api, savedTrips } from '../api'
import { navigate } from '../App'
import type { Expense, Payment, Place, SearchResult, Traveler, TripMeta } from '../types'
import { IDEAS, buildLayout, containerKey, dayColor, dayLabel, keyToDay, type Layout } from '../lib/days'
import { haversineKm } from '../lib/geo'
import AddPlace from './AddPlace'
import MapView from './MapView'
import MoneyPane from './MoneyPane'
import PlaceCard from './PlaceCard'

const POLL_MS = 5000

function Column({ id, title, subtitle, children }: { id: string; title: string; subtitle?: string; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id })
  return (
    <section className="mb-4">
      <h3 className="mb-1 flex items-baseline gap-2 px-1 text-sm font-semibold text-slate-700">
        {title}
        {subtitle && <span className="text-xs font-normal text-slate-500">{subtitle}</span>}
      </h3>
      <div ref={setNodeRef} className={`min-h-12 space-y-2 rounded-lg p-1 ${isOver ? 'bg-teal-50' : ''}`}>
        {children}
      </div>
    </section>
  )
}

export default function TripPage({ token }: { token: string }) {
  const [trip, setTrip] = useState<TripMeta | null>(null)
  const [places, setPlaces] = useState<Place[]>([])
  const [travelers, setTravelers] = useState<Traveler[]>([])
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [payments, setPayments] = useState<Payment[]>([])
  const [error, setError] = useState('')
  const [tab, setTab] = useState<'plan' | 'map' | 'money'>('plan')
  const [mapDay, setMapDay] = useState<number | 'all'>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [drag, setDrag] = useState<{ id: string; layout: Layout } | null>(null)
  const [shareOpen, setShareOpen] = useState(false)
  const [viewToken, setViewToken] = useState<string | null>(null)
  const inflight = useRef(0) // pending local mutations; polling pauses while > 0
  const rev = useRef(0)

  const apply = useCallback((t: TripMeta, p: Place[], tr: Traveler[], ex: Expense[], pa: Payment[]) => {
    rev.current = t.rev
    setTrip(t)
    setPlaces(p)
    setTravelers(tr)
    setExpenses(ex)
    setPayments(pa)
    savedTrips.upsert({ token, title: t.title, canEdit: t.canEdit })
    document.title = `${t.title} · Pergiyuk`
  }, [token])

  const load = useCallback(async (force = false) => {
    try {
      const r = await api.getTrip(token, force ? undefined : rev.current)
      if ('unchanged' in r) return
      apply(r.trip, r.places, r.travelers, r.expenses, r.payments)
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }, [token, apply])

  useEffect(() => {
    load(true)
    const t = setInterval(() => {
      if (document.visibilityState === 'visible' && inflight.current === 0 && !dragRef.current) load()
    }, POLL_MS)
    return () => clearInterval(t)
  }, [load])

  const dragRef = useRef(false)
  dragRef.current = drag !== null

  async function mutate(optimistic: () => void, request: () => Promise<unknown>) {
    optimistic()
    inflight.current++
    try {
      await request()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      inflight.current--
      await load(true) // reconcile with the server (also picks up others' edits)
    }
  }

  const act = (request: () => Promise<unknown>) => mutate(() => {}, request)
  const canEdit = trip?.canEdit ?? false
  const derived = useMemo(() => (trip ? buildLayout(places, trip.days) : {}), [places, trip])
  const layout = drag?.layout ?? derived
  const byId = useMemo(() => new Map(places.map((p) => [p.id, p])), [places])

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))

  const findContainer = (l: Layout, id: string) => (id in l ? id : Object.keys(l).find((k) => l[k].includes(id)))

  function onDragStart(e: DragStartEvent) {
    setDrag({ id: String(e.active.id), layout: structuredClone(derived) })
  }

  function onDragOver(e: DragOverEvent) {
    if (!drag || !e.over) return
    const active = String(e.active.id)
    const over = String(e.over.id)
    const from = findContainer(drag.layout, active)
    const to = findContainer(drag.layout, over)
    if (!from || !to || from === to) return
    const next = structuredClone(drag.layout)
    next[from] = next[from].filter((x) => x !== active)
    const idx = over in next ? next[to].length : next[to].indexOf(over)
    next[to].splice(idx < 0 ? next[to].length : idx, 0, active)
    setDrag({ ...drag, layout: next })
  }

  function onDragEnd(e: DragEndEvent) {
    if (!drag) return
    const active = String(e.active.id)
    let final = drag.layout
    const c = findContainer(final, active)
    if (e.over && c) {
      const over = String(e.over.id)
      const oldIdx = final[c].indexOf(active)
      const newIdx = over in final ? oldIdx : final[c].indexOf(over)
      if (newIdx >= 0 && newIdx !== oldIdx) final = { ...final, [c]: arrayMove(final[c], oldIdx, newIdx) }
    }
    setDrag(null)
    const moves: { id: string; day: number | null; position: number }[] = []
    for (const [key, ids] of Object.entries(final)) {
      ids.forEach((id, position) => {
        const p = byId.get(id)
        const day = keyToDay(key)
        if (p && (p.day !== day || p.position !== position)) moves.push({ id, day, position })
      })
    }
    if (!moves.length) return
    mutate(
      () => setPlaces((ps) => ps.map((p) => { const m = moves.find((x) => x.id === p.id); return m ? { ...p, day: m.day, position: m.position } : p })),
      () => api.reorder(token, moves),
    )
  }

  function addPlace(r: SearchResult, day: number | null) {
    mutate(
      () => {},
      () => api.addPlace(token, { name: r.name, address: r.address, lat: r.lat, lng: r.lng, day }),
    )
  }

  function patchPlace(id: string, patch: Partial<Pick<Place, 'name' | 'notes' | 'time'>>) {
    mutate(() => setPlaces((ps) => ps.map((p) => (p.id === id ? { ...p, ...patch } : p))), () => api.updatePlace(token, id, patch))
  }

  function removePlace(id: string) {
    mutate(() => setPlaces((ps) => ps.filter((p) => p.id !== id)), () => api.deletePlace(token, id))
  }

  function editTrip() {
    if (!trip) return
    const title = prompt('Trip name', trip.title)
    if (title === null) return
    const days = Number(prompt('Number of days', String(trip.days)))
    const startDate = prompt('Start date (YYYY-MM-DD, empty for none)', trip.startDate ?? '')
    if (days < trip.days && !confirm('Places on the removed days will move back to Ideas. Continue?')) return
    mutate(() => {}, () => api.updateTrip(token, { title, days: days || trip.days, startDate: startDate || null }))
  }

  async function openShare() {
    setShareOpen((o) => !o)
    if (canEdit && !viewToken) {
      // The view token is only needed for sharing; fetch it once via a dedicated endpoint-free trick:
      // the server returns it only to edit-link holders.
      try {
        const r = (await fetch(`/api/trips/${token}/share`).then((x) => x.json())) as { viewToken: string }
        setViewToken(r.viewToken)
      } catch { /* ignore */ }
    }
  }

  const copy = (path: string) => navigator.clipboard?.writeText(location.origin + path).then(() => alert('Link copied'))

  // Distance hint between consecutive stops in a day
  const legKm = (a?: Place, b?: Place) => (a && b ? haversineKm(a, b) : null)

  if (error && !trip) {
    return (
      <div className="mx-auto max-w-md p-6 text-center">
        <p className="text-red-600">{error}</p>
        <button className="mt-3 text-teal-700 underline" onClick={() => navigate('/')}>Back home</button>
      </div>
    )
  }
  if (!trip) return <div className="p-6 text-slate-500">Loading…</div>

  const dayKeys = Array.from({ length: trip.days }, (_, i) => `day-${i + 1}`)
  const near = places.length ? { lat: places[0].lat, lng: places[0].lng } : undefined
  const mapPlaces = places

  const plan = (
    <div className="p-3">
      {canEdit && <AddPlace days={trip.days} defaultDay={mapDay === 'all' ? null : mapDay} near={near} onAdd={addPlace} />}
      {!canEdit && <p className="mb-3 rounded bg-amber-50 p-2 text-sm text-amber-800">View-only link: you can look but not change anything.</p>}
      <div className="mt-4">
        <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => setDrag(null)}>
          {[...dayKeys, IDEAS].map((key) => {
            const ids = layout[key] ?? []
            const day = keyToDay(key)
            return (
              <Column key={key} id={key} title={day === null ? 'Ideas (not scheduled yet)' : dayLabel(day, trip.startDate)} subtitle={`${ids.length} place${ids.length === 1 ? '' : 's'}`}>
                <SortableContext items={ids} strategy={verticalListSortingStrategy}>
                  {ids.map((id, i) => {
                    const p = byId.get(id)
                    if (!p) return null
                    const prev = byId.get(ids[i - 1])
                    const km = day !== null ? legKm(prev, p) : null
                    return (
                      <div key={id}>
                        {km !== null && <div className="py-0.5 pl-9 text-xs text-slate-400">↓ ~{km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`} straight line</div>}
                        <PlaceCard
                          place={p}
                          index={day === null ? null : i + 1}
                          color={dayColor(day)}
                          canEdit={canEdit}
                          selected={selectedId === id}
                          onSelect={() => { setSelectedId(id); if (window.innerWidth < 1024) { /* stay on plan tab */ } }}
                          onChange={(patch) => patchPlace(id, patch)}
                          onDelete={() => removePlace(id)}
                        />
                      </div>
                    )
                  })}
                  {ids.length === 0 && <p className="px-2 py-3 text-center text-xs text-slate-400">{canEdit ? 'Drop places here' : 'Nothing here yet'}</p>}
                </SortableContext>
              </Column>
            )
          })}
          <DragOverlay>{drag && byId.get(drag.id) ? <div className="rounded-lg bg-white p-2 font-medium shadow-lg">{byId.get(drag.id)!.name}</div> : null}</DragOverlay>
        </DndContext>
      </div>
    </div>
  )

  const moneyPane = <MoneyPane token={token} trip={trip} travelers={travelers} expenses={expenses} payments={payments} act={act} />

  const mapPane = (
    <div className="flex h-full flex-col">
      <div className="flex gap-1 overflow-x-auto bg-white p-2 shadow-sm">
        {(['all', ...Array.from({ length: trip.days }, (_, i) => i + 1)] as (number | 'all')[]).map((d) => (
          <button
            key={d}
            onClick={() => setMapDay(d)}
            className={`shrink-0 rounded-full px-3 py-1 text-sm ${mapDay === d ? 'text-white' : 'bg-slate-100 text-slate-700'}`}
            style={mapDay === d ? { background: d === 'all' ? '#0f766e' : dayColor(d) } : undefined}
          >
            {d === 'all' ? 'All' : `Day ${d}`}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1">
        <MapView places={mapPlaces} visibleDay={mapDay} selectedId={selectedId} onSelect={setSelectedId} active={tab === 'map' || window.innerWidth >= 1024} />
      </div>
    </div>
  )

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-2 bg-teal-700 px-3 py-2 text-white">
        <button onClick={() => navigate('/')} aria-label="Home" className="text-lg">⌂</button>
        <h1 className="min-w-0 flex-1 truncate font-semibold">{trip.title}</h1>
        {canEdit && <button onClick={editTrip} className="rounded bg-white/15 px-2 py-1 text-sm">Edit</button>}
        <button onClick={openShare} className="rounded bg-white/15 px-2 py-1 text-sm">Share</button>
      </header>
      {shareOpen && (
        <div className="space-y-2 bg-teal-50 p-3 text-sm">
          {canEdit && <button className="block w-full rounded bg-white p-2 text-left shadow-sm" onClick={() => copy(`/t/${token}`)}>📝 Copy <b>edit</b> link (anyone with it can change the trip)</button>}
          {viewToken && <button className="block w-full rounded bg-white p-2 text-left shadow-sm" onClick={() => copy(`/t/${viewToken}`)}>👁 Copy <b>view-only</b> link</button>}
          {!canEdit && <p>You have a view-only link.</p>}
          <p className="text-xs text-slate-500">Keep the edit link private: it is the only key to this trip. Save it somewhere safe.</p>
        </div>
      )}
      {error && <div className="bg-red-50 px-3 py-1 text-sm text-red-700">{error}</div>}

      {/* Mobile: tabs. Desktop: split view */}
      <div className="flex border-b bg-white">
        {(['plan', 'map', 'money'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`flex-1 p-2 text-sm font-medium ${t === 'map' ? 'lg:hidden ' : ''}${tab === t || (t === 'plan' && tab === 'map' && false) ? 'border-b-2 border-teal-600 text-teal-700' : 'text-slate-500'}`}>
            {t === 'plan' ? 'Itinerary' : t === 'map' ? 'Map' : 'Money'}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 lg:flex">
        <div className={`h-full overflow-y-auto lg:block lg:w-[28rem] lg:shrink-0 lg:border-r ${tab === 'map' ? 'hidden' : ''}`}>{tab === 'money' ? moneyPane : plan}</div>
        <div className={`h-full lg:block lg:flex-1 ${tab === 'map' ? '' : 'hidden'}`}>{mapPane}</div>
      </div>
    </div>
  )
}
