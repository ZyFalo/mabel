/**
 * Cómo se llama, para el estudiante, lo que eligió en el consentimiento.
 *
 * Son los títulos de las dos opciones de `pages/Consent.tsx`, que los lee de
 * aquí: un solo sitio para que el diálogo de ocultar el historial y «Ver mis
 * datos» digan exactamente lo que el estudiante leyó al elegir, y no el código
 * que se guarda (`uso_mejora_anon`, que llegaron a enseñar los dos: DEF-04 y
 * DEF-05 del cambio `pulido-del-estudiante`, 2026-10-17).
 *
 * El panel tiene sus propias etiquetas, más cortas, en
 * `components/admin/consentLabels.ts`: allí van en una celda de tabla.
 *
 * `consents.scope` admite estos dos valores (CHECK de la base). El servidor
 * todavía nombra un tercero, `uso_investigacion`, al decidir qué se conserva
 * (`HistoryService._scope_allows_retention`), pero ninguna fila puede tenerlo.
 */
export const ALCANCE_DEL_ESTUDIANTE = {
  solo_uso: 'Solo para acompañarte',
  uso_mejora_anon: 'También para el estudio de la universidad',
} as const satisfies Record<string, string>

/** El nombre del alcance, o `null` si no se conoce (no se inventa uno). */
export function nombreDelAlcance(alcance: string | null | undefined): string | null {
  if (!alcance) return null
  return (ALCANCE_DEL_ESTUDIANTE as Record<string, string>)[alcance] ?? null
}
