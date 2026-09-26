import { useId, useState, type ReactNode } from 'react'
import { Eye, EyeOff } from 'lucide-react'

interface InputProps {
  value: string
  onChange?: (next: string) => void
  type?: 'text' | 'password' | 'email' | 'tel'
  placeholder?: string
  prefix?: ReactNode
  suffix?: ReactNode
  error?: string
  readOnly?: boolean
  ariaLabel?: string
  /**
   * Para que una `<label>` de la pantalla pueda apuntar aquí con `htmlFor`.
   *
   * Sin esto, el único nombre del campo era `ariaLabel`, y las etiquetas que
   * se ven en registro y en el inicio de sesión eran decoración: no estaban
   * atadas a nada. Peor aún, decían otra cosa —«Correo institucional» en
   * pantalla, «Correo electrónico» en el nombre accesible—, así que quien
   * maneja la aplicación dictando en voz alta pedía lo que leía y no pasaba
   * nada (WCAG 2.5.3).
   */
  id?: string
  /**
   * Pista para el gestor de contraseñas del navegador. Sin ella, en el
   * inicio de sesión Chrome rellena cualquier cuenta que tenga guardada de
   * este sitio: en el QA del 2026-09-14, una estudiante recién registrada
   * llegó al login y se encontró el correo de OTRA cuenta prerrellenado,
   * pulsó sin mirar y leyó «Credenciales inválidas» justo debajo del
   * «Cuenta creada exitosamente» en verde. Un `autoComplete="username"`
   * junto al correo es la señal que le dice al navegador cuál es cuál.
   */
  autoComplete?: string
}

/**
 * Input — settings overlay form input.
 *
 * - White bg, ink-200 border (focused mabel-500 + ring-mabel glow)
 * - Optional prefix icon slot (rendered to the left, ink-400)
 * - Optional suffix slot (rendered to the right)
 * - Password type: eye toggle to reveal/hide
 * - Inline error message in danger-600 below
 */
export default function Input({
  id,
  value,
  onChange,
  type = 'text',
  placeholder,
  prefix,
  suffix,
  error,
  readOnly,
  ariaLabel,
  autoComplete,
}: InputProps) {
  const idAuto = useId()
  const campoId = id ?? idAuto
  const errorId = `${campoId}-error`
  const [focused, setFocused] = useState(false)
  const [shown, setShown] = useState(false)
  const isPass = type === 'password'
  const inputType = isPass && !shown ? 'password' : type === 'password' ? 'text' : type
  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: '10px 14px',
          background: '#fff',
          border: `1px solid ${
            error ? 'var(--danger-600)' : focused ? 'var(--mabel-500)' : 'var(--ink-200)'
          }`,
          borderRadius: 10,
          boxShadow: focused ? 'var(--ring-mabel)' : 'none',
          transition: 'all var(--dur-fast) var(--ease-out)',
        }}
      >
        {prefix ? (
          <div
            style={{
              color: 'var(--ink-400)',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            {prefix}
          </div>
        ) : null}
        <input
          id={campoId}
          value={value || ''}
          onChange={(e) => onChange?.(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          type={inputType}
          placeholder={placeholder}
          readOnly={readOnly}
          aria-label={ariaLabel}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          autoComplete={autoComplete}
          style={{
            flex: 1,
            minWidth: 0,
            border: 'none',
            // El contorno se apaga aquí a propósito: el anillo de foco lo
            // dibuja el contenedor de al lado cuando este campo se enfoca, y
            // un segundo contorno dentro de la caja daría un doble marco.
            outline: 'none',
            background: 'transparent',
            fontFamily: 'var(--font-sans)',
            fontSize: 14,
            color: 'var(--ink-900)',
          }}
        />
        {isPass ? (
          <button
            onClick={() => setShown((s) => !s)}
            type="button"
            aria-label={shown ? 'Ocultar contraseña' : 'Mostrar contraseña'}
            // El dibujo son 16 px y así se queda; la clase le pone una capa
            // invisible alrededor hasta los 24×24 que pide WCAG 2.5.8. Un
            // solo punto gobierna ocho campos: entrar, registrarse,
            // restablecer contraseña (×2) y cambiarla (×3).
            className="ojo-contrasena"
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--ink-400)',
              padding: 0,
              display: 'flex',
            }}
          >
            {shown ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        ) : null}
        {suffix ? <div style={{ color: 'var(--ink-500)' }}>{suffix}</div> : null}
      </div>
      {error ? (
        <div
          id={errorId}
          // `alert` porque aparece después de que la persona haya hecho algo
          // —enviar, salir del campo— y hasta ahora no se anunciaba: quien no
          // ve la pantalla pulsaba «Entrar» y no recibía nada.
          role="alert"
          style={{
            fontSize: 12,
            color: 'var(--danger-600)',
            marginTop: 5,
          }}
        >
          {error}
        </div>
      ) : null}
    </div>
  )
}
