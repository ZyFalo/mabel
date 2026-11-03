/**
 * Etiquetas del consentimiento informado para el panel admin.
 *
 * Por qué vive en un módulo aparte: es el único dato del panel con
 * consecuencia legal (Ley 1581/2012) y se muestra en tres sitios
 * (listado de usuarios, panel lateral y ficha completa). Tenerlo
 * duplicado ya provocó que la ficha mostrara el alcance en crudo
 * (`uso_mejora_anon`) mientras el panel lateral lo traducía.
 */
import type { AlcanceDelConsentimiento, EstadoDeConsentimiento } from '../../api/tipos'

/**
 * Los cuatro valores que puede devolver el backend en `consent_status`
 * (`AdminUsersService._derive_consent_status`). El campo es obligatorio:
 * la ausencia de consentimiento viaja como la cadena `'no_consent'`, que
 * en JavaScript es *truthy*. Nunca comprobar la existencia del campo para
 * decidir si hay consentimiento — hay que comparar el valor.
 */
export const CONSENT_STATUS_LABEL: Record<string, string> = {
  ok: 'Vigente',
  no_consent: 'Sin consentimiento',
  revoked: 'Revocado',
  new_version_required: 'Nueva versión requerida',
} satisfies Record<EstadoDeConsentimiento, string>

/** `consents.scope` está restringido por CHECK a estos dos valores. */
export const CONSENT_SCOPE_LABEL: Record<string, string> = {
  // Versión corta de lo que el estudiante eligió en `pages/Consent.tsx`.
  // Se acorta porque aquí va en una celda de tabla, pero conserva la palabra
  // que de verdad distingue las dos opciones: si entra o no en el estudio.
  solo_uso: 'Sin participar en el estudio',
  uso_mejora_anon: 'Participa en el estudio',
} satisfies Record<AlcanceDelConsentimiento, string>

/** true cuando el usuario no tiene consentimiento registrado. */
export function hasNoConsent(status: string | null | undefined): boolean {
  return !status || status === 'no_consent'
}

export function formatConsentStatus(status: string | null | undefined): string {
  if (!status) return CONSENT_STATUS_LABEL.no_consent
  // Un estado desconocido (backend nuevo, frontend viejo) se muestra en
  // crudo en lugar de disfrazarse de «Vigente».
  return CONSENT_STATUS_LABEL[status] ?? status
}

export function formatConsentScope(scope: string | null | undefined): string {
  if (!scope) return '—'
  return CONSENT_SCOPE_LABEL[scope] ?? scope
}
