/**
 * Los números con decimales del panel, con la coma de `es-CO`.
 *
 * Hasta el 2026-10-17 cada cifra se escribía con `toFixed`, que pone un punto:
 * Métricas decía «4.50 / 5» y el Resumen, para la misma media, «4,50 / 5»; la
 * pestaña Estudio, retirada después (decisión 63), pintaba «p = 0.034» al lado
 * de una ayuda que explica «por debajo de 0,05» (cambio `repaso-del-panel`). Los miles llevan punto
 * (`1.234,5`), como en el resto del panel (`formatoDeMiles`).
 */

const LOCALE = 'es-CO'

/** Con exactamente `decimales` cifras decimales: `conDecimales(4.5, 2)` → «4,50». */
export function conDecimales(valor: number, decimales: number): string {
  return valor.toLocaleString(LOCALE, {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  })
}

/** Un porcentaje ya en puntos (0-100): `porcentaje(12.345)` → «12,3 %». */
export function porcentaje(valor: number, decimales = 1): string {
  return `${conDecimales(valor, decimales)} %`
}
