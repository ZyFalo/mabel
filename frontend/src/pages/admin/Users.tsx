import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { UserPlus } from 'lucide-react'
import apiClient from '../../api/client'
import DataTable, { DataTableColumn } from '../../components/admin/DataTable'
import FilterBar from '../../components/admin/FilterBar'
import Pagination from '../../components/admin/Pagination'
import BannerDeError from '../../components/admin/BannerDeError'
import RangoDeFechas from '../../components/admin/RangoDeFechas'
import BulkActionModal, { type BulkActionUser } from '../../components/admin/BulkActionModal'
import UserDetailDrawer from '../../components/admin/UserDetailDrawer'
import CreateReviewerModal from '../../components/admin/CreateReviewerModal'
import { formatRole, isStaffRole } from '../../constants/roles'
import { CONSENT_STATUS_LABEL, formatConsentStatus } from '../../components/admin/consentLabels'
import { useToastStore } from '../../stores/toastStore'
import { formatApiError } from '../../utils/apiError'
import { plural } from '../../utils/plural'
import { useListadoAdmin, useValorRetrasado } from '../../hooks/useListadoAdmin'
import { fechaYHora, soloFecha } from '../../utils/formatoDeFechas'
import type { ListadoDeUsuarios, UsuarioEnListado } from '../../types/admin'

type StatusFilter = 'todos' | 'active' | 'disabled'
type ConsentFilter = 'todos' | 'ok' | 'no_consent' | 'revoked' | 'new_version_required'

// El tipo de la fila vive en `types/admin.ts`, copiado del backend una sola
// vez. La versión que había aquí declaraba `display_name` anulable cuando el
// backend lo emite NO anulable, y eso obligaba a comprobaciones que nunca se
// cumplen.
type UserAdminListItem = UsuarioEnListado

interface FiltersState {
  q: string
  status: StatusFilter
  consent_status: ConsentFilter
  cohort: string
  created_from: string
  created_to: string
}

const DEFAULT_FILTERS: FiltersState = {
  q: '',
  status: 'todos',
  consent_status: 'todos',
  cohort: '',
  created_from: '',
  created_to: '',
}

const CONSENT_CHIP_STYLES: Record<string, React.CSSProperties> = {
  ok: {
    background: 'var(--success-50)',
    color: 'var(--success-700)',
    borderColor: 'var(--success-200)',
  },
  no_consent: {
    background: 'var(--ink-100)',
    color: 'var(--ink-600)',
    borderColor: 'var(--ink-200)',
  },
  revoked: {
    background: 'var(--danger-50)',
    color: 'var(--danger-700)',
    borderColor: 'var(--danger-200)',
  },
  new_version_required: {
    background: 'var(--warn-50)',
    color: 'var(--warn-700)',
    borderColor: 'var(--warn-200)',
  },
}

/**
 * Distintivo de rol. Solo se dibuja en las cuentas que NO son de estudiante:
 * el listado es de estudiantes y marcar cada fila con «Estudiante» sería
 * ruido, mientras que una cuenta de personal que pasa por estudiante es
 * justo lo que no puede ocurrir — hasta ahora el revisor clínico aparecía
 * como una fila más.
 */
const ROLE_CHIP_STYLES: Record<string, React.CSSProperties> = {
  clinical_reviewer: {
    background: 'var(--warn-50)',
    color: 'var(--warn-700)',
    borderColor: 'var(--warn-200)',
  },
  admin: {
    background: 'var(--ink-100)',
    color: 'var(--ink-700)',
    borderColor: 'var(--ink-200)',
  },
}

function RoleChip({ role }: { role: string }) {
  const style = ROLE_CHIP_STYLES[role] ?? {
    background: 'var(--ink-100)',
    color: 'var(--ink-600)',
    borderColor: 'var(--ink-200)',
  }
  return (
    <span
      className="inline-flex items-center self-start"
      style={{
        padding: '1px 7px',
        borderRadius: 9999,
        fontSize: 10,
        fontWeight: 700,
        textTransform: 'uppercase',
        letterSpacing: '0.08em',
        border: '1px solid',
        whiteSpace: 'nowrap',
        ...style,
      }}
    >
      {formatRole(role)}
    </span>
  )
}

// Los formateadores viven en `utils/formatoDeFechas`: había once copias de
// esto repartidas por el panel, y ya habían empezado a divergir.
const formatDate = soloFecha
const formatDateTime = fechaYHora

function truncateId(id: string): string {
  return id ? id.slice(0, 8) : '—'
}

function ConsentChip({ status }: { status: string }) {
  const label = formatConsentStatus(status)
  const style = CONSENT_CHIP_STYLES[status] ?? {
    background: 'var(--ink-100)',
    color: 'var(--ink-600)',
    borderColor: 'var(--ink-200)',
  }
  return (
    <span
      className="inline-flex items-center"
      style={{
        padding: '2px 9px',
        borderRadius: 9999,
        fontSize: 11,
        fontWeight: 600,
        border: '1px solid',
        letterSpacing: '0.02em',
        whiteSpace: 'nowrap',
        ...style,
      }}
    >
      {label}
    </span>
  )
}

function StatusBadge({ disabled }: { disabled: boolean }) {
  if (disabled) {
    return (
      <span
        className="inline-flex items-center"
        style={{
          gap: 6,
          fontSize: 11.5,
          color: 'var(--ink-500)',
        }}
      >
        <span
          aria-hidden
          style={{
            width: 7,
            height: 7,
            borderRadius: '50%',
            background: 'var(--ink-300)',
            display: 'inline-block',
          }}
        />
        Deshabilitada
      </span>
    )
  }
  return (
    <span
      className="inline-flex items-center"
      style={{
        gap: 6,
        fontSize: 11.5,
        color: 'var(--success-700)',
        fontWeight: 600,
      }}
    >
      <span
        aria-hidden
        style={{
          width: 7,
          height: 7,
          borderRadius: '50%',
          background: 'var(--success-600)',
          display: 'inline-block',
        }}
      />
      Activa
    </span>
  )
}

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
  // Cohort dropdown open state for the action bar.
  const [cohortMenuOpen, setCohortMenuOpen] = useState(false)
  const [bulkSubmitting, setBulkSubmitting] = useState(false)
  // Action picker (disable/enable/delete) for the bulk bar.
  const [actionMenuOpen, setActionMenuOpen] = useState(false)

  // Los dos desplegables de la barra de selección («Asignar grupo» y
  // «Acciones») siguen el patrón «disclosure» de WAI: un botón con
  // `aria-expanded` que muestra botones normales, que se recorren con Tab.
  //
  // Hasta el 2026-09-22 declaraban `role="menu"` y `menuitem`, que le
  // prometen al lector de pantalla navegación con flechas, y no había
  // ninguna: quien probaba las flechas no llegaba a nada. Tampoco se cerraban
  // al pulsar fuera, y podían quedar los dos abiertos, uno encima del otro.
  // Ahora Escape cierra y devuelve el foco al botón; pulsar fuera, cierra.
  const idPanelGrupo = useId()
  const idPanelAcciones = useId()
  const botonGrupoRef = useRef<HTMLButtonElement>(null)
  const panelGrupoRef = useRef<HTMLDivElement>(null)
  const botonAccionesRef = useRef<HTMLButtonElement>(null)
  const panelAccionesRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!cohortMenuOpen && !actionMenuOpen) return
    const cerrar = (devolverFoco: boolean) => {
      const boton = cohortMenuOpen ? botonGrupoRef.current : botonAccionesRef.current
      setCohortMenuOpen(false)
      setActionMenuOpen(false)
      if (devolverFoco) boton?.focus()
    }
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cerrar(true)
    }
    const alPulsar = (e: MouseEvent) => {
      const dentro = [botonGrupoRef, panelGrupoRef, botonAccionesRef, panelAccionesRef].some((r) =>
        r.current?.contains(e.target as Node),
      )
      if (!dentro) cerrar(false)
    }
    window.addEventListener('keydown', alTeclear)
    window.addEventListener('mousedown', alPulsar)
    return () => {
      window.removeEventListener('keydown', alTeclear)
      window.removeEventListener('mousedown', alPulsar)
    }
  }, [cohortMenuOpen, actionMenuOpen])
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
    setCohortMenuOpen(false)
  }

  // -------------------- Bulk actions --------------------

  async function applyBulkCohort(cohort: string | null, cohortLabel: string) {
    if (selectedIds.size === 0 || bulkSubmitting) return
    setBulkSubmitting(true)
    // El botón pulsado desaparece con el desplegable: el foco, a su botón.
    botonGrupoRef.current?.focus()
    setCohortMenuOpen(false)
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
    // Antes del `prompt`: al cerrarlo, el navegador devuelve el foco a donde
    // estaba, y el ítem del desplegable ya no existe.
    botonGrupoRef.current?.focus()
    setCohortMenuOpen(false)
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
    () => [
      {
        key: '_select',
        header: (
          // Header checkbox: "select all in current page". Three states:
          // unchecked (none selected), indeterminate (some), checked (all).
          // Las cuentas de personal quedan fuera de «todos» en silencio —
          // nunca son seleccionables, así que la cuenta solo refleja a los
          // estudiantes de la página.
          <input
            type="checkbox"
            aria-label="Seleccionar todos los estudiantes en la página"
            checked={allSelectedInPage}
            ref={(el) => {
              if (el) el.indeterminate = someSelectedInPage
            }}
            onChange={(e) => {
              e.stopPropagation()
              toggleAllInPage()
            }}
            onClick={(e) => e.stopPropagation()}
            className="cursor-pointer"
            style={{ accentColor: 'var(--mabel-600)' }}
          />
        ) as unknown as string,
        accessor: (row) => {
          if (isStaffRole(row.role)) {
            return (
              <span
                aria-hidden
                className="inline-block w-3.5 h-3.5"
                title={`Las cuentas de ${formatRole(row.role).toLowerCase()} no se pueden seleccionar`}
              />
            )
          }
          const checked = selectedIds.has(row.id)
          return (
            <input
              type="checkbox"
              aria-label={`Seleccionar ${row.email_masked}`}
              checked={checked}
              onChange={(e) => {
                e.stopPropagation()
                toggleRow(row.id)
              }}
              onClick={(e) => e.stopPropagation()}
              className="cursor-pointer"
              style={{ accentColor: 'var(--mabel-600)' }}
            />
          )
        },
        className: 'w-[36px]',
      },
      {
        key: 'id',
        header: 'ID',
        sortable: true,
        sortValue: (row) => row.id,
        accessor: (row) => (
          <span className="font-mono text-[11px] text-text-primary/70 tracking-tight">
            {truncateId(row.id)}
          </span>
        ),
        className: 'w-[110px]',
      },
      {
        key: 'email',
        header: 'Email',
        sortable: true,
        sortValue: (row) => row.email_masked,
        accessor: (row) => (
          <div className="flex flex-col gap-0.5 min-w-0">
            {row.role === 'admin' ? (
              <span className="text-sm text-text-primary truncate">{row.email_masked}</span>
            ) : (
              // La fila entera abre la ficha con el ratón, pero una fila no
              // recibe el foco: sin este botón, quien usa teclado no tenía
              // NINGUNA forma de abrir la ficha de un estudiante (WCAG 2.1.1,
              // nivel A). `stopPropagation` evita que el clic la abra dos veces.
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  setDrawerUserId(row.id)
                }}
                className="text-sm text-text-primary truncate text-left hover:underline"
              >
                {row.email_masked}
                <span className="sr-only"> — abrir la ficha</span>
              </button>
            )}
            {row.display_name && (
              <span className="text-[11px] text-ink-500 truncate">{row.display_name}</span>
            )}
            {row.role !== 'student' && <RoleChip role={row.role} />}
          </div>
        ),
      },
      {
        key: 'cohort',
        header: 'Grupo',
        sortable: true,
        sortValue: (row) => row.cohort ?? '',
        accessor: (row) =>
          row.cohort ? (
            <span
              className="inline-flex items-center"
              style={{
                padding: '2px 8px',
                borderRadius: 6,
                background: 'var(--ink-100)',
                color: 'var(--ink-700)',
                border: '1px solid var(--ink-200)',
                fontSize: 11,
                fontWeight: 600,
                fontFamily: 'ui-monospace, SFMono-Regular, monospace',
                letterSpacing: '-0.01em',
              }}
            >
              {row.cohort}
            </span>
          ) : (
            <span style={{ fontSize: 11, color: 'var(--ink-300)' }}>—</span>
          ),
        className: 'w-[140px]',
      },
      {
        key: 'created_at',
        header: 'Fecha registro',
        sortable: true,
        sortValue: (row) => row.created_at,
        accessor: (row) => (
          <span className="text-sm text-text-primary/80 tabular-nums">
            {formatDate(row.created_at)}
          </span>
        ),
        className: 'w-[140px]',
      },
      {
        key: 'last_session',
        header: 'Último acceso',
        sortable: true,
        sortValue: (row) => row.last_session_at ?? '',
        accessor: (row) => (
          <span className="text-sm text-text-primary/80 tabular-nums">
            {formatDateTime(row.last_session_at)}
          </span>
        ),
        className: 'w-[170px]',
      },
      {
        key: 'consent',
        header: 'Consentimiento',
        sortable: true,
        sortValue: (row) => row.consent_status,
        accessor: (row) => <ConsentChip status={row.consent_status} />,
        className: 'w-[180px]',
      },
      {
        key: 'sessions',
        header: 'Sesiones',
        sortable: true,
        sortValue: (row) => row.total_sessions,
        accessor: (row) => (
          <span className="text-sm font-medium text-text-primary tabular-nums">
            {row.total_sessions}
          </span>
        ),
        className: 'w-[90px] text-right',
      },
      {
        key: 'status',
        header: 'Estado',
        sortable: true,
        sortValue: (row) => (row.disabled_at ? 1 : 0),
        accessor: (row) => <StatusBadge disabled={!!row.disabled_at} />,
        className: 'w-[110px]',
      },
      // NOTE: the per-row "Acciones" column (Activar / Deshabilitar
      // pills) was removed as part of refactor A1. All lifecycle
      // actions (enable, disable, delete) now flow through the
      // sticky bulk-action bar that appears when one or more rows
      // are selected via the checkbox column. That eliminates the
      // duplicate path that confused admins (per-row pill vs bulk
      // dropdown both doing the same thing) and frees ~120px of
      // horizontal space for higher-value columns.
    ],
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
    <div
      className="fade-in"
      style={{
        padding: 32,
        maxWidth: 1440,
        margin: '0 auto',
        fontFamily: 'var(--font-sans)',
      }}
    >
      {/* Header */}
      <header
        className="flex items-end justify-between flex-wrap"
        style={{ gap: 16, marginBottom: 24 }}
      >
        <div>
          <p
            style={{
              fontSize: 10.5,
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.18em',
              color: 'var(--mabel-700)',
              opacity: 0.85,
              margin: 0,
            }}
          >
            Gestión administrativa
          </p>
          <h1
            style={{
              fontSize: 28,
              fontWeight: 800,
              color: 'var(--ink-900)',
              marginTop: 6,
              marginBottom: 0,
              letterSpacing: '-0.02em',
              lineHeight: 1.15,
            }}
          >
            Usuarios
          </h1>
          <p
            style={{
              fontSize: 13.5,
              color: 'var(--ink-500)',
              marginTop: 6,
              marginBottom: 0,
            }}
          >
            Consulta y administra las cuentas registradas en Mabel IA: las de los estudiantes y las
            del personal con acceso al panel.
          </p>
        </div>
        {/* El botón y el recuadro «Total» viajan juntos y se parten en dos
            líneas en pantallas estrechas, sin sacar nada de la cabecera. */}
        <div className="flex items-center flex-wrap" style={{ gap: 12 }}>
          <button
            type="button"
            onClick={() => setAltaAbierta(true)}
            className="inline-flex items-center"
            style={{
              gap: 6,
              padding: '8px 14px',
              borderRadius: 9999,
              fontSize: 12.5,
              fontWeight: 600,
              background: 'var(--white)',
              border: '1px solid var(--ink-200)',
              color: 'var(--ink-700)',
              cursor: 'pointer',
              transition:
                'background var(--dur-fast) var(--ease-out), color var(--dur-fast) var(--ease-out), border-color var(--dur-fast) var(--ease-out)',
            }}
            onMouseEnter={(e) => {
              ;(e.currentTarget as HTMLElement).style.background = 'var(--ink-50)'
              ;(e.currentTarget as HTMLElement).style.color = 'var(--mabel-700)'
              ;(e.currentTarget as HTMLElement).style.borderColor = 'var(--mabel-200)'
            }}
            onMouseLeave={(e) => {
              ;(e.currentTarget as HTMLElement).style.background = 'var(--white)'
              ;(e.currentTarget as HTMLElement).style.color = 'var(--ink-700)'
              ;(e.currentTarget as HTMLElement).style.borderColor = 'var(--ink-200)'
            }}
          >
            <UserPlus size={14} aria-hidden="true" />
            Dar de alta a revisión clínica
          </button>
          <div
            style={{
              background: 'var(--white)',
              border: '1px solid var(--ink-200)',
              borderRadius: 'var(--r-lg)',
              padding: '10px 18px',
              textAlign: 'right',
            }}
          >
            <p
              style={{
                fontSize: 10,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.14em',
                color: 'var(--ink-500)',
                margin: 0,
              }}
            >
              Total
            </p>
            <p
              style={{
                fontSize: 22,
                fontWeight: 800,
                color: 'var(--ink-900)',
                fontVariantNumeric: 'tabular-nums',
                margin: 0,
                marginTop: 2,
                letterSpacing: '-0.02em',
              }}
            >
              {/* Si la carga falló, `data` es null y `total` vale 0: el
                  recuadro anunciaba «0» —o sea, «esta universidad no tiene ni
                  un usuario registrado»— cuando lo cierto es que no se pudo
                  preguntar. Un guion dice que no hay dato; un cero dice que se
                  midió y dio cero. */}
              {loading ? '…' : data ? total.toLocaleString('es-CO') : '—'}
            </p>
          </div>
        </div>
      </header>

      {/* Filters */}
      <FilterBar
        title={
          activeFilterCount > 0
            ? `Filtros (${activeFilterCount} ${activeFilterCount === 1 ? 'activo' : 'activos'})`
            : 'Filtros'
        }
        onReset={activeFilterCount > 0 ? handleResetFilters : undefined}
      >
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
              {selectedIds.size} seleccionado{selectedIds.size === 1 ? '' : 's'}
            </span>
            <span
              style={{
                fontSize: 10,
                color: 'var(--ink-500)',
                lineHeight: 1.3,
              }}
            >
              Marca la casilla de cada fila para incluirla en la acción. Pulsa el correo —o
              cualquier otra parte de la fila— para abrir su ficha en el panel lateral.
            </span>
          </div>

          {/* Desplegable de grupo (columna `cohort`) */}
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              ref={botonGrupoRef}
              onClick={() => {
                setActionMenuOpen(false)
                setCohortMenuOpen((v) => !v)
              }}
              disabled={bulkSubmitting}
              aria-expanded={cohortMenuOpen}
              aria-controls={idPanelGrupo}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-white border border-gray-300 text-text-primary hover:bg-gray-50 disabled:opacity-60"
            >
              {bulkSubmitting ? 'Aplicando…' : 'Asignar grupo'}
              <span aria-hidden style={{ fontSize: 10, marginLeft: 2 }}>
                ▾
              </span>
            </button>
            {cohortMenuOpen && (
              <div
                id={idPanelGrupo}
                ref={panelGrupoRef}
                style={{
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  marginTop: 4,
                  background: 'var(--white)',
                  border: '1px solid var(--ink-200)',
                  borderRadius: 'var(--r-md)',
                  boxShadow:
                    '0 8px 24px -6px rgba(26, 17, 16, 0.18), 0 4px 8px -2px rgba(26, 17, 16, 0.10)',
                  minWidth: 200,
                  padding: '6px 0',
                  zIndex: 20,
                }}
              >
                {cohortOptions.length === 0 && (
                  <div
                    style={{
                      padding: '6px 12px',
                      fontSize: 11,
                      color: 'var(--ink-500)',
                      fontStyle: 'italic',
                    }}
                  >
                    Aún no hay grupos creados.
                  </div>
                )}
                {cohortOptions.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => applyBulkCohort(c, c)}
                    style={{
                      display: 'block',
                      width: '100%',
                      textAlign: 'left',
                      padding: '6px 12px',
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      fontSize: 12,
                      color: 'var(--ink-900)',
                      fontFamily: 'var(--font-mono, monospace)',
                    }}
                    onMouseEnter={(e) =>
                      ((e.currentTarget as HTMLElement).style.background = 'var(--ink-50)')
                    }
                    onMouseLeave={(e) =>
                      ((e.currentTarget as HTMLElement).style.background = 'transparent')
                    }
                  >
                    {c}
                  </button>
                ))}
                <div
                  style={{
                    borderTop: '1px solid var(--ink-100)',
                    margin: '6px 0',
                  }}
                />
                <button
                  type="button"
                  onClick={promptNewCohortAndApply}
                  style={{
                    display: 'block',
                    width: '100%',
                    textAlign: 'left',
                    padding: '6px 12px',
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 12,
                    color: 'var(--mabel-700)',
                    fontWeight: 600,
                  }}
                  onMouseEnter={(e) =>
                    ((e.currentTarget as HTMLElement).style.background = 'var(--mabel-50)')
                  }
                  onMouseLeave={(e) =>
                    ((e.currentTarget as HTMLElement).style.background = 'transparent')
                  }
                >
                  + Nuevo grupo…
                </button>
                <button
                  type="button"
                  onClick={() => applyBulkCohort(null, 'sin grupo')}
                  style={{
                    display: 'block',
                    width: '100%',
                    textAlign: 'left',
                    padding: '6px 12px',
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 12,
                    color: 'var(--danger-700)',
                  }}
                  onMouseEnter={(e) =>
                    ((e.currentTarget as HTMLElement).style.background = 'var(--danger-50)')
                  }
                  onMouseLeave={(e) =>
                    ((e.currentTarget as HTMLElement).style.background = 'transparent')
                  }
                >
                  Quitar grupo
                </button>
              </div>
            )}
          </div>

          {/* Lifecycle actions dropdown (disable / enable / delete) */}
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              ref={botonAccionesRef}
              onClick={() => {
                setCohortMenuOpen(false)
                setActionMenuOpen((v) => !v)
              }}
              disabled={bulkSubmitting}
              aria-expanded={actionMenuOpen}
              aria-controls={idPanelAcciones}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-white border border-gray-300 text-text-primary hover:bg-gray-50 disabled:opacity-60"
            >
              Acciones
              <span aria-hidden style={{ fontSize: 10, marginLeft: 2 }}>
                ▾
              </span>
            </button>
            {actionMenuOpen && (
              <div
                id={idPanelAcciones}
                ref={panelAccionesRef}
                style={{
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  marginTop: 4,
                  background: 'var(--white)',
                  border: '1px solid var(--ink-200)',
                  borderRadius: 'var(--r-md)',
                  boxShadow:
                    '0 8px 24px -6px rgba(26, 17, 16, 0.18), 0 4px 8px -2px rgba(26, 17, 16, 0.10)',
                  minWidth: 220,
                  padding: '6px 0',
                  zIndex: 20,
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    // Antes de cerrar: el botón pulsado desaparece con el
                    // desplegable, y el diálogo que se abre apuntaría al
                    // <body> como origen del foco.
                    botonAccionesRef.current?.focus()
                    setActionMenuOpen(false)
                    setBulkActionMode('disable')
                  }}
                  style={{
                    display: 'block',
                    width: '100%',
                    textAlign: 'left',
                    padding: '8px 14px',
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 12.5,
                    color: 'var(--danger-700)',
                    fontWeight: 500,
                  }}
                  onMouseEnter={(e) =>
                    ((e.currentTarget as HTMLElement).style.background = 'var(--danger-50)')
                  }
                  onMouseLeave={(e) =>
                    ((e.currentTarget as HTMLElement).style.background = 'transparent')
                  }
                >
                  Deshabilitar seleccionados…
                </button>
                <button
                  type="button"
                  onClick={() => {
                    // Antes de cerrar: el botón pulsado desaparece con el
                    // desplegable, y el diálogo que se abre apuntaría al
                    // <body> como origen del foco.
                    botonAccionesRef.current?.focus()
                    setActionMenuOpen(false)
                    setBulkActionMode('enable')
                  }}
                  style={{
                    display: 'block',
                    width: '100%',
                    textAlign: 'left',
                    padding: '8px 14px',
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 12.5,
                    color: 'var(--success-700)',
                    fontWeight: 500,
                  }}
                  onMouseEnter={(e) =>
                    ((e.currentTarget as HTMLElement).style.background = 'var(--success-50)')
                  }
                  onMouseLeave={(e) =>
                    ((e.currentTarget as HTMLElement).style.background = 'transparent')
                  }
                >
                  Reactivar seleccionados
                </button>
                <div
                  style={{
                    borderTop: '1px solid var(--ink-100)',
                    margin: '6px 0',
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    // Antes de cerrar: el botón pulsado desaparece con el
                    // desplegable, y el diálogo que se abre apuntaría al
                    // <body> como origen del foco.
                    botonAccionesRef.current?.focus()
                    setActionMenuOpen(false)
                    setBulkActionMode('delete')
                  }}
                  style={{
                    display: 'block',
                    width: '100%',
                    textAlign: 'left',
                    padding: '8px 14px',
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 12.5,
                    color: 'var(--danger-700)',
                    fontWeight: 600,
                  }}
                  onMouseEnter={(e) =>
                    ((e.currentTarget as HTMLElement).style.background = 'var(--danger-50)')
                  }
                  onMouseLeave={(e) =>
                    ((e.currentTarget as HTMLElement).style.background = 'transparent')
                  }
                >
                  Eliminar permanentemente…
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={clearSelection}
            disabled={bulkSubmitting}
            className="ml-auto inline-flex items-center px-3 py-1.5 rounded-md text-xs font-medium text-text-primary/70 hover:text-text-primary hover:bg-white/70 disabled:opacity-60"
          >
            Limpiar selección
          </button>
        </div>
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

      {/* Pagination */}
      <Pagination
        page={data?.page ?? page}
        pageSize={data?.page_size ?? pageSize}
        total={total}
        onPageChange={(p) => setPage(p)}
        onPageSizeChange={(size) => {
          setPageSize(size)
          setPage(1)
        }}
      />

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
    </div>
  )
}
