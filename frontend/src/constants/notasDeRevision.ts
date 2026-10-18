/**
 * Tope de una nota de revisión, en eventos de seguridad y en reportes
 * (SEG-09a, decisión del PO del 2026-09-26).
 *
 * Es el mismo que valida el servidor (`REVIEW_NOTE_MAX_LENGTH` en
 * `backend/app/schemas/admin.py`), que responde 422 por encima. El campo lo
 * aplica para que nadie escriba una nota que luego no se pueda guardar.
 */
export const NOTA_DE_REVISION_MAX = 2000

/**
 * A los cuántos días se borra el texto de una nota de revisión de un evento
 * (SEG-09b, decisión 18 del PO, 2026-10-13). Lo borra el cron de retención
 * (`NOTE_RETENTION_DAYS` en `backend/scripts/redact_old_message_ids.py`),
 * contando desde la fecha de cada nota. Aquí está para decirlo en pantalla, y
 * `__pruebas__/plazo-de-las-notas.test.ts` comprueba que los dos digan lo mismo:
 * el aviso del campo de notas no puede prometer un plazo que no se cumple.
 */
export const DIAS_DEL_TEXTO_DE_UNA_NOTA = 180
