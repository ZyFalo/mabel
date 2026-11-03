import type { EstadoAlQuePasaUnEvento } from '../../../api/tipos'
import type { EventStatus } from './tipos'

/**
 * Nombres legibles de las claves del detalle técnico.
 *
 * Solo gobiernan la tira de resumen de la línea de tiempo, que es lo que se
 * lee de un vistazo; el bloque JSON de la ficha se deja literal a propósito
 * (ver `ExpandedDetail`). Una clave que no esté aquí se muestra tal cual:
 * inventarle un nombre bonito a un campo que no conocemos sería peor que
 * enseñar el identificador.
 */
export const PAYLOAD_KEY_LABEL: Record<string, string> = {
  keywords: 'Palabras que activaron la alerta',
  severity: 'Nivel',
  filter: 'Momento',
  report_id: 'Código del reporte',
  // Las dos del evento `redirect_shown`, que se quedaron fuera y seguían
  // saliendo en crudo («trigger: auto · lines_shown: …») justo en la fila
  // que cuenta si la persona llegó a ver las líneas de crisis.
  trigger: 'Cómo se abrió',
  lines_shown: 'Líneas que se le mostraron',
  // La de la segunda capa (`filter: 'derivacion'`, cambio
  // `deteccion-en-dos-capas`): a qué líneas derivó Mabel.
  lineas_nombradas: 'Líneas que nombró Mabel',
}

/** `payload.trigger` dice si el panel de ayuda lo abrió la persona o el sistema. */
export const PAYLOAD_TRIGGER_LABEL: Record<string, string> = {
  manual: 'lo pidió el estudiante',
  auto: 'se abrió solo al detectar riesgo',
}

/** `payload.filter` dice en qué punto del turno saltó el guardrail. */
export const PAYLOAD_FILTER_LABEL: Record<string, string> = {
  pre: 'en el mensaje del estudiante',
  post: 'en la respuesta de Mabel',
  // La segunda capa: ninguna clave casó, pero Mabel derivó a una línea de
  // crisis (decisiones 21 y 52 del PO).
  derivacion: 'en la respuesta de Mabel, que derivó a una línea de crisis',
}

// El tono de cada estado (rojo sin revisar, ámbar revisado, verde resuelto)
// vive en `constants/estadosDeEventos.ts` desde el 2026-10-17: aquí había dos
// copias, un mapa para `Chip` y otro con los colores en crudo para la píldora
// pequeña de la línea de tiempo, que ahora es `Chip tamano="compacto"` (⑬).

export const TRANSITIONS: Record<string, EstadoAlQuePasaUnEvento[]> = {
  active: ['reviewed'],
  reviewed: ['resolved'],
  resolved: [],
}

export const ACTION_LABELS: Record<EventStatus, string> = {
  active: 'Reactivar',
  reviewed: 'Marcar como revisado',
  resolved: 'Marcar como resuelto',
}

// Defensive denylist: keys that, if ever present in payload, should NOT be rendered.
// D-03: admin never sees message content. The backend should already exclude these,
// but we filter on the frontend as a second line of defense.
//
// `message_id` added 2026-05-22 (L2 policy): the UUID itself is not "content",
// but exposing it tempts/enables anyone with DB access to correlate the
// safety event with `messages.content` and the originating user. Keep the
// FK in the DB for forensic/crisis-response capability, but never render
// it in the panel.
//
// El rol `clinical_reviewer` ya existe (fase 3) y la decisión es NO
// exponérselo tampoco: se le da la identidad del estudiante —que es lo que
// necesita para contactarlo— pero no la llave con la que llegar a lo que
// escribió. D-03 («el contenido del mensaje no se expone») vale para todos
// los roles sin excepción, y auditar la lectura no repara haberla
// permitido. Retention policy: cron job nulls `message_id` after 30 days.
export const REDACTED_KEYS = new Set([
  'content',
  'message',
  'message_content',
  'user_content',
  'assistant_content',
  'text',
  'transcript',
  'message_id',
])

/** El rótulo de cada bloque del detalle de un evento. */
export const ROTULO_DE_BLOQUE =
  'text-[11px] font-semibold uppercase tracking-wider text-text-primary/60'
