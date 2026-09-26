/**
 * Tope de una nota de revisión, en eventos de seguridad y en reportes
 * (SEG-09a, decisión del PO del 2026-09-26).
 *
 * Es el mismo que valida el servidor (`REVIEW_NOTE_MAX_LENGTH` en
 * `backend/app/schemas/admin.py`), que responde 422 por encima. El campo lo
 * aplica para que nadie escriba una nota que luego no se pueda guardar.
 */
export const NOTA_DE_REVISION_MAX = 2000
