import { useState, type ReactNode } from 'react'
import { NOTA_DE_REVISION_MAX } from '../../constants/notasDeRevision'

/**
 * FormularioDeEstado — el cambio de estado de un evento de seguridad o de un
 * reporte, con su cuadro de notas (MUE2-06, cambio `archivos-grandes`).
 *
 * Estaba escrito dos veces, en la cola de crisis y en Reportes, y las dos copias
 * habían divergido por el vocabulario de cada pantalla. Aquí vive lo que es de
 * los dos —elegir a qué estado pasar, escribir la nota, confirmarla y no dejar
 * enviar dos veces— y cada pantalla pone lo suyo: a qué estados se puede pasar,
 * cómo se llaman, qué dice el cuadro de notas, qué dice cuando no queda nada por
 * hacer y qué hace al guardar (la petición, el aviso de éxito y el de fallo).
 *
 * No fusiona los vocabularios: el estado de un evento es «Sin revisar / Revisado /
 * Resuelto» y el de un reporte, el suyo. Tampoco toca la identidad del estudiante.
 *
 * Qué NO es de la pantalla: el tope de la nota (`NOTA_DE_REVISION_MAX`, el mismo
 * 2 000 que el servidor) y su recorte, que se aplican aquí para las dos.
 */
interface Props<E extends string> {
  /** El identificador del evento o del reporte: ata el cuadro de notas a su etiqueta. */
  id: string
  /** A qué estados se puede pasar desde el actual. Vacío: no queda nada por hacer. */
  permitidos: readonly E[]
  /** El texto del botón de cada estado. */
  etiquetaDeAccion: Record<E, string>
  /** Lo que se dice cuando no queda nada por hacer (la pantalla pone su propio marcado). */
  cerrado: ReactNode
  /** La etiqueta del cuadro de notas, según el estado elegido. */
  rotuloDeLasNotas: (estado: E) => ReactNode
  /** El texto de ayuda dentro del cuadro de notas, según el estado elegido. */
  marcaDeLaNota: (estado: E) => string
  /**
   * La línea bajo el cuadro de notas, según el estado elegido. Recibe el
   * identificador que le toca, para las pantallas que la atan al cuadro como su
   * descripción (`describirConLaAyuda`).
   */
  ayuda: (estado: E, idDeLaAyuda: string) => ReactNode
  /** Ata la línea de ayuda al cuadro de notas con `aria-describedby`. */
  describirConLaAyuda?: boolean
  /** Lo que dice el botón de confirmar mientras guarda. */
  textoDeGuardando: string
  /**
   * Guarda el cambio: la petición, el aviso de éxito y el de fallo son de la pantalla.
   * Recibe la nota ya recortada, o `undefined` si quedó vacía. No debe lanzar: el
   * formulario solo se ocupa de no enviar dos veces mientras espera.
   */
  guardar: (estado: E, notas: string | undefined) => Promise<void>
}

export default function FormularioDeEstado<E extends string>({
  id,
  permitidos,
  etiquetaDeAccion,
  cerrado,
  rotuloDeLasNotas,
  marcaDeLaNota,
  ayuda,
  describirConLaAyuda = false,
  textoDeGuardando,
  guardar,
}: Props<E>) {
  const [selectedTarget, setSelectedTarget] = useState<E | null>(null)
  const [notes, setNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit() {
    if (!selectedTarget || submitting) return
    setSubmitting(true)
    try {
      await guardar(selectedTarget, notes.trim() || undefined)
    } finally {
      setSubmitting(false)
    }
  }

  if (permitidos.length === 0) {
    return <>{cerrado}</>
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-text-primary/60 mr-1">
          Cambiar estado
        </span>
        {permitidos.map((target) => {
          const active = selectedTarget === target
          return (
            <button
              key={target}
              type="button"
              onClick={() => setSelectedTarget(active ? null : target)}
              className={[
                'inline-flex items-center px-3 py-1.5 rounded-md text-xs font-medium border transition-colors',
                active
                  ? 'bg-primary text-white border-primary shadow-sm'
                  : 'bg-white text-text-primary border-gray-300 hover:bg-gray-50 hover:border-primary/40',
              ].join(' ')}
              aria-pressed={active}
            >
              {etiquetaDeAccion[target]}
            </button>
          )
        })}
      </div>

      {selectedTarget && (
        <div className="flex flex-col gap-2 bg-white border border-gray-200 rounded-md p-3">
          <label
            htmlFor={`notes-${id}`}
            className="text-[11px] font-semibold uppercase tracking-wider text-text-primary/60"
          >
            {rotuloDeLasNotas(selectedTarget)}
          </label>
          <textarea
            id={`notes-${id}`}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            maxLength={NOTA_DE_REVISION_MAX}
            placeholder={marcaDeLaNota(selectedTarget)}
            aria-describedby={describirConLaAyuda ? `notes-aviso-${id}` : undefined}
            className="border border-gray-300 rounded-md px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary resize-y"
          />
          {ayuda(selectedTarget, `notes-aviso-${id}`)}
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedTarget(null)
                setNotes('')
              }}
              className="text-xs text-text-primary/70 hover:text-text-primary px-3 py-1.5"
              disabled={submitting}
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting}
              className="inline-flex items-center px-3 py-1.5 rounded-md text-xs font-semibold bg-primary text-white hover:bg-primary/90 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
            >
              {submitting ? textoDeGuardando : 'Confirmar'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
