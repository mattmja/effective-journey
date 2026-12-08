import { useEffect, useState } from 'react'
import { me } from '../api'
import type { Traveler } from '../types'

/** The traveler this device belongs to (per trip), kept in sync across the app. '' when unknown. */
export function useMe(token: string, travelers: Traveler[]): [string, (id: string) => void] {
  const [id, setId] = useState(() => me.get(token))
  useEffect(() => {
    const on = () => setId(me.get(token))
    window.addEventListener('me-changed', on)
    return () => window.removeEventListener('me-changed', on)
  }, [token])
  const valid = travelers.some((t) => t.id === id) ? id : ''
  return [valid, (v: string) => me.set(token, v)]
}
