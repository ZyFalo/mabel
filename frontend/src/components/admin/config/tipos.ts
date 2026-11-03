export interface SystemConfigItem {
  key: string
  value: unknown
  updated_at: string | null
}

export interface HotlineEntry {
  name: string
  number: string
}

// Structured safety keyword. Mirrors the backend shape
// `list[{keyword: str, critical: bool}]`. Critical=true entries force
// severity 5 in the guardrails analyzer (auto-SOS); non-critical
// accumulate +1 each up to 4. Admin controls both kw AND the flag.
export interface KeywordEntry {
  keyword: string
  critical: boolean
}

export interface ConsentVersion {
  id: string
  version: string
  title: string
  body: string
  status: 'draft' | 'active' | 'archived'
  published_at?: string | null
  created_at?: string | null
}
