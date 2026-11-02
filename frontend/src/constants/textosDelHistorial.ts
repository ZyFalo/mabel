/**
 * Lo que se dice al borrar el historial de conversaciones, en un solo sitio.
 *
 * El texto lo aprobó el PO el 2026-10-17 para «Borrar todas mis
 * conversaciones» (decisión 39 del plan de cierre) y no se reescribe sin
 * pedírselo. Lo usan los dos diálogos que borran lo mismo:
 *
 * - `DeleteHistoryModal`, «Borrar todas mis conversaciones» (`DELETE
 *   /users/me/messages`);
 * - `ConfirmHideHistoryModal`, al apagar «Guardar historial» con «Solo para
 *   acompañarte», porque entonces el servidor hace exactamente lo mismo
 *   (`HistoryService.apply_history_toggle_off`: `DELETE` de todas sus
 *   sesiones, con la misma cascada).
 *
 * Una sola copia: si dos diálogos que hacen lo mismo lo dijeran con palabras
 * distintas, uno de los dos acabaría diciendo algo que ya no pasa.
 */
export const SE_BORRA_EL_HISTORIAL =
  'Se borran para siempre todas tus conversaciones con Mabel: los mensajes, el check-in del inicio y las valoraciones.'

export const SE_CONSERVA_TRAS_BORRAR =
  'Se quedan como están tu cuenta, tus preferencias y tu consentimiento. Los avisos de seguridad que se hayan registrado se conservan, sin la conversación.'

export const NO_SE_PUEDE_DESHACER = 'No se puede deshacer.'
