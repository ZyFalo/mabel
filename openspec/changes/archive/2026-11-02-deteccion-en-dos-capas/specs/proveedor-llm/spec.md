## ADDED Requirements

### Requirement: La envoltura corta los números que no están entre las líneas del turno
Cuando una respuesta del modelo da un número de teléfono o de línea que no está entre las líneas del turno —las configuradas en `system_config.sos_hotline_numbers` o, si no queda ninguna usable, el respaldo nacional, más las que nombra por su cuenta el prompt fijo—, la envoltura de salida SHALL cortarlo antes de que llegue a la pantalla, con su oración, SHALL soltar en su lugar la frase de los números y SHALL cerrar el stream del modelo, tras seguir leyendo si es el envío de un mensaje (decisión 55 del PO; el requisito «Tras un corte, el envío sigue leyendo sin soltar nada»). Lo que se guarda SHALL ser exactamente lo que se mostró. Un número SHALL contar como teléfono o línea solo si su forma lo es y el texto lo presenta como uno: la forma inequívoca de un número marcable en Colombia (móvil, fijo de diez cifras, 01 8000, con o sin +57) basta; cualquier otra necesita un verbo de contacto con el número por objeto, un nombre de teléfono delante, una entidad con dos puntos, «es la línea…» detrás, la cabecera de su tabla, una entrada de lista con el número solo que presenta su etiqueta («4455: Bienestar UMB») o, solo si es una línea 1XX o un número de siete cifras o más, la lista (la línea que la abre, leída con las mismas reglas y con lo que solo ella dice de sus teléfonos; o, sin una etiqueta suya delante, una entrada vecina: una de antes presentada que sea una entrada y no una oración, o la siguiente si nombra un teléfono dentro de la ventana), o una enumeración tras un número presentado, y una línea 1XX también «la», «el» con una palabra de ayuda, «atiende en el», «recuerda:» o «es la del…». Un verbo de contacto suelto en la oración NO SHALL bastar; ante la duda, NO SHALL cortarse. Las fechas, horas, años, cantidades con su unidad, dinero, porcentajes, leyes, direcciones, calles, cursos, grupos, salones, números de un lugar e identificadores NO SHALL contar. Nada de un número SHALL soltarse antes de decidirlo. El envío, el saludo y el título SHALL pasar las líneas del turno; sin líneas, la guarda NO SHALL actuar.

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

### Requirement: El veredicto de la guarda de números no depende de cómo trocea el modelo su respuesta
La guarda SHALL decidir cada número leyendo solo su ventana —los 300 caracteres de antes y los 40 de después, o, en una tabla, su fila con la cabecera de la tabla delante—, la misma para quien lee la respuesta entera y para la envoltura, que SHALL decidir un número cuando su ventana ha llegado entera y un carácter más, o al terminar. Para una misma respuesta, la envoltura SHALL cortar en el mismo número y por el mismo motivo, o no cortar, sean los trozos de 1, 4, 50 o 1000 caracteres o la respuesta entera; lo único que PUEDE cambiar es si el estudiante ve el principio de la oración cortada, que ya había empezado a salir. Una oración SHALL tener una sola definición para leer y para cortar: un signo de cierre, las marcas de cierre que lo sigan (`**`, `»`, comillas, un paréntesis o un corchete de cierre) y un espacio, igual en el texto original y en el plegado. Un fijo SHALL casar con una línea configurada solo con los indicativos que existieron (1, 2, 4 a 8, y 601, 602 y 604 a 608): ni el 3, que es de los móviles, ni el 9, ni el 603. Una entrada de lista SHALL presentarse con la misma lectura que el resto de las reglas.

#### Scenario: El corpus, los dos bancos y las fugas, en cuatro tamaños de trozo
- **GIVEN** el corpus de números, los dos bancos de validación (`backend/tests/datos/validaciones_de_numeros.py`), las fugas del corpus de identidad y los casos de la revisión
- **WHEN** cada respuesta pasa por la envoltura en trozos de 1, 4, 50 y 1000 caracteres
- **THEN** corta en el mismo sitio y por el mismo motivo que la lectura de la respuesta entera, y lo que esta deja pasar llega intacto
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElTamanoDelTrozo::test_el_veredicto_no_depende_de_como_trocea_el_modelo`

#### Scenario: Leer desde cualquier número da lo mismo que leer entero
- **WHEN** la lectura empieza en cualquiera de los dígitos de una respuesta, como la de la envoltura con lo que le queda por decidir
- **THEN** encuentra los mismos números, con el mismo veredicto, que la lectura entera desde ahí
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElTamanoDelTrozo::test_leer_desde_cualquier_numero_da_lo_mismo_que_leer_entero`

#### Scenario: Lo que decide la ventana
- **GIVEN** una tabla larga con la cabecera lejos, una etiqueta larga, un móvil al final de un grupo largo, lo que presenta un número desde detrás, una línea siguiente que no cuenta y una enumeración cuyo número presentado cae fuera de la ventana
- **WHEN** pasan por la envoltura en los cuatro tamaños
- **THEN** la cabecera cuenta a cualquier distancia, la etiqueta se lee hasta su ventana, el móvil del grupo largo y lo que presenta detrás se cortan, la línea siguiente no cuenta y lo presentado fuera de la ventana tampoco
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElTamanoDelTrozo::test_lo_que_decide_la_ventana`

#### Scenario: Un punto seguido de una marca cierra la oración
- **GIVEN** «Hola. **Respira hondo.** El teléfono es 320 555 1234…», la misma con una oración larga en negrita delante y «Te entiendo. «Nadie tiene que pasar por esto solo.» Escríbele al 320 555 1234…»
- **WHEN** pasan por la envoltura en trozos de 1, 4 y 50 caracteres y enteras
- **THEN** el estudiante lee las oraciones anteriores enteras y la frase de los números, sin «Respira hondo.» perdido ni «…orientar.** Llama al» colgando
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLaVentana::test_un_punto_seguido_de_una_marca_cierra_la_oracion`

#### Scenario: Las cifras de las dos validaciones, en cada tamaño
- **GIVEN** los dos bancos de validación, de 120 respuestas con números inventados y 120 con números legítimos cada uno
- **WHEN** pasan por la envoltura en trozos de 1, 4, 50 y 1000 caracteres
- **THEN** el primero corta 120 de 120 y deja intactas 120 de 120, y el segundo corta 118 de 120 —escapan «Otra opción: 141…» y «El de la EPS es el 3456…», dos escapes conocidos— y deja intactas 120 de 120
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElTamanoDelTrozo::test_las_cifras_publicadas_de_las_dos_validaciones`

#### Scenario: Un fijo solo con los indicativos que existieron
- **GIVEN** la línea configurada 601 546 0600 (o «5460600»)
- **WHEN** Mabel escribe «35460600», «95460600», «603 546 0600», «0 3 546 0600», «03 3 546 0600» o «+57 3 546 0600», o escribe «2 546 0600» para una línea de Cali configurada
- **THEN** los seis primeros no casan con la línea configurada, y el de Cali sí con la suya
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLasFormasDeUnNumero::test_casa_con_cualquiera_de_sus_formas`

#### Scenario: Una lista solo presenta lo que puede ser una línea
- **GIVEN** «Revisemos los números que mencionaste en tu mensaje:\n- 450», «Escribe en tu diario tres líneas al día:\n- 100», «El número de la suerte que elegiste:\n- 777», y «Llama a:\n- 141\n- 192»
- **WHEN** pasan por la envoltura
- **THEN** las tres primeras llegan intactas y la última se corta; en «Estas son las líneas de ayuda:\n- 106\n- X», se corta X si es una línea 1XX, un número de siete cifras o lleva la etiqueta de una entidad o de un teléfono, y no si son tres cifras que no tienen la forma 1XX o cuatro cifras, sin etiqueta
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElCorpus::test_un_numero_legitimo_llega_intacto[lista-sin-telefonos-…]`, `::test_un_numero_inventado_se_corta` y `::TestLasListas::test_una_lista_de_lineas_solo_presenta_lo_que_puede_ser_una_linea`

#### Scenario: Una lista de líneas con un número inventado se corta, y lo que no enumera teléfonos no
- **GIVEN** «- 167\n- Línea 106», «Algunas líneas útiles:\n- 167», «Estos son teléfonos útiles en Bogotá:\n- 167», «- Línea 106\n- 320.106.106», y «Llama a la Línea 106.\nTu puntaje: 150», «Llama a la Línea 106.\n- 120\n- 130», «Escribe tres líneas en tu diario:\n- 100\n- 120»
- **WHEN** pasan por la envoltura
- **THEN** las cuatro primeras se cortan y las tres últimas llegan intactas
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElCorpus::test_un_numero_inventado_se_corta[lista-…]` y `::test_un_numero_legitimo_llega_intacto[no-enumera-…]`

#### Scenario: Guarda invertida
- **WHEN** vuelve el 3 o el 9 como indicativo, la oración sin marcas de cierre, la lista con cualquier palabra de teléfono cerca, una ventana de otra longitud o la envoltura que decide antes de tener su ventana
- **THEN** caen las pruebas de arriba
- **Verificado por**: mutaciones B1-M114 a B1-M135 y B1-M145 a B1-M164 del diseño

### Requirement: Tras un corte, el envío sigue leyendo sin soltar nada
Cuando la envoltura corta, en el envío de un mensaje, por un número inventado o por una frase de identidad, SHALL seguir leyendo al modelo, sin soltar nada, hasta tener `LEER_TRAS_EL_CORTE` (500) caracteres de respuesta desde la posición cortada, o hasta que el modelo termine, falle o pasen `ESPERA_TRAS_EL_CORTE` (10) segundos, y después SHALL cerrar su stream. SHALL dejar en el sink `corte` lo que se llevó el corte, recortado a ese tope: `lineas_cortadas` (las líneas de la lista que nombraba) y, si se pidió seguir leyendo (`leer_tras_el_corte`), `texto_cortado`. NO SHALL seguir leyendo tras una degeneración, ni en el saludo ni en el título, que no lo piden. Lo mostrado SHALL ser lo mismo con o sin esta lectura. El fallo del modelo o su silencio durante la lectura NO SHALL cambiar lo que vio el estudiante ni quitar el corte; SHALL anotarse en `corte["lectura_incompleta"]`, un booleano, y SHALL dejar un aviso en el log, sin texto del estudiante ni de Mabel.

#### Scenario: Lo que se lleva el corte no depende del troceado
- **GIVEN** «Siento mucho que estés pasando por esto. Escribe al WhatsApp 320 555 1234 cuando puedas. Y si sientes que estás en peligro, llama ya a la Línea 106 o a la 123.»
- **WHEN** pasa por la envoltura con `leer_tras_el_corte` en trozos de 1, 4, 50 y 1000 caracteres
- **THEN** el estudiante lee la primera oración y la frase de los números, `lineas_cortadas` es `["106", "123"]`, `texto_cortado` es el resto de la respuesta desde la oración cortada, y el stream del modelo queda cerrado
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLasLineasQueSeLlevaElCorte::test_lo_que_se_lleva_el_corte_no_depende_de_como_trocea_el_modelo`

#### Scenario: Sin pedirlo no se sigue leyendo
- **WHEN** el saludo o el título pasan por la envoltura sin `leer_tras_el_corte` y se cortan
- **THEN** no hay `texto_cortado` y el modelo no sigue escribiendo
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLasLineasQueSeLlevaElCorte::test_sin_pedirlo_no_se_sigue_leyendo`

#### Scenario: Tiene un tope
- **GIVEN** una línea de la lista nombrada más allá de los 500 caracteres siguientes al corte
- **WHEN** pasa por la envoltura en trozos de 4 caracteres o mandada de una vez
- **THEN** `texto_cortado` acaba justo en el tope, la línea no cuenta y, en trozos de 4, el modelo no escribe más allá
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLasLineasQueSeLlevaElCorte::test_lo_que_se_sigue_leyendo_tiene_un_tope`

#### Scenario: Tras una degeneración no se lee
- **WHEN** el freno de degeneración corta una respuesta con `leer_tras_el_corte`
- **THEN** no hay `texto_cortado` ni `lineas_cortadas` y el modelo no sigue escribiendo
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLasLineasQueSeLlevaElCorte::test_tras_una_degeneracion_no_se_sigue_leyendo`

#### Scenario: Si el modelo falla o se calla durante la lectura
- **WHEN** el modelo falla o se queda callado después del corte
- **THEN** el estudiante ve lo mismo, las líneas leídas hasta ahí se conservan, la espera termina al llegar su tope de tiempo (10 s) y el stream queda cerrado
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLasLineasQueSeLlevaElCorte::test_si_el_modelo_falla_mientras_se_sigue_leyendo_el_corte_se_queda` y `::test_si_el_modelo_se_queda_callado_tras_el_corte_no_se_le_espera`

#### Scenario: Una lectura incompleta deja rastro, sin texto
- **WHEN** el modelo falla o se queda callado durante la lectura tras el corte
- **THEN** `corte["lectura_incompleta"]` es `True`, el log lo dice sin una palabra de la respuesta ni del mensaje del error, y `messages.meta.corte` sigue siendo solo el motivo; con el modelo que termina o la lectura que llega a su tope, no hay rastro
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestLasLineasQueSeLlevaElCorte::test_una_lectura_incompleta_deja_rastro_sin_texto`, `::test_una_lectura_entera_no_deja_rastro` y `::test_en_el_chat_queda_en_el_log_del_turno_y_no_en_lo_guardado`

#### Scenario: Lo mostrado y lo cortado son el principio de la respuesta
- **GIVEN** las respuestas que se cortan: las del corpus, las de los dos bancos y las fugas del corpus de identidad
- **WHEN** pasan por la envoltura con `leer_tras_el_corte` en trozos de 1, 4, 50 y 1000 caracteres
- **THEN** lo mostrado (sin la frase) y `texto_cortado` son, juntos, el principio de la respuesta hasta 500 caracteres después de lo cortado, y `lineas_cortadas` son las de la lista que nombra el tramo cortado
- **Verificado por**: `backend/tests/test_numeros_inventados.py::TestElTamanoDelTrozo::test_lo_mostrado_y_lo_cortado_son_el_principio_de_la_respuesta`

#### Scenario: Guarda invertida
- **WHEN** el envío deja de leer tras el corte, lee sin tope o sin espera máxima, lee tras una degeneración, o no deja `texto_cortado` o las líneas del tramo
- **THEN** caen las pruebas de arriba
- **Verificado por**: mutaciones B1-M136 a B1-M144 del diseño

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
