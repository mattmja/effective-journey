export interface Place {
  id: string
  day: number | null
  position: number
  name: string
  address: string
  lat: number
  lng: number
  time: string | null
  notes: string
  duration: number // minutes
  hours: string | null // OSM opening_hours syntax
  osm: string | null
}

export interface TripMeta {
  title: string
  startDate: string | null
  days: number
  rev: number
  canEdit: boolean
  homeCurrency: string | null
}

export interface TripPayload {
  trip: TripMeta
  places: Place[]
  travelers: Traveler[]
  expenses: Expense[]
  payments: Payment[]
  reservations: Reservation[]
  checklist: ChecklistItem[]
}

export interface SearchResult {
  name: string
  address: string
  lat: number
  lng: number
  osm?: string | null
}

// ---------- Expenses ----------
export interface Traveler {
  id: string
  name: string
}

export type SplitMode = 'equal' | 'units' | 'exact'

export interface ExpenseItem {
  id: string
  name: string
  amount: number // minor units of the expense currency
  mode: SplitMode
  // equal: value ignored (presence = included, use 1); units: count; exact: minor units owed
  shares: Record<string, number>
}

export interface Adjustment {
  id: string
  label: string // "Tax 10%", "Service", "Tip", "Discount"
  amount: number // signed minor units; negative = discount
}

export interface Expense {
  id: string
  title: string
  date: string // YYYY-MM-DD
  currency: string // ISO 4217, e.g. IDR
  payerId: string // main payer (or the only one)
  payers?: Record<string, number> | null // when several people paid: minor units each; must sum to the total
  category: string
  notes: string
  items: ExpenseItem[]
  adjustments: Adjustment[]
  rate: number | null // 1 unit of `currency` in the trip's home currency, on `date`
}

export interface Payment {
  id: string
  fromId: string
  toId: string
  amount: number
  currency: string
  date: string
  rate: number | null
}

export type ReservationKind = 'hotel' | 'flight' | 'train' | 'bus' | 'car' | 'activity' | 'restaurant' | 'other'

export interface Reservation {
  id: string
  kind: ReservationKind
  title: string
  confirmation: string
  starts: string | null
  ends: string | null
  address: string
  notes: string
}

export interface ChecklistItem {
  id: string
  list: 'packing' | 'todo'
  text: string
  done: boolean
  position: number
}
