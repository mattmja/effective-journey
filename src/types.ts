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
}

export interface SearchResult {
  name: string
  address: string
  lat: number
  lng: number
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
  payerId: string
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
