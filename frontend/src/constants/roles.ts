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
 */
export const ROLE_LABEL: Record<string, string> = {
  student: 'Estudiante',
  admin: 'Administración',
  clinical_reviewer: 'Revisión clínica',
  system: 'Sistema',
}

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
}

/**
 * Cuentas de personal de la universidad, frente al estudiante. La
 * distinción gobierna tres cosas: quién entra a `/admin/*`, quién queda
 * fuera de la selección múltiple del listado, y quién no puede ser
 * deshabilitado ni eliminado desde el panel.
 *
 * Debe coincidir con `_STAFF_ROLES` en
 * `backend/app/services/admin/users_service.py`. Son el mismo contrato
 * escrito dos veces; si divergen, el panel ofrece un botón que el
 * servidor rechaza.
 */
export const STAFF_ROLES = ['admin', 'clinical_reviewer'] as const

export function isStaffRole(role: string | null | undefined): boolean {
  return role === 'admin' || role === 'clinical_reviewer'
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

export function formatRoleCompact(role: string | null | undefined): string {
  if (!role) return '—'
  return ROLE_LABEL_COMPACT[role] ?? ROLE_LABEL[role] ?? role
}
