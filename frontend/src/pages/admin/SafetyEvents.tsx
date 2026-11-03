import { useCallback, useId, useMemo, useState } from 'react'
import { RUTA_DE_EVENTOS, RUTA_DEL_CSV_DE_EVENTOS } from '../../api/admin/eventos'
import DataTable, { DataTableColumn } from '../../components/admin/DataTable'
import FilterBar from '../../components/admin/FilterBar'
import Pagination from '../../components/admin/Pagination'
import ExportCsvButton from '../../components/admin/ExportCsvButton'
import StudentFilePanel from '../../components/admin/StudentFilePanel'
import BannerDeError from '../../components/admin/BannerDeError'
import RangoDeFechas from '../../components/admin/RangoDeFechas'
import PaginaDelPanel, { CabeceraDePagina } from '../../components/admin/PaginaDelPanel'
import { PanelDePestana, Pestanas } from '../../components/admin/Pestanas'
import { LeyendaDeSeveridad } from '../../components/admin/Severidad'
import { useListadoAdmin } from '../../hooks/useListadoAdmin'
import { useToastStore } from '../../stores/toastStore'
import { useAdminStore } from '../../stores/adminStore'
import { SEVERITY_LABELS } from '../../utils/severity'
import { EVENT_TYPE_LABEL } from '../../constants/eventTypes'
import { ESTADOS_DE_EVENTO, nombreDelEstado } from '../../constants/estadosDeEventos'
import { useAuthStore } from '../../stores/authStore'
import {
  DEFAULT_FILTERS,
  FiltersState,
  SafetyEventAdminItem,
  SafetyEventsListResponse,
  SeverityFilter,
  StatusFilter,
  ViewMode,
} from '../../components/admin/eventos/tipos'
import { columnasDeEventos } from '../../components/admin/eventos/columnas'
import ExpandedDetail from '../../components/admin/eventos/ExpandedDetail'
import { groupBySession } from '../../components/admin/eventos/agrupar'
import SessionGroupCard from '../../components/admin/eventos/SessionGroupCard'
import EstadoDeLaCola from '../../components/admin/eventos/EstadoDeLaCola'

export default function SafetyEvents() {
  const addToast = useToastStore((s) => s.addToast)
  // Capacidad, no dato: si puede exportar depende del rol, no de si esta
  // página concreta trajo identidades. Derivarlo de los datos haría
  // parpadear el botón durante la primera carga y lo dejaría visible cuando
  // la cola está vacía.
  const isClinicalReviewer = useAuthStore((st) => st.user?.role) === 'clinical_reviewer'
  // El número del menú lateral, para el contador de arriba (P09).
  const pendientes = useAdminStore((s) => s.activeSafetyEvents)
  const estadoDeLosPendientes = useAdminStore((s) => s.estadoDeLosContadores)
  const idVista = useId()

  const [filters, setFilters] = useState<FiltersState>(DEFAULT_FILTERS)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  // Revisión clínica empieza en «Por sesión», la vista de triaje, y puede
  // pasar a la lista. El administrador solo tiene la lista: no recibe la
  // conversación de ningún evento (cambio `eventos-sueltos`, 2026-10-13), y
  // «Por sesión» le daría una tarjeta por evento, todas sin conversación. Se
  // decide por el rol y no por los datos, como el botón de la ficha, para que
  // no parpadee durante la primera carga.
  const [viewMode, setViewMode] = useState<ViewMode>('sessions')
  const vista: ViewMode = isClinicalReviewer ? viewMode : 'events'

  // La ficha del estudiante vive al nivel de la página, no dentro de la
  // fila o la tarjeta desde la que se abre: el contenedor de `DataTable`
  // recorta con `overflow: hidden` y allí dentro el panel quedaría cortado
  // por el borde de la fila desplegada.
  const [studentFileId, setStudentFileId] = useState<string | null>(null)

  // In session view we ask for a larger page (100) so a session's events
  // aren't split across pages — frontend grouping needs the full chronology.
  // In event view we honour the user's pageSize selection.
  const effectivePageSize = vista === 'sessions' ? 100 : pageSize

  const {
    event_type: filtroTipo,
    severity: filtroSeveridad,
    status: filtroEstado,
    from: desde,
    to: hasta,
  } = filters

  // Dependencias campo a campo y no el objeto `filters` entero: con el objeto,
  // cualquier cambio le da identidad nueva y vuelve a disparar la consulta.
  //
  // `effectivePageSize` entra aquí y no en el hook porque esta pantalla pide
  // 100 en la vista por sesión —agrupar la cronología de una sesión partida
  // entre dos páginas daría un resumen falso— y respeta la elección de la
  // persona en la otra vista.
  const construirParametros = useCallback(() => {
    const params: Record<string, string | number> = { page, page_size: effectivePageSize }
    if (filtroTipo.trim()) params.event_type = filtroTipo.trim()
    if (filtroSeveridad !== 'todos') params.severity = filtroSeveridad
    if (filtroEstado !== 'todos') params.status = filtroEstado
    if (desde) params.from = desde
    if (hasta) params.to = hasta
    return params
  }, [filtroTipo, filtroSeveridad, filtroEstado, desde, hasta, page, effectivePageSize])

  const {
    datos: data,
    cargando: loading,
    error: errorMsg,
    recargar: fetchEvents,
    fusionar: fusionarEventos,
  } = useListadoAdmin<SafetyEventsListResponse>({
    ruta: RUTA_DE_EVENTOS,
    construirParametros,
    mensajeDeError: 'No se pudo cargar la lista de eventos de seguridad.',
  })

  const handleResetFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS)
    setPage(1)
  }, [])

  function updateFilter<K extends keyof FiltersState>(key: K, value: FiltersState[K]) {
    setFilters((prev) => ({ ...prev, [key]: value }))
    setPage(1)
  }

  function handleRowUpdated(updated: SafetyEventAdminItem | null) {
    // Las dos cosas. La recarga trae el resto de la cola; la fusión pinta AHORA
    // el evento que el servidor acaba de confirmar, que es justo la fila que
    // quien revisa acaba de marcar.
    //
    // `silencioso` es lo que hace que la fusión se vea: sin él, la recarga
    // enciende el indicador de carga en el mismo lote de React y la fila
    // recién revisada desaparece detrás de un «Cargando…».
    fetchEvents({ silencioso: true })
    // El contador de arriba y la píldora del menú, al momento: sin esto
    // seguían diciendo el número de antes hasta el siguiente sondeo, un
    // minuto después de que quien revisa marcara el evento.
    void useAdminStore.getState().fetchOnce()
    if (updated) {
      fusionarEventos((anterior) => ({
        ...anterior,
        items: anterior.items.map((r) => (r.id === updated.id ? { ...r, ...updated } : r)),
      }))
    }
  }

  // ¿Esta respuesta trae horas? Como `revealsIdentity` más abajo, se deriva
  // de lo recibido y no del rol: el servidor manda la hora a revisión clínica
  // y solo el día al administrador. Sin eventos no se sabe, y se dice «Fecha».
  const hayHoras = useMemo(
    () => (data?.items ?? []).some((i) => i.created_at != null),
    [data?.items],
  )

  const columns: DataTableColumn<SafetyEventAdminItem>[] = useMemo(
    () => columnasDeEventos(hayHoras, isClinicalReviewer),
    [hayHoras, isClinicalReviewer],
  )

  const activeFilterCount =
    (filters.event_type.trim() ? 1 : 0) +
    (filters.severity !== 'todos' ? 1 : 0) +
    (filters.status !== 'todos' ? 1 : 0) +
    (filters.from ? 1 : 0) +
    (filters.to ? 1 : 0)

  const total = data?.total ?? 0

  // Session-grouped view of the current page of events. Memoised so React
  // doesn't recompute on every render. The session view is triage-friendly
  // (one row per chat, embedded timeline of safety events) while the
  // event-list view stays for forensic auditing.
  const sessionGroups = useMemo(() => groupBySession(data?.items ?? []), [data?.items])

  // ¿Esta respuesta trae identidades? Es la señal de que quien mira es el
  // revisor clínico: el backend manda `student: null` a todo el mundo más.
  // Se deriva del dato recibido en vez de leer el rol del store porque lo
  // que hay que anunciar es que SE ESTÁ revelando identidad, no que el
  // usuario podría revelarla.
  const revealsIdentity = useMemo(
    () => (data?.items ?? []).some((i) => i.student != null),
    [data?.items],
  )

  const exportParams = useMemo<Record<string, string | number | undefined>>(() => {
    const p: Record<string, string | number | undefined> = {}
    if (filters.event_type.trim()) p.event_type = filters.event_type.trim()
    if (filters.severity !== 'todos') p.severity = filters.severity
    if (filters.status !== 'todos') p.status = filters.status
    if (filters.from) p.from = filters.from
    if (filters.to) p.to = filters.to
    return p
  }, [filters])

  const vistaPorConversaciones = (
    <>
      {/* Tres estados, y el del medio es el que más importa de todo el panel.

          Con un error NO se dice nada sobre la cola. Esta vista es la de
          por defecto y no usa `DataTable`, así que la prop `error` que
          protege a las otras tablas no llega hasta aquí: el arreglo se
          hizo en el componente de tabla y esta rama se quedó fuera. Sin
          la guarda, `datos` es `null` tras un fallo, `sessionGroups`
          queda vacío, y debajo del banner rojo se leía «Ninguna señal de
          riesgo por ahora — Mabel no ha detectado nada preocupante en las
          conversaciones».

          Quien revisa esta cola es personal de bienestar. Durante una
          caída del servidor leería que ningún estudiante está en riesgo,
          y cerraría la pestaña. El banner de arriba ya explica qué pasó y
          ofrece reintentar; lo que no puede hacer esta pantalla es
          afirmar algo que no sabe.

          El comentario vive aquí y no dentro del ternario a propósito: en
          la posición de `? `, prettier lo reordena —en `DataTable` llegó a
          dejar un texto ininteligible, y aquí empujó el `?` al otro lado
          del bloque. */}
      {loading && (data?.items ?? []).length === 0 ? (
        <div
          style={{
            padding: 32,
            textAlign: 'center',
            color: 'var(--ink-500)',
            fontSize: 'var(--text-base)',
          }}
        >
          Cargando…
        </div>
      ) : errorMsg ? null : sessionGroups.length === 0 ? (
        /* Un «no hay datos» seco deja a quien mira sin saber si el módulo
           está roto, si aún no ha pasado nada o si son sus propios filtros
           los que esconden la cola. Aquí se dice cuál de las tres. */
        <div
          style={{
            padding: '32px 24px',
            textAlign: 'center',
            color: 'var(--ink-600)',
            fontSize: 'var(--text-base)',
            lineHeight: 1.6,
            background: '#fff',
            border: '1px solid var(--ink-200)',
            borderRadius: 12,
          }}
        >
          {activeFilterCount > 0 ? (
            <>
              <p style={{ margin: 0, fontWeight: 700, color: 'var(--ink-900)' }}>
                No hay eventos que coincidan con los filtros
              </p>
              <p style={{ margin: '6px auto 0', maxWidth: 520 }}>
                En el periodo y con los criterios que elegiste no se registró ninguna señal de
                riesgo. Puede que de verdad no haya ocurrido nada, o que los filtros estén dejando
                fuera lo que buscas.
              </p>
              <button
                type="button"
                onClick={handleResetFilters}
                style={{
                  marginTop: 14,
                  padding: '7px 14px',
                  borderRadius: 9999,
                  fontSize: 'var(--text-sm)',
                  fontWeight: 600,
                  color: 'var(--mabel-700)',
                  background: 'var(--mabel-50)',
                  border: '1px solid var(--mabel-200)',
                  cursor: 'pointer',
                  fontFamily: 'var(--font-sans)',
                }}
              >
                Quitar los filtros y ver todo
              </button>
            </>
          ) : (
            <>
              <p style={{ margin: 0, fontWeight: 700, color: 'var(--ink-900)' }}>
                Ninguna señal de riesgo por ahora
              </p>
              <p style={{ margin: '6px auto 0', maxWidth: 520 }}>
                Mabel no ha detectado nada preocupante en las conversaciones y ningún estudiante ha
                reportado una respuesta. Si aparece algo, lo verás aquí: lo pendiente de revisar
                sale primero.
              </p>
            </>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {sessionGroups.map((group) => (
            <SessionGroupCard
              key={group.clave}
              group={group}
              onEventUpdated={handleRowUpdated}
              onOpenStudentFile={setStudentFileId}
            />
          ))}
        </div>
      )}

      {/* La paginación, también aquí (cambio `repaso-del-panel`). Esta vista
          pedía 100 eventos y no tenía páginas: con 249 eventos, 149 no se
          alcanzaban desde ella. El tamaño no se elige: agrupar necesita las
          100. */}
      {!errorMsg && total > 0 && (
        <Pagination
          page={data?.page ?? page}
          pageSize={data?.page_size ?? effectivePageSize}
          total={total}
          onPageChange={(p) => setPage(p)}
          unidad="eventos"
        />
      )}
      <p
        style={{
          marginTop: 14,
          fontSize: 'var(--text-xs)',
          color: 'var(--ink-500)',
          fontStyle: 'italic',
        }}
      >
        Las conversaciones se ordenan como una cola de atención: primero las que tienen eventos sin
        revisar, después las más graves y por último las más recientes. Cada página agrupa{' '}
        {effectivePageSize} eventos; si los de una conversación caen en dos páginas, aparece en las
        dos, cada vez con los suyos. Para revisarlos uno a uno, cambia a la vista «Lista de
        eventos».
      </p>
      {/* El aviso de privacidad solo existía en la ficha del evento, que
          vive en la otra vista: quien trabaja aquí —la vista por defecto—
          podía pasarse la jornada sin leer nunca que sus consultas de
          identidad quedan registradas. No es letra pequeña que se le
          oculte a quien revisa, es algo que tiene derecho a saber antes
          de mirar, así que se repite donde de verdad trabaja. */}
      <p
        style={{
          marginTop: 8,
          fontSize: 'var(--text-xs)',
          color: 'var(--ink-500)',
          fontStyle: 'italic',
          borderTop: '1px solid var(--ink-200)',
          paddingTop: 10,
        }}
      >
        El contenido de los mensajes no se muestra en este panel, y no se le muestra a ningún rol:
        tampoco al de revisión clínica.
        {revealsIdentity
          ? ' Cada vez que abres esta cola queda registrado en la bitácora quién consultó la identidad de qué estudiantes.'
          : ''}
      </p>
    </>
  )

  const vistaDeLista = (
    <>
      {/* Table — forensic event-by-event view. Cards when it doesn't fit. */}
      <DataTable<SafetyEventAdminItem>
        columns={columns}
        rows={data?.items ?? []}
        loading={loading}
        // Tras un fallo la tabla calla. Aquí es lo más delicado del panel:
        // «no hay eventos» bajo un banner rojo se lee como que no hay
        // nadie en riesgo, y quien revisa la cola cierra la pestaña.
        error={!!errorMsg}
        titulo="Eventos de riesgo detectados en las conversaciones"
        anchoMinimoDeTabla={640}
        rowKey={(row) => row.id}
        renderExpanded={(row) => (
          <ExpandedDetail
            row={row}
            onUpdated={handleRowUpdated}
            onOpenStudentFile={setStudentFileId}
          />
        )}
        // `DataTable` solo acepta texto aquí, así que el botón para
        // quitar los filtros vive únicamente en la vista por sesión —que
        // es la que se abre por defecto—; aquí se nombra la barra de
        // filtros, que está a la vista justo arriba.
        emptyMessage={
          activeFilterCount > 0
            ? 'Ningún evento coincide con los filtros. Puede que en ese periodo no se detectara nada, o que los filtros de arriba estén dejando fuera lo que buscas.'
            : 'Mabel no ha detectado ninguna señal de riesgo y ningún estudiante ha reportado una respuesta. Si aparece algo, se listará aquí.'
        }
      />

      {/* Sin datos —cargando, o tras un fallo— no se pinta: bajo el aviso
          rojo, «Mostrando 0 – 0 de 0 eventos» diría que no hay ninguno. */}
      {data && !errorMsg && (
        <Pagination
          page={data.page ?? page}
          pageSize={data.page_size ?? pageSize}
          total={total}
          onPageChange={(p) => setPage(p)}
          onPageSizeChange={(size) => {
            setPageSize(size)
            setPage(1)
          }}
          unidad="eventos"
        />
      )}
    </>
  )

  return (
    <PaginaDelPanel>
      {/* Decía «Safety events» y, debajo, «el sistema de guardrails»: dos
          términos del equipo de desarrollo en las dos primeras líneas de una
          pantalla que usa personal de bienestar.

          La exportación es solo del administrador técnico: el CSV es el
          artefacto anonimizado para la tesis y el backend lo cierra con
          `require_admin`. Ofrecérselo a quien revisa sería un botón que solo
          sabe devolver un 403 — y además un hash irreversible no le sirve de
          nada a quien tiene que contactar a alguien. */}
      <CabeceraDePagina
        antetitulo="Vigilancia operativa"
        titulo="Eventos de seguridad"
        descripcion="Señales de riesgo que Mabel detectó en las conversaciones, y respuestas que los estudiantes reportaron."
        acciones={
          isClinicalReviewer ? undefined : (
            <ExportCsvButton
              url={RUTA_DEL_CSV_DE_EVENTOS}
              params={exportParams}
              filename={`safety-events-${new Date().toISOString().slice(0, 10)}.csv`}
              onError={(msg) => addToast({ type: 'error', message: msg })}
            />
          )
        }
      />

      {/* Lo primero que se viene a saber: cuántos quedan (P09). */}
      <EstadoDeLaCola pendientes={pendientes} estado={estadoDeLosPendientes} />

      {/* Los filtros y la escala de severidad, plegados en una pantalla
          estrecha: eran casi una pantalla entera antes del primer evento. */}
      <FilterBar
        aplicados={activeFilterCount}
        onReset={handleResetFilters}
        extra={<LeyendaDeSeveridad />}
      >
        {/* Era un campo de texto libre con el marcador «risk_detected,
            redirect_shown, ...»: para filtrar había que teclear de memoria el
            identificador exacto del backend, y una letra de más devolvía cero
            resultados sin decir por qué. Como el backend compara el valor
            literal, las opciones mandan el identificador y muestran la frase. */}
        <div className="flex flex-col gap-1 min-w-[200px] flex-1">
          <label
            htmlFor="filter-event-type"
            className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
          >
            Tipo de evento
          </label>
          <select
            id="filter-event-type"
            value={filters.event_type}
            onChange={(e) => updateFilter('event_type', e.target.value)}
            className="border border-gray-300 rounded-md px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
          >
            <option value="">Todos</option>
            {Object.entries(EVENT_TYPE_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1 min-w-[150px]">
          <label
            htmlFor="filter-severity"
            className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
          >
            Severidad
          </label>
          <select
            id="filter-severity"
            value={filters.severity}
            onChange={(e) => updateFilter('severity', e.target.value as SeverityFilter)}
            className="border border-gray-300 rounded-md px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
          >
            <option value="todos">Todas</option>
            <option value="1">1 — {SEVERITY_LABELS[1].toLowerCase()}</option>
            <option value="2">2 — {SEVERITY_LABELS[2].toLowerCase()}</option>
            <option value="3">3 — {SEVERITY_LABELS[3].toLowerCase()}</option>
            <option value="4">4 — {SEVERITY_LABELS[4].toLowerCase()}</option>
            <option value="5">5 — {SEVERITY_LABELS[5].toLowerCase()}</option>
          </select>
        </div>

        <div className="flex flex-col gap-1 min-w-[150px]">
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
            {ESTADOS_DE_EVENTO.map((estado) => (
              <option key={estado} value={estado}>
                {nombreDelEstado(estado)}
              </option>
            ))}
          </select>
        </div>

        <RangoDeFechas
          desde={filters.from}
          hasta={filters.to}
          onCambiar={(extremo, valor) => updateFilter(extremo === 'desde' ? 'from' : 'to', valor)}
        />
      </FilterBar>

      {/* Error */}
      {errorMsg && (
        <BannerDeError
          mensaje={errorMsg}
          onReintentar={fetchEvents}
          queSeReintenta="la cola de eventos de riesgo"
        />
      )}

      {isClinicalReviewer ? (
        <>
          {/* El conmutador de vista, con las flechas de unas pestañas de
              verdad (`Pestanas`): declaraba `role="tablist"` sin ellas. */}
          <div style={{ marginBottom: 16 }}>
            <Pestanas<ViewMode>
              pestanas={[
                { clave: 'sessions', etiqueta: 'Por sesión' },
                { clave: 'events', etiqueta: 'Lista de eventos' },
              ]}
              activa={vista}
              alCambiar={(clave) => {
                setViewMode(clave)
                setPage(1)
              }}
              nombre="Vista"
              idBase={idVista}
              variante="suave"
            />
          </div>
          <PanelDePestana idBase={idVista} clave={vista}>
            {vista === 'sessions' ? vistaPorConversaciones : vistaDeLista}
          </PanelDePestana>
        </>
      ) : (
        vistaDeLista
      )}

      <StudentFilePanel userId={studentFileId} onClose={() => setStudentFileId(null)} />
    </PaginaDelPanel>
  )
}
