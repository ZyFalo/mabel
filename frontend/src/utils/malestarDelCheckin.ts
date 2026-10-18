/**
 * Ánimo bajo o mucho estrés en el check-in. Es la única expresión del avatar
 * que depende de lo que el estudiante contó de sí mismo: en el chat, el reposo
 * de Mabel no es neutro sino sereno (`calm`).
 */
export function llegaConMalestar(checkin: unknown): boolean {
  if (typeof checkin !== 'object' || checkin === null) return false
  const { mood, stress } = checkin as { mood?: unknown; stress?: unknown }
  return (typeof mood === 'number' && mood <= 2) || (typeof stress === 'number' && stress >= 3)
}
