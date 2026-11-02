## MODIFIED Requirements

### Requirement: La pestaña Seguridad cuenta todos los eventos
La pestaña Seguridad de Métricas y su CSV SHALL contar todos los eventos del rango, sin el filtro de la investigación: la tasa de respuestas con señal de riesgo (numerador y denominador), las claves más frecuentes y las filas del CSV. Ninguna de sus consultas SHALL filtrar por la persona del evento. El denominador de la tasa SHALL contar las respuestas de Mabel sin el saludo con que abre la conversación (`meta.greeting`, con `IS DISTINCT FROM`): el saludo no responde a ningún mensaje. Las cifras de seguridad de la tesis SHALL salir de `backend/scripts/cifras_de_seguridad_de_la_tesis.py`, que sí filtra por la investigación, una sola vez al cerrar el estudio, y su tasa SHALL dejar fuera los saludos igual.

#### Scenario: Ninguna consulta filtra por la persona
- **WHEN** se piden la pestaña Seguridad y su CSV
- **THEN** ninguna sentencia sobre `safety_events` ni sobre las respuestas de Mabel lleva el filtro de la investigación
- **Verificado por**: `backend/tests/test_eventos_sueltos.py::TestSeguridadOperativa::test_ninguna_consulta_de_seguridad_filtra_por_la_persona`

#### Scenario: El saludo no cuenta en la tasa
- **WHEN** se compilan las consultas de la tasa de la pestaña y del guion de la tesis
- **THEN** el denominador lleva `(messages.meta ->> 'greeting') IS DISTINCT FROM 'true'` y el numerador no
- **Verificado por**: `backend/tests/test_tasa_sin_saludos.py`

#### Scenario: Las cifras de la tesis sí filtran
- **WHEN** se lanza el script de las cifras de la tesis
- **THEN** sus consultas sobre eventos y respuestas solo cuentan a quien entra en la investigación, y su salida no lleva identificadores
- **Verificado por**: `backend/tests/test_cifras_de_seguridad_de_la_tesis.py`

#### Scenario: Guarda invertida
- **WHEN** vuelve el filtro de la investigación a la pestaña o a su CSV, o el saludo vuelve al denominador de una de las dos tasas
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones de `eventos-sueltos` (grupo 3) y D1P-M37 de `repaso-del-panel`
