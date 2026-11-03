import { useEffect, useRef, useState } from 'react'
import { Clock, EyeOff, MoreVertical, Pencil, Trash2 } from 'lucide-react'
import { SessionItem, formatDuration, formatRelative, nombrePorDefecto } from './ayudas'

export interface SessionRowProps {
  session: SessionItem
  active: boolean
  onClick: () => void
  onHide: (s: SessionItem) => void
  onRequestDelete: (s: SessionItem) => void
  onRequestRename: (s: SessionItem) => void
  /** Esta fila está en edición. */
  renombrando: boolean
  /** Guarda el nombre nuevo, o cierra la edición si no cambió nada. */
  onRename: (sessionId: string, nombre: string) => void
}

export default function SessionRow({
  session,
  active,
  onClick,
  onHide,
  onRequestDelete,
  onRequestRename,
  renombrando,
  onRename,
}: SessionRowProps) {
  const title = session.topic_hint || nombrePorDefecto(session.started_at)
  const [hovered, setHovered] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const wrapperRef = useRef<HTMLDivElement | null>(null)

  // Cerrar menú al click fuera o Escape.
  useEffect(() => {
    if (!menuOpen) return
    function onDocClick(e: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  // Mostrar el botón 3-puntos cuando hover sobre la fila o cuando el
  // menú está abierto (para que no desaparezca al mover el mouse hacia
  // las opciones).
  const showMenuButton = hovered || menuOpen

  // Mientras se renombra, la fila entera se sustituye por un campo. No se
  // puede meter un `input` dentro del `<button>` que envuelve el título:
  // HTML no lo admite, y el clic del botón se tragaría el del campo.
  if (renombrando) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const campo = e.currentTarget.elements.namedItem('nombre') as HTMLInputElement
          onRename(session.id, campo.value)
        }}
        style={{ padding: '4px 2px' }}
      >
        <input
          name="nombre"
          defaultValue={session.topic_hint ?? ''}
          autoFocus
          maxLength={80}
          aria-label={`Nombre de la conversación «${title}»`}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation()
              onRename(session.id, session.topic_hint ?? '')
            }
          }}
          // Al salir del campo se guarda, igual que en la cabecera: quien
          // hace clic fuera espera que lo escrito quede.
          onBlur={(e) => onRename(session.id, e.target.value)}
          style={{
            width: '100%',
            padding: '7px 9px',
            fontSize: 13,
            fontWeight: 600,
            fontFamily: 'var(--font-sans)',
            color: 'var(--ink-900)',
            background: 'var(--white)',
            border: '1px solid var(--mabel-300)',
            borderRadius: 8,
            outline: 'none',
            boxShadow: 'var(--ring-mabel)',
          }}
        />
      </form>
    )
  }

  return (
    <div
      ref={wrapperRef}
      style={{ position: 'relative' }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        onClick={onClick}
        style={{
          width: '100%',
          display: 'block',
          padding: '8px 10px',
          paddingRight: 36, // espacio reservado para el botón 3-puntos
          textAlign: 'left',
          background: active ? 'var(--mabel-50)' : 'transparent',
          color: active ? 'var(--mabel-700)' : 'var(--ink-700)',
          border: 'none',
          borderRadius: 8,
          cursor: 'pointer',
          fontFamily: 'var(--font-sans)',
          transition: 'background var(--dur-fast) var(--ease-out)',
        }}
        onMouseEnter={(e) => {
          if (!active) e.currentTarget.style.background = 'var(--ink-100)'
        }}
        onMouseLeave={(e) => {
          if (!active) e.currentTarget.style.background = 'transparent'
        }}
      >
        <div
          style={{
            fontSize: 13,
            fontWeight: 600,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {title}
        </div>
        <div
          style={{
            fontSize: 11,
            color: active ? 'var(--mabel-700)' : 'var(--ink-500)',
            marginTop: 2,
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          <Clock size={10} />
          <span style={{ whiteSpace: 'nowrap' }}>
            {formatRelative(session.started_at)} ·{' '}
            {formatDuration(session.started_at, session.ended_at)}
          </span>
        </div>
      </button>

      {/* Botón 3-puntos: visible al hover o cuando el menú está abierto.
          Click abre el menú sin propagar al botón padre (que navegaría
          a la sesión). */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          setMenuOpen((v) => !v)
        }}
        aria-label="Opciones de esta conversación"
        aria-expanded={menuOpen}
        style={{
          position: 'absolute',
          top: 6,
          right: 6,
          width: 24,
          height: 24,
          borderRadius: 6,
          background: menuOpen ? 'var(--ink-200)' : 'transparent',
          border: 'none',
          color: 'var(--ink-500)',
          cursor: 'pointer',
          display: showMenuButton ? 'flex' : 'none',
          alignItems: 'center',
          justifyContent: 'center',
          transition: 'background var(--dur-fast) var(--ease-out)',
        }}
        onMouseEnter={(e) => {
          if (!menuOpen) e.currentTarget.style.background = 'var(--ink-200)'
        }}
        onMouseLeave={(e) => {
          if (!menuOpen) e.currentTarget.style.background = 'transparent'
        }}
      >
        <MoreVertical size={14} />
      </button>

      {/* Las opciones aprobadas por el agente ético (2026-05-23): copy
          literal honesto vs eufemismos.

          Se abren EN EL FLUJO, bajo la fila, y las conversaciones de debajo
          bajan. Flotaban encima de las vecinas y las dejaban tapadas a
          medias: axe medía 18 × 54 px y 243 × 16,5 px libres de dos filas,
          menos de los 24 que pide WCAG 2.5.8 (DEF-21, 2026-10-17). */}
      {menuOpen && (
        <div
          role="menu"
          className="scale-in"
          style={{
            margin: '2px 4px 6px',
            background: '#fff',
            border: '1px solid var(--ink-200)',
            borderRadius: 10,
            boxShadow: 'var(--shadow-lg, 0 10px 30px -8px rgba(0,0,0,0.15))',
            padding: '4px 0',
            fontFamily: 'var(--font-sans)',
          }}
        >
          {/* Renombrar va aquí además del lápiz de la cabecera: en la
              cabecera solo se puede renombrar la conversación abierta, y
              es en la lista donde uno mira varias y quiere distinguirlas.
              Además, el lápiz no existe para quien nunca entra al chat. */}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false)
              onRequestRename(session)
            }}
            style={menuItemStyle()}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--ink-50)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
          >
            <Pencil size={14} />
            Cambiar el nombre
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false)
              onHide(session)
            }}
            style={menuItemStyle()}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--ink-50)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
          >
            <EyeOff size={14} />
            Quitar de mi barra lateral
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false)
              onRequestDelete(session)
            }}
            style={menuItemStyle(true)}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--danger-50, #FEF2F2)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
          >
            <Trash2 size={14} />
            Eliminar definitivamente
          </button>
        </div>
      )}
    </div>
  )
}

function menuItemStyle(danger = false): React.CSSProperties {
  return {
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '9px 14px',
    background: 'transparent',
    border: 'none',
    cursor: 'pointer',
    fontSize: 13,
    color: danger ? 'var(--danger-700, #B91C1C)' : 'var(--ink-700)',
    fontWeight: 500,
    textAlign: 'left',
    transition: 'background var(--dur-fast) var(--ease-out)',
    fontFamily: 'var(--font-sans)',
  }
}
