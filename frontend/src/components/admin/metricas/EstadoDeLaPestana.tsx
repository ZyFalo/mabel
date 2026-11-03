import PanelVacio from '../PanelVacio'
import BannerDeError from '../BannerDeError'

/**
 * Lo que pinta una pestaña mientras carga, si falla o si no hay nada.
 *
 * Desde el 2026-10-17 con las piezas comunes del panel (⑬): el error es
 * `BannerDeError`, con un «Reintentar» que dice qué reintenta, y el vacío es
 * `PanelVacio`, con su título. Antes era `TabState`, con su propio aviso y su
 * propio hueco.
 */
export default function EstadoDeLaPestana({
  loading,
  error,
  empty,
  emptyTitle = 'Todavía no hay nada que mostrar aquí',
  emptyDetail,
  onReintentar,
}: {
  loading: boolean
  error: string | null
  empty?: boolean
  /** Qué falta, en una frase. */
  emptyTitle?: string
  /** Por qué falta y, si se puede hacer algo, qué. `ReactNode` y no
   * `string` para poder enlazar a la pantalla que lo resuelve: decir «faltan
   * datos» sin decir dónde se cargan deja a la persona en el mismo sitio. */
  emptyDetail?: React.ReactNode
  onReintentar: () => void
}) {
  if (loading) {
    return (
      <div
        className="tarjeta-del-panel"
        aria-busy="true"
        style={{
          padding: '40px 16px',
          textAlign: 'center',
          fontSize: 'var(--text-base)',
          color: 'var(--ink-500)',
        }}
      >
        Cargando métricas…
      </div>
    )
  }
  if (error) {
    return (
      <BannerDeError
        mensaje={error}
        onReintentar={onReintentar}
        queSeReintenta="las métricas de esta pestaña"
      />
    )
  }
  if (empty) {
    // Antes decía «Sin datos suficientes en el rango seleccionado», que
    // suena a que el dato existe y el rango se queda corto. Casi siempre
    // la causa es otra —nadie ha usado aún esa parte, o hay un filtro de
    // cohorte puesto— y quien mira no tiene cómo saberlo.
    return (
      <PanelVacio altura={220} titulo={emptyTitle}>
        {emptyDetail ??
          'No hay registros en las fechas elegidas. Prueba a ampliar el rango de fechas de la barra superior, o a quitar el filtro de grupo si tienes uno puesto.'}
      </PanelVacio>
    )
  }
  return null
}
