import { convertMinor } from './money'
import type { Expense, ExpenseItem, Payment } from '../types'

/** Split `total` (integer, may be negative) proportionally to `weights`, summing exactly to total. */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0)
  if (!(sum > 0)) throw new Error('allocate: weights must sum to > 0')
  const sign = total < 0 ? -1 : 1
  const t = Math.abs(total)
  const base = weights.map((w) => {
    const num = t * w
    let q = Math.floor(num / sum)
    while ((q + 1) * sum <= num) q++
    while (q * sum > num) q--
    return { q, r: num - q * sum }
  })
  let left = t - base.reduce((a, b) => a + b.q, 0)
  const order = base.map((_, i) => i).sort((a, b) => base[b].r - base[a].r || a - b)
  const out = base.map((b) => b.q)
  for (const i of order) {
    if (left <= 0) break
    if (weights[i] > 0) (out[i]++, left--)
  }
  return out.map((v) => v * sign)
}

/** What each person owes for one item (minor units). */
export function itemOwed(item: ExpenseItem): Record<string, number> {
  const ids = Object.keys(item.shares).filter((id) => item.shares[id] > 0)
  if (!ids.length) return {}
  if (item.mode === 'exact') return Object.fromEntries(ids.map((id) => [id, item.shares[id]]))
  const weights = ids.map((id) => (item.mode === 'units' ? item.shares[id] : 1))
  const parts = allocate(item.amount, weights)
  return Object.fromEntries(ids.map((id, i) => [id, parts[i]]))
}

export const subtotal = (e: Expense) => e.items.reduce((a, i) => a + i.amount, 0)
export const adjustmentsTotal = (e: Expense) => e.adjustments.reduce((a, i) => a + i.amount, 0)
export const expenseTotal = (e: Expense) => subtotal(e) + adjustmentsTotal(e)

/**
 * What each person owes for the whole expense. Extras (tax, service, tip, discount) are shared
 * in proportion to each person's item subtotal. Sums exactly to expenseTotal unless some amount
 * has nobody assigned (reported in `unassigned`).
 */
export function expenseOwed(e: Expense): { owed: Record<string, number>; unassigned: number } {
  const owed: Record<string, number> = {}
  let unassigned = 0
  for (const item of e.items) {
    const o = itemOwed(item)
    if (!Object.keys(o).length) unassigned += item.amount
    for (const [id, v] of Object.entries(o)) owed[id] = (owed[id] ?? 0) + v
  }
  const adj = adjustmentsTotal(e)
  if (adj !== 0) {
    const ids = Object.keys(owed).filter((id) => owed[id] > 0)
    if (ids.length) {
      const parts = allocate(adj, ids.map((id) => owed[id]))
      ids.forEach((id, i) => (owed[id] += parts[i]))
    } else unassigned += adj
  }
  return { owed, unassigned }
}

/** Who paid how much: several payers when `payers` is set, otherwise the single payer pays all. */
export function paidBy(e: Expense): Record<string, number> {
  if (e.payers && Object.values(e.payers).some((v) => v > 0)) {
    return Object.fromEntries(Object.entries(e.payers).filter(([, v]) => v > 0))
  }
  return { [e.payerId]: expenseTotal(e) }
}

/** Net balance per traveler in one currency: positive = is owed money, negative = owes. */
export function balances(expenses: Expense[], payments: Payment[], currency: string): Record<string, number> {
  const net: Record<string, number> = {}
  const add = (id: string, v: number) => (net[id] = (net[id] ?? 0) + v)
  for (const e of expenses) {
    if (e.currency !== currency) continue
    const { owed, unassigned } = expenseOwed(e)
    const paid = paidBy(e)
    // unassigned money is not anybody's debt: take it off the payers pro rata
    const payerIds = Object.keys(paid)
    const credit = unassigned && payerIds.length ? allocate(-unassigned, payerIds.map((id) => paid[id] || 1)) : payerIds.map(() => 0)
    payerIds.forEach((id, i) => add(id, paid[id] + credit[i]))
    for (const [id, v] of Object.entries(owed)) add(id, -v)
  }
  for (const p of payments) {
    if (p.currency !== currency) continue
    add(p.fromId, p.amount)
    add(p.toId, -p.amount)
  }
  return net
}

export interface Transfer {
  from: string
  to: string
  amount: number
}

/** Greedy settle-up: repeatedly match the biggest debtor with the biggest creditor (≤ n-1 transfers). */
export function settleUp(net: Record<string, number>): Transfer[] {
  const cred = Object.entries(net).filter(([, v]) => v > 0).map(([id, v]) => ({ id, v })).sort((a, b) => b.v - a.v)
  const debt = Object.entries(net).filter(([, v]) => v < 0).map(([id, v]) => ({ id, v: -v })).sort((a, b) => b.v - a.v)
  const out: Transfer[] = []
  let i = 0
  let j = 0
  while (i < cred.length && j < debt.length) {
    const amount = Math.min(cred[i].v, debt[j].v)
    if (amount > 0) out.push({ from: debt[j].id, to: cred[i].id, amount })
    cred[i].v -= amount
    debt[j].v -= amount
    if (cred[i].v === 0) i++
    if (debt[j].v === 0) j++
  }
  return out
}

/** Returns an error message, or null when the expense is valid. */
export function validateExpense(e: Expense, travelerIds: string[]): string | null {
  const known = new Set(travelerIds)
  if (!e.title.trim()) return 'Give the expense a title'
  if (!/^[A-Z]{3}$/.test(e.currency)) return 'Currency must be a 3-letter code, e.g. IDR'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return 'Pick a date'
  if (!known.has(e.payerId)) return 'Choose who paid'
  if (!e.items.length) return 'Add at least one item'
  for (const it of e.items) {
    const label = it.name.trim() || 'An item'
    if (!Number.isSafeInteger(it.amount) || it.amount < 0) return `${label}: enter a valid amount`
    const ids = Object.keys(it.shares).filter((id) => it.shares[id] > 0)
    if (!ids.length) return `${label}: choose who shares it`
    if (ids.some((id) => !known.has(id))) return `${label}: unknown person`
    if (it.mode === 'units' && ids.some((id) => !Number.isInteger(it.shares[id]))) return `${label}: units must be whole numbers`
    if (it.mode === 'exact' && ids.reduce((a, id) => a + it.shares[id], 0) !== it.amount) return `${label}: exact amounts must add up to the item amount`
  }
  for (const a of e.adjustments) if (!Number.isSafeInteger(a.amount)) return 'Invalid tax / extra amount'
  if (e.payers) {
    const paid = Object.entries(e.payers).filter(([, v]) => v > 0)
    if (paid.some(([id, v]) => !known.has(id) || !Number.isSafeInteger(v))) return 'Unknown payer'
    if (paid.length && paid.reduce((a, [, v]) => a + v, 0) !== expenseTotal(e)) return 'Amounts paid must add up to the total'
  }
  if (e.rate !== null && !(e.rate > 0)) return 'Exchange rate must be positive'
  return null
}

/**
 * Everyone's balance with all currencies converted into one (`target`), so the group can settle with
 * one payment per person. `rateFor` gives 1 unit of `currency` in `target` (using the expense's own
 * stored rate when it suits); null = no rate known, that amount is left out and counted in `missing`.
 * Rounding leftovers are given to the biggest balance so the total stays exactly zero.
 */
export function combinedNet(
  expenses: Expense[], payments: Payment[], target: string,
  rateFor: (currency: string, storedRate: number | null) => number | null,
): { net: Record<string, number>; missing: number } {
  const net: Record<string, number> = {}
  let missing = 0
  const parts: Record<string, number>[] = []
  for (const e of expenses) {
    const one: Record<string, number> = {}
    for (const [id, v] of Object.entries(balances([e], [], e.currency))) one[id] = v
    parts.push(convertAll(one, e.currency, e.rate))
  }
  for (const p of payments) parts.push(convertAll({ [p.fromId]: p.amount, [p.toId]: -p.amount }, p.currency, p.rate))
  function convertAll(m: Record<string, number>, cur: string, stored: number | null): Record<string, number> {
    if (cur === target) return m
    const r = rateFor(cur, stored)
    if (r === null) return (missing++, {})
    const ids = Object.keys(m)
    const out = Object.fromEntries(ids.map((id) => [id, convertMinor(m[id], cur, target, r)]))
    const drift = ids.reduce((a, id) => a + out[id], 0)
    if (drift && ids.length) {
      const big = ids.reduce((a, b) => (Math.abs(out[a]) >= Math.abs(out[b]) ? a : b))
      out[big] -= drift
    }
    return out
  }
  for (const m of parts) for (const [id, v] of Object.entries(m)) net[id] = (net[id] ?? 0) + v
  return { net, missing }
}
