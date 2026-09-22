/**
 * La severidad de un evento de riesgo: el distintivo y su leyenda.
 *
 * Vivían dentro de `SafetyEvents.tsx` (líneas 278 y 362) y salen juntos
 * porque la leyenda usa el distintivo: separarlos dejaría dos ficheros que
 * no se entienden el uno sin el otro.
 *
 * NO son un `Chip`, y la diferencia no es estética. Un chip es una píldora
 * redonda con una palabra; esto es un cuadrado con un número tabular, una
 * variante crítica con aviso, y un nombre accesible que dice en voz alta lo
 * que el número significa. Meterlo en `Chip` obligaría a llenar esa
 * primitiva de excepciones para un solo caso.
 *
 * La leyenda es, además, el mejor patrón de ayuda que tiene el panel: en vez
 * de esconder la escala en un `title` que hay que descubrir dejando el
 * cursor quieto, la pone a la vista plegada, con la definición operativa de
 * cada nivel. Quien llega nueva a la cola de crisis ve números de colores y
 * necesita saber si 4 es mucho o poco: es la columna con la que decide a
 * quién atiende primero.
 */
import type { CSSProperties } from 'react'
import {
  SEVERITY_DESCRIPTIONS,
  SEVERITY_LABELS,
  type SeverityLevel,
  severityLong,
} from '../../utils/severity'

// Sin `export`: nadie la usa fuera, y exportar una constante junto a
// componentes rompe el refresco en caliente de Vite —lo marca
// `react-refresh/only-export-components`—, que es lo que convierte editar
// este fichero en recargar la página entera y perder el estado del panel.
const NIVELES_DE_SEVERIDAD: SeverityLevel[] = [1, 2, 3, 4, 5]

const ESTILOS: Record<number, CSSProperties> = {
  1: {
    background: 'var(--success-50)',
    color: 'var(--success-700)',
    borderColor: 'var(--success-200)',
  },
  2: {
    background: 'var(--info-50)',
    color: 'var(--info-600)',
    borderColor: 'rgba(37, 99, 235, 0.25)',
  },
  3: { background: 'var(--warn-50)', color: 'var(--warn-700)', borderColor: 'var(--warn-200)' },
  4: {
    background: 'rgba(234, 88, 12, 0.10)',
    color: '#C2410C',
    borderColor: 'rgba(234, 88, 12, 0.30)',
  },
  // El 5 es ROJO SÓLIDO con texto blanco, no el rojo claro de los demás, y
  // no es una inconsistencia: la píldora de estado «Activo» usa la misma
  // familia de color en su versión clara, así que un 5 clarito se confunde
  // con ella de un vistazo. Una coincidencia de ideación crítica tiene que
  // gritar, y quien revisa la cola decide por esta columna a quién atiende
  // primero.
  //
  // Reports usa el rojo claro para su severidad 5 y eso está bien: allí la
  // severidad la elige el estudiante al reportar una respuesta, no la
  // calcula el detector de riesgo, y no convive con ninguna píldora roja.
  5: {
    background: 'var(--danger-700)',
    color: '#fff',
    borderColor: 'var(--danger-700)',
    fontWeight: 800,
  },
}

export function DistintivoDeSeveridad({ severidad }: { severidad: number | null }) {
  if (severidad == null) {
    // Un guion para los eventos que no analizan contenido —mostrar las
    // líneas de ayuda, por ejemplo— y por tanto no tienen nivel. Antes se
    // pintaba el texto «null», que parecía un fallo del panel.
    return <span style={{ color: 'var(--ink-400)', fontSize: 13 }}>—</span>
  }

  const estilo = ESTILOS[severidad] ?? {
    background: 'var(--ink-100)',
    color: 'var(--ink-600)',
    borderColor: 'var(--ink-200)',
  }
  const critico = severidad >= 5
  const nombre =
    severidad >= 1 && severidad <= 5
      ? severityLong(severidad as SeverityLevel)
      : `Severidad ${severidad}`

  return (
    <span
      // `role="img"` no es decorativo: ARIA prohíbe nombrar un elemento sin
      // rol —un `<span>` es `generic`— y la mayoría de lectores de pantalla
      // descartan ahí el `aria-label`. Sin el rol, quien revisa la cola con
      // un lector oía «4» a secas, que es justo lo que este distintivo dice
      // resolver: ver números de colores sin saber si 4 es mucho o poco.
      role="img"
      aria-label={nombre}
      title={nombre}
      className="inline-flex items-center justify-center"
      style={{
        minWidth: critico ? 36 : 28,
        height: 22,
        padding: critico ? '0 8px' : '0 6px',
        borderRadius: 6,
        fontSize: 11,
        fontWeight: 700,
        border: '1px solid',
        fontVariantNumeric: 'tabular-nums',
        gap: 4,
        ...estilo,
      }}
    >
      {critico && (
        <span aria-hidden="true" style={{ fontSize: 10 }}>
          ⚠
        </span>
      )}
      {severidad}
    </span>
  )
}

export function LeyendaDeSeveridad() {
  return (
    <details
      style={{
        fontFamily: 'var(--font-sans)',
        border: '1px solid var(--ink-200)',
        borderRadius: 10,
        background: '#fff',
        padding: '6px 12px',
      }}
    >
      <summary
        style={{
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
          fontSize: 12,
          color: 'var(--ink-600)',
          listStyle: 'none',
        }}
      >
        <span style={{ fontWeight: 600, color: 'var(--ink-700)' }}>Escala de severidad</span>
        {NIVELES_DE_SEVERIDAD.map((n) => (
          <span key={n} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <DistintivoDeSeveridad severidad={n} />
            <span style={{ fontSize: 11.5 }}>{SEVERITY_LABELS[n]}</span>
          </span>
        ))}
        <span style={{ fontSize: 11.5, color: 'var(--ink-500)', textDecoration: 'underline' }}>
          Qué significa cada nivel
        </span>
      </summary>
      <ul
        style={{
          listStyle: 'none',
          margin: '10px 0 4px',
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
        }}
      >
        {NIVELES_DE_SEVERIDAD.map((n) => (
          <li key={n} style={{ display: 'flex', alignItems: 'baseline', gap: 8, fontSize: 12 }}>
            <span style={{ flexShrink: 0 }}>
              <DistintivoDeSeveridad severidad={n} />
            </span>
            <span style={{ color: 'var(--ink-700)' }}>
              <strong style={{ color: 'var(--ink-900)' }}>{SEVERITY_LABELS[n]}.</strong>{' '}
              {SEVERITY_DESCRIPTIONS[n]}
            </span>
          </li>
        ))}
      </ul>
      <p style={{ margin: '0 0 4px', fontSize: 11.5, color: 'var(--ink-500)', lineHeight: 1.5 }}>
        El nivel lo calcula el sistema a partir de las palabras que encuentra en la conversación. No
        es un diagnóstico: es una señal para decidir a quién mirar primero. Los eventos que no
        analizan contenido —como mostrar las líneas de ayuda— no tienen nivel y aparecen con un
        guion.
      </p>
    </details>
  )
}
