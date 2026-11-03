import type { RolDeActor } from '../api/tipos'
import type { UserRole } from '../stores/authStore'

/**
 * Vocabulario de roles del panel — una sola fuente.
 *
 * Por qué existe: al nacer `clinical_reviewer` (migración 014) aparecieron
 * cuatro mapas de etiquetas casi iguales en cuatro archivos, y ya diferían
 * entre sí — «Admin» en el menú lateral y en la bitácora, «Administración»
 * en la ficha de usuario y en el historial de revisiones. La misma cuenta
 * se llamaba de dos formas en dos pantallas contiguas. Es exactamente la
 * duplicación que en su día obligó a extraer `consentLabels.ts`.
 *
 * Vive en `constants/` y no en `components/admin/` porque `guards/` también
 * necesita saber qué es una cuenta de personal, y un guardia de rutas no
 * debe importar de un modal.
 */

/**
 * Etiqueta completa, la que se usa por defecto. El panel lo va a leer
 * personal de bienestar sin formación técnica: nunca el identificador
 * crudo.
 *
 * Incluye `system`, que NO es un valor de `users.role` sino de
 * `audit_logs.actor_role` (acciones no originadas por una persona). Se
 * mete aquí a propósito para que la bitácora no necesite su propio mapa
 * y volvamos al punto de partida.
 *
 * Se indexa con cualquier texto (lo que llega de una fila antigua o de un
 * servidor más nuevo cae en `formatRole`), pero tiene que nombrar todos los
 * roles del contrato de la API: un rol nuevo sin etiqueta rompe `tsc`
 * (`satisfies`, cambio `contratos-en-las-fronteras`).
 */
export const ROLE_LABEL: Record<string, string> = {
  student: 'Estudiante',
  admin: 'Administración',
  clinical_reviewer: 'Revisión clínica',
  system: 'Sistema',
} satisfies Record<RolDeActor, string>

/**
 * Variante corta para los sitios con ancho contado: el pie del menú
 * lateral (220 px, mayúsculas de 10 px con espaciado) y las píldoras de
 * una tabla densa. No es una preferencia estética — «ADMINISTRACIÓN ·
 * V1.0 MVP» no cabe en una línea ahí.
 */
export const ROLE_LABEL_COMPACT: Record<string, string> = {
  student: 'Estudiante',
  admin: 'Admin',
  clinical_reviewer: 'Rev. clínica',
  system: 'Sistema',
} satisfies Record<RolDeActor, string>

/**
 * Cuentas de personal de la universidad, frente al estudiante. La
 * distinción gobierna tres cosas: quién entra a `/admin/*`, quién queda
 * fuera de la selección múltiple del listado, y quién no puede ser
 * deshabilitado ni eliminado desde el panel.
 *
 * Debe coincidir con `RolDelPersonal` en
 * `backend/app/schemas/vocabularios.py`, la única declaración del servidor
 * (desde el 2026-11-03; antes, `_STAFF_ROLES` en `users_service.py`). Son el
 * mismo contrato escrito dos veces; si divergen, el panel ofrece un botón
 * que el servidor rechaza.
 */
export const STAFF_ROLES = ['admin', 'clinical_reviewer'] as const

export function isStaffRole(role: string | null | undefined): boolean {
  return role != null && (STAFF_ROLES as readonly string[]).includes(role)
}

/**
 * Etiqueta legible de un rol. Un valor desconocido (backend nuevo,
 * frontend viejo) se muestra en crudo en lugar de disfrazarse de
 * «Estudiante» — mismo criterio que `formatConsentStatus` en
 * `consentLabels.ts`: es preferible un identificador raro en pantalla a
 * una etiqueta bonita que miente sobre el privilegio de una cuenta.
 */
export function formatRole(role: string | null | undefined): string {
  if (!role) return '—'
  return ROLE_LABEL[role] ?? role
}

/**
 * Casa de cada rol — a dónde va alguien cuando aterriza donde no le
 * toca, y a dónde lo manda el login. Es `Record<UserRole, string>` a
 * propósito: añadir un rol a `UserRole` sin darle casa aquí rompe la
 * compilación, que es exactamente cuando queremos enterarnos.
 *
 * El revisor clínico no tiene panel de resumen: su casa ES la cola de
 * crisis. No hay nada que resumirle antes de atender.
 */
export const ROLE_HOME: Record<UserRole, string> = {
  admin: '/admin',
  clinical_reviewer: '/admin/safety-events',
  student: '/home',
}

/**
 * Casa de un rol, tolerante con lo desconocido. Se exporta para que el
 * login aterrice en el mismo sitio que redirige el guardia — una sola
 * fuente, para que dentro de seis meses no divergan.
 *
 * El `?? '/'` cubre un rol que el backend conozca y este build no: sin
 * él saldría `<Navigate to={undefined}>`, que revienta el router. Al
 * landing, que al menos es un sitio del que se puede salir.
 */
export function homeForRole(role: string | null | undefined): string {
  return ROLE_HOME[role as UserRole] ?? '/'
}
