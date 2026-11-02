## MODIFIED Requirements

### Requirement: El administrador no recibe datos del check-in
Ninguna salida del administrador SHALL leer el check-in de una conversación: ni sus valores (`sessions.checkin_payload`) ni cuándo se respondió (`sessions.checkin_completed_at`). Eso incluye el Resumen, las cuatro pestañas de Métricas (Uso, Bienestar, Rendimiento y Seguridad) y sus CSV. La pestaña Bienestar SHALL quedarse con la Satisfacción, que no es check-in. Los check-ins de la tesis SHALL salir de `backend/scripts/checkins_de_la_tesis.py`, una sola vez al cerrar el estudio, solo de quien entra entonces en la investigación, por participante con una etiqueta sorteada en cada ejecución, en orden, sin fechas y sin texto libre. Cada fila SHALL llevar la primera respuesta, «cómo llegó», y marcar si la persona la ajustó después o la respondió tarde.

#### Scenario: Ninguna consulta del administrador lee el check-in
- **GIVEN** una sesión de base de datos que guarda cada sentencia
- **WHEN** se piden el Resumen, las cuatro pestañas de Métricas y los CSV de las tres pestañas que los tienen
- **THEN** ninguna sentencia nombra `checkin_payload` ni `checkin_completed_at`
- **Verificado por**: `backend/tests/test_checkin_fuera_del_panel.py::TestNingunaConsultaLeeElCheckin`

#### Scenario: El código del panel no nombra el check-in
- **WHEN** se leen los módulos de `backend/app/services/admin/` y `backend/app/routers/admin/`
- **THEN** ninguno nombra las columnas del check-in
- **Verificado por**: `backend/tests/test_checkin_fuera_del_panel.py::test_el_codigo_del_panel_no_nombra_el_checkin`

#### Scenario: Lo que queda en Bienestar y en el Resumen
- **WHEN** se piden la pestaña Bienestar y el Resumen
- **THEN** Bienestar devuelve solo `session_rating_summary`, y el Resumen no lleva `mood_distribution_30d`
- **Verificado por**: `backend/tests/test_checkin_fuera_del_panel.py::TestLoQueQueda`

#### Scenario: Los check-ins de la tesis
- **WHEN** se lanza el script de los check-ins de la tesis
- **THEN** solo salen check-ins de quien entra en la investigación, sus columnas no llevan fechas ni identificadores, cada participante lleva una etiqueta sorteada y sus check-ins van en orden, con la primera respuesta y las marcas `editado` y `tardio`
- **Verificado por**: `backend/tests/test_checkins_de_la_tesis.py` y, con filas de verdad, `backend/tests/postgres/test_checkins_de_la_tesis_en_postgres.py`

#### Scenario: Guarda invertida
- **WHEN** vuelve una lectura del check-in al Resumen, a la pestaña Bienestar o a un CSV, o el script deja de filtrar por la investigación, o vuelve a sacar fechas, o deja de sortear las etiquetas
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones de `tasks.md`, grupos 2 y 3
