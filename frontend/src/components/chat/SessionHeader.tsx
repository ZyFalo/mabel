import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { useOutletContext } from 'react-router-dom'
import { MessageCircle, Mic, MoreVertical } from 'lucide-react'
import UmbAvatar from '../ui/UmbAvatar'
import SosButton from '../ui/SosButton'
import CheckinContextPopover from './CheckinContextPopover'
import LlmStatusChip from './LlmStatusChip'
import type { LlmStatus } from '../../hooks/useLlmPrewarm'
import type { StudentOutletContext } from '../../types/studentOutlet'
import './SessionHeader.css'

interface SessionHeaderProps {
  /** En qué pantalla está. Solo decide el botón que lleva a la otra. */
  modo: 'chat' | 'voz'
  titulo: string
  sesionTerminada: boolean
  /**
   * El chip del estado del modelo. En el modo voz el estado ya se cuenta
   * bajo Mabel, y en el chat también mientras su panel está a la vista.
   */
  mostrarEstado: boolean
  estadoLlm: LlmStatus
  /** Móvil: botones con solo icono y chip sin prefijo. */
  compacto: boolean
  /** Solo en el chat: si las preferencias dejan entrar al modo voz. */
  vozDisponible: boolean
  onCambiarModo: () => void
  checkin: ComponentProps<typeof CheckinContextPopover>
  /** Abre la confirmación de «Finalizar sesión»; el modal lo pone la pantalla. */
  onFinalizar: () => void
}

/**
 * La cabecera de una conversación, la misma en el chat y en el modo voz.
 *
 * Hasta el 2026-09-15 eran dos cabeceras distintas. La del modo voz se había
 * adelgazado a un título en otra tipografía y un botón «Chat»: sin escudo,
 * sin SOS, sin el contexto inicial y sin «Finalizar sesión». Pasar de una
 * pantalla a la otra cambiaba la barra entera, y en el modo voz desaparecía
 * justo el acceso a las líneas de crisis. El PO lo pidió así: «la cabecera
 * del chat debe ser igual en modo chat y modo voz, solo variando el modo
 * Voz o modo Chat».
 *
 * Por eso vive en un solo componente: dos copias vuelven a separarse en
 * cuanto alguien toca una.
 */
export default function SessionHeader({
  modo,
  titulo,
  sesionTerminada,
  mostrarEstado,
  estadoLlm,
  compacto,
  vozDisponible,
  onCambiarModo,
  checkin,
  onFinalizar,
}: SessionHeaderProps) {
  const { openCrisis } = useOutletContext<StudentOutletContext>()
  const [menuAbierto, setMenuAbierto] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const botonMenuRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!menuAbierto) return
    const alPulsarFuera = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuAbierto(false)
    }
    const alPulsarTecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuAbierto(false)
    }
    document.addEventListener('mousedown', alPulsarFuera)
    document.addEventListener('keydown', alPulsarTecla)
    return () => {
      document.removeEventListener('mousedown', alPulsarFuera)
      document.removeEventListener('keydown', alPulsarTecla)
    }
  }, [menuAbierto])

  return (
    // `<header>` y no un div: es la cabecera de la vista. Cuelga del `<main>`
    // del layout, así que no se convierte en el landmark `banner` de la
    // página, que es de la cabecera del sitio.
    <header
      className="mobile-fab-safe-left"
      style={{
        // En móvil, 16 px de margen en vez de 24: a 320 px el nombre de la
        // conversación necesitaba 213 px y solo tenía 200 —el carril del menú
        // se lleva 60—, así que se recortaba pese a tener fila propia. Medido
        // en producción el 2026-09-17.
        padding: compacto ? '14px 16px' : '14px 24px',
        borderBottom: '1px solid var(--ink-200)',
        display: 'flex',
        // Móvil: dos filas. Arriba el nombre de la conversación, entero;
        // abajo SOS, modo, contexto y menú. En una sola fila, a 320 px esos
        // cuatro controles se llevaban 189 px y el título quedaba en «Con…».
        // El PO eligió conservarlo todo a primera mano y pagarlo en alto.
        flexDirection: compacto ? 'column' : 'row',
        alignItems: compacto ? 'stretch' : 'center',
        justifyContent: 'space-between',
        gap: compacto ? 8 : 12,
        background: 'rgba(255,255,255,0.7)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
        flexShrink: 0,
        // El desenfoque crea un contexto de apilamiento: el `z-index` de lo
        // que se abre desde esta barra —el contexto inicial, el menú «···»—
        // solo ordena dentro de ella. Sin elevar la barra entera, la
        // conversación, que va después en el documento, se pintaba encima.
        // 20 queda sobre el hilo y bajo lo que debe taparla: aviso de sin
        // conexión (40), cajón lateral y panel SOS (50), modales (55-60).
        position: 'relative',
        zIndex: 20,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
        {/* En móvil el estado viaja sobre la esquina del escudo, como el
            indicador de «en línea» de un avatar: al lado del título, el
            botón sumaba 34 px a una cabecera a la que ya le faltaban, y a
            320 px pisaba el SOS. Así la barra del chat mide lo mismo que la
            del modo voz a cualquier ancho. */}
        <span style={{ position: 'relative', display: 'inline-flex', flexShrink: 0 }}>
          <UmbAvatar size={26} alt="" />
          {mostrarEstado && compacto && (
            <span style={{ position: 'absolute', right: -10, bottom: -10 }}>
              <LlmStatusChip status={estadoLlm} sessionEnded={sesionTerminada} compact />
            </span>
          )}
        </span>
        <h1
          className="font-display"
          style={{
            margin: 0,
            fontSize: 'var(--text-lg)',
            fontWeight: 600,
            color: 'var(--ink-900)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            // En su propia fila, el título tiene todo el ancho.
            maxWidth: compacto ? '100%' : 360,
            minWidth: 0,
          }}
          title={titulo}
        >
          {titulo}
        </h1>
        {mostrarEstado && !compacto && (
          <LlmStatusChip status={estadoLlm} sessionEnded={sesionTerminada} />
        )}
      </div>

      {/* Alineada a la derecha también en móvil: el contexto inicial y el menú
          se abren hacia la izquierda desde su botón, y pegados al borde
          izquierdo se saldrían de la pantalla. */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: 8,
          flexShrink: 0,
        }}
      >
        <SosButton onClick={openCrisis} />

        {modo === 'chat' ? (
          !sesionTerminada &&
          vozDisponible && (
            <BotonDeModo
              icono={<Mic size={13} strokeWidth={2.25} />}
              etiqueta="Modo voz"
              descripcion="Abrir modo voz"
              compacto={compacto}
              onClick={onCambiarModo}
            />
          )
        ) : (
          <BotonDeModo
            icono={<MessageCircle size={13} strokeWidth={2.25} />}
            etiqueta="Chat"
            descripcion="Volver al chat de texto"
            compacto={compacto}
            onClick={onCambiarModo}
          />
        )}

        <CheckinContextPopover {...checkin} />

        <div ref={menuRef} style={{ position: 'relative' }}>
          <button
            type="button"
            onClick={() => setMenuAbierto((v) => !v)}
            ref={botonMenuRef}
            title="Más opciones"
            aria-label="Más opciones"
            aria-expanded={menuAbierto}
            aria-haspopup="menu"
            className="session-header-icono"
          >
            <MoreVertical size={16} />
          </button>

          {menuAbierto && (
            <div role="menu" className="session-header-menu scale-in">
              <button
                type="button"
                role="menuitem"
                disabled={sesionTerminada}
                onClick={() => {
                  setMenuAbierto(false)
                  // El foco se devuelve al botón del menú ANTES de abrir la
                  // confirmación: quien la abre es este ítem, que se desmonta
                  // con el menú, así que al cerrar el modal el foco caía en el
                  // documento y quien usa teclado volvía al principio de la
                  // página. Medido en producción el 2026-09-17.
                  botonMenuRef.current?.focus()
                  onFinalizar()
                }}
                className="session-header-menu-item"
              >
                Finalizar sesión
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}

function BotonDeModo({
  icono,
  etiqueta,
  descripcion,
  compacto,
  onClick,
}: {
  icono: ReactNode
  etiqueta: string
  descripcion: string
  compacto: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={descripcion}
      aria-label={descripcion}
      className="session-header-modo"
      style={{
        padding: compacto ? '6px 9px' : '6px 12px',
        // «Modo voz» mide 94 px y «Chat» 69: sin un ancho mínimo, el grupo
        // alineado a la derecha se corría entero y el botón SOS saltaba
        // 24,7 px en cada cambio de modo. Medido en producción.
        //
        // Solo en escritorio: en móvil el botón es un icono sin etiqueta, así
        // que ya mide lo mismo en los dos modos, y forzarlo a 78 px ensanchaba
        // la fila hasta que el punto de estado rozaba el botón SOS a 320 px.
        minWidth: compacto ? undefined : 96,
        justifyContent: 'center',
      }}
    >
      {icono}
      {!compacto && <span>{etiqueta}</span>}
    </button>
  )
}
