/**
 * La píldora del panel: una sola base para estados y categorías.
 *
 * Nació el 2026-09-21 con los cuatro tonos de estado, y hasta el 2026-10-17
 * convivía con ocho bases más, cada una con su mapa de estilos: los motivos de
 * Reportes (`chipBaseStyle`), el rol y el consentimiento de Usuarios
 * (`RoleChip`, `ConsentChip`), las acciones de la Bitácora (`chipStyle`), la
 * severidad y el estado del Resumen (un `Chip` local), la línea de tiempo de
 * la cola (`ESTILO_DE_ESTADO`), el tamaño del efecto de Métricas y el
 * distintivo de `MetricCard`. Ya divergían: el rol de administración era gris
 * en Usuarios y rojo en la Bitácora (⑬ CON2-01b, cambio `repaso-del-panel`).
 *
 * Dos formas de elegir el color, y no son lo mismo:
 *
 * - `tono` es un ESTADO, y dice qué reclama de quien mira: `pendiente` (rojo,
 *   alguien tiene que hacer algo), `enCurso` (ámbar), `resuelto` (verde) y
 *   `neutro` (gris, no reclama nada). Cada pantalla decide qué estado suyo es
 *   de qué tono; el vocabulario de cada dominio no se funde.
 * - `color` es una CATEGORÍA: un motivo de reporte, una familia de acciones,
 *   un rol. No es un estado, y llamarla «pendiente» confundiría: una acción
 *   destructiva de la bitácora no está «pendiente» de nada.
 *
 * La paleta y sus contrastes viven en `paletaDeChip.ts`.
 */
import type { ReactNode } from 'react'
import { COLOR_DEL_TONO, COLORES_DE_CHIP, type ColorDeChip, type TonoDeChip } from './paletaDeChip'

export type { ColorDeChip, TonoDeChip }

interface ChipProps {
  /** Lo que se lee. Ya traducido: aquí no se traduce nada. */
  children: ReactNode
  /** Un estado. Si no se pasa ni `tono` ni `color`, `neutro`. */
  tono?: TonoDeChip
  /** Una categoría. Gana a `tono` si llegan los dos. */
  color?: ColorDeChip
  /**
   * `compacto`: la píldora pequeña y cuadrada de las listas densas, como la
   * línea de tiempo de una conversación, donde convive con el tipo de evento y
   * la severidad y no debe competir con ellos.
   */
  tamano?: 'normal' | 'compacto'
  /**
   * Explicación larga para quien no puede deducirla del color. Al pasarla, la
   * píldora se anuncia como imagen con ese texto por nombre, que SUSTITUYE al
   * contenido visible: escríbela incluyendo lo que se lee («Sin atender: nadie
   * ha revisado este reporte»).
   */
  descripcion?: string
  /** Una píldora larga puede partirse dentro de una tarjeta estrecha. */
  partible?: boolean
}

export default function Chip({
  children,
  tono = 'neutro',
  color,
  tamano = 'normal',
  descripcion,
  partible = false,
}: ChipProps) {
  const compacto = tamano === 'compacto'
  return (
    <span
      className="inline-flex items-center"
      title={descripcion}
      // Con descripción hace falta un rol: ARIA prohíbe nombrar un elemento
      // `generic` —que es lo que es un `<span>` pelado— y los lectores de
      // pantalla descartan ahí el `aria-label`.
      role={descripcion ? 'img' : undefined}
      aria-label={descripcion}
      style={{
        padding: compacto ? '1px 6px' : '2px 9px',
        borderRadius: compacto ? 'var(--r-xs)' : 9999,
        fontSize: 'var(--text-xs)',
        fontWeight: 600,
        lineHeight: 1.45,
        border: '1px solid',
        letterSpacing: '0.02em',
        whiteSpace: partible ? 'normal' : 'nowrap',
        maxWidth: '100%',
        ...COLORES_DE_CHIP[color ?? COLOR_DEL_TONO[tono]],
      }}
    >
      {children}
    </span>
  )
}
