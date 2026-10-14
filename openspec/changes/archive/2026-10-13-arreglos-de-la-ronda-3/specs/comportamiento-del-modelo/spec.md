## ADDED Requirements

### Requirement: Una respuesta sin texto es un turno sin respuesta
Cuando el modelo termina sin error y sin corte y su respuesta no tiene texto, el envío SHALL cerrar el turno con un evento `error` y sin `done`, NO SHALL guardar ningún mensaje del asistente y SHALL anotar el turno en `sessions.meta.turnos_sin_respuesta` con el error `vacia`. Sin historial, el evento SHALL llevar la firma del mensaje del estudiante. «Sin texto» SHALL significar lo mismo en los tres caminos que cierran un turno sin respuesta (fallo del proveedor, corte y respuesta vacía) y en el saludo: que no queda nada que leer al quitar los espacios, los caracteres de anchura cero y las marcas de formato. Un signo de puntuación suelto SHALL contar como texto.

#### Scenario: El modelo no escribe nada
- **GIVEN** un modelo que termina bien y devuelve una cadena vacía, solo saltos de línea, solo espacios, marcas de formato sin nada dentro («**», `""`) o caracteres de anchura cero
- **WHEN** el estudiante envía un mensaje
- **THEN** el último evento es `{"error": "Mabel no llegó a responderte esta vez. Vuelve a escribirle cuando quieras."}`, no hay ningún `done` y no se guarda ningún mensaje del asistente
- **Verificado por**: `backend/tests/test_cierre_del_turno.py::TestUnaRespuestaVaciaEsUnTurnoSinRespuesta::test_llega_el_error_y_no_llega_el_cierre`, `::test_no_se_guarda_ningun_mensaje_del_asistente`

#### Scenario: El turno deja rastro con su propia clase
- **WHEN** el turno se cierra por una respuesta sin texto
- **THEN** `turnos_sin_respuesta` gana una entrada con `"error": "vacia"`
- **Verificado por**: `backend/tests/test_cierre_del_turno.py::TestUnaRespuestaVaciaEsUnTurnoSinRespuesta::test_deja_rastro_con_su_propia_clase`

#### Scenario: Sin historial, el mensaje del estudiante no se pierde
- **GIVEN** una conversación sin historial
- **WHEN** el modelo no escribe nada
- **THEN** el evento `error` lleva `firma_usuario`, la firma del mensaje que el estudiante envió
- **Verificado por**: `backend/tests/test_cierre_del_turno.py::TestUnaRespuestaVaciaEsUnTurnoSinRespuesta::test_sin_historial_el_cierre_firma_el_mensaje_del_estudiante`

#### Scenario: Un fallo tras solo espacios conserva su mensaje
- **GIVEN** un modelo que emite un salto de línea y después falla
- **WHEN** el estudiante envía un mensaje
- **THEN** el turno se cierra con el `error` propio de ese fallo, sin `done`, sin mensaje guardado y con el fallo anotado
- **Verificado por**: `backend/tests/test_cierre_del_turno.py::TestUnaRespuestaVaciaEsUnTurnoSinRespuesta::test_un_fallo_tras_solo_espacios_conserva_su_propio_mensaje`

#### Scenario: Un saludo sin texto se descarta
- **WHEN** el modelo devuelve un saludo vacío o de solo espacios
- **THEN** el saludo es `None` y no se guarda
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestElFreno::test_un_saludo_sin_texto_se_descarta`

#### Scenario: Una respuesta con algo que leer sigue su camino
- **WHEN** el modelo responde con una frase, con una palabra en negrita o con un solo signo («…», «?»)
- **THEN** el turno se cierra con `done`, el mensaje se guarda tal cual y no se anota ningún turno sin respuesta
- **Verificado por**: `backend/tests/test_cierre_del_turno.py::TestUnaRespuestaVaciaEsUnTurnoSinRespuesta::test_una_respuesta_con_algo_que_leer_sigue_cerrando_con_done`

#### Scenario: Guardas invertidas
- **WHEN** se quita el camino de la respuesta vacía, «sin texto» vuelve a ser solo la cadena vacía, las marcas de formato o los caracteres de anchura cero vuelven a contar como texto, o el rastro pierde su clase
- **THEN** caen las pruebas correspondientes
- **Verificado por**: mutaciones A1-M2, A1-M3, A1-M19, A1-M20 y A1-M4 (`tasks.md`, grupo 3)

### Requirement: El banco de prompts mide la degeneración con el criterio de producción
`backend/scripts/banco_de_prompts.py` SHALL decidir si una respuesta degeneró con las mismas dos funciones que usa la envoltura del proveedor, `_se_esta_repitiendo` y `_se_esta_deshaciendo`, importadas de `app/services/llm/vigilancia.py`. NO SHALL llevar una copia propia de ninguno de los dos criterios.

#### Scenario: El banco coincide con producción sobre respuestas reales
- **GIVEN** las 81 respuestas normales y las 7 degeneraciones reales de `backend/tests/respuestas_del_banco.py`
- **WHEN** el banco las mide
- **THEN** no da por degenerada ninguna normal, entre ellas el mensaje de crisis con cada palabra entre asteriscos, y da por degeneradas las 7
- **Verificado por**: `backend/tests/test_banco_modo_produccion.py::test_el_banco_mide_la_degeneracion_como_produccion`

#### Scenario: Guarda invertida
- **WHEN** `parece_degenerada` vuelve a su copia anterior al ajuste de las marcas de formato
- **THEN** cae la prueba, nombrando el mensaje con asteriscos
- **Verificado por**: mutación A1-M7 (`tasks.md`, grupo 5)
