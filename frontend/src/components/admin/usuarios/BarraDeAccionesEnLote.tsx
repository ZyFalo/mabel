import MenuDeAcciones from '../MenuDeAcciones'

/**
 * La barra de acciones en lote del listado de cuentas: aparece pegada arriba
 * cuando hay filas seleccionadas, con el grupo y las acciones de ciclo de vida.
 */
export default function BarraDeAccionesEnLote({
  selectedCount,
  bulkSubmitting,
  cohortOptions,
  applyBulkCohort,
  promptNewCohortAndApply,
  setBulkActionMode,
  clearSelection,
}: {
  selectedCount: number
  bulkSubmitting: boolean
  cohortOptions: string[]
  applyBulkCohort: (cohort: string | null, cohortLabel: string) => void | Promise<void>
  promptNewCohortAndApply: () => void
  setBulkActionMode: (modo: 'disable' | 'enable' | 'delete' | null) => void
  clearSelection: () => void
}) {
  return (
    <div
      role="region"
      aria-label="Acciones en lote"
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 10,
        background: 'var(--mabel-50)',
        border: '1px solid var(--mabel-200)',
        borderRadius: 'var(--r-lg)',
        padding: '10px 14px',
        marginBottom: 12,
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        flexWrap: 'wrap',
      }}
    >
      <div className="flex flex-col" style={{ gap: 2 }}>
        <span className="font-semibold text-text-primary" style={{ fontSize: 13 }}>
          {selectedCount} seleccionado{selectedCount === 1 ? '' : 's'}
        </span>
        <span
          style={{
            fontSize: 'var(--text-xs)',
            color: 'var(--ink-500)',
            lineHeight: 1.3,
          }}
        >
          Marca la casilla de cada fila para incluirla en la acción. Pulsa el correo —o cualquier
          otra parte de la fila— para abrir su ficha en el panel lateral.
        </span>
      </div>

      {/* Desplegable de grupo (columna `cohort`) */}
      <MenuDeAcciones
        etiqueta={bulkSubmitting ? 'Aplicando…' : 'Asignar grupo'}
        deshabilitado={bulkSubmitting}
        sinOpciones="Aún no hay grupos creados."
        opciones={[
          ...cohortOptions.map((c) => ({
            clave: `grupo-${c}`,
            etiqueta: c,
            codigo: true,
            alElegir: () => applyBulkCohort(c, c),
          })),
          {
            clave: 'nuevo',
            etiqueta: '+ Nuevo grupo…',
            tono: 'marca' as const,
            separadaAntes: cohortOptions.length > 0,
            alElegir: promptNewCohortAndApply,
          },
          {
            clave: 'quitar',
            etiqueta: 'Quitar grupo',
            tono: 'peligro' as const,
            alElegir: () => applyBulkCohort(null, 'sin grupo'),
          },
        ]}
      />

      {/* Lifecycle actions dropdown (disable / enable / delete) */}
      <MenuDeAcciones
        etiqueta="Acciones en lote"
        deshabilitado={bulkSubmitting}
        opciones={[
          {
            clave: 'deshabilitar',
            etiqueta: 'Deshabilitar seleccionados…',
            tono: 'peligro',
            alElegir: () => setBulkActionMode('disable'),
          },
          {
            clave: 'reactivar',
            etiqueta: 'Reactivar seleccionados',
            tono: 'exito',
            alElegir: () => setBulkActionMode('enable'),
          },
          {
            clave: 'eliminar',
            etiqueta: 'Eliminar permanentemente…',
            tono: 'peligro',
            separadaAntes: true,
            alElegir: () => setBulkActionMode('delete'),
          },
        ]}
      />

      <button
        type="button"
        onClick={clearSelection}
        disabled={bulkSubmitting}
        className="ml-auto inline-flex items-center px-3 py-1.5 rounded-md text-xs font-medium text-text-primary/70 hover:text-text-primary hover:bg-white/70 disabled:opacity-60"
        style={{ minHeight: 32 }}
      >
        Limpiar selección
      </button>
    </div>
  )
}
