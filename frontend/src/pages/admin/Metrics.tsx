import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import apiClient from '../../api/client'
import { RUTA_DEL_CSV_DE_METRICAS } from '../../api/admin/metricas'
import ExportCsvButton from '../../components/admin/ExportCsvButton'
import InfoHint from '../../components/admin/InfoHint'
import FilterBar from '../../components/admin/FilterBar'
import RangoDeFechas from '../../components/admin/RangoDeFechas'
import PaginaDelPanel, { CabeceraDePagina } from '../../components/admin/PaginaDelPanel'
import { PanelDePestana, Pestanas } from '../../components/admin/Pestanas'
import { useToastStore } from '../../stores/toastStore'
import { diaEnBogota, diaSinHora } from '../../utils/formatoDeFechas'
import { DateRange } from '../../components/admin/metricas/tipos'
import TabUsage from '../../components/admin/metricas/TabUsage'
import TabWellbeing from '../../components/admin/metricas/TabWellbeing'
import TabTechnical from '../../components/admin/metricas/TabTechnical'
import TabSafety from '../../components/admin/metricas/TabSafety'

// Cuatro pestañas. La quinta, «Estudio», comparaba los cuestionarios del
// piloto antes y después, y se retiró con la carga de los datos del estudio
// (decisión 63 del PO, 2026-10-18): los cuestionarios se pasan y se analizan
// fuera de la aplicación. Un enlace viejo con `?tab=study` abre «Uso», y el
// cliente no vuelve a pedir `/admin/metrics/study` ni su CSV aunque el
// servidor tarde en retirarlos.
type TabKey = 'usage' | 'wellbeing' | 'technical' | 'safety'

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'usage', label: 'Uso' },
  { key: 'wellbeing', label: 'Bienestar' },
  { key: 'technical', label: 'Rendimiento' },
  { key: 'safety', label: 'Seguridad' },
]

function isTabKey(v: string | null): v is TabKey {
  return v === 'usage' || v === 'wellbeing' || v === 'technical' || v === 'safety'
}

/**
 * Los últimos 30 días, en días de Bogotá: los que corta el servidor. Con el día
 * del navegador, en UTC, a las 22:00 de Bogotá el rango ya acababa mañana
 * (hallazgo 4 de la revisión).
 */
function defaultRange(): { from: string; to: string } {
  const ahora = Date.now()
  const hace30 = new Date(ahora - 30 * 24 * 60 * 60 * 1000)
  return { from: diaEnBogota(hace30) ?? '', to: diaEnBogota(new Date(ahora)) ?? '' }
}

// ---------------- Shared Tab UI ----------------

// ---------------- Tab A: Usage ----------------

// ---------------- Tab B: Wellbeing ----------------

// ---------------- Tab C: Technical ----------------

// ---------------- Tab D: Safety ----------------

// ---------------- Metrics root component ----------------

export default function Metrics() {
  const addToast = useToastStore((s) => s.addToast)
  const [searchParams, setSearchParams] = useSearchParams()
  const idPestanas = useId()
  const idGrupo = useId()

  const initialTab = searchParams.get('tab')
  const activeTab: TabKey = isTabKey(initialTab) ? initialTab : 'usage'

  const initialFrom = searchParams.get('from')
  const initialTo = searchParams.get('to')
  const fallback = useMemo(() => defaultRange(), [])
  const [range, setRange] = useState<DateRange>({
    from: initialFrom || fallback.from,
    to: initialTo || fallback.to,
  })
  const [draft, setDraft] = useState<DateRange>(range)
  const [refreshKey, setRefreshKey] = useState(0)

  const cohortParam = searchParams.get('cohort') ?? ''

  // Distinct cohorts loaded once from /admin/users/cohorts. The select
  // shows "Todas" (no filter) + every value found in DB. We load lazily
  // and merge `cohortParam` into the list if it doesn't appear, so a
  // bookmark with an old cohort still renders correctly.
  const [cohorts, setCohorts] = useState<string[]>([])
  const [cohortsLoaded, setCohortsLoaded] = useState(false)
  useEffect(() => {
    let cancelled = false
    apiClient
      .get<string[]>('/admin/users/cohorts')
      .then((res) => {
        if (cancelled) return
        setCohorts(Array.isArray(res.data) ? res.data : [])
      })
      .catch(() => {
        if (cancelled) return
        setCohorts([])
      })
      .finally(() => {
        if (!cancelled) setCohortsLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const cohortOptions = useMemo(() => {
    const set = new Set(cohorts)
    if (cohortParam) set.add(cohortParam)
    return Array.from(set).sort()
  }, [cohorts, cohortParam])

  // Keep ?tab in sync if missing/invalid
  useEffect(() => {
    if (!isTabKey(initialTab)) {
      const next = new URLSearchParams(searchParams)
      next.set('tab', activeTab)
      setSearchParams(next, { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Cohort changes are applied immediately on select change (no Apply
  // button). Pass empty string to clear the filter.
  function setCohort(next_cohort: string) {
    const next = new URLSearchParams(searchParams)
    if (next_cohort) next.set('cohort', next_cohort)
    else next.delete('cohort')
    setSearchParams(next)
  }

  // True when any filter differs from the defaults (default range = last 30
  // days, no cohort). Used to decide whether to surface "Limpiar filtros".
  const filtersDirty =
    cohortParam !== '' || range.from !== fallback.from || range.to !== fallback.to

  function clearAllFilters() {
    setRange(fallback)
    setDraft(fallback)
    const next = new URLSearchParams(searchParams)
    next.delete('cohort')
    next.delete('from')
    next.delete('to')
    setSearchParams(next)
  }

  // La pestaña va en la dirección, para compartirla, pero la sustituye: con
  // una entrada nueva por pestaña, recorrerlas con las flechas llenaba el
  // historial y «Atrás» no salía de Métricas (hallazgo 8 de la revisión).
  const changeTab = useCallback(
    (tab: TabKey) => {
      const next = new URLSearchParams(searchParams)
      next.set('tab', tab)
      setSearchParams(next, { replace: true })
    },
    [searchParams, setSearchParams],
  )

  function applyRange() {
    if (!draft.from || !draft.to) {
      addToast({ type: 'error', message: 'Selecciona un rango de fechas válido.' })
      return
    }
    if (draft.from > draft.to) {
      addToast({ type: 'error', message: 'La fecha "desde" debe ser anterior a "hasta".' })
      return
    }
    setRange(draft)
    const next = new URLSearchParams(searchParams)
    next.set('from', draft.from)
    next.set('to', draft.to)
    setSearchParams(next)
  }

  function refresh() {
    setRefreshKey((k) => k + 1)
  }

  // Seguridad no se filtra ni se exporta por grupo (R2-1): el servidor lo
  // rechaza con un 400. El selector conserva su valor para las demás pestañas.
  const cohortApplies = activeTab !== 'safety'
  const tabCohort = cohortApplies ? cohortParam : ''

  // Lo que se está mirando, en una línea: es lo que dice la barra plegada en
  // el móvil, y el rótulo en una pantalla ancha.
  const resumenDeLaBarra = `${diaSinHora(range.from)} – ${diaSinHora(range.to)} · ${
    cohortParam
      ? `Grupo ${cohortParam}${cohortApplies ? '' : ' (no aplica a Seguridad)'}`
      : 'Todos los grupos'
  }`

  return (
    <PaginaDelPanel>
      {/* «Actualizar» y «Exportar CSV» en la cabecera: eran dos botones más en
          la barra de fechas, que en el móvil ocupaba 300 px.

          Bienestar no tiene CSV: era una fila por check-in, y el panel ya no
          lee el check-in (cambio `alcances-del-admin`). */}
      <CabeceraDePagina
        antetitulo="Datos del piloto"
        titulo="Métricas"
        descripcion="Cómo se usa Mabel, cómo la califican, cómo responde el servicio y qué señales de riesgo deja."
        acciones={
          <div className="linea-de-estado">
            <button type="button" onClick={refresh} className="boton-del-panel">
              <RefreshCw size={14} aria-hidden="true" />
              Actualizar
            </button>
            {activeTab !== 'wellbeing' && (
              <ExportCsvButton
                url={RUTA_DEL_CSV_DE_METRICAS}
                params={{
                  tab: activeTab,
                  from: range.from,
                  to: range.to,
                  ...(tabCohort ? { cohort: tabCohort } : {}),
                }}
                // El de Seguridad lleva «operativa» en el nombre: cuenta todos
                // los eventos, también los de quien no aceptó la investigación,
                // y no se puede mezclar con los CSV de la tesis (cambio
                // `eventos-sueltos`).
                filename={`metricas-${activeTab === 'safety' ? 'seguridad-operativa' : activeTab}-${range.from}_${range.to}${tabCohort ? `_${tabCohort}` : ''}.csv`}
                onError={(msg) => addToast({ type: 'error', message: msg })}
              />
            )}
          </div>
        }
      />

      {/* La barra de fechas y grupo: `RangoDeFechas`, el mismo de los
          listados, ligado al borrador que aplica «Aplicar». En el móvil se
          pliega y dice qué rango y qué grupo se están mirando. */}
      <FilterBar
        nombre="Fechas y grupo"
        titulo="Fechas y grupo"
        resumen={resumenDeLaBarra}
        aplicados={filtersDirty ? 1 : 0}
        onReset={clearAllFilters}
      >
        <RangoDeFechas
          desde={draft.from}
          hasta={draft.to}
          onCambiar={(extremo, valor) =>
            setDraft((d) => ({ ...d, [extremo === 'desde' ? 'from' : 'to']: valor }))
          }
        />
        <button
          type="button"
          onClick={applyRange}
          className="boton-del-panel boton-del-panel--primario"
          style={{ alignSelf: 'flex-end' }}
        >
          Aplicar
        </button>

        <div className="flex flex-col gap-1 min-w-[180px]">
          <div className="inline-flex items-center gap-1">
            <label
              htmlFor={idGrupo}
              className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
            >
              Grupo
            </label>
            <InfoHint text="La etiqueta con la que agrupas a los estudiantes. Filtrar por grupo deja fuera las cuentas de prueba y las del personal, que si no distorsionan los promedios. Se asigna desde Usuarios, no al crear la cuenta." />
          </div>
          <select
            id={idGrupo}
            value={cohortParam}
            onChange={(e) => setCohort(e.target.value)}
            disabled={!cohortsLoaded}
            className="border border-gray-300 rounded-md px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary min-w-[160px] disabled:opacity-60"
          >
            <option value="">Todas</option>
            {cohortOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </FilterBar>

      {/* Las pestañas, con las flechas de unas pestañas de verdad (`Pestanas`).
          En el móvil, una rejilla de celdas iguales: se partían en dos filas
          desiguales. */}
      <div style={{ marginBottom: 16 }}>
        <Pestanas<TabKey>
          pestanas={TABS.map((t) => ({ clave: t.key, etiqueta: t.label }))}
          activa={activeTab}
          alCambiar={changeTab}
          nombre="Secciones de métricas"
          idBase={idPestanas}
        />
      </div>

      <PanelDePestana idBase={idPestanas} clave={activeTab}>
        {activeTab === 'usage' && (
          <TabUsage
            range={range}
            refreshKey={refreshKey}
            cohort={cohortParam}
            onReintentar={refresh}
          />
        )}
        {activeTab === 'wellbeing' && (
          <TabWellbeing
            range={range}
            refreshKey={refreshKey}
            cohort={cohortParam}
            onReintentar={refresh}
          />
        )}
        {activeTab === 'technical' && (
          <TabTechnical
            range={range}
            refreshKey={refreshKey}
            cohort={cohortParam}
            onReintentar={refresh}
          />
        )}
        {activeTab === 'safety' && (
          <TabSafety
            range={range}
            refreshKey={refreshKey}
            selectedCohort={cohortParam}
            onReintentar={refresh}
          />
        )}
      </PanelDePestana>
    </PaginaDelPanel>
  )
}
