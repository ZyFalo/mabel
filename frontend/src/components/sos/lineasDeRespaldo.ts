import { INSTITUCION } from '../../constants/institucion'

/**
 * Respaldo de líneas de crisis: lo ÚNICO que ve un estudiante cuando la
 * configuración del panel está vacía o `/system-config/sos` falla.
 *
 * Vive en su propio módulo y no dentro de `SosPanel.tsx` por dos razones:
 * exportar una constante desde un fichero de componente rompe el fast
 * refresh de Vite (`react-refresh/only-export-components`), y así la lista
 * se puede probar sin montar el panel.
 *
 * La regla, que es lo que importa si alguien la cambia: **líneas cortas
 * nacionales**. Tres dígitos, gratuitas, 24/7, sin depender de que nadie
 * mantenga vivo un 018000. Hasta el 2026-09-19 aquí había dos números
 * largos que nadie verificó —ninguno aparecía en el directorio del
 * Minsalud, ni en el de la Secretaría de Salud de Bogotá, ni en el del
 * ICBF, y uno iba rotulado con el nombre de una entidad que no era la
 * suya—, y con el panel vacío eso era lo que veía el 100 % de los
 * estudiantes en crisis.
 *
 * Las líneas ya no están escritas aquí (cambio `institucion-en-un-sitio`,
 * 2026-11-02): las declara el archivo de la institución del cliente
 * (`INSTITUCION.lineasDeRespaldo`, `constants/institucion.ts`) y este módulo
 * las entrega con la forma que usa el panel (`name`, `number`), la misma de
 * `system_config.sos_hotline_numbers`. Así hay un solo sitio donde cambiarlas
 * en el cliente.
 *
 * El backend tiene su copia en `_LINEAS_DE_CRISIS_POR_DEFECTO`
 * (`app/services/chat/lineas_de_crisis.py`, que sale de `app/core/institucion.py`):
 * las dos pantallas —el panel que el estudiante abre y lo que Mabel nombra en
 * el chat— tienen que decir lo mismo cuando algo va mal. El backend lee el
 * archivo de la institución del cliente y compara las dos listas, en orden y
 * con su nombre (`TestCoherenciaConElPanel`).
 *
 * Y tienen que contener toda línea que nombre el prompt fijo del fine-tune
 * («Línea 123, Línea 106, Línea 155 o Bienestar UMB»), que no se puede
 * tocar. La 155 entró el 2026-09-26 por eso: con la configuración vacía,
 * Mabel podía derivar a la 155 y el estudiante no la encontraba aquí.
 *
 * Fuentes: Minsalud (106) y portal de Bogotá (123). La 155 es la línea
 * nacional de orientación a mujeres víctimas de violencia de la Policía
 * Nacional (policia.gov.co), no una línea de crisis de salud mental: el PO
 * decidió el 2026-09-26 rotularla con su nombre en vez de quitarla, y
 * Bienestar lo confirma después.
 */
export const FALLBACK_NUMBERS: { name: string; number: string }[] =
  INSTITUCION.lineasDeRespaldo.map((linea) => ({ name: linea.nombre, number: linea.numero }))
