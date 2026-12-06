import { useEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// MapLibre 6 runs tile parsing in a module worker; bundle it ourselves so it also loads from our own domain (and offline)
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { Place } from '../types'
import { dayColor } from '../lib/days'
import { MAX_TILES, STYLE_URL, clearOfflineMaps, downloadArea, pickMaxZoom, storageEstimate, tilesFor } from '../lib/offlineMaps'
import { Icon, Sheet, useToast } from './ui'

maplibregl.setWorkerUrl(workerUrl)

interface Props {
  places: Place[]
  visibleDay: number | 'all'
  setVisibleDay: (d: number | 'all') => void
  days: number
  selectedId: string | null
  onSelect: (id: string) => void
  active: boolean // map tab visible (needed to resize on mobile)
}

function OfflineSheet({ map, onClose }: { map: maplibregl.Map; onClose: () => void }) {
  const toast = useToast()
  const b = map.getBounds()
  const bounds = { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() }
  const minZ = Math.max(0, Math.min(10, Math.round(map.getZoom()) - 4))
  const maxZ = pickMaxZoom(bounds, minZ)
  const count = tilesFor(bounds, minZ, maxZ).length
  const [progress, setProgress] = useState<[number, number] | null>(null)
  const [usage, setUsage] = useState<string>('')
  const [ctl, setCtl] = useState<AbortController | null>(null)
  const refresh = () => storageEstimate().then((e) => e && setUsage(`${e.usedMB} MB used of ${Math.round(e.quotaMB / 1024)} GB available on this device`))
  useEffect(() => { refresh() }, [])

  async function start() {
    const c = new AbortController()
    setCtl(c)
    setProgress([0, count])
    try {
      await downloadArea(bounds, minZ, maxZ, (d, t) => setProgress([d, t]), c.signal)
      toast('Map area saved for offline use')
      onClose()
    } catch (e) {
      if (!c.signal.aborted) toast((e as Error).message || 'Download failed')
      setProgress(null)
    } finally {
      setCtl(null)
      refresh()
    }
  }

  return (
    <Sheet title="Offline map" onClose={() => { ctl?.abort(); onClose() }}>
      <div className="space-y-4 p-4">
        <div className="card space-y-2 p-4">
          <p>Save the area currently on screen so the map works without signal (for example in China without a VPN).</p>
          <p className="footnote">Zoom in on the city first. This view will save zoom levels {minZ}–{maxZ}: about {count.toLocaleString()} tiles{count >= MAX_TILES ? ' (the maximum)' : ''}, roughly {Math.max(1, Math.round((count * 22) / 1024))} MB.</p>
          {progress ? (
            <div>
              <progress className="w-full" max={progress[1]} value={progress[0]} aria-label="Download progress" />
              <p className="footnote" role="status">{progress[0]} of {progress[1]}</p>
              <button className="btn-tint btn-block mt-2" onClick={() => ctl?.abort()}>Stop</button>
            </div>
          ) : (
            <button className="btn btn-block" onClick={start}><Icon.download /> Save this area</button>
          )}
        </div>
        <div className="card p-4">
          <p className="footnote">{usage || 'Storage usage unavailable'}</p>
          <button className="btn-danger mt-1" onClick={async () => { await clearOfflineMaps(); toast('Offline maps removed'); refresh() }}>Remove all saved map areas</button>
        </div>
      </div>
    </Sheet>
  )
}

export default function MapView({ places, visibleDay, setVisibleDay, days, selectedId, onSelect, active }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const markers = useRef<maplibregl.Marker[]>([])
  const [ready, setReady] = useState(false)
  const [offlineOpen, setOfflineOpen] = useState(false)
  const lastFitKey = useRef('')

  useEffect(() => {
    // localIdeographFontFamily draws Chinese/Japanese/Korean labels with the device's own fonts:
    // no giant glyph downloads, which also makes them work offline.
    const m = new maplibregl.Map({ container: el.current!, style: STYLE_URL, center: [110.37, -7.8], zoom: 4, localIdeographFontFamily: '"PingFang SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif', attributionControl: { compact: true } })
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    m.addControl(new maplibregl.GeolocateControl({ trackUserLocation: false }), 'top-right')
    m.on('load', () => {
      m.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addLayer({ id: 'routes', type: 'line', source: 'routes', paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-opacity': 0.75, 'line-dasharray': [2, 1.5] } })
      setReady(true)
    })
    map.current = m
    return () => m.remove()
  }, [])

  useEffect(() => { if (active) map.current?.resize() }, [active])

  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    markers.current.forEach((x) => x.remove())
    markers.current = []
    const shown = places.filter((p) => visibleDay === 'all' || p.day === visibleDay)
    const byDay = new Map<number | null, Place[]>()
    for (const p of [...shown].sort((a, b) => a.position - b.position)) byDay.set(p.day, [...(byDay.get(p.day) ?? []), p])
    const features: { type: 'Feature'; properties: { color: string }; geometry: { type: 'LineString'; coordinates: number[][] } }[] = []
    for (const [day, list] of byDay) {
      list.forEach((p, i) => {
        const node = document.createElement('button')
        node.className = 'pin' + (p.id === selectedId ? ' selected' : '')
        node.style.background = dayColor(day)
        node.textContent = day === null ? '•' : String(i + 1)
        node.setAttribute('aria-label', `${p.name}${day ? `, day ${day} stop ${i + 1}` : ', idea'}`)
        node.onclick = (e) => (e.stopPropagation(), onSelect(p.id))
        markers.current.push(new maplibregl.Marker({ element: node }).setLngLat([p.lng, p.lat]).addTo(m))
      })
      if (day !== null && list.length > 1) features.push({ type: 'Feature', properties: { color: dayColor(day) }, geometry: { type: 'LineString', coordinates: list.map((p) => [p.lng, p.lat]) } })
    }
    ;(m.getSource('routes') as maplibregl.GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features })
    const key = `${visibleDay}|${shown.map((p) => p.id).sort().join(',')}`
    if (key !== lastFitKey.current && shown.length) {
      lastFitKey.current = key
      const b = new maplibregl.LngLatBounds()
      shown.forEach((p) => b.extend([p.lng, p.lat]))
      m.fitBounds(b, { padding: 70, maxZoom: 15, duration: 600 })
    }
  }, [places, visibleDay, selectedId, onSelect, ready])

  useEffect(() => {
    const p = places.find((x) => x.id === selectedId)
    if (p && map.current) map.current.easeTo({ center: [p.lng, p.lat], duration: 400 })
  }, [selectedId]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="relative h-full w-full">
      <div ref={el} className="h-full w-full" />
      <div className="absolute inset-x-0 top-0 flex gap-2 overflow-x-auto p-2" role="group" aria-label="Show on map">
        {(['all', ...Array.from({ length: days }, (_, i) => i + 1)] as (number | 'all')[]).map((d) => (
          <button key={d} className="chip shrink-0 shadow" aria-pressed={visibleDay === d} style={visibleDay === d && d !== 'all' ? { background: dayColor(d) } : undefined} onClick={() => setVisibleDay(d)}>
            {d === 'all' ? 'All' : `Day ${d}`}
          </button>
        ))}
      </div>
      <button className="btn-tint absolute bottom-3 left-3 !bg-surface shadow" onClick={() => setOfflineOpen(true)}><Icon.download /> Offline</button>
      {offlineOpen && map.current && <OfflineSheet map={map.current} onClose={() => setOfflineOpen(false)} />}
    </div>
  )
}
