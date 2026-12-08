import { useEffect, useState } from 'react'
import { api, savedTrips } from '../api'
import { navigate } from '../App'
import type { ChecklistItem, Expense, Payment, Place, Reservation, Traveler, TripMeta } from '../types'
import { buildIcs, itineraryText, printHtml } from '../lib/exporters'
import { download, fileSafe, shareText } from '../lib/share'
import EmergencySheet from './EmergencySheet'
import { Icon, Sheet, useToast } from './ui'

interface Props {
  token: string
  trip: TripMeta
  places: Place[]
  travelers: Traveler[]
  expenses: Expense[]
  payments: Payment[]
  reservations: Reservation[]
  checklist: ChecklistItem[]
  act: (request: () => Promise<unknown>) => Promise<void>
  onClose: () => void
  onOpenActivity: () => void
}

export default function TripMenu({ token, trip, places, travelers, expenses, payments, reservations, checklist, act, onClose, onOpenActivity }: Props) {
  const [emergency, setEmergency] = useState(false)
  const toast = useToast()
  const [viewToken, setViewToken] = useState<string | null>(null)
  const [title, setTitle] = useState(trip.title)
  const [startDate, setStartDate] = useState(trip.startDate ?? '')
  const [days, setDays] = useState(String(trip.days))
  const canEdit = trip.canEdit

  useEffect(() => {
    if (canEdit) api.getShare(token).then((r) => setViewToken(r.viewToken)).catch(() => {})
  }, [token, canEdit])

  async function share(path: string, what: string) {
    const url = location.origin + path
    try {
      if (navigator.share) await navigator.share({ title: trip.title, text: `${trip.title} (${what})`, url })
      else {
        await navigator.clipboard.writeText(url)
        toast('Link copied')
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast("Couldn't share, copy the address bar instead")
    }
  }

  function save() {
    const d = Math.min(60, Math.max(1, Number(days) || trip.days))
    if (d < trip.days && !confirm('Places on the removed days will move back to Ideas. Continue?')) return
    act(() => api.updateTrip(token, { title: title.trim() || trip.title, startDate: startDate || null, days: d }))
    onClose()
  }

  async function shareItinerary() {
    const r = await shareText(trip.title, itineraryText(trip, places, reservations))
    if (r === 'copied') toast('Itinerary copied')
    if (r === 'failed') toast("Couldn't share the itinerary")
  }
  function exportIcs() {
    const ics = buildIcs(trip, places, reservations)
    if (!ics) return toast('Set a start date first (Trip details)')
    download(`${fileSafe(trip.title)}.ics`, 'text/calendar', ics)
  }
  function printPdf() {
    const w = window.open('', '_blank')
    if (!w) return toast('Allow pop-ups to print')
    w.document.write(printHtml(trip, places, reservations))
    w.document.close()
    w.focus()
    setTimeout(() => w.print(), 300)
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), trip, places, travelers, expenses, payments, reservations, checklist }, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${trip.title.replace(/[^\w-]+/g, '_') || 'trip'}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }

  async function remove() {
    if (!confirm(`Delete "${trip.title}" for everyone? This cannot be undone.`)) return
    if (prompt('Type DELETE to confirm') !== 'DELETE') return
    try {
      await api.deleteTrip(token)
      savedTrips.remove(token)
      navigate('/')
    } catch (e) {
      toast((e as Error).message)
    }
  }

  return (
    <>
    <Sheet title="Trip" onClose={onClose} left={<button className="btn-plain" onClick={onClose}>Close</button>} right={canEdit ? <button className="btn-plain font-semibold" onClick={save}>Save</button> : undefined}>
      <div className="space-y-2 p-4">
        <h3 className="section-title">Share</h3>
        <div className="card list overflow-hidden">
          {canEdit && <button className="row-btn flex items-center gap-3 px-4 py-2" onClick={() => share(`/t/${token}`, 'edit link')}><Icon.share /><span><span className="block font-medium">Share edit link</span><span className="footnote">Anyone with it can change the trip</span></span></button>}
          {canEdit && viewToken && <button className="row-btn flex items-center gap-3 px-4 py-2" onClick={() => share(`/t/${viewToken}`, 'view-only link')}><Icon.share /><span><span className="block font-medium">Share view-only link</span><span className="footnote">For people who just need to look</span></span></button>}
          {!canEdit && <p className="px-4 py-3">You are using a view-only link.</p>}
        </div>

        <h3 className="section-title">Trip</h3>
        <div className="card list overflow-hidden">
          <button className="row-btn flex items-center gap-3 px-4 py-2" onClick={onOpenActivity}><span aria-hidden className="w-6 text-center text-xl">🕘</span><span><span className="block font-medium">Activity and versions</span><span className="footnote">Who changed what; go back to an earlier version</span></span></button>
          <button className="row-btn flex items-center gap-3 px-4 py-2" onClick={() => setEmergency(true)}><span aria-hidden className="w-6 text-center text-xl">🆘</span><span><span className="block font-medium">Emergency card</span><span className="footnote">Local numbers, your hotel, private notes. Works offline</span></span></button>
        </div>

        {canEdit && (
          <>
            <h3 className="section-title">Trip details</h3>
            <div className="card space-y-3 p-3">
              <div><label className="field-label" htmlFor="mt">Name</label><input id="mt" className="input" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} /></div>
              <div className="flex gap-3">
                <div className="flex-1"><label className="field-label" htmlFor="ms">Start date</label><input id="ms" type="date" className="input" value={startDate} onChange={(e) => setStartDate(e.target.value)} /></div>
                <div className="w-24"><label className="field-label" htmlFor="md">Days</label><input id="md" type="number" inputMode="numeric" min={1} max={60} className="input" value={days} onChange={(e) => setDays(e.target.value)} /></div>
              </div>
            </div>
          </>
        )}

        <h3 className="section-title">Export</h3>
        <div className="card list overflow-hidden">
          <button className="row-btn flex items-center gap-3 px-4 py-2" onClick={shareItinerary}><Icon.share /><span><span className="block font-medium">Share itinerary as text</span><span className="footnote">For WhatsApp, Telegram or notes</span></span></button>
          <button className="row-btn flex items-center gap-3 px-4 py-2" onClick={exportIcs}><Icon.download /><span><span className="block font-medium">Add to calendar (.ics)</span><span className="footnote">Places with times and bookings</span></span></button>
          <button className="row-btn flex items-center gap-3 px-4 py-2" onClick={printPdf}><Icon.download /><span><span className="block font-medium">Print or save as PDF</span></span></button>
        </div>

        <h3 className="section-title">Data</h3>
        <div className="card list overflow-hidden">
          <button className="row-btn flex items-center gap-3 px-4 py-2" onClick={exportJson}><Icon.download /><span>Download a backup (JSON)</span></button>
        </div>
        <p className="footnote px-2">The itinerary, expenses and bookings are saved on this device automatically. Use the Offline button on the map to save map areas.</p>

        {canEdit && <div className="pt-4"><button className="btn-danger btn-block" onClick={remove}>Delete trip for everyone</button></div>}
      </div>
    </Sheet>
    {emergency && <EmergencySheet trip={trip} places={places} reservations={reservations} onClose={() => setEmergency(false)} />}
    </>
  )
}
