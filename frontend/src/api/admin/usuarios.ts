/**
 * Las cuentas, desde el panel (`/admin/users`).
 *
 * El listado paginado va por `listados.ts`; aquí, la ficha de una cuenta y lo que se hace
 * con ella: deshabilitarla, reactivarla, darle o quitarle el rol de revisión clínica,
 * cambiarle el correo o el grupo, y las acciones en lote. Los id van codificados para la
 * ruta: los de verdad son UUID y no cambian, pero el de la ficha llega de la URL
 * (`?user=`), que cualquiera puede teclear.
 */
import apiClient from '../client'
import type {
  AccionEnLote,
  AltaDeRevision,
  DatosDeAccionEnLote,
  DatosDeAltaDeRevision,
  FichaDeUsuario,
  ResultadoDeAccionEnLote,
  ResultadoDeGrupoEnLote,
  RolAsignable,
} from '../tipos'

/** El listado paginado de cuentas, que pide `useListadoAdmin`. */
export const RUTA_DE_USUARIOS = '/admin/users'

/** Los grupos que existen, para el filtro y el desplegable. */
export async function leerGrupos(): Promise<string[]> {
  const res = await apiClient.get<string[]>('/admin/users/cohorts')
  return res.data
}

/** La ficha de una cuenta; la ve administración y también revisión clínica. */
export async function leerFichaDeUsuario(usuarioId: string): Promise<FichaDeUsuario> {
  const res = await apiClient.get<FichaDeUsuario>(`/admin/users/${encodeURIComponent(usuarioId)}`)
  return res.data
}

/** Deshabilita una cuenta; `motivo` queda en la bitácora. */
export async function deshabilitarUsuario(usuarioId: string, motivo: string): Promise<void> {
  await apiClient.patch(`/admin/users/${encodeURIComponent(usuarioId)}/disable`, {
    reason: motivo,
  })
}

/** Reactiva una cuenta deshabilitada. */
export async function habilitarUsuario(usuarioId: string): Promise<void> {
  await apiClient.patch(`/admin/users/${encodeURIComponent(usuarioId)}/enable`)
}

/** Da o quita el rol de revisión clínica. Devuelve la ficha ya actualizada. */
export async function cambiarRolDeUsuario(
  usuarioId: string,
  rol: RolAsignable,
  motivo: string,
): Promise<FichaDeUsuario> {
  const res = await apiClient.patch<FichaDeUsuario>(
    `/admin/users/${encodeURIComponent(usuarioId)}/role`,
    { role: rol, reason: motivo },
  )
  return res.data
}

/** Cambia el correo de una cuenta (dentro de los dominios de la institución). Devuelve la ficha. */
export async function cambiarCorreoDeUsuario(
  usuarioId: string,
  correo: string,
  motivo: string,
): Promise<FichaDeUsuario> {
  const res = await apiClient.patch<FichaDeUsuario>(
    `/admin/users/${encodeURIComponent(usuarioId)}/email`,
    { email: correo, reason: motivo },
  )
  return res.data
}

/** Asigna un grupo a una cuenta; `null` se lo quita. */
export async function asignarGrupoAUsuario(usuarioId: string, grupo: string | null): Promise<void> {
  await apiClient.patch(`/admin/users/${encodeURIComponent(usuarioId)}/cohort`, { cohort: grupo })
}

/** Asigna un grupo a varias cuentas a la vez; `null` se lo quita. */
export async function asignarGrupoEnLote(
  usuarioIds: string[],
  grupo: string | null,
): Promise<ResultadoDeGrupoEnLote> {
  const res = await apiClient.patch<ResultadoDeGrupoEnLote>('/admin/users/cohort/bulk', {
    user_ids: usuarioIds,
    cohort: grupo,
  })
  return res.data
}

/**
 * Deshabilita, reactiva o elimina varias cuentas. Se mandan todas las seleccionadas: el
 * servidor decide cuáles se aplican y cuenta las que se saltan. `motivo` solo viaja al
 * deshabilitar.
 */
export async function aplicarAccionEnLote(
  usuarioIds: string[],
  accion: AccionEnLote,
  motivo?: string,
): Promise<ResultadoDeAccionEnLote> {
  const datos: DatosDeAccionEnLote = { user_ids: usuarioIds, action: accion }
  if (accion === 'disable') datos.reason = motivo
  const res = await apiClient.post<ResultadoDeAccionEnLote>('/admin/users/bulk-action', datos)
  return res.data
}

/** Da de alta una cuenta de revisión clínica, con el enlace para que elija su contraseña. */
export async function darDeAltaRevisionClinica(
  datos: DatosDeAltaDeRevision,
): Promise<AltaDeRevision> {
  const res = await apiClient.post<AltaDeRevision>('/admin/users/clinical-reviewers', datos)
  return res.data
}
