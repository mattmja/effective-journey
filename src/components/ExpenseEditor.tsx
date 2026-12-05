import { useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { expenseOwed, expenseTotal, subtotal, validateExpense } from '../lib/expense'
import { uid, today } from '../lib/id'
import { COMMON_CURRENCIES, formatMoney, parseAmount, toInputText } from '../lib/money'
import type { Adjustment, Expense, ExpenseItem, SplitMode, Traveler } from '../types'
import { Icon, Sheet } from './ui'

export const CATEGORIES = [
  { value: 'food', label: 'Food', icon: '🍜' }, { value: 'transport', label: 'Transport', icon: '🚕' }, { value: 'stay', label: 'Stay', icon: '🏨' },
  { value: 'activities', label: 'Activities', icon: '🎟️' }, { value: 'shopping', label: 'Shopping', icon: '🛍️' }, { value: 'other', label: 'Other', icon: '📦' },
]
export const categoryIcon = (c: string) => CATEGORIES.find((x) => x.value === c)?.icon ?? '🧾'

const newItem = (travelers: Traveler[]): ExpenseItem => ({ id: uid(), name: '', amount: 0, mode: 'equal', shares: Object.fromEntries(travelers.map((t) => [t.id, 1])) })

export function newExpense(travelers: Traveler[], opts: { payerId?: string; currency?: string; date?: string }): Expense {
  return { id: uid(), title: '', date: opts.date ?? today(), currency: opts.currency ?? 'IDR', payerId: opts.payerId ?? travelers[0]?.id ?? '', payers: null, category: 'food', notes: '', items: [newItem(travelers)], adjustments: [], rate: null }
}

function AmountInput({ value, currency, onChange, label, placeholder, width = 'w-28' }: { value: number; currency: string; onChange: (n: number) => void; label: string; placeholder?: string; width?: string }) {
  const [text, setText] = useState(value ? toInputText(value, currency) : '')
  useEffect(() => {
    if ((parseAmount(text, currency) ?? 0) !== value) setText(value ? toInputText(value, currency) : '')
  }, [value, currency]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <input aria-label={label} inputMode="decimal" className={`input ${width} shrink-0 text-right tabular-nums`} placeholder={placeholder ?? '0'} value={text}
      onChange={(e) => { setText(e.target.value); onChange(parseAmount(e.target.value, currency) ?? 0) }} />
  )
}

function ItemCard({ item, n, travelers, currency, onChange, onRemove, canRemove }: { item: ExpenseItem; n: number; travelers: Traveler[]; currency: string; onChange: (i: ExpenseItem) => void; onRemove: () => void; canRemove: boolean }) {
  const included = (id: string) => (item.shares[id] ?? 0) > 0
  const setMode = (mode: SplitMode) => {
    const shares: Record<string, number> = {}
    for (const id of Object.keys(item.shares).filter(included)) shares[id] = mode === 'exact' ? 0 : 1
    onChange({ ...item, mode, shares })
  }
  const toggle = (id: string) => {
    const shares = { ...item.shares }
    if (included(id)) delete shares[id]
    else shares[id] = item.mode === 'exact' ? 0 : 1
    onChange({ ...item, shares })
  }
  const exactSum = Object.values(item.shares).reduce((a, b) => a + b, 0)
  return (
    <div className="card space-y-3 p-3">
      <div className="flex items-center gap-2">
        <input aria-label={`Item ${n} name`} className="input min-w-0 flex-1" placeholder="Item, e.g. Dumplings" value={item.name} onChange={(e) => onChange({ ...item, name: e.target.value })} />
        <AmountInput label={`Item ${n} amount`} value={item.amount} currency={currency} onChange={(amount) => onChange({ ...item, amount })} />
        {canRemove && <button className="btn-plain text-secondary" onClick={onRemove} aria-label={`Remove item ${n}`}><Icon.close /></button>}
      </div>
      <div className="flex items-center gap-2">
        <div className="flex-1"><div className="seg" role="tablist" aria-label="How to split this item">
          {(['equal', 'units', 'exact'] as SplitMode[]).map((m) => <button key={m} role="tab" aria-selected={item.mode === m} onClick={() => setMode(m)}>{m === 'equal' ? 'Equal' : m === 'units' ? 'Units' : 'Exact'}</button>)}
        </div></div>
        <button className="btn-plain" onClick={() => onChange({ ...item, shares: Object.fromEntries(travelers.map((t) => [t.id, item.mode === 'exact' ? 0 : 1])) })}>Everyone</button>
      </div>
      <ul className="list overflow-hidden rounded-xl bg-fill">
        {travelers.map((t) => (
          <li key={t.id} className="flex items-center gap-2 pr-2">
            <button role="checkbox" aria-checked={included(t.id)} className="row-btn flex flex-1 items-center gap-3 px-3 py-1" onClick={() => toggle(t.id)}>
              <span aria-hidden className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 ${included(t.id) ? 'border-tint bg-tint text-tint-fg' : 'border-secondary'}`}>{included(t.id) && <Icon.check />}</span>
              <span className={included(t.id) ? 'font-medium' : 'text-secondary'}>{t.name}</span>
            </button>
            {item.mode === 'units' && included(t.id) && (
              <div className="flex items-center" role="group" aria-label={`${t.name} units`}>
                <button className="btn-plain" aria-label={`Fewer for ${t.name}`} onClick={() => onChange({ ...item, shares: { ...item.shares, [t.id]: Math.max(1, item.shares[t.id] - 1) } })}>−</button>
                <span className="w-6 text-center tabular-nums">{item.shares[t.id]}</span>
                <button className="btn-plain" aria-label={`More for ${t.name}`} onClick={() => onChange({ ...item, shares: { ...item.shares, [t.id]: item.shares[t.id] + 1 } })}>+</button>
              </div>
            )}
            {item.mode === 'exact' && included(t.id) && <AmountInput label={`Amount for ${t.name}`} value={item.shares[t.id] ?? 0} currency={currency} width="w-28" onChange={(v) => onChange({ ...item, shares: { ...item.shares, [t.id]: v } })} />}
          </li>
        ))}
      </ul>
      {item.mode === 'exact' && Object.keys(item.shares).length > 0 && (
        <p role="status" className={`footnote ${exactSum === item.amount ? '!text-success' : '!text-danger'}`}>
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
  const multi = !!e.payers
  const name = (id: string) => travelers.find((t) => t.id === id)?.name ?? '?'

  const total = expenseTotal(e)
  const sub = subtotal(e)
  const error = validateExpense(e, travelers.map((t) => t.id))
  const preview = useMemo(() => expenseOwed(e), [e])
  const paidSum = Object.values(e.payers ?? {}).reduce((a, b) => a + b, 0)

  const needsRate = !!homeCurrency && homeCurrency !== e.currency
  async function fetchRate() {
    if (!homeCurrency || !/^[A-Z]{3}$/.test(e.currency)) return
    setRateNote('Fetching rate…')
    try {
      const r = await api.fx(e.currency, homeCurrency, e.date)
      setRateText(String(Number(r.rate.toPrecision(8))))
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
  const addAdj = (label: string, pct?: number) => setE((x) => ({ ...x, adjustments: [...x.adjustments, { id: uid(), label, amount: pct ? Math.round((subtotal(x) * pct) / 100) : 0 }] }))

  async function save() {
    setBusy(true)
    setServerError('')
    const rate = needsRate ? Number(rateText) || null : null
    try {
      await onSave({ ...e, rate, payers: multi ? Object.fromEntries(Object.entries(e.payers!).filter(([, v]) => v > 0)) : null })
    } catch (err) {
      setServerError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <Sheet tall title={readOnly ? 'Expense' : isNew ? 'New expense' : 'Edit expense'} onClose={onClose}
      left={<button className="btn-plain" onClick={onClose}>{readOnly ? 'Close' : 'Cancel'}</button>}
      right={!readOnly ? <button className="btn-plain font-semibold" disabled={!!error || busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button> : undefined}>
      <fieldset disabled={readOnly || busy} className="min-w-0 space-y-3 p-4">
        <div className="card space-y-3 p-3">
          <div><label className="field-label" htmlFor="et">What was it for?</label><input id="et" className="input" placeholder="Dinner at Gudeg Yu Djum" value={e.title} onChange={(ev) => setE({ ...e, title: ev.target.value })} /></div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Category">
            {CATEGORIES.map((c) => <button key={c.value} className="chip" aria-pressed={e.category === c.value} onClick={() => setE({ ...e, category: c.value })}><span aria-hidden className="mr-1">{c.icon}</span>{c.label}</button>)}
          </div>
          <div className="flex gap-3">
            <div className="flex-1"><label className="field-label" htmlFor="ed">Date</label><input id="ed" type="date" className="input" value={e.date} onChange={(ev) => setE({ ...e, date: ev.target.value })} /></div>
            <div className="w-28">
              <label className="field-label" htmlFor="ec">Currency</label>
              <input id="ec" list="currencies" className="input uppercase" maxLength={3} value={e.currency} onChange={(ev) => setE({ ...e, currency: ev.target.value.toUpperCase() })} />
              <datalist id="currencies">{COMMON_CURRENCIES.map((c) => <option key={c} value={c} />)}</datalist>
            </div>
          </div>
        </div>

        <div className="card space-y-3 p-3">
          <div>
            <label className="field-label" htmlFor="ep">{multi ? 'Main payer' : 'Paid by'}</label>
            <select id="ep" className="input" value={e.payerId} onChange={(ev) => setE({ ...e, payerId: ev.target.value })}>{travelers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
          </div>
          <label className="flex min-h-[44px] items-center gap-3">
            <input type="checkbox" className="h-6 w-6 accent-[var(--tint)]" checked={multi} onChange={(ev) => setE({ ...e, payers: ev.target.checked ? { [e.payerId]: total } : null })} />
            <span>Several people paid</span>
          </label>
          {multi && (
            <div className="space-y-2">
              {travelers.map((t) => (
                <div key={t.id} className="flex items-center gap-2"><span className="flex-1">{t.name}</span>
                  <AmountInput label={`Amount paid by ${t.name}`} value={e.payers?.[t.id] ?? 0} currency={e.currency} onChange={(v) => setE({ ...e, payers: { ...e.payers, [t.id]: v } })} />
                </div>
              ))}
              <p role="status" className={`footnote ${paidSum === total ? '!text-success' : '!text-danger'}`}>{paidSum === total ? 'Adds up ✓' : `Paid ${formatMoney(paidSum, e.currency)} of ${formatMoney(total, e.currency)}`}</p>
            </div>
          )}
        </div>

        <h3 className="section-title">Items</h3>
        {e.items.map((it, i) => <ItemCard key={it.id} item={it} n={i + 1} travelers={travelers} currency={e.currency} canRemove={e.items.length > 1} onChange={(v) => setItem(it.id, v)} onRemove={() => setE((x) => ({ ...x, items: x.items.filter((y) => y.id !== it.id) }))} />)}
        <button className="btn-tint btn-block" onClick={() => setE((x) => ({ ...x, items: [...x.items, newItem(travelers)] }))}><Icon.plus /> Add item</button>

        <h3 className="section-title">Tax, service, tip, discount</h3>
        <p className="footnote -mt-1 px-2">Shared in proportion to what each person ordered.</p>
        {e.adjustments.map((a, i) => (
          <div key={a.id} className="flex items-center gap-2">
            <input aria-label={`Extra ${i + 1} label`} className="input min-w-0 flex-1" value={a.label} onChange={(ev) => setAdj(a.id, { ...a, label: ev.target.value })} />
            <AmountInput label={`Extra ${i + 1} amount (negative for a discount)`} value={a.amount} currency={e.currency} onChange={(amount) => setAdj(a.id, { ...a, amount })} placeholder="± amount" />
            <button className="btn-plain text-secondary" onClick={() => setE((x) => ({ ...x, adjustments: x.adjustments.filter((y) => y.id !== a.id) }))} aria-label={`Remove extra ${i + 1}`}><Icon.close /></button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          {([['Tax 10%', 10], ['Tax 11%', 11], ['Service 5%', 5], ['Service 10%', 10]] as [string, number][]).map(([l, p]) => <button key={l} className="chip" onClick={() => addAdj(l, p)}>+ {l}</button>)}
          <button className="chip" onClick={() => addAdj('Tip')}>+ Tip</button>
          <button className="chip" onClick={() => addAdj('Discount')}>+ Discount (use −)</button>
        </div>

        {needsRate && (
          <div className="card p-3">
            <div className="flex items-center gap-2">
              <label htmlFor="rate" className="whitespace-nowrap">1 {e.currency} =</label>
              <input id="rate" inputMode="decimal" className="input w-32 text-right" value={rateText} onChange={(ev) => setRateText(ev.target.value)} />
              <span>{homeCurrency}</span>
              <button className="btn-plain ml-auto" onClick={fetchRate}>Refresh</button>
            </div>
            <p className="footnote mt-1" role="status">{rateNote || 'Rate on the expense date. Only used for the optional home-currency totals.'}</p>
          </div>
        )}

        <div className="card p-3"><label className="field-label" htmlFor="en">Notes</label><textarea id="en" className="input" rows={2} value={e.notes} onChange={(ev) => setE({ ...e, notes: ev.target.value })} /></div>

        <div className="card space-y-1 p-3" aria-live="polite">
          <div className="flex justify-between"><span className="text-secondary">Items</span><span className="tabular-nums">{formatMoney(sub, e.currency)}</span></div>
          {e.adjustments.length > 0 && <div className="flex justify-between"><span className="text-secondary">Extras</span><span className="tabular-nums">{formatMoney(total - sub, e.currency, { sign: true })}</span></div>}
          <div className="flex justify-between text-lg font-semibold"><span>Total</span><span className="tabular-nums">{formatMoney(total, e.currency)}</span></div>
          <div className="mt-2 border-t border-separator pt-2">
            <p className="footnote mb-1">Who owes what{multi ? '' : ` (paid by ${name(e.payerId)})`}</p>
            {Object.entries(preview.owed).map(([id, v]) => <div key={id} className="flex justify-between"><span>{name(id)}</span><span className="tabular-nums">{formatMoney(v, e.currency)}</span></div>)}
          </div>
        </div>
        {(error || serverError) && <p role="alert" className="text-sm text-danger">{serverError || error}</p>}
        {!readOnly && !isNew && <button className="btn-danger btn-block" onClick={async () => { if (confirm('Delete this expense?')) { setBusy(true); await onDelete(e.id) } }}>Delete expense</button>}
      </fieldset>
    </Sheet>
  )
}
