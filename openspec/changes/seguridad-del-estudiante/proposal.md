## Why

Ninguna de las dos auditorías evalúa la seguridad del estudiante como eje propio: si el sistema detecta el riesgo, si deriva a líneas que existen y si el modelo del estudio se comporta como se midió. Con 30 estudiantes reales entrando hacia el 2026-10-08, es lo que más pesa. Lo medido hasta hoy:

- La detección de riesgo dejó escapar **12 de 18 frases de riesgo** en la ronda 4 de QA contra producción (2026-09-15). La ampliación del vocabulario seguía pendiente del PO.
- La lista de líneas del SOS en producción (`system_config.sos_hotline_numbers`) está **vacía desde el 2026-09-18**. El chat cae a su respaldo (106 y 123), el panel SOS al suyo (106 y 123), y el prompt fijo del fine-tune nombra **123, 106 y 155**.
- El motor del estudio, Mabel-Gemma4, **no se ha medido con el banco de prompts**: las mediciones de identidad y de crisis del 19 al 21 se hicieron con Gemini y el prompt genérico (R2-6).

Al preparar este cambio apareció un defecto que convierte la configuración decidida en un fallo: hay **tres reglas distintas** de qué número se puede marcar.

| Dónde | Regla |
|---|---|
| Backend: `config_service.py:44` y `chat_service.py:104` | 3 dígitos, o de 7 a 12 |
| Editor de Configuración: `Config.tsx:78` | de 7 a 12 |
| Panel SOS: `SosPanel.tsx:34` | 7 o más |

Con la lista decidida (123, 106, 155 y Bienestar UMB), Mabel nombraría las cuatro y el panel SOS enseñaría solo la de Bienestar. Es el mismo fallo que se quiso cerrar el 2026-09-17: Mabel nombraba la 123 y el estudiante no la encontraba al abrir el panel (`chat_service.py`, comentario sobre `_LINEAS_DE_CRISIS_POR_DEFECTO`). Además, el editor del panel no deja guardar una línea de tres dígitos.

Cubre los tres puntos «fuera de los informes» de `docs/PLAN_DE_MITIGACION_2026-09-24.md` §7 (líneas del SOS, vocabulario de riesgo y capacidad de Modal), Q-7 de `docs/AUDITORIA_CODIGO_2026-09-20.md` §8, y la medición contra el motor activo que pide R2-6 en `docs/AUDITORIA_CODIGO_2026-09-24.md` §3.

## What Changes

- **Una sola regla de línea marcable** en el backend, el editor de Configuración y el panel SOS: tres dígitos, o de siete a doce, solo dígitos. Es prerrequisito de todo lo demás.
- **Respaldos que contienen lo que Mabel nombra**: el del chat y el del panel SOS pasan a ser la misma lista, con toda línea que nombre el prompt fijo del fine-tune (123, 106 y 155), con nombre y fuente confirmados.
- **Las líneas decididas en producción**: 123, 106, 155 y Bienestar UMB, escritas por el PO y registradas como `change_config` en la bitácora.
- **Vocabulario de riesgo ampliado con criterio medible**: un banco versionado de frases de riesgo y de control, mi propuesta de ampliación con su medición, y la aprobación del PO **antes** de aplicarla. Incluye Q-7: la prueba que fija los falsos negativos deja de ponerse roja al mejorar.
- **Aceptación con el motor del estudio**: un modo del banco de prompts que reproduce el camino de producción de Mabel-Gemma4 (prompt fijo, bloque de líneas en el primer turno y la envoltura de salida del cambio `costura-del-proveedor`), con criterios de identidad, derivación y bucles.
- **Capacidad de Modal medida**: cuántas generaciones simultáneas atiende el despliegue y con qué latencia, para que el PO decida un ajuste antes del estudio si hace falta.

## Capabilities

### New Capabilities
- `seguridad-del-estudiante`: que el sistema detecte el riesgo con un criterio medido, que derive siempre a líneas que el estudiante encuentra en el panel SOS, y que el modelo del estudio se haya medido por el camino de producción antes de exponerlo a estudiantes.

### Modified Capabilities
- Ninguna.

## Impact

- **Frontend**: `components/sos/SosPanel.tsx`, `components/sos/lineasDeRespaldo.ts`, `pages/admin/Config.tsx` y una utilidad compartida para la regla común.
- **Backend**: `services/chat_service.py` (el respaldo `_LINEAS_DE_CRISIS_POR_DEFECTO`), `scripts/banco_de_prompts.py` (modo de producción), y pruebas nuevas o actualizadas en `tests/` (`test_lineas_de_crisis_en_el_prompt.py`, `test_guardrails.py` y el banco de frases).
- **Datos de producción**, escritos por el PO: `system_config.sos_hotline_numbers` y `system_config.safety_keywords`.
- **Repositorio externo** `Gemma4-Mabel` (`modal/mabel_app.py`): solo si la medición de capacidad lo pide y el PO lo decide.
- **Depende de**: `red-de-pruebas-y-ci` (la red) y `costura-del-proveedor` (la envoltura de salida que la aceptación mide). El coste de mantener Modal encendido está en `espera-en-frio`.

## Ventana y orden

Ventana A para el código (regla común, respaldos, banco de frases, modo del banco) y para las escrituras del PO. La escritura de las líneas va **después** de desplegar la regla común: antes, el panel SOS descartaría las líneas cortas. La corrida de aceptación contra Mabel-Gemma4 va después de desplegar `costura-del-proveedor`. La medición final puede ir en la ventana B como parte de la QA.

## Decisiones del PO que aplica

- **2026-09-25, líneas del SOS**: 123, 106 y 155, las que nombra el fine-tune, más la línea de Bienestar UMB, cuyo número da el PO. SQL que ejecuta el PO.
- **2026-09-25, vocabulario de riesgo**: la ampliación la propongo yo con sus pruebas y el PO la aprueba antes de aplicarla.
- **2026-09-25, identidad**: filtro de salida independiente del motor (lo construye `costura-del-proveedor`); aquí se mide contra Mabel-Gemma4.
- **2026-09-25, Modal**: el coste de mantenerlo encendido se mide en `espera-en-frio`; aquí, la capacidad.
- **2026-09-24**: el estudio corre con Mabel-Gemma4.

## Qué NO se hace

- **No optimizar el motor de guardrails**: construir el patrón cuesta microsegundos frente a los segundos del modelo (ronda 1, §9).
- **No pasar a clasificación semántica**: el PO eligió ampliar el vocabulario.
- **No re-discutir R-3** (consentimiento), aunque el vocabulario amplíe lo que se detecta.
- **No tocar el prompt fijo del fine-tune**: nombra 123, 106 y 155, y el modelo se entrenó con ese texto exacto. Se adapta el panel, no el prompt.
- **No anclar `_pattern_for` por detrás** ni quitar el anclaje por delante: varias claves son raíces a propósito.
- **No abrir el panel SOS en producción para verificar**: cada apertura registra un `redirect_shown` en la bandeja clínica.
- **No duplicar la estimación del coste** de mantener Modal encendido: vive en `espera-en-frio`.
- **El filtro de salida que duplicaba eventos no entra**: se arregló en la ronda 4 (`e1528a1`), la ronda 5 lo validó en producción (6 turnos de riesgo, 6 eventos), y lo protege `test_un_turno_de_riesgo_sigue_dejando_un_solo_evento`.
