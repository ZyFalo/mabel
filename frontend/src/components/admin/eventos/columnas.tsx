import type { DataTableColumn } from '../DataTable'
import Chip from '../Chip'
import { DistintivoDeSeveridad } from '../Severidad'
import { nombreDelEstado, tonoDelEstado } from '../../../constants/estadosDeEventos'
import EventTypeChip from './EventTypeChip'
import { cuandoOcurrio, momentoDe } from './ayudas'
import type { SafetyEventAdminItem } from './tipos'

/**
 * Las columnas de la lista de eventos. `hayHoras` dice si la respuesta trae horas
 * (solo revisión clínica) o solo el día; la columna de la conversación es también
 * solo de revisión clínica.
 */
export function columnasDeEventos(
  hayHoras: boolean,
  isClinicalReviewer: boolean,
): DataTableColumn<SafetyEventAdminItem>[] {
  return (
    (
      [
        {
          key: 'created_at',
          // «Fecha» a secas para quien solo recibe el día: prometer una hora
          // que no va a salir sería peor que no nombrarla.
          header: hayHoras ? 'Fecha / hora' : 'Fecha',
          sortable: true,
          sortValue: (row) => momentoDe(row) ?? '',
          accessor: (row) => (
            <span
              style={{
                fontSize: 'var(--text-sm)',
                color: 'var(--ink-700)',
                fontVariantNumeric: 'tabular-nums',
                whiteSpace: 'nowrap',
              }}
            >
              {cuandoOcurrio(row)}
            </span>
          ),
          className: 'w-[180px]',
        },
        {
          key: 'event_type',
          header: 'Tipo evento',
          sortable: true,
          sortValue: (row) => row.event_type,
          accessor: (row) => <EventTypeChip eventType={row.event_type} />,
          className: 'w-[200px]',
          // En una pantalla estrecha, cada evento es una tarjeta con su tipo
          // de título y los demás datos debajo.
          enTarjeta: 'titulo',
        },
        {
          key: 'severity',
          header: 'Severidad',
          sortable: true,
          sortValue: (row) => row.severity ?? -1,
          accessor: (row) => <DistintivoDeSeveridad severidad={row.severity} />,
          className: 'w-[110px]',
        },
        {
          key: 'session',
          header: 'Sesión',
          accessor: (row) => (
            <span
              style={{
                fontFamily: 'ui-monospace, SFMono-Regular, monospace',
                fontSize: 'var(--text-xs)',
                color: 'var(--ink-600)',
                letterSpacing: '-0.01em',
              }}
            >
              {row.session_id_truncated ?? '—'}
            </span>
          ),
          className: 'w-[130px]',
        },
        {
          key: 'status',
          header: 'Estado',
          sortable: true,
          sortValue: (row) => row.status,
          accessor: (row) => (
            <Chip tono={tonoDelEstado(String(row.status))}>{nombreDelEstado(row.status)}</Chip>
          ),
          className: 'w-[130px]',
        },
      ] satisfies DataTableColumn<SafetyEventAdminItem>[]
    )
      // La columna de la conversación, solo para revisión clínica: al
      // administrador no le llega la de ningún evento (`eventos-sueltos`).
      .filter((columna) => columna.key !== 'session' || isClinicalReviewer)
  )
}
