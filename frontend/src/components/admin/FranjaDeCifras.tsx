/**
 * Unas pocas cifras de una página, en una franja.
 *
 * Desde 640 px, una tarjeta por cifra. Debajo, una sola caja con una fila por
 * cifra: en Reportes, las tres tarjetas apiladas del móvil ocupaban 540 px
 * antes de los filtros y de la primera fila (cambio `repaso-del-panel`). Los
 * estilos, en `panel.css` (`.franja-de-cifras`, `.tarjeta-metrica-compacta`).
 */
import type { ComponentProps } from 'react'
import MetricCard from './MetricCard'

type Cifra = Omit<ComponentProps<typeof MetricCard>, 'compacta'>

interface FranjaDeCifrasProps {
  cifras: Cifra[]
  /** El nombre del grupo para el lector de pantalla: «Cifras de los reportes». */
  nombre: string
}

export default function FranjaDeCifras({ cifras, nombre }: FranjaDeCifrasProps) {
  return (
    <ul className="franja-de-cifras" aria-label={nombre}>
      {cifras.map((cifra) => (
        <li key={cifra.label} style={{ minWidth: 0, display: 'flex' }}>
          <MetricCard {...cifra} compacta />
        </li>
      ))}
    </ul>
  )
}
