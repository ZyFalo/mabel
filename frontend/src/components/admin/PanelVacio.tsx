/**
 * El hueco donde iría una gráfica que no tiene datos.
 *
 * Es el componente más reutilizado del panel —diez usos solo en Métricas— y
 * el único que claramente faltaba en la capa compartida. Vivía dentro de
 * `Metrics.tsx:84`, así que ninguna otra pantalla podía usarlo aunque lo
 * necesitara.
 *
 * `altura` no es opcional a propósito: el panel tiene que ocupar EXACTAMENTE
 * lo que ocuparía la gráfica que sustituye. Si encoge, la página entera da
 * un salto cuando los datos llegan o dejan de llegar, y quien está leyendo
 * pierde el sitio.
 *
 * El texto lo pone quien lo usa, y esa es la parte importante: los diez usos
 * de Métricas explican POR QUÉ está vacío —«la pregunta es reciente: las
 * conversaciones anteriores no la incluían»— en lugar de un «sin datos» que
 * deja a quien mira sin saber si es un fallo o es así.
 */
import type { ReactNode } from 'react'

interface PanelVacioProps {
  /** Los mismos píxeles que ocuparía la gráfica ausente. */
  altura: number
  children: ReactNode
}

export default function PanelVacio({ altura, children }: PanelVacioProps) {
  return (
    <div
      className="flex items-center justify-center text-center text-[12px] text-text-primary/55 leading-relaxed"
      style={{ height: altura, padding: '0 16px' }}
    >
      <span style={{ maxWidth: 320 }}>{children}</span>
    </div>
  )
}
