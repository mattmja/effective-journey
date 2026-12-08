import { useMemo, useState } from 'react'
import type { Place, TripMeta } from '../types'
import { dayLabel } from '../lib/days'
import { fromMinutes, parseHours, toMinutes, weekdayIndex } from '../lib/hours'
import { clusterPlaces, optimizeOrder, timeline, withReturn, type Stop, type Visit } from '../lib/optimize'
import { bestMatrix, formatDuration, getLegs, type Matrix } from '../lib/route'
import { Segmented, Sheet, Spinner } from './ui'

type Mode = 'day' | 'plan'
interface Move { id: string; day: number | null; position: number }

const toStop = (p: Place): Stop => ({ id: p.id, lat: p.lat, lng: p.lng, time: p.time, duration: p.duration, hours: parseHours(p.hours) })
const issueText = (i: Visit['issue']) => (i === 'closed' ? 'closed by then' : i === 'closes-early' ? 'may close early' : i === 'late' ? 'misses fixed time' : '')

interface Result {
  title: string
  moves: Move[]
  groups: { day: number; names: { name: string; arrive?: number; issue?: Visit['issue'] }[]; travelMin: number }[]
  note: string
}

export default function OptimizeSheet({ trip, places, baseOf, onApply, onClose }: { trip: TripMeta; places: Place[]; baseOf: (day: number) => Place | null; onApply: (m: Move[]) => void; onClose: () => void }) {
  const [mode, setMode] = useState<Mode>('day')
  const days = Array.from({ length: trip.days }, (_, i) => i + 1)
  const byDay = useMemo(() => {
    const m = new Map<number | null, Place[]>()
    for (const p of [...places].sort((a, b) => a.position - b.position)) m.set(p.day, [...(m.get(p.day) ?? []), p])
    return m
  }, [places])
  // Hotels are where days start and end, so they are never scheduled as stops themselves
  const hotelIds = new Set(days.map(baseOf).filter(Boolean).map((p) => p!.id))
  const ideas = (byDay.get(null) ?? []).filter((p) => !hotelIds.has(p.id))
  const firstBusy = days.find((d) => (byDay.get(d)?.length ?? 0) > 1) ?? 1

  const [day, setDay] = useState(firstBusy)
  const [start, setStart] = useState('09:00')
  const [fixedStart, setFixedStart] = useState(true)
  const emptyDays = days.filter((d) => !(byDay.get(d)?.length))
  const [targets, setTargets] = useState<number[]>(emptyDays.length ? emptyDays : days)
  const [cap, setCap] = useState(5)
  const [tidy, setTidy] = useState(true)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [err, setErr] = useState('')
  const weekdayOf = (d: number) => (trip.startDate ? (weekdayIndex(trip.startDate) + d - 1) % 7 : null)

  async function orderGroup(members: Place[], d: number, keepFirst: boolean, M?: Matrix) {
    const b = baseOf(d)
    const hotel = b && !members.some((p) => p.id === b.id) ? b : null
    // With a hotel: [hotel, ...places, hotel again], start and end fixed
    const group = hotel ? [hotel, ...members] : members
    const stops = group.map(toStop)
    const m = M ?? bestMatrix(await getLegs(group))
    let durations = m.durations
    if (hotel) {
      stops[0] = { ...stops[0], duration: 0, time: null, hours: null }
      stops.push({ ...stops[0] })
      durations = withReturn(durations, 0)
    }
    const opts = { fixedStart: hotel ? true : keepFirst, fixedEnd: !!hotel, startMin: toMinutes(start), weekday: weekdayOf(d) }
    const full = optimizeOrder(stops, durations, opts)
    const fullTl = timeline(full, stops, durations, opts.startMin, opts.weekday)
    const fullCurrent = timeline(stops.map((_, i) => i), stops, durations, opts.startMin, opts.weekday)
    // Report in terms of `members` (drop the hotel ends; their travel is still counted in the totals)
    const off = hotel ? 1 : 0
    const isMember = (v: Visit) => v.idx >= off && v.idx < off + members.length
    const shift = (v: Visit) => ({ ...v, idx: v.idx - off })
    const order = full.filter((i) => i >= off && i < off + members.length).map((i) => i - off)
    const tl = fullTl.filter(isMember).map(shift)
    const current = fullCurrent.filter(isMember)
    const sum = (t: Visit[], f: (v: Visit) => number) => t.reduce((a, v) => a + f(v), 0)
    const back = hotel ? fullTl[fullTl.length - 1] : null
    return {
      order, tl, stops, m, hotel, back,
      travelTotal: sum(fullTl, (v) => v.travel),
      travelBefore: sum(fullCurrent, (v) => v.travel), travelAfter: sum(fullTl, (v) => v.travel),
      issuesBefore: current.filter((v) => v.issue).length, issuesAfter: tl.filter((v) => v.issue).length,
    }
  }

  async function runDay() {
    setBusy(true); setErr(''); setResult(null)
    try {
      const group = byDay.get(day) ?? []
      if (group.length < 2) throw new Error('Pick a day with at least two places.')
      if (group.length > 25) throw new Error('Too many places in one day (max 25).')
      const r = await orderGroup(group, day, fixedStart)
      const travel = r.travelTotal
      setResult({
        title: dayLabel(day, trip.startDate),
        moves: r.order.map((gi, position) => ({ id: group[gi].id, day, position })),
        groups: [{ day, travelMin: travel, names: [...(r.hotel ? [{ name: `🏨 Leave ${r.hotel.name}` }] : []), ...r.tl.map((v) => ({ name: group[v.idx].name, arrive: v.arrive, issue: v.issue })), ...(r.hotel && r.back ? [{ name: `🏨 Back at ${r.hotel.name}`, arrive: r.back.arrive }] : [])] }],
        note: [
          r.travelAfter + 60 < r.travelBefore ? `Saves about ${formatDuration((r.travelBefore - r.travelAfter) * 60)} of travel.` : 'Travel time is already about as short as it gets.',
          r.issuesBefore > r.issuesAfter ? `Fixes ${r.issuesBefore - r.issuesAfter} timing problem${r.issuesBefore - r.issuesAfter === 1 ? '' : 's'} (closed or too late).` : '',
          r.issuesAfter ? `${r.issuesAfter} place${r.issuesAfter === 1 ? '' : 's'} still can't be reached in time: check the hours or move ${r.issuesAfter === 1 ? 'it' : 'them'} to another day.` : '',
          r.m.estimated ? 'Distances are rough estimates (routing was unavailable).' : '',
        ].filter(Boolean).join(' '),
      })
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }

  async function runPlan() {
    setBusy(true); setErr(''); setResult(null)
    try {
      if (!ideas.length) throw new Error('There are no ideas to schedule. Add places to the Ideas list first.')
      if (!targets.length) throw new Error('Choose at least one day.')
      const ds = [...targets].sort((a, b) => a - b)
      const groups = clusterPlaces(ideas, ds.length, cap)
      const moves: Move[] = []
      const out: Result['groups'] = []
      for (let i = 0; i < groups.length; i++) {
        const d = ds[i]
        const existing = byDay.get(d) ?? []
        const members = groups[i].map((g) => ideas.find((p) => p.id === g.id)!)
        let ordered = members
        let tlNames: Result['groups'][0]['names'] = members.map((p) => ({ name: p.name }))
        let travel = 0
        if (tidy && members.length > 1) {
          const r = await orderGroup(members, d, false)
          ordered = r.order.map((gi) => members[gi])
          tlNames = [...r.tl.map((v) => ({ name: members[v.idx].name, arrive: v.arrive, issue: v.issue })), ...(r.hotel && r.back ? [{ name: `🏨 Back at ${r.hotel.name}`, arrive: r.back.arrive }] : [])]
          travel = r.travelTotal
        }
        ordered.forEach((p, k) => moves.push({ id: p.id, day: d, position: existing.length + k }))
        out.push({ day: d, names: tlNames, travelMin: travel })
      }
      setResult({
        title: 'Proposed plan',
        moves,
        groups: out,
        note: `Places that are close together are grouped into the same day (up to ${cap} per day).${ideas.length > cap * ds.length ? ` ${ideas.length - cap * ds.length} places don't fit; raise the limit or choose more days.` : ''}`,
      })
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <Sheet title="Optimize" onClose={onClose} right={result ? <button className="btn-plain font-semibold" onClick={() => { onApply(result.moves); onClose() }}>Apply</button> : undefined}>
      <div className="space-y-4 p-4">
        <Segmented<Mode> label="What to optimize" value={mode} onChange={(m) => { setMode(m); setResult(null); setErr('') }} options={[{ value: 'day', label: 'Reorder a day' }, { value: 'plan', label: 'Plan ideas into days' }]} />

        {mode === 'day' ? (
          <div className="card space-y-3 p-3">
            <div>
              <label className="field-label" htmlFor="od">Day</label>
              <select id="od" className="input" value={day} onChange={(e) => { setDay(Number(e.target.value)); setResult(null) }}>
                {days.map((d) => <option key={d} value={d}>{dayLabel(d, trip.startDate)} ({byDay.get(d)?.length ?? 0} places)</option>)}
              </select>
            </div>
            <div className="flex gap-3">
              <div className="flex-1">
                <label className="field-label" htmlFor="os">Day starts at</label>
                <input id="os" type="time" className="input" value={start} onChange={(e) => setStart(e.target.value || '09:00')} />
              </div>
            </div>
            {baseOf(day) ? (
              <p className="footnote">🏨 Starts and ends at {baseOf(day)!.name}.</p>
            ) : (
              <label className="flex min-h-[44px] items-center gap-3">
                <input type="checkbox" className="h-6 w-6 accent-[var(--tint)]" checked={fixedStart} onChange={(e) => setFixedStart(e.target.checked)} />
                <span>Keep the first stop first<span className="footnote block">Tip: set where you stay on the day instead, to plan a loop from your hotel</span></span>
              </label>
            )}
            <button className="btn btn-block" disabled={busy} onClick={runDay}>{busy ? <Spinner /> : 'Find best order'}</button>
          </div>
        ) : (
          <div className="card space-y-3 p-3">
            <p className="footnote">{ideas.length} idea{ideas.length === 1 ? '' : 's'} will be grouped by how close they are.</p>
            <fieldset>
              <legend className="field-label">Days to fill</legend>
              <div className="flex flex-wrap gap-2">
                {days.map((d) => <button key={d} className="chip" aria-pressed={targets.includes(d)} onClick={() => setTargets((t) => (t.includes(d) ? t.filter((x) => x !== d) : [...t, d]))}>Day {d}</button>)}
              </div>
            </fieldset>
            <div className="flex items-center gap-3">
              <span className="flex-1" id="cap-l">Max places per day</span>
              <div className="flex items-center gap-1" role="group" aria-labelledby="cap-l">
                <button className="btn-tint" onClick={() => setCap(Math.max(1, cap - 1))} aria-label="Fewer">−</button>
                <span className="w-8 text-center tabular-nums">{cap}</span>
                <button className="btn-tint" onClick={() => setCap(Math.min(12, cap + 1))} aria-label="More">+</button>
              </div>
            </div>
            <label className="flex min-h-[44px] items-center gap-3">
              <input type="checkbox" className="h-6 w-6 accent-[var(--tint)]" checked={tidy} onChange={(e) => setTidy(e.target.checked)} />
              <span>Also order each day for the shortest travel</span>
            </label>
            <button className="btn btn-block" disabled={busy} onClick={runPlan}>{busy ? <Spinner /> : 'Suggest a plan'}</button>
          </div>
        )}

        {err && <p role="alert" className="text-sm text-danger">{err}</p>}
        {result && (
          <div className="space-y-3" aria-live="polite">
            <h3 className="section-title !m-0">{result.title}</h3>
            <p className="footnote">{result.note}</p>
            {result.groups.map((g) => (
              <div key={g.day} className="card p-3">
                <div className="font-semibold">{dayLabel(g.day, trip.startDate)}{g.travelMin > 0 && <span className="footnote font-normal"> · {formatDuration(g.travelMin * 60)} on the road</span>}</div>
                <ol className="mt-1 space-y-1">
                  {g.names.map((n, i) => (
                    <li key={i} className="flex gap-2 text-[0.9375rem]">
                      <span className="w-12 shrink-0 tabular-nums text-secondary">{n.arrive !== undefined ? fromMinutes(n.arrive) : ''}</span>
                      <span className="min-w-0 flex-1">{n.name}{n.issue && <span className="text-danger"> ⚠ {issueText(n.issue)}</span>}</span>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
            <button className="btn btn-block" onClick={() => { onApply(result.moves); onClose() }}>Apply this plan</button>
            <p className="footnote">Nothing changes until you tap Apply. Travel uses walking for short hops and a taxi or car (plus about 5 minutes to get one) for longer ones, on real roads from OpenStreetMap, plus the time you spend at each place.</p>
          </div>
        )}
      </div>
    </Sheet>
  )
}
