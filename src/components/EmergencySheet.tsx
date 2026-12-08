import { useEffect, useState } from 'react'
import { api } from '../api'
import { dayBase } from '../lib/days'
import { tripCountries } from '../lib/emergency'
import { takeMeHerePhrase } from '../lib/geo'
import type { Place, Reservation, TripMeta } from '../types'
import { Sheet } from './ui'

const NOTES_KEY = 'emergency.notes' // on this device only: never sent to the server

/** Local-language name, remembered on the device so it still shows offline. */
function useLocalName(p: Place) {
  const key = `ln.${p.lat.toFixed(5)},${p.lng.toFixed(5)}`
  const [name, setName] = useState<string | null>(() => localStorage.getItem(key))
  useEffect(() => {
    if (name !== null) return
    api.localName(p.lat, p.lng).then((r) => { setName(r.name); try { localStorage.setItem(key, r.name) } catch { /* quota */ } }).catch(() => {})
  }, [key, name, p.lat, p.lng])
  return name
}

function HotelCard({ p }: { p: Place }) {
  const local = useLocalName(p)
  const phrase = takeMeHerePhrase(p.lat, p.lng)
  return (
    <div className="p-3">
      <div className="font-semibold">🏨 {p.name}</div>
      {local && local !== p.name && <div lang="zh" className="text-2xl font-bold">{local}</div>}
      {p.address && <div className="text-secondary">{p.address}</div>}
      {phrase.language !== 'English' && <div className="footnote mt-1">Show this: <span lang={phrase.language === 'Chinese' ? 'zh' : 'id'} className="font-semibold">{phrase.text}</span></div>}
    </div>
  )
}

/** Emergency numbers for the trip's countries, where you stay, and private notes. Works offline. */
export default function EmergencySheet({ trip, places, reservations, onClose }: { trip: TripMeta; places: Place[]; reservations: Reservation[]; onClose: () => void }) {
  const [notes, setNotes] = useState(() => localStorage.getItem(NOTES_KEY) ?? '')
  const countries = tripCountries(places)
  const hotelIds = [...new Set(Array.from({ length: trip.days }, (_, i) => dayBase(trip.dayMeta, i + 1)).filter(Boolean) as string[])]
  const hotels = hotelIds.map((id) => places.find((p) => p.id === id)).filter(Boolean) as Place[]
  const hotelBookings = reservations.filter((r) => r.kind === 'hotel' && r.title)
  const save = (v: string) => { setNotes(v); try { localStorage.setItem(NOTES_KEY, v) } catch { /* quota */ } }

  return (
    <Sheet title="Emergency" onClose={onClose} left={<button className="btn-plain" onClick={onClose}>Close</button>}>
      <div className="space-y-2 p-4">
        <h3 className="section-title">Emergency numbers</h3>
        {countries.length === 0 && <p className="card p-3">Add places to see local numbers. <b>112</b> works from most mobile phones worldwide.</p>}
        {countries.map((c) => (
          <div key={c.code} className="card overflow-hidden">
            <div className="px-4 pt-3 font-semibold">{c.name}</div>
            <ul className="list">
              {c.numbers.map((n) => (
                <li key={n.number + n.label}>
                  <a href={`tel:${n.number}`} className="row-btn flex items-center px-4 py-2" aria-label={`Call ${n.label}, ${n.number}`}>
                    <span className="flex-1">{n.label}</span>
                    <span className="text-xl font-bold tabular-nums text-tint">{n.number}</span>
                  </a>
                </li>
              ))}
            </ul>
            {c.tip && <p className="footnote px-4 pb-3">{c.tip}</p>}
          </div>
        ))}
        {countries.length > 0 && <p className="footnote px-2">Detected from where your places are. Check before you travel; 112 also works from most mobile phones.</p>}

        <h3 className="section-title">Where you're staying</h3>
        {hotels.length === 0 && hotelBookings.length === 0 && <p className="card p-3 text-secondary">Set where you stay on each day in the itinerary (🏨), or add a hotel booking.</p>}
        {(hotels.length > 0 || hotelBookings.length > 0) && (
          <div className="card list overflow-hidden">
            {hotels.map((p) => <HotelCard key={p.id} p={p} />)}
            {hotelBookings.map((r) => (
              <div key={r.id} className="p-3">
                <div className="font-semibold">🛏️ {r.title}</div>
                {r.address && <div className="text-secondary">{r.address}</div>}
                {r.confirmation && <div className="footnote">Booking ref {r.confirmation}</div>}
              </div>
            ))}
          </div>
        )}

        <h3 className="section-title">My notes</h3>
        <div className="card p-3">
          <label className="field-label" htmlFor="em-notes">Passport, insurance, blood type, embassy, allergies</label>
          <textarea id="em-notes" className="input" rows={5} value={notes} onChange={(e) => save(e.target.value)} placeholder={'Insurance: … policy no. … phone …\nEmbassy: …\nAllergies: …'} aria-describedby="em-help" />
          <p id="em-help" className="footnote mt-2 px-1">Saved only on this device, not shared with the trip.</p>
        </div>
      </div>
    </Sheet>
  )
}
