import type { UsuarioEnListado } from '../../../types/admin'

export type StatusFilter = 'todos' | 'active' | 'disabled'

export type ConsentFilter = 'todos' | 'ok' | 'no_consent' | 'revoked' | 'new_version_required'

// El tipo de la fila vive en `types/admin.ts`, copiado del backend una sola
// vez. La versión que había aquí declaraba `display_name` anulable cuando el
// backend lo emite NO anulable, y eso obligaba a comprobaciones que nunca se
// cumplen.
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
