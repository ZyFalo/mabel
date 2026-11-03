import { useEffect, useMemo, useState } from 'react'
import { guardarConfiguracion } from '../../../api/admin/configuracion'
import { useToastStore } from '../../../stores/toastStore'
import { formatApiError } from '../../../utils/apiError'
import { esLineaMarcable, recortar } from '../../../utils/lineasMarcables'
import SectionCard from './SectionCard'
import SaveButton from './SaveButton'
import type { HotlineEntry } from './tipos'

export default function HotlinesSection({
  initial,
  onChanged,
}: {
  initial: HotlineEntry[]
  onChanged: () => void
}) {
  const addToast = useToastStore((s) => s.addToast)
  const [entries, setEntries] = useState<HotlineEntry[]>(initial)
  const [saving, setSaving] = useState(false)

  useEffect(() => setEntries(initial), [initial])

  const dirty = useMemo(() => {
    if (entries.length !== initial.length) return true
    return entries.some((e, i) => e.name !== initial[i]?.name || e.number !== initial[i]?.number)
  }, [entries, initial])

  function updateRow(index: number, key: keyof HotlineEntry, value: string) {
    setEntries((prev) => prev.map((e, i) => (i === index ? { ...e, [key]: value } : e)))
  }

  function addRow() {
    setEntries((prev) => [...prev, { name: '', number: '' }])
  }

  function removeRow(index: number) {
    setEntries((prev) => prev.filter((_, i) => i !== index))
  }

  async function save() {
    // Client-side validation
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i]
      // La misma definición de espacio que el backend y el panel SOS (C6).
      if (!recortar(e.name)) {
        addToast({ type: 'error', message: `Fila ${i + 1}: nombre vacío.` })
        return
      }
      // La regla del panel SOS y del backend (`utils/lineasMarcables.ts`).
      // Hasta el 2026-09-26 aquí se exigían de 7 a 12 dígitos: la 123, la 106
      // y la 155 que nombra el fine-tune no se podían guardar desde el panel.
      if (!esLineaMarcable(e.number)) {
        addToast({
          type: 'error',
          message: `Fila ${i + 1}: el número debe tener solo dígitos: 3, o de 7 a 12.`,
        })
        return
      }
    }

    setSaving(true)
    try {
      await guardarConfiguracion(
        'sos_hotline_numbers',
        entries.map((e) => ({ name: recortar(e.name), number: recortar(e.number) })),
      )
      addToast({ type: 'success', message: 'Líneas de crisis actualizadas.' })
      onChanged()
    } catch (err: unknown) {
      addToast({
        type: 'error',
        message: formatApiError(err, 'No se pudo actualizar las líneas de crisis.'),
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <SectionCard
      id="seccion-lineas"
      index="03"
      title="Líneas de crisis"
      description="Los teléfonos que se le muestran al estudiante cuando se abre el panel de ayuda."
      info="Estos números son lo que un estudiante en crisis ve y marca. Compruébalos antes de guardar: un número equivocado aquí es peor que no tener ninguno, porque quien llama cree que va a encontrar ayuda."
    >
      <div className="flex flex-col gap-3">
        {/* La regla es de formato: el editor no puede saber si la línea
            existe. Por eso la ayuda lo dice, y cada campo de número la
            enlaza con `aria-describedby`. */}
        <p id="hot-regla" className="text-[12px] text-ink-500">
          Números sin espacios ni signos: 3 dígitos, o de 7 a 12. Esto solo revisa el formato; que
          la línea exista y sea la correcta, compruébalo en su fuente oficial antes de guardar.
        </p>
        {entries.length === 0 ? (
          <p className="text-[12px] italic text-ink-500 py-3">
            No hay líneas configuradas todavía.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {entries.map((entry, idx) => {
              const numberInvalid = entry.number.length > 0 && !esLineaMarcable(entry.number)
              return (
                // `fila-de-linea-de-crisis` (panel.css): en una pantalla
                // estrecha el nombre ocupa su línea. La rejilla de tres
                // columnas no cabía bajo 640 px, y la sección, que recorta,
                // escondía el botón «Eliminar» y media casilla (medido por
                // `panel-responsive.spec.ts`, 2026-10-18).
                <div
                  key={idx}
                  className="fila-de-linea-de-crisis border border-gray-200 rounded-md p-3 bg-white"
                >
                  <div className="fila-de-linea-de-crisis__nombre flex flex-col gap-1">
                    <label
                      className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
                      htmlFor={`hot-name-${idx}`}
                    >
                      Nombre
                    </label>
                    <input
                      id={`hot-name-${idx}`}
                      type="text"
                      value={entry.name}
                      onChange={(e) => updateRow(idx, 'name', e.target.value)}
                      placeholder="Línea Vida Bogotá"
                      className="w-full min-w-0 border border-gray-300 rounded-md px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
                    />
                  </div>
                  <div className="flex flex-col gap-1 min-w-0">
                    <label
                      className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
                      htmlFor={`hot-num-${idx}`}
                    >
                      Número
                    </label>
                    <input
                      id={`hot-num-${idx}`}
                      type="text"
                      value={entry.number}
                      onChange={(e) => updateRow(idx, 'number', e.target.value)}
                      placeholder="106"
                      inputMode="numeric"
                      aria-invalid={numberInvalid}
                      aria-describedby={
                        numberInvalid ? `hot-num-error-${idx} hot-regla` : 'hot-regla'
                      }
                      className={[
                        'w-full min-w-0 border rounded-md px-2.5 py-1.5 text-sm font-mono bg-white focus:outline-none focus:ring-2 focus:ring-primary/30',
                        numberInvalid
                          ? 'border-danger focus:border-danger'
                          : 'border-gray-300 focus:border-primary',
                      ].join(' ')}
                    />
                    {numberInvalid && (
                      <p id={`hot-num-error-${idx}`} className="text-[11px] text-danger-700">
                        Solo dígitos: 3, o de 7 a 12.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => removeRow(idx)}
                    className="self-end text-xs text-danger-700 hover:underline px-2 py-2"
                    aria-label={`Eliminar fila ${idx + 1}`}
                  >
                    Eliminar
                  </button>
                </div>
              )
            })}
          </div>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-gray-100 mt-2">
          <button
            type="button"
            onClick={addRow}
            className="text-sm font-medium text-primary hover:underline"
          >
            + Agregar línea
          </button>
          <SaveButton onClick={save} loading={saving} disabled={!dirty} label="Guardar líneas" />
        </div>
      </div>
    </SectionCard>
  )
}
