/**
 * Dominio institucional de estudiantes (D-24). Espejo de
 * `INSTITUTIONAL_EMAIL_DOMAINS` del backend: si cambia allí, cambia aquí.
 */
export const INSTITUTIONAL_EMAIL_DOMAIN = 'academia.umb.edu.co'

export const INSTITUTIONAL_EMAIL_RE = new RegExp(
  `^[a-zA-Z0-9._%+-]+@${INSTITUTIONAL_EMAIL_DOMAIN.replace(/\./g, '\\.')}$`,
)

export const INSTITUTIONAL_EMAIL_PLACEHOLDER = `tu.nombre@${INSTITUTIONAL_EMAIL_DOMAIN}`
