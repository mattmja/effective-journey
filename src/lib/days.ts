import type { Place } from '../types'

export const DAY_COLORS = ['#0b7a6f', '#1d4ed8', '#7e22ce', '#be185d', '#c2410c', '#a16207', '#15803d', '#0e7490', '#4338ca', '#be123c'] // all >= 4.5:1 against white text
export const IDEAS = 'ideas'
export type Layout = Record<string, string[]>

export const dayColor = (day: number | null) => (day === null ? '#64748b' : DAY_COLORS[(day - 1) % DAY_COLORS.length])
export const containerKey = (day: number | null) => (day === null ? IDEAS : `day-${day}`)
export const keyToDay = (key: string): number | null => (key === IDEAS ? null : Number(key.slice(4)))

export function buildLayout(places: Place[], days: number): Layout {
  const layout: Layout = { [IDEAS]: [] }
  for (let d = 1; d <= days; d++) layout[`day-${d}`] = []
  for (const p of [...places].sort((a, b) => a.position - b.position)) {
    const k = containerKey(p.day)
    ;(layout[k] ?? layout[IDEAS]).push(p.id)
  }
  return layout
}

export function dayLabel(day: number, startDate: string | null): string {
  if (!startDate) return `Day ${day}`
  const d = new Date(startDate + 'T00:00:00')
  d.setDate(d.getDate() + day - 1)
  return `Day ${day} · ${d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}`
}

/** The hotel a day starts and ends at: set on that day, or carried over from the day before. */
export function dayBase(dayMeta: Record<string, { base: string | null }> | undefined, day: number): string | null {
  for (let d = day; d >= 1; d--) {
    const v = dayMeta?.[String(d)]
    if (v && 'base' in v) return v.base
  }
  return null
}
