import { useCallback, useMemo, useState } from 'react'
import DataTable, { DataTableColumn } from '../../components/admin/DataTable'
import FilterBar from '../../components/admin/FilterBar'
import Pagination from '../../components/admin/Pagination'
import ExportCsvButton from '../../components/admin/ExportCsvButton'
import InfoHint from '../../components/admin/InfoHint'
import BannerDeError from '../../components/admin/BannerDeError'
import RangoDeFechas from '../../components/admin/RangoDeFechas'
import Chip, { type ColorDeChip } from '../../components/admin/Chip'
import ChipDeRol from '../../components/admin/ChipDeRol'
import PaginaDelPanel, { CabeceraDePagina } from '../../components/admin/PaginaDelPanel'
import { useListadoAdmin, useValorRetrasado } from '../../hooks/useListadoAdmin'
import { fechaYHoraConSegundos } from '../../utils/formatoDeFechas'
import { useToastStore } from '../../stores/toastStore'

// ============================================================================
// Types
// ============================================================================

// Audit actions, grouped by the role of the actor that performs them.
// Source of truth: `backend/app/services/audit_service.py::ALLOWED_ACTIONS`.
type AdminAction =
  | 'login'
  | 'view_user'
  | 'disable_user'
  | 'enable_user'
  | 'update_cohort'
  | 'change_config'
  | 'review_report'
  | 'review_safety_event'
  | 'export_data'

type StudentAction =
  | 'user_register'
  | 'user_login'
  | 'user_delete'
  | 'consent_granted'
  | 'consent_revoked'
  | 'password_reset_requested'
  | 'password_reset_completed'
  // Acciones de control de datos (mig 012, 2026-05-23). Documentadas
  // en docs/DATA_RETENTION_POLICY.md. Las usa el data_control_router
  // para audit trail student-side de toggle history y soft/hard delete.
  | 'history_toggle_off'
  | 'history_toggle_on'
  | 'session_hidden'
  | 'session_deleted_hard'
  | 'user_messages_hard_delete'

// `grant_admin` la escribe el seed (`seed_admin`) como `system` al crear o
// ascender a un administrador: es la única huella de que alguien recibió la
// administración, que no se concede desde el panel (decisión 17c del PO).
type SystemAction = 'user_login_failed' | 'grant_admin'

// Rol clínico (mig 014). `view_student_identity` la escribe el revisor;
// conceder y retirar el rol las escribe el admin, pero las tres cuentan la
// misma historia —quién puede ver identidades y quién las vio— así que
// viven juntas.
type ClinicalAction =
  | 'view_student_identity'
  | 'grant_clinical_reviewer'
  | 'revoke_clinical_reviewer'

// Datos del estudio (fase 5).
type StudyAction = 'study_import'

type AuditAction = AdminAction | StudentAction | ClinicalAction | StudyAction | SystemAction
type ActionFilter = 'todos' | AuditAction
type RoleFilter = 'todos' | 'admin' | 'student' | 'clinical_reviewer' | 'system'

interface AuditLogItem {
  id: string
  actor_id: string | null
  actor_role: 'admin' | 'student' | 'clinical_reviewer' | 'system' | string
  actor_email_masked: string | null
  action: AuditAction | string
  target_type: string | null
  target_id: string | null
  // R-1 (2026-09-22): la fila tiene destino, pero no se enseña —la ficha de
  // un estudiante abierta por la revisión clínica—. `target_id` llega en null.
  target_hidden: boolean
  details: Record<string, unknown> | null
  ip: string | null
  created_at: string
}

interface AuditLogsResponse {
  items: AuditLogItem[]
  total: number
  page: number
  page_size: number
}

interface FiltersState {
  actor: string
  actor_role: RoleFilter
  action: ActionFilter
  from: string
  to: string
}

const DEFAULT_FILTERS: FiltersState = {
  actor: '',
  actor_role: 'todos',
  action: 'todos',
  from: '',
  to: '',
}

// ============================================================================
// Labels and styling
// ============================================================================

const ACTION_LABELS: Record<string, string> = {
  // Admin actions
  login: 'Inicio de sesión (admin)',
  view_user: 'Ver usuario',
  disable_user: 'Deshabilitar usuario',
  enable_user: 'Reactivar usuario',
  update_cohort: 'Asignar grupo',
  change_config: 'Cambio de config',
  review_report: 'Revisar reporte',
  review_safety_event: 'Revisar evento SOS',
  export_data: 'Exportar datos',
  // No la escribe el panel: la escribe el SQL que ejecuta el PO justo antes del
  // estudio (`backend/scripts/limpieza_de_datos_de_prueba.sql`), firmada por su
  // cuenta de administración.
  limpieza_de_datos_de_prueba: 'Limpió los datos de prueba',
  // Student-originated actions
  user_register: 'Registro de cuenta',
  // Sin sufijo de rol a propósito: desde la mig 014 esta acción la firman
  // tanto el estudiante como el revisor clínico, y quién fue lo dice el
  // chip de rol de la misma fila. Solo `login` sigue siendo de admin.
  user_login: 'Inicio de sesión',
  user_delete: 'Eliminación de cuenta',
  consent_granted: 'Consentimiento aceptado',
  consent_revoked: 'Consentimiento revocado',
  password_reset_requested: 'Solicitud reset contraseña',
  password_reset_completed: 'Reset contraseña completado',
  // Student — control de datos (mig 012, 2026-05-23)
  history_toggle_off: 'Desactivó historial',
  history_toggle_on: 'Reactivó historial',
  session_hidden: 'Ocultó conversación',
  session_deleted_hard: 'Eliminó conversación',
  user_messages_hard_delete: 'Eliminó todo el historial',
  // Rol clínico (mig 014)
  view_student_identity: 'Consultó identidad de estudiante',
  grant_clinical_reviewer: 'Concedió rol de revisión clínica',
  revoke_clinical_reviewer: 'Retiró rol de revisión clínica',
  // Datos del estudio (fase 5). Sin esta entrada la fila se pintaba con el
  // identificador crudo en inglés y la acción no aparecía en el desplegable,
  // así que no se podía filtrar por ella — justo lo que la fase 4 vino a
  // quitar. Cada vocabulario escrito a mano hay que recorrerlo entero al
  // añadir una acción nueva: tipo, etiqueta, color y opción del filtro.
  study_import: 'Importó datos del estudio',
  // System events
  user_login_failed: 'Login fallido',
  grant_admin: 'Concedió rol de administración',
}

// El color de cada acción. Es una CATEGORÍA, no un estado, así que va por
// `color` (ver `Chip`). Hasta el 2026-10-17 la bitácora tenía su propia base
// de píldora (`chipStyle`) con estos mismos colores escritos en crudo (⑬).
const COLOR_DE_LA_ACCION: Record<string, ColorDeChip> = {
  // Admin
  login: 'gris',
  view_user: 'azul',
  disable_user: 'rojo',
  enable_user: 'verde',
  update_cohort: 'azul',
  change_config: 'ambar',
  review_report: 'marca',
  review_safety_event: 'rojo',
  export_data: 'verde',
  // Student
  user_register: 'verde',
  user_login: 'gris',
  user_delete: 'rojo',
  consent_granted: 'verde',
  consent_revoked: 'ambar',
  password_reset_requested: 'azul',
  password_reset_completed: 'azul',
  // Student — control de datos (mig 012). Color warning para los
  // "ocultar/desactivar" y danger para los "eliminar".
  history_toggle_off: 'ambar',
  history_toggle_on: 'verde',
  session_hidden: 'ambar',
  session_deleted_hard: 'rojo',
  user_messages_hard_delete: 'rojo',
  // Rol clínico (mig 014). `view_student_identity` es el único chip
  // relleno de toda la tabla: es un acceso a datos de salud mental
  // identificados y tiene que saltar a la vista al recorrer la bitácora,
  // no confundirse con el resto de pasteles. Conceder el rol abre ese
  // acceso (warn, hecho a vigilar); retirarlo lo cierra y vuelve a la
  // línea base (neutro).
  view_student_identity: 'alerta',
  grant_clinical_reviewer: 'ambar',
  revoke_clinical_reviewer: 'gris',
  study_import: 'azul',
  // System
  user_login_failed: 'rojo',
  // Igual que conceder la revisión clínica: abre un acceso, así que es un
  // hecho a vigilar.
  grant_admin: 'ambar',
}

// ============================================================================
// Helpers
// ============================================================================

// Con segundos, y es la única pantalla que los lleva: aquí hay seis inicios
// de sesión dentro del mismo minuto y sin ellos no se pueden ordenar de un
// vistazo. Vive en `utils/formatoDeFechas` junto a las otras tres variantes.
const formatDateTime = fechaYHoraConSegundos

/**
 * El destino de una fila, como se pinta en el resumen y en el detalle.
 *
 * Desde el 2026-09-22 (R-1) el servidor no manda qué ficha abrió la revisión
 * clínica: D-29 le niega al administrador saber quién está en la cola de
 * crisis, y el destino de esa fila lo decía. Llega sin `target_id` y con
 * `target_hidden`. Sin esto se leería «user», sin más, que parece una fila
 * sin destino — y no lo es: lo tiene, pero no se enseña.
 */
function destino(row: AuditLogItem): string {
  if (!row.target_type) return ''
  if (row.target_hidden) return `${row.target_type}:oculto`
  return `${row.target_type}${row.target_id ? `:${row.target_id.slice(0, 8)}` : ''}`
}

function truncateDetails(row: AuditLogItem): string {
  const parts: string[] = []
  if (row.target_type) parts.push(destino(row))
  if (row.details && typeof row.details === 'object') {
    const keys = Object.keys(row.details)
    if (keys.length > 0) {
      const first = keys[0]
      const value = row.details[first]
      const valStr =
        typeof value === 'string'
          ? value
          : typeof value === 'number' || typeof value === 'boolean'
            ? String(value)
            : Array.isArray(value)
              ? `[${value.length}]`
              : typeof value === 'object' && value !== null
                ? '{...}'
                : ''
      parts.push(`${first}=${valStr}`)
      if (keys.length > 1) parts.push(`+${keys.length - 1}`)
    }
  }
  const out = parts.join(' · ')
  if (out.length > 80) return out.slice(0, 77) + '...'
  return out || '—'
}

function ActionChip({ action }: { action: string }) {
  return <Chip color={COLOR_DE_LA_ACCION[action] ?? 'gris'}>{ACTION_LABELS[action] ?? action}</Chip>
}

function ExpandedDetail({ row }: { row: AuditLogItem }) {
  const fullJson = useMemo(() => {
    const payload = {
      id: row.id,
      action: row.action,
      actor_id: row.actor_id,
      actor_role: row.actor_role,
      actor_email_masked: row.actor_email_masked,
      target_type: row.target_type,
      target_id: row.target_id,
      target_hidden: row.target_hidden,
      ip: row.ip,
      created_at: row.created_at,
      details: row.details ?? null,
    }
    try {
      return JSON.stringify(payload, null, 2)
    } catch {
      return '{}'
    }
  }, [row])

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-[12px]">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">Código</p>
          <p className="font-mono text-text-primary/80">{row.id.slice(0, 8)}</p>
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">Actor</p>
          <p className="font-mono text-text-primary/80">
            {row.actor_email_masked ?? row.actor_id?.slice(0, 8) ?? '— (sistema)'}
          </p>
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">Rol</p>
          <ChipDeRol rol={row.actor_role} />
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">Destino</p>
          <p className="font-mono text-text-primary/80">{destino(row) || '—'}</p>
        </div>
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-500">IP</p>
          <p className="font-mono text-text-primary/80">{row.ip ?? '—'}</p>
        </div>
      </div>

      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-text-primary/60 mb-2">
          Detalle completo (JSON)
        </p>
        {/* Una región que recibe el foco: con un detalle largo se desplaza de
            lado, y sin foco no se alcanzaba con el teclado. */}
        <pre
          role="region"
          aria-label="Detalle completo del registro"
          tabIndex={0}
          className="bg-white border border-gray-200 rounded-md px-3 py-2 text-xs font-mono leading-relaxed text-text-primary/80 overflow-x-auto whitespace-pre"
        >
          {fullJson}
        </pre>
      </div>

      <p className="text-[11px] text-ink-500 italic border-t border-gray-200 pt-2">
        Los registros de auditoría son append-only. No es posible editar ni eliminar entradas. La FK{' '}
        <code>actor_id ON DELETE SET NULL</code> preserva el log incluso si el usuario fue
        eliminado.
      </p>
    </div>
  )
}

// ============================================================================
// Page
// ============================================================================

export default function AuditLogs() {
  const addToast = useToastStore((s) => s.addToast)

  const [filters, setFilters] = useState<FiltersState>(DEFAULT_FILTERS)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  // El campo «Actor» es el único de texto libre, y sin esto disparaba una
  // petición por pulsación: escribir un correo de veinte caracteres son
  // veinte consultas a la bitácora, cada una descartada por la siguiente.
  // El resto de filtros son desplegables y fechas, donde cada cambio es una
  // intención completa: esos no se retrasan.
  //
  // El retraso vivía aquí escrito a mano y era el único del panel; ahora es
  // `useValorRetrasado`, y las otras tres pantallas que lo necesitaban ya lo
  // tienen.
  const actorDebounced = useValorRetrasado(filters.actor)

  const { actor_role: actorRole, action, from, to } = filters

  // Dependencias campo a campo, NO el objeto `filters` entero. Con el objeto,
  // cada pulsación en «Actor» le cambia la identidad y volvía a disparar la
  // petición pese al retraso: se retrasaba el VALOR, no el disparo. Medido:
  // 9 teclas producían 10 consultas.
  const construirParametros = useCallback(() => {
    const params: Record<string, string | number> = { page, page_size: pageSize }
    if (actorDebounced.trim()) params.actor_id = actorDebounced.trim()
    if (actorRole !== 'todos') params.actor_role = actorRole
    if (action !== 'todos') params.action = action
    if (from) params.from = from
    if (to) params.to = to
    return params
  }, [actorDebounced, actorRole, action, from, to, page, pageSize])

  const {
    datos: data,
    cargando: loading,
    error: errorMsg,
    recargar: fetchLogs,
  } = useListadoAdmin<AuditLogsResponse>({
    ruta: '/admin/logs',
    construirParametros,
    mensajeDeError: 'No se pudo cargar el registro de auditoría.',
  })

  const handleResetFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS)
    setPage(1)
  }, [])

  function updateFilter<K extends keyof FiltersState>(key: K, value: FiltersState[K]) {
    setFilters((prev) => ({ ...prev, [key]: value }))
    setPage(1)
  }

  const columns: DataTableColumn<AuditLogItem>[] = useMemo(
    () => [
      {
        key: 'created_at',
        header: 'Fecha / hora',
        sortable: true,
        sortValue: (row) => row.created_at,
        accessor: (row) => (
          // Sin partir: «09:40:33 p. / m.» se partía en dos líneas.
          <span className="text-sm text-text-primary/80 tabular-nums whitespace-nowrap">
            {formatDateTime(row.created_at)}
          </span>
        ),
        className: 'w-[180px]',
      },
      {
        key: 'actor',
        header: 'Actor',
        accessor: (row) => (
          <span className="font-mono text-[12px] text-text-primary/80 tracking-tight">
            {row.actor_email_masked ?? row.actor_id?.slice(0, 8) ?? '— (sistema)'}
          </span>
        ),
        className: 'w-[200px]',
      },
      {
        key: 'role',
        header: 'Rol',
        sortable: true,
        sortValue: (row) => row.actor_role,
        accessor: (row) => <ChipDeRol rol={row.actor_role} />,
        className: 'w-[110px]',
      },
      {
        key: 'action',
        header: 'Acción',
        sortable: true,
        sortValue: (row) => row.action,
        accessor: (row) => <ActionChip action={row.action} />,
        className: 'w-[200px]',
        // En una pantalla estrecha, cada registro es una tarjeta con su acción
        // de título: es lo que se busca al recorrer la bitácora.
        enTarjeta: 'titulo',
      },
      {
        key: 'detail',
        header: 'Detalle',
        accessor: (row) => (
          <span className="text-[12px] text-text-primary/70 font-mono">{truncateDetails(row)}</span>
        ),
      },
      {
        key: 'ip',
        header: 'IP',
        accessor: (row) => (
          <span className="font-mono text-[11px] text-text-primary/60">{row.ip ?? '—'}</span>
        ),
        className: 'w-[130px]',
      },
    ],
    [],
  )

  const activeFilterCount =
    (filters.actor.trim() ? 1 : 0) +
    (filters.actor_role !== 'todos' ? 1 : 0) +
    (filters.action !== 'todos' ? 1 : 0) +
    (filters.from ? 1 : 0) +
    (filters.to ? 1 : 0)

  const exportParams = useMemo<Record<string, string | number | undefined>>(() => {
    const p: Record<string, string | number | undefined> = {}
    if (filters.actor.trim()) p.actor_id = filters.actor.trim()
    if (filters.actor_role !== 'todos') p.actor_role = filters.actor_role
    if (filters.action !== 'todos') p.action = filters.action
    if (filters.from) p.from = filters.from
    if (filters.to) p.to = filters.to
    return p
  }, [filters])

  const total = data?.total ?? 0

  return (
    <PaginaDelPanel>
      <CabeceraDePagina
        antetitulo="Auditoría"
        titulo="Bitácora"
        junto={
          <InfoHint text="Deja constancia de quién hizo qué y cuándo. Aquí quedan las acciones de administración (gestionar cuentas, exportar datos), las del propio estudiante (registrarse, aceptar o revocar el consentimiento, cambiar su contraseña, eliminar su cuenta), las de revisión clínica (cada vez que alguien consulta la identidad de un estudiante) y las del sistema (intentos de acceso fallidos). No se puede editar ni borrar: solo se añade. Las conversaciones con Mabel y los eventos de seguridad NO están aquí, tienen su propia pantalla." />
        }
        descripcion="Quién hizo qué y cuándo. Solo se añade: nada de lo registrado aquí se puede modificar ni borrar."
        acciones={
          <ExportCsvButton
            url="/admin/logs/export.csv"
            params={exportParams}
            filename={`audit-logs-${new Date().toISOString().slice(0, 10)}.csv`}
            onError={(msg) => addToast({ type: 'error', message: msg })}
          />
        }
      />

      {/* Filters */}
      <FilterBar aplicados={activeFilterCount} onReset={handleResetFilters}>
        <div className="flex flex-col gap-1 min-w-[220px]">
          <label
            htmlFor="filter-actor"
            className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
          >
            Actor (email o ID)
          </label>
          <input
            id="filter-actor"
            type="text"
            value={filters.actor}
            onChange={(e) => updateFilter('actor', e.target.value)}
            placeholder="admin@umb o uuid"
            className="border border-gray-300 rounded-md px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
          />
        </div>

        <div className="flex flex-col gap-1 min-w-[150px]">
          <label
            htmlFor="filter-role"
            className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
          >
            Rol
          </label>
          <select
            id="filter-role"
            value={filters.actor_role}
            onChange={(e) => updateFilter('actor_role', e.target.value as RoleFilter)}
            className="border border-gray-300 rounded-md px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
          >
            <option value="todos">Todos</option>
            <option value="admin">Admin</option>
            <option value="student">Estudiante</option>
            <option value="clinical_reviewer">Revisión clínica</option>
            <option value="system">Sistema</option>
          </select>
        </div>

        <div className="flex flex-col gap-1 min-w-[210px]">
          <label
            htmlFor="filter-action"
            className="text-[10px] font-semibold uppercase tracking-wider text-text-primary/60"
          >
            Acción
          </label>
          <select
            id="filter-action"
            value={filters.action}
            onChange={(e) => updateFilter('action', e.target.value as ActionFilter)}
            className="border border-gray-300 rounded-md px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary"
          >
            <option value="todos">Todas</option>
            <optgroup label="Admin">
              <option value="login">{ACTION_LABELS.login}</option>
              <option value="view_user">{ACTION_LABELS.view_user}</option>
              <option value="disable_user">{ACTION_LABELS.disable_user}</option>
              <option value="enable_user">{ACTION_LABELS.enable_user}</option>
              <option value="update_cohort">{ACTION_LABELS.update_cohort}</option>
              <option value="change_config">{ACTION_LABELS.change_config}</option>
              <option value="review_report">{ACTION_LABELS.review_report}</option>
              <option value="review_safety_event">{ACTION_LABELS.review_safety_event}</option>
              <option value="export_data">{ACTION_LABELS.export_data}</option>
            </optgroup>
            <optgroup label="Estudiante">
              <option value="user_register">{ACTION_LABELS.user_register}</option>
              <option value="user_login">{ACTION_LABELS.user_login}</option>
              <option value="user_delete">{ACTION_LABELS.user_delete}</option>
              <option value="consent_granted">{ACTION_LABELS.consent_granted}</option>
              <option value="consent_revoked">{ACTION_LABELS.consent_revoked}</option>
              <option value="password_reset_requested">
                {ACTION_LABELS.password_reset_requested}
              </option>
              <option value="password_reset_completed">
                {ACTION_LABELS.password_reset_completed}
              </option>
            </optgroup>
            <optgroup label="Control de datos (estudiante)">
              <option value="history_toggle_off">{ACTION_LABELS.history_toggle_off}</option>
              <option value="history_toggle_on">{ACTION_LABELS.history_toggle_on}</option>
              <option value="session_hidden">{ACTION_LABELS.session_hidden}</option>
              <option value="session_deleted_hard">{ACTION_LABELS.session_deleted_hard}</option>
              <option value="user_messages_hard_delete">
                {ACTION_LABELS.user_messages_hard_delete}
              </option>
            </optgroup>
            <optgroup label="Revisión clínica">
              <option value="view_student_identity">{ACTION_LABELS.view_student_identity}</option>
              <option value="grant_clinical_reviewer">
                {ACTION_LABELS.grant_clinical_reviewer}
              </option>
              <option value="revoke_clinical_reviewer">
                {ACTION_LABELS.revoke_clinical_reviewer}
              </option>
            </optgroup>
            <optgroup label="Datos del estudio">
              <option value="study_import">{ACTION_LABELS.study_import}</option>
            </optgroup>
            <optgroup label="Sistema">
              <option value="user_login_failed">{ACTION_LABELS.user_login_failed}</option>
              <option value="grant_admin">{ACTION_LABELS.grant_admin}</option>
            </optgroup>
          </select>
        </div>

        <RangoDeFechas
          desde={filters.from}
          hasta={filters.to}
          onCambiar={(extremo, valor) => updateFilter(extremo === 'desde' ? 'from' : 'to', valor)}
        />
      </FilterBar>

      {errorMsg && (
        <BannerDeError
          mensaje={errorMsg}
          onReintentar={fetchLogs}
          queSeReintenta="el registro de auditoría"
        />
      )}

      {/* Table */}
      <DataTable<AuditLogItem>
        columns={columns}
        rows={data?.items ?? []}
        loading={loading}
        // Tras un fallo la tabla calla. En una bitácora esto importa más que
        // en ningún otro sitio: «No hay registros de auditoría todavía» bajo
        // un banner rojo se lee como que nadie ha hecho nada, cuando lo
        // cierto es que no se pudo consultar.
        error={!!errorMsg}
        titulo="Registro de auditoría: quién hizo qué y cuándo"
        // Por debajo, cada registro es una tarjeta: en el móvil la tabla se
        // desplazaba de lado y escondía la acción y el detalle.
        anchoMinimoDeTabla={900}
        rowKey={(row) => row.id}
        renderExpanded={(row) => <ExpandedDetail row={row} />}
        emptyMessage={
          activeFilterCount > 0
            ? 'No se encontraron registros con los filtros aplicados.'
            : 'No hay registros de auditoría todavía.'
        }
      />

      {/* Sin datos —cargando, o tras un fallo— no se pinta: «de 0 registros»
          diría que nadie ha hecho nada. */}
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
          unidad={total === 1 ? 'registro' : 'registros'}
        />
      )}
    </PaginaDelPanel>
  )
}
