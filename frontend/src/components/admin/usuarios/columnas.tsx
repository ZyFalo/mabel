import { fechaYHora, soloFecha } from '../../../utils/formatoDeFechas'
import { DataTableColumn } from '../DataTable'
import ChipDeRol from '../ChipDeRol'
import { formatRole, isStaffRole } from '../../../constants/roles'
import { UserAdminListItem } from './tipos'
import ConsentChip from './ConsentChip'
import StatusBadge from './StatusBadge'
import { truncateId } from './truncateId'

// Los formateadores viven en `utils/formatoDeFechas`: había once copias de
// esto repartidas por el panel, y ya habían empezado a divergir.
const formatDate = soloFecha
const formatDateTime = fechaYHora

/**
 * Las columnas del listado de cuentas. Las casillas de selección capturan el
 * estado de la selección: la página vuelve a calcular las columnas cuando cambia
 * (`useMemo`), y por eso se lo pasa entero.
 */
export function columnasDeUsuarios({
  selectedIds,
  allSelectedInPage,
  someSelectedInPage,
  toggleRow,
  toggleAllInPage,
  setDrawerUserId,
}: {
  selectedIds: Set<string>
  allSelectedInPage: boolean
  someSelectedInPage: boolean
  toggleRow: (id: string) => void
  toggleAllInPage: () => void
  setDrawerUserId: (id: string | null) => void
}): DataTableColumn<UserAdminListItem>[] {
  return [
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
          style={{ accentColor: 'var(--mabel-600)', width: 16, height: 16 }}
        />
      ) as unknown as string,
      enTarjeta: 'seleccion',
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
            style={{ accentColor: 'var(--mabel-600)', width: 16, height: 16 }}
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
      // En la tarjeta no: el código está en la ficha, y en el móvil cada
      // línea cuenta.
      enTarjeta: 'oculta',
    },
    {
      key: 'email',
      header: 'Email',
      sortable: true,
      sortValue: (row) => row.email_masked,
      enTarjeta: 'titulo',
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
          {/* El rol, del mismo color en todo el panel (`ChipDeRol`): aquí
                administración era gris y en la Bitácora, rojo. Solo en el
                personal: marcar cada fila con «Estudiante» sería ruido. */}
          {row.role !== 'student' && (
            <span className="self-start">
              <ChipDeRol rol={row.role} />
            </span>
          )}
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
        <span className="text-sm text-text-primary/80 tabular-nums whitespace-nowrap">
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
        // Sin partir (DEF-15): «p. m.» se quedaba sola en otra línea.
        <span className="text-sm text-text-primary/80 tabular-nums whitespace-nowrap">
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
  ]
}
