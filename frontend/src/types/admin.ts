/**
 * Los tipos del listado de cuentas del panel, del contrato de la API.
 *
 * Hasta el 2026-11-03 se escribían a mano mirando `schemas/admin.py`, y su cabecera
 * explicaba por qué no se completaron: el backend emitía `role` y `consent_status`
 * como `str`, y adoptarlos así habría perdido las uniones cerradas que las páginas
 * ya tenían. Desde el cambio `contratos-en-las-fronteras` el servidor declara esos
 * vocabularios (ARQ2-05) y publica su contrato, y estos nombres son alias de los
 * tipos generados de él (`api/tipos.ts`): ninguna copia a mano que pueda divergir.
 *
 * Se conservan los nombres para que quien los importa (`pages/admin/Users.tsx`) no
 * cambie. Lo nuevo se importa de `api/tipos.ts` directamente.
 */
import type { ListadoDeUsuarios as Listado, UsuarioEnListado as Usuario } from '../api/tipos'

/** Fila del listado de cuentas. `UserAdminListItem` en `schemas/admin.py`. */
export type UsuarioEnListado = Usuario

/** El sobre ya paginado, que es como lo consume la página. `PaginatedResponse[UserAdminListItem]`. */
export type ListadoDeUsuarios = Listado
