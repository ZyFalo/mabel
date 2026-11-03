import type { EstadoDeConsentimiento, UsuarioEnListado } from '../../../api/tipos'

export type StatusFilter = 'todos' | 'active' | 'disabled'

export type ConsentFilter = 'todos' | EstadoDeConsentimiento

// El tipo de la fila es el del contrato (`api/tipos.ts`). Antes se copiaba a mano,
// y una copia declaraba `display_name` anulable cuando el backend lo emite NO
// anulable, lo que obligaba a comprobaciones que nunca se cumplen.
export type UserAdminListItem = UsuarioEnListado

export interface FiltersState {
  q: string
  status: StatusFilter
  consent_status: ConsentFilter
  cohort: string
  created_from: string
  created_to: string
}

export const DEFAULT_FILTERS: FiltersState = {
  q: '',
  status: 'todos',
  consent_status: 'todos',
  cohort: '',
  created_from: '',
  created_to: '',
}
