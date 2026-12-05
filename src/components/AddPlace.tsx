import { useEffect, useState } from 'react'
import { api } from '../api'
import { isShortLink, isUrl, parseCoordinates, parseMapUrl, unwrapConsent } from '../lib/links'
import type { SearchResult } from '../types'

interface Props {
  days: number
  defaultDay: number | null
  near?: { lat: number; lng: number }
  onAdd: (p: SearchResult, day: number | null) => void
}

export default function AddPlace({ days, defaultDay, near, onAdd }: Props) {
  const [q, setQ] = useState('')
  const [day, setDay] = useState<number | null>(defaultDay)
  const [results, setResults] = useState<SearchResult[]>([])
  const [status, setStatus] = useState('')
  const [pending, setPending] = useState<SearchResult | null>(null)

  useEffect(() => setDay(defaultDay), [defaultDay])

  // Debounced search-as-you-type (only for plain text, not links or coordinates)
  useEffect(() => {
    setStatus('')
    const text = q.trim()
    if (text.length < 3 || isUrl(text) || parseCoordinates(text)) return setResults([])
    const t = setTimeout(() => {
      api
        .search(text, near)
        .then((r) => {
          setResults(r.results)
          if (!r.results.length) setStatus('No matches. Try a different spelling, or paste a map link / coordinates.')
        })
        .catch((e: Error) => setStatus(e.message))
    }, 400)
    return () => clearTimeout(t)
  }, [q, near?.lat, near?.lng])

  async function submitLinkOrCoords() {
    const text = q.trim()
    const coords = parseCoordinates(text)
    if (coords) return setPending({ name: 'Pinned location', address: `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`, ...coords })
    if (!isUrl(text)) return
    setStatus('Reading link…')
    let url = text
    try {
      if (isShortLink(text)) url = unwrapConsent((await api.resolve(text)).finalUrl)
      const p = parseMapUrl(url)
      if (!p) return setStatus("Couldn't find a location in that link. Paste coordinates like “-7.79, 110.36” instead.")
      setStatus('')
      setPending({ name: p.name || 'Pinned location', address: `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`, lat: p.lat, lng: p.lng })
    } catch (e) {
      setStatus((e as Error).message)
    }
  }

  function commit(r: SearchResult) {
    onAdd(r, day)
    setQ('')
    setResults([])
    setPending(null)
    setStatus('')
  }

  return (
    <div className="space-y-2 rounded-xl bg-white p-3 shadow-sm">
      <div className="flex gap-2">
        <input
          className="min-w-0 flex-1 rounded border border-slate-300 p-2"
          placeholder="Search a place, or paste a map link / coordinates"
          value={q}
          onChange={(e) => (setQ(e.target.value), setPending(null))}
          onKeyDown={(e) => e.key === 'Enter' && submitLinkOrCoords()}
        />
        <select className="rounded border border-slate-300 p-2" value={day ?? ''} onChange={(e) => setDay(e.target.value ? Number(e.target.value) : null)}>
          <option value="">Ideas</option>
          {Array.from({ length: days }, (_, i) => (
            <option key={i} value={i + 1}>
              Day {i + 1}
            </option>
          ))}
        </select>
      </div>
      {(isUrl(q) || parseCoordinates(q)) && !pending && (
        <button className="rounded bg-teal-600 px-3 py-1 text-sm text-white" onClick={submitLinkOrCoords}>
          Use this {isUrl(q) ? 'link' : 'location'}
        </button>
      )}
      {status && <p className="text-sm text-slate-500">{status}</p>}
      {pending && (
        <div className="space-y-2 rounded border border-teal-300 bg-teal-50 p-2">
          <input className="w-full rounded border border-slate-300 p-1" value={pending.name} onChange={(e) => setPending({ ...pending, name: e.target.value })} />
          <p className="text-xs text-slate-500">{pending.address}</p>
          <button className="rounded bg-teal-600 px-3 py-1 text-sm text-white" onClick={() => commit(pending)}>
            Add to {day ? `Day ${day}` : 'Ideas'}
          </button>
        </div>
      )}
      {results.length > 0 && (
        <ul className="max-h-64 divide-y overflow-auto rounded border">
          {results.map((r, i) => (
            <li key={i}>
              <button className="w-full p-2 text-left hover:bg-slate-50" onClick={() => commit(r)}>
                <div className="font-medium">{r.name}</div>
                <div className="truncate text-xs text-slate-500">{r.address}</div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
