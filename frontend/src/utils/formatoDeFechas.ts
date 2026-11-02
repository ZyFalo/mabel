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
 * La adopción está completa desde el 2026-10-17 (⑬, cambio
 * `repaso-del-panel`): las últimas copias, en Configuración y en las dos
 * fichas laterales, pasaron a alias de estas funciones con la misma salida, y
 * `src/test/capa-compartida-del-panel.test.ts` falla si vuelve una. Ese día se
 * retiró `fechaCorta`, que nunca tuvo consumidor: el Resumen al que estaba
 * destinada pinta el día de cada evento con `diaSinHora`.
 *
 * Una divergencia es decisión, y se dice en voz alta: `fechaYHoraConSegundos`
 * añade los segundos a propósito. En la bitácora hay acciones que ocurren en
 * el mismo minuto —se ven seis inicios de sesión seguidos en la captura del
 * 2026-09-21— y sin segundos no se pueden ordenar de un vistazo.
 *
 * Todo en `es-CO`, que es la configuración de la universidad, y **en la hora de
 * Bogotá** (`ZONA_DEL_PANEL`), esté donde esté el navegador: los filtros del
 * servidor cortan el día en Bogotá (`core/fechas.py`), y con la zona del
 * navegador, en una máquina en UTC, un evento de las 21:30 del 12 se leía del
 * 13 (revisión de código de la rama `repaso-del-panel`, hallazgo 4). La
 * excepción es `fechaDelEstudiante`, que sigue la zona de quien la lee. Ojo:
 * esto formatea lo que SALE. Los `<input type="date">` de los filtros siguen
 * pintando `mm/dd/yyyy` porque ese widget lo dibuja el navegador con SU
 * idioma, y no se arregla desde aquí.
 */

const LOCALE = 'es-CO'

/** La zona en que el panel pinta sus fechas: la de los filtros del servidor. */
export const ZONA_DEL_PANEL = 'America/Bogota'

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
    timeZone: ZONA_DEL_PANEL,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/**
 * Solo la hora, con segundos, de un instante del navegador: el «Actualizado
 * 10:32:12 p. m.» del Resumen, que era una copia más (⑬).
 */
export function horaConSegundos(fecha: Date): string {
  if (Number.isNaN(fecha.getTime())) return SIN_FECHA
  try {
    return fecha.toLocaleTimeString(LOCALE, {
      timeZone: ZONA_DEL_PANEL,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  } catch {
    return SIN_FECHA
  }
}

/** Igual, con segundos. Solo la bitácora, donde el minuto no desempata. */
export function fechaYHoraConSegundos(iso: string | null | undefined): string {
  return formatear(iso, {
    timeZone: ZONA_DEL_PANEL,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

/** Solo el día. Fechas de registro, de consentimiento, de alta. */
export function soloFecha(iso: string | null | undefined): string {
  return formatear(iso, {
    timeZone: ZONA_DEL_PANEL,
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
 * El día de Bogotá de un instante, como «2026-10-12»: el mismo que corta el
 * servidor. Para comparar días («revisados hoy») y para proponer un rango de
 * fechas, que con la zona del navegador, en UTC, a las 22:00 de Bogotá ya eran
 * de mañana (hallazgo 4 de la revisión). Nulo si el instante no es válido.
 */
export function diaEnBogota(instante: Date | string): string | null {
  const fecha = typeof instante === 'string' ? new Date(instante) : instante
  if (Number.isNaN(fecha.getTime())) return null
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: ZONA_DEL_PANEL,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(fecha)
  const parte = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? ''
  return `${parte('year')}-${parte('month')}-${parte('day')}`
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
