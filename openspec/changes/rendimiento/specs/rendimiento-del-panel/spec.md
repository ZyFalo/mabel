## ADDED Requirements

### Requirement: El listado de usuarios hace las mismas consultas sea cual sea el tamaño de la página
`GET /api/v1/admin/users` SHALL resolver una página con un número fijo de consultas, que no dependa de cuántos usuarios contenga: como mucho 5 sin filtro de consentimiento y como mucho 4 con él. El estado de consentimiento, el total de conversaciones y la fecha de la última de cada usuario SHALL ser los mismos que hoy, y el estado SHALL calcularse con la misma regla (`_derive_consent_status`) que la ficha. El correo SHALL seguir saliendo enmascarado.

#### Scenario: Tres usuarios o treinta
- **GIVEN** una página con 3 usuarios y otra con 30, sin filtro de consentimiento y con él
- **WHEN** se piden las dos
- **THEN** las dos ejecutan el mismo número de sentencias, como mucho 5 sin filtro y 4 con él (hoy, 9 frente a 63 sin filtro)
- **Verificado por**: `backend/tests/test_consultas_del_listado_de_usuarios.py::test_el_listado_hace_las_mismas_consultas_con_3_que_con_30` (parametrizada: `sin-filtro` y `con-filtro`)

#### Scenario: Los mismos valores que hoy
- **GIVEN** una base PostgreSQL con estudiantes en los cuatro estados de consentimiento (`ok`, `no_consent`, `revoked` y `new_version_required`), uno con dos consentimientos, estudiantes sin conversaciones y cuentas de personal
- **WHEN** se lista sin filtro, con cada filtro de consentimiento y en varias páginas
- **THEN** cada fila trae el estado, el total de conversaciones, la última conversación y el correo enmascarado que se esperan de los datos sembrados, y `total` coincide
- **Verificado por**: `backend/tests/postgres/test_listado_de_usuarios_en_postgres.py::test_el_listado_da_los_mismos_estados_y_totales` (marca `postgres`), escrita antes del arreglo y en verde con el código de hoy

#### Scenario: Guarda invertida
- **WHEN** se vuelve a pedir el consentimiento o las conversaciones usuario por usuario, en cualquiera de los dos caminos, o el último consentimiento pasa a ser el más antiguo
- **THEN** falla la prueba de las consultas del camino afectado, o la de los valores
- **Verificado por**: mutaciones M10, M11 y M12 del diseño

### Requirement: Reportes y cola de crisis se exportan con una sola consulta
Las exportaciones CSV de reportes y de la cola de crisis SHALL leer sus filas con una sola consulta, con los mismos filtros y el mismo orden que su listado, sin OFFSET y sin contar filas. Para los mismos datos, el archivo SHALL salir idéntico byte a byte al de hoy. La fila `export_data` SHALL seguir escribiéndose en el mismo momento y registrando cuántas filas salieron, y cada identificador SHALL seguir firmándose en el espacio de seudónimos de su exportación.

#### Scenario: La consulta
- **WHEN** se exporta cualquiera de las dos, con cualquier combinación de filtros
- **THEN** se ejecuta una sola sentencia que lee filas, sin `OFFSET` y sin `count(*)`, con el `ORDER BY` de su listado
- **Verificado por**: `backend/tests/test_exportaciones_sin_offset.py::test_reportes_y_cola_leen_en_una_sola_consulta` (parametrizada por exportación)

#### Scenario: Idénticas byte a byte
- **GIVEN** 250 filas en PostgreSQL con empates de fecha, y en la cola también de estado y de severidad, incluida alguna severidad ilegible
- **WHEN** se exportan los reportes, la cola de crisis y la bitácora
- **THEN** cada CSV coincide byte a byte con el que se espera de los datos sembrados, y la fila `export_data` de reportes y cola registra 250 filas
- **Verificado por**: `backend/tests/postgres/test_exportaciones_por_clave.py::test_las_exportaciones_salen_identicas_byte_a_byte` (parametrizada: `reportes`, `cola-de-crisis` y `bitacora`; marca `postgres`), escrita antes del arreglo y en verde con el código de hoy

#### Scenario: Guarda invertida de la privacidad
- **WHEN**, con los dobles de las pruebas ya adaptados al método nuevo, la cola de crisis firma en el espacio de investigación o la bitácora deja de ocultar el destino de la ficha que abre el revisor
- **THEN** fallan las pruebas de R-1 que lo vigilan
- **Verificado por**: mutación M18 del diseño, sobre `backend/tests/test_espacios_de_seudonimos.py::TestLoQueSaleEnElCsv::test_la_cola_de_crisis_firma_en_eventos` y `backend/tests/test_bitacora_para_el_administrador.py::TestElCsv::test_la_ficha_que_abre_el_revisor_sale_oculta`

#### Scenario: Guarda invertida
- **WHEN** una de las dos vuelve a recorrer páginas de `list_with_filters`, o la cola se exporta en otro orden
- **THEN** falla la prueba de la consulta, o la de los bytes
- **Verificado por**: mutaciones M13 y M17 del diseño

### Requirement: El panel solo consulta por su cuenta con la pestaña visible
El refresco periódico del Resumen (cada 30 s) y el del contador del menú del panel (cada 60 s) SHALL ejecutarse solo mientras `document.visibilityState` sea `visible`. Al volver a estar visible la pestaña, cada uno SHALL consultar en el acto y reanudar su intervalo. La carga que hace cada página al abrirse SHALL seguir como hoy.

#### Scenario: Pestaña visible
- **GIVEN** el Resumen abierto en una pestaña visible
- **WHEN** pasan 5 minutos
- **THEN** el Resumen consulta cada 30 s y el contador del menú cada 60 s, como hoy
- **Verificado por**: `frontend/src/hooks/__pruebas__/sondeo-visible.test.tsx`, caso «con la pestaña visible consulta en cada intervalo»

#### Scenario: Pestaña oculta
- **GIVEN** el Resumen abierto
- **WHEN** la pestaña se oculta y pasan 5 minutos
- **THEN** no sale ninguna petición a `/admin/dashboard`: ni la del Resumen ni la del contador del menú
- **Verificado por**: `sondeo-visible.test.tsx`, caso «con la pestaña oculta no consulta», y `frontend/src/pages/admin/__pruebas__/resumen-con-la-pestana-oculta.test.tsx`, casos «el Resumen no consulta con la pestaña oculta» y «los contadores del menú no consultan con la pestaña oculta»

#### Scenario: Vuelta a la pestaña
- **GIVEN** la pestaña oculta durante 5 minutos
- **WHEN** vuelve a estar visible
- **THEN** el Resumen y el contador consultan en ese instante, y siguen con su intervalo desde ahí
- **Verificado por**: `sondeo-visible.test.tsx`, caso «al volver refresca en el acto y reanuda»

#### Scenario: Guarda invertida
- **WHEN** el hook pierde la guarda de visibilidad, deja de consultar al volver, o el Resumen o el menú vuelven a su propio `setInterval`
- **THEN** falla el caso afectado
- **Verificado por**: mutaciones M19, M20, M21 y M22 del diseño
