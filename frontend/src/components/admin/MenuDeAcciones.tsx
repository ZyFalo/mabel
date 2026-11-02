/**
 * Un botón que despliega acciones: el patrón «disclosure» del panel.
 *
 * Lo usan la ficha de usuario («Acciones sobre la cuenta», P10) y la barra de
 * acciones en lote de Usuarios («Asignar grupo» y «Acciones»), que hasta el
 * 2026-10-17 tenían cada una su desplegable escrito a mano, con sus estilos en
 * línea y su manejo del foco.
 *
 * Es un *disclosure* y no un `role="menu"`, a propósito. Un menú le promete al
 * lector de pantalla que se recorre con las flechas; el panel lo declaró así
 * hasta el 2026-09-22 sin atender a ninguna flecha, y quien las probaba no
 * llegaba a nada. Aquí el botón lleva `aria-expanded` y `aria-controls`, y
 * muestra botones normales, justo detrás de él en el orden del tabulador:
 * Enter abre, Tab entra, Escape cierra y devuelve el foco al botón, y pulsar
 * fuera cierra. `panel-estados.spec.ts` exige que no vuelva un `role="menu"`.
 *
 * Al elegir una opción, el foco vuelve al botón ANTES de que el desplegable
 * desaparezca: la opción pulsada deja de existir, y el diálogo que se abra
 * tomaría el `<body>` como origen y devolvería el foco allí al cerrarse.
 */
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { ChevronDown } from 'lucide-react'

export interface OpcionDeMenu {
  clave: string
  etiqueta: ReactNode
  alElegir: () => void
  /** `peligro` para lo destructivo, `exito` para lo que repara. */
  tono?: 'normal' | 'peligro' | 'exito' | 'marca'
  /** Dibuja una línea antes de esta opción: separa lo destructivo del resto. */
  separadaAntes?: boolean
  /** Para nombres de grupo, en monoespaciada. */
  codigo?: boolean
}

interface MenuDeAccionesProps {
  /** Lo que dice el botón. */
  etiqueta: ReactNode
  opciones: OpcionDeMenu[]
  /** Por qué falta una opción («Para eliminar…»): va al pie del desplegable. */
  nota?: ReactNode
  /** Hacia dónde se abre. `arriba` cuando el botón vive al pie de la pantalla. */
  abrirHacia?: 'abajo' | 'arriba'
  /** Por qué lado se alinea el desplegable con el botón. */
  alinear?: 'izquierda' | 'derecha'
  deshabilitado?: boolean
  /** Un estado vacío dentro del desplegable, cuando no hay opciones. */
  sinOpciones?: ReactNode
  /** Para quien necesite enfocar el botón desde fuera. */
  botonRef?: RefObject<HTMLButtonElement | null>
  /** Avisa de que se abrió o cerró (para cerrar otro desplegable vecino). */
  alCambiarAbierto?: (abierto: boolean) => void
  /** Abierto desde fuera: dos desplegables vecinos no se quedan abiertos a la vez. */
  abierto?: boolean
}

const COLOR_DEL_TONO: Record<NonNullable<OpcionDeMenu['tono']>, string> = {
  normal: 'var(--ink-900)',
  peligro: 'var(--danger-700)',
  exito: 'var(--success-700)',
  marca: 'var(--mabel-700)',
}

const FONDO_DEL_TONO: Record<NonNullable<OpcionDeMenu['tono']>, string> = {
  normal: 'var(--ink-50)',
  peligro: 'var(--danger-50)',
  exito: 'var(--success-50)',
  marca: 'var(--mabel-50)',
}

export default function MenuDeAcciones({
  etiqueta,
  opciones,
  nota,
  abrirHacia = 'abajo',
  alinear = 'izquierda',
  deshabilitado = false,
  sinOpciones,
  botonRef,
  alCambiarAbierto,
  abierto: abiertoDesdeFuera,
}: MenuDeAccionesProps) {
  const [abiertoPropio, setAbiertoPropio] = useState(false)
  const abierto = abiertoDesdeFuera ?? abiertoPropio
  const idPanel = useId()
  const refPropia = useRef<HTMLButtonElement>(null)
  const boton = botonRef ?? refPropia
  const contenedor = useRef<HTMLDivElement>(null)

  const cambiar = (siguiente: boolean) => {
    setAbiertoPropio(siguiente)
    alCambiarAbierto?.(siguiente)
  }
  // Para los efectos: la versión de `cambiar` del último render.
  const cambiarRef = useRef(cambiar)
  useEffect(() => {
    cambiarRef.current = cambiar
  })

  useEffect(() => {
    if (!abierto) return
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // La tecla se consume aquí: si el desplegable vive dentro de un
      // diálogo (la ficha), el mismo Escape no debe cerrar también el diálogo.
      e.stopPropagation()
      cambiarRef.current(false)
      boton.current?.focus()
    }
    const alPulsar = (e: MouseEvent) => {
      if (!contenedor.current?.contains(e.target as Node)) cambiarRef.current(false)
    }
    // En fase de captura: así el Escape llega aquí antes que al diálogo que
    // hospeda el desplegable, que también escucha en `window`.
    window.addEventListener('keydown', alTeclear, true)
    window.addEventListener('mousedown', alPulsar)
    return () => {
      window.removeEventListener('keydown', alTeclear, true)
      window.removeEventListener('mousedown', alPulsar)
    }
  }, [abierto, boton])

  function elegir(opcion: OpcionDeMenu) {
    boton.current?.focus()
    cambiar(false)
    opcion.alElegir()
  }

  return (
    <div
      ref={contenedor}
      style={{ position: 'relative', display: 'inline-block' }}
      onBlur={(e) => {
        // Si el foco sale del todo (Tab más allá de la última opción), se
        // cierra. Con `relatedTarget` nulo no se sabe adónde fue —Safari no
        // enfoca un botón al pulsarlo—, y de eso se encarga el clic de fuera.
        const destino = e.relatedTarget as Node | null
        if (abierto && destino && !e.currentTarget.contains(destino)) cambiar(false)
      }}
    >
      <button
        ref={boton}
        type="button"
        className="boton-del-panel"
        aria-expanded={abierto}
        aria-controls={idPanel}
        disabled={deshabilitado}
        onClick={() => cambiar(!abierto)}
      >
        {etiqueta}
        <ChevronDown
          size={14}
          aria-hidden="true"
          style={{
            transition: 'transform var(--dur-fast) var(--ease-out)',
            transform: abierto ? 'rotate(180deg)' : 'none',
          }}
        />
      </button>
      {abierto && (
        <div
          id={idPanel}
          style={{
            position: 'absolute',
            zIndex: 30,
            [abrirHacia === 'arriba' ? 'bottom' : 'top']: 'calc(100% + 6px)',
            [alinear === 'derecha' ? 'right' : 'left']: 0,
            minWidth: 220,
            maxWidth: 'min(300px, calc(100vw - 32px))',
            padding: '6px 0',
            background: 'var(--white)',
            border: '1px solid var(--ink-200)',
            borderRadius: 'var(--r-md)',
            boxShadow:
              '0 8px 24px -6px rgba(26, 17, 16, 0.18), 0 4px 8px -2px rgba(26, 17, 16, 0.10)',
          }}
        >
          {opciones.length === 0 && sinOpciones && (
            <p
              style={{
                margin: 0,
                padding: '6px 14px',
                fontSize: 'var(--text-xs)',
                color: 'var(--ink-500)',
                fontStyle: 'italic',
              }}
            >
              {sinOpciones}
            </p>
          )}
          {opciones.map((opcion) => {
            const tono = opcion.tono ?? 'normal'
            return (
              <div key={opcion.clave}>
                {opcion.separadaAntes && (
                  <div
                    aria-hidden="true"
                    style={{ borderTop: '1px solid var(--ink-100)', margin: '6px 0' }}
                  />
                )}
                <button
                  type="button"
                  onClick={() => elegir(opcion)}
                  className="menu-de-acciones__opcion"
                  style={{
                    display: 'block',
                    width: '100%',
                    minHeight: 36,
                    padding: '8px 14px',
                    textAlign: 'left',
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 'var(--text-sm)',
                    fontWeight: tono === 'normal' ? 500 : 600,
                    fontFamily: opcion.codigo ? 'var(--font-mono, monospace)' : 'var(--font-sans)',
                    color: COLOR_DEL_TONO[tono],
                    overflowWrap: 'anywhere',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = FONDO_DEL_TONO[tono]
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'transparent'
                  }}
                >
                  {opcion.etiqueta}
                </button>
              </div>
            )
          })}
          {nota && (
            <p
              style={{
                margin: '6px 0 0',
                padding: '8px 14px 4px',
                borderTop: '1px solid var(--ink-100)',
                fontSize: 'var(--text-xs)',
                lineHeight: 1.45,
                color: 'var(--ink-500)',
              }}
            >
              {nota}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
