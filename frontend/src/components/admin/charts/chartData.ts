/**
 * Guardas de datos para los envoltorios de Recharts del panel admin.
 *
 * Por qué existe: cuando las claves que pide el gráfico no coinciden con
 * las que devuelve el backend (p. ej. el backend manda `count` y el
 * gráfico lee `value`), las filas llegan con valores `undefined`.
 * Recharts no protesta: dibuja ejes, rejilla y línea de referencia sin
 * ninguna serie, así que el panel se lee como «no hubo actividad» en
 * lugar de «esto está roto». Comprobar `data.length === 0` no detecta
 * ese caso porque las filas sí existen. Pasó de verdad en el Dashboard
 * (sesiones/día y latencia/día estuvieron vacíos en silencio).
 */
export function hasPlottableValues(
  data: ReadonlyArray<Record<string, unknown>> | null | undefined,
  keys: readonly string[],
): boolean {
  if (!data || data.length === 0) return false
  return data.some((row) =>
    keys.some((key) => {
      const raw = row[key]
      // Recharts también acepta numéricos en string, así que los damos
      // por válidos para no inventar estados vacíos donde sí hay datos.
      const value =
        typeof raw === 'number'
          ? raw
          : typeof raw === 'string' && raw.trim() !== ''
            ? Number(raw)
            : Number.NaN
      return Number.isFinite(value)
    }),
  )
}

/**
 * Como `hasPlottableValues`, pero además exige que ALGÚN valor sea distinto
 * de cero.
 *
 * Existe para las distribuciones (SUS por tramos, empatía 1-5), donde el
 * backend siempre devuelve todos los tramos —con cero cuando no hay nada—
 * para que el eje quede completo. `hasPlottableValues` da luz verde, porque
 * 0 es un número perfectamente plottable, y entonces se dibujan barras de
 * altura cero: se lee «se midió y salió cero» cuando lo cierto es «no se ha
 * medido nada».
 *
 * Para una serie temporal NO uses esto: ahí un cero sí es un dato (ese día
 * no hubo conversaciones).
 */
export function hasNonZeroValues(
  data: ReadonlyArray<Record<string, unknown>> | null | undefined,
  keys: readonly string[],
): boolean {
  if (!hasPlottableValues(data, keys)) return false
  return (data ?? []).some((row) =>
    keys.some((key) => {
      const raw = row[key]
      const value = typeof raw === 'number' ? raw : Number(raw)
      return Number.isFinite(value) && value !== 0
    }),
  )
}
