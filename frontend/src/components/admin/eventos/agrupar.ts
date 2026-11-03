import { SafetyEventAdminItem, SafetyEventStudent } from './tipos'
import { instanteDe, momentoDe } from './ayudas'

/**
 * Group a flat list of safety events into one entry per `session_id_truncated`.
 * The session-centric view collapses related events (e.g. a `risk_detected`
 * followed by the `redirect_shown` it triggered) into a single causal unit
 * so the reviewer can read the escalation as a story instead of disjoint rows.
 *
 * Orden: cola de atención, no registro cronológico. Ver `groupBySession`.
 */
export interface SessionGroup {
  /** Lo que identifica al grupo en la lista. No se pinta. */
  clave: string
  /**
   * El código de la conversación, o `null` si el evento llega sin ella: un
   * evento que nace de un reporte, visto por el administrador.
   */
  sessionIdTruncated: string | null
  events: SafetyEventAdminItem[]
  maxSeverity: number
  eventCount: number
  unreviewedCount: number
  earliestAt: string | null
  latestAt: string | null
  overallStatus: 'active' | 'reviewed' | 'resolved'
  /** Identidad común de la sesión, o `null` si no la hay (ver abajo). */
  student: SafetyEventStudent | null
}

/**
 * Una sesión es de un solo estudiante, así que el grupo puede llevar su
 * identidad en la cabecera y quien revisa ve de un vistazo A QUIÉN le está
 * pasando algo, sin desplegar.
 *
 * Casos que no se fuerzan:
 *  - ningún evento trae `student` → quien mira es el administrador
 *    técnico; el grupo va sin identidad.
 *  - varias identidades distintas en el mismo grupo → no debería ocurrir;
 *    si ocurre, se devuelve `null` y la tarjeta muestra solo la sesión.
 *    Adivinar cuál de las dos es la buena sería el peor error posible.
 *  - todas eliminadas → se devuelve el marcador de cuenta eliminada, que
 *    también es información útil: no hay a quién contactar en esa sesión.
 */
export function resolveGroupStudent(events: SafetyEventAdminItem[]): SafetyEventStudent | null {
  const present = events.map((e) => e.student).filter((s): s is SafetyEventStudent => !!s)
  if (present.length === 0) return null

  const available = present.filter((s) => s.status === 'available')
  if (available.length === 0) return { ...present[0], status: 'deleted' }

  const distinctIds = new Set(available.map((s) => s.user_id ?? ''))
  if (distinctIds.size > 1) return null
  return available[0]
}

/** «Sesión a1b2c3d4», o lo que es el grupo cuando no hay conversación que nombrar. */
export function tituloDeLaConversacion(group: SessionGroup): string {
  return group.sessionIdTruncated
    ? `Sesión ${group.sessionIdTruncated}`
    : 'Sin conversación asociada'
}

export function groupBySession(events: SafetyEventAdminItem[]): SessionGroup[] {
  const map = new Map<string, SafetyEventAdminItem[]>()
  for (const ev of events) {
    // Un evento sin conversación es su propio grupo. Antes caían todos bajo
    // «(sin sesión)», y ahora serían los reportes de todos los estudiantes en
    // una sola tarjeta, como si fueran de la misma persona.
    const key = ev.session_id_truncated ?? `evento:${ev.id}`
    const list = map.get(key)
    if (list) {
      list.push(ev)
    } else {
      map.set(key, [ev])
    }
  }
  const groups: SessionGroup[] = []
  for (const [key, evts] of map.entries()) {
    const sorted = [...evts].sort((a, b) => instanteDe(momentoDe(a)) - instanteDe(momentoDe(b)))
    const severities = sorted.map((e) => e.severity ?? 0)
    const maxSeverity = severities.reduce((m, s) => Math.max(m, s), 0)
    const unreviewedCount = sorted.filter((e) => e.status === 'active').length
    const anyActive = sorted.some((e) => e.status === 'active')
    const anyReviewed = sorted.some((e) => e.status === 'reviewed')
    const overallStatus: SessionGroup['overallStatus'] = anyActive
      ? 'active'
      : anyReviewed
        ? 'reviewed'
        : 'resolved'
    groups.push({
      clave: key,
      sessionIdTruncated: sorted[0].session_id_truncated,
      events: sorted,
      maxSeverity,
      eventCount: sorted.length,
      unreviewedCount,
      earliestAt: momentoDe(sorted[0]),
      latestAt: momentoDe(sorted[sorted.length - 1]),
      overallStatus,
      student: resolveGroupStudent(sorted),
    })
  }
  // Cola de atención, no registro cronológico.
  //
  // El backend ya devuelve los eventos en orden de triaje (pendiente →
  // severidad → fecha), pero agrupar por sesión deshace ese orden: hasta
  // ahora los grupos se reordenaban por `latestAt` descendente, con lo que
  // una ideación de severidad 5 sin atender de ayer quedaba por debajo de
  // un `redirect_shown` trivial de esta mañana. Y como «Por sesión» es la
  // vista por defecto, el triaje del servidor no llegaba a verse nunca.
  //
  // Criterios, en este orden:
  //   1) Lo que tiene eventos sin revisar primero — es trabajo pendiente.
  //   2) A igual pendencia, lo más grave arriba.
  //   3) A igual gravedad, lo más reciente arriba.
  return groups.sort((a, b) => {
    const aPending = a.unreviewedCount > 0 ? 0 : 1
    const bPending = b.unreviewedCount > 0 ? 0 : 1
    if (aPending !== bPending) return aPending - bPending
    if (a.maxSeverity !== b.maxSeverity) return b.maxSeverity - a.maxSeverity
    return instanteDe(b.latestAt) - instanteDe(a.latestAt)
  })
}
