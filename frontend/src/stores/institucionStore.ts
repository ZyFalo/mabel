import { create } from 'zustand'
import apiClient from '../api/client'
import { INSTITUCION } from '../constants/institucion'

/**
 * Los dominios de correo que acepta el servidor (cambio `institucion-en-un-sitio`, D4).
 *
 * El cliente parte de los dominios de su archivo (`constants/institucion.ts`):
 * con ellos se pinta la primera vez y con ellos se queda si la API no contesta,
 * así que ninguna pantalla espera. El que manda es el del servidor:
 * `INSTITUTIONAL_EMAIL_DOMAINS` existe para cambiar por despliegue (D-24) y un
 * archivo fijo rechazaría en pantalla un correo que el servidor admite.
 *
 * `cargar()` pide `GET /system-config/institution` hasta tener respuesta, y una
 * sola vez a la vez. Un fallo —red, servidor, una respuesta que no es una lista
 * de textos— se traga sin mensaje: la persona no puede hacer nada con él, y los
 * dominios del archivo son la respuesta correcta en toda instalación que no los
 * haya cambiado. La próxima pantalla que los necesite vuelve a preguntar: una
 * portada que arrancó sin red no deja el registro rechazando, hasta recargar, un
 * dominio que el servidor sí acepta.
 */
type Estado = 'sin_cargar' | 'cargando' | 'lista'

interface InstitucionState {
  dominiosDeCorreo: string[]
  estado: Estado
  cargar: () => Promise<void>
}

/** Una lista no vacía de textos no vacíos, en minúsculas; cualquier otra cosa, `null`. */
function dominiosDeLaRespuesta(valor: unknown): string[] | null {
  if (!Array.isArray(valor) || valor.length === 0) return null
  if (!valor.every((d) => typeof d === 'string' && d.trim() !== '')) return null
  return valor.map((d: string) => d.trim().toLowerCase())
}

export const useInstitucionStore = create<InstitucionState>((set, get) => ({
  dominiosDeCorreo: [...INSTITUCION.dominiosDeCorreo],
  estado: 'sin_cargar',

  cargar: async () => {
    if (get().estado !== 'sin_cargar') return
    set({ estado: 'cargando' })
    try {
      const res = await apiClient.get<{ email_domains?: unknown }>('/system-config/institution')
      const dominios = dominiosDeLaRespuesta(res.data?.email_domains)
      set(dominios ? { dominiosDeCorreo: dominios, estado: 'lista' } : { estado: 'sin_cargar' })
    } catch {
      set({ estado: 'sin_cargar' })
    }
  },
}))
