import type { HotlineEntry, KeywordEntry, SystemConfigItem } from './tipos'

export function normalizeKeyword(raw: string): string {
  return raw.trim().toLowerCase()
}

export function indexByKey(items: SystemConfigItem[]): Record<string, SystemConfigItem> {
  const out: Record<string, SystemConfigItem> = {}
  for (const it of items) out[it.key] = it
  return out
}

export function asKeywordArray(value: unknown): KeywordEntry[] {
  // Backend currently writes the structured shape; legacy seed data
  // (plain string list) is also accepted for the migration window.
  if (!Array.isArray(value)) return []
  const out: KeywordEntry[] = []
  const seen = new Set<string>()
  for (const entry of value) {
    let kw = ''
    let critical = false
    if (typeof entry === 'string') {
      kw = normalizeKeyword(entry)
    } else if (entry && typeof entry === 'object') {
      const e = entry as Record<string, unknown>
      if (typeof e.keyword === 'string') kw = normalizeKeyword(e.keyword)
      critical = Boolean(e.critical)
    }
    if (!kw || seen.has(kw)) continue
    seen.add(kw)
    out.push({ keyword: kw, critical })
  }
  return out
}

export function asHotlineArray(value: unknown): HotlineEntry[] {
  if (Array.isArray(value)) {
    return value
      .filter((v): v is Record<string, unknown> => typeof v === 'object' && v !== null)
      .map((v) => ({
        name: typeof v.name === 'string' ? v.name : '',
        number: typeof v.number === 'string' ? v.number : '',
      }))
  }
  return []
}

export function asThreshold(value: unknown): number {
  const n = Number(value)
  if (Number.isFinite(n) && n >= 1 && n <= 5) return Math.round(n)
  return 3
}

export function asGuardrailsEnabled(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') return value.toLowerCase() === 'true'
  return true
}

export function asBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') return value.toLowerCase() === 'true'
  return false
}
