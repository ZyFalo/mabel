import { Eraser } from 'lucide-react'
import type { CSSProperties } from 'react'

/**
 * El aviso de una conversación sin historial (2.ter del diseño de
 * `flujo-del-estudiante`, flujo aprobado por el PO el 2026-09-26).
 *
 * Con `save_history` apagado lo hablado solo vive en la pantalla: el servidor
 * no guarda nada, y al recargar o salir la conversación empieza de cero. Sin
 * este aviso, quien volvía a una conversación vacía no sabía por qué lo
 * estaba. Pone la expectativa ANTES de perder nada, no después.
 *
 * Una nota al margen del cuaderno: sin caja ni rojo —el rojo es de lo que hace
 * el estudiante—, una línea de lápiz a la izquierda y la goma de borrar, que
 * es lo que pasará con lo escrito. Texto `--ink-600` (7,8:1 sobre papel).
 * `role="note"` y no una región viva: es permanente, no un anuncio, y un
 * lector de pantalla lo encuentra al recorrer la pantalla sin que lo
 * interrumpa.
 */
export default function AvisoSinHistorial({ style }: { style?: CSSProperties }) {
  return (
    <p
      role="note"
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 'var(--space-2)',
        margin: 0,
        paddingLeft: 'var(--space-3)',
        borderLeft: '2px dashed var(--ink-300)',
        fontSize: 'var(--text-sm)',
        lineHeight: 1.45,
        color: 'var(--ink-600)',
        textAlign: 'left',
        ...style,
      }}
    >
      <Eraser size={14} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
      <span>
        Tu historial está apagado: esta conversación no se guarda y empezará de cero si recargas o
        sales.
      </span>
    </p>
  )
}
