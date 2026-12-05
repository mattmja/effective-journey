import { useState } from 'react'
import { api, savedTrips } from '../api'
import { navigate } from '../App'

export default function Home() {
  const [title, setTitle] = useState('')
  const [startDate, setStartDate] = useState('')
  const [days, setDays] = useState('5')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [trips, setTrips] = useState(savedTrips.list())

  async function create(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const name = title.trim() || 'My trip'
      const { editToken } = await api.createTrip({ title: name, startDate: startDate || null, days: Math.min(60, Math.max(1, Number(days) || 5)) })
      savedTrips.upsert({ token: editToken, title: name, canEdit: true })
      navigate(`/t/${editToken}`)
    } catch (err) {
      setError(navigator.onLine ? (err as Error).message : 'You need a connection to create a trip.')
      setBusy(false)
    }
  }

  return (
    <main className="mx-auto max-w-xl px-4 pb-10" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 2.5rem)' }}>
      <h1 className="text-[2.125rem] font-bold leading-tight tracking-tight">Pergiyuk</h1>
      <p className="mt-1 text-secondary">Plan trips together. No accounts, just share a link.</p>

      {trips.length > 0 && (
        <>
          <h2 className="section-title">Your trips on this device</h2>
          <ul className="card list overflow-hidden">
            {trips.map((t) => (
              <li key={t.token} className="flex items-center">
                <button className="row-btn flex-1 px-4 py-2" onClick={() => navigate(`/t/${t.token}`)}>
                  <div className="font-medium">{t.title}</div>
                  <div className="footnote">{t.canEdit ? 'You can edit' : 'View only'}</div>
                </button>
                <button
                  className="btn-plain text-secondary"
                  aria-label={`Forget ${t.title} on this device`}
                  onClick={() => {
                    if (!confirm(`Forget "${t.title}" on this device? The trip itself is not deleted. Make sure you saved its link.`)) return
                    savedTrips.remove(t.token)
                    setTrips(savedTrips.list())
                  }}
                >
                  Forget
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <h2 className="section-title">New trip</h2>
      <form onSubmit={create} className="card space-y-3 p-4">
        <div>
          <label htmlFor="title" className="field-label">Trip name</label>
          <input id="title" className="input" placeholder="e.g. Yogyakarta & Semarang" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
        </div>
        <div className="flex gap-3">
          <div className="flex-1">
            <label htmlFor="start" className="field-label">Start date (optional)</label>
            <input id="start" type="date" className="input" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </div>
          <div className="w-24">
            <label htmlFor="days" className="field-label">Days</label>
            <input id="days" type="number" inputMode="numeric" min={1} max={60} className="input" value={days} onChange={(e) => setDays(e.target.value)} />
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <button disabled={busy} className="btn btn-block">{busy ? 'Creating…' : 'Create trip'}</button>
      </form>
      <p className="footnote mt-3 px-2">Anyone with the edit link can change the trip, so share the view-only link with people who should just look.</p>
    </main>
  )
}
