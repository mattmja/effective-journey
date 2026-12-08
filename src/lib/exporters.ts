import type { Place, Reservation, TripMeta, Traveler } from '../types'
import { balances, settleUp } from './expense'
import { dayLabel } from './days'
import { formatMoney } from './money'
import type { Expense, Payment } from '../types'

const mapUrl = (p: Place) => `https://www.google.com/maps/search/?api=1&query=${p.lat.toFixed(6)},${p.lng.toFixed(6)}`

function byDay(places: Place[], days: number) {
  const out = new Map<number | null, Place[]>()
  for (const p of [...places].sort((a, b) => a.position - b.position)) out.set(p.day, [...(out.get(p.day) ?? []), p])
  return [...Array.from({ length: days }, (_, i) => i + 1), null].map((d) => ({ day: d, list: out.get(d) ?? [] }))
}

/** Plain text itinerary, friendly to WhatsApp / Telegram / notes. */
export function itineraryText(trip: TripMeta, places: Place[], reservations: Reservation[]): string {
  const lines = [`*${trip.title}*`]
  for (const { day, list } of byDay(places, trip.days)) {
    if (!list.length) continue
    lines.push('', day === null ? '*Ideas*' : `*${dayLabel(day, trip.startDate)}*`)
    list.forEach((p, i) => lines.push(`${day === null ? '•' : `${i + 1}.`} ${p.time ? `${p.time} ` : ''}${p.name}${p.notes ? ` (${p.notes.replace(/\s+/g, ' ').slice(0, 80)})` : ''}`, `   ${mapUrl(p)}`))
  }
  const bookings = reservations.filter((r) => r.title).sort((a, b) => (a.starts ?? '9').localeCompare(b.starts ?? '9'))
  if (bookings.length) {
    lines.push('', '*Bookings*')
    for (const r of bookings) lines.push(`• ${r.title}${r.starts ? ` · ${r.starts.replace('T', ' ')}` : ''}${r.confirmation ? ` · ref ${r.confirmation}` : ''}`)
  }
  return lines.join('\n')
}

/** "Who pays whom" message per currency. */
export function settleText(trip: TripMeta, travelers: Traveler[], expenses: Expense[], payments: Payment[]): string {
  const name = (id: string) => travelers.find((t) => t.id === id)?.name ?? '?'
  const currencies = [...new Set([...expenses.map((e) => e.currency), ...payments.map((p) => p.currency)])]
  const lines = [`*${trip.title}: settle up*`]
  for (const cur of currencies) {
    const transfers = settleUp(balances(expenses, payments, cur))
    lines.push('', `*${cur}*`)
    if (!transfers.length) lines.push('All settled ✓')
    for (const t of transfers) lines.push(`• ${name(t.from)} pays ${name(t.to)} ${formatMoney(t.amount, cur)}`)
  }
  if (!currencies.length) lines.push('', 'No expenses yet.')
  return lines.join('\n')
}

// ---------- Calendar (.ics) ----------
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
const fold = (line: string) => {
  const out: string[] = []
  let rest = line
  while (rest.length > 73) (out.push(rest.slice(0, 73)), (rest = ' ' + rest.slice(73)))
  out.push(rest)
  return out.join('\r\n')
}
const ymd = (d: string) => d.replace(/-/g, '')
const addDays = (date: string, n: number) => {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const stamp = (date: string, hhmm: string) => `${ymd(date)}T${hhmm.replace(':', '')}00`
const addMinutes = (date: string, hhmm: string, minutes: number) => {
  const d = new Date(`${date}T${hhmm}:00Z`)
  d.setUTCMinutes(d.getUTCMinutes() + minutes)
  return stamp(d.toISOString().slice(0, 10), d.toISOString().slice(11, 16))
}

/** Floating-time events (they show at the same clock time wherever you are). Needs a trip start date. */
export function buildIcs(trip: TripMeta, places: Place[], reservations: Reservation[], now = new Date()): string | null {
  if (!trip.startDate) return null
  const dtstamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')
  const events: string[][] = []
  const ev = (uid: string, summary: string, desc: string, extra: string[]) =>
    events.push(['BEGIN:VEVENT', `UID:${uid}@pergiyuk`, `DTSTAMP:${dtstamp}`, `SUMMARY:${esc(summary)}`, ...(desc ? [`DESCRIPTION:${esc(desc)}`] : []), ...extra, 'END:VEVENT'])

  for (const { day, list } of byDay(places, trip.days)) {
    if (day === null || !list.length) continue
    const date = addDays(trip.startDate, day - 1)
    const timed = list.filter((p) => p.time)
    for (const p of timed) ev(p.id, p.name, [p.address, p.notes, mapUrl(p)].filter(Boolean).join('\n'), [`DTSTART:${stamp(date, p.time!)}`, `DTEND:${addMinutes(date, p.time!, p.duration)}`, ...(p.address ? [`LOCATION:${esc(p.address)}`] : [])])
    ev(`day-${day}-${trip.title}`, `${trip.title}: Day ${day}`, list.map((p, i) => `${i + 1}. ${p.time ? p.time + ' ' : ''}${p.name}`).join('\n'), [`DTSTART;VALUE=DATE:${ymd(date)}`, `DTEND;VALUE=DATE:${ymd(addDays(date, 1))}`, 'TRANSP:TRANSPARENT'])
  }
  for (const r of reservations) {
    if (!r.starts) continue
    const desc = [r.confirmation && `Confirmation: ${r.confirmation}`, r.address, r.notes].filter(Boolean).join('\n')
    const loc = r.address ? [`LOCATION:${esc(r.address)}`] : []
    if (r.starts.length > 10) {
      const [d, t] = r.starts.split('T')
      const end = r.ends && r.ends.length > 10 ? stamp(...(r.ends.split('T') as [string, string])) : addMinutes(d, t, 60)
      ev(r.id, r.title, desc, [`DTSTART:${stamp(d, t)}`, `DTEND:${end}`, ...loc])
    } else {
      ev(r.id, r.title, desc, [`DTSTART;VALUE=DATE:${ymd(r.starts)}`, `DTEND;VALUE=DATE:${ymd(addDays(r.ends && r.ends.length === 10 ? r.ends : r.starts, 1))}`, ...loc])
    }
  }
  const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Pergiyuk//Trip planner//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${esc(trip.title)}`, ...events.flat(), 'END:VCALENDAR']
  return body.map(fold).join('\r\n') + '\r\n'
}

const h = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Self-contained printable page (use "Save as PDF" in the print dialog). */
export function printHtml(trip: TripMeta, places: Place[], reservations: Reservation[]): string {
  const days = byDay(places, trip.days).filter((d) => d.list.length)
  const body = days
    .map(({ day, list }) => `<h2>${day === null ? 'Ideas' : h(dayLabel(day, trip.startDate))}</h2><ol>${list.map((p) => `<li><b>${p.time ? h(p.time) + ' ' : ''}${h(p.name)}</b>${p.address ? `<br><small>${h(p.address)}</small>` : ''}${p.notes ? `<br><small>${h(p.notes)}</small>` : ''}</li>`).join('')}</ol>`)
    .join('')
  const bk = reservations.filter((r) => r.title)
  const bookings = bk.length ? `<h2>Bookings</h2><ul>${bk.map((r) => `<li><b>${h(r.title)}</b>${r.starts ? ` · ${h(r.starts.replace('T', ' '))}` : ''}${r.confirmation ? ` · ref <code>${h(r.confirmation)}</code>` : ''}${r.address ? `<br><small>${h(r.address)}</small>` : ''}</li>`).join('')}</ul>` : ''
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${h(trip.title)}</title><style>body{font:15px/1.45 -apple-system,system-ui,sans-serif;max-width:720px;margin:24px auto;padding:0 16px;color:#111}h1{font-size:24px}h2{font-size:17px;border-bottom:1px solid #ccc;padding-bottom:4px;margin-top:22px}li{margin:6px 0}small{color:#555}</style></head><body><h1>${h(trip.title)}</h1>${body}${bookings}</body></html>`
}
