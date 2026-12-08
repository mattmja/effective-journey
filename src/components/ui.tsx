import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react'

// ---------- Icons (simple SF-Symbols-like line icons) ----------
const base = { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const
export const Icon = {
  list: () => <svg {...base}><path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" /></svg>,
  map: () => <svg {...base}><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14" /></svg>,
  money: () => <svg {...base}><rect x="3" y="6" width="18" height="12" rx="2" /><circle cx="12" cy="12" r="2.5" /></svg>,
  ticket: () => <svg {...base}><path d="M4 8a2 2 0 0 0 0 4v0a2 2 0 0 1 0 4v2h16v-2a2 2 0 0 1 0-4v0a2 2 0 0 0 0-4V6H4z" /><path d="M14 6v12" strokeDasharray="2 3" /></svg>,
  chevronLeft: () => <svg {...base}><path d="m15 5-7 7 7 7" /></svg>,
  more: () => <svg {...base}><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></svg>,
  grip: () => <svg {...base}><path d="M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01" strokeWidth="3" /></svg>,
  plus: () => <svg {...base}><path d="M12 5v14M5 12h14" /></svg>,
  close: () => <svg {...base}><path d="m6 6 12 12M18 6 6 18" /></svg>,
  check: () => <svg {...base}><path d="m5 12 5 5 9-10" /></svg>,
  wand: () => <svg {...base}><path d="m5 19 9-9M14 4v3M12.5 5.5h3M19 10v3M17.5 11.5h3M9 4v2M8 5h2" /></svg>,
  external: () => <svg {...base}><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>,
  download: () => <svg {...base}><path d="M12 4v11M7 11l5 5 5-5M5 20h14" /></svg>,
  share: () => <svg {...base}><path d="M12 15V4M8 8l4-4 4 4M6 12H5a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-6a1 1 0 0 0-1-1h-1" /></svg>,
}

// ---------- Toasts (announced to screen readers) ----------
export interface ToastAction { label: string; run: () => void }
const ToastCtx = createContext<(msg: string, action?: ToastAction) => void>(() => {})
export const useToast = () => useContext(ToastCtx)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState('')
  const [action, setAction] = useState<ToastAction | undefined>()
  const timer = useRef<number>(0)
  const show = useCallback((m: string, a?: ToastAction) => {
    setMsg(m)
    setAction(a)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMsg(''), a ? 7000 : 2600)
  }, [])
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 z-[80] flex justify-center px-4" style={{ bottom: 'calc(env(safe-area-inset-bottom) + 76px)' }}>
        {msg && (
          <div className="pointer-events-auto flex items-center gap-3 rounded-full bg-label px-4 py-2 text-sm font-medium text-bg shadow-lg">
            {msg}
            {action && <button className="min-h-[44px] -my-2 font-bold underline" onClick={() => { window.clearTimeout(timer.current); setMsg(''); action.run() }}>{action.label}</button>}
          </div>
        )}
      </div>
    </ToastCtx.Provider>
  )
}

// ---------- Sheet: modal bottom sheet (iOS style) with focus handling ----------
interface SheetProps {
  title: string
  onClose: () => void
  left?: ReactNode // defaults to Cancel
  right?: ReactNode // e.g. a Save button
  children: ReactNode
  tall?: boolean
}

export function Sheet({ title, onClose, left, right, children, tall }: SheetProps) {
  const titleId = useId()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const el = ref.current!
    const focusable = () => Array.from(el.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')).filter((x) => !x.hasAttribute('disabled') && x.offsetParent !== null)
    focusable()[1]?.focus() ?? el.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') return onClose()
      if (e.key !== 'Tab') return
      const f = focusable()
      if (!f.length) return
      const first = f[0], last = f[f.length - 1]
      if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last.focus())
      else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus())
    }
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      prev?.focus?.()
    }
  }, [onClose])
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="sheet" style={tall ? { height: '94dvh' } : undefined}>
        <div className="flex items-center gap-1 border-b border-separator bg-surface px-2" style={{ minHeight: 52 }}>
          <div className="min-w-[72px]">{left ?? <button className="btn-plain" onClick={onClose}>Cancel</button>}</div>
          <h2 id={titleId} className="flex-1 truncate text-center text-[1.0625rem] font-semibold">{title}</h2>
          <div className="min-w-[72px] text-right">{right}</div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
      </div>
    </div>
  )
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string }) {
  return (
    <div className="seg" role="tablist" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  )
}

export const Spinner = () => <span role="status" aria-label="Loading" className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-secondary border-t-transparent" />
