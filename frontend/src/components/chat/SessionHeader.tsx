import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { useOutletContext } from 'react-router-dom'
import {
  Check,
  CircleStop,
  HeartPulse,
  MessageCircle,
  Mic,
  MoreVertical,
  Pencil,
  X,
} from 'lucide-react'
import EscudoDeLaInstitucion from '../ui/EscudoDeLaInstitucion'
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
  /**
   * Guarda el nombre nuevo de la conversación. Si no se pasa, el título
   * no se puede editar — es lo que ocurre mientras no hay sesión cargada.
   */
  onRenombrar?: (titulo: string) => Promise<void>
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
  onRenombrar,
}: SessionHeaderProps) {
  const { openCrisis } = useOutletContext<StudentOutletContext>()
  // Renombrado en línea. `borrador` es null cuando no se está editando:
  // así se distingue «no estoy editando» de «estoy editando y lo dejé
  // vacío», que con una cadena sola serían el mismo estado.
  const [borrador, setBorrador] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const campoRef = useRef<HTMLInputElement | null>(null)

  // Se selecciona el texto AL ABRIR la edición, no cada vez que cambia el
  // borrador. Con `[borrador]` como dependencia, cada tecla volvía a
  // seleccionarlo todo y la letra siguiente lo reemplazaba: solo
  // sobrevivía la última, así que escribir un nombre era imposible. Lo
  // cazó su propia prueba, que esperaba «Parciales» y recibió «s».
  //
  // Por eso la dependencia es si HAY edición abierta, no su contenido.
  const editando = borrador !== null
  useEffect(() => {
    if (editando) campoRef.current?.select()
  }, [editando])

  async function guardarNombre() {
    if (borrador === null || !onRenombrar) return
    const limpio = borrador.trim()
    // Sin cambios o vacío: se sale sin llamar al servidor. Un nombre
    // vacío lo rechaza el backend, pero el estudiante no tiene por qué
    // enterarse por un error de algo que aquí se resuelve cerrando.
    if (!limpio || limpio === titulo) {
      setBorrador(null)
      return
    }
    setGuardando(true)
    try {
      await onRenombrar(limpio)
      setBorrador(null)
    } finally {
      setGuardando(false)
    }
  }
  const [menuAbierto, setMenuAbierto] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const botonMenuRef = useRef<HTMLButtonElement>(null)
  // En el móvil, «Cómo llegaste» se abre desde el ⋮ (P04): el panel no
  // tiene disparador propio y su estado vive aquí.
  const [checkinAbierto, setCheckinAbierto] = useState(false)
  // Renombrar desde el ⋮: al terminar con Enter, Escape o los botones, el
  // foco vuelve al ⋮, porque el campo desaparece y quien usa teclado
  // volvería al principio de la página. Al salir pulsando en otro sitio,
  // no: ahí el foco ya está donde la persona lo puso.
  const desdeElMenuRef = useRef(false)
  useEffect(() => {
    if (editando || !desdeElMenuRef.current) return
    desdeElMenuRef.current = false
    botonMenuRef.current?.focus()
  }, [editando])

  // La cabecera publica dónde acaba, para que los avisos empiecen debajo
  // (`ui/Toast.tsx`). En el móvil llegó a medir 105 px y los avisos, que
  // arrancaban a 64, tapaban el botón SOS justo cuando fallaba un turno
  // (DEF-01, 2026-10-17). Se mide en vez de suponerla: un nombre largo, la
  // muesca o el móvil girado le cambian el alto.
  //
  // Se retira al desmontarse, y no es opcional: sin eso, los avisos de Inicio
  // y del resto de pantallas quedarían para siempre bajo una cabecera que ya
  // no está. Al pasar del chat al modo voz, React desmonta la una antes de
  // montar la otra, así que la nueva vuelve a publicarla.
  const cabeceraRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const cabecera = cabeceraRef.current
    if (!cabecera) return
    const raiz = document.documentElement
    const publicar = () => {
      const borde = Math.round(cabecera.getBoundingClientRect().bottom)
      raiz.style.setProperty('--borde-cabecera-de-pagina', `${borde}px`)
    }
    publicar()
    const observador = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(publicar)
    observador?.observe(cabecera)
    window.addEventListener('resize', publicar)
    return () => {
      observador?.disconnect()
      window.removeEventListener('resize', publicar)
      raiz.style.removeProperty('--borde-cabecera-de-pagina')
    }
  }, [])

  // El cambio de modo del ⋮ en el móvil: en el chat, el modo voz solo si las
  // preferencias lo permiten y la conversación sigue abierta (como el botón
  // de escritorio); en el modo voz, volver al chat siempre.
  const opcionDeModo = modo === 'voz' || (!sesionTerminada && vozDisponible)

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

  // El campo para renombrar. En escritorio ocupa el sitio del título; en el
  // móvil, una fila propia bajo la barra (P04): en la fila del título, a
  // 320 px, al campo le quedaban 16 px.
  const formularioDeNombre =
    borrador === null ? null : (
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void guardarNombre()
        }}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          minWidth: 0,
          width: compacto ? '100%' : undefined,
        }}
      >
        <input
          ref={campoRef}
          value={borrador}
          onChange={(e) => setBorrador(e.target.value.slice(0, 80))}
          onKeyDown={(e) => {
            // Escape sale sin guardar, y se detiene aquí: más arriba
            // hay quien escucha Escape para cerrar paneles, y cancelar
            // un nombre no debería cerrarle la pantalla a nadie.
            if (e.key === 'Escape') {
              e.stopPropagation()
              setBorrador(null)
            }
          }}
          // Se guarda también al salir del campo: quien hace clic
          // fuera espera que lo escrito quede, no que se pierda. Y el
          // foco se queda donde la persona lo puso, no vuelve al ⋮.
          onBlur={() => {
            desdeElMenuRef.current = false
            void guardarNombre()
          }}
          disabled={guardando}
          aria-label="Nombre de la conversación"
          maxLength={80}
          className="font-display"
          style={{
            fontSize: 'var(--text-lg)',
            fontWeight: 600,
            color: 'var(--ink-900)',
            border: '1px solid var(--ink-200)',
            borderRadius: 'var(--r-sm)',
            padding: '2px 8px',
            // En el móvil tiene su fila: todo el ancho que dejan los
            // dos botones.
            maxWidth: compacto ? 'none' : 320,
            flex: compacto ? '1 1 auto' : undefined,
            minWidth: 0,
            background: 'var(--white)',
            fontFamily: 'inherit',
          }}
        />
        <button type="submit" className="session-header-icono" aria-label="Guardar el nombre">
          <Check size={16} />
        </button>
        <button
          type="button"
          className="session-header-icono"
          aria-label="Cancelar"
          // `onMouseDown` y no `onClick`: el `onBlur` del campo se
          // dispara antes que el clic y guardaría justo lo que este
          // botón sirve para descartar.
          onMouseDown={(e) => {
            e.preventDefault()
            setBorrador(null)
          }}
        >
          <X size={16} />
        </button>
      </form>
    )

  return (
    // `<header>` y no un div: es la cabecera de la vista. Cuelga del `<main>`
    // del layout, así que no se convierte en el landmark `banner` de la
    // página, que es de la cabecera del sitio.
    <header
      ref={cabeceraRef}
      className="mobile-fab-safe-left"
      style={{
        // En móvil, 16 px de margen en vez de 24: a 320 px el nombre de la
        // conversación necesitaba 213 px y solo tenía 200 —el carril del menú
        // se lleva 60—, así que se recortaba pese a tener fila propia. Medido
        // en producción el 2026-09-17.
        padding: compacto ? '14px 16px' : '14px 24px',
        borderBottom: '1px solid var(--ink-200)',
        display: 'flex',
        // Una fila también en el móvil (P04, 2026-10-17). Eran dos, de 105
        // px: arriba el título; abajo SOS, modo, contexto y menú, con el
        // lado izquierdo vacío. De ese apilamiento salió DEF-01, los avisos
        // tapando el SOS. El modo, «Cómo llegaste» y renombrar pasan al ⋮,
        // y el título se corta con puntos suspensivos (entero en `title` y
        // en el campo de renombrar). Solo se envuelve mientras se renombra:
        // el campo va en su fila, debajo, y el SOS sigue a la vista.
        flexDirection: 'row',
        flexWrap: compacto ? 'wrap' : 'nowrap',
        alignItems: 'center',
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
      <div
        className="session-header-titulo"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          minWidth: 0,
          flex: compacto ? '1 1 0%' : undefined,
        }}
      >
        {/* En móvil el estado viaja sobre la esquina del escudo, como el
            indicador de «en línea» de un avatar: al lado del título, el
            botón sumaba 34 px a una cabecera a la que ya le faltaban, y a
            320 px pisaba el SOS. Así la barra del chat mide lo mismo que la
            del modo voz a cualquier ancho. */}
        <span style={{ position: 'relative', display: 'inline-flex', flexShrink: 0 }}>
          <EscudoDeLaInstitucion size={26} alt="" />
          {/* En la esquina de ARRIBA (DEF-16, 2026-10-17): en la de abajo
              el punto tapaba la letra «B» que lleva el escudo, y es la mitad
              del escudo que tiene letras. */}
          {mostrarEstado && compacto && (
            <span data-punto-de-estado style={{ position: 'absolute', right: -10, top: -10 }}>
              <LlmStatusChip
                status={estadoLlm}
                sessionEnded={sesionTerminada}
                compact
                paraElEstudiante
              />
            </span>
          )}
        </span>
        {formularioDeNombre && !compacto ? (
          formularioDeNombre
        ) : (
          <>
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
            {onRenombrar && !compacto && (
              // El lápiz aparece al acercarse en escritorio (en una pantalla
              // táctil, siempre: ver `.session-header-lapiz`), y el foco lo
              // revela, así que también se llega con el tabulador. En el
              // móvil no está: renombrar es una opción del ⋮ (P04).
              <button
                type="button"
                className="session-header-icono session-header-lapiz"
                onClick={() => setBorrador(titulo)}
                aria-label="Cambiar el nombre de la conversación"
                title="Cambiar el nombre"
                style={{ width: 28, height: 28, flexShrink: 0 }}
              >
                <Pencil size={14} />
              </button>
            )}
          </>
        )}
        {mostrarEstado && !compacto && (
          <LlmStatusChip status={estadoLlm} sessionEnded={sesionTerminada} paraElEstudiante />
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

        {compacto ? null : modo === 'chat' ? (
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

        {!compacto && <CheckinContextPopover {...checkin} />}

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
              {compacto && opcionDeModo && (
                <button
                  type="button"
                  role="menuitem"
                  className="session-header-menu-item session-header-menu-item--neutro"
                  onClick={() => {
                    setMenuAbierto(false)
                    onCambiarModo()
                  }}
                >
                  {modo === 'chat' ? (
                    <Mic size={15} aria-hidden="true" />
                  ) : (
                    <MessageCircle size={15} aria-hidden="true" />
                  )}
                  {modo === 'chat' ? 'Modo voz' : 'Volver al chat'}
                </button>
              )}
              {compacto && (
                <button
                  type="button"
                  role="menuitem"
                  className="session-header-menu-item session-header-menu-item--neutro"
                  onClick={() => {
                    setMenuAbierto(false)
                    setCheckinAbierto(true)
                  }}
                >
                  <HeartPulse size={15} aria-hidden="true" />
                  Cómo llegaste
                </button>
              )}
              {compacto && onRenombrar && (
                <button
                  type="button"
                  role="menuitem"
                  className="session-header-menu-item session-header-menu-item--neutro"
                  onClick={() => {
                    setMenuAbierto(false)
                    desdeElMenuRef.current = true
                    setBorrador(titulo)
                  }}
                >
                  <Pencil size={15} aria-hidden="true" />
                  Cambiar el nombre
                </button>
              )}
              {compacto && <div role="separator" className="session-header-menu-separador" />}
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
                {compacto && <CircleStop size={15} aria-hidden="true" />}
                Finalizar conversación
              </button>
            </div>
          )}

          {/* En el móvil el panel «Cómo llegaste» lo abre el ⋮ y cuelga
              de él. Al cerrarlo con Escape o con su aspa, el foco vuelve al
              ⋮; si se cierra pulsando fuera, se queda donde se pulsó. */}
          {compacto && (
            <CheckinContextPopover
              {...checkin}
              desdeFuera={{
                abierto: checkinAbierto,
                alCerrar: (motivo) => {
                  setCheckinAbierto(false)
                  if (motivo !== 'fuera') botonMenuRef.current?.focus()
                },
              }}
            />
          )}
        </div>
      </div>

      {compacto && formularioDeNombre}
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
