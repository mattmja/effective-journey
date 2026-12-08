import { useEffect, useState } from 'react'
import type { Place, SearchResult } from '../types'
import NearbySheet from './NearbySheet'
import { api } from '../api'
import { directionsLink, googleMapsLink, openInMapsLink, takeMeHerePhrase } from '../lib/geo'
import { parseHours, summarizeDay, weekdayIndex } from '../lib/hours'
import { dayLabel } from '../lib/days'
import { Icon, Sheet } from './ui'

function DriverCard({ place, onClose }: { place: Place; onClose: () => void }) {
  const [local, setLocal] = useState<string | null>(null)
  const phrase = takeMeHerePhrase(place.lat, place.lng)
  useEffect(() => {
    api.localName(place.lat, place.lng).then((r) => setLocal(r.name || '')).catch(() => setLocal(''))
  }, [place.lat, place.lng])
  const link = openInMapsLink(place)
  return (
    <Sheet title="Show to driver" onClose={onClose} left={<button className="btn-plain" onClick={onClose}>Close</button>}>
      <div className="space-y-4 p-6 text-center">
        <p className="text-sm text-secondary">{phrase.language === 'English' ? 'Please take me here' : `${phrase.language}: please take me here`}</p>
        <p lang={phrase.language === 'Chinese' ? 'zh' : phrase.language === 'Indonesian' ? 'id' : 'en'} className="text-3xl font-bold leading-snug">{phrase.text}</p>
        <p lang="zh" className="break-words text-4xl font-bold leading-snug" aria-live="polite">{local === null ? '…' : local || place.name}</p>
        {place.address && <p className="text-secondary">{place.address}</p>}
        <a href={link.url} target="_blank" rel="noreferrer" className="btn-tint"><Icon.external /> {link.label}</a>
      </div>
    </Sheet>
  )
}

interface Props {
  place: Place
  days: number
  startDate: string | null
  canEdit: boolean
  onSave: (patch: Partial<Pick<Place, 'name' | 'notes' | 'time' | 'duration' | 'hours'>>) => void
  onMove: (day: number | null) => void
  onRemove: () => void
  onClose: () => void
  onAddNearby: (r: SearchResult) => void
  existingOsm: Set<string>
}

export default function PlaceSheet({ place, days, startDate, canEdit, onSave, onMove, onRemove, onClose, onAddNearby, existingOsm }: Props) {
  const [nearby, setNearby] = useState(false)
  const [name, setName] = useState(place.name)
  const [time, setTime] = useState(place.time ?? '')
  const [duration, setDuration] = useState(place.duration)
  const [hours, setHours] = useState(place.hours ?? '')
  const [notes, setNotes] = useState(place.notes)
  const link = openInMapsLink(place)
  const google = googleMapsLink(place)
  const walk = directionsLink(place, 'walk')
  const drive = directionsLink(place, 'ride')
  const [driver, setDriver] = useState(false)

  const parsed = parseHours(hours)
  const dayIdx = place.day && startDate ? (weekdayIndex(startDate) + place.day - 1) % 7 : null
  const todayHours = parsed && dayIdx !== null ? summarizeDay(parsed, dayIdx) : null

  function done() {
    const patch: Partial<Pick<Place, 'name' | 'notes' | 'time' | 'duration' | 'hours'>> = {}
    if (name.trim() && name.trim() !== place.name) patch.name = name.trim()
    if ((time || null) !== place.time) patch.time = time || null
    if (duration !== place.duration) patch.duration = duration
    if ((hours.trim() || null) !== place.hours) patch.hours = hours.trim() || null
    if (notes !== place.notes) patch.notes = notes
    if (Object.keys(patch).length) onSave(patch)
    onClose()
  }

  return (
    <>
    <Sheet title="Place" onClose={onClose} left={<button className="btn-plain" onClick={onClose}>{canEdit ? 'Cancel' : 'Close'}</button>} right={canEdit ? <button className="btn-plain font-semibold" onClick={done}>Done</button> : undefined}>
      <div className="space-y-4 p-4">
        <div className="card p-3">
          <label className="field-label" htmlFor="pname">Name</label>
          <input id="pname" className="input" value={name} onChange={(e) => setName(e.target.value)} disabled={!canEdit} />
          {place.address && <p className="footnote mt-2 px-1">{place.address}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <a href={link.url} target="_blank" rel="noreferrer" className="btn-tint"><Icon.external /> {link.label}</a>
            {link.label !== google.label && <a href={google.url} target="_blank" rel="noreferrer" className="btn-tint">Google Maps</a>}
            <a href={drive.url} target="_blank" rel="noreferrer" className="btn-tint">{walk.label.includes('Amap') ? 'Directions (Amap)' : 'Directions'}</a>
            <button className="btn-tint" onClick={() => setDriver(true)}>Show to driver</button>
            <button className="btn-tint" onClick={() => setNearby(true)}>Nearby</button>
          </div>
        </div>

        <div className="card list">
          <div className="flex items-center gap-3 p-3">
            <label htmlFor="ptime" className="flex-1">
              <span className="block">Fixed arrival time</span>
              <span className="footnote">Pins this stop in the schedule</span>
            </label>
            <input id="ptime" type="time" className="input !w-32" value={time} onChange={(e) => setTime(e.target.value)} disabled={!canEdit} />
            {time && canEdit && <button className="btn-plain" onClick={() => setTime('')} aria-label="Clear time">Clear</button>}
          </div>
          <div className="flex items-center gap-3 p-3">
            <span className="flex-1" id="dur-label">Time spent here</span>
            <div className="flex items-center gap-1" role="group" aria-labelledby="dur-label">
              <button className="btn-tint" disabled={!canEdit || duration <= 15} onClick={() => setDuration(Math.max(15, duration - 15))} aria-label="15 minutes less">−</button>
              <span className="w-20 text-center tabular-nums" aria-live="polite">{duration >= 60 ? `${Math.floor(duration / 60)} h${duration % 60 ? ` ${duration % 60}` : ''}` : `${duration} min`}</span>
              <button className="btn-tint" disabled={!canEdit} onClick={() => setDuration(Math.min(720, duration + 15))} aria-label="15 minutes more">+</button>
            </div>
          </div>
        </div>

        <div className="card p-3">
          <label className="field-label" htmlFor="phours">Opening hours</label>
          <input id="phours" className="input" placeholder="Mo-Su 09:00-17:00; Tu off" value={hours} onChange={(e) => setHours(e.target.value)} disabled={!canEdit} aria-describedby="hours-help" />
          <p id="hours-help" className="footnote mt-2 px-1">
            {!hours.trim() ? 'Unknown. Add them so the planner can avoid closed times.' : parsed ? (todayHours ? `On ${dayLabel(place.day!, startDate)}: ${todayHours}` : 'Understood ✓') : "Couldn't understand this format. Use e.g. Mo-Sa 09:00-17:00; Su off"}
          </p>
        </div>

        <div className="card p-3">
          <label className="field-label" htmlFor="pnotes">Notes</label>
          <textarea id="pnotes" className="input" rows={3} placeholder="Tickets, tips, what to order…" value={notes} onChange={(e) => setNotes(e.target.value)} disabled={!canEdit} />
        </div>

        {canEdit && (
          <div className="card p-3">
            <label className="field-label" htmlFor="pmove">Move to</label>
            <select id="pmove" className="input" value={place.day ?? ''} onChange={(e) => { onMove(e.target.value ? Number(e.target.value) : null); onClose() }}>
              <option value="">Ideas (not scheduled)</option>
              {Array.from({ length: days }, (_, i) => <option key={i} value={i + 1}>{dayLabel(i + 1, startDate)}</option>)}
            </select>
          </div>
        )}
        {canEdit && <button className="btn-danger btn-block" onClick={() => { if (confirm(`Remove "${place.name}"?`)) { onRemove(); onClose() } }}>Remove place</button>}
      </div>
    </Sheet>
    {driver && <DriverCard place={place} onClose={() => setDriver(false)} />}
    {nearby && <NearbySheet place={place} canEdit={canEdit} existing={existingOsm} onAdd={onAddNearby} onClose={() => setNearby(false)} />}
    </>
  )
}
