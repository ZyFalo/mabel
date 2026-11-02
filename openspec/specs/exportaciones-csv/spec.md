# exportaciones-csv Specification

## Purpose
Las exportaciones CSV del panel: con qué clave se seudonimizan y qué hacen cuando falta. Creada al archivar `red-de-pruebas-y-ci` (2026-09-26).
## Requirements
### Requirement: Ninguna exportación CSV empieza sin clave de seudónimos
Las cuatro exportaciones CSV del panel (métricas, bitácora, cola de crisis y reportes) SHALL comprobar que existe la clave de seudónimos antes de abrir el flujo de respuesta, y SHALL responder con error sin enviar ninguna fila si no existe.

#### Scenario: Exportación sin clave
- **GIVEN** un entorno sin clave de seudónimos
- **WHEN** el administrador pide cualquiera de las cuatro exportaciones
- **THEN** la respuesta es un error y no contiene ninguna fila
- **Verificado por**: `backend/tests/test_exportaciones_sin_clave.py::test_ninguna_exportacion_empieza_sin_clave` (parametrizada por ruta)

#### Scenario: Ninguna exportación queda fuera de la prueba
- **WHEN** aparece en cualquier router una ruta cuyo path termina en `.csv`
- **THEN** la prueba de la clave la cubre, o falla nombrándola; en métricas se prueban las cinco pestañas
- **Verificado por**: `backend/tests/test_exportaciones_sin_clave.py::test_todas_las_exportaciones_csv_estan_cubiertas` (mutación M16: una exportación nueva sin cubrir)

#### Scenario: Guarda invertida
- **WHEN** se quita la llamada a `exigir_clave()` de cualquiera de las cuatro rutas
- **THEN** falla el caso de esa ruta
- **Verificado por**: mutación M8 del diseño, una vez por ruta

### Requirement: Los CSV que tocan eventos no llevan seudónimo de persona
El CSV de la cola de eventos y el CSV de Métricas → Seguridad NO SHALL llevar ninguna columna que identifique a la persona ni a la conversación de un evento, ni siquiera con seudónimo. El de la cola SHALL llevar la fecha del evento y no su hora. Las filas de los dos SHALL salir por día y después por identificador, no por hora. El de Seguridad SHALL llevar todos los eventos del rango, sin el filtro de la investigación.

#### Scenario: Las cabeceras
- **WHEN** el administrador exporta la cola y Métricas → Seguridad
- **THEN** ninguna de las dos cabeceras contiene `user_id_hash` ni `session_id_hash`, y la de la cola lleva `created_on` y no `created_at`
- **Verificado por**: `backend/tests/test_eventos_sin_llaves.py::TestLosCsv::test_las_cabeceras`, `::test_ninguno_lleva_seudonimo_de_persona`, `::test_la_cola_exporta_el_dia_y_no_la_hora`, y `backend/tests/test_eventos_sueltos.py::TestNingunEventoLlevaConversacion::test_ningun_csv_lleva_seudonimo_de_conversacion`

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
- **WHEN** vuelve la columna de persona o la de conversación a cualquiera de los dos CSV, la hora al de la cola, el orden de hora a las filas, o el filtro de la investigación al de Seguridad
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones A2-M10 a A2-M12, A2-M35 y A2-M36 (`openspec/changes/archive/2026-10-13-eventos-sin-llaves/tasks.md`) y las de `tasks.md` de este cambio, grupos 2 y 3

### Requirement: Ningún CSV lleva datos del check-in
`GET /admin/metrics/export.csv` SHALL admitir solo las pestañas `usage`, `technical` y `safety`; con `tab=wellbeing` o con `tab=study` SHALL responder 422. Ninguna de esas exportaciones SHALL llevar el check-in. Los check-ins de la tesis salen de `backend/scripts/checkins_de_la_tesis.py`, al cierre.

#### Scenario: El CSV de Bienestar ya no existe
- **WHEN** el administrador pide el CSV con `tab=wellbeing`
- **THEN** recibe 422 y no se escribe ninguna fila `export_data`
- **Verificado por**: `backend/tests/test_checkin_fuera_del_panel.py::TestLoQueQueda::test_el_csv_de_bienestar_ya_no_existe`

#### Scenario: El CSV de Estudio ya no existe
- **WHEN** el administrador pide el CSV con `tab=study`
- **THEN** recibe 422 y no se escribe ninguna fila `export_data`
- **Verificado por**: `backend/tests/test_retiro_del_estudio.py::TestElCsvDeEstudio` (cambio `retiro-del-estudio`, decisión 63 del PO)

#### Scenario: Las demás pestañas siguen
- **WHEN** se piden los CSV de Uso, Rendimiento y Seguridad
- **THEN** cada uno tiene su cabecera de siempre
- **Verificado por**: `backend/tests/test_exportaciones_sin_clave.py`

