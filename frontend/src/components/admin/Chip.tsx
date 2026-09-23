/**
 * La píldora de estado del panel.
 *
 * Los siete estilos base estaban escritos tres veces —`Reports.tsx:250` los
 * tenía ya extraídos en `chipBaseStyle`, que nadie más usaba;
 * `SafetyEvents.tsx:262` y `Users.tsx:172` los repetían en línea—. Esto es
 * esa extracción, promovida a donde las tres puedan verla.
 *
 * LO QUE ESTE COMPONENTE NO HACE, Y ES DELIBERADO: unificar el vocabulario.
 * La auditoría daba por hecho que `STATUS_LABELS` era el mismo mapa copiado
 * tres veces, y no lo es. Reportes habla de `open/triaged/resolved/dismissed`,
 * Eventos de seguridad de `active/reviewed/resolved` y Usuarios de
 * `ok/no_consent/revoked/new_version_required`. Son tres dominios distintos
 * que coinciden en el nombre de la constante. Fundirlos daría un mapa con
 * once claves donde cada página usaría un tercio, y el primer estado nuevo
 * de cualquiera de las tres rompería a las otras dos.
 *
 * Lo que SÍ es común, y es lo que se unifica aquí, es el TONO: los tres mapas
 * usan los mismos cuatro colores con el mismo significado. Rojo para lo que
 * está pendiente de alguien, ámbar para lo que está en curso, verde para lo
 * resuelto y gris para lo que no reclama nada. Cada página sigue decidiendo
 * qué estado suyo es de qué tono; aquí solo vive qué aspecto tiene cada tono.
 *
 * La severidad NO pasa por aquí: ya la resuelve `utils/severity.ts`, que las
 * tres páginas importan, y su insignia es otra forma (cuadrada, con número).
 */
import type { CSSProperties, ReactNode } from 'react'

/** Qué reclama este estado de quien mira el panel. */
export type TonoDeChip = 'pendiente' | 'enCurso' | 'resuelto' | 'neutro'

const TONOS: Record<TonoDeChip, CSSProperties> = {
  pendiente: {
    background: 'var(--danger-50)',
    color: 'var(--danger-700)',
    borderColor: 'var(--danger-200)',
  },
  enCurso: {
    background: 'var(--warn-50)',
    color: 'var(--warn-700)',
    borderColor: 'var(--warn-200)',
  },
  resuelto: {
    background: 'var(--success-50)',
    color: 'var(--success-700)',
    borderColor: 'var(--success-200)',
  },
  neutro: {
    background: 'var(--ink-100)',
    color: 'var(--ink-600)',
    borderColor: 'var(--ink-200)',
  },
}

interface ChipProps {
  /** Lo que se lee. Ya traducido: aquí no se traduce nada. */
  children: ReactNode
  /** Si se omite, `neutro` — el mismo respaldo que tenían las tres copias. */
  tono?: TonoDeChip
  /**
   * Explicación larga para quien no puede deducirla del color. El color es
   * la mitad del mensaje de una píldora, y esa mitad no llega a un lector de
   * pantalla ni a quien no distingue rojo de verde.
   *
   * Al pasarla, la píldora se anuncia como imagen con ese texto por nombre,
   * y ese nombre SUSTITUYE al contenido visible. Escríbela incluyendo lo que
   * se lee —«Sin atender: nadie ha revisado este reporte»—, no solo la
   * explicación suelta.
   */
  descripcion?: string
}

export default function Chip({ children, tono = 'neutro', descripcion }: ChipProps) {
  return (
    <span
      className="inline-flex items-center"
      title={descripcion}
      // Con descripción hace falta un rol: ARIA prohíbe nombrar un elemento
      // `generic` —que es lo que es un `<span>` pelado— y los lectores de
      // pantalla descartan ahí el `aria-label`. Sin rol, la descripción no
      // llegaba a nadie; con `role="img"` sí, y sustituye al texto visible,
      // que es lo correcto porque la descripción ya lo incluye.
      role={descripcion ? 'img' : undefined}
      aria-label={descripcion}
      style={{
        padding: '2px 9px',
        borderRadius: 9999,
        fontSize: 11,
        fontWeight: 600,
        border: '1px solid',
        letterSpacing: '0.02em',
        whiteSpace: 'nowrap',
        ...TONOS[tono],
      }}
    >
      {children}
    </span>
  )
}
