import { useMemo, useState } from 'react'
import { api } from '../api'
import { uid } from '../lib/id'
import type { ChecklistItem, Reservation, ReservationKind, TripMeta } from '../types'
import { Icon, Segmented, Sheet } from './ui'

const KINDS: { value: ReservationKind; label: string; icon: string }[] = [
  { value: 'hotel', label: 'Stay', icon: '🏨' }, { value: 'flight', label: 'Flight', icon: '✈️' }, { value: 'train', label: 'Train', icon: '🚆' },
  { value: 'bus', label: 'Bus', icon: '🚌' }, { value: 'car', label: 'Car', icon: '🚗' }, { value: 'activity', label: 'Activity', icon: '🎟️' },
  { value: 'restaurant', label: 'Table', icon: '🍽️' }, { value: 'other', label: 'Other', icon: '📌' },
]
const kindOf = (k: ReservationKind) => KINDS.find((x) => x.value === k) ?? KINDS[7]

const fmt = (s: string | null) => {
  if (!s) return ''
  const d = new Date(s.length > 10 ? s : s + 'T00:00:00')
  return d.toLocaleString('en-US', s.length > 10 ? { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' } : { weekday: 'short', month: 'short', day: 'numeric' })
}

interface Props {
  token: string
  trip: TripMeta
  reservations: Reservation[]
  checklist: ChecklistItem[]
  setReservations: React.Dispatch<React.SetStateAction<Reservation[]>>
  setChecklist: React.Dispatch<React.SetStateAction<ChecklistItem[]>>
  act: (request: () => Promise<unknown>) => Promise<void>
}

type Section = 'bookings' | 'packing' | 'todo'

function ReservationSheet({ initial, isNew, canEdit, onSave, onDelete, onClose }: { initial: Reservation; isNew: boolean; canEdit: boolean; onSave: (r: Reservation) => void; onDelete: () => void; onClose: () => void }) {
  const [r, setR] = useState(initial)
  const set = <K extends keyof Reservation>(k: K, v: Reservation[K]) => setR((x) => ({ ...x, [k]: v }))
  const valid = r.title.trim().length > 0
  return (
    <Sheet title={isNew ? 'New booking' : 'Booking'} onClose={onClose} right={canEdit ? <button className="btn-plain font-semibold" disabled={!valid} onClick={() => { onSave({ ...r, title: r.title.trim() }); onClose() }}>Save</button> : undefined} left={<button className="btn-plain" onClick={onClose}>{canEdit ? 'Cancel' : 'Close'}</button>}>
      <fieldset disabled={!canEdit} className="min-w-0 space-y-4 p-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Type of booking">
          {KINDS.map((k) => <button key={k.value} className="chip" aria-pressed={r.kind === k.value} onClick={() => set('kind', k.value)}><span aria-hidden className="mr-1">{k.icon}</span>{k.label}</button>)}
        </div>
        <div className="card space-y-3 p-3">
          <div><label className="field-label" htmlFor="rt">Title</label><input id="rt" className="input" placeholder="e.g. Hotel Tentrem, flight GA 202" value={r.title} onChange={(e) => set('title', e.target.value)} /></div>
          <div><label className="field-label" htmlFor="rc">Confirmation number</label><input id="rc" className="input" autoCapitalize="characters" value={r.confirmation} onChange={(e) => set('confirmation', e.target.value)} /></div>
          <div><label className="field-label" htmlFor="rs">{r.kind === 'hotel' ? 'Check-in' : 'Starts'}</label><input id="rs" type="datetime-local" className="input" value={r.starts ?? ''} onChange={(e) => set('starts', e.target.value || null)} /></div>
          <div><label className="field-label" htmlFor="re">{r.kind === 'hotel' ? 'Check-out' : 'Ends'}</label><input id="re" type="datetime-local" className="input" value={r.ends ?? ''} onChange={(e) => set('ends', e.target.value || null)} /></div>
          <div><label className="field-label" htmlFor="ra">Address or terminal</label><input id="ra" className="input" value={r.address} onChange={(e) => set('address', e.target.value)} /></div>
          <div><label className="field-label" htmlFor="rn">Notes</label><textarea id="rn" className="input" rows={3} value={r.notes} onChange={(e) => set('notes', e.target.value)} /></div>
        </div>
        {canEdit && !isNew && <button className="btn-danger btn-block" onClick={() => { if (confirm('Delete this booking?')) { onDelete(); onClose() } }}>Delete booking</button>}
      </fieldset>
    </Sheet>
  )
}

export default function BookingsPane({ token, trip, reservations, checklist, setReservations, setChecklist, act }: Props) {
  const canEdit = trip.canEdit
  const [section, setSection] = useState<Section>('bookings')
  const [editing, setEditing] = useState<{ r: Reservation; isNew: boolean } | null>(null)
  const [text, setText] = useState('')

  const sorted = useMemo(() => [...reservations].sort((a, b) => (a.starts ?? '9999').localeCompare(b.starts ?? '9999')), [reservations])
  const items = checklist.filter((i) => i.list === section).sort((a, b) => a.position - b.position)
  const doneCount = items.filter((i) => i.done).length

  const saveReservation = (r: Reservation) => {
    setReservations((x) => [...x.filter((y) => y.id !== r.id), r])
    act(() => api.saveReservation(token, r))
  }
  const addItem = () => {
    const t = text.trim()
    if (!t || section === 'bookings') return
    const item: ChecklistItem = { id: uid(), list: section, text: t, done: false, position: Math.max(-1, ...items.map((i) => i.position)) + 1 }
    setText('')
    setChecklist((x) => [...x, item])
    act(() => api.saveChecklistItem(token, item))
  }
  const toggle = (i: ChecklistItem) => {
    const n = { ...i, done: !i.done }
    setChecklist((x) => x.map((y) => (y.id === i.id ? n : y)))
    act(() => api.saveChecklistItem(token, n))
  }
  const remove = (i: ChecklistItem) => {
    setChecklist((x) => x.filter((y) => y.id !== i.id))
    act(() => api.deleteChecklistItem(token, i.id))
  }

  return (
    <div className="space-y-3 p-3">
      <Segmented<Section> label="Bookings and lists" value={section} onChange={setSection} options={[{ value: 'bookings', label: 'Bookings' }, { value: 'packing', label: 'Packing' }, { value: 'todo', label: 'To-do' }]} />

      {section === 'bookings' ? (
        <>
          {canEdit && <button className="btn btn-block" onClick={() => setEditing({ r: { id: uid(), kind: 'hotel', title: '', confirmation: '', starts: null, ends: null, address: '', notes: '' }, isNew: true })}><Icon.plus /> Add booking</button>}
          {sorted.length === 0 && <p className="card p-4 text-center text-secondary">Keep hotel, flight and ticket details and confirmation numbers here, so everyone can find them.</p>}
          <ul className="card list overflow-hidden">
            {sorted.map((r) => (
              <li key={r.id}>
                <button className="row-btn flex items-center gap-3 px-4 py-2" onClick={() => setEditing({ r, isNew: false })}>
                  <span aria-hidden className="text-2xl">{kindOf(r.kind).icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{r.title}</span>
                    <span className="footnote block truncate">{[fmt(r.starts), r.ends ? `→ ${fmt(r.ends)}` : ''].filter(Boolean).join(' ')}</span>
                  </span>
                  {r.confirmation && <span className="rounded-md bg-fill px-2 py-1 text-xs font-semibold tracking-wide">{r.confirmation}</span>}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          {canEdit && (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); addItem() }}>
              <label htmlFor="newitem" className="sr-only">New item</label>
              <input id="newitem" className="input flex-1" enterKeyHint="done" placeholder={section === 'packing' ? 'Add something to pack' : 'Add a to-do'} value={text} onChange={(e) => setText(e.target.value)} maxLength={200} />
              <button className="btn" disabled={!text.trim()} aria-label="Add item"><Icon.plus /></button>
            </form>
          )}
          {items.length > 0 && <p className="footnote px-2" role="status">{doneCount} of {items.length} done</p>}
          {items.length === 0 && <p className="card p-4 text-center text-secondary">{section === 'packing' ? 'Nothing on the packing list yet. Visa, adapters, power bank, offline maps…' : 'No to-dos yet. Buy SIM, book trains, exchange cash…'}</p>}
          <ul className="card list overflow-hidden">
            {items.map((i) => (
              <li key={i.id} className="flex items-center">
                <button role="checkbox" aria-checked={i.done} disabled={!canEdit} className="row-btn flex min-w-0 flex-1 items-center gap-3 px-4 py-2" onClick={() => toggle(i)}>
                  <span aria-hidden className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${i.done ? 'border-tint bg-tint text-tint-fg' : 'border-secondary'}`}>{i.done && <Icon.check />}</span>
                  <span className={`min-w-0 flex-1 ${i.done ? 'text-secondary line-through' : ''}`}>{i.text}</span>
                </button>
                {canEdit && <button className="btn-plain text-secondary" onClick={() => remove(i)} aria-label={`Remove ${i.text}`}><Icon.close /></button>}
              </li>
            ))}
          </ul>
        </>
      )}

      {editing && <ReservationSheet key={editing.r.id} initial={editing.r} isNew={editing.isNew} canEdit={canEdit} onSave={saveReservation} onDelete={() => { setReservations((x) => x.filter((y) => y.id !== editing.r.id)); act(() => api.deleteReservation(token, editing.r.id)) }} onClose={() => setEditing(null)} />}
    </div>
  )
}
