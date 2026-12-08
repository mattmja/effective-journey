import { useEffect, useState } from 'react'
import { api } from '../api'
import { openInMapsLink } from '../lib/geo'
import { formatDistance } from '../lib/route'
import type { NearbyResult, Place, SearchResult } from '../types'
import { Icon, Sheet, Spinner, useToast } from './ui'

const KINDS = [
  { id: 'food', label: '🍜 Food' },
  { id: 'cafe', label: '☕ Café' },
  { id: 'shop', label: '🏪 Shop' },
  { id: 'atm', label: '🏧 ATM' },
  { id: 'toilet', label: '🚻 Toilet' },
  { id: 'health', label: '💊 Pharmacy' },
]

/** What's around a place, from OpenStreetMap (works in China too). Add results to Ideas. */
export default function NearbySheet({ place, canEdit, existing, onAdd, onClose }: { place: Place; canEdit: boolean; existing: Set<string>; onAdd: (r: SearchResult) => void; onClose: () => void }) {
  const toast = useToast()
  const [kind, setKind] = useState('food')
  const [results, setResults] = useState<NearbyResult[] | null>(null)
  const [err, setErr] = useState('')
  const [added, setAdded] = useState<Set<string>>(new Set())

  useEffect(() => {
    let dead = false
    setResults(null)
    setErr('')
    api.nearby(place.lat, place.lng, kind).then((r) => !dead && setResults(r.results)).catch((e) => !dead && setErr((e as Error).message))
    return () => { dead = true }
  }, [place.lat, place.lng, kind])

  return (
    <Sheet title={`Near ${place.name}`} onClose={onClose} left={<button className="btn-plain" onClick={onClose}>Close</button>}>
      <div className="space-y-3 p-4">
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="What to look for">
          {KINDS.map((k) => <button key={k.id} className="chip shrink-0" aria-pressed={kind === k.id} onClick={() => setKind(k.id)}>{k.label}</button>)}
        </div>
        {err && <p role="alert" className="text-danger">{err}</p>}
        {!results && !err && <p className="text-secondary"><Spinner /> Looking around…</p>}
        {results && results.length === 0 && <p className="card p-4 text-center text-secondary">Nothing found within about 900 m on OpenStreetMap.</p>}
        {results && results.length > 0 && (
          <ul className="card list overflow-hidden" aria-live="polite">
            {results.map((r) => {
              const isIn = existing.has(r.osm) || added.has(r.osm)
              const link = openInMapsLink({ name: r.name, address: r.address, lat: r.lat, lng: r.lng })
              return (
                <li key={r.osm} className="flex items-center gap-2 py-2 pl-4 pr-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{r.name}</span>
                    {r.local && <span lang="zh" className="block truncate text-[0.9375rem]">{r.local}</span>}
                    <span className="footnote block truncate">{formatDistance(r.dist)} away{r.detail ? ` · ${r.detail}` : ''}</span>
                  </span>
                  <a className="btn-plain" href={link.url} target="_blank" rel="noreferrer" aria-label={`${r.name}: ${link.label}`}><Icon.external /></a>
                  {canEdit && (
                    <button className="btn-tint" disabled={isIn} aria-label={isIn ? `${r.name} is in the trip` : `Add ${r.name} to Ideas`}
                      onClick={() => { onAdd({ name: r.name, address: r.address, lat: r.lat, lng: r.lng, osm: r.osm }); setAdded((s) => new Set(s).add(r.osm)); toast(`Added "${r.name}" to Ideas`) }}>
                      {isIn ? <Icon.check /> : <Icon.plus />}
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
        <p className="footnote">From OpenStreetMap, within about 900 m. Opening hours are filled in when available.</p>
      </div>
    </Sheet>
  )
}
