import { useMemo, useState } from 'react'
import { api } from '../api'
import { balances, expenseOwed, expenseTotal, settleUp } from '../lib/expense'
import { COMMON_CURRENCIES, convertMinor, formatMoney } from '../lib/money'
import type { Expense, Payment, Traveler, TripMeta } from '../types'
import ExpenseEditor, { newExpense } from './ExpenseEditor'

interface Props {
  token: string
  trip: TripMeta
  travelers: Traveler[]
  expenses: Expense[]
  payments: Payment[]
  act: (request: () => Promise<unknown>) => Promise<void>
}

const uid = () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36).slice(-4)
const today = () => new Date().toISOString().slice(0, 10)

export default function MoneyPane({ token, trip, travelers, expenses, payments, act }: Props) {
  const canEdit = trip.canEdit
  const [me, setMeState] = useState(localStorage.getItem(`me.${token}`) ?? '')
  const [editing, setEditing] = useState<{ expense: Expense; isNew: boolean } | null>(null)
  const [newName, setNewName] = useState('')
  const [showPeople, setShowPeople] = useState(false)
  const name = (id: string) => travelers.find((t) => t.id === id)?.name ?? '?'
  const setMe = (id: string) => (localStorage.setItem(`me.${token}`, id), setMeState(id))
  const peopleOpen = showPeople || travelers.length < 2
  const myId = travelers.some((t) => t.id === me) ? me : ''

  const currencies = useMemo(() => [...new Set([...expenses.map((e) => e.currency), ...payments.map((p) => p.currency)])], [expenses, payments])
  const lastCurrency = expenses.at(-1)?.currency

  function addExpense() {
    setEditing({ expense: newExpense(travelers, { payerId: myId || travelers[0]?.id, currency: lastCurrency ?? trip.homeCurrency ?? 'IDR', date: today() }), isNew: true })
  }

  async function addTraveler() {
    const n = newName.trim()
    if (!n) return
    setNewName('')
    await act(() => api.addTraveler(token, n))
  }

  // Optional home-currency overview, using the rate stored on each expense/payment
  const home = trip.homeCurrency
  const homeSummary = useMemo(() => {
    if (!home) return null
    let missing = 0
    const conv = (amount: number, cur: string, rate: number | null) => {
      if (cur === home) return amount
      if (!rate) return (missing++, 0)
      return convertMinor(amount, cur, home, rate)
    }
    const net: Record<string, number> = {}
    let total = 0
    for (const e of expenses) {
      const { owed, unassigned } = expenseOwed(e)
      const t = conv(expenseTotal(e) - unassigned, e.currency, e.rate)
      total += t
      net[e.payerId] = (net[e.payerId] ?? 0) + t
      for (const [id, v] of Object.entries(owed)) net[id] = (net[id] ?? 0) - conv(v, e.currency, e.rate)
    }
    for (const p of payments) {
      const v = conv(p.amount, p.currency, p.rate)
      net[p.fromId] = (net[p.fromId] ?? 0) + v
      net[p.toId] = (net[p.toId] ?? 0) - v
    }
    return { total, net, missing }
  }, [home, expenses, payments])

  const byDate = useMemo(() => {
    const m = new Map<string, Expense[]>()
    for (const e of [...expenses].sort((a, b) => b.date.localeCompare(a.date))) m.set(e.date, [...(m.get(e.date) ?? []), e])
    return [...m]
  }, [expenses])

  if (!travelers.length) {
    return (
      <div className="space-y-3 p-4">
        <h2 className="text-lg font-semibold">Who is on this trip?</h2>
        <p className="text-sm text-slate-600">Add everyone who shares costs. You can add more later.</p>
        {canEdit ? (
          <>
            <div className="flex gap-2">
              <input className="min-w-0 flex-1 rounded border border-slate-300 p-2" placeholder="Name" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addTraveler()} />
              <button className="rounded bg-teal-600 px-3 text-white" onClick={addTraveler}>Add</button>
            </div>
          </>
        ) : (
          <p className="text-sm text-slate-500">Nobody has been added yet.</p>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-4 p-3">
      <div className="flex items-center gap-2 rounded-xl bg-white p-3 shadow-sm">
        <label className="text-sm text-slate-600">I am</label>
        <select className="min-w-0 flex-1 rounded border border-slate-300 p-1" value={myId} onChange={(e) => setMe(e.target.value)}>
          <option value="">(choose)</option>
          {travelers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <button className="text-sm text-teal-700" onClick={() => setShowPeople(!peopleOpen)}>{peopleOpen ? 'Done' : 'People & currency'}</button>
      </div>

      {peopleOpen && (
        <div className="space-y-3 rounded-xl bg-white p-3 shadow-sm">
          {travelers.map((t) => (
            <div key={t.id} className="flex items-center gap-2">
              <span className="flex-1">{t.name}</span>
              {canEdit && (
                <>
                  <button className="text-sm text-slate-500" onClick={() => { const n = prompt('Rename', t.name); if (n?.trim()) act(() => api.renameTraveler(token, t.id, n.trim())) }}>Rename</button>
                  <button className="text-sm text-red-600" onClick={() => confirm(`Remove ${t.name}?`) && act(() => api.deleteTraveler(token, t.id))}>Remove</button>
                </>
              )}
            </div>
          ))}
          {canEdit && (
            <>
              <div className="flex gap-2">
                <input className="min-w-0 flex-1 rounded border border-slate-300 p-2" placeholder="Add a person" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addTraveler()} />
                <button className="rounded bg-teal-600 px-3 text-white" onClick={addTraveler}>Add</button>
              </div>
              <label className="block text-sm text-slate-600">Home currency for totals (optional)
                <select className="mt-1 w-full rounded border border-slate-300 p-2" value={trip.homeCurrency ?? ''} onChange={(e) => act(() => api.updateTrip(token, { homeCurrency: e.target.value || null }))}>
                  <option value="">None, settle per currency only</option>
                  {COMMON_CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
            </>
          )}
        </div>
      )}

      {/* ---- Balances & settle up (per currency, like Tricount) ---- */}
      <section>
        <h2 className="mb-2 font-semibold">Balances</h2>
        {currencies.length === 0 && <p className="rounded-xl bg-white p-3 text-sm text-slate-500 shadow-sm">Add an expense to see who owes whom.</p>}
        {currencies.map((cur) => {
          const net = balances(expenses, payments, cur)
          const transfers = settleUp(net)
          const settled = transfers.length === 0
          return (
            <div key={cur} className="mb-3 rounded-xl bg-white p-3 shadow-sm">
              <h3 className="mb-1 text-sm font-semibold text-slate-700">{cur}</h3>
              {travelers.map((t) => {
                const v = net[t.id] ?? 0
                return (
                  <div key={t.id} className="flex justify-between text-sm">
                    <span className={t.id === myId ? 'font-semibold' : ''}>{t.name}{t.id === myId && ' (you)'}</span>
                    <span className={v > 0 ? 'text-emerald-600' : v < 0 ? 'text-rose-600' : 'text-slate-400'}>{v === 0 ? 'settled' : formatMoney(v, cur, { sign: true })}</span>
                  </div>
                )
              })}
              <div className="mt-2 border-t pt-2">
                {settled ? <p className="text-sm text-emerald-700">✓ All settled in {cur}</p> : (
                  <>
                    <p className="mb-1 text-xs text-slate-500">Suggested payments ({transfers.length})</p>
                    {transfers.map((tr, i) => (
                      <div key={i} className={`mb-1 flex items-center gap-2 rounded p-1 text-sm ${tr.from === myId || tr.to === myId ? 'bg-amber-50' : ''}`}>
                        <span className="flex-1"><b>{name(tr.from)}</b> pays <b>{name(tr.to)}</b> {formatMoney(tr.amount, cur)}</span>
                        {canEdit && (
                          <button className="rounded bg-teal-600 px-2 py-1 text-xs text-white" onClick={() => act(() => api.savePayment(token, { id: uid(), fromId: tr.from, toId: tr.to, amount: tr.amount, currency: cur, date: today(), rate: expenses.findLast((e) => e.currency === cur)?.rate ?? null }))}>
                            Mark paid
                          </button>
                        )}
                      </div>
                    ))}
                  </>
                )}
              </div>
            </div>
          )
        })}
        {home && homeSummary && currencies.length > 0 && (
          <div className="rounded-xl bg-white p-3 shadow-sm">
            <h3 className="mb-1 text-sm font-semibold text-slate-700">≈ in {home} <span className="font-normal text-slate-500">(rates on each expense's date)</span></h3>
            <div className="flex justify-between text-sm"><span>Trip total</span><span>{formatMoney(homeSummary.total, home)}</span></div>
            {travelers.map((t) => <div key={t.id} className="flex justify-between text-sm text-slate-600"><span>{t.name} net</span><span>{formatMoney(homeSummary.net[t.id] ?? 0, home, { sign: true })}</span></div>)}
            {homeSummary.missing > 0 && <p className="mt-1 text-xs text-amber-700">{homeSummary.missing} item(s) have no exchange rate yet and are excluded. Open them and tap Refresh.</p>}
            <p className="mt-1 text-xs text-slate-400">Informational only: you still settle each currency separately.</p>
          </div>
        )}
      </section>

      {/* ---- Expenses ---- */}
      <section>
        <div className="mb-2 flex items-center">
          <h2 className="flex-1 font-semibold">Expenses</h2>
          {canEdit && <button className="rounded bg-teal-600 px-3 py-1 text-sm font-medium text-white" onClick={addExpense}>+ Add expense</button>}
        </div>
        {expenses.length === 0 && <p className="rounded-xl bg-white p-3 text-sm text-slate-500 shadow-sm">No expenses yet.</p>}
        {byDate.map(([date, list]) => (
          <div key={date} className="mb-3">
            <h3 className="mb-1 px-1 text-xs font-semibold uppercase text-slate-500">{new Date(date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</h3>
            <div className="space-y-1">
              {list.map((e) => {
                const mine = myId ? expenseOwed(e).owed[myId] : undefined
                return (
                  <button key={e.id} onClick={() => setEditing({ expense: e, isNew: false })} className="flex w-full items-center gap-2 rounded-lg bg-white p-2 text-left shadow-sm">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{e.title}</div>
                      <div className="truncate text-xs text-slate-500">{name(e.payerId)} paid · {e.items.length} item{e.items.length === 1 ? '' : 's'}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-medium">{formatMoney(expenseTotal(e), e.currency)}</div>
                      {mine !== undefined && <div className="text-xs text-slate-500">your share {formatMoney(mine, e.currency)}</div>}
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </section>

      {payments.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">Payments between people</h2>
          <div className="space-y-1">
            {[...payments].reverse().map((p) => (
              <div key={p.id} className="flex items-center gap-2 rounded-lg bg-white p-2 text-sm shadow-sm">
                <span className="flex-1"><b>{name(p.fromId)}</b> → <b>{name(p.toId)}</b> <span className="text-xs text-slate-500">{p.date}</span></span>
                <span>{formatMoney(p.amount, p.currency)}</span>
                {canEdit && <button className="text-slate-400 hover:text-red-600" onClick={() => confirm('Undo this payment?') && act(() => api.deletePayment(token, p.id))}>✕</button>}
              </div>
            ))}
          </div>
        </section>
      )}

      {editing && (
        <ExpenseEditor
          token={token}
          initial={editing.expense}
          isNew={editing.isNew}
          travelers={travelers}
          homeCurrency={trip.homeCurrency}
          readOnly={!canEdit}
          onClose={() => setEditing(null)}
          onSave={async (e) => { await api.saveExpense(token, e); setEditing(null); await act(async () => {}) }}
          onDelete={async (id) => { setEditing(null); await act(() => api.deleteExpense(token, id)) }}
        />
      )}
    </div>
  )
}
