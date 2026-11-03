/** El estado del modelo, para el chip del chat (`/llm/health`). */
import apiClient from './client'
import type { SaludDelModelo } from './tipos'

/** Si el modelo está listo, arrancando o caído. Con tope propio: el arranque en frío es lento. */
export async function leerSaludDelModelo(plazoMs: number): Promise<SaludDelModelo> {
  const res = await apiClient.get<SaludDelModelo>('/llm/health', { timeout: plazoMs })
  return res.data
}
