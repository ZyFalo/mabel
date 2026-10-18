/**
 * El recordatorio del botón SOS: el mismo texto que el servidor.
 *
 * B4 del plan de cierre (2026-10-17, cambio `deteccion-en-dos-capas`): todo turno
 * que Mabel deja sin respuesta termina recordando el SOS, como el aviso del
 * límite de mensajes, porque las líneas del panel no dependen del modelo. El
 * servidor lo añade a sus avisos (`backend/app/core/limites.py`,
 * `RECORDATORIO_DEL_SOS`); el cliente lo necesita para el único aviso que pone
 * él, cuando la conexión se corta a mitad de la respuesta (`stores/chatStore.ts`).
 *
 * Un texto común: `backend/tests/test_recordatorio_del_sos.py` lee este archivo y
 * falla si los dos lados dicen cosas distintas.
 */
export const RECORDATORIO_DEL_SOS = 'Si necesitas ayuda ahora mismo, pulsa el botón SOS.'
