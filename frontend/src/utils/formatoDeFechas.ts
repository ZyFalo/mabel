/**
 * Las fechas del panel, en un solo sitio.
 *
 * Había once copias de esto repartidas por el panel —Dashboard, Reports,
 * Config, Users (dos), SafetyEvents, AuditLogs, StudentFilePanel (dos) y
 * UserDetailDrawer (dos)— con el mismo cuerpo palabra por palabra salvo las
 * opciones. Y ya habían empezado a separarse, que es lo que siempre pasa: el
 * Resumen se dejó el año por el camino y la Bitácora se añadió los segundos.
 * Ninguna de las dos divergencias estaba documentada, así que no había forma
 * de saber si eran decisiones o descuidos.
 *
 * ADOPTADO HOY en Users, Reports, SafetyEvents y AuditLogs. SIGUEN con la
 * suya `Config.tsx:62`, `Dashboard.tsx:190`, `StudentFilePanel.tsx:60` y
 * `:77`, y `UserDetailDrawer.tsx:81` y `:98`. Son seis copias vivas: quien
 * lea esto no debe dar la unificación por terminada.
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

/**
 * Sin año, con hora. Pensada para tarjetas que ya dicen «últimos 30 días».
 *
 * SIN CONSUMIDORES hoy: la escribí al recoger la divergencia del Resumen —que
 * omitía el año— pero el Resumen usa su propia copia y no llegué a migrarlo.
 * Se conserva porque documenta esa decisión y la migración está pendiente; si
 * se decide no hacerla, esto sobra y hay que borrarlo.
 */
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

/**
 * Un día que ya llega sin hora («2026-10-13»), pintado tal cual: «13/10/2026».
 *
 * No pasa por `Date`, y es a propósito. `new Date('2026-10-13')` es la
 * medianoche de UTC, que en Bogotá todavía es el día 12: `soloFecha` pintaría
 * el día anterior. Aquí el día ya lo decidió el servidor, en la hora de
 * Colombia, y lo único que queda es darle la vuelta.
 *
 * Lo usa la cola de eventos para quien no recibe la hora, el administrador
 * (cambio `eventos-sin-llaves`, 2026-10-13).
 */
export function diaSinHora(dia: string | null | undefined): string {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dia ?? '')
  if (!partes) return SIN_FECHA
  const [, anio, mes, numero] = partes
  return `${numero}/${mes}/${anio}`
}

/**
 * Cuándo ocurrió algo, con lo que haya: un instante («…T04:59:58Z») se pinta
 * con su hora, y un día suelto («2026-10-13»), sin ella.
 */
export function fechaConLoQueHaya(valor: string | null | undefined): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(valor ?? '') ? diaSinHora(valor) : fechaYHora(valor)
}

/**
 * Día, mes abreviado, año y hora: el formato que ve el ESTUDIANTE en la ficha
 * de una conversación terminada («19 sept 2026, 10:48 a. m.»).
 *
 * El único formateador de este archivo que usa el lado del estudiante.
 * `SessionDetail` tenía su propia copia, sin guarda, y una fecha que no se
 * pudiera interpretar llegaba a la pantalla como «Invalid Date» (C-3a,
 * 2026-09-26). `fechaYHora` no servía: sus cifras de dos dígitos habrían
 * cambiado lo que el estudiante ya conocía.
 */
export function fechaDelEstudiante(iso: string | null | undefined): string {
  return formatear(iso, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/**
 * Hace cuánto ocurrió algo, en palabras cortas («hace 3 min», «hace 2 h»): la
 * última prueba de conexión del modelo y el último chequeo del estado del
 * sistema, en Configuración.
 *
 * Vivía dentro de `Config.tsx` (`formatRelativeTime`); se mudó aquí cuando la
 * sección del modelo pasó a su propio componente (cambio `motores-declarados`),
 * para no tener dos copias. Si el reloj del navegador va por delante del
 * servidor, la diferencia saldría negativa: se queda en «hace instantes».
 */
export function haceCuanto(iso: string): string {
  try {
    const diferencia = Math.max(0, Date.now() - new Date(iso).getTime())
    if (Number.isNaN(diferencia)) return ''
    const segundos = Math.floor(diferencia / 1000)
    if (segundos < 5) return 'hace instantes'
    if (segundos < 60) return `hace ${segundos} s`
    const minutos = Math.floor(segundos / 60)
    if (minutos < 60) return `hace ${minutos} min`
    const horas = Math.floor(minutos / 60)
    if (horas < 24) return `hace ${horas} h`
    return `hace ${Math.floor(horas / 24)} d`
  } catch {
    return ''
  }
}
