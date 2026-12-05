// Amounts are stored as integers in minor units. IDR is treated as 0-decimal on purpose:
// nobody pays 0.50 rupiah, and it makes typing "45.000" unambiguous.
const ZERO_DECIMAL = new Set(['IDR', 'JPY', 'KRW', 'VND', 'CLP', 'ISK', 'HUF', 'TWD', 'UGX', 'XAF', 'XOF', 'PYG'])

export function decimals(currency: string): number {
  return ZERO_DECIMAL.has(currency.toUpperCase()) ? 0 : 2
}

export const COMMON_CURRENCIES = ['IDR', 'CNY', 'USD', 'EUR', 'SGD', 'MYR', 'JPY', 'KRW', 'THB', 'VND', 'HKD', 'TWD', 'AUD', 'GBP', 'AED', 'SAR']

/** "45.000" / "45,000" / "12.50" / "1,234.5" → minor units, or null when unparsable. */
export function parseAmount(text: string, currency: string): number | null {
  const d = decimals(currency)
  let t = text.trim().replace(/\s/g, '')
  if (!t || !/^-?[\d.,]+$/.test(t)) return null
  const neg = t.startsWith('-')
  t = t.replace('-', '')
  let major = t
  let frac = ''
  const last = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','))
  if (d > 0 && last >= 0 && t.length - last - 1 <= d && t.length - last - 1 > 0) {
    major = t.slice(0, last)
    frac = t.slice(last + 1)
  }
  major = major.replace(/[.,]/g, '')
  if (!/^\d*$/.test(major) || !/^\d*$/.test(frac)) return null
  const n = Number(major || '0') * 10 ** d + Number(frac.padEnd(d, '0') || '0')
  return Number.isSafeInteger(n) ? (neg ? -n : n) : null
}

export function formatMoney(minor: number, currency: string, opts: { sign?: boolean } = {}): string {
  const d = decimals(currency)
  const abs = Math.abs(minor) / 10 ** d
  const body = abs.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
  const sign = minor < 0 ? '-' : opts.sign && minor > 0 ? '+' : ''
  return `${sign}${currency} ${body}`
}

/** Plain editable text for an input ("45000" or "12.50"). */
export function toInputText(minor: number, currency: string): string {
  const d = decimals(currency)
  return d === 0 ? String(minor) : (minor / 10 ** d).toFixed(d).replace(/\.?0+$/, '')
}

export function convertMinor(minor: number, from: string, to: string, rate: number): number {
  const major = minor / 10 ** decimals(from)
  return Math.round(major * rate * 10 ** decimals(to))
}
