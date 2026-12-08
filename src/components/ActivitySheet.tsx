import { useEffect, useState } from 'react'
import { api } from '../api'
import type { ActivityEntry, Version } from '../types'
import { Segmented, Sheet, Spinner, useToast } from './ui'

const when = (at: number) => {
  const mins = Math.round((Date.now() - at) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const d = new Date(at)
  const sameDay = d.toDateString() === new Date().toDateString()
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return sameDay ? `today ${time}` : `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} ${time}`
}

/** Who changed what, plus automatic versions you can go back to. */
export default function ActivitySheet({ token, canEdit, highlightAfter, onRestored, onClose }: { token: string; canEdit: boolean; highlightAfter: number; onRestored: () => void; onClose: () => void }) {
  const toast = useToast()
  const [view, setView] = useState<'log' | 'versions'>('log')
  const [data, setData] = useState<{ activity: ActivityEntry[]; versions: Version[] } | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(0)

  useEffect(() => {
    api.activity(token).then(setData).catch((e) => setErr((e as Error).message))
  }, [token])

  async function restore(v: Version) {
    if (!confirm(`Go back to the version from ${when(v.at)}? Everything (itinerary, expenses, bookings) returns to how it was then. The current state is saved first, so you can undo this.`)) return
    setBusy(v.id)
    try {
      await api.restore(token, v.id)
      toast('Restored')
      onRestored()
      onClose()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(0)
    }
  }

  return (
    <Sheet title="Activity" onClose={onClose} left={<button className="btn-plain" onClick={onClose}>Close</button>}>
      <div className="space-y-3 p-4">
        {canEdit && <Segmented label="Show" value={view} onChange={setView} options={[{ value: 'log', label: 'Changes' }, { value: 'versions', label: 'Versions' }]} />}
        {err && <p role="alert" className="text-danger">{err}</p>}
        {!data && !err && <p className="text-secondary"><Spinner /> Loading…</p>}
        {data && view === 'log' && (
          data.activity.length === 0 ? <p className="card p-4 text-center text-secondary">No changes recorded yet.</p> : (
            <ul className="card list overflow-hidden">
              {data.activity.map((a) => (
                <li key={a.id} className="flex gap-3 px-4 py-2">
                  <span aria-hidden className={`mt-2 h-2 w-2 shrink-0 rounded-full ${a.at > highlightAfter && highlightAfter ? 'bg-tint' : 'bg-transparent'}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block"><b>{a.who || 'Someone'}</b> {a.text}{a.at > highlightAfter && highlightAfter ? <span className="sr-only"> (new)</span> : null}</span>
                    <span className="footnote">{when(a.at)}</span>
                  </span>
                </li>
              ))}
            </ul>
          )
        )}
        {data && view === 'versions' && (
          <>
            <p className="footnote">A copy of the whole trip is saved automatically before edits (at most every 30 minutes; the last 30 are kept). Pick who you are in Expenses so your name shows here.</p>
            {data.versions.length === 0 ? <p className="card p-4 text-center text-secondary">No saved versions yet. One is made with the next change.</p> : (
              <ul className="card list overflow-hidden">
                {data.versions.map((v) => (
                  <li key={v.id} className="flex items-center gap-3 py-2 pl-4 pr-2">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{when(v.at)}</span>
                      <span className="footnote block">{v.summary}{v.who ? ` · before ${v.who}'s edit` : ''}</span>
                    </span>
                    <button className="btn-tint" disabled={!!busy} onClick={() => restore(v)} aria-label={`Restore the version from ${when(v.at)}`}>{busy === v.id ? <Spinner /> : 'Restore'}</button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </Sheet>
  )
}
