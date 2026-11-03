/** El consentimiento informado: la versión vigente, el estado de la cuenta y sus cambios. */
import apiClient from './client'
import type {
  AlcanceDelConsentimiento,
  SituacionDelConsentimiento,
  VersionDelConsentimiento,
} from './tipos'

/** La versión del consentimiento que se pide aceptar hoy. */
export async function leerConsentimientoVigente(): Promise<VersionDelConsentimiento> {
  const res = await apiClient.get<VersionDelConsentimiento>('/consent-versions/active')
  return res.data
}

/** En qué situación está el consentimiento de la cuenta; `plazoMs` es el tope de la petición. */
export async function leerSituacionDelConsentimiento(
  plazoMs?: number,
): Promise<SituacionDelConsentimiento> {
  const res =
    plazoMs === undefined
      ? await apiClient.get<SituacionDelConsentimiento>('/users/me/consent-status')
      : await apiClient.get<SituacionDelConsentimiento>('/users/me/consent-status', {
          timeout: plazoMs,
        })
  return res.data
}

/** Acepta una versión por primera vez. */
export async function aceptarConsentimiento(
  versionId: string,
  alcance: AlcanceDelConsentimiento,
): Promise<void> {
  await apiClient.post('/consents', { consent_version_id: versionId, scope: alcance })
}

/** Vuelve a aceptar un consentimiento revocado. */
export async function reaceptarConsentimiento(alcance: AlcanceDelConsentimiento): Promise<void> {
  await apiClient.patch('/consents/current', { action: 're-accept', scope: alcance })
}

/** Reduce el alcance a «solo para acompañarte». */
export async function reducirAlcanceDelConsentimiento(): Promise<void> {
  await apiClient.patch('/consents/current', { action: 'reduce-scope' })
}

/** Revoca el consentimiento. */
export async function revocarConsentimiento(): Promise<void> {
  await apiClient.patch('/consents/current', { action: 'revoke' })
}
