import { describe, expect, it } from 'vitest'
import { clusterPlaces, optimizeOrder, timeline, type Stop } from './optimize'
import { isOpenAt, nextOpen, parseHours, summarizeDay, weekdayIndex } from './hours'

const stop = (id: string, over: Partial<Stop> = {}): Stop => ({ id, lat: 0, lng: 0, time: null, duration: 60, hours: null, ...over })
// 1-D line world: travel time between i and j = |i-j| * 600 s
const lineM = (pos: number[]) => pos.map((a) => pos.map((b) => Math.abs(a - b) * 600))

describe('opening hours', () => {
  it('parses common patterns', () => {
    const h = parseHours('Mo-Sa 09:00-17:00; Su off')!
    expect(isOpenAt(h, 0, 9 * 60)).toBe(true)
    expect(isOpenAt(h, 0, 17 * 60)).toBe(false)
    expect(isOpenAt(h, 6, 12 * 60)).toBe(false)
    expect(summarizeDay(h, 6)).toBe('Closed')
  })
  it('handles split days, 24/7, overnight, and gives up on the unparseable', () => {
    const split = parseHours('Mo-Fr 08:00-12:00,13:00-17:00')!
    expect(nextOpen(split, 1, 12 * 60 + 30)).toBe(13 * 60)
    expect(isOpenAt(parseHours('24/7')!, 3, 3 * 60)).toBe(true)
    const bar = parseHours('Fr-Sa 20:00-02:00')!
    expect(isOpenAt(bar, 5, 60)).toBe(true) // Saturday 01:00 is the tail of Friday's shift
    expect(parseHours('PH off')).toBeNull()
    expect(parseHours('')).toBeNull()
  })
  it('weekday index is Monday-based', () => {
    expect(weekdayIndex('2026-12-07')).toBe(0) // a Monday
  })
})

describe('optimizeOrder', () => {
  it('straightens a zig-zag route (exact search)', () => {
    const pos = [0, 5, 1, 4, 2, 3]
    const stops = pos.map((_, i) => stop('s' + i))
    const order = optimizeOrder(stops, lineM(pos), { fixedStart: true, startMin: 540, weekday: null })
    expect(order[0]).toBe(0)
    const along = order.map((i) => pos[i])
    expect(along).toEqual([...along].sort((a, b) => a - b))
  })
  it('works with many stops (heuristic path) and keeps the fixed start', () => {
    const pos = [0, 9, 3, 7, 1, 8, 2, 6, 4, 5, 10, 11]
    const stops = pos.map((_, i) => stop('s' + i))
    const order = optimizeOrder(stops, lineM(pos), { fixedStart: true, startMin: 540, weekday: null })
    expect(order[0]).toBe(0)
    expect(new Set(order).size).toBe(pos.length)
    const dist = order.slice(1).reduce((a, v, i) => a + Math.abs(pos[v] - pos[order[i]]), 0)
    expect(dist).toBeLessThanOrEqual(14) // optimum is 11; allow a little slack for the heuristic
  })
  it('avoids a closed place by visiting it when it is open', () => {
    // place B opens at 14:00; with a short hop A→B→C we would arrive too early, so visit C first
    const pos = [0, 1, 2]
    const stops = [stop('A', { duration: 30 }), stop('B', { hours: parseHours('14:00-18:00'), duration: 30 }), stop('C', { duration: 30 })]
    const order = optimizeOrder(stops, lineM(pos), { fixedStart: true, startMin: 540, weekday: 0 })
    const tl = timeline(order, stops, lineM(pos), 540, 0)
    expect(tl.every((v) => v.issue === null)).toBe(true)
  })
  it('flags a place that is closed all day', () => {
    const stops = [stop('A'), stop('B', { hours: parseHours('Mo off; Tu-Su 09:00-17:00') })]
    const tl = timeline([0, 1], stops, lineM([0, 1]), 540, 0)
    expect(tl[1].issue).toBe('closed')
  })
})

describe('clusterPlaces', () => {
  it('separates two far-apart groups and respects the cap', () => {
    const jogja = [0, 1, 2, 3].map((i) => ({ id: 'j' + i, lat: -7.8 + i * 0.01, lng: 110.36 }))
    const semarang = [0, 1, 2].map((i) => ({ id: 's' + i, lat: -6.98 + i * 0.01, lng: 110.41 }))
    const groups = clusterPlaces([...jogja, ...semarang], 2, 5)
    expect(groups).toHaveLength(2)
    const ids = groups.map((g) => g.map((p) => p.id[0]).join(''))
    expect(ids.sort()).toEqual(['jjjj', 'sss'])
    for (const g of clusterPlaces([...jogja, ...semarang], 3, 3)) expect(g.length).toBeLessThanOrEqual(3)
  })
})
