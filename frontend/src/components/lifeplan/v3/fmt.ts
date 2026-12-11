/** English money formats used on the v3 screens (as the mockups): €16.39m, €935k, €3,431. */
export function e(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "–"
  const sign = v < 0 ? "−" : ""
  const a = Math.abs(v)
  if (a >= 1e6) return `${sign}€${(a / 1e6).toFixed(2)}m`
  if (a >= 1e4) return `${sign}€${Math.round(a / 1e3).toLocaleString("en-GB")}k`
  return `${sign}€${Math.round(a).toLocaleString("en-GB")}`
}

/** €16.39m / €1.8m style with fixed decimals in millions. */
export function em(v: number | null | undefined, dp = 1): string {
  if (v == null || !Number.isFinite(v)) return "–"
  const sign = v < 0 ? "−" : ""
  const a = Math.abs(v)
  if (a >= 1e6) return `${sign}€${(a / 1e6).toFixed(dp)}m`
  if (a >= 1e4) return `${sign}€${Math.round(a / 1e3).toLocaleString("en-GB")}k`
  return `${sign}€${Math.round(a).toLocaleString("en-GB")}`
}

/** Whole euros: €3,431. */
export function ee(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "–"
  const sign = v < 0 ? "−" : ""
  return `${sign}€${Math.round(Math.abs(v)).toLocaleString("en-GB")}`
}

/** Monthly, rounded to 50: €3,450. */
export function eMo(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "–"
  return ee(Math.round(v / 50) * 50)
}

export function ageOr(a: number | null | undefined, never = "not by 75"): string {
  return a == null ? never : String(a)
}

export function pctTxt(v: number | null | undefined): string {
  return v == null || !Number.isFinite(v) ? "–" : `${Math.round(v * 100)} %`
}

/** "€320–440k" range. */
export function range(lo: number, hi: number, f: (v: number) => string = e): string {
  const a = f(lo)
  const b = f(hi)
  return a === b ? a : `${a}–${b.replace("€", "")}`
}
