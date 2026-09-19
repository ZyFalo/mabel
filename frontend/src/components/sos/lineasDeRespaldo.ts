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
 * mismo cuando algo va mal.
 *
 * Fuentes: Minsalud (106) y portal de Bogotá (123).
 */
export const FALLBACK_NUMBERS: { name: string; number: string }[] = [
  { name: 'Línea 106 — Apoyo psicológico', number: '106' },
  { name: 'Línea 123 — Emergencias', number: '123' },
]
