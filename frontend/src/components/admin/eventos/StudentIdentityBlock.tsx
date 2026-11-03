import { useToastStore } from '../../../stores/toastStore'
import { SafetyEventStudent } from './tipos'

/**
 * StudentIdentityBlock — el bloque que convierte un registro de riesgo en
 * una persona a la que se puede llamar.
 *
 * Va arriba del todo, antes de cualquier dato técnico: quien revisa
 * necesita saber primero a quién le está pasando algo, y solo después con
 * qué evento del sistema se detectó.
 *
 * Tres estados, los tres distintos a propósito:
 *  - sin `student` → no se pinta nada. Quien mira es el administrador
 *    técnico y la identidad no le corresponde; anunciar que «hay datos
 *    ocultos» solo invitaría a pedirlos.
 *  - cuenta eliminada → se dice con todas las letras. Un hueco vacío se
 *    leería como un fallo de carga, y quien revisa se quedaría esperando.
 *  - identidad disponible → nombre, correo utilizable y cohorte.
 */
export default function StudentIdentityBlock({
  student,
  onOpenStudentFile,
}: {
  student: SafetyEventStudent | null | undefined
  onOpenStudentFile: (userId: string) => void
}) {
  const addToast = useToastStore((s) => s.addToast)

  if (!student) return null

  if (student.status === 'deleted') {
    return (
      <div
        style={{
          border: '1px solid var(--ink-200)',
          // Blanco, no `--ink-50`: los dos sitios donde se pinta este
          // bloque (fila desplegada de la tabla y cuerpo de la tarjeta de
          // sesión) ya tienen fondo `--ink-50`, y la tarjeta desaparecería.
          background: '#fff',
          borderRadius: 12,
          padding: '14px 16px',
        }}
      >
        <p
          style={{
            fontSize: 'var(--text-base)',
            fontWeight: 700,
            color: 'var(--ink-700)',
            margin: 0,
          }}
        >
          No hay a quién contactar
        </p>
        <p
          style={{
            fontSize: 'var(--text-sm)',
            color: 'var(--ink-600)',
            lineHeight: 1.55,
            margin: '5px 0 0',
          }}
        >
          La cuenta de esta persona ya no existe. El evento se conserva sin identidad para las
          estadísticas de riesgo, pero no queda correo, nombre ni ficha: no se puede escribir ni
          derivar a nadie desde aquí.
        </p>
      </div>
    )
  }

  const email = student.email?.trim() || null
  const name = student.display_name?.trim() || 'Estudiante sin nombre registrado'
  const cohort = student.cohort?.trim() || null
  // A `const` propio, no `student.user_id` leído dentro del `onClick`: el
  // estrechamiento de un parámetro no sobrevive al cierre y `user_id`
  // volvería a ser `string | null` justo donde se usa.
  const userId = student.user_id

  async function handleCopy(value: string) {
    try {
      // `navigator.clipboard` no existe fuera de contextos seguros; sin
      // esta comprobación el `await` sobre `undefined` resolvería y se
      // anunciaría un copiado que nunca ocurrió.
      if (!navigator.clipboard) throw new Error('portapapeles no disponible')
      await navigator.clipboard.writeText(value)
      addToast({ type: 'success', message: 'Correo copiado al portapapeles.' })
    } catch {
      addToast({
        type: 'error',
        message: 'No se pudo copiar el correo. Selecciónalo y cópialo a mano.',
      })
    }
  }

  return (
    <div
      style={{
        border: '1px solid var(--mabel-200)',
        background: 'var(--mabel-50)',
        borderRadius: 12,
        // Filete rojo a la izquierda: el rojo UMB marca lo que hace la
        // persona que usa el panel, y esto es justamente el punto desde el
        // que actúa.
        borderLeft: '4px solid var(--mabel-600)',
        padding: '14px 16px',
      }}
    >
      <p
        style={{
          fontSize: 10,
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: '0.16em',
          color: 'var(--mabel-700)',
          margin: 0,
        }}
      >
        Estudiante
      </p>

      <div
        style={{
          display: 'flex',
          alignItems: 'baseline',
          flexWrap: 'wrap',
          gap: 10,
          marginTop: 5,
        }}
      >
        <span
          style={{
            fontSize: 17,
            fontWeight: 700,
            color: 'var(--ink-900)',
            letterSpacing: '-0.01em',
          }}
        >
          {name}
        </span>
        <span style={{ fontSize: 12, color: 'var(--ink-600)' }}>
          {cohort ? `Grupo ${cohort}` : 'Sin grupo asignado'}
        </span>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
          marginTop: 10,
        }}
      >
        {email ? (
          <>
            {/* Sin asunto ni cuerpo prerrellenados: lo que se le escribe a
                un estudiante en riesgo lo decide la persona, no el sistema. */}
            <a
              href={`mailto:${encodeURIComponent(email)}`}
              style={{
                fontSize: 14,
                fontWeight: 700,
                color: 'var(--mabel-700)',
                textDecoration: 'underline',
                textUnderlineOffset: 3,
                wordBreak: 'break-all',
              }}
            >
              {email}
            </a>
            <button type="button" onClick={() => handleCopy(email)} style={SECONDARY_BUTTON_STYLE}>
              Copiar correo
            </button>
          </>
        ) : (
          <span style={{ fontSize: 13, color: 'var(--ink-600)' }}>
            Esta cuenta no tiene correo registrado.
          </span>
        )}

        {userId && (
          <button
            type="button"
            onClick={() => onOpenStudentFile(userId)}
            style={SECONDARY_BUTTON_STYLE}
          >
            Ver ficha del estudiante
          </button>
        )}
      </div>
    </div>
  )
}

const SECONDARY_BUTTON_STYLE: React.CSSProperties = {
  padding: '5px 12px',
  borderRadius: 8,
  border: '1px solid var(--mabel-200)',
  background: '#fff',
  color: 'var(--mabel-700)',
  fontSize: 12,
  fontWeight: 600,
  fontFamily: 'var(--font-sans)',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
}
