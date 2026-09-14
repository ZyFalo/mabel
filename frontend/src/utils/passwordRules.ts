/**
 * Las reglas de contraseña, en un módulo aparte del componente que las
 * pinta. Separado por `react-refresh/only-export-components`: un archivo
 * que exporta componentes Y funciones pierde la recarga en caliente, y
 * además esta lógica la usan pantallas que no pintan la lista.
 *
 * CONTRATO CON EL BACKEND: estas cuatro reglas son el espejo exacto de
 * `validate_password_strength` en `backend/app/schemas/auth.py`, que se
 * repite idéntico en `RegisterRequest`, `ResetPasswordRequest` y
 * `ChangePasswordRequest`. Si cambias una de las dos partes, cambia la
 * otra: aquí la pantalla promete y allí el servidor rechaza, y cuando
 * divergen el estudiante ve un error que la interfaz juraba imposible.
 *
 * Reglas propias de UNA pantalla —por ejemplo «distinta de la actual»,
 * que solo aplica al cambio de contraseña y vive en `AccountService`, no
 * en el schema— NO van aquí: se pasan por `extra` desde esa pantalla.
 */

export interface PasswordRule {
  label: string
  ok: boolean
}

/** Las 4 reglas de `validate_password_strength`, en el mismo orden. */
export function passwordRules(pw: string): PasswordRule[] {
  return [
    { label: 'Al menos 8 caracteres', ok: pw.length >= 8 },
    { label: 'Una letra mayúscula (A–Z)', ok: /[A-Z]/.test(pw) },
    { label: 'Un número (0–9)', ok: /[0-9]/.test(pw) },
    { label: 'Un carácter especial (!, ?, #, …)', ok: /[^a-zA-Z0-9]/.test(pw) },
  ]
}

/** ¿Pasaría el validador del backend? Úsalo para habilitar el submit. */
export function passwordMeetsRules(pw: string): boolean {
  return passwordRules(pw).every((r) => r.ok)
}
