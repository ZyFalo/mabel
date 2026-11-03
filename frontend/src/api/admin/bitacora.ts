/**
 * La bitácora de auditoría (`/admin/logs`).
 *
 * Solo la lee la administración, y no tiene más llamada que su listado paginado, que pide
 * `useListadoAdmin` con esta ruta (`listados.ts`), y su CSV (`exportaciones.ts`). Se
 * declaran aquí para que la página no escriba rutas de la API.
 */

/** El listado paginado de la bitácora. */
export const RUTA_DE_LA_BITACORA = '/admin/logs'

/** El CSV de la bitácora, con los filtros de la pantalla. */
export const RUTA_DEL_CSV_DE_LA_BITACORA = '/admin/logs/export.csv'
