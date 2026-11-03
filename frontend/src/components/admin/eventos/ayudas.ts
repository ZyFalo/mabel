import { fechaConLoQueHaya, soloFecha } from '../../../utils/formatoDeFechas'
import { SEVERITY_LABELS, type SeverityLevel } from '../../../utils/severity'
import { DIAS_DEL_TEXTO_DE_UNA_NOTA } from '../../../constants/notasDeRevision'
import { SafetyEventAdminItem, SafetyEventNoteEntry } from './tipos'
import { PAYLOAD_FILTER_LABEL, PAYLOAD_TRIGGER_LABEL, REDACTED_KEYS } from './vocabulario'

const UN_DIA_EN_MS = 24 * 60 * 60 * 1000

/**
 * Cómo se dice que el texto de una nota se retiró (SEG-09b), y por qué.
 *
 * El texto se borra a los 180 días de escribirse, o antes, al eliminarse la
 * cuenta del estudiante (solo las de revisión clínica). El servidor manda la
 * fecha de la retirada y la de la nota, y con las dos se sabe cuál de las dos
 * fue: decir «a los 180 días» de una que se retiró a la semana sería falso.
 * Si alguna de las dos no se puede leer, se dice solo la fecha.
 */
export function avisoDeNotaRetirada(entry: SafetyEventNoteEntry): string {
  const cuando = soloFecha(entry.note_purged_at)
  const escrita = entry.at ? Date.parse(entry.at) : Number.NaN
  const retirada = entry.note_purged_at ? Date.parse(entry.note_purged_at) : Number.NaN
  if (Number.isNaN(escrita) || Number.isNaN(retirada)) return `Nota retirada el ${cuando}.`
  return retirada - escrita >= DIAS_DEL_TEXTO_DE_UNA_NOTA * UN_DIA_EN_MS
    ? `Nota retirada el ${cuando}, a los ${DIAS_DEL_TEXTO_DE_UNA_NOTA} días de escribirse.`
    : `Nota retirada el ${cuando}, al eliminarse la cuenta del estudiante.`
}

/**
 * El momento de un evento que recibe quien mira: su hora, o solo su día.
 *
 * El servidor entrega la hora a revisión clínica y nada más que el día al
 * administrador, que no puede cruzarla con las horas de sesión de cada
 * estudiante (cambio `eventos-sin-llaves`, 2026-10-13). Todo lo que pinta u
 * ordena por «cuándo» pasa por aquí, para no leer `created_at` a secas.
 */
export function momentoDe(
  ev: Pick<SafetyEventAdminItem, 'created_at' | 'created_on'>,
): string | null {
  return ev.created_at ?? ev.created_on ?? null
}

export function cuandoOcurrio(ev: Pick<SafetyEventAdminItem, 'created_at' | 'created_on'>): string {
  return fechaConLoQueHaya(momentoDe(ev))
}

/** Para ordenar: un día sin hora vale por su medianoche, y lo que no se entiende, por cero. */
export function instanteDe(momento: string | null): number {
  const t = momento ? new Date(momento).getTime() : Number.NaN
  return Number.isNaN(t) ? 0 : t
}

export function sanitizePayload(input: unknown): unknown {
  if (input == null) return input
  if (Array.isArray(input)) return input.map(sanitizePayload)
  if (typeof input === 'object') {
    const obj = input as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(obj)) {
      if (REDACTED_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTADO]'
      } else {
        out[k] = sanitizePayload(v)
      }
    }
    return out
  }
  return input
}

/**
 * Valor de una clave del detalle, en palabras.
 *
 * `JSON.stringify` dejaba en pantalla cosas como `["no puedo mas","solo"]` y
 * `"pre"`: comillas, corchetes y un identificador que solo significa algo si
 * sabes cómo funciona el filtro por dentro.
 */
export function formatPayloadValue(key: string, value: unknown): string {
  if (key === 'filter' && typeof value === 'string') {
    return PAYLOAD_FILTER_LABEL[value] ?? value
  }
  if (key === 'trigger' && typeof value === 'string') {
    return PAYLOAD_TRIGGER_LABEL[value] ?? value
  }
  if (key === 'severity' && typeof value === 'number') {
    const label = SEVERITY_LABELS[value as SeverityLevel]
    return label ? `${value} (${label.toLowerCase()})` : String(value)
  }
  if (Array.isArray(value)) return value.map((v) => String(v)).join(', ')
  if (value == null) return '—'
  if (typeof value === 'string') return value
  return JSON.stringify(value)
}

/**
 * Lo que anotó el sistema, en palabras: una línea por dato.
 *
 * Es la superficie más leída del módulo —la línea de tiempo del revisor, y
 * desde el 2026-10-17 también el detalle de la lista— y hasta entonces
 * enseñaba las claves crudas del backend (`keywords`, `severity`, `filter`).
 * Aquí se traduce; el registro literal se conserva, plegado, en el detalle.
 * Hasta el 2026-10-17 iba todo en una sola línea sin partir, con su propio
 * desplazamiento lateral, que en el móvil escondía casi todo.
 *
 * Las claves redactadas se omiten: su valor siempre es `[REDACTADO]`, así que
 * la única información que aportaban era invitar a preguntar por lo que hay
 * detrás. El aviso de privacidad del pie ya dice, en una frase, que el
 * contenido del mensaje no se muestra a nadie.
 */
export function entradasDelResumen(payload: Record<string, unknown> | null | undefined) {
  if (!payload) return []
  const sanitized = sanitizePayload(payload)
  if (sanitized == null || typeof sanitized !== 'object') return []
  return Object.entries(sanitized as Record<string, unknown>).filter(([, v]) => v !== '[REDACTADO]')
}
