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

import { combinedNet } from './expense'
import { dayBase } from './days'
import { countryAt, tripCountries } from './emergency'
import { optimizeOrder } from './optimize'

describe('one-currency settling', () => {
  const ex = (id: string, currency: string, amount: number, payerId: string, rate: number | null = null): Expense => ({ id, title: id, date: '2026-12-21', currency, payerId, category: '', notes: '', rate, adjustments: [], items: [{ id: 'i', name: 'x', amount, mode: 'equal', shares: { a: 1, b: 1 } }] })
  it('converts each currency and nets to zero', () => {
    // a paid 100,000 IDR for both; b paid 10.00 SGD for both. 1 SGD = 12,000 IDR
    const { net, missing } = combinedNet([ex('1', 'IDR', 100000, 'a'), ex('2', 'SGD', 1000, 'b')], [], 'IDR', (cur) => (cur === 'SGD' ? 12000 : null))
    expect(missing).toBe(0)
    expect(net.a).toBe(50000 - 60000)
    expect(net.a + net.b).toBe(0)
  })
  it('prefers the stored rate and reports missing ones', () => {
    const r = combinedNet([ex('1', 'SGD', 1000, 'a', 11000), ex('2', 'USD', 999, 'b')], [], 'IDR', (_c, stored) => stored)
    expect(r.net.a).toBe(55000)
    expect(r.missing).toBe(1)
  })
  it('stays exactly zero after rounding', () => {
    const { net } = combinedNet([{ ...ex('1', 'USD', 1000, 'a'), items: [{ id: 'i', name: 'x', amount: 1000, mode: 'equal', shares: { a: 1, b: 1, c: 1 } }] }], [], 'JPY', () => 151.37)
    expect(Object.values(net).reduce((x, y) => x + y, 0)).toBe(0)
  })
})

describe('hotels and the optimizer', () => {
  it('carries a hotel over to later days until changed', () => {
    const m = { '1': { base: 'h1' }, '3': { base: 'h2' }, '5': { base: null } }
    expect([1, 2, 3, 4, 5, 6].map((d) => dayBase(m, d))).toEqual(['h1', 'h1', 'h2', 'h2', null, null])
  })
  it('keeps the start and end fixed', () => {
    const stops = [0, 1, 2, 3, 4].map((i) => ({ id: String(i), lat: 0, lng: i, time: null, duration: 0, hours: null }))
    const M = stops.map((a) => stops.map((b) => Math.abs(a.lng - b.lng) * 100))
    M[0][4] = M[4][0] = 0 // start and end are the same hotel
    const order = optimizeOrder([stops[0], stops[3], stops[1], stops[2], stops[4]], [[0, 300, 100, 200, 0], [300, 0, 200, 100, 300], [100, 200, 0, 100, 100], [200, 100, 100, 0, 200], [0, 300, 100, 200, 0]], { fixedStart: true, fixedEnd: true, startMin: 540, weekday: null })
    expect(order[0]).toBe(0)
    expect(order[4]).toBe(4)
    void M
  })
})

describe('emergency numbers', () => {
  it('finds the country', () => {
    expect(countryAt(-7.8, 110.36)?.code).toBe('ID')
    expect(countryAt(31.24, 121.49)?.code).toBe('CN')
    expect(countryAt(22.3, 114.17)?.code).toBe('HK')
    const at = (lat: number, lng: number) => countryAt(lat, lng)?.code
    expect([at(3.14, 101.69), at(5.98, 116.07), at(1.55, 110.34), at(5.41, 100.33)]).toEqual(['MY', 'MY', 'MY', 'MY']) // KL, Kota Kinabalu, Kuching, Penang
    expect([at(1.13, 104.05), at(1.67, 101.45), at(3.59, 98.67), at(-0.03, 109.33), at(1.27, 116.83)]).toEqual(['ID', 'ID', 'ID', 'ID', 'ID']) // Batam, Dumai, Medan, Pontianak, Balikpapan-ish
    expect([at(37.57, 126.98), at(35.18, 129.08), at(33.59, 130.4), at(35.68, 139.69)]).toEqual(['KR', 'KR', 'JP', 'JP'])
    expect(tripCountries([{ lat: -7.8, lng: 110.36 }, { lat: 1.29, lng: 103.85 }, { lat: -6.2, lng: 106.8 }]).map((c) => c.code)).toEqual(['ID', 'SG'])
  })
})
