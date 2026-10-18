/**
 * La paleta de `Chip`, aparte del componente.
 *
 * Aparte porque la lee también su prueba de contraste (`chip.test.tsx`), y
 * exportar constantes desde un archivo de componente rompe el refresco en
 * caliente de Vite (`react-refresh/only-export-components`).
 *
 * Texto de nivel 700 sobre fondo 50 y borde 200; el azul y el gris, texto 600;
 * `alerta`, rellena. Contrastes, calculados con la fórmula de WCAG sobre los
 * valores de `index.css`: rojo 5,91:1, ámbar 4,84, verde 5,21, marca 8,87,
 * azul 4,75, gris 7,08 y alerta 4,56.
 */
import type { CSSProperties } from 'react'

/** Qué reclama este estado de quien mira el panel. */
export type TonoDeChip = 'pendiente' | 'enCurso' | 'resuelto' | 'neutro'

/** El color de una categoría que no es un estado. */
export type ColorDeChip = 'rojo' | 'ambar' | 'verde' | 'gris' | 'azul' | 'marca' | 'alerta'

export const COLORES_DE_CHIP: Readonly<Record<ColorDeChip, CSSProperties>> = {
  rojo: {
    background: 'var(--danger-50)',
    color: 'var(--danger-700)',
    borderColor: 'var(--danger-200)',
  },
  ambar: {
    background: 'var(--warn-50)',
    color: 'var(--warn-700)',
    borderColor: 'var(--warn-200)',
  },
  verde: {
    background: 'var(--success-50)',
    color: 'var(--success-700)',
    borderColor: 'var(--success-200)',
  },
  gris: {
    background: 'var(--ink-100)',
    color: 'var(--ink-600)',
    borderColor: 'var(--ink-200)',
  },
  azul: {
    background: 'var(--info-50)',
    color: 'var(--info-600)',
    borderColor: 'rgba(37, 99, 235, 0.25)',
  },
  marca: {
    background: 'var(--mabel-50)',
    color: 'var(--mabel-700)',
    borderColor: 'var(--mabel-200)',
  },
  // Rellena: la única píldora que grita. La usa la consulta de la identidad
  // de un estudiante en la bitácora, que es la acción que D-29 vigila.
  alerta: {
    background: 'var(--danger-600)',
    color: 'var(--ink-50)',
    borderColor: 'var(--danger-600)',
  },
}

/** Cada estado habla la misma paleta que las categorías. */
export const COLOR_DEL_TONO: Readonly<Record<TonoDeChip, ColorDeChip>> = {
  pendiente: 'rojo',
  enCurso: 'ambar',
  resuelto: 'verde',
  neutro: 'gris',
}
