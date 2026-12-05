import { useEffect, useState } from 'react'
import { api } from '../api'
import { isShortLink, isUrl, parseCoordinates, parseMapUrl, unwrapConsent } from '../lib/links'
import type { SearchResult } from '../types'

interface Props {
  days: number
  defaultDay: number | null
  near?: { lat: number; lng: number }
  offline: boolean
  onAdd: (p: SearchResult, day: number | null) => void
}

export default function AddPlace({ days, defaultDay, near, offline, onAdd }: Props) {
  const [q, setQ] = useState('')
  const [day, setDay] = useState<number | null>(defaultDay)
  const [results, setResults] = useState<SearchResult[]>([])
  const [status, setStatus] = useState('')
  const [pending, setPending] = useState<SearchResult | null>(null)

  useEffect(() => setDay(defaultDay), [defaultDay])

  useEffect(() => {
    setStatus('')
    const text = q.trim()
    if (offline || text.length < 3 || isUrl(text) || parseCoordinates(text)) return setResults([])
    const t = setTimeout(() => {
      api.search(text, near)
        .then((r) => {
          setResults(r.results)
          if (!r.results.length) setStatus('No matches. Try another spelling, or paste a map link or coordinates.')
        })
        .catch((e: Error) => setStatus(e.message))
    }, 400)
    return () => clearTimeout(t)
  }, [q, near?.lat, near?.lng, offline]) // eslint-disable-line react-hooks/exhaustive-deps

  async function useLinkOrCoords() {
    const text = q.trim()
    const coords = parseCoordinates(text)
    if (coords) return setPending({ name: 'Pinned location', address: `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`, ...coords })
    if (!isUrl(text)) return
    setStatus('Reading link…')
    try {
      const url = isShortLink(text) ? unwrapConsent((await api.resolve(text)).finalUrl) : text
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

  const linkLike = isUrl(q) || !!parseCoordinates(q)
  return (
    <div className="card space-y-2 p-3">
      <div className="flex gap-2">
        <label htmlFor="addq" className="sr-only">Search for a place, or paste a map link or coordinates</label>
        <input
          id="addq" type="search" enterKeyHint="search" autoComplete="off" autoCapitalize="off"
          className="input min-w-0 flex-1"
          placeholder={offline ? 'Paste coordinates (search needs a connection)' : 'Search a place, or paste a link'}
          value={q}
          onChange={(e) => { setQ(e.target.value); setPending(null) }}
          onKeyDown={(e) => e.key === 'Enter' && useLinkOrCoords()}
        />
        <label htmlFor="addday" className="sr-only">Add to</label>
        <select id="addday" className="input !w-28" value={day ?? ''} onChange={(e) => setDay(e.target.value ? Number(e.target.value) : null)}>
          <option value="">Ideas</option>
          {Array.from({ length: days }, (_, i) => <option key={i} value={i + 1}>Day {i + 1}</option>)}
        </select>
      </div>
      {linkLike && !pending && <button className="btn-tint btn-block" onClick={useLinkOrCoords}>Use this {isUrl(q) ? 'link' : 'location'}</button>}
      {status && <p role="status" className="footnote px-1">{status}</p>}
      {pending && (
        <div className="space-y-2 rounded-xl bg-fill p-3">
          <label htmlFor="pendname" className="field-label">Name</label>
          <input id="pendname" className="input !bg-surface" value={pending.name} onChange={(e) => setPending({ ...pending, name: e.target.value })} />
          <p className="footnote">{pending.address}</p>
          <button className="btn btn-block" onClick={() => commit(pending)}>Add to {day ? `Day ${day}` : 'Ideas'}</button>
        </div>
      )}
      {results.length > 0 && (
        <ul className="list max-h-72 overflow-auto rounded-xl bg-fill" aria-label="Search results">
          {results.map((r, i) => (
            <li key={i}>
              <button className="row-btn px-3 py-2" onClick={() => commit(r)}>
                <div className="font-medium">{r.name}</div>
                <div className="footnote truncate">{r.address}</div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
