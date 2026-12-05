import { describe, expect, it } from 'vitest'
import { allocate, balances, expenseOwed, expenseTotal, itemOwed, settleUp, validateExpense } from './expense'
import { parseAmount, formatMoney } from './money'
import type { Expense } from '../types'

const base = (over: Partial<Expense>): Expense => ({
  id: 'e1', title: 'Dinner', date: '2026-12-20', currency: 'IDR', payerId: 'me', category: '', notes: '',
  items: [], adjustments: [], rate: null, ...over,
})

describe('allocate', () => {
  it('always sums exactly', () => {
    for (const [t, w] of [[100, [1, 1, 1]], [10, [3, 3, 4]], [-100, [1, 2]], [1, [1, 1, 1]], [999999, [7, 11, 13, 17]]] as [number, number[]][]) {
      expect(allocate(t, w).reduce((a, b) => a + b, 0)).toBe(t)
    }
  })
})

describe('items split by units (the dumplings example)', () => {
  it('3 dumplings: 2 for me, 1 for Ana', () => {
    const o = itemOwed({ id: 'i', name: 'Dumplings', amount: 30000, mode: 'units', shares: { me: 2, ana: 1 } })
    expect(o).toEqual({ me: 20000, ana: 10000 })
  })
  it('equal split with a leftover cent goes to someone, total preserved', () => {
    const o = itemOwed({ id: 'i', name: 'x', amount: 100, mode: 'equal', shares: { a: 1, b: 1, c: 1 } })
    expect(Object.values(o).reduce((a, b) => a + b, 0)).toBe(100)
  })
})

describe('expense with tax and service shared proportionally', () => {
  const e = base({
    items: [
      { id: '1', name: 'Dumplings', amount: 30000, mode: 'units', shares: { me: 2, ana: 1 } },
      { id: '2', name: 'Tea', amount: 20000, mode: 'equal', shares: { ana: 1 } },
    ],
    adjustments: [{ id: 'a', label: 'Tax 10% + service 5%', amount: 7500 }],
  })
  it('splits extras by subtotal and sums to the total', () => {
    // subtotals: me 20000, ana 30000 → 40% / 60% of 7500
    const { owed, unassigned } = expenseOwed(e)
    expect(owed).toEqual({ me: 23000, ana: 34500 })
    expect(unassigned).toBe(0)
    expect(expenseTotal(e)).toBe(57500)
  })
})

describe('balances and settle up', () => {
  it('multi-currency balances stay separate and transfers clear them', () => {
    const idr = base({ id: '1', payerId: 'me', items: [{ id: 'i', name: 'Taxi', amount: 90000, mode: 'equal', shares: { me: 1, ana: 1, bo: 1 } }] })
    const cny = base({ id: '2', currency: 'CNY', payerId: 'ana', items: [{ id: 'i', name: 'Tickets', amount: 6000, mode: 'equal', shares: { me: 1, ana: 1 } }] })
    const b = balances([idr, cny], [], 'IDR')
    expect(b).toEqual({ me: 60000, ana: -30000, bo: -30000 })
    expect(balances([idr, cny], [], 'CNY')).toEqual({ ana: 3000, me: -3000 })
    const t = settleUp(b)
    expect(t).toHaveLength(2)
    // applying the transfers as payments zeroes everyone out
    const pays = t.map((x, i) => ({ id: String(i), fromId: x.from, toId: x.to, amount: x.amount, currency: 'IDR', date: '2026-12-21', rate: null }))
    expect(Object.values(balances([idr], pays, 'IDR')).every((v) => v === 0)).toBe(true)
  })
  it('finds a small number of transfers for a chain of debts', () => {
    expect(settleUp({ a: 50, b: -30, c: -20 })).toHaveLength(2)
    expect(settleUp({ a: 0, b: 0 })).toEqual([])
  })
})

describe('several payers', () => {
  it('credits each payer what they put in', () => {
    const e = base({
      items: [{ id: 'i', name: 'Villa', amount: 90000, mode: 'equal', shares: { me: 1, ana: 1, bo: 1 } }],
      payers: { me: 60000, ana: 30000 },
    })
    expect(balances([e], [], 'IDR')).toEqual({ me: 30000, ana: 0, bo: -30000 })
    expect(validateExpense({ ...e, payers: { me: 10, ana: 10 } }, ['me', 'ana', 'bo'])).toMatch(/add up/)
    expect(validateExpense(e, ['me', 'ana', 'bo'])).toBeNull()
  })
})

describe('validation', () => {
  it('rejects exact amounts that do not add up', () => {
    const e = base({ items: [{ id: 'i', name: 'x', amount: 100, mode: 'exact', shares: { me: 30, ana: 60 } }] })
    expect(validateExpense(e, ['me', 'ana'])).toMatch(/add up/)
  })
  it('accepts a good expense', () => {
    const e = base({ items: [{ id: 'i', name: 'x', amount: 100, mode: 'exact', shares: { me: 40, ana: 60 } }] })
    expect(validateExpense(e, ['me', 'ana'])).toBeNull()
  })
})

describe('money parsing', () => {
  it('handles Indonesian and US formats', () => {
    expect(parseAmount('45.000', 'IDR')).toBe(45000)
    expect(parseAmount('45,000', 'IDR')).toBe(45000)
    expect(parseAmount('1.250.000', 'IDR')).toBe(1250000)
    expect(parseAmount('12.50', 'CNY')).toBe(1250)
    expect(parseAmount('1,234.5', 'USD')).toBe(123450)
    expect(parseAmount('1,234', 'USD')).toBe(123400)
    expect(parseAmount('abc', 'USD')).toBeNull()
    expect(formatMoney(1250000, 'IDR')).toBe('IDR 1,250,000')
  })
})
