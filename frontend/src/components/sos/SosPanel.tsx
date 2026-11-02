import { useEffect, useRef, useState } from 'react'
import { Heart, Phone, X } from 'lucide-react'
import apiClient from '../../api/client'
import Scrollable from '../ui/Scrollable'
import { useDialogoModal } from '../../hooks/useDialogoModal'
import { lineasUsables, type LineaDeCrisis } from '../../utils/lineasMarcables'
import { FALLBACK_NUMBERS } from './lineasDeRespaldo'

type HotlineEntry = LineaDeCrisis

interface SosPanelProps {
  open: boolean
  trigger: 'manual' | 'auto'
  sessionId?: string
  onClose: () => void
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
    // Solo cuenta la respuesta de esta apertura. El panel vive montado en el
    // layout y el cliente no tiene tiempo de espera: con la red lenta, la
    // respuesta de una apertura ya cerrada puede llegar durante la siguiente,
    // o con el panel cerrado. Hasta el 2026-09-26 esa respuesta vieja pintaba
    // y registraba igual: dejaba en pantalla unas líneas y en `lines_shown`
    // otras, o se registraba con el panel cerrado y la apertura siguiente —la
    // automática de una crisis, por ejemplo— ya no se registraba (validación
    // de ⑦, C5 y P3). La limpieza del efecto la da por vencida al cerrar el
    // panel o al cambiar la apertura.
    let vigente = true
    // Registro del evento `redirect_shown`. Va DESPUÉS de resolver las
    // líneas, y no en paralelo, por una razón concreta: antes el POST se
    // disparaba en el mismo tick que el GET, así que `lines_shown` grababa
    // siempre la lista de respaldo del código en vez de la que el
    // estudiante tenía delante. El registro nombraba las líneas del
    // respaldo del código mientras la pantalla mostraba las del servidor
    // — señal de que no era lo mismo. En un evento de seguridad, ese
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
        if (!vigente) return
        // Se filtra ANTES de pintar, no en el render: así una línea
        // inservible tampoco entra en `lines_shown`. Si tras filtrar no
        // queda ninguna, se conservan las líneas nacionales de respaldo —
        // nunca una pantalla de crisis vacía.
        //
        // Inservible es lo que no se puede marcar. La línea de la propia
        // universidad llevaba el marcador `POR_DEFINIR` desde la migración
        // semilla, el botón «Llamar» se pintaba igual y el enlace `tel:`
        // salía vacío: alguien en crisis pulsaba y no pasaba nada. La regla
        // es la del chat (`lineasUsables`, la misma que `_lineas_usables`):
        // hasta el 2026-09-26 aquí se exigían siete dígitos o más, y el panel
        // descartaba la 123, la 106 y la 155 que Mabel sí nombraba.
        const usable = lineasUsables(res.data?.hotline_numbers)
        const mostradas = usable.length ? usable : FALLBACK_NUMBERS
        setNumbers(mostradas)
        registrar(mostradas)
      })
      .catch(() => {
        if (!vigente) return
        // Si la configuración no llega, el panel enseña el respaldo y registra
        // eso mismo. Hay que pintarlo aquí y no dar por hecho que ya estaba:
        // el panel vive montado en el layout y conserva la lista de la
        // apertura anterior. Hasta el 2026-09-26, una segunda apertura con la
        // configuración caída seguía enseñando las líneas de la primera y
        // registraba las del respaldo (validación de ⑦, I1).
        setNumbers(FALLBACK_NUMBERS)
        registrar(FALLBACK_NUMBERS)
      })
    return () => {
      vigente = false
    }
    // `numbers` NO va en las dependencias, y es deliberado: el efecto
    // llama a `setNumbers` con un array recién creado, así que incluirlo
    // hace que el efecto se vuelva a disparar con cada respuesta —un GET
    // a `/system-config/sos` por render, en bucle—. El efecto solo tiene
    // que correr cuando el panel se abre.
  }, [open, trigger, sessionId])

  const panelRef = useRef<HTMLDivElement | null>(null)

  // Escape cierra, el foco entra y no se escapa. Medido en producción el
  // 2026-09-15: al abrirlo el foco se quedaba en el botón SOS, detrás de la
  // capa, y el tabulador recorría la página de fondo mientras el lector de
  // pantalla anunciaba que lo demás estaba inerte. Es la pantalla de crisis:
  // quien llega aquí tiene que alcanzar «Llamar» sin buscarlo.
  useDialogoModal(open, panelRef, onClose)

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
        className="scale-in dialogo-sin-anillo"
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
