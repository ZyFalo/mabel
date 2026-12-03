/**
 * LlmStatusChip — la ÚNICA píldora de estado del header del chat.
 *
 * Fusiona dos señales que antes iban separadas: si la sesión está activa
 * o finalizada, y cómo está el LLM (warm/cold/down/unknown, capa 4 del UX
 * de espera). En escritorio se lee «Mabel lista», «Mabel despertando» o «Mabel
 * no disponible», como lo cita el Manual de Usuario (hasta el 2026-12-02 llevaba
 * delante «Activa ·»); en móvil, solo un punto para no apretar el header.
 *
 * ACCESIBILIDAD (audit 2026-05-24): es un <button> con popover-on-click
 * (Enter/Space abre, Esc cierra, click fuera cierra).
 *
 * `provider` solo llega en el panel de administración. En las vistas del
 * estudiante no se pasa, y el backend tampoco lo devuelve a quien no sea
 * administrador: hasta el 2026-09-15 el desplegable decía el nombre del motor
 * a cualquiera que lo abriera, y el `aria-label` lo dictaba en voz alta. Choca
 * con la identidad única que pide `CLAUDE.md`.
 *
 * `provider` es el nombre del motor tal como lo declara su ficha en el servidor
 * (`provider_label` de `/llm/health`). Este archivo no conoce ningún motor
 * (cambio `motores-declarados`, 2026-10-17): hasta entonces tenía su propia
 * tabla de nombres, que había que tocar con cada motor nuevo.
 *
 * El dato legal —que el texto viaja a un modelo operado por Google fuera
 * de Colombia— no desaparece: vive donde corresponde, en el consentimiento
 * que el estudiante firma, con su contexto y su base jurídica, en vez de
 * asomar como una marca suelta en la cabecera del chat.
 *
 * LAS DURACIONES del desplegable salen de `constants/llmWait.ts` y no de
 * un número escrito aquí. Hasta el 2026-09-21 el estado `cold` prometía
 * «hasta 90 segundos». La cifra se retiró mientras producción corrió
 * Gemini, que no tiene arranque en frío; desde ese mismo día vuelve a
 * servir Mabel-Gemma4 en Modal, que sí lo tiene, y el desplegable de
 * `cold` sigue sin cifra: dice que la primera respuesta tarda más y que
 * las siguientes serán rápidas, sin dar la espera por fallida. La única
 * cifra en voz alta es la del estado listo, interpolada del objetivo de la
 * cuenta atrás del perfil caliente.
 */
import { useEffect, useRef, useState } from 'react'
import type { LlmProvider, LlmStatus } from '../../hooks/useLlmPrewarm'
import { TYPICAL_WAIT_SECONDS } from '../../constants/llmWait'

interface LlmStatusChipProps {
  status: LlmStatus
  /** Nombre del motor activo, el de su ficha. Solo se pasa desde el panel de administración. */
  provider?: LlmProvider
  /** Sesión terminada → píldora gris «Finalizada», sin popover. */
  sessionEnded?: boolean
  /** Móvil: un punto sin texto, con el mismo nombre accesible y el mismo popover. */
  compact?: boolean
  /**
   * Lo pinta el lado del estudiante (P05, 2026-10-17): el nombre accesible no
   * empieza por «Sesión activa». El estudiante tiene conversaciones, no
   * sesiones, y en el check-in todavía no hay ninguna. Sin la prop queda como
   * estaba, que es como lo lee el personal en el Resumen del panel.
   */
  paraElEstudiante?: boolean
}

const PRESETS: Record<
  LlmStatus,
  { label: string; bg: string; color: string; dot: string; detail: string }
> = {
  warm: {
    label: 'Mabel lista',
    bg: 'var(--success-50)',
    color: 'var(--success-700)',
    dot: 'var(--success-600)',
    detail: `El modelo está listo: casi todas las respuestas llegan en menos de ${TYPICAL_WAIT_SECONDS} segundos.`,
  },
  cold: {
    label: 'Mabel despertando',
    bg: 'var(--warn-50)',
    color: 'var(--warn-700)',
    dot: 'var(--warn-600)',
    detail:
      'El modelo estaba en pausa por inactividad. La primera respuesta puede tardar algo más de lo normal; las siguientes serán rápidas.',
  },
  down: {
    label: 'Mabel no disponible',
    bg: 'var(--danger-50)',
    color: 'var(--danger-700)',
    dot: 'var(--danger-600)',
    detail: 'No se puede contactar el servicio del modelo. Intenta de nuevo en unos minutos.',
  },
  unknown: {
    label: 'Verificando…',
    bg: 'var(--ink-100)',
    color: 'var(--ink-500)',
    dot: 'var(--ink-400)',
    detail: 'Comprobando estado del modelo…',
  },
}

const pillStyle = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '3px 9px',
  borderRadius: 'var(--r-full)',
  fontSize: 'var(--text-xs)',
  fontWeight: 600,
  fontFamily: 'var(--font-sans)',
  whiteSpace: 'nowrap',
  flexShrink: 0,
  border: 'none',
} as const

export default function LlmStatusChip({
  status,
  provider,
  sessionEnded = false,
  compact = false,
  paraElEstudiante = false,
}: LlmStatusChipProps) {
  const p = PRESETS[status]
  const providerLabel = provider || null
  const [open, setOpen] = useState(false)
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    function onClick(e: MouseEvent) {
      const t = e.target as Node
      if (
        popoverRef.current &&
        !popoverRef.current.contains(t) &&
        buttonRef.current &&
        !buttonRef.current.contains(t)
      ) {
        setOpen(false)
      }
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onClick)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onClick)
    }
  }, [open])

  if (sessionEnded) {
    return (
      <span
        // Solo lo pinta la cabecera de una conversación: el panel no pasa
        // `sessionEnded`.
        aria-label="Conversación finalizada"
        style={{ ...pillStyle, background: 'var(--ink-100)', color: 'var(--ink-700)' }}
      >
        <span
          aria-hidden
          style={{
            width: 7,
            height: 7,
            borderRadius: '50%',
            background: 'currentColor',
            opacity: 0.6,
          }}
        />
        Finalizada
      </span>
    )
  }

  const label = p.label

  return (
    <span style={{ position: 'relative', display: 'inline-flex', minWidth: 0 }}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={
          paraElEstudiante
            ? `${p.label}. ${p.detail} Pulsa para más detalle.`
            : providerLabel
              ? `Sesión activa. ${p.label}. ${p.detail} Motor activo: ${providerLabel}. Pulsa para más detalle.`
              : `Sesión activa. ${p.label}. ${p.detail} Pulsa para más detalle.`
        }
        className="llm-status-chip"
        style={{
          ...pillStyle,
          // Compacto (móvil): un punto sin fondo sobre un área táctil de 24 px
          // —el mínimo de WCAG 2.5.8—, con el mismo nombre accesible y el
          // mismo popover. `SessionHeader` lo coloca sobre la esquina del
          // escudo, así que no ocupa ancho propio.
          //
          // Con texto no cabía: a 375 px la píldora «Mabel lista» se pintaba
          // ENCIMA del botón SOS (captura del 2026-09-15). Y un botón de 24 px
          // al lado del título tampoco: medido, a 320 px le faltaban 35 px a
          // la cabecera y el punto seguía pisando el SOS. El acceso a las
          // líneas de crisis no puede quedar tapado por un indicador.
          ...(compact
            ? {
                padding: 0,
                width: 24,
                height: 24,
                justifyContent: 'center',
                background: 'transparent',
              }
            : { background: p.bg }),
          color: p.color,
          cursor: 'pointer',
          transition:
            'background var(--dur-base) var(--ease-out), color var(--dur-base) var(--ease-out)',
        }}
      >
        <span
          aria-hidden
          style={{
            width: compact ? 10 : 7,
            height: compact ? 10 : 7,
            borderRadius: '50%',
            // Sobre el escudo, el aro blanco lo separa del rojo de la imagen.
            boxShadow: compact ? '0 0 0 2px var(--white)' : undefined,
            background: p.dot,
            animation:
              status === 'cold' || status === 'unknown'
                ? 'blink 1.6s ease-in-out infinite'
                : 'none',
          }}
        />
        {!compact && label}
      </button>
      {open && (
        <div
          ref={popoverRef}
          role="dialog"
          aria-label="Detalle del estado de Mabel"
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            left: 0,
            zIndex: 50,
            minWidth: 240,
            maxWidth: 320,
            background: 'var(--white)',
            border: '1px solid var(--ink-200)',
            borderRadius: 'var(--r-md)',
            padding: '10px 12px',
            boxShadow: 'var(--shadow-lg)',
            fontSize: 'var(--text-sm)',
            color: 'var(--ink-700)',
            lineHeight: 1.5,
          }}
        >
          <div style={{ fontWeight: 700, marginBottom: 4, color: p.color }}>{p.label}</div>
          {p.detail}
          {providerLabel && (
            <div
              style={{
                marginTop: 8,
                paddingTop: 8,
                borderTop: '1px solid var(--ink-100)',
                fontSize: 'var(--text-xs)',
                color: 'var(--ink-500)',
              }}
            >
              Motor activo: <strong>{providerLabel}</strong>
            </div>
          )}
        </div>
      )}
    </span>
  )
}
