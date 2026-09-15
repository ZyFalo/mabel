/**
 * Vocabulario de tipos de evento de seguridad — una sola fuente.
 *
 * Por qué existe: en la fase 4 aparecieron TRES mapas con estas mismas
 * claves —cola de crisis, resumen y métricas— y ya habían divergido entre
 * sí: la misma fila se llamaba «Riesgo detectado» en una pantalla y «Señal
 * de riesgo» en otra. Es la misma duplicación que obligó a extraer
 * `constants/roles.ts` y `components/admin/consentLabels.ts`.
 *
 * Y antes de eso había algo peor: el mapa del resumen listaba siete tipos
 * (`crisis`, `suicide_risk`, `self_harm`, `violence`, `abuse`,
 * `guardrail_violation`, `other`) que **el sistema no escribe nunca**. La
 * leyenda del donut no casaba ninguno y mostraba los identificadores en
 * crudo a quien mira el panel.
 *
 * Los tres valores de abajo son los únicos que existen de verdad, y cada
 * uno tiene un único autor en el backend:
 *   - `risk_detected`  → `guardrails_service` al analizar un mensaje
 *   - `redirect_shown` → el navegador, al mostrarse el panel de ayuda
 *   - `user_report`    → `report_service` al reportar una respuesta
 * Está restringido por `Literal` en `backend/app/schemas/guardrails.py`:
 * si algún día se añade un cuarto, se añade aquí.
 */

/**
 * Nombre completo. «Señal de riesgo» y no «Riesgo detectado» a propósito:
 * lo que ocurrió es que saltaron unas palabras clave, no que el sistema
 * haya diagnosticado nada. Quien lee esto es personal clínico y la
 * diferencia le importa.
 */
export const EVENT_TYPE_LABEL: Record<string, string> = {
  risk_detected: 'Señal de riesgo',
  redirect_shown: 'Se mostraron líneas de ayuda',
  user_report: 'Reporte del estudiante',
}

/**
 * Variante corta para leyendas de gráficos y celdas estrechas, donde el
 * nombre completo se corta o desborda. No es una preferencia estética: en
 * la leyenda de un donut, «Se mostraron líneas de ayuda» no cabe.
 */
export const EVENT_TYPE_LABEL_COMPACT: Record<string, string> = {
  risk_detected: 'Señal de riesgo',
  redirect_shown: 'Líneas de ayuda',
  user_report: 'Reporte',
}

/**
 * Un tipo desconocido (backend nuevo, frontend viejo) se muestra en crudo
 * en lugar de disfrazarse de otro — mismo criterio que `formatRole` y
 * `formatConsentStatus`. Preferimos un identificador raro en pantalla a una
 * etiqueta bonita que miente sobre qué pasó.
 */
export function formatEventType(eventType: string | null | undefined): string {
  if (!eventType) return '—'
  return EVENT_TYPE_LABEL[eventType] ?? eventType
}

export function formatEventTypeCompact(eventType: string | null | undefined): string {
  if (!eventType) return '—'
  return EVENT_TYPE_LABEL_COMPACT[eventType] ?? EVENT_TYPE_LABEL[eventType] ?? eventType
}
