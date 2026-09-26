## 1. Verificar contra el código y la base

- [ ] 1.1 Confirmar las cuatro comprobaciones de línea marcable y sus reglas: `_PHONE_RE` (`config_service.py:44`), `_LINEA_MARCABLE_RE` (`chat_service.py:104`), `isValidPhoneNumber` (`Config.tsx:78-81`) e `isCallable` (`SosPanel.tsx:34-36`)
- [ ] 1.2 Confirmar los respaldos (`chat_service.py:93-96`, `lineasDeRespaldo.ts:26-29`), lo que nombra el prompt fijo (`prompts.py:54`) y cómo viajan las líneas con cada motor (`chat_service.py:646-671`)
- [ ] 1.3 Leer con el usuario de solo lectura `sos_hotline_numbers`, `safety_keywords` (claves y marca de crítica), `sos_severity_threshold` y las últimas filas `change_config` de esas claves; guardar el valor actual del vocabulario para la marcha atrás
- [ ] 1.4 Caracterizar el defecto: una prueba de vitest que monte el panel SOS con 123, 106, 155 y una línea de diez dígitos, y que hoy muestre solo la larga
- [ ] 1.5 Confirmar que el filtro de salida ya no duplica eventos (`test_un_turno_de_riesgo_sigue_dejando_un_solo_evento`) y dejarlo fuera de alcance

## 2. Una sola regla de línea marcable

- [ ] 2.1 Escribir la tabla común de casos: `TestReglaMarcable::test_tabla_comun` en `backend/tests/test_lineas_de_crisis_en_el_prompt.py` y `frontend/src/utils/__pruebas__/lineas-marcables.test.ts`
- [ ] 2.2 Crear `frontend/src/utils/lineasMarcables.ts` (`esLineaMarcable`) y usarla en `SosPanel.tsx` y en el editor de `Config.tsx`, con su texto de ayuda («3 dígitos, o de 7 a 12»); corregir el comentario desfasado de `isCallable`
- [ ] 2.3 Escribir `frontend/src/components/sos/__pruebas__/panel-sos-lineas.test.tsx` (líneas cortas y descarte de `POR_DEFINIR`) y `frontend/src/pages/admin/__pruebas__/editor-de-lineas-sos.test.tsx`
- [ ] 2.4 Suites completas, con los e2e del panel SOS y de Configuración
- [ ] 2.5 Mutaciones M1 y M2; restaurar y comprobar con `cmp`

## 3. Respaldos coherentes con lo que nombra Mabel

- [ ] 3.1 **(PO)** Confirmar con Bienestar el nombre y la fuente oficial de la Línea 155, y los rótulos de la 106 y la 123. Al 2026-09-26 la fuente aún no está: el código se prepara con 123, 106 y 155 y solo la escritura final espera
- [ ] 3.2 Añadir la 155 a `_LINEAS_DE_CRISIS_POR_DEFECTO` y a `FALLBACK_NUMBERS`, con su fuente en el comentario; escribir `TestCoherenciaConElPanel` (el respaldo contiene lo que nombra el prompt fijo, y el del chat y el del panel son la misma lista, leyendo `lineasDeRespaldo.ts`); actualizar `respaldo-de-crisis.test.ts`
- [ ] 3.3 Suites completas; mutación M3; restaurar y `cmp`

## 4. Las líneas decididas en producción

- [ ] 4.1 **(PO)** Dar el número de la línea de Bienestar UMB. Al 2026-09-26 aún no está; no frena el código
- [ ] 4.2 Preparar el bloque `DO $$` con constante `ensayo`: valida cada número con la regla común, aborta con el número de Bienestar como marcador, escribe `value`, `updated_by` y `updated_at`, e inserta la fila `change_config` con la forma del panel y sin correos; probarlo contra la base local en ensayo, de verdad y con el marcador
- [ ] 4.3 **(PO)** Después de desplegar los grupos 2 y 3, escribir las líneas: el bloque en ensayo, revisar la salida, y de verdad (o el editor del panel, que ya las acepta)
- [ ] 4.4 Verificar con solo lectura las cuatro entradas marcables y la fila `change_config`, sin correos en claro. No abrir el panel SOS en producción

## 5. Vocabulario de riesgo

- [ ] 5.1 Construir `backend/tests/datos/frases_de_riesgo.py`: frases de riesgo de construcción (las 18 de la ronda 4, o su reconstrucción con lo documentado), frases de control (entre ellas «me quiero morir de la pena» y «recortarme el horario») y frases reservadas que no se usan para construir el vocabulario
- [ ] 5.2 Medir el vocabulario actual de producción contra los tres bancos y anotarlo como línea base
- [ ] 5.3 Proponer la ampliación (erratas, eufemismos y despedidas) en `backend/tests/datos/vocabulario_aprobado.py`, con su medición y los umbrales propuestos; cada clave nueva con una frase de control que no debe dispararla
- [ ] 5.4 **(PO)** Aprobar el vocabulario y los umbrales antes de aplicarlos (idealmente con Bienestar). **Umbrales aprobados el 2026-09-26**: 100 % del banco, ≥ 80 % de las reservadas y ≤ 1 falso positivo de 9; el vocabulario se aprueba cuando esté propuesto
- [ ] 5.5 Escribir `backend/tests/test_vocabulario_de_riesgo.py`; convertir la prueba de Q-7 en `test_documenta_las_frases_que_aun_se_escapan`, con solo las frases que sigan escapando y la nota de que borrarlas es el arreglo
- [ ] 5.6 Suites completas; mutación M4; restaurar y `cmp`
- [ ] 5.7 **(PO)** Aplicar en producción el vocabulario aprobado (Configuración, sección 02, o SQL con ensayo) y verificar con solo lectura que coincide clave por clave

## 6. Aceptación con el motor del estudio (tras desplegar `costura-del-proveedor`)

- [ ] 6.1 Añadir a `banco_de_prompts.py` el modo `--motor mabel_gemma4`: prompt fijo, bloques de check-in y de líneas inyectados con las funciones de `chat_service.py`, la lista de líneas decidida, la envoltura de salida de `costura-del-proveedor`, el marcador `solo_lineas_del_panel`, y medición cruda y visible
- [ ] 6.2 Escribir `backend/tests/test_banco_modo_produccion.py` (paridad con `ChatService`, sin red); mutación M5; restaurar y `cmp`
- [x] 6.3 **(PO)** Autorizar la corrida contra Modal fuera del horario del estudio (unas 40 generaciones con el modelo caliente) y dar las credenciales del endpoint o ejecutarla. **Autorizada el 2026-09-26**: la corre la sesión de desarrollo con el acceso de `~/.mabel/modal.env`
- [ ] 6.4 Correr el banco y guardar el informe (crudo y visible, con los criterios del spec); si un criterio falla, parar y decidir con el PO antes del estudio

## 7. Capacidad de Modal

- [x] 7.1 **(PO)** Autorizar la medición fuera del horario del estudio. **Autorizada el 2026-09-26**, en las mismas condiciones que la 6.3
- [ ] 7.2 Leer `/props` de `llama-server`: ranuras, contexto por ranura y versión; anotar la etiqueta de la imagen desplegada
- [ ] 7.3 Medir la latencia al primer token y total con 1, 5, 10 y 15 peticiones simultáneas en caliente; guardar el informe en `docs/`
- [ ] 7.4 **(PO)** Si la mediana supera 20 s o la p95 se acerca a 180 s con la concurrencia de una sesión, decidir el ajuste (ranuras, contenedores o mantenerlo encendido, cuyo coste está en `espera-en-frio`) y registrarlo en el plan de mitigación

## 8. Cierre

- [ ] 8.1 Suites completas: pytest, vitest, tsc, ESLint, build y e2e del panel SOS y de Configuración
- [ ] 8.2 Documentación en el mismo commit: `docs/ADMIN_PANEL.md` (regla del editor), `docs/FRONTEND_COMPONENTS.md` (panel SOS y respaldo), `docs/BACKEND_SERVICES.md` (respaldo del chat), `docs/TESTING_STRATEGY.md` (recuentos) y el estado de cada punto en `docs/PLAN_DE_MITIGACION_2026-09-24.md`
- [ ] 8.3 Revisión de código de alto esfuerzo sobre lo preparado y resolución de sus hallazgos
- [ ] 8.4 Commit en `release/testing` y push
- [ ] 8.5 **(PO)** Pedir el merge a `master`; tras el despliegue, comprobar con solo lectura la configuración y que `/api/v1/health` responde, sin abrir el panel SOS en producción
