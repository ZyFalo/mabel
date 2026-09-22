import { useEffect, useId, useRef, useState } from 'react'
import apiClient from '../../api/client'
import { useDialogoModal } from '../../hooks/useDialogoModal'
import { useToastStore } from '../../stores/toastStore'
import Scrollable from '../ui/Scrollable'

/**
 * StudentFilePanel — ficha de consulta del estudiante detrás de un evento
 * de seguridad.
 *
 * Se abre desde el bloque de identidad de un evento y responde a la única
 * pregunta que queda después de saber a quién contactar: qué más conviene
 * saber antes de escribirle. Nada más.
 *
 * Es deliberadamente de SOLO LECTURA. La ficha administrativa
 * (`UserDetailDrawer`) deshabilita, reactiva, elimina y cambia cohorte;
 * nada de eso le corresponde a quien revisa por motivos clínicos, así que
 * este panel no comparte código con aquella: replica su forma —ancho,
 * fondo oscurecido, cierre con ESC— sin heredar sus acciones. Dos paneles
 * que se parecen pero hacen cosas distintas es exactamente lo que se
 * quiere aquí; fundirlos reabriría la puerta a que un rol ejecute lo que
 * no le toca.
 *
 * Se monta al nivel de la página, nunca dentro de una fila desplegada de
 * la tabla: el contenedor de `DataTable` recorta con `overflow: hidden` y
 * el panel quedaría cortado por el borde de la fila.
 */

interface StudentFileDetail {
  id: string
  email_masked: string
  /**
   * Correo real. El backend solo lo rellena para el rol de revisión
   * clínica; para cualquier otro llega en `null` y se cae al enmascarado.
   */
  email?: string | null
  display_name: string | null
  cohort: string | null
  created_at: string
  disabled_at: string | null
  disabled_reason: string | null
  total_sessions: number
  last_session_at: string | null
  // `null` para quien no ve la identidad (R-2, 2026-09-21): el servidor ni
  // siquiera emite la consulta. No es `number` con cero por defecto — un
  // cero afirmaría «no tiene ninguno», que es justo lo que no se sabe.
  total_safety_events: number | null
}

interface StudentFilePanelProps {
  /** `null` cierra el panel; un id lo abre y dispara la consulta. */
  userId: string | null
  onClose: () => void
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  try {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return '—'
    return d.toLocaleString('es-CO', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return '—'
  }
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  try {
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return '—'
    return d.toLocaleDateString('es-CO', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
  } catch {
    return '—'
  }
}

export default function StudentFilePanel({ userId, onClose }: StudentFilePanelProps) {
  const addToast = useToastStore((s) => s.addToast)
  const [data, setData] = useState<StudentFileDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Un diálogo de verdad (`useDialogoModal`): el foco entra al abrir, el
  // tabulador no se escapa a la página de detrás, Escape cierra y el foco
  // vuelve a quien abrió la ficha. Hasta el 2026-09-22 solo se cerraba con
  // Escape: declaraba `aria-modal` y dejaba recorrer con el tabulador la
  // cola de detrás, que ese atributo promete inerte.
  const panelRef = useRef<HTMLDivElement>(null)
  const idTitulo = useId()
  useDialogoModal(!!userId, panelRef, onClose)

  // `cancelled` descarta la respuesta de una ficha que ya no es la
  // abierta: sin él, abrir dos eventos seguidos podía dejar en pantalla
  // los datos de la persona equivocada — el peor fallo posible en una
  // pantalla desde la que alguien va a llamar por teléfono.
  useEffect(() => {
    if (!userId) {
      setData(null)
      setError(null)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    apiClient
      .get<StudentFileDetail>(`/admin/users/${encodeURIComponent(userId)}`)
      .then((res) => {
        if (cancelled) return
        setData(res.data ?? null)
      })
      .catch((err) => {
        if (cancelled) return
        const status = (err as { response?: { status?: number } })?.response?.status
        const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data
          ?.detail
        // Un panel en blanco se lee como «no hay datos»; hay que decir que
        // la consulta falló y ofrecer volver a intentarlo.
        setError(
          detail ??
            (status === 404
              ? 'Esta ficha ya no existe. Es posible que la cuenta se haya eliminado.'
              : 'No se pudo cargar la ficha del estudiante.'),
        )
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [userId])

  // Mientras llega la respuesta de la ficha recién abierta, `data` aún
  // contiene la anterior: comparar el id evita pintar la equivocada.
  const detail = data && data.id === userId ? data : null
  const showSkeleton = loading && !detail
  const isDisabled = !!detail?.disabled_at
  const realEmail = detail?.email?.trim() || null

  async function handleCopyEmail(email: string) {
    try {
      // `navigator.clipboard` no existe fuera de contextos seguros; sin
      // esta comprobación el `await` sobre `undefined` resolvería y se
      // anunciaría un copiado que nunca ocurrió.
      if (!navigator.clipboard) throw new Error('portapapeles no disponible')
      await navigator.clipboard.writeText(email)
      addToast({ type: 'success', message: 'Correo copiado al portapapeles.' })
    } catch {
      addToast({
        type: 'error',
        message: 'No se pudo copiar el correo. Selecciónalo y cópialo a mano.',
      })
    }
  }

  if (!userId) return null

  return (
    <>
      {/* Fondo — pulsar fuera cierra el panel. */}
      <div
        onClick={onClose}
        aria-hidden="true"
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(26, 17, 16, 0.35)',
          zIndex: 50,
        }}
      />
      {/* `div` y no `aside`: ARIA no admite `role="dialog"` en un `<aside>`
          (axe: `aria-allowed-role`). Es un diálogo, no contenido complementario. */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitulo}
        // -1: recibe el foco al abrirse sin ser una parada del tabulador.
        tabIndex={-1}
        style={{
          outline: 'none',
          position: 'fixed',
          top: 0,
          right: 0,
          bottom: 0,
          width: 'min(420px, 92vw)',
          background: '#fff',
          boxShadow: '-12px 0 32px -8px rgba(26, 17, 16, 0.18)',
          zIndex: 51,
          display: 'flex',
          flexDirection: 'column',
          fontFamily: 'var(--font-sans)',
        }}
      >
        <header
          style={{
            padding: '18px 22px',
            borderBottom: '1px solid var(--ink-200)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <p
              // El diálogo se nombra con el antetítulo, que no cambia. El título
              // con el nombre de la persona se pinta «Cargando…» cuando el foco
              // entra, y el nombre de un diálogo se anuncia justo entonces: se oía
              // «Cargando…» y no se corregía.
              id={idTitulo}
              style={{
                fontSize: 10.5,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.16em',
                color: 'var(--mabel-700)',
                margin: 0,
              }}
            >
              Ficha del estudiante
            </p>
            <h2
              style={{
                fontSize: 19,
                fontWeight: 700,
                color: 'var(--ink-900)',
                margin: '5px 0 0',
                letterSpacing: '-0.01em',
                lineHeight: 1.2,
                wordBreak: 'break-word',
              }}
            >
              {showSkeleton
                ? 'Cargando…'
                : detail?.display_name?.trim() || 'Estudiante sin nombre registrado'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar la ficha"
            style={{
              width: 32,
              height: 32,
              flexShrink: 0,
              borderRadius: 8,
              border: 'none',
              background: 'transparent',
              cursor: 'pointer',
              fontSize: 20,
              color: 'var(--ink-500)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            onMouseEnter={(e) =>
              ((e.currentTarget as HTMLElement).style.background = 'var(--ink-100)')
            }
            onMouseLeave={(e) =>
              ((e.currentTarget as HTMLElement).style.background = 'transparent')
            }
          >
            ×
          </button>
        </header>

        <Scrollable wrapperStyle={{ flex: 1 }} style={{ padding: '18px 22px' }}>
          {showSkeleton ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="animate-pulse"
                  style={{ height: 74, background: 'var(--ink-100)', borderRadius: 10 }}
                />
              ))}
            </div>
          ) : error ? (
            <div
              role="alert"
              style={{
                padding: '14px 16px',
                borderRadius: 10,
                background: 'var(--danger-50)',
                color: 'var(--danger-700)',
                border: '1px solid var(--danger-200)',
                fontSize: 13,
                lineHeight: 1.5,
              }}
            >
              <p style={{ margin: 0, fontWeight: 700 }}>No se pudo abrir la ficha</p>
              <p style={{ margin: '4px 0 0' }}>{error}</p>
            </div>
          ) : detail ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <Section title="Cómo contactarle">
                <Row label="Nombre" value={detail.display_name?.trim() || '—'} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 4 }}>
                  <span style={LABEL_STYLE}>Correo</span>
                  {realEmail ? (
                    <>
                      <a
                        href={`mailto:${encodeURIComponent(realEmail)}`}
                        style={{
                          fontSize: 14,
                          fontWeight: 700,
                          color: 'var(--mabel-700)',
                          textDecoration: 'underline',
                          textUnderlineOffset: 3,
                          wordBreak: 'break-all',
                        }}
                      >
                        {realEmail}
                      </a>
                      <button
                        type="button"
                        onClick={() => handleCopyEmail(realEmail)}
                        style={{
                          alignSelf: 'flex-start',
                          padding: '5px 11px',
                          borderRadius: 8,
                          border: '1px solid var(--ink-200)',
                          background: '#fff',
                          color: 'var(--ink-700)',
                          fontSize: 12,
                          fontWeight: 600,
                          fontFamily: 'var(--font-sans)',
                          cursor: 'pointer',
                        }}
                      >
                        Copiar correo
                      </button>
                    </>
                  ) : (
                    // Sin rol clínico el backend manda solo el enmascarado.
                    // Se muestra tal cual, sin enlace: no sirve para escribir.
                    <span style={{ fontSize: 14, color: 'var(--ink-700)' }}>
                      {detail.email_masked}
                    </span>
                  )}
                </div>
                <Row label="Grupo" value={detail.cohort?.trim() || 'Sin grupo asignado'} />
              </Section>

              <Section title="Estado de la cuenta">
                <Row
                  label="Acceso a Mabel"
                  value={
                    isDisabled ? (
                      <span style={{ color: 'var(--danger-700)', fontWeight: 700 }}>
                        Deshabilitada
                      </span>
                    ) : (
                      <span style={{ color: 'var(--success-700)', fontWeight: 700 }}>Activa</span>
                    )
                  }
                />
                {isDisabled && (
                  <>
                    {/* Importa para quien va a contactar: si la cuenta está
                        deshabilitada, la persona no puede volver a entrar a
                        hablar con Mabel aunque se le responda. */}
                    <p style={{ ...HINT_STYLE, marginTop: 2 }}>
                      Esta persona no puede entrar a Mabel mientras la cuenta siga deshabilitada.
                    </p>
                    <Row label="Desde" value={formatDateTime(detail.disabled_at)} />
                    {detail.disabled_reason && (
                      <Row label="Motivo" value={detail.disabled_reason} />
                    )}
                  </>
                )}
                <Row label="Se registró" value={formatDate(detail.created_at)} />
              </Section>

              <Section title="Uso de Mabel">
                <Row label="Conversaciones" value={detail.total_sessions} />
                <Row label="Última vez que la usó" value={formatDateTime(detail.last_session_at)} />
                {/* Solo si llega. Desde el 2026-09-21 el servidor devuelve
                    `null` a quien no ve la identidad (R-2), y `Row` pinta el
                    valor crudo: sin esta condición la fila quedaría con su
                    etiqueta y un hueco al lado. */}
                {typeof detail.total_safety_events === 'number' && (
                  <Row label="Eventos de seguridad" value={detail.total_safety_events} />
                )}
                <p style={HINT_STYLE}>
                  Son los recuentos acumulados de esta persona. El contenido de las conversaciones
                  no se muestra aquí ni en ninguna otra pantalla del panel.
                </p>
              </Section>
            </div>
          ) : null}
        </Scrollable>

        <footer
          style={{
            padding: '14px 22px',
            borderTop: '1px solid var(--ink-200)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          {/* Se dice antes de cerrar, no en letra pequeña escondida: quien
              consulta tiene derecho a saber que su consulta queda anotada. */}
          <p style={{ ...HINT_STYLE, margin: 0 }}>
            Esta ficha es de consulta: desde aquí no se modifica nada de la cuenta. Cada apertura
            queda registrada en la bitácora de auditoría.
          </p>
          <button
            type="button"
            onClick={onClose}
            style={{
              alignSelf: 'flex-end',
              padding: '8px 16px',
              borderRadius: 8,
              border: '1px solid var(--ink-200)',
              background: '#fff',
              color: 'var(--ink-700)',
              fontSize: 13,
              fontWeight: 600,
              fontFamily: 'var(--font-sans)',
              cursor: 'pointer',
            }}
          >
            Cerrar
          </button>
        </footer>
      </div>
    </>
  )
}

const LABEL_STYLE: React.CSSProperties = {
  fontSize: 10.5,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.12em',
  color: 'var(--ink-500)',
}

const HINT_STYLE: React.CSSProperties = {
  fontSize: 11.5,
  color: 'var(--ink-500)',
  lineHeight: 1.5,
  margin: '6px 0 0',
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3
        style={{
          ...LABEL_STYLE,
          margin: '0 0 8px',
          paddingBottom: 6,
          borderBottom: '1px solid var(--ink-100)',
        }}
      >
        {title}
      </h3>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>{children}</div>
    </section>
  )
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: 14,
        fontSize: 13,
      }}
    >
      <span style={{ color: 'var(--ink-500)', flexShrink: 0 }}>{label}</span>
      <span
        style={{
          color: 'var(--ink-900)',
          fontWeight: 600,
          textAlign: 'right',
          wordBreak: 'break-word',
        }}
      >
        {value}
      </span>
    </div>
  )
}
