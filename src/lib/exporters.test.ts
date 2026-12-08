import { describe, expect, it } from 'vitest'
import { buildIcs, itineraryText, settleText } from './exporters'
import { directionsLink, takeMeHerePhrase } from './geo'
import { describeWeather } from './weather'
import type { Expense, Place, Reservation, TripMeta, Traveler } from '../types'

const trip: TripMeta = { title: 'Jogja, "trip"', startDate: '2026-12-21', days: 2, rev: 1, canEdit: true, homeCurrency: null }
const place = (over: Partial<Place>): Place => ({ id: 'p1', day: 1, position: 0, name: 'Borobudur', address: 'Magelang', lat: -7.6079, lng: 110.2038, time: null, notes: '', duration: 90, hours: null, osm: null, ...over })
const res: Reservation = { id: 'r1', kind: 'hotel', title: 'Hotel Tentrem', confirmation: 'ABC123', starts: '2026-12-21T14:00', ends: '2026-12-23T12:00', address: 'Jl. P. Mangkubumi', notes: '' }

describe('text export', () => {
  it('lists days, map links and bookings', () => {
    const t = itineraryText(trip, [place({}), place({ id: 'p2', day: null, name: 'Ideas place' })], [res])
    expect(t).toContain('*Day 1 · Mon, Dec 21*')
    expect(t).toContain('1. Borobudur')
    expect(t).toContain('google.com/maps/search/?api=1&query=-7.607900,110.203800')
    expect(t).toContain('*Ideas*')
    expect(t).toContain('ref ABC123')
  })
  it('settle message names who pays whom', () => {
    const travelers: Traveler[] = [{ id: 'a', name: 'Me' }, { id: 'b', name: 'Ana' }]
    const e: Expense = { id: 'e', title: 't', date: '2026-12-21', currency: 'IDR', payerId: 'a', category: '', notes: '', rate: null, adjustments: [], items: [{ id: 'i', name: 'x', amount: 100000, mode: 'equal', shares: { a: 1, b: 1 } }] }
    expect(settleText(trip, travelers, [e], [])).toContain('Ana pays Me IDR 50,000')
  })
})

describe('calendar export', () => {
  it('needs a start date', () => expect(buildIcs({ ...trip, startDate: null }, [], [])).toBeNull())
  it('builds valid timed, all-day and booking events with escaping and CRLF', () => {
    const ics = buildIcs(trip, [place({ time: '09:30' })], [res], new Date('2026-12-01T00:00:00Z'))!
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true)
    expect(ics).toContain('DTSTART:20261221T093000')
    expect(ics).toContain('DTEND:20261221T110000') // 90 minutes later
    expect(ics).toContain('DTSTART;VALUE=DATE:20261221')
    expect(ics).toContain('DTSTART:20261221T140000')
    expect(ics).toContain('DTEND:20261223T120000')
    expect(ics).toContain('X-WR-CALNAME:Jogja\\, "trip"')
    expect(ics.split('\r\n').every((l) => l.length <= 75)).toBe(true)
    expect((ics.match(/BEGIN:VEVENT/g) ?? []).length).toBe((ics.match(/END:VEVENT/g) ?? []).length)
  })
})

describe('directions and phrases', () => {
  it('uses Amap in mainland China and Google elsewhere', () => {
    expect(directionsLink({ name: 'Bund', lat: 31.24, lng: 121.49 }, 'ride').url).toContain('uri.amap.com/navigation')
    expect(directionsLink({ name: 'Keraton', lat: -7.8, lng: 110.36 }, 'walk').url).toContain('travelmode=walking')
  })
  it('picks the local language phrase', () => {
    expect(takeMeHerePhrase(31.24, 121.49).language).toBe('Chinese')
    expect(takeMeHerePhrase(-7.8, 110.36).language).toBe('Indonesian')
    expect(takeMeHerePhrase(48.85, 2.35).language).toBe('English')
  })
  it('maps weather codes', () => {
    expect(describeWeather(0).icon).toBe('☀️')
    expect(describeWeather(95).label).toBe('Thunderstorm')
  })
})
