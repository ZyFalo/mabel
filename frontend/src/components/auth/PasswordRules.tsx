import { Check } from 'lucide-react'

/**
 * PasswordRules — las reglas de contraseña, TODAS a la vista desde el
 * principio.
 *
 * El defecto que arregla (QA 2026-09-14): el campo anunciaba «Mínimo 8
 * caracteres» y el backend exige cuatro cosas. La interfaz las revelaba
 * de una en una —arreglas la longitud y aparece «falta 1 mayúscula»,
 * arreglas eso y aparece «falta 1 número»—, así que registrarse costaba
 * cinco intentos. Una persona angustiada abandona mucho antes del
 * quinto.
 *
 * CONTRATO CON EL BACKEND: estas cuatro reglas son el espejo exacto de
 * `validate_password_strength` en `backend/app/schemas/auth.py`, que se
 * repite idéntico en `RegisterRequest`, `ResetPasswordRequest` y
 * `ChangePasswordRequest`. Si cambias una de las dos partes, cambia la
 * otra: aquí la pantalla promete y allí el servidor rechaza, y cuando
 * divergen el estudiante ve un error que la interfaz juraba imposible.
 *
 * Reglas propias de UNA pantalla (p. ej. «distinta de la actual», que
 * solo aplica al cambio de contraseña y vive en `AccountService`, no en
 * el schema) NO van aquí: se pasan por `extra` desde esa pantalla.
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

const STRENGTH = [
  { label: 'Débil', color: 'var(--danger-600)' },
  { label: 'Débil', color: 'var(--danger-600)' },
  { label: 'Regular', color: 'var(--warn-600)' },
  { label: 'Buena', color: 'var(--warn-600)' },
  { label: 'Fuerte', color: 'var(--success-600)' },
] as const

interface PasswordRulesProps {
  password: string
  /**
   * Reglas adicionales de esta pantalla. Se listan debajo de las cuatro
   * del backend pero NO cuentan para la barra: la barra mide la fuerza
   * de la contraseña, y «que sea distinta de la anterior» no la hace
   * más fuerte.
   */
  extra?: PasswordRule[]
  /**
   * Tras un envío fallido, pinta en rojo lo que falta. Antes del primer
   * intento se quedan en gris a propósito: abrir un registro con cuatro
   * avisos rojos es hostil, y todavía no ha hecho nada mal.
   */
  showErrors?: boolean
}

export default function PasswordRules({ password, extra, showErrors }: PasswordRulesProps) {
  const core = passwordRules(password)
  // La barra tiene un segmento por regla del backend, no un porcentaje
  // abstracto: cada tramo se corresponde con una línea de la lista de
  // abajo, así que «me falta un tramo» y «me falta esta regla» son la
  // misma información contada dos veces, no dos medidas distintas.
  const score = core.filter((r) => r.ok).length
  const strength = STRENGTH[score]
  const rules = extra ? [...core, ...extra] : core

  return (
    <div style={{ marginTop: 8 }}>
      <div style={{ display: 'flex', gap: 4 }} aria-hidden>
        {core.map((rule, i) => (
          <div
            key={rule.label}
            style={{
              height: 6,
              flex: 1,
              borderRadius: 999,
              background: i < score ? strength.color : 'var(--ink-100)',
              transition: 'background var(--dur-fast) var(--ease-out)',
            }}
          />
        ))}
      </div>

      <p
        style={{
          fontSize: 11,
          margin: '6px 0 0',
          color: 'var(--ink-500)',
        }}
      >
        {password.length > 0 ? (
          <>
            Seguridad: <strong style={{ color: strength.color }}>{strength.label}</strong>
          </>
        ) : (
          'Tu contraseña necesita:'
        )}
      </p>

      <ul
        style={{
          listStyle: 'none',
          margin: '6px 0 0',
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 4,
        }}
      >
        {rules.map((rule) => {
          const pending = !rule.ok && showErrors
          return (
            <li
              key={rule.label}
              // El estado va en el aria-label en vez de en un aria-live:
              // anunciarlo en cada pulsación convertiría el lector de
              // pantalla en ruido. Quien navegue la lista oye si cada
              // regla está cumplida; quien escriba no es interrumpido.
              aria-label={`${rule.label}: ${rule.ok ? 'cumplido' : 'pendiente'}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 7,
                fontSize: 12,
                lineHeight: 1.4,
                color: rule.ok
                  ? 'var(--ink-600)'
                  : pending
                    ? 'var(--danger-700)'
                    : 'var(--ink-500)',
                transition: 'color var(--dur-fast) var(--ease-out)',
              }}
            >
              <span
                aria-hidden
                style={{
                  width: 14,
                  height: 14,
                  flexShrink: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {rule.ok ? (
                  <Check size={13} strokeWidth={3} color="var(--success-600)" />
                ) : (
                  <span
                    style={{
                      width: 5,
                      height: 5,
                      borderRadius: '50%',
                      background: pending ? 'var(--danger-600)' : 'var(--ink-300)',
                    }}
                  />
                )}
              </span>
              <span>{rule.label}</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
