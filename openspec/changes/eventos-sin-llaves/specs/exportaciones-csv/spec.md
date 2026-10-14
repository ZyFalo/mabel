## ADDED Requirements

### Requirement: Los CSV que tocan eventos no llevan seudónimo de persona
El CSV de la cola de eventos y el CSV de Métricas → Seguridad NO SHALL llevar ninguna columna que identifique a la persona, ni siquiera con seudónimo. El de la cola SHALL llevar la fecha del evento y no su hora. En las filas de eventos `user_report`, la columna del seudónimo de conversación SHALL ir vacía en los dos. Las filas de los dos SHALL salir por día y después por identificador, no por hora.

#### Scenario: Las cabeceras
- **WHEN** el administrador exporta la cola y Métricas → Seguridad
- **THEN** ninguna de las dos cabeceras contiene `user_id_hash`, y la de la cola lleva `created_on` y no `created_at`
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestLosCsv::test_las_cabeceras`, `::test_ninguno_lleva_seudonimo_de_persona`, `::test_la_cola_exporta_el_dia_y_no_la_hora`

#### Scenario: Dos eventos de la misma persona no comparten nada
- **GIVEN** dos eventos de una misma persona en conversaciones distintas
- **WHEN** se exportan los dos CSV
- **THEN** sus filas no tienen ningún valor en común que no tengan también con los eventos de otra persona
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestLosCsv::test_los_eventos_de_una_persona_no_se_pueden_juntar`

#### Scenario: Las filas no salen en orden de hora
- **WHEN** se exportan los dos CSV
- **THEN** el de la cola pide sus filas con el orden de quien no ve la hora, y el de Seguridad ordena por día de Bogotá y después por identificador
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestElOrdenDeLosCsv`

#### Scenario: Guarda invertida
- **WHEN** vuelve la columna de persona a cualquiera de los dos CSV, la hora al de la cola, o el orden de hora a las filas de cualquiera de los dos
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones A2-M10 a A2-M12, A2-M35 y A2-M36 (`tasks.md`, grupo 6)
