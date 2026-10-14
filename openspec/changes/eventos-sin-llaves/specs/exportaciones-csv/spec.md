## ADDED Requirements

### Requirement: Los CSV que tocan eventos no llevan seudónimo de persona
El CSV de la cola de eventos y el CSV de Métricas → Seguridad NO SHALL llevar ninguna columna que identifique a la persona, ni siquiera con seudónimo. El de la cola SHALL llevar la fecha del evento y no su hora. En las filas de eventos `user_report`, la columna del seudónimo de conversación SHALL ir vacía en los dos.

#### Scenario: Las cabeceras
- **WHEN** el administrador exporta la cola y Métricas → Seguridad
- **THEN** ninguna de las dos cabeceras contiene `user_id_hash`, y la de la cola lleva `created_on` y no `created_at`
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestLosCsv::test_las_cabeceras`

#### Scenario: Dos eventos de la misma persona no comparten nada
- **GIVEN** dos eventos de una misma persona en conversaciones distintas
- **WHEN** se exportan los dos CSV
- **THEN** sus filas no tienen ningún valor en común que no tengan también con los eventos de otra persona
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestLosCsv::test_los_eventos_de_una_persona_no_se_pueden_juntar`

#### Scenario: Guarda invertida
- **WHEN** vuelve la columna de persona a cualquiera de los dos CSV, o la hora al de la cola
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones (`tasks.md`, grupo 6)

### Requirement: Métricas → Seguridad dice cuántas personas tuvieron eventos
La pestaña Seguridad SHALL entregar cuántas personas distintas tuvieron al menos un evento en el rango elegido, contando solo a quien entra en la investigación. SHALL ser una cifra, no una lista.

#### Scenario: Cuenta personas, no eventos
- **GIVEN** tres eventos de una persona y uno de otra, las dos con consentimiento para investigación, y uno de una tercera sin él
- **WHEN** se pide la pestaña Seguridad de ese rango
- **THEN** la cifra es 2
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestLaCifraAgregada`

#### Scenario: Guarda invertida
- **WHEN** la cifra pasa a contar eventos, o deja de aplicar el filtro de la investigación
- **THEN** cae la prueba
- **Verificado por**: mutaciones (`tasks.md`, grupo 6)
