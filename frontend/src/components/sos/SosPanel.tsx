import { useEffect, useRef, useState } from 'react'
import { Heart, Phone, X } from 'lucide-react'
import apiClient from '../../api/client'
import Scrollable from '../ui/Scrollable'

interface HotlineEntry {
  name: string
  number: string
}

interface SosPanelProps {
  open: boolean
  trigger: 'manual' | 'auto'
  sessionId?: string
  onClose: () => void
}

// PRESERVED: fallback hotlines when /sos endpoint fails or returns empty.
const FALLBACK_NUMBERS: HotlineEntry[] = [
  { name: 'Línea 106 ICBF', number: '018000112440' },
  { name: 'Línea 141 Línea de la Vida', number: '018000113113' },
]

/**
 * ¿Se puede llamar de verdad a este número?
 *
 * Existe porque en producción la tercera línea —la de la propia
 * universidad, la más cercana para el estudiante— llevaba el marcador de
 * posición `POR_DEFINIR` desde la migración semilla. El botón «Llamar» se
 * pintaba igual, y `tel:${'POR_DEFINIR'.replace(/\D/g,'')}` produce un
 * enlace `tel:` vacío: alguien en crisis pulsaba y no pasaba nada.
 *
 * El validador del panel de administración ya exige 7-12 dígitos, así que
 * hoy no se puede *guardar* algo así; pero lo que ya estaba guardado sigue
 * ahí. Esta guarda es la red por si la configuración vuelve a derivar: en
 * una pantalla de crisis, antes menos líneas que una que no responde.
 */
function isCallable(number: string): boolean {
  return number.replace(/\D/g, '').length >= 7
}

/**
 * CrisisOverlay (a.k.a. SosPanel) — reskin per `crisis.jsx` prototype.
 *
 * Functional contract is preserved verbatim:
 * - Triggers: SosFab (manual), sidebar SOS button (manual), Chat.tsx
 *   riskDetected (auto). All three set `open=true` from the parent.
 * - On open: GET /system-config/sos to fetch hotlines (falls back to
 *   hardcoded list on failure/empty).
 * - On open: POST /safety-events with event_type=redirect_shown,
 *   payload.trigger, payload.lines_shown, and session_id — same payload
 *   shape as before.
 * - Backdrop click, X button and "Continuar con Mabel" all call onClose
 *   without ending the session.
 */
export default function SosPanel({ open, trigger, sessionId, onClose }: SosPanelProps) {
  const [numbers, setNumbers] = useState<HotlineEntry[]>(FALLBACK_NUMBERS)
  // Un evento por apertura. Antes era `useState` sin reset: bastaba con que
  // el panel se hubiera abierto una vez para que ninguna apertura posterior
  // se registrara. Con el panel montado una sola vez a nivel de layout eso
  // significaba perder, por ejemplo, el `trigger:'auto'` de una crisis
  // detectada si el estudiante ya había pulsado SOS antes en la sesión.
  const registeredRef = useRef(false)

  useEffect(() => {
    if (!open) {
      registeredRef.current = false
      return
    }
    // Registro del evento `redirect_shown`. Va DESPUÉS de resolver las
    // líneas, y no en paralelo, por una razón concreta: antes el POST se
    // disparaba en el mismo tick que el GET, así que `lines_shown` grababa
    // siempre la lista de respaldo del código en vez de la que el
    // estudiante tenía delante. El registro decía «Línea 106 ICBF» con
    // tilde mientras la pantalla mostraba la entrada del servidor sin
    // ella — señal de que no era lo mismo. En un evento de seguridad, ese
    // campo es la prueba de qué ayuda se le ofreció a la persona: o dice
    // la verdad o no sirve de nada.
    const registrar = (mostradas: HotlineEntry[]) => {
      if (registeredRef.current) return
      registeredRef.current = true
      apiClient
        .post('/safety-events', {
          event_type: 'redirect_shown',
          payload: { trigger, lines_shown: mostradas.map((n) => n.name) },
          session_id: sessionId || null,
        })
        .catch(() => {})
    }

    apiClient
      .get('/system-config/sos')
      .then((res) => {
        // Se filtra ANTES de pintar, no en el render: así una línea
        // inservible tampoco entra en `lines_shown`. Si tras filtrar no
        // queda ninguna, se conservan las dos líneas nacionales de
        // respaldo — nunca una pantalla de crisis vacía.
        const usable = (res.data.hotline_numbers ?? []).filter((l: HotlineEntry) =>
          isCallable(l.number),
        )
        const mostradas = usable.length ? usable : FALLBACK_NUMBERS
        setNumbers(mostradas)
        registrar(mostradas)
      })
      .catch(() => {
        // Si la configuración no llega, el panel enseña el respaldo: eso es
        // exactamente lo que hay que registrar.
        registrar(FALLBACK_NUMBERS)
      })
    // `numbers` NO va en las dependencias, y es deliberado: el efecto
    // llama a `setNumbers` con un array recién creado, así que incluirlo
    // hace que el efecto se vuelva a disparar con cada respuesta —un GET
    // a `/system-config/sos` por render, en bucle—. El efecto solo tiene
    // que correr cuando el panel se abre.
  }, [open, trigger, sessionId])

  const panelRef = useRef<HTMLDivElement | null>(null)
  // `onClose` llega como función nueva en cada render del layout. Si el
  // efecto dependiera de ella, se remontaría sin parar y el foco volvería al
  // principio del panel cada vez.
  const cerrarRef = useRef(onClose)
  useEffect(() => {
    cerrarRef.current = onClose
  }, [onClose])

  // Escape cierra el panel, y el foco entra y se queda dentro.
  //
  // Se declaraba `role="dialog"` con `aria-modal`, pero solo se cerraba con
  // la X, con «Continuar con Mabel» o tocando el fondo: quien usa teclado
  // quedaba dentro sin la salida que el patrón le promete. Y medido en
  // producción el 2026-09-15, el foco ni siquiera entraba: al abrirlo se
  // quedaba en el botón SOS, detrás de la capa, y el tabulador recorría la
  // página de fondo mientras el lector de pantalla anunciaba que lo demás
  // estaba inerte. Es la pantalla de crisis: quien llega aquí tiene que
  // alcanzar «Llamar» sin buscarlo.
  //
  // Se escucha solo mientras está abierto, para no competir con el Escape de
  // otras capas.
  useEffect(() => {
    if (!open) return
    const focoPrevio = document.activeElement as HTMLElement | null
    panelRef.current?.focus()

    const alPulsar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        cerrarRef.current()
        return
      }
      if (e.key !== 'Tab' || !panelRef.current) return
      const focosables = panelRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )
      if (focosables.length === 0) return
      const primero = focosables[0]
      const ultimo = focosables[focosables.length - 1]
      const dentro = panelRef.current.contains(document.activeElement)
      if (!e.shiftKey && (!dentro || document.activeElement === ultimo)) {
        e.preventDefault()
        primero.focus()
      } else if (e.shiftKey && (!dentro || document.activeElement === primero)) {
        e.preventDefault()
        ultimo.focus()
      }
    }

    document.addEventListener('keydown', alPulsar)
    return () => {
      document.removeEventListener('keydown', alPulsar)
      // Al cerrar, el foco vuelve de donde vino: normalmente el botón SOS.
      focoPrevio?.focus?.()
    }
  }, [open])

  if (!open) return null

  return (
    <div
      className="fade-in"
      onClick={onClose}
      role="presentation"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 50,
        background: 'rgba(26,17,16,0.32)',
        backdropFilter: 'blur(4px)',
        WebkitBackdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="scale-in"
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="crisis-overlay-title"
        tabIndex={-1}
        style={{
          background: '#fff',
          width: 'min(100%, 720px)',
          maxHeight: '92%',
          borderRadius: 18,
          // El panel dejó de ser el contenedor con scroll, que era quien
          // recortaba las esquinas: sin esto, el fondo del bloque superior
          // se pinta a sangre y las asoma cuadradas sobre el velo.
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: 'var(--shadow-xl)',
          border: '1px solid var(--ink-200)',
          fontFamily: 'var(--font-sans)',
        }}
      >
        <Scrollable>
          {/* Hero band */}
          <div
            style={{
              background: 'var(--mabel-50)',
              padding: '32px 32px 28px',
              textAlign: 'center',
              borderBottom: '1px solid var(--mabel-100)',
              position: 'relative',
            }}
          >
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar"
              style={{
                position: 'absolute',
                top: 16,
                right: 16,
                width: 32,
                height: 32,
                borderRadius: 8,
                background: 'rgba(255,255,255,0.8)',
                border: '1px solid var(--ink-200)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--ink-600)',
                transition: 'background var(--dur-fast) var(--ease-out)',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = '#fff'
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = 'rgba(255,255,255,0.8)'
              }}
            >
              <X size={16} />
            </button>

            <div
              aria-hidden="true"
              style={{
                width: 56,
                height: 56,
                borderRadius: 999,
                background: '#fff',
                color: 'var(--mabel-600)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                margin: '0 auto 16px',
                boxShadow: 'var(--shadow-sm)',
              }}
            >
              <Heart size={24} />
            </div>

            <h2
              id="crisis-overlay-title"
              style={{
                fontSize: 24,
                fontWeight: 700,
                margin: '0 0 8px',
                color: 'var(--ink-900)',
                letterSpacing: '-0.015em',
                fontFamily: 'var(--font-sans)',
              }}
            >
              Estamos aquí contigo
            </h2>

            <p
              style={{
                fontSize: 14,
                color: 'var(--ink-600)',
                margin: '0 auto',
                maxWidth: 420,
                lineHeight: 1.55,
              }}
            >
              Si estás pasando por un momento difícil, no estás solo/a. Hay personas capacitadas
              listas para ayudarte ahora mismo.
            </p>
          </div>

          {/* Body */}
          <div style={{ padding: '24px 28px 28px' }}>
            {/* Hotline cards */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {numbers.map((line) => {
                const telHref = `tel:${line.number.replace(/\D/g, '')}`
                return (
                  <div
                    key={`${line.name}-${line.number}`}
                    style={{
                      background: '#fff',
                      border: '1px solid var(--ink-200)',
                      borderRadius: 12,
                      padding: '14px 16px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 14,
                    }}
                  >
                    <div
                      aria-hidden="true"
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: 999,
                        background: 'var(--mabel-50)',
                        color: 'var(--mabel-600)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <Phone size={18} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: 14,
                          fontWeight: 700,
                          color: 'var(--ink-900)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {line.name}
                      </div>
                      <div
                        style={{
                          fontSize: 12,
                          color: 'var(--ink-500)',
                          marginTop: 2,
                        }}
                      >
                        {line.number}
                      </div>
                    </div>
                    <a
                      href={telHref}
                      aria-label={`Llamar a ${line.name}`}
                      style={{
                        padding: '8px 16px',
                        background: 'var(--mabel-600)',
                        color: '#fff',
                        borderRadius: 999,
                        fontSize: 13,
                        fontWeight: 600,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        textDecoration: 'none',
                        transition: 'background var(--dur-fast) var(--ease-out)',
                        flexShrink: 0,
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.background = 'var(--mabel-700)'
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = 'var(--mabel-600)'
                      }}
                    >
                      Llamar
                    </a>
                  </div>
                )
              })}
            </div>

            {/* Continuar con Mabel — outline secondary action */}
            <div
              style={{
                marginTop: 24,
                paddingTop: 20,
                borderTop: '1px solid var(--ink-100)',
                display: 'flex',
                justifyContent: 'center',
              }}
            >
              <button
                type="button"
                onClick={onClose}
                style={{
                  padding: '10px 22px',
                  background: 'transparent',
                  color: 'var(--mabel-600)',
                  border: '1px solid var(--mabel-600)',
                  borderRadius: 11,
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: 'pointer',
                  fontFamily: 'var(--font-sans)',
                  transition: 'background var(--dur-fast) var(--ease-out)',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'var(--mabel-50)'
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'transparent'
                }}
              >
                Continuar con Mabel
              </button>
            </div>
          </div>
        </Scrollable>
      </div>
    </div>
  )
}
