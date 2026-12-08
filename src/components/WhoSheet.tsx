import { useState } from 'react'
import { api, me } from '../api'
import type { Traveler } from '../types'
import { Sheet } from './ui'

/** Asks "Who are you?" once per trip on this device; can add a new person. Calls onDone with their id. */
export default function WhoSheet({ token, travelers, canEdit, reason, onDone, onClose }: { token: string; travelers: Traveler[]; canEdit: boolean; reason: string; onDone: (id: string) => void; onClose: () => void }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const pick = (id: string) => { me.set(token, id); onDone(id); onClose() }
  async function add() {
    const n = name.trim()
    if (!n) return
    setBusy(true)
    try {
      const r = await api.addTraveler(token, n)
      if ('traveler' in r && r.traveler) pick(r.traveler.id)
      else setErr("You're offline. Try again when connected.")
    } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Sheet title="Who are you?" onClose={onClose} left={<button className="btn-plain" onClick={onClose}>Cancel</button>}>
      <div className="space-y-3 p-4">
        <p className="text-secondary">{reason} This is remembered on this device.</p>
        {travelers.length > 0 && (
          <ul className="card list overflow-hidden">
            {travelers.map((t) => <li key={t.id}><button className="row-btn px-4 py-3 text-left font-medium" onClick={() => pick(t.id)}>{t.name}</button></li>)}
          </ul>
        )}
        {canEdit && (
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); add() }}>
            <label htmlFor="who-new" className="sr-only">Your name</label>
            <input id="who-new" className="input flex-1" placeholder={travelers.length ? "I'm not listed: my name" : 'Your name'} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
            <button className="btn" disabled={!name.trim() || busy}>Add</button>
          </form>
        )}
        {err && <p role="alert" className="text-sm text-danger">{err}</p>}
      </div>
    </Sheet>
  )
}
