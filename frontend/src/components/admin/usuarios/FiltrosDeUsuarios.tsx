import FilterBar from '../FilterBar'
import RangoDeFechas from '../RangoDeFechas'
import { CONSENT_STATUS_LABEL } from '../consentLabels'
import { ConsentFilter, FiltersState, StatusFilter } from './tipos'

/** Los filtros del listado de cuentas: búsqueda, estado, consentimiento, grupo y fecha de registro. */
export default function FiltrosDeUsuarios({
  activeFilterCount,
  handleResetFilters,
  filters,
  updateFilter,
  cohortsLoaded,
  cohortOptions,
}: {
  activeFilterCount: number
  handleResetFilters: () => void
  filters: FiltersState
  updateFilter: <K extends keyof FiltersState>(key: K, value: FiltersState[K]) => void
  cohortsLoaded: boolean
  cohortOptions: string[]
}) {
  return (
    <FilterBar aplicados={activeFilterCount} onReset={handleResetFilters}>
      <div className="flex flex-col gap-1 min-w-[220px] flex-1">
        <label
          htmlFor="filter-q"
          className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
        >
          Buscar
        </label>
        <input
          id="filter-q"
          type="text"
          value={filters.q}
          onChange={(e) => updateFilter('q', e.target.value)}
          placeholder="Email o nombre"
          className="border border-gray-300 rounded-md px-3 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
        />
      </div>

      <div className="flex flex-col gap-1 min-w-[140px]">
        <label
          htmlFor="filter-status"
          className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
        >
          Estado
        </label>
        <select
          id="filter-status"
          value={filters.status}
          onChange={(e) => updateFilter('status', e.target.value as StatusFilter)}
          className="border border-gray-300 rounded-md px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
        >
          <option value="todos">Todos</option>
          <option value="active">Activos</option>
          <option value="disabled">Deshabilitados</option>
        </select>
      </div>

      <div className="flex flex-col gap-1 min-w-[200px]">
        <label
          htmlFor="filter-consent"
          className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
        >
          Consentimiento
        </label>
        <select
          id="filter-consent"
          value={filters.consent_status}
          onChange={(e) => updateFilter('consent_status', e.target.value as ConsentFilter)}
          className="border border-gray-300 rounded-md px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
        >
          {/* Las etiquetas salen de `consentLabels.ts`, la misma fuente que
                usa el distintivo de cada fila: escritas aquí a mano volvían a
                ser cuatro cadenas sueltas que podían decir una cosa en el
                filtro y otra en la tabla. */}
          <option value="todos">Todos</option>
          {(['ok', 'no_consent', 'revoked', 'new_version_required'] as const).map((value) => (
            <option key={value} value={value}>
              {CONSENT_STATUS_LABEL[value]}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-col gap-1 min-w-[170px]">
        <label
          htmlFor="filter-cohort"
          className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
        >
          Grupo
        </label>
        <select
          id="filter-cohort"
          value={filters.cohort}
          onChange={(e) => updateFilter('cohort', e.target.value)}
          disabled={!cohortsLoaded}
          className="border border-gray-300 rounded-md px-3 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary disabled:opacity-60"
        >
          <option value="">Todas</option>
          {cohortOptions.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      <RangoDeFechas
        desde={filters.created_from}
        hasta={filters.created_to}
        etiquetaDesde="Registro desde"
        etiquetaHasta="Registro hasta"
        onCambiar={(extremo, valor) =>
          updateFilter(extremo === 'desde' ? 'created_from' : 'created_to', valor)
        }
      />
    </FilterBar>
  )
}
