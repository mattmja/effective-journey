import { useEffect, useMemo, useState } from 'react'
import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, TouchSensor, closestCorners, useDroppable, useSensor, useSensors,
  type DragEndEvent, type DragOverEvent, type DragStartEvent,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { Place, SearchResult, TripMeta } from '../types'
import { IDEAS, buildLayout, dayColor, dayLabel, keyToDay, type Layout } from '../lib/days'
import { fromMinutes, parseHours, weekdayIndex } from '../lib/hours'
import { timeline, type Stop } from '../lib/optimize'
import { bestMatrix, formatDistance, formatDuration, getLegs, suggest, type Legs } from '../lib/route'
import AddPlace from './AddPlace'
import OptimizeSheet from './OptimizeSheet'
import PlaceSheet from './PlaceSheet'
import { api } from '../api'
import { describeWeather, type DayWeather } from '../lib/weather'
import { today as todayStr } from '../lib/id'
import { Icon } from './ui'

export const DAY_START = 9 * 60

interface Props {
  token: string
  trip: TripMeta
  places: Place[]
  byId: Map<string, Place>
  canEdit: boolean
  selectedId: string | null
  onSelect: (id: string | null) => void
  mapDay: number | 'all'
  offline: boolean
  onAdd: (r: SearchResult, day: number | null) => void
  onPatch: (id: string, patch: Partial<Pick<Place, 'name' | 'notes' | 'time' | 'duration' | 'hours'>>) => void
  onRemove: (id: string) => void
  onMove: (moves: { id: string; day: number | null; position: number }[]) => void
  setDragging: (d: boolean) => void
}

function Row({ place, index, color, canEdit, selected, arrive, issue, onOpen }: {
  place: Place; index: number | null; color: string; canEdit: boolean; selected: boolean; arrive: number | null; issue: string | null; onOpen: () => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: place.id, disabled: !canEdit })
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition, opacity: isDragging ? 0.4 : 1 }} className={`flex items-center bg-surface ${selected ? 'bg-fill' : ''}`}>
      <button className="row-btn flex min-w-0 flex-1 items-center gap-3 py-2 pl-3 pr-1" onClick={onOpen} aria-label={`${place.name}${index ? `, stop ${index}` : ''}. Open details`}>
        <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-bold text-white" style={{ background: color }}>{index ?? '•'}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{place.name}</span>
          <span className="footnote block truncate">
            {place.time ? `At ${place.time}` : arrive !== null ? `~${fromMinutes(arrive)}` : ''}
            {(place.time || arrive !== null) && place.address ? ' · ' : ''}
            {place.address}
          </span>
          {issue && <span className="block text-[0.8125rem] font-medium text-danger">⚠ {issue}</span>}
        </span>
      </button>
      {canEdit && (
        <button {...attributes} {...listeners} className="btn-plain touch-none text-secondary" aria-label={`Reorder ${place.name}. Press space, then arrow keys`}>
          <Icon.grip />
        </button>
      )}
    </div>
  )
}

function WeatherChip({ w }: { w: DayWeather }) {
  const d = describeWeather(w.code)
  const text = `${d.label}, ${w.tmin} to ${w.tmax} degrees${w.rain !== null && w.rain >= 30 ? `, ${w.rain}% chance of rain` : ''}`
  return <span className="footnote whitespace-nowrap" role="img" aria-label={text}>{d.icon} {w.tmin}–{w.tmax}°{w.rain !== null && w.rain >= 30 ? ` · 💧${w.rain}%` : ''}</span>
}

function Column({ id, title, subtitle, action, isToday, children }: { id: string; title: string; subtitle: string; action?: React.ReactNode; isToday?: boolean; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id })
  return (
    <section aria-label={title} className="mb-1" data-today={isToday ? 'true' : undefined}>
      <div className="mt-4 flex items-end justify-between px-4">
        <h2 className="section-title !m-0 !p-0">{title} <span className="font-normal normal-case tracking-normal">· {subtitle}</span>{isToday && <span className="ml-2 rounded-full bg-tint px-2 py-0.5 text-[0.6875rem] font-bold normal-case tracking-normal text-white">Today</span>}</h2>
        {action}
      </div>
      <div ref={setNodeRef} className={`card list mx-3 mt-1.5 min-h-[3rem] overflow-hidden ${isOver ? 'ring-2 ring-tint' : ''}`}>{children}</div>
    </section>
  )
}

export default function ItineraryPane({ token, trip, places, byId, canEdit, selectedId, onSelect, mapDay, offline, onAdd, onPatch, onRemove, onMove, setDragging }: Props) {
  void token
  const [drag, setDrag] = useState<{ id: string; layout: Layout } | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [optimizing, setOptimizing] = useState(false)
  const [routes, setRoutes] = useState<Record<string, { ids: string[]; legs: Legs; sig: string }>>({})

  const derived = useMemo(() => buildLayout(places, trip.days), [places, trip.days])
  const layout = drag?.layout ?? derived
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const findContainer = (l: Layout, id: string) => (id in l ? id : Object.keys(l).find((k) => l[k].includes(id)))

  // Travel times per day (real roads when reachable, estimates otherwise)
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      for (let d = 1; d <= trip.days; d++) {
        const ids = (derived[`day-${d}`] ?? []).filter((id) => !id.startsWith('tmp-'))
        if (ids.length < 2 || ids.length > 25) continue
        const sorted = [...ids].sort()
        const sig = `${sorted.map((id) => { const p = byId.get(id)!; return `${id}:${p.lat},${p.lng}` }).join(';')}`
        if (routes[`d${d}`]?.sig === sig) continue
        const legs = await getLegs(sorted.map((id) => byId.get(id)!))
        if (cancelled) return
        setRoutes((r) => ({ ...r, [`d${d}`]: { ids: sorted, legs, sig } }))
      }
    })()
    return () => { cancelled = true }
  }, [derived, trip.days]) // eslint-disable-line react-hooks/exhaustive-deps

  const dayInfo = (day: number, ids: string[]) => {
    const r = routes[`d${day}`]
    if (!r || ids.length < 2 || ids.some((id) => !r.ids.includes(id))) return null
    const idx = (id: string) => r.ids.indexOf(id)
    const stops: Stop[] = r.ids.map((id) => { const p = byId.get(id)!; return { id, lat: p.lat, lng: p.lng, time: p.time, duration: p.duration, hours: parseHours(p.hours) } })
    const weekday = trip.startDate ? (weekdayIndex(trip.startDate) + day - 1) % 7 : null
    const tl = timeline(ids.map(idx), stops, bestMatrix(r.legs).durations, DAY_START, weekday)
    return { r, idx, tl: new Map(tl.map((v) => [r.ids[v.idx], v])) }
  }

  function onDragStart(e: DragStartEvent) {
    setDragging(true)
    setDrag({ id: String(e.active.id), layout: structuredClone(derived) })
  }
  function onDragOver(e: DragOverEvent) {
    if (!drag || !e.over) return
    const active = String(e.active.id), over = String(e.over.id)
    const from = findContainer(drag.layout, active), to = findContainer(drag.layout, over)
    if (!from || !to || from === to) return
    const next = structuredClone(drag.layout)
    next[from] = next[from].filter((x) => x !== active)
    const idx = over in next ? next[to].length : next[to].indexOf(over)
    next[to].splice(idx < 0 ? next[to].length : idx, 0, active)
    setDrag({ ...drag, layout: next })
  }
  function onDragEnd(e: DragEndEvent) {
    setDragging(false)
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
    if (moves.length) onMove(moves)
  }

  const label = (id: string | number) => {
    const key = String(id)
    if (key === IDEAS) return 'the Ideas list'
    if (key.startsWith('day-')) return `Day ${key.slice(4)}`
    const p = byId.get(key)
    return p ? p.name : 'another place'
  }
  const announcements = {
    onDragStart: ({ active }: { active: { id: string | number } }) => `Picked up ${label(active.id)}.`,
    onDragOver: ({ active, over }: { active: { id: string | number }; over: { id: string | number } | null }) => (over ? `${label(active.id)} is over ${label(over.id)}.` : `${label(active.id)} is not over a place.`),
    onDragEnd: ({ active, over }: { active: { id: string | number }; over: { id: string | number } | null }) => (over ? `${label(active.id)} was dropped near ${label(over.id)}.` : `${label(active.id)} was dropped.`),
    onDragCancel: ({ active }: { active: { id: string | number } }) => `Moving ${label(active.id)} was cancelled.`,
  }

  // Weather for days in the next ~2 weeks (Open-Meteo), around the centre of the planned places
  const [weather, setWeather] = useState<Map<number, DayWeather>>(new Map())
  const centre = useMemo(() => {
    const ps = places.filter((p) => p.day !== null)
    const use = ps.length ? ps : places
    return use.length ? { lat: use.reduce((a, p) => a + p.lat, 0) / use.length, lng: use.reduce((a, p) => a + p.lng, 0) / use.length } : null
  }, [places.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const now = todayStr()
  const dateOf = (day: number) => { const d = new Date(trip.startDate + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + day - 1); return d.toISOString().slice(0, 10) }
  const todayDay = trip.startDate ? Array.from({ length: trip.days }, (_, i) => i + 1).find((d) => dateOf(d) === now) ?? null : null
  useEffect(() => {
    if (!trip.startDate || !centre || offline) return
    const limit = new Date(); limit.setUTCDate(limit.getUTCDate() + 15)
    const lim = limit.toISOString().slice(0, 10)
    const first = dateOf(1) > now ? dateOf(1) : now
    const last = dateOf(trip.days) < lim ? dateOf(trip.days) : lim
    if (first > last) { setWeather(new Map()); return }
    let dead = false
    api.weather(centre.lat, centre.lng, first, last).then((r) => {
      if (dead) return
      const m = new Map<number, DayWeather>()
      for (let d = 1; d <= trip.days; d++) { const w = r.days.find((x) => x.date === dateOf(d)); if (w) m.set(d, w) }
      setWeather(m)
    }).catch(() => {})
    return () => { dead = true }
  }, [trip.startDate, trip.days, centre?.lat, centre?.lng, offline]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (todayDay) document.querySelector('[data-today="true"]')?.scrollIntoView({ block: 'start' })
  }, [todayDay])

  const dayKeys = Array.from({ length: trip.days }, (_, i) => `day-${i + 1}`)
  const near = places.length ? { lat: places[0].lat, lng: places[0].lng } : undefined
  const open = openId ? byId.get(openId) : undefined

  return (
    <div className="pb-6 pt-3">
      {canEdit && <div className="mx-3"><AddPlace days={trip.days} defaultDay={mapDay === 'all' ? null : mapDay} near={near} offline={offline} onAdd={onAdd} /></div>}
      {!canEdit && <p className="mx-3 rounded-xl bg-warn-bg p-3 text-sm text-warn">This is a view-only link: you can look but not change anything.</p>}

      {canEdit && places.length > 1 && <div className="mx-3 mt-3"><button className="btn-tint btn-block" onClick={() => setOptimizing(true)}><Icon.wand /> Optimize days</button></div>}

      <DndContext accessibility={{ announcements, screenReaderInstructions: { draggable: 'To move a place, press space to pick it up, use the arrow keys to move it, then press space to drop it. Press escape to cancel.' } }} sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => { setDrag(null); setDragging(false) }}>
        {[...dayKeys, IDEAS].map((key) => {
          const ids = layout[key] ?? []
          const day = keyToDay(key)
          const info = day !== null && !drag ? dayInfo(day, ids) : null
          return (
            <Column key={key} id={key} isToday={day !== null && day === todayDay} title={day === null ? 'Ideas' : dayLabel(day, trip.startDate)} subtitle={`${ids.length} place${ids.length === 1 ? '' : 's'}`} action={day !== null && weather.get(day) ? <WeatherChip w={weather.get(day)!} /> : undefined}>
              <SortableContext items={ids} strategy={verticalListSortingStrategy}>
                {ids.map((id, i) => {
                  const p = byId.get(id)
                  if (!p) return null
                  const prev = ids[i - 1]
                  let leg = ''
                  if (info && prev) {
                    const sg = suggest(info.r.legs, info.idx(prev), info.idx(id))
                    const alt = sg.mode === 'walk' ? `🚗 ${formatDuration(sg.rideSeconds)}` : sg.walkSeconds < 3600 ? `🚶 ${formatDuration(sg.walkSeconds)}` : ''
                    leg = `${sg.mode === 'walk' ? '🚶 Walk' : '🚗 Taxi or drive'} ${formatDuration(sg.seconds)} · ${formatDistance(sg.meters)}${alt ? ` (or ${alt})` : ''}${sg.estimated ? ' · est.' : ''}`
                  }
                  const v = info?.tl.get(id)
                  const issue = v?.issue === 'closed' ? `Closed by the time you arrive (~${fromMinutes(v.arrive)})` : v?.issue === 'closes-early' ? 'May close before you finish' : v?.issue === 'late' ? 'You will arrive after the fixed time' : null
                  return (
                    <div key={id}>
                      {leg && <div className="bg-fill px-4 py-1 text-[0.8125rem] text-secondary" aria-label={`Travel: ${leg}`}>{leg}</div>}
                      <Row place={p} index={day === null ? null : i + 1} color={dayColor(day)} canEdit={canEdit} selected={selectedId === id} arrive={v ? v.arrive : null} issue={issue} onOpen={() => { onSelect(id); setOpenId(id) }} />
                    </div>
                  )
                })}
                {ids.length === 0 && <p className="footnote px-4 py-3 text-center">{canEdit ? 'Nothing here yet. Add a place above or drag one in.' : 'Nothing here yet'}</p>}
              </SortableContext>
            </Column>
          )
        })}
        <DragOverlay>{drag && byId.get(drag.id) ? <div className="card px-4 py-3 font-medium shadow-xl">{byId.get(drag.id)!.name}</div> : null}</DragOverlay>
      </DndContext>

      {open && (
        <PlaceSheet
          key={open.id} place={open} days={trip.days} startDate={trip.startDate} canEdit={canEdit}
          onSave={(patch) => onPatch(open.id, patch)}
          onMove={(day) => onMove([{ id: open.id, day, position: 999 }])}
          onRemove={() => onRemove(open.id)}
          onClose={() => setOpenId(null)}
        />
      )}
      {optimizing && <OptimizeSheet trip={trip} places={places} onApply={onMove} onClose={() => setOptimizing(false)} />}
    </div>
  )
}
