## MODIFIED Requirements

### Requirement: En un arranque en frío ninguna espera se da por fallida antes del tope
En el perfil de arranque en frío, ningún aviso (el texto del hilo, la píldora bajo el avatar ni el chip de la cabecera) SHALL decir que algo va mal ni invitar a reintentar mientras no se alcance el tope de la espera en frío (`COLD_WAIT_SECONDS.cap`, 240 s) o el servidor no responda con error. Eso incluye un fallo que el perfil caliente hubiera dado antes de saberse que era un arranque en frío (excepción del requisito anterior). Pasado el tope o ante el error, SHALL mostrarse el aviso de error que ya existe. El tope SHALL quedar por encima del plazo más largo con que el servidor espera un arranque en frío, el `plazo_del_arranque_en_frio_s` que declaran las fichas de motor (225 s en la de Mabel-Gemma4 v1, `backend/app/services/llm/motores.py`; hasta el 2026-10-17 era la constante `COLD_START_DEADLINE_SECONDS` del adaptador), para que el estudiante vea el aviso del servidor antes que el de la espera fallida; lo exige `test_la_interfaz_espera_mas_que_el_servidor`, que compara el tope con el plazo más largo declarado (spec `comportamiento-del-modelo`). Hasta el 2026-09-26 era 210 s, el arranque más lento medido con margen, cuando el adaptador se rendía mucho antes. El tope no es `LLM_TIMEOUT_MS` (180 s en producción): ese es el de cada petición, y en la medición del 2026-09-26 un arranque llegó a los 201 s.

#### Scenario: Arranque en frío largo pero normal
- **GIVEN** el perfil de arranque en frío
- **WHEN** la espera llega a los 139 s sin primera palabra
- **THEN** ningún aviso visible contiene una invitación a reintentar ni afirma que algo va mal
- **Verificado por**: `frontend/src/utils/__pruebas__/espera-en-frio.test.tsx`, caso «en frío, ningún texto da la espera por fallida antes del tope»

#### Scenario: El servidor responde con error
- **GIVEN** una espera en frío
- **WHEN** el servidor devuelve un error
- **THEN** se muestra el aviso de error de siempre y la espera termina
- **Verificado por**: `frontend/e2e/espera-en-frio.spec.ts`, caso «un error del servidor corta la espera en frío con el aviso de siempre»

#### Scenario: Guarda invertida
- **WHEN** el perfil de arranque en frío usa los cortes del caliente, o el fallo del caliente no cede ante el frío
- **THEN** falla el caso de los 139 s, o el del frío descubierto tarde
- **Verificado por**: mutación M2 del diseño y M14 de la validación

#### Scenario: Una ficha con un arranque más lento que el tope
- **GIVEN** una ficha declarada cuyo `plazo_del_arranque_en_frio_s` deja el tope de la interfaz a menos de 10 s
- **WHEN** corren las pruebas del servidor
- **THEN** `test_la_interfaz_espera_mas_que_el_servidor` falla nombrando el plazo y la ficha: hay que medir y subir el tope antes de activar ese motor
- **Verificado por**: `backend/tests/test_comportamiento_del_modelo.py::TestElArranqueEnFrio::test_la_interfaz_espera_mas_que_el_servidor` y la mutación C1-M23
