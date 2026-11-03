import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { UserPlus } from 'lucide-react'
import apiClient from '../../api/client'
import DataTable, { DataTableColumn } from '../../components/admin/DataTable'
import Pagination from '../../components/admin/Pagination'
import BannerDeError from '../../components/admin/BannerDeError'
import BulkActionModal, { type BulkActionUser } from '../../components/admin/BulkActionModal'
import UserDetailDrawer from '../../components/admin/UserDetailDrawer'
import CreateReviewerModal from '../../components/admin/CreateReviewerModal'
import FiltrosDeUsuarios from '../../components/admin/usuarios/FiltrosDeUsuarios'
import BarraDeAccionesEnLote from '../../components/admin/usuarios/BarraDeAccionesEnLote'
import { columnasDeUsuarios } from '../../components/admin/usuarios/columnas'
import PaginaDelPanel, { CabeceraDePagina } from '../../components/admin/PaginaDelPanel'
import { isStaffRole } from '../../constants/roles'
import { useToastStore } from '../../stores/toastStore'
import { formatApiError } from '../../utils/apiError'
import { plural } from '../../utils/plural'
import { useListadoAdmin, useValorRetrasado } from '../../hooks/useListadoAdmin'
import type { ListadoDeUsuarios } from '../../types/admin'
import {
  DEFAULT_FILTERS,
  FiltersState,
  UserAdminListItem,
} from '../../components/admin/usuarios/tipos'

export default function Users() {
  const [filters, setFilters] = useState<FiltersState>(DEFAULT_FILTERS)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  // El panel lateral es la única ficha del usuario y vive en la URL
  // (`?user=<id>`): así el enlace al reportante desde Reportes —o una URL
  // pegada a mano— abre la ficha del estudiante al montar la página.
  // Se reemplaza la entrada del historial en vez de apilarla: abrir y
  // cerrar fichas no debería llenar el botón «atrás» del navegador.
  const [searchParams, setSearchParams] = useSearchParams()
  const drawerUserId = searchParams.get('user')

  const setDrawerUserId = useCallback(
    (id: string | null) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          if (id) next.set('user', id)
          else next.delete('user')
          return next
        },
        { replace: true },
      )
    },
    [setSearchParams],
  )

  // Multi-select: rows currently checked by the admin (by user.id). Stored as
  // a Set for O(1) lookup. Las cuentas de personal (administración y revisión
  // clínica) nunca son seleccionables —su casilla no se dibuja— así que el
  // conjunto solo contiene ids de estudiantes.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkSubmitting, setBulkSubmitting] = useState(false)

  // Los dos desplegables de la barra de selección («Asignar grupo» y
  // «Acciones») son `MenuDeAcciones` desde el 2026-10-17: el patrón
  // «disclosure» que ya seguían, sin `role="menu"` (que prometía unas flechas
  // que no había), con Escape que cierra y devuelve el foco, el clic de fuera
  // que cierra, y el foco de vuelta en su botón antes de abrir un diálogo.
  // Hasta entonces cada uno tenía su desplegable escrito a mano.
  // Open BulkActionModal in one of the three lifecycle modes when not null.
  const [bulkActionMode, setBulkActionMode] = useState<'disable' | 'enable' | 'delete' | null>(null)

  // El diálogo para dar de alta a una cuenta de revisión clínica. Es para
  // quien todavía no tiene cuenta: a quien ya la tiene se le da el rol desde
  // su ficha.
  const [altaAbierta, setAltaAbierta] = useState(false)

  // Cohortes distintas para el filtro. Misma fuente que la página de
  // Métricas. Se vuelve a pedir cuando el panel lateral asigna una cohorte
  // nueva: si no, el desplegable no la ofrecería hasta recargar la página.
  const [cohorts, setCohorts] = useState<string[]>([])
  const [cohortsLoaded, setCohortsLoaded] = useState(false)
  const fetchCohorts = useCallback(async () => {
    try {
      const res = await apiClient.get<string[]>('/admin/users/cohorts')
      setCohorts(Array.isArray(res.data) ? res.data : [])
    } catch {
      setCohorts([])
    } finally {
      setCohortsLoaded(true)
    }
  }, [])

  useEffect(() => {
    fetchCohorts()
  }, [fetchCohorts])

  const cohortOptions = useMemo(() => {
    const set = new Set(cohorts)
    if (filters.cohort) set.add(filters.cohort)
    return Array.from(set).sort()
  }, [cohorts, filters.cohort])
  const addToast = useToastStore((s) => s.addToast)

  // El buscador es el único campo de texto libre de esta pantalla, y hasta
  // ahora disparaba una consulta por pulsación: escribir un correo son veinte
  // consultas, diecinueve de ellas descartadas por la siguiente. El resto de
  // filtros son desplegables y fechas, donde cada cambio es una intención
  // completa; esos no se retrasan.
  const qRetrasado = useValorRetrasado(filters.q)

  const {
    status: filtroEstado,
    consent_status: filtroConsentimiento,
    cohort: filtroGrupo,
    created_from: desde,
    created_to: hasta,
  } = filters

  // Dependencias campo a campo y NO el objeto `filters` entero. Con el
  // objeto, cada pulsación en el buscador le cambia la identidad y volvería a
  // disparar la consulta pese al retraso: se retrasaría el VALOR, no el
  // disparo. Es la trampa que midió la bitácora antes de arreglarlo allí.
  const construirParametros = useCallback(() => {
    const params: Record<string, string | number> = { page, page_size: pageSize }
    if (qRetrasado.trim()) params.q = qRetrasado.trim()
    if (filtroEstado !== 'todos') params.status = filtroEstado
    if (filtroConsentimiento !== 'todos') params.consent_status = filtroConsentimiento
    if (filtroGrupo.trim()) params.cohort = filtroGrupo.trim()
    if (desde) params.created_from = desde
    if (hasta) params.created_to = hasta
    return params
  }, [qRetrasado, filtroEstado, filtroConsentimiento, filtroGrupo, desde, hasta, page, pageSize])

  const {
    datos: data,
    cargando: loading,
    error: errorMsg,
    recargar: fetchUsers,
  } = useListadoAdmin<ListadoDeUsuarios>({
    ruta: '/admin/users',
    construirParametros,
    mensajeDeError: 'No se pudo cargar la lista de usuarios.',
  })

  const handleResetFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS)
    setPage(1)
  }, [])

  // -------------------- Multi-select helpers --------------------

  // Rows the current page actually exposes a checkbox for: solo estudiantes.
  // El revisor clínico queda fuera junto al admin — es personal de bienestar
  // de la universidad, y deshabilitarlo de paso en un lote se llevaría por
  // delante el único rol que puede ver quién hay detrás de una alerta.
  const selectableRows = useMemo(
    () => (data?.items ?? []).filter((u) => !isStaffRole(u.role)),
    [data],
  )

  const allSelectedInPage =
    selectableRows.length > 0 && selectableRows.every((u) => selectedIds.has(u.id))
  const someSelectedInPage = !allSelectedInPage && selectableRows.some((u) => selectedIds.has(u.id))

  function toggleRow(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleAllInPage() {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      const ids = selectableRows.map((u) => u.id)
      const allInside = ids.every((id) => next.has(id))
      if (allInside) {
        ids.forEach((id) => next.delete(id))
      } else {
        ids.forEach((id) => next.add(id))
      }
      return next
    })
  }

  function clearSelection() {
    setSelectedIds(new Set())
  }

  // -------------------- Bulk actions --------------------

  async function applyBulkCohort(cohort: string | null, cohortLabel: string) {
    if (selectedIds.size === 0 || bulkSubmitting) return
    setBulkSubmitting(true)
    try {
      const res = await apiClient.patch<{
        updated: number
        unchanged: number
        not_found: string[]
        skipped_admin: string[]
      }>('/admin/users/cohort/bulk', {
        user_ids: Array.from(selectedIds),
        cohort,
      })
      const r = res.data
      const summary: string[] = []
      if (r.updated > 0)
        summary.push(plural(r.updated, 'cuenta actualizada', 'cuentas actualizadas'))
      if (r.unchanged > 0)
        summary.push(plural(r.unchanged, 'ya tenía ese grupo', 'ya tenían ese grupo'))
      // `skipped_admin` es el nombre del campo en el backend, pero desde
      // que existe el revisor clínico ahí caben las dos clases de cuenta
      // de personal: el resumen habla de «personal» para no afirmar que
      // eran administradores cuando puede no serlo.
      if (r.skipped_admin.length > 0)
        summary.push(
          plural(
            r.skipped_admin.length,
            'cuenta de personal, que no se toca',
            'cuentas de personal, que no se tocan',
          ),
        )
      if (r.not_found.length > 0)
        summary.push(plural(r.not_found.length, 'cuenta ya no existe', 'cuentas ya no existen'))
      addToast({
        type: 'success',
        message: `Grupo «${cohortLabel}»: ${summary.join(' · ') || 'no cambió nada'}.`,
      })
      clearSelection()
      fetchUsers()
    } catch (err: unknown) {
      addToast({
        type: 'error',
        message: formatApiError(err, 'No se pudo asignar el grupo.'),
      })
    } finally {
      setBulkSubmitting(false)
    }
  }

  // Rows in the current page that match `selectedIds`. Passed to the
  // BulkActionModal so it can render an honest split preview without doing
  // its own fetch. NOTE: if the admin selects users across pages this only
  // shows the ones currently loaded. For the pilot scale (≤30 students,
  // page_size 20) this is acceptable; the backend still validates against
  // the real state of each user.
  const selectedRows: BulkActionUser[] = useMemo(() => {
    const items = data?.items ?? []
    return items.filter((u) => selectedIds.has(u.id))
  }, [data, selectedIds])

  function handleBulkActionApplied(res: {
    action: 'disable' | 'enable' | 'delete'
    applied: number
    skipped_admin: string[]
    skipped_already_state: string[]
    skipped_must_disable_first: string[]
    not_found: string[]
  }) {
    const parts: string[] = []
    const verbApplied =
      res.action === 'disable'
        ? (['cuenta deshabilitada', 'cuentas deshabilitadas'] as const)
        : res.action === 'enable'
          ? (['cuenta reactivada', 'cuentas reactivadas'] as const)
          : (['cuenta eliminada', 'cuentas eliminadas'] as const)
    if (res.applied > 0) parts.push(plural(res.applied, verbApplied[0], verbApplied[1]))
    if (res.skipped_already_state.length > 0)
      parts.push(plural(res.skipped_already_state.length, 'ya estaba así', 'ya estaban así'))
    if (res.skipped_must_disable_first.length > 0)
      parts.push(
        plural(
          res.skipped_must_disable_first.length,
          'sigue activa: hay que deshabilitarla antes de eliminarla',
          'siguen activas: hay que deshabilitarlas antes de eliminarlas',
        ),
      )
    // Mismo criterio que en `applyBulkCohort`: el campo se llama
    // `skipped_admin` pero recoge toda cuenta de personal protegida.
    if (res.skipped_admin.length > 0)
      parts.push(
        plural(
          res.skipped_admin.length,
          'cuenta de personal, que no se toca',
          'cuentas de personal, que no se tocan',
        ),
      )
    if (res.not_found.length > 0)
      parts.push(plural(res.not_found.length, 'cuenta ya no existe', 'cuentas ya no existen'))
    addToast({
      type: res.applied > 0 ? 'success' : 'warning',
      message: parts.join(' · ') || 'No cambió nada.',
    })
    clearSelection()
    fetchUsers()
  }

  function promptNewCohortAndApply() {
    // `MenuDeAcciones` ya devolvió el foco a «Asignar grupo» antes de llamar
    // aquí: al cerrar el `prompt`, el navegador lo devuelve a ese botón y no
    // al ítem del desplegable, que ya no existe.
    const raw = window.prompt(
      'Nombre del nuevo grupo (ej. piloto-fase2, control). Usa minúsculas y guiones.',
      '',
    )
    if (raw === null) return
    const cohort = raw.trim()
    if (!cohort) {
      addToast({
        type: 'warning',
        message: 'No escribiste ningún nombre, así que no se cambió nada.',
      })
      return
    }
    if (cohort.length > 64) {
      addToast({
        type: 'error',
        message: 'El nombre del grupo no puede pasar de 64 caracteres.',
      })
      return
    }
    applyBulkCohort(cohort, cohort)
  }

  function updateFilter<K extends keyof FiltersState>(key: K, value: FiltersState[K]) {
    setFilters((prev) => ({ ...prev, [key]: value }))
    setPage(1)
  }

  const columns: DataTableColumn<UserAdminListItem>[] = useMemo(
    () =>
      columnasDeUsuarios({
        selectedIds,
        allSelectedInPage,
        someSelectedInPage,
        toggleRow,
        toggleAllInPage,
        setDrawerUserId,
      }),
    // `enablingId` flips the spinner state on the "Activar" cell — re-bake
    // the columns when it changes so the disabled state stays in sync.
    // Re-bake the columns whenever the selection set changes. The checkbox
    // accessors capture `selectedIds` / `allSelectedInPage` /
    // `someSelectedInPage`; without them as deps the memoized columns
    // would keep rendering `checked={false}` against a stale closure even
    // when the bulk-action bar already saw the update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedIds, allSelectedInPage, someSelectedInPage],
  )

  const activeFilterCount =
    (filters.q.trim() ? 1 : 0) +
    (filters.status !== 'todos' ? 1 : 0) +
    (filters.consent_status !== 'todos' ? 1 : 0) +
    (filters.cohort.trim() ? 1 : 0) +
    (filters.created_from ? 1 : 0) +
    (filters.created_to ? 1 : 0)

  const total = data?.total ?? 0

  return (
    <PaginaDelPanel>
      {/* El recuadro «Total» se fue (cambio `repaso-del-panel`): repetía la
          línea de la paginación, «Mostrando 1 – 20 de 80 cuentas», y en el
          móvil empujaba los filtros media pantalla. */}
      <CabeceraDePagina
        antetitulo="Gestión administrativa"
        titulo="Usuarios"
        descripcion="Consulta y administra las cuentas registradas en Mabel IA: las de los estudiantes y las del personal con acceso al panel."
        acciones={
          <button type="button" onClick={() => setAltaAbierta(true)} className="boton-del-panel">
            <UserPlus size={14} aria-hidden="true" />
            Dar de alta a revisión clínica
          </button>
        }
      />

      {/* Filters */}
      <FiltrosDeUsuarios
        activeFilterCount={activeFilterCount}
        handleResetFilters={handleResetFilters}
        filters={filters}
        updateFilter={updateFilter}
        cohortsLoaded={cohortsLoaded}
        cohortOptions={cohortOptions}
      />

      {errorMsg && (
        <BannerDeError
          mensaje={errorMsg}
          onReintentar={fetchUsers}
          queSeReintenta="la lista de cuentas"
        />
      )}

      {/* Bulk action bar — sticky above the table when any row is selected.
          Surfaces "N seleccionados" + an "Asignar grupo ▾" dropdown with
          existing cohorts plus "Nuevo grupo…" and "Quitar grupo". Other
          bulk actions (disable/enable/delete) will plug into this same bar
          in the next task — keeping the bar in place now avoids a layout
          shift when those actions land. */}
      {selectedIds.size > 0 && (
        <BarraDeAccionesEnLote
          selectedCount={selectedIds.size}
          bulkSubmitting={bulkSubmitting}
          cohortOptions={cohortOptions}
          applyBulkCohort={applyBulkCohort}
          promptNewCohortAndApply={promptNewCohortAndApply}
          setBulkActionMode={setBulkActionMode}
          clearSelection={clearSelection}
        />
      )}

      {/* Table */}
      <DataTable<UserAdminListItem>
        columns={columns}
        rows={data?.items ?? []}
        loading={loading}
        // Con un error, la tabla calla: el banner de arriba ya lo explica y
        // ofrece reintentar. Sin esto se leía «Todavía no hay ninguna cuenta
        // registrada en Mabel IA» debajo del aviso rojo, y quien mira concluye
        // que la plataforma está vacía cuando lo cierto es que no se pudo
        // preguntar.
        error={!!errorMsg}
        titulo="Cuentas registradas en Mabel IA"
        // Por debajo, cada cuenta es una tarjeta con su correo de título y
        // todos sus datos: en el móvil solo se veían el código y el correo.
        anchoMinimoDeTabla={960}
        cabeceraDeTarjetas={
          selectableRows.length > 0 ? (
            <label
              className="inline-flex items-center"
              style={{
                gap: 8,
                minHeight: 32,
                fontSize: 'var(--text-sm)',
                color: 'var(--ink-700)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={allSelectedInPage}
                ref={(el) => {
                  if (el) el.indeterminate = someSelectedInPage
                }}
                onChange={toggleAllInPage}
                style={{ accentColor: 'var(--mabel-600)', width: 16, height: 16 }}
              />
              Seleccionar todos los estudiantes de la página
            </label>
          ) : undefined
        }
        rowKey={(row) => row.id}
        // UX: click sobre una fila de ESTUDIANTE abre el drawer lateral
        // con el detalle resumido del usuario. La selección multi-row
        // se hace exclusivamente con la columna de checkbox — separar
        // ambos comportamientos (selección vs navegación) evita el
        // doble-rol que antes tenía el click de fila y que confundía
        // a admins nuevos. El panel es la ficha completa: incluye la
        // cohorte y las acciones de ciclo de vida del usuario.
        //
        // Las filas de admin son no-clickeables: abrir el drawer para
        // un admin (a) escribe un audit_log `view_user` permanente
        // sobre otro admin (ruido sin valor de compliance), y (b)
        // muestra "Sin consentimiento" porque admins no tienen filas
        // en `consents` (cleanup 2026-05-23) — UX confusa y contradice
        // el principio "admins no participan del flujo de consent".
        //
        // El revisor clínico SÍ abre el panel, aunque también sea
        // personal: es el único sitio desde donde se le retira el rol,
        // y ninguna de las dos razones de arriba le aplica —llegó al
        // sistema como estudiante, así que tiene consentimiento, y la
        // fila `view_user` la justifica la consulta que el admin acaba
        // de hacer para decidir sobre su rol.
        onRowClick={(row) => {
          if (row.role === 'admin') return
          setDrawerUserId(row.id)
        }}
        emptyMessage={
          activeFilterCount > 0
            ? 'Ninguna cuenta coincide con los filtros. Revísalos arriba o pulsa «Limpiar filtros» para volver a ver todas.'
            : 'Todavía no hay ninguna cuenta registrada en Mabel IA.'
        }
      />

      {/* La línea de resultados dice el total. Sin datos —cargando, o tras un
          fallo— no se pinta: «de 0 cuentas» diría que no hay ninguna. */}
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
          unidad={total === 1 ? 'cuenta' : 'cuentas'}
        />
      )}

      {/* Ficha del usuario. La selección múltiple es exclusiva de la
          columna de checkbox; el click en el resto de la fila abre este
          panel. Cuando cambia algo desde dentro (cohorte, estado o una
          cuenta eliminada) refrescamos la tabla y las cohortes, porque
          ambas muestran datos que la acción acaba de mover. */}
      <UserDetailDrawer
        userId={drawerUserId}
        onClose={() => setDrawerUserId(null)}
        onUserChanged={() => {
          fetchUsers()
          fetchCohorts()
        }}
      />

      {/* Alta de revisión clínica. Al crearse la cuenta se recarga el listado
          y se abre su ficha (`?user=<id>`): es lo primero que querrá ver
          quien la dio de alta. */}
      <CreateReviewerModal
        open={altaAbierta}
        onClose={() => setAltaAbierta(false)}
        onCreated={(id) => {
          fetchUsers()
          setDrawerUserId(id)
        }}
      />

      {/* Bulk lifecycle action modal */}
      {bulkActionMode && (
        <BulkActionModal
          open={!!bulkActionMode}
          action={bulkActionMode}
          selected={selectedRows}
          onClose={() => setBulkActionMode(null)}
          onApplied={handleBulkActionApplied}
        />
      )}
    </PaginaDelPanel>
  )
}
