export function truncateId(id: string): string {
  return id ? id.slice(0, 8) : '—'
}
