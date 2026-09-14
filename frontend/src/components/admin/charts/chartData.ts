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
