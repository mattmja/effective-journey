import { useState } from 'react'
import { api, savedTrips } from '../api'
import { navigate } from '../App'

export default function Home() {
  const [title, setTitle] = useState('')
  const [startDate, setStartDate] = useState('')
  const [days, setDays] = useState(5)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [trips, setTrips] = useState(savedTrips.list())

  async function create(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const { editToken } = await api.createTrip({ title: title.trim() || 'My trip', startDate: startDate || null, days })
      savedTrips.upsert({ token: editToken, title: title.trim() || 'My trip', canEdit: true })
      navigate(`/t/${editToken}`)
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-xl p-4 pt-10">
      <h1 className="text-3xl font-bold text-teal-700">Trip Planner</h1>
      <p className="mt-1 text-slate-600">Plan trips together. No accounts: share a link.</p>

      <form onSubmit={create} className="mt-6 space-y-3 rounded-xl bg-white p-4 shadow">
        <h2 className="font-semibold">New trip</h2>
        <input className="w-full rounded border border-slate-300 p-2" placeholder="Trip name, e.g. Yogyakarta & Semarang" value={title} onChange={(e) => setTitle(e.target.value)} />
        <div className="flex gap-3">
          <label className="flex-1 text-sm text-slate-600">
            Start date (optional)
            <input type="date" className="mt-1 w-full rounded border border-slate-300 p-2" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>
          <label className="w-24 text-sm text-slate-600">
            Days
            <input type="number" min={1} max={60} className="mt-1 w-full rounded border border-slate-300 p-2" value={days} onChange={(e) => setDays(Number(e.target.value))} />
          </label>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button disabled={busy} className="w-full rounded bg-teal-600 p-2 font-medium text-white hover:bg-teal-700 disabled:opacity-50">
          {busy ? 'Creating…' : 'Create trip'}
        </button>
      </form>

      {trips.length > 0 && (
        <div className="mt-8">
          <h2 className="mb-2 font-semibold">Your trips on this device</h2>
          <ul className="space-y-2">
            {trips.map((t) => (
              <li key={t.token} className="flex items-center justify-between rounded-lg bg-white p-3 shadow-sm">
                <button className="text-left font-medium text-teal-700" onClick={() => navigate(`/t/${t.token}`)}>
                  {t.title} <span className="ml-1 text-xs font-normal text-slate-500">{t.canEdit ? 'can edit' : 'view only'}</span>
                </button>
                <button
                  className="text-sm text-slate-400 hover:text-red-600"
                  onClick={() => {
                    savedTrips.remove(t.token)
                    setTrips(savedTrips.list())
                  }}
                  title="Forget on this device (does not delete the trip)"
                >
                  Forget
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
