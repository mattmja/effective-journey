import { useEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import type { Place } from '../types'
import { dayColor } from '../lib/days'

interface Props {
  places: Place[]
  visibleDay: number | 'all'
  selectedId: string | null
  onSelect: (id: string) => void
  active: boolean // map tab is visible (needed to resize on mobile)
}

// OpenFreeMap: free vector tiles built from OpenStreetMap, no API key, no account.
const STYLE = 'https://tiles.openfreemap.org/styles/liberty'

export default function MapView({ places, visibleDay, selectedId, onSelect, active }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const markers = useRef<maplibregl.Marker[]>([])
  const [ready, setReady] = useState(false)
  const lastFitKey = useRef('')

  useEffect(() => {
    const m = new maplibregl.Map({ container: el.current!, style: STYLE, center: [110.37, -7.8], zoom: 4 })
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    m.addControl(new maplibregl.GeolocateControl({ trackUserLocation: false }), 'top-right')
    m.on('load', () => {
      m.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addLayer({
        id: 'routes',
        type: 'line',
        source: 'routes',
        paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-opacity': 0.7, 'line-dasharray': [2, 1.5] },
      })
      setReady(true)
    })
    map.current = m
    return () => m.remove()
  }, [])

  useEffect(() => {
    if (active) map.current?.resize()
  }, [active])

  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    {
      markers.current.forEach((x) => x.remove())
      markers.current = []
      const shown = places.filter((p) => visibleDay === 'all' || p.day === visibleDay)
      const byDay = new Map<number | null, Place[]>()
      for (const p of [...shown].sort((a, b) => a.position - b.position)) byDay.set(p.day, [...(byDay.get(p.day) ?? []), p])

      const features: { type: 'Feature'; properties: { color: string }; geometry: { type: 'LineString'; coordinates: number[][] } }[] = []
      for (const [day, list] of byDay) {
        list.forEach((p, i) => {
          const node = document.createElement('div')
          node.className = 'pin' + (p.id === selectedId ? ' selected' : '')
          node.style.background = dayColor(day)
          node.textContent = day === null ? '•' : String(i + 1)
          node.title = p.name
          node.onclick = (e) => (e.stopPropagation(), onSelect(p.id))
          markers.current.push(new maplibregl.Marker({ element: node }).setLngLat([p.lng, p.lat]).addTo(m))
        })
        if (day !== null && list.length > 1) {
          features.push({
            type: 'Feature',
            properties: { color: dayColor(day) },
            geometry: { type: 'LineString', coordinates: list.map((p) => [p.lng, p.lat]) },
          })
        }
      }
      ;(m.getSource('routes') as maplibregl.GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features })

      // Re-fit only when the visible set changes, not on every poll
      const key = `${visibleDay}|${shown.map((p) => p.id).sort().join(',')}`
      if (key !== lastFitKey.current && shown.length) {
        lastFitKey.current = key
        const b = new maplibregl.LngLatBounds()
        shown.forEach((p) => b.extend([p.lng, p.lat]))
        m.fitBounds(b, { padding: 60, maxZoom: 15, duration: 600 })
      }
    }
  }, [places, visibleDay, selectedId, onSelect, ready])

  useEffect(() => {
    const p = places.find((x) => x.id === selectedId)
    if (p && map.current) map.current.easeTo({ center: [p.lng, p.lat], duration: 400 })
  }, [selectedId]) // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={el} className="h-full w-full" />
}
