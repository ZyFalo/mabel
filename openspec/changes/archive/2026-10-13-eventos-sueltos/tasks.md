## 1. Reproducir

- [x] 1.1 Prueba que con el código anterior FALLA: lo que el administrador recibe de un evento cambia al ponerle `session_id` y `user_id` en nulo, como hace la base al borrar (`test_eventos_sueltos.py::TestBorrarNoCambiaNada`). Fallaba con los eventos de detección y de ayuda; con los de un reporte no, porque desde A2 ya iban sin conversación
- [x] 1.2 Prueba que con el código anterior FALLA: la pestaña Seguridad y su CSV lanzan consultas distintas con dos conjuntos de investigación distintos (`TestSeguridadOperativa::test_entrar_o_salir_de_la_investigacion_no_cambia_nada`)
- [x] 1.3 Línea base, la de A2: 2493 de pytest con 8 de PostgreSQL, 634 de vitest y 149 e2e

## 2. Ningún evento lleva conversación (D1)

- [x] 2.1 `item_para_el_administrador`: `session_id_truncated` en nulo para todos los eventos; fuera `conversacion_para_el_administrador`
- [x] 2.2 Los dos CSV, sin la columna `session_id_hash`. El de la cola ya no firma nada: sale de `ESPACIOS_DE_CADA_ARCHIVO` en `test_espacios_de_seudonimos.py`
- [x] 2.3 El widget del Resumen: cinco eventos, con cinco campos y sin la conversación
- [x] 2.4 Las pruebas de A2 que daban por hecha la conversación de los demás eventos cambian de sentido o se retiran (las cubre `TestNingunEventoLlevaConversacion`). `test_eventos_sin_llaves.py` expone `montar_datos` para compartir el montaje sin importar fixtures
- [x] 2.5 Mutaciones: A3a-M1 (la cola vuelve a darle la conversación al administrador), A3a-M2 (el CSV de la cola vuelve a llevarla, con su valor), A3a-M3 (el Resumen vuelve a llevarla) y A3a-M4 (el Resumen vuelve a pedir treinta eventos)

## 3. La pestaña Seguridad, operativa (D3)

- [x] 3.1 `metrics_safety` y el CSV de `tab=safety`, sin el filtro de la investigación, en el numerador y en el denominador de la tasa; la tabla de `consent_eligibility.py`, al día. Los filtros de las demás pestañas se siguen calculando fuera de todo `if`, que es como los reconoce la guarda de `test_datos_de_investigacion.py`
- [x] 3.2 Pruebas (`TestSeguridadOperativa`, 2) y mutaciones A3a-M5 (la tasa vuelve a filtrar) y A3a-M6 (el CSV vuelve a filtrar)

## 4. El panel (D2)

- [x] 4.1 La cola: el conmutador de vista solo para revisión clínica, decidido por el rol; el administrador ve la lista, sin la columna «Sesión» ni el campo «Código de la conversación», que para él dirían siempre «—»
- [x] 4.2 El Resumen: «Últimos eventos de seguridad», una fila por evento, con fecha, tipo, severidad y estado
- [x] 4.3 Métricas → Seguridad: un aviso fijo («Cuenta todos los eventos…») dice que es una pestaña de operación y que las cifras de la tesis se calculan aparte, al cierre; y su CSV se descarga como `metricas-seguridad-operativa-….csv`, para que no se mezcle con los de la tesis
- [x] 4.4 `eventos-sueltos.test.tsx` (4); las pruebas de la vista por conversaciones entran como revisión clínica (`cola-sin-llaves`, `cola-de-crisis-al-fallar`, `estados-de-eventos-en-el-panel`); en `panel-estados.spec.ts`, la cola del administrador como lista, la vista por conversaciones con revisión clínica, y el servidor caído con los dos roles, con axe
- [x] 4.5 Mutaciones: A3a-M8 (la cola vuelve a darle al administrador la vista por conversaciones), A3a-M9 (el Resumen vuelve a hablar de conversaciones), A3a-M10 (la pestaña deja de avisar; la prueba espera a que haya datos, porque mientras carga el aviso también está), A3a-M11 (vuelve la columna «Sesión») y A3a-M12 (el CSV deja de decir que es operativo)

## 5. Las cifras de la tesis (D4)

- [x] 5.1 `backend/scripts/cifras_de_seguridad_de_la_tesis.py`, de solo lectura, con `tests/test_cifras_de_seguridad_de_la_tesis.py` (2) y, con filas de verdad, `tests/postgres/test_cifras_de_seguridad_en_postgres.py` (1). Da totales del rango y no series por día (restadas de la pestaña del panel señalarían los días de quien no entra), dice cuántas personas con detecciones quedan fuera de la investigación para decidir qué se publica, y la tasa solo cuenta las detecciones de conversaciones que guardan sus respuestas. Mutaciones A3a-M7 (deja de filtrar los tipos) y A3a-M13 (la tasa vuelve a contar las conversaciones sin historial, contra PostgreSQL)
- [x] 5.2 El plan de cierre (G) apunta a él, y al consentimiento v3.1, que tiene que decir que los eventos cuentan para la operación de todos

## 6. La propiedad (D5)

- [x] 6.1 Las pruebas de 1.1 y 1.2 pasan
- [x] 6.2 La vista del revisor clínico no cambia (`TestLaVistaClinicaNoCambia`)

## 7. Documentación

- [x] 7.1 `docs/ADMIN_PANEL.md` (§3.3, §4, §6.5 y la tabla del filtro de la investigación), `docs/API_REFERENCE.md`, `docs/BACKEND_SERVICES.md`, `docs/DATA_RETENTION_POLICY.md` (§6.6), `CLAUDE.md` (Roles y recuentos) y `docs/TESTING_STRATEGY.md`
- [x] 7.2 `docs/PLAN_DE_CIERRE_2026-10-13.md`: el bloque, su estado, G

## 8. Validación y despliegue

- [x] 8.1 pytest (2502, 9 de ellas contra PostgreSQL), vitest (637), tsc, ESLint, ruff, la construcción del panel y e2e (150) enteros, sobre el código que se commitea. Y la vista del administrador, calculada con este código sobre los 93 eventos de producción en solo lectura: ninguno lleva conversación, el Resumen trae cinco con cinco campos, y los dos CSV van sin seudónimos de persona ni de conversación
- [x] 8.2 Revisión de código antes del commit, una pasada, con 10 hallazgos:
  - Atendidos: la columna «Sesión» y el campo de la conversación, vacíos para el administrador; el recorte duplicado del Resumen; la prueba que no podía fallar (afirmaba que la pestaña no consulta `consents`, con esa consulta sustituida); el motivo de ocultar las sesiones en la bitácora, que ya no es el prefijo de la cola (`CLAUDE.md`, `docs/API_REFERENCE.md`, `docs/BACKEND_SERVICES.md`, `docs/ADMIN_PANEL.md`); la tasa de la tesis inflada por las conversaciones sin historial; la resta entre las cifras de la tesis y la pestaña (sin series por día, y el recuento de quien queda fuera); y el CSV operativo, que ahora lo dice en su nombre.
  - Aceptados y documentados: la tasa del panel puede cambiar al borrar una conversación, porque su denominador son respuestas guardadas (dice cuántas tenía lo borrado, no de quién son los eventos; el requisito lo dice así); el CSV sigue calculando los filtros de las otras pestañas, porque así los reconoce la guarda de `test_datos_de_investigacion.py`.
  - Para después: un tipo propio para la vista del administrador, sin el campo de la conversación (⑨ `contratos-en-las-fronteras`).
- [x] 8.3 Commit `7c00f6c`, CI #129 en verde (2 min 58 s), paso a `master` como `24db49d` (23:16) y comprobación en producción, sin sesión de administrador y sin escribir nada: el panel servido es el de `24db49d` (la versión de Configuración) y trae «Últimos eventos de seguridad», el aviso «Cuenta todos los eventos» y el nombre `seguridad-operativa`; y la vista del administrador, calculada con ese código sobre los 93 eventos de producción en solo lectura, sale sin conversación en ninguno, con cinco eventos de cinco campos en el Resumen y con los dos CSV sin seudónimos de persona ni de conversación
