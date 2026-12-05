// A forgiving subset of OSM's opening_hours syntax: "Mo-Sa 09:00-17:00; Su off", "24/7",
// "Mo-Fr 08:00-12:00,13:00-17:00". Anything fancier (holidays, months, sunrise...) is ignored,
// and if nothing can be understood we return null so the app simply doesn't warn.

export type DayRanges = [number, number][][] // index 0 = Monday … 6 = Sunday; minutes; end may exceed 1440 (past midnight)

const DAYS = ['mo', 'tu', 'we', 'th', 'fr', 'sa', 'su']
const DAY = '(?:Mo|Tu|We|Th|Fr|Sa|Su)'
const DAY_LIST = new RegExp(`^(${DAY}(?:\\s*-\\s*${DAY})?(?:\\s*,\\s*${DAY}(?:\\s*-\\s*${DAY})?)*)?\\s*(.*)$`, 'i')

export const weekdayIndex = (date: string): number => (new Date(date + 'T00:00:00').getDay() + 6) % 7
export const toMinutes = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))
export const fromMinutes = (m: number): string => {
  const x = ((Math.round(m) % 1440) + 1440) % 1440
  return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`
}

function days(spec: string): number[] {
  const out: number[] = []
  for (const part of spec.split(',')) {
    const bits = part.split('-').map((x) => DAYS.indexOf(x.trim().toLowerCase()))
    if (bits.length === 1) out.push(bits[0])
    else {
      let d = bits[0]
      for (let i = 0; i < 7; i++) {
        out.push(d)
        if (d === bits[1]) break
        d = (d + 1) % 7
      }
    }
  }
  return out
}

export function parseHours(text: string | null | undefined): DayRanges | null {
  const t = (text ?? '').trim()
  if (!t) return null
  if (/^24\/7$/i.test(t)) return Array.from({ length: 7 }, () => [[0, 1440]] as [number, number][])
  const ranges: DayRanges = Array.from({ length: 7 }, () => [])
  let understood = false
  for (const raw of t.split(';')) {
    const rule = raw.trim()
    if (!rule || /\b(PH|SH|sunrise|sunset|week)\b|\[|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec/i.test(rule)) continue
    const m = rule.match(DAY_LIST)
    if (!m) continue
    const target = m[1] ? days(m[1]) : [0, 1, 2, 3, 4, 5, 6]
    const rest = m[2].trim()
    if (/^(off|closed)$/i.test(rest)) {
      for (const d of target) ranges[d] = []
      understood = true
    } else if (/^24\/7$/i.test(rest)) {
      for (const d of target) ranges[d] = [[0, 1440]]
      understood = true
    } else if (rest) {
      const parsed: [number, number][] = []
      let ok = true
      for (const piece of rest.split(',')) {
        const r = piece.trim().match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/)
        if (!r) { ok = false; break }
        const s = +r[1] * 60 + +r[2]
        let e = +r[3] * 60 + +r[4]
        if (e <= s) e += 1440
        parsed.push([s, e])
      }
      if (!ok) continue
      for (const d of target) ranges[d] = parsed
      understood = true
    }
  }
  return understood ? ranges : null
}

export function isOpenAt(r: DayRanges, day: number, minute: number): boolean {
  if (r[day].some(([s, e]) => minute >= s && minute < e)) return true
  return r[(day + 6) % 7].some(([s, e]) => e > 1440 && minute + 1440 >= s && minute + 1440 < e)
}

/** Earliest minute >= `minute` when the place is open that day, or null if it never opens again today. */
export function nextOpen(r: DayRanges, day: number, minute: number): number | null {
  if (isOpenAt(r, day, minute)) return minute
  const later = r[day].map(([s]) => s).filter((s) => s > minute && s < 1440).sort((a, b) => a - b)
  return later.length ? later[0] : null
}

/** When the currently-open range ends (minutes, may exceed 1440). */
export function closeAt(r: DayRanges, day: number, minute: number): number {
  const own = r[day].find(([s, e]) => minute >= s && minute < e)
  if (own) return own[1]
  const prev = r[(day + 6) % 7].find(([s, e]) => e > 1440 && minute + 1440 >= s && minute + 1440 < e)
  return prev ? prev[1] - 1440 : minute
}

export function summarizeDay(r: DayRanges, day: number): string {
  const list = r[day]
  if (!list.length) return 'Closed'
  if (list.length === 1 && list[0][0] === 0 && list[0][1] === 1440) return 'Open 24 hours'
  return list.map(([s, e]) => `${fromMinutes(s)}–${fromMinutes(e)}`).join(', ')
}
