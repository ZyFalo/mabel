import apiClient from '../api/client'

export function formatTime(dateStr: string) {
  return new Date(dateStr).toLocaleTimeString('es-CO', {
    hour: '2-digit',
    minute: '2-digit',
  })
}

const ES_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Si el servidor tiene este mensaje: sus identificadores son UUID. Sin
 * historial no guarda nada, y las respuestas viven solo en el hilo de esta
 * pantalla con un identificador del cliente (`done-<marca>`, `saludo-<id>`).
 * Solo lo guardado se puede reportar: un reporte apunta a un mensaje del
 * servidor, y antes el botón aparecía igual y el reporte fallaba (2026-10-18).
 */
export function estaGuardado(id: string): boolean {
  return ES_UUID.test(id)
}

export async function loadReportedIds(
  messages: { id: string; role: string }[],
): Promise<{ reported: Set<string>; failed: Set<string> }> {
  // Un mensaje recién llegado lleva un id temporal del cliente
  // (`done-<marca de tiempo>`) cuando el servidor no guarda historial.
  // Preguntar por él devolvía 422 tras cada respuesta. Solo se consulta lo
  // que el servidor conoce.
  const assistantMsgs = messages.filter((m) => m.role === 'assistant' && estaGuardado(m.id))
  if (assistantMsgs.length === 0) return { reported: new Set(), failed: new Set() }

  const results = await Promise.allSettled(
    assistantMsgs.map((m) => apiClient.get(`/messages/${m.id}/reports/check`)),
  )

  const reported = new Set<string>()
  const failed = new Set<string>()
  results.forEach((result, i) => {
    if (result.status === 'rejected') {
      failed.add(assistantMsgs[i].id)
    } else if (result.value.data.already_reported) {
      reported.add(assistantMsgs[i].id)
    }
  })
  return { reported, failed }
}
