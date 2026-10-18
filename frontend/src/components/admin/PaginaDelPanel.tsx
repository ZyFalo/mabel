/**
 * La página del panel: un contenedor y una cabecera para las ocho.
 *
 * Hasta el 2026-10-17 cada página escribía su propio `<div>` con su padding,
 * su ancho máximo y su `margin: 0 auto`, y su propia cabecera con el
 * antetítulo, el `h1` y la descripción, en línea. Ya no coincidían: el
 * Resumen titulaba a 30 px y las demás a 28; Configuración centraba 1200 px,
 * Cargar datos 1180 y las otras seis 1440, así que al pasar de una a otra el
 * título saltaba 10 o 20 px (DEF-11). Y ninguna se adaptaba al móvil: 32 px
 * de margen a cada lado en una pantalla de 320.
 *
 * Los estilos viven en `panel.css` (`.pagina-del-panel`, `.cabecera-de-pagina`)
 * porque lo que cambia con el ancho no se puede escribir en línea.
 */
import type { ReactNode } from 'react'

interface PaginaDelPanelProps {
  children: ReactNode
}

/** El contenedor común: 1440 px como mucho, centrado, con el margen según el ancho. */
export default function PaginaDelPanel({ children }: PaginaDelPanelProps) {
  return <div className="pagina-del-panel fade-in">{children}</div>
}

interface CabeceraDePaginaProps {
  /** La línea pequeña en rojo de marca encima del título: «Vista general». */
  antetitulo: string
  /** El nombre de la página. Es el único `h1` de la página. */
  titulo: ReactNode
  /** Una o dos frases que dicen para qué sirve la página. */
  descripcion?: ReactNode
  /**
   * Lo que se hace con la página entera: exportar, actualizar, dar de alta.
   * Se pinta a la derecha del título o, si no cabe, debajo; nunca encima.
   */
  acciones?: ReactNode
  /** Algo que acompaña al título en su misma línea, como su ayuda. */
  junto?: ReactNode
}

export function CabeceraDePagina({
  antetitulo,
  titulo,
  descripcion,
  acciones,
  junto,
}: CabeceraDePaginaProps) {
  return (
    <header className="cabecera-de-pagina">
      <div className="cabecera-de-pagina__texto">
        <p
          style={{
            margin: 0,
            fontSize: 'var(--text-xs)',
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.18em',
            color: 'var(--mabel-700)',
          }}
        >
          {antetitulo}
        </p>
        <div className="flex items-center" style={{ gap: 8 }}>
          <h1 className="cabecera-de-pagina__titulo">{titulo}</h1>
          {junto}
        </div>
        {descripcion && (
          <p
            style={{
              margin: '6px 0 0',
              maxWidth: '72ch',
              fontSize: 'var(--text-base)',
              lineHeight: 'var(--leading-normal)',
              color: 'var(--ink-500)',
            }}
          >
            {descripcion}
          </p>
        )}
      </div>
      {acciones && <div className="cabecera-de-pagina__acciones">{acciones}</div>}
    </header>
  )
}
