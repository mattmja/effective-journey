import { useState } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { Place } from '../types'
import { googleMapsLink, openInMapsLink } from '../lib/geo'

interface Props {
  place: Place
  index: number | null // 1-based number within a day, null for ideas
  color: string
  canEdit: boolean
  selected: boolean
  onSelect: () => void
  onChange: (patch: Partial<Pick<Place, 'name' | 'notes' | 'time'>>) => void
  onDelete: () => void
}

export default function PlaceCard({ place, index, color, canEdit, selected, onSelect, onChange, onDelete }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: place.id, disabled: !canEdit })
  const [open, setOpen] = useState(false)
  const link = openInMapsLink(place)
  const google = googleMapsLink(place)
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition, opacity: isDragging ? 0.4 : 1 }}
      className={`rounded-lg border bg-white p-2 shadow-sm ${selected ? 'border-teal-500 ring-1 ring-teal-500' : 'border-slate-200'}`}
    >
      <div className="flex items-start gap-2">
        {canEdit && (
          <button {...attributes} {...listeners} className="mt-1 cursor-grab touch-none px-1 text-slate-400" aria-label="Drag to reorder">
            ⠿
          </button>
        )}
        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white" style={{ background: color }}>
          {index ?? '•'}
        </span>
        <button className="min-w-0 flex-1 text-left" onClick={() => (onSelect(), setOpen((o) => !o))}>
          <div className="truncate font-medium">
            {place.time && <span className="mr-1 text-sm text-slate-500">{place.time}</span>}
            {place.name}
          </div>
          {place.address && <div className="truncate text-xs text-slate-500">{place.address}</div>}
        </button>
      </div>
      {open && (
        <div className="mt-2 space-y-2 border-t pt-2 text-sm">
          <div className="flex flex-wrap gap-2">
            <a href={link.url} target="_blank" rel="noreferrer" className="rounded bg-teal-50 px-2 py-1 font-medium text-teal-700">
              {link.label} ↗
            </a>
            {link.label !== google.label && (
              <a href={google.url} target="_blank" rel="noreferrer" className="rounded bg-slate-100 px-2 py-1 text-slate-600">
                Google ↗
              </a>
            )}
          </div>
          {canEdit ? (
            <>
              <div className="flex items-center gap-2">
                <label className="text-slate-600">Time</label>
                <input type="time" className="rounded border border-slate-300 p-1" value={place.time ?? ''} onChange={(e) => onChange({ time: e.target.value || null })} />
              </div>
              <textarea
                className="w-full rounded border border-slate-300 p-1"
                rows={2}
                placeholder="Notes (tickets, opening hours, tips…)"
                defaultValue={place.notes}
                onBlur={(e) => e.target.value !== place.notes && onChange({ notes: e.target.value })}
              />
              <button className="text-red-600" onClick={() => confirm(`Remove "${place.name}"?`) && onDelete()}>
                Remove
              </button>
            </>
          ) : (
            place.notes && <p className="whitespace-pre-wrap text-slate-700">{place.notes}</p>
          )}
        </div>
      )}
    </div>
  )
}
