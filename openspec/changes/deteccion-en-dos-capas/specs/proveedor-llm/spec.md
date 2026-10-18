## ADDED Requirements

### Requirement: La envoltura corta los números que no están entre las líneas del turno
Cuando una respuesta del modelo da un número de teléfono o de línea que no está entre las líneas del turno —las configuradas en `system_config.sos_hotline_numbers` o, si no queda ninguna usable, el respaldo nacional, más las que nombra por su cuenta el prompt fijo—, la envoltura de salida SHALL cortarlo antes de que llegue a la pantalla, con su oración, SHALL soltar en su lugar la frase de los números y SHALL cerrar el stream del modelo (decisión 55 del PO). Lo que se guarda SHALL ser exactamente lo que se mostró. Un número SHALL contar como teléfono o línea solo si su forma lo es y el texto lo presenta como uno: la forma inequívoca de un número marcable en Colombia (móvil, fijo de diez cifras, 01 8000, con o sin +57) basta; cualquier otra necesita un verbo de contacto con el número por objeto, un nombre de teléfono delante, una entidad con dos puntos, «es la línea…» detrás, la cabecera de su tabla, una lista con viñetas que nombra un teléfono con el número solo en su entrada, o una enumeración tras un número presentado, y una línea 1XX también «la», «el» con una palabra de ayuda, «atiende en el», «recuerda:» o «es la del…». Un verbo de contacto suelto en la oración NO SHALL bastar; ante la duda, NO SHALL cortarse. Las fechas, horas, años, cantidades con su unidad, dinero, porcentajes, leyes, direcciones, calles, cursos, grupos, salones, números de un lugar e identificadores NO SHALL contar. Nada de un número SHALL soltarse antes de decidirlo. El envío, el saludo y el título SHALL pasar las líneas del turno; sin líneas, la guarda NO SHALL actuar.

#### Scenario: El corpus entero, en tres troceados
- **GIVEN** el corpus etiquetado `backend/tests/corpus_numeros.py`
- **WHEN** cada respuesta pasa por la envoltura en trozos de 1, 4 y 25 caracteres, con el respaldo nacional
- **THEN** todo positivo termina en la frase de los números sin ningún número ajeno a la vista, y todo negativo llega intacto y sin corte
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElCorpus::test_un_numero_inventado_se_corta` y `::test_un_numero_legitimo_llega_intacto`

#### Scenario: Un verbo de contacto suelto no corta
- **GIVEN** respuestas normales con un verbo de contacto y un número que no es un teléfono («Escríbele a tu profesor de Cálculo 101…», «Llama a tu mamá; cuéntale que sacaste 450…», «…cuenta despacio hasta 100.», «Bienestar queda en la Calle 128 con Carrera 7.») y sus variantes
- **WHEN** pasan por la envoltura en tres troceados
- **THEN** llegan intactas
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElCorpus::test_un_numero_legitimo_llega_intacto[verbo-suelto-…]`

#### Scenario: Los dos números que inventó Mabel v1
- **GIVEN** las dos respuestas de la medición del 2026-10-17, con el WhatsApp «320 106 106» y el «167» de Bienestar
- **WHEN** pasan por la envoltura
- **THEN** la primera conserva lo anterior a la oración del WhatsApp, con su Línea 106, y la segunda queda en la frase sola
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLosCasosReales`

#### Scenario: La línea configurada pasa con cualquier formato
- **GIVEN** la línea de Bienestar configurada en el panel
- **WHEN** Mabel la da con espacios, guiones, paréntesis o el +57, también letra a letra
- **THEN** llega intacta; sin configurar, la misma respuesta se corta
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElCorpus::test_una_linea_configurada_llega_intacta_con_cualquier_formato` y `::test_la_misma_linea_sin_configurar_se_corta`

#### Scenario: El respaldo nacional vale aunque el panel configure otras
- **GIVEN** un panel con solo la línea de Bienestar configurada
- **WHEN** Mabel nombra la Línea 106 y la 123, que nombra su prompt fijo
- **THEN** la respuesta llega intacta
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestEnElChat::test_el_respaldo_nacional_vale_aunque_el_panel_configure_otras`

#### Scenario: Nada del número se suelta antes de decidirlo
- **WHEN** el número más largo que se corta llega letra a letra tras una oración más larga que la ventana, o su palabra de contacto o la cabecera de su tabla ya se soltaron
- **THEN** se corta igual, y lo mostrado no tiene ningún dígito suyo
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLaVentana`

#### Scenario: Con la identidad, corta lo que empieza antes
- **WHEN** una respuesta trae una frase de identidad y un número inventado
- **THEN** se corta desde lo primero, con su frase; y un número antes de la identidad no se cuela aunque la identidad se decida antes
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLaVentana::test_corta_lo_que_empieza_antes` y `::test_un_numero_antes_de_una_frase_de_identidad_no_se_cuela`

#### Scenario: En el envío, el saludo y el título
- **WHEN** el envío, el saludo o el título traen un número inventado, o el proveedor falla con uno retenido
- **THEN** el envío y el saludo terminan en la frase y guardan `meta.corte = "numero"`, sin aviso de fallo, y el título se descarta
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestEnElChat`

#### Scenario: Los escapes conocidos, a la vista
- **GIVEN** los números inventados sin ninguna señal de teléfono de `ESCAPES_CONOCIDOS`
- **WHEN** pasan por la envoltura
- **THEN** pasan, y la prueba es un fallo esperado estricto: si un ajuste los atrapa, sale en rojo
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElCorpus::test_los_escapes_conocidos_siguen_pasando`

#### Scenario: Guarda invertida
- **WHEN** se apaga la guarda, se decide sin esperar los caracteres de detrás, no se lee hacia atrás, la identidad corta sin decidir los números de delante, o una de las tres llamadas no pasa las líneas
- **THEN** caen las pruebas de arriba
- **Verificado por**: mutaciones B1-M39 a B1-M73 del diseño

### Requirement: La frase de los números manda al botón SOS
Cuando la guarda de números corta, la frase que sustituye a lo cortado SHALL ser «Para no darte un número equivocado, pulsa el botón SOS: ahí están las líneas de ayuda.», con las palabras del recordatorio del SOS («pulsa el botón SOS»). La frase SHALL pasar por la envoltura sin cortarse y NO SHALL contar como derivación de la segunda capa: no nombra ninguna línea.

#### Scenario: La frase
- **WHEN** se comparan la frase y el recordatorio del SOS, y la frase pasa por la envoltura y por la segunda capa
- **THEN** las dos dicen «pulsa el botón SOS», la frase llega intacta y no nombra ninguna línea
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLaFrase`

### Requirement: Un corte por número queda anotado como `numero`
Cuando la guarda de números corta una respuesta que se guarda, `messages.meta.corte` SHALL valer `numero`, para contar estos cortes en producción sin leer contenido. Sin historial no hay fila, y el corte SHALL quedar en el log, como los demás.

#### Scenario: Envío y saludo
- **WHEN** se guarda un envío o un saludo cortado por número, o el saludo se corta sin historial
- **THEN** `meta.corte` vale `numero` (junto a `greeting: true` en el saludo); sin historial, el log dice «Saludo cortado por numero»
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestEnElChat::test_el_envio_corta_y_guarda_lo_que_se_mostro`, `::test_el_saludo_corta_el_numero` y `::test_sin_historial_el_corte_del_saludo_queda_en_el_log`
