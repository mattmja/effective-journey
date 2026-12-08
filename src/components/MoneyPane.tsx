import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { balances, combinedNet, expenseOwed, expenseTotal, paidBy, settleUp, type Transfer } from '../lib/expense'
import { useMe } from '../lib/useMe'
import { today, uid } from '../lib/id'
import { COMMON_CURRENCIES, convertMinor, formatMoney, parseAmount, toInputText } from '../lib/money'
import type { Expense, Payment, Traveler, TripMeta } from '../types'
import { Segmented } from './ui'
import ExpenseEditor, { CATEGORIES, categoryIcon, newExpense } from './ExpenseEditor'
import { settleText } from '../lib/exporters'
import { shareText } from '../lib/share'
import { Icon, Sheet, useToast } from './ui'

function Converter() {
  const [from, setFrom] = useState('USD')
  const [to, setTo] = useState('IDR')
  const [amt, setAmt] = useState('10')
  const [rate, setRate] = useState<{ rate: number; source: string; date: string } | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let dead = false
    setErr('')
    api.fx(from, to, today()).then((r) => !dead && setRate(r)).catch((e) => { if (!dead) { setRate(null); setErr((e as Error).message) } })
    return () => { dead = true }
  }, [from, to])
  const n = Number(amt.replace(/,/g, ''))
  const out = rate && Number.isFinite(n) ? n * rate.rate : null
  const fmt = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: v < 1 ? 4 : 2 })
  return (
    <div className="card space-y-2 p-3">
      <div className="flex gap-2">
        <input className="input flex-1" inputMode="decimal" aria-label="Amount to convert" value={amt} onChange={(e) => setAmt(e.target.value)} />
        <select className="input !w-24" aria-label="From currency" value={from} onChange={(e) => setFrom(e.target.value)}>{COMMON_CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
        <button className="btn-tint" aria-label="Swap currencies" onClick={() => { setFrom(to); setTo(from) }}>⇄</button>
        <select className="input !w-24" aria-label="To currency" value={to} onChange={(e) => setTo(e.target.value)}>{COMMON_CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
      </div>
      <p className="px-1" role="status">{out !== null ? <><b>{fmt(n)} {from} ≈ {fmt(out)} {to}</b> <span className="footnote">· {rate!.source}, {rate!.date}</span></> : err ? <span className="text-danger">{err}</span> : <span className="footnote">Getting the rate…</span>}</p>
    </div>
  )
}

interface Props {
  token: string
  trip: TripMeta
  travelers: Traveler[]
  expenses: Expense[]
  payments: Payment[]
  act: (request: () => Promise<unknown>) => Promise<void>
}

function PaymentSheet({ p, travelers, canEdit, onSave, onDelete, onClose }: { p: Payment; travelers: Traveler[]; canEdit: boolean; onSave: (p: Payment) => void; onDelete: () => void; onClose: () => void }) {
  const [d, setD] = useState(p)
  const [text, setText] = useState(toInputText(p.amount, p.currency))
  const amount = parseAmount(text, d.currency)
  const valid = !!amount && amount > 0 && d.fromId !== d.toId
  return (
    <Sheet title="Payment" onClose={onClose} left={<button className="btn-plain" onClick={onClose}>{canEdit ? 'Cancel' : 'Close'}</button>} right={canEdit ? <button className="btn-plain font-semibold" disabled={!valid} onClick={() => { onSave({ ...d, amount: amount! }); onClose() }}>Save</button> : undefined}>
      <fieldset disabled={!canEdit} className="min-w-0 space-y-3 p-4">
        <div className="card space-y-3 p-3">
          <div><label className="field-label" htmlFor="pf">From</label><select id="pf" className="input" value={d.fromId} onChange={(e) => setD({ ...d, fromId: e.target.value })}>{travelers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
          <div><label className="field-label" htmlFor="pt">To</label><select id="pt" className="input" value={d.toId} onChange={(e) => setD({ ...d, toId: e.target.value })}>{travelers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></div>
          <div className="flex gap-3">
            <div className="flex-1"><label className="field-label" htmlFor="pa">Amount ({d.currency})</label><input id="pa" inputMode="decimal" className="input text-right" value={text} onChange={(e) => setText(e.target.value)} /></div>
            <div className="flex-1"><label className="field-label" htmlFor="pd">Date</label><input id="pd" type="date" className="input" value={d.date} onChange={(e) => setD({ ...d, date: e.target.value })} /></div>
          </div>
          {d.fromId === d.toId && <p role="alert" className="text-sm text-danger">Choose two different people.</p>}
        </div>
        {canEdit && <button className="btn-danger btn-block" onClick={() => { onDelete(); onClose() }}>Delete payment</button>}
      </fieldset>
    </Sheet>
  )
}

function BalanceCard({ title, cur, net, travelers, myId, canEdit, onPaid }: { title: string; cur: string; net: Record<string, number>; travelers: Traveler[]; myId: string; canEdit: boolean; onPaid: (t: Transfer, cur: string) => void }) {
  const transfers = settleUp(net)
  const name = (id: string) => travelers.find((t) => t.id === id)?.name ?? '?'
  return (
    <div className="card mb-2 p-3">
      <h3 className="mb-1 font-semibold">{title}</h3>
      {travelers.map((t) => {
        const v = net[t.id] ?? 0
        return (
          <div key={t.id} className="flex justify-between py-0.5">
            <span className={t.id === myId ? 'font-semibold' : ''}>{t.name}{t.id === myId && ' (you)'}</span>
            <span className={`tabular-nums ${v > 0 ? 'text-success' : v < 0 ? 'text-danger' : 'text-secondary'}`}>{v === 0 ? 'settled' : `${v > 0 ? 'gets back ' : 'owes '}${formatMoney(Math.abs(v), cur)}`}</span>
          </div>
        )
      })}
      <div className="mt-2 border-t border-separator pt-2">
        {transfers.length === 0 ? <p className="text-success">✓ All settled in {cur}</p> : (
          <>
            <p className="footnote mb-1">Suggested payments ({transfers.length})</p>
            {transfers.map((tr, i) => (
              <div key={i} className={`flex items-center gap-2 rounded-lg px-2 ${tr.from === myId || tr.to === myId ? 'bg-fill' : ''}`}>
                <span className="flex-1 py-1"><b>{name(tr.from)}</b> pays <b>{name(tr.to)}</b> <span className="tabular-nums">{formatMoney(tr.amount, cur)}</span></span>
                {canEdit && <button className="btn-tint" aria-label={`Mark ${name(tr.from)} paying ${name(tr.to)} ${formatMoney(tr.amount, cur)} as paid`} onClick={() => onPaid(tr, cur)}>Paid</button>}
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  )
}

export default function MoneyPane({ token, trip, travelers, expenses, payments, act }: Props) {
  const canEdit = trip.canEdit
  const toast = useToast()
  const [myId, setMe] = useMe(token, travelers)
  const [editing, setEditing] = useState<{ expense: Expense; isNew: boolean } | null>(null)
  const [editingPayment, setEditingPayment] = useState<Payment | null>(null)
  const [newName, setNewName] = useState('')
  const [showPeople, setShowPeople] = useState(false)
  const name = (id: string) => travelers.find((t) => t.id === id)?.name ?? '?'
  const peopleOpen = showPeople || travelers.length < 2

  const currencies = useMemo(() => [...new Set([...expenses.map((e) => e.currency), ...payments.map((p) => p.currency)])], [expenses, payments])
  const lastCurrency = expenses.at(-1)?.currency
  const home = trip.homeCurrency

  // Settle everything in one currency (one payment per person) instead of per currency
  const [settleMode, setSettleMode] = useState<'each' | 'one'>(() => (localStorage.getItem(`settle.${token}`) as 'each' | 'one') || 'each')
  const [target, setTarget] = useState(() => localStorage.getItem(`settleIn.${token}`) || home || lastCurrency || 'IDR')
  const [fx, setFx] = useState<Record<string, number | null>>({})
  const oneMode = settleMode === 'one' && currencies.length > 1
  useEffect(() => {
    if (!oneMode) return
    for (const cur of currencies) {
      if (cur === target || `${cur}>${target}` in fx) continue
      setFx((f) => ({ ...f, [`${cur}>${target}`]: null }))
      api.fx(cur, target, today()).then((r) => setFx((f) => ({ ...f, [`${cur}>${target}`]: r.rate }))).catch(() => {})
    }
  }, [oneMode, target, currencies.join()]) // eslint-disable-line react-hooks/exhaustive-deps
  const combined = useMemo(() => (oneMode ? combinedNet(expenses, payments, target, (cur, stored) => (target === home && stored ? stored : fx[`${cur}>${target}`] ?? null)) : null), [oneMode, expenses, payments, target, home, fx])
  const markPaid = (tr: Transfer, cur: string) => act(() => api.savePayment(token, { id: uid(), fromId: tr.from, toId: tr.to, amount: tr.amount, currency: cur, date: today(), rate: cur === home ? 1 : expenses.findLast((e) => e.currency === cur)?.rate ?? null }))

  // Quick add: "I paid X for everyone, split equally"
  const [qa, setQa] = useState({ title: '', amount: '', currency: '' })
  const qaCurrency = qa.currency || lastCurrency || home || 'IDR'
  const qaAmount = parseAmount(qa.amount, qaCurrency)
  async function quickAdd() {
    if (!qaAmount || qaAmount <= 0) return
    const payer = myId || travelers[0].id
    const e: Expense = { ...newExpense(travelers, { payerId: payer, currency: qaCurrency, date: today() }), title: qa.title.trim() || 'Quick expense', category: 'other' }
    e.items = [{ id: uid(), name: e.title, amount: qaAmount, mode: 'equal', shares: Object.fromEntries(travelers.map((t) => [t.id, 1])) }]
    setQa({ title: '', amount: '', currency: qaCurrency })
    if (home) e.rate = qaCurrency === home ? 1 : await api.fx(qaCurrency, home, e.date).then((r) => r.rate).catch(() => null)
    act(() => api.saveExpense(token, e))
    toast(`Added ${formatMoney(qaAmount, qaCurrency)}`)
  }

  async function addTraveler() {
    const n = newName.trim()
    if (!n) return
    setNewName('')
    await act(() => api.addTraveler(token, n))
  }

  const homeSummary = useMemo(() => {
    if (!home) return null
    let missing = 0
    const conv = (amount: number, cur: string, rate: number | null) => (cur === home ? amount : rate ? convertMinor(amount, cur, home, rate) : (missing++, 0))
    const net: Record<string, number> = {}
    let total = 0
    for (const e of expenses) {
      const { owed, unassigned } = expenseOwed(e)
      total += conv(expenseTotal(e) - unassigned, e.currency, e.rate)
      for (const [id, v] of Object.entries(paidBy(e))) net[id] = (net[id] ?? 0) + conv(v, e.currency, e.rate)
      for (const [id, v] of Object.entries(owed)) net[id] = (net[id] ?? 0) - conv(v, e.currency, e.rate)
    }
    for (const p of payments) {
      const v = conv(p.amount, p.currency, p.rate)
      net[p.fromId] = (net[p.fromId] ?? 0) + v
      net[p.toId] = (net[p.toId] ?? 0) - v
    }
    return { total, net, missing }
  }, [home, expenses, payments])

  const byCategory = useMemo(() => {
    const m = new Map<string, Map<string, number>>() // currency -> category -> total
    for (const e of expenses) {
      const c = m.get(e.currency) ?? new Map<string, number>()
      c.set(e.category || 'other', (c.get(e.category || 'other') ?? 0) + expenseTotal(e))
      m.set(e.currency, c)
    }
    return m
  }, [expenses])

  const byDate = useMemo(() => {
    const m = new Map<string, Expense[]>()
    for (const e of [...expenses].sort((a, b) => b.date.localeCompare(a.date))) m.set(e.date, [...(m.get(e.date) ?? []), e])
    return [...m]
  }, [expenses])

  const addExpense = () => setEditing({ expense: newExpense(travelers, { payerId: myId || travelers[0]?.id, currency: lastCurrency ?? home ?? 'IDR', date: today() }), isNew: true })

  if (!travelers.length) {
    return (
      <div className="space-y-3 p-4">
        <h2 className="text-xl font-semibold">Who is on this trip?</h2>
        <p className="text-secondary">Add everyone who shares costs. You can add more later.</p>
        {canEdit ? (
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); addTraveler() }}>
            <label htmlFor="tn" className="sr-only">Name</label>
            <input id="tn" className="input flex-1" placeholder="Name" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} />
            <button className="btn" disabled={!newName.trim()}>Add</button>
          </form>
        ) : <p className="footnote">Nobody has been added yet.</p>}
      </div>
    )
  }

  return (
    <div className="space-y-2 p-3 pb-8">
      <div className="card flex items-center gap-2 p-2 pl-4">
        <label htmlFor="iam" className="text-secondary">I am</label>
        <select id="iam" className="input flex-1" value={myId} onChange={(e) => setMe(e.target.value)}>
          <option value="">Choose…</option>
          {travelers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <button className="btn-plain" aria-expanded={peopleOpen} onClick={() => setShowPeople(!peopleOpen)}>{peopleOpen ? 'Done' : 'People'}</button>
      </div>

      {peopleOpen && (
        <div className="card list overflow-hidden">
          {travelers.map((t) => (
            <div key={t.id} className="flex items-center pl-4">
              <span className="flex-1">{t.name}</span>
              {canEdit && <>
                <button className="btn-plain" onClick={() => { const n = prompt('Rename', t.name); if (n?.trim()) act(() => api.renameTraveler(token, t.id, n.trim())) }} aria-label={`Rename ${t.name}`}>Rename</button>
                <button className="btn-danger" onClick={() => confirm(`Remove ${t.name}?`) && act(() => api.deleteTraveler(token, t.id))} aria-label={`Remove ${t.name}`}>Remove</button>
              </>}
            </div>
          ))}
          {canEdit && (
            <form className="flex gap-2 p-2" onSubmit={(e) => { e.preventDefault(); addTraveler() }}>
              <label htmlFor="tn2" className="sr-only">Add a person</label>
              <input id="tn2" className="input flex-1" placeholder="Add a person" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} />
              <button className="btn" disabled={!newName.trim()}>Add</button>
            </form>
          )}
          {canEdit && (
            <div className="p-3">
              <label className="field-label" htmlFor="home">Home currency for totals (optional)</label>
              <select id="home" className="input" value={home ?? ''} onChange={(e) => act(() => api.updateTrip(token, { homeCurrency: e.target.value || null }))}>
                <option value="">None, settle per currency only</option>
                {COMMON_CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          )}
        </div>
      )}

      <h2 className="section-title">Currency converter</h2>
      <Converter />

      <div className="flex items-end justify-between">
        <h2 className="section-title">Balances</h2>
        {currencies.length > 0 && <button className="btn-plain mr-2 text-tint" onClick={async () => { const text = oneMode && combined ? [`*${trip.title}: settle up in ${target}*`, '', ...settleUp(combined.net).map((t) => `• ${name(t.from)} pays ${name(t.to)} ${formatMoney(t.amount, target)}`)].join('\n') : settleText(trip, travelers, expenses, payments); const r = await shareText(trip.title, text); if (r === 'copied') toast('Balances copied'); if (r === 'failed') toast("Couldn't share") }}><Icon.share /> Share</button>}
      </div>
      {currencies.length === 0 && <p className="card p-4 text-center text-secondary">Add an expense to see who owes whom.</p>}
      {currencies.length > 1 && (
        <div className="space-y-2">
          <Segmented label="How to settle" value={settleMode} onChange={(v) => { setSettleMode(v); localStorage.setItem(`settle.${token}`, v) }} options={[{ value: 'each', label: 'Each currency' }, { value: 'one', label: 'All in one currency' }]} />
          {oneMode && (
            <div className="card flex items-center gap-2 p-2 pl-4">
              <label htmlFor="settle-in" className="flex-1">Settle everything in</label>
              <select id="settle-in" className="input !w-28" value={target} onChange={(e) => { setTarget(e.target.value); localStorage.setItem(`settleIn.${token}`, e.target.value) }}>
                {[...new Set([...currencies, ...(home ? [home] : []), ...COMMON_CURRENCIES])].map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
          )}
        </div>
      )}
      {oneMode && combined && (
        <>
          <BalanceCard title={`All currencies in ${target}`} cur={target} net={combined.net} travelers={travelers} myId={myId} canEdit={canEdit} onPaid={markPaid} />
          <p className="footnote px-2">{target === home ? "Uses each expense's own rate where it has one, otherwise today's rate." : "Uses today's exchange rates."} Payments marked here are recorded in {target}.{combined.missing ? ` ${combined.missing} amount(s) are left out until a rate is available.` : ''}</p>
        </>
      )}
      {!oneMode && currencies.map((cur) => <BalanceCard key={cur} title={cur} cur={cur} net={balances(expenses, payments, cur)} travelers={travelers} myId={myId} canEdit={canEdit} onPaid={markPaid} />)}
      {home && homeSummary && currencies.length > 0 && (
        <div className="card p-3">
          <h3 className="font-semibold">≈ in {home}</h3>
          <p className="footnote mb-1">Using each expense's rate on its date. For information only.</p>
          <div className="flex justify-between"><span>Trip total</span><span className="tabular-nums">{formatMoney(homeSummary.total, home)}</span></div>
          {travelers.map((t) => <div key={t.id} className="flex justify-between text-secondary"><span>{t.name} net</span><span className="tabular-nums">{formatMoney(homeSummary.net[t.id] ?? 0, home, { sign: true })}</span></div>)}
          {homeSummary.missing > 0 && <p className="mt-1 text-sm text-warn">{homeSummary.missing} amount(s) have no exchange rate yet and are left out. Open them and tap Refresh.</p>}
        </div>
      )}

      {byCategory.size > 0 && (
        <>
          <h2 className="section-title">Spending by category</h2>
          <div className="card list overflow-hidden">
            {[...byCategory].map(([cur, cats]) => (
              <div key={cur} className="p-3">
                <div className="mb-1 font-semibold">{cur}</div>
                {[...cats].sort((a, b) => b[1] - a[1]).map(([c, v]) => (
                  <div key={c} className="flex justify-between py-0.5"><span><span aria-hidden>{categoryIcon(c)}</span> {CATEGORIES.find((x) => x.value === c)?.label ?? 'Other'}</span><span className="tabular-nums">{formatMoney(v, cur)}</span></div>
                ))}
              </div>
            ))}
          </div>
        </>
      )}

      <div className="flex items-end justify-between">
        <h2 className="section-title">Expenses</h2>
        {canEdit && <button className="btn" onClick={addExpense} aria-label="Add expense"><Icon.plus /> Add</button>}
      </div>
      {canEdit && (
        <form className="card space-y-2 p-3" onSubmit={(e) => { e.preventDefault(); quickAdd() }} aria-label="Quick add">
          <div className="flex items-center justify-between"><span className="font-semibold">Quick add</span><span className="footnote">{myId ? 'You' : name(travelers[0].id)} paid, split equally between all {travelers.length}</span></div>
          <div className="flex gap-2">
            <label htmlFor="qa-t" className="sr-only">What for</label>
            <input id="qa-t" className="input min-w-0 flex-1" placeholder="What for? (snacks, parking…)" value={qa.title} maxLength={200} onChange={(e) => setQa({ ...qa, title: e.target.value })} />
          </div>
          <div className="flex gap-2">
            <label htmlFor="qa-a" className="sr-only">Amount</label>
            <input id="qa-a" className="input min-w-0 flex-1 text-right tabular-nums" inputMode="decimal" placeholder="Amount" value={qa.amount} onChange={(e) => setQa({ ...qa, amount: e.target.value })} />
            <label htmlFor="qa-c" className="sr-only">Currency</label>
            <select id="qa-c" className="input !w-24" value={qaCurrency} onChange={(e) => setQa({ ...qa, currency: e.target.value })}>{[...new Set([qaCurrency, ...currencies, ...COMMON_CURRENCIES])].map((c) => <option key={c}>{c}</option>)}</select>
            <button className="btn" disabled={!qaAmount || qaAmount <= 0}>Add</button>
          </div>
        </form>
      )}
      {expenses.length === 0 && <p className="card p-4 text-center text-secondary">No expenses yet.</p>}
      {byDate.map(([date, list]) => (
        <div key={date}>
          <h3 className="section-title !mt-3">{new Date(date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</h3>
          <ul className="card list overflow-hidden">
            {list.map((e) => {
              const mine = myId ? expenseOwed(e).owed[myId] : undefined
              const payers = Object.keys(paidBy(e))
              return (
                <li key={e.id}>
                  <button className="row-btn flex items-center gap-3 px-4 py-2" onClick={() => setEditing({ expense: e, isNew: false })}>
                    <span aria-hidden className="text-2xl">{categoryIcon(e.category)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{e.title}</span>
                      <span className="footnote block truncate">{payers.length > 1 ? `${payers.length} people paid` : `${name(payers[0])} paid`} · {e.items.length} item{e.items.length === 1 ? '' : 's'}</span>
                    </span>
                    <span className="text-right">
                      <span className="block font-medium tabular-nums">{formatMoney(expenseTotal(e), e.currency)}</span>
                      {mine !== undefined && <span className="footnote block tabular-nums">your share {formatMoney(mine, e.currency)}</span>}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      ))}

      {payments.length > 0 && (
        <>
          <h2 className="section-title">Payments between people</h2>
          <ul className="card list overflow-hidden">
            {[...payments].reverse().map((p) => (
              <li key={p.id}>
                <button className="row-btn flex items-center gap-2 px-4 py-2" onClick={() => setEditingPayment(p)} aria-label={`${name(p.fromId)} paid ${name(p.toId)} ${formatMoney(p.amount, p.currency)} on ${p.date}. Open`}>
                  <span className="flex-1"><b>{name(p.fromId)}</b> → <b>{name(p.toId)}</b><span className="footnote block">{p.date}</span></span>
                  <span className="tabular-nums">{formatMoney(p.amount, p.currency)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {editing && (
        <ExpenseEditor token={token} initial={editing.expense} isNew={editing.isNew} travelers={travelers} homeCurrency={home} readOnly={!canEdit}
          onClose={() => setEditing(null)}
          onSave={async (e) => { await api.saveExpense(token, e); setEditing(null); await act(async () => {}) }}
          onDelete={async (id) => { setEditing(null); await act(() => api.deleteExpense(token, id)) }} />
      )}
      {editingPayment && <PaymentSheet p={editingPayment} travelers={travelers} canEdit={canEdit} onSave={(p) => act(() => api.savePayment(token, p))} onDelete={() => act(() => api.deletePayment(token, editingPayment.id))} onClose={() => setEditingPayment(null)} />}
    </div>
  )
}
