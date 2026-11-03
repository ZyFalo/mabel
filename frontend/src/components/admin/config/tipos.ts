import type { ElementoDeConfiguracion, VersionDeConsentimiento } from '../../../api/tipos'

/** Una clave de `system_config` con su valor; la forma del valor depende de la clave. */
export type SystemConfigItem = ElementoDeConfiguracion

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

/** Una versión del consentimiento, con su texto y su estado (`draft`, `active` o `archived`). */
export type ConsentVersion = VersionDeConsentimiento
