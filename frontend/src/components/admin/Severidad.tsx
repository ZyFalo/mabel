/**
 * La severidad de un evento de riesgo, o de un reporte: el distintivo y su
 * leyenda, una sola vez en todo el panel.
 *
 * Hasta el 2026-10-17 había tres formas de pintarla: esta, en la cola de
 * crisis; `SeverityBadge` en Reportes, y un `Chip` local en el Resumen. Las
 * dos copias no llevaban rol, así que los lectores de pantalla descartaban su
 * nombre, y la de Reportes pintaba un cuadro gris vacío llamado «Severidad
 * null» cuando el estudiante no la indicaba (⑬-N1). Ahora las tres pantallas
 * usan este componente y conservan lo que cada una había decidido:
 *
 * - la cola, el número (y el 5 en rojo SÓLIDO con «⚠», porque convive con la
 *   píldora «Sin revisar» de la misma familia de color y tiene que gritar);
 * - Reportes (`origen="reporte"`), el 5 en rojo CLARO y sin aviso: esa
 *   severidad la elige el estudiante al reportar, no la calcula el detector;
 * - el Resumen (`conEtiqueta`), «4 · Alta»: no tiene leyenda al lado.
 *
 * NO es un `Chip`: es un cuadrado con un número tabular y un nombre accesible
 * que dice en voz alta lo que el número significa.
 */
import type { CSSProperties } from 'react'
import {
  SEVERITY_DESCRIPTIONS,
  SEVERITY_LABELS,
  type SeverityLevel,
  severityLong,
} from '../../utils/severity'

// Sin `export`: exportar una constante junto a componentes rompe el refresco
// en caliente de Vite (`react-refresh/only-export-components`).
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
  5: {
    background: 'var(--danger-700)',
    color: '#fff',
    borderColor: 'var(--danger-700)',
    fontWeight: 800,
  },
}

// El 5 de un reporte: rojo claro, sin aviso. La severidad la eligió el
// estudiante y no convive con ninguna píldora roja.
const CINCO_DE_REPORTE: CSSProperties = {
  background: 'var(--danger-50)',
  color: 'var(--danger-700)',
  borderColor: 'var(--danger-200)',
}

const FUERA_DE_ESCALA: CSSProperties = {
  background: 'var(--ink-100)',
  color: 'var(--ink-600)',
  borderColor: 'var(--ink-200)',
}

/** Por qué falta el nivel, según de dónde venga. */
const SIN_NIVEL: Record<'detector' | 'reporte', string> = {
  detector: 'Sin nivel: este evento no analiza el contenido',
  reporte: 'Sin severidad: el estudiante no la indicó',
}

/** El número de la API, que llega como entero, como cadena o como nada. */
function nivelDe(severidad: number | string | null | undefined): number | null {
  if (severidad == null || severidad === '') return null
  const n = typeof severidad === 'number' ? severidad : Number(severidad)
  return Number.isInteger(n) && n > 0 ? n : null
}

interface DistintivoDeSeveridadProps {
  severidad: number | string | null | undefined
  /** `reporte`: la eligió el estudiante. Por omisión, la calculó el detector. */
  origen?: 'detector' | 'reporte'
  /** Con la palabra a la vista: «4 · Alta». Para donde no hay leyenda. */
  conEtiqueta?: boolean
}

export function DistintivoDeSeveridad({
  severidad,
  origen = 'detector',
  conEtiqueta = false,
}: DistintivoDeSeveridadProps) {
  const nivel = nivelDe(severidad)

  if (nivel == null) {
    // Un guion, y con su motivo: los eventos que no analizan contenido
    // —mostrar las líneas de ayuda— no tienen nivel, y un reporte puede no
    // traerlo. Antes se pintaba «null», que parecía un fallo del panel.
    const motivo = SIN_NIVEL[origen]
    return (
      <span
        role="img"
        aria-label={motivo}
        title={motivo}
        style={{ color: 'var(--ink-500)', fontSize: 'var(--text-sm)' }}
      >
        —
      </span>
    )
  }

  const enEscala = nivel >= 1 && nivel <= 5
  const reporte = origen === 'reporte'
  const estilo = !enEscala
    ? FUERA_DE_ESCALA
    : reporte && nivel === 5
      ? CINCO_DE_REPORTE
      : ESTILOS[nivel]
  const critico = enEscala && nivel === 5 && !reporte
  const nombre = enEscala ? severityLong(nivel as SeverityLevel) : `Severidad ${nivel}`
  const visible =
    conEtiqueta && enEscala ? `${nivel} · ${SEVERITY_LABELS[nivel as SeverityLevel]}` : nivel

  return (
    <span
      // `role="img"` no es decorativo: ARIA prohíbe nombrar un elemento sin
      // rol —un `<span>` es `generic`— y la mayoría de lectores de pantalla
      // descartan ahí el `aria-label`. Sin el rol, quien revisa la cola con
      // un lector oía «4» a secas.
      role="img"
      aria-label={nombre}
      title={nombre}
      className="inline-flex items-center justify-center"
      style={{
        minWidth: critico ? 36 : 28,
        height: 22,
        padding: critico || conEtiqueta ? '0 8px' : '0 6px',
        borderRadius: 6,
        fontSize: 'var(--text-xs)',
        fontWeight: 700,
        border: '1px solid',
        fontVariantNumeric: 'tabular-nums',
        whiteSpace: 'nowrap',
        gap: 4,
        ...estilo,
      }}
    >
      {critico && (
        <span aria-hidden="true" style={{ fontSize: 10 }}>
          ⚠
        </span>
      )}
      {visible}
    </span>
  )
}

/**
 * La escala a la vista, plegada. En una pantalla ancha el resumen enseña ya
 * los cinco distintivos con su palabra; en una estrecha solo dice «Escala de
 * severidad: qué significa cada nivel», para no ocupar dos líneas antes del
 * primer evento (P09). La regla vive en `panel.css`.
 */
export function LeyendaDeSeveridad() {
  return (
    <details
      className="leyenda-de-severidad"
      style={{
        fontFamily: 'var(--font-sans)',
        border: '1px solid var(--ink-200)',
        borderRadius: 10,
        background: '#fff',
        padding: '6px 12px',
        minWidth: 0,
      }}
    >
      <summary
        style={{
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
          minHeight: 28,
          fontSize: 12,
          color: 'var(--ink-600)',
          listStyle: 'none',
        }}
      >
        <span style={{ fontWeight: 600, color: 'var(--ink-700)' }}>Escala de severidad</span>
        {NIVELES_DE_SEVERIDAD.map((n) => (
          <span
            key={n}
            className="leyenda-de-severidad__muestra"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <DistintivoDeSeveridad severidad={n} />
            <span style={{ fontSize: 'var(--text-xs)' }}>{SEVERITY_LABELS[n]}</span>
          </span>
        ))}
        <span
          style={{
            fontSize: 'var(--text-xs)',
            color: 'var(--ink-500)',
            textDecoration: 'underline',
          }}
        >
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
      <p
        style={{
          margin: '0 0 4px',
          fontSize: 'var(--text-xs)',
          color: 'var(--ink-500)',
          lineHeight: 1.5,
        }}
      >
        El nivel lo calcula el sistema a partir de las palabras que encuentra en la conversación. No
        es un diagnóstico: es una señal para decidir a quién mirar primero. Los eventos que no
        analizan contenido —como mostrar las líneas de ayuda— no tienen nivel y aparecen con un
        guion.
      </p>
    </details>
  )
}
