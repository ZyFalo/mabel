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
 * El backend tiene su copia en `_LINEAS_DE_CRISIS_POR_DEFECTO`
 * (`app/services/chat_service.py`): las dos pantallas —el panel que el
 * estudiante abre y lo que Mabel nombra en el chat— tienen que decir lo
 * mismo cuando algo va mal. El backend lee este archivo y compara las dos
 * listas, en orden y con su nombre (`TestCoherenciaConElPanel`).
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
export const FALLBACK_NUMBERS: { name: string; number: string }[] = [
  { name: 'Línea 106 — Apoyo psicológico', number: '106' },
  { name: 'Línea 123 — Emergencias', number: '123' },
  { name: 'Línea 155 — Mujeres víctimas de violencia', number: '155' },
]
