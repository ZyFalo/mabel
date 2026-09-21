/**
 * Las fechas del panel, en un solo sitio.
 *
 * Había ONCE copias de esto repartidas por el panel —Dashboard:184,
 * Reports:206, Config:56, Users:124 y :139, SafetyEvents:227, AuditLogs:319,
 * StudentFilePanel:55 y :72, UserDetailDrawer:76 y :93— con el mismo cuerpo
 * palabra por palabra salvo las opciones. Y ya habían empezado a separarse,
 * que es lo que siempre pasa: el Resumen se dejó el año por el camino y la
 * Bitácora se añadió los segundos. Ninguna de las dos divergencias estaba
 * documentada, así que no había forma de saber si eran decisiones o
 * descuidos.
 *
 * Aquí las dos son decisiones, y se dicen en voz alta:
 *
 *   - `fechaCorta` omite el año a propósito: se usa en tarjetas del Resumen
 *     que hablan de los últimos treinta días, donde el año es ruido.
 *   - `fechaYHoraConSegundos` los añade a propósito: en la bitácora hay
 *     acciones que ocurren en el mismo minuto —se ven seis inicios de sesión
 *     seguidos en la captura del 2026-09-21— y sin segundos no se pueden
 *     ordenar de un vistazo.
 *
 * Todo en `es-CO`, que es la configuración de la universidad. Ojo: esto
 * formatea lo que SALE. Los `<input type="date">` de los filtros siguen
 * pintando `mm/dd/yyyy` porque ese widget lo dibuja el navegador con SU
 * idioma, y no se arregla desde aquí.
 */

const LOCALE = 'es-CO'

/** Lo que se pinta cuando no hay fecha o la que llega no es válida. */
export const SIN_FECHA = '—'

/**
 * El cuerpo que las once copias repetían: nulo fuera, fecha inválida fuera,
 * y el `try` porque `toLocaleString` puede lanzar con opciones que el motor
 * no soporte. No es paranoia heredada: una fecha inválida metida en un nodo
 * de texto no rompe, pero `Intl` con un locale ausente sí.
 */
function formatear(iso: string | null | undefined, opciones: Intl.DateTimeFormatOptions): string {
  if (!iso) return SIN_FECHA
  try {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return SIN_FECHA
    return d.toLocaleString(LOCALE, opciones)
  } catch {
    return SIN_FECHA
  }
}

/** Día, mes, año y hora. El formato por defecto del panel. */
export function fechaYHora(iso: string | null | undefined): string {
  return formatear(iso, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** Igual, con segundos. Solo la bitácora, donde el minuto no desempata. */
export function fechaYHoraConSegundos(iso: string | null | undefined): string {
  return formatear(iso, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

/** Sin año ni hora. Tarjetas que ya dicen «últimos 30 días». */
export function fechaCorta(iso: string | null | undefined): string {
  return formatear(iso, {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** Solo el día. Fechas de registro, de consentimiento, de alta. */
export function soloFecha(iso: string | null | undefined): string {
  return formatear(iso, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
}
