/** El panel de ayuda inmediata: las líneas de crisis y el registro de que se mostró. */
import apiClient from './client'
import type { ConfiguracionDelSos } from './tipos'

/** Las líneas de ayuda que configuró la administración. */
export async function leerLineasDeAyuda(): Promise<ConfiguracionDelSos> {
  const res = await apiClient.get<ConfiguracionDelSos>('/system-config/sos')
  return res.data
}

/**
 * Deja constancia de que se mostró el panel, con las líneas que la persona tuvo delante.
 * `disparador` es `manual` (pulsó el botón) o `auto` (lo abrió el aviso de riesgo).
 */
export async function registrarPanelMostrado(
  disparador: 'manual' | 'auto',
  lineasMostradas: string[],
  sesionId: string | null,
): Promise<void> {
  await apiClient.post('/safety-events', {
    event_type: 'redirect_shown',
    payload: { trigger: disparador, lines_shown: lineasMostradas },
    session_id: sesionId,
  })
}
