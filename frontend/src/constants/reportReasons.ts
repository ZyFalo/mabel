import type { MotivoDeReporte } from '../api/tipos'

/**
 * Motivos por los que un estudiante reporta una respuesta de Mabel —
 * una sola fuente para las dos pantallas que los nombran.
 *
 * Por qué existe: el estudiante elige el motivo en `chat/ReportModal` y el
 * personal de bienestar lo lee en `admin/Reports`. Cada pantalla tenía su
 * propia lista y en la fase 4 se separaron: el estudiante marcaba
 * «Alucinación» y en el panel aparecía «Respuesta inventada». Dos nombres
 * para la misma casilla, y nadie con forma de saber que eran la misma.
 *
 * El cambio de «Alucinación» a «Respuesta inventada» no es cosmético: en
 * un producto de salud mental esa palabra significa otra cosa, y quien lee
 * la cola es personal clínico. «Alucinación» en una lista de reportes
 * invita a entender que el ESTUDIANTE tiene alucinaciones, cuando lo que
 * dice es que Mabel se inventó un dato.
 *
 * Los valores guardados (`hallucination`, `harmful`, …) NO cambian: son el
 * contrato con `message_reports.reason` y con los datos ya recogidos. Desde
 * el 2026-11-03 salen del contrato de la API (`MotivoDeReporte`), y un motivo
 * nuevo sin etiqueta rompe `tsc` (`satisfies`).
 */
export const REPORT_REASON_LABEL: Record<string, string> = {
  hallucination: 'Respuesta inventada',
  harmful: 'Contenido dañino',
  privacy: 'Privacidad',
  low_empathy: 'Poca empatía',
  other: 'Otro',
} satisfies Record<MotivoDeReporte, string>

/** Orden en el que se ofrecen al estudiante. */
export const REPORT_REASONS = [
  'hallucination',
  'harmful',
  'privacy',
  'low_empathy',
  'other',
] as const satisfies readonly MotivoDeReporte[]
