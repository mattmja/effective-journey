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
}

export interface TripPayload {
  trip: TripMeta
  places: Place[]
}

export interface SearchResult {
  name: string
  address: string
  lat: number
  lng: number
}
