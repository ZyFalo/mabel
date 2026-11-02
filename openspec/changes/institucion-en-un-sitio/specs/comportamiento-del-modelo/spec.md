## ADDED Requirements

### Requirement: El prompt de sistema de cada motor nombra a la institución desde su archivo, sin cambiar un byte
Los prompts de sistema de Mabel (`MABEL_GEMMA4_SYSTEM_PROMPT`, el de Mabel-Gemma4 v1, y `MABEL_GENERICO_SYSTEM_PROMPT`, el de los demás motores) SHALL componer los nombres de la institución con los valores de `INSTITUCION` (`backend/app/core/institucion.py`) y NO SHALL escribirlos. Con la institución de hoy, el texto de cada prompt SHALL ser idéntico, byte a byte, al que el servidor enviaba antes de este cambio. El prompt de Mabel-Gemma4 v1 (decisión 38 del PO) SHALL seguir siendo el texto exacto con el que se entrenó el modelo.

#### Scenario: El prompt fijo de Mabel v1 es el de hoy
- **GIVEN** `backend/tests/datos/prompt_fijo_mabel_v1.txt`, capturado del código anterior al cambio
- **WHEN** se compara con `MABEL_GEMMA4_SYSTEM_PROMPT`
- **THEN** los bytes son idénticos; si no lo son, el mensaje de la prueba dice que el modelo se entrenó con el texto de la UMB y qué hacer si se cambió la institución a propósito
- **Verificado por**: `backend/tests/test_la_institucion_del_servidor.py::TestLosTextosNoCambian::test_el_prompt_fijo_de_mabel_v1_es_el_de_hoy`

#### Scenario: El prompt genérico es el de hoy
- **GIVEN** `backend/tests/datos/prompt_generico.txt`
- **WHEN** se compara con `MABEL_GENERICO_SYSTEM_PROMPT`
- **THEN** los bytes son idénticos
- **Verificado por**: `backend/tests/test_la_institucion_del_servidor.py::TestLosTextosNoCambian::test_el_prompt_generico_es_el_de_hoy`

#### Scenario: Guarda invertida
- **WHEN** la oficina de bienestar del archivo pierde su nombre, o el prompt fijo escribe «de UMB» donde decía «de la UMB», o el genérico cambia un espacio (C2-M8 a C2-M10)
- **THEN** cae la prueba del prompt correspondiente
- **Verificado por**: mutaciones C2-M8 a C2-M10 de `design.md`

### Requirement: La guarda de números no cambia al mover las líneas de respaldo
La guarda de números (decisión 55) SHALL dejar pasar las líneas configuradas del turno más la 106, la 123 y la 155 del prompt fijo (decisión 68), y las líneas de respaldo que usa SHALL construirse desde `INSTITUCION.lineas_de_respaldo` con los mismos valores y el mismo orden que antes. `_LINEAS_DE_CRISIS_POR_DEFECTO` SHALL conservar su nombre en `chat_service.py`.

#### Scenario: El respaldo es el de la institución
- **WHEN** se compara `_LINEAS_DE_CRISIS_POR_DEFECTO` con `INSTITUCION.lineas_de_respaldo`
- **THEN** son las mismas líneas, en el mismo orden, y contienen la 106, la 123 y la 155
- **Verificado por**: `backend/tests/test_la_institucion_del_servidor.py::TestLasLineasDeRespaldo` y las pruebas existentes `test_numeros_inventados.py`, `test_deteccion_en_dos_capas.py` y `test_lineas_de_crisis_en_el_prompt.py::TestCoherenciaConElPanel`, que siguen pasando sin cambiarlas
