import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { expenseOwed, expenseTotal, subtotal, validateExpense } from '../lib/expense'
import { COMMON_CURRENCIES, formatMoney, parseAmount, toInputText } from '../lib/money'
import type { Adjustment, Expense, ExpenseItem, SplitMode, Traveler } from '../types'

const uid = () => (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/[^a-z0-9-]/gi, '').toLowerCase().slice(0, 24)

export function newExpense(travelers: Traveler[], opts: { payerId?: string; currency?: string; date?: string }): Expense {
  return {
    id: uid(), title: '', date: opts.date ?? new Date().toISOString().slice(0, 10), currency: opts.currency ?? 'IDR',
    payerId: opts.payerId ?? travelers[0]?.id ?? '', category: '', notes: '',
    items: [newItem(travelers)], adjustments: [], rate: null,
  }
}

const newItem = (travelers: Traveler[]): ExpenseItem => ({
  id: uid(), name: '', amount: 0, mode: 'equal', shares: Object.fromEntries(travelers.map((t) => [t.id, 1])),
})

function AmountInput({ value, currency, onChange, placeholder, disabled }: { value: number; currency: string; onChange: (n: number) => void; placeholder?: string; disabled?: boolean }) {
  const [text, setText] = useState(value ? toInputText(value, currency) : '')
  // keep in sync if the value changes from outside (e.g. currency switch)
  useEffect(() => {
    if ((parseAmount(text, currency) ?? 0) !== value) setText(value ? toInputText(value, currency) : '')
  }, [value, currency]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <input
      inputMode="decimal"
      disabled={disabled}
      className="w-24 shrink-0 rounded border border-slate-300 p-1 text-right"
      placeholder={placeholder ?? '0'}
      value={text}
      onChange={(e) => {
        setText(e.target.value)
        onChange(parseAmount(e.target.value, currency) ?? 0)
      }}
    />
  )
}

function ItemCard({ item, travelers, currency, onChange, onRemove, canRemove }: {
  item: ExpenseItem; travelers: Traveler[]; currency: string; onChange: (i: ExpenseItem) => void; onRemove: () => void; canRemove: boolean
}) {
  const included = (id: string) => (item.shares[id] ?? 0) > 0
  const setMode = (mode: SplitMode) => {
    const ids = Object.keys(item.shares).filter(included)
    const shares: Record<string, number> = {}
    for (const id of ids) shares[id] = mode === 'exact' ? 0 : 1
    onChange({ ...item, mode, shares })
  }
  const toggle = (id: string) => {
    const shares = { ...item.shares }
    if (included(id)) delete shares[id]
    else shares[id] = item.mode === 'exact' ? 0 : 1
    onChange({ ...item, shares })
  }
  const exactSum = Object.values(item.shares).reduce((a, b) => a + b, 0)
  const ownersCount = Object.keys(item.shares).filter(included).length

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-2">
      <div className="flex items-center gap-2">
        <input className="min-w-0 flex-1 rounded border border-slate-300 p-1" placeholder="Item (e.g. Dumplings)" value={item.name} onChange={(e) => onChange({ ...item, name: e.target.value })} />
        <AmountInput value={item.amount} currency={currency} onChange={(amount) => onChange({ ...item, amount })} />
        {canRemove && <button onClick={onRemove} className="px-1 text-slate-400 hover:text-red-600" aria-label="Remove item">✕</button>}
      </div>
      <div className="mt-2 flex items-center gap-1 text-xs">
        <span className="text-slate-500">Split:</span>
        {(['equal', 'units', 'exact'] as SplitMode[]).map((m) => (
          <button key={m} onClick={() => setMode(m)} className={`rounded-full px-2 py-0.5 ${item.mode === m ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-600'}`}>
            {m === 'equal' ? 'Equally' : m === 'units' ? 'By units' : 'Exact amounts'}
          </button>
        ))}
        <button className="ml-auto text-teal-700" onClick={() => onChange({ ...item, shares: Object.fromEntries(travelers.map((t) => [t.id, item.mode === 'exact' ? 0 : 1])) })}>
          Everyone
        </button>
      </div>
      <div className="mt-2 space-y-1">
        {travelers.map((t) => (
          <div key={t.id} className="flex items-center gap-2">
            <button onClick={() => toggle(t.id)} className={`flex-1 rounded px-2 py-1 text-left text-sm ${included(t.id) ? 'bg-teal-50 font-medium text-teal-800' : 'bg-slate-50 text-slate-400'}`}>
              {included(t.id) ? '✓' : '○'} {t.name}
            </button>
            {item.mode === 'units' && included(t.id) && (
              <div className="flex items-center gap-1">
                <button className="h-7 w-7 rounded bg-slate-100" onClick={() => onChange({ ...item, shares: { ...item.shares, [t.id]: Math.max(1, item.shares[t.id] - 1) } })}>−</button>
                <span className="w-6 text-center text-sm">{item.shares[t.id]}</span>
                <button className="h-7 w-7 rounded bg-slate-100" onClick={() => onChange({ ...item, shares: { ...item.shares, [t.id]: item.shares[t.id] + 1 } })}>+</button>
              </div>
            )}
            {item.mode === 'exact' && included(t.id) && (
              <AmountInput value={item.shares[t.id] ?? 0} currency={currency} onChange={(n) => onChange({ ...item, shares: { ...item.shares, [t.id]: n } })} />
            )}
          </div>
        ))}
      </div>
      {item.mode === 'exact' && ownersCount > 0 && (
        <p className={`mt-1 text-xs ${exactSum === item.amount ? 'text-teal-700' : 'text-red-600'}`}>
          {exactSum === item.amount ? 'Adds up ✓' : `Assigned ${formatMoney(exactSum, currency)} of ${formatMoney(item.amount, currency)}`}
        </p>
      )}
    </div>
  )
}

interface Props {
  token: string
  initial: Expense
  isNew: boolean
  travelers: Traveler[]
  homeCurrency: string | null
  readOnly: boolean
  onClose: () => void
  onSave: (e: Expense) => Promise<void>
  onDelete: (id: string) => Promise<void>
}

export default function ExpenseEditor({ initial, isNew, travelers, homeCurrency, readOnly, onClose, onSave, onDelete }: Props) {
  const [e, setE] = useState<Expense>(initial)
  const [rateText, setRateText] = useState(initial.rate ? String(initial.rate) : '')
  const [rateNote, setRateNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [serverError, setServerError] = useState('')
  const name = (id: string) => travelers.find((t) => t.id === id)?.name ?? '?'

  const error = validateExpense(e, travelers.map((t) => t.id))
  const preview = useMemo(() => expenseOwed(e), [e])
  const total = expenseTotal(e)
  const sub = subtotal(e)

  // Optional: fetch the home-currency rate for the expense date
  const needsRate = !!homeCurrency && homeCurrency !== e.currency
  async function fetchRate() {
    if (!homeCurrency || !/^[A-Z]{3}$/.test(e.currency)) return
    setRateNote('Fetching rate…')
    try {
      const r = await api.fx(e.currency, homeCurrency, e.date)
      setRateText(String(Number(r.rate.toPrecision(8))))
      setE((x) => ({ ...x, rate: r.rate }))
      setRateNote(`${r.source}, ${r.date}`)
    } catch (err) {
      setRateNote((err as Error).message)
    }
  }
  useEffect(() => {
    if (needsRate && !readOnly && (isNew || !initial.rate)) fetchRate()
  }, [e.currency, e.date, homeCurrency]) // eslint-disable-line react-hooks/exhaustive-deps

  const setItem = (id: string, it: ExpenseItem) => setE((x) => ({ ...x, items: x.items.map((i) => (i.id === id ? it : i)) }))
  const setAdj = (id: string, a: Adjustment) => setE((x) => ({ ...x, adjustments: x.adjustments.map((i) => (i.id === id ? a : i)) }))
  const addAdj = (label: string, pct?: number) =>
    setE((x) => ({ ...x, adjustments: [...x.adjustments, { id: uid(), label, amount: pct ? Math.round((subtotal(x) * pct) / 100) : 0 }] }))

  async function save() {
    setBusy(true)
    setServerError('')
    try {
      await onSave({ ...e, rate: needsRate ? Number(rateText) || null : null })
    } catch (err) {
      setServerError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-50">
      <header className="flex items-center gap-2 bg-teal-700 px-3 py-2 text-white">
        <button onClick={onClose} className="px-1 text-lg" aria-label="Close">✕</button>
        <h2 className="flex-1 font-semibold">{readOnly ? 'Expense' : isNew ? 'New expense' : 'Edit expense'}</h2>
        {!readOnly && (
          <button disabled={!!error || busy} onClick={save} className="rounded bg-white px-3 py-1 text-sm font-medium text-teal-800 disabled:opacity-40">
            {busy ? 'Saving…' : 'Save'}
          </button>
        )}
      </header>
      <fieldset disabled={readOnly || busy} className="min-w-0 min-h-0 w-full flex-1 space-y-3 overflow-y-auto p-3">
        <input className="w-full rounded border border-slate-300 p-2 text-lg" placeholder="What was it for? (e.g. Dinner at Gudeg Yu Djum)" value={e.title} onChange={(ev) => setE({ ...e, title: ev.target.value })} />
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs text-slate-500">Date
            <input type="date" className="mt-0.5 w-full rounded border border-slate-300 p-2 text-base text-slate-900" value={e.date} onChange={(ev) => setE({ ...e, date: ev.target.value })} />
          </label>
          <label className="text-xs text-slate-500">Currency
            <input list="currencies" className="mt-0.5 w-full rounded border border-slate-300 p-2 text-base uppercase text-slate-900" maxLength={3} value={e.currency} onChange={(ev) => setE({ ...e, currency: ev.target.value.toUpperCase() })} />
            <datalist id="currencies">{COMMON_CURRENCIES.map((c) => <option key={c} value={c} />)}</datalist>
          </label>
        </div>
        <label className="block text-xs text-slate-500">Paid by
          <select className="mt-0.5 w-full rounded border border-slate-300 p-2 text-base text-slate-900" value={e.payerId} onChange={(ev) => setE({ ...e, payerId: ev.target.value })}>
            {travelers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>

        <h3 className="pt-1 text-sm font-semibold text-slate-700">Items</h3>
        {e.items.map((it) => (
          <ItemCard key={it.id} item={it} travelers={travelers} currency={e.currency} canRemove={e.items.length > 1} onChange={(n) => setItem(it.id, n)} onRemove={() => setE((x) => ({ ...x, items: x.items.filter((i) => i.id !== it.id) }))} />
        ))}
        <button className="w-full rounded border border-dashed border-teal-400 p-2 text-sm text-teal-700" onClick={() => setE((x) => ({ ...x, items: [...x.items, newItem(travelers)] }))}>+ Add item</button>

        <h3 className="pt-1 text-sm font-semibold text-slate-700">Tax, service, tip, discount <span className="font-normal text-slate-500">(shared in proportion to what each person ordered)</span></h3>
        {e.adjustments.map((a) => (
          <div key={a.id} className="flex items-center gap-2">
            <input className="min-w-0 flex-1 rounded border border-slate-300 p-1" value={a.label} onChange={(ev) => setAdj(a.id, { ...a, label: ev.target.value })} />
            <AmountInput value={a.amount} currency={e.currency} onChange={(amount) => setAdj(a.id, { ...a, amount })} placeholder="± amount" />
            <button className="px-1 text-slate-400 hover:text-red-600" onClick={() => setE((x) => ({ ...x, adjustments: x.adjustments.filter((i) => i.id !== a.id) }))}>✕</button>
          </div>
        ))}
        <div className="flex flex-wrap gap-1 text-xs">
          {[['Tax 10%', 10], ['Tax 11%', 11], ['Service 5%', 5], ['Service 10%', 10]].map(([l, p]) => (
            <button key={l} className="rounded-full bg-slate-100 px-2 py-1" onClick={() => addAdj(l as string, p as number)}>+ {l}</button>
          ))}
          <button className="rounded-full bg-slate-100 px-2 py-1" onClick={() => addAdj('Tip')}>+ Tip</button>
          <button className="rounded-full bg-slate-100 px-2 py-1" onClick={() => addAdj('Discount')}>+ Discount (use −)</button>
        </div>

        {needsRate && (
          <div className="rounded-lg bg-amber-50 p-2 text-sm">
            <div className="flex items-center gap-2">
              <span>1 {e.currency} =</span>
              <input inputMode="decimal" className="w-28 rounded border border-slate-300 p-1" value={rateText} onChange={(ev) => setRateText(ev.target.value)} />
              <span>{homeCurrency}</span>
              <button className="ml-auto text-teal-700 underline" onClick={fetchRate}>Refresh</button>
            </div>
            <p className="mt-1 text-xs text-slate-500">{rateNote || 'Rate on the expense date. Optional, only used for the home-currency totals.'}</p>
          </div>
        )}

        <label className="block text-xs text-slate-500">Notes
          <textarea rows={2} className="mt-0.5 w-full rounded border border-slate-300 p-2 text-base text-slate-900" value={e.notes} onChange={(ev) => setE({ ...e, notes: ev.target.value })} />
        </label>

        <div className="rounded-lg bg-white p-3 shadow-sm">
          <div className="flex justify-between text-sm"><span className="text-slate-500">Items</span><span>{formatMoney(sub, e.currency)}</span></div>
          {e.adjustments.length > 0 && <div className="flex justify-between text-sm"><span className="text-slate-500">Extras</span><span>{formatMoney(total - sub, e.currency, { sign: true })}</span></div>}
          <div className="flex justify-between font-semibold"><span>Total, paid by {name(e.payerId)}</span><span>{formatMoney(total, e.currency)}</span></div>
          <div className="mt-2 border-t pt-2 text-sm">
            {Object.entries(preview.owed).map(([id, v]) => (
              <div key={id} className="flex justify-between"><span>{name(id)}</span><span>{formatMoney(v, e.currency)}</span></div>
            ))}
          </div>
        </div>
        {(error || serverError) && <p className="text-sm text-red-600">{serverError || error}</p>}
        {!readOnly && !isNew && (
          <button className="w-full p-2 text-sm text-red-600" onClick={async () => { if (confirm('Delete this expense?')) { setBusy(true); await onDelete(e.id) } }}>Delete expense</button>
        )}
        <div className="h-16" />
      </fieldset>
    </div>
  )
}
