export interface SessionItem {
  id: string
  started_at: string
  ended_at: string | null
  topic_hint: string | null
}

/**
 * Group sessions into temporal buckets (most-recent first).
 */
export function groupByDate(sessions: SessionItem[]) {
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const yesterday = new Date(today.getTime() - 86400000)
  const weekAgo = new Date(today.getTime() - 7 * 86400000)
  const monthAgo = new Date(today.getTime() - 30 * 86400000)

  const groups: { label: string; items: SessionItem[] }[] = [
    { label: 'Hoy', items: [] },
    { label: 'Ayer', items: [] },
    { label: 'Esta semana', items: [] },
    { label: 'Hace 30 días', items: [] },
    { label: 'Anteriores', items: [] },
  ]

  for (const s of sessions) {
    const d = new Date(s.started_at)
    if (d >= today) groups[0].items.push(s)
    else if (d >= yesterday) groups[1].items.push(s)
    else if (d >= weekAgo) groups[2].items.push(s)
    else if (d >= monthAgo) groups[3].items.push(s)
    else groups[4].items.push(s)
  }

  return groups.filter((g) => g.items.length > 0)
}

export function formatRelative(dateStr: string) {
  const d = new Date(dateStr)
  const now = new Date()
  const sameDay = d.toDateString() === now.toDateString()
  if (sameDay) {
    return d.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })
  }
  return d.toLocaleDateString('es-CO', { day: '2-digit', month: 'short' })
}

/**
 * El nombre de una conversación que todavía no tiene título (Mabel lo pone
 * tras el primer intercambio, y sin historial no lo pone nunca). Era
 * «Sesión 07:44 p. m.»: el estudiante tiene conversaciones, no sesiones
 * (P05). «de la» para la una: «de la 01:30 p. m.», no «de las».
 */
export function nombrePorDefecto(startedAt: string): string {
  const d = new Date(startedAt)
  if (d.toDateString() !== new Date().toDateString())
    return `Conversación del ${formatRelative(startedAt)}`
  const hora = formatRelative(startedAt)
  return `Conversación de ${d.getHours() % 12 === 1 ? 'la' : 'las'} ${hora}`
}

export function formatDuration(start: string, end: string | null) {
  if (!end) return 'en curso'
  const startMs = new Date(start).getTime()
  const endMs = new Date(end).getTime()
  const minutes = Math.max(1, Math.round((endMs - startMs) / 60000))
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} m`
}

export function getInitials(name?: string | null, email?: string | null): string {
  const source = (name && name.trim()) || (email && email.split('@')[0]) || ''
  if (!source) return '?'
  const parts = source.trim().split(/\s+/).slice(0, 2)
  return parts.map((p) => p.charAt(0).toUpperCase()).join('') || '?'
}
