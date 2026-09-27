## MODIFIED Requirements

### Requirement: Tablas operativas (patrón canónico SafetyEvents)

Las páginas tabulares del panel (Usuarios, Reportes y la Bitácora, y la vista de lista de Eventos de seguridad) SHALL listar con `DataTable`, filtrar con `FilterBar` y `RangoDeFechas`, paginar con `Pagination` y pedir sus datos con `useListadoAdmin`. La página de calificaciones de empatía se retiró el 2026-09-13 y no forma parte del panel.

Los estados, motivos, acciones y roles de sus filas SHALL pintarse con `Chip`:
- el tono dice qué reclama un estado: `pendiente`, `enCurso`, `resuelto` o `neutro`;
- el color distingue una categoría;
- el fondo es de nivel 50, el borde de nivel 200 y el texto de nivel 700, salvo el azul de información y el gris neutro, que usan texto de nivel 600;
- cada combinación alcanza 4,5:1.

La severidad SHALL pintarse con `DistintivoDeSeveridad`, con `role="img"` y un nombre accesible que dice el nivel con su palabra.

Reportes, Eventos de seguridad y la Bitácora SHALL ofrecer «Exportar CSV». Cada columna del CSV que identifica a una persona, una sesión o un evento SHALL salir seudonimizada con HMAC-SHA256, truncado a 16 caracteres hexadecimales y con la clave del despliegue, en el espacio de seudónimos propio de esa exportación.

Toda mutación de una fila de estas páginas SHALL escribir una fila en `audit_logs`, con quien la hizo como actor: el estado de un reporte o de un evento de seguridad (`review_report` y `review_safety_event`), y deshabilitar, reactivar o eliminar una cuenta, o cambiar su grupo o su rol. Ninguna fila SHALL mostrar el contenido de un mensaje del estudiante (D-03).

#### Scenario: Estado y severidad de un evento en la cola

- **GIVEN** un evento `active` de severidad 4
- **WHEN** el administrador abre la vista de lista de Eventos de seguridad
- **THEN** su estado dice «Sin revisar», y su severidad es un elemento con `role="img"` cuyo nombre empieza por «4 — Alta»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/severidad-en-el-panel.test.tsx`, caso «la cola, Reportes y el Resumen nombran el nivel con su palabra» (por crear), y `frontend/src/pages/admin/__pruebas__/estados-de-eventos-en-el-panel.test.tsx`, caso «la cola de crisis dice «Sin revisar» y «Revisado»» (existente)

#### Scenario: Las piezas comunes

- **WHEN** se recorre el código de Usuarios, Reportes, Eventos de seguridad y la Bitácora
- **THEN** las cuatro importan `DataTable`, `FilterBar`, `RangoDeFechas`, `Pagination` y `useListadoAdmin`, y ninguna define su propia píldora ni su propio distintivo de severidad
- **Verificado por**: `frontend/src/test/capa-compartida-del-panel.test.ts`, casos «las páginas tabulares usan las piezas comunes» y «ninguna pantalla del panel conserva su propia píldora» (por crear)

#### Scenario: Exportar CSV seudonimiza

- **WHEN** el administrador exporta la cola de crisis
- **THEN** las columnas del estudiante y de la sesión llevan el seudónimo HMAC de 16 caracteres del espacio de eventos, y ningún identificador en claro
- **Verificado por**: `backend/tests/test_espacios_de_seudonimos.py::TestLoQueSaleEnElCsv::test_la_cola_de_crisis_firma_en_eventos`, `backend/tests/test_seudonimos_de_exportacion.py::TestSigueSirviendoParaLoQueSeCreo::test_mantiene_los_16_caracteres_del_formato_anterior` y `::TestNoSePuedePrecalcular::test_el_ataque_que_funcionaba_ya_no_acierta` (existentes)

#### Scenario: Cambiar el estado deja rastro en la bitácora

- **GIVEN** un reporte `open`, un evento `active` y una cuenta de estudiante deshabilitada
- **WHEN** el administrador pasa el reporte a `triaged`, pasa el evento a `reviewed` o reactiva la cuenta
- **THEN** se escribe exactamente una fila en `audit_logs` (`review_report`, `review_safety_event` o `enable_user`), con el administrador como actor
- **Verificado por**: `backend/tests/test_mutaciones_del_panel_dejan_rastro.py::test_la_mutacion_deja_una_fila` (por crear; parametrizada: `reporte`, `evento` y `reactivar`)

#### Scenario: Las mutaciones de una cuenta dejan rastro

- **WHEN** el administrador deshabilita o elimina una cuenta de estudiante, le asigna un grupo o le concede el rol de revisión clínica
- **THEN** se escribe su fila: `disable_user`, `delete_user`, `update_cohort` o `grant_clinical_reviewer`
- **Verificado por**: `backend/tests/test_staff_account_protection.py::TestDeshabilitar::test_un_estudiante_si_se_deshabilita`, `::TestEliminar::test_un_estudiante_deshabilitado_si_se_elimina_y_deja_rastro`, `::TestCohorte::test_la_asignacion_individual_a_un_estudiante_funciona_y_se_audita` y `::TestCambioDeRol::test_conceder_y_retirar_quedan_como_acciones_distintas` (existentes)

#### Scenario: Ninguna fila muestra el mensaje

- **WHEN** se construye una fila de Reportes o de la cola de crisis
- **THEN** no lleva el contenido del mensaje
- **Verificado por**: `backend/tests/test_admin_no_message_content.py::TestEsquemasAdmin::test_el_item_de_reportes_lleva_el_id_del_mensaje_pero_no_el_mensaje`, `::TestEsquemasAdmin::test_el_item_de_eventos_de_seguridad_no_lleva_campo_de_contenido` y `::TestElCodigoNoTocaLaColumna::test_ningun_archivo_de_admin_referencia_message_content` (existentes)

#### Scenario: Guarda invertida

- **WHEN** una página tabular vuelve a su propia píldora o a su propio distintivo de severidad, una revisión o una reactivación deja de escribir su fila en la bitácora, o la exportación de la cola vuelve a escribir el identificador en claro
- **THEN** falla la prueba del caso afectado
- **Verificado por**: mutaciones M12, M15, M23, M23b, M23c y M24 del diseño
