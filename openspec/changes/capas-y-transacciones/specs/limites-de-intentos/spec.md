## ADDED Requirements

### Requirement: Cada límite se comprueba y se anota en una sola operación
Los límites de R-4 SHALL exponerse a través de `AlmacenDeLimites` (`backend/app/core/limites.py`), un puerto síncrono con tres operaciones:
- `admitir(clave)` comprueba y anota a la vez: si el intento cabe, lo anota y devuelve `None`; si no cabe, no lo anota y devuelve los segundos que faltan;
- `cabe(clave)` responde lo mismo sin anotar, solo para que `admitir_todos(almacenes, clave)` componga varios límites (o caben en todos y se anota en todos, o no se anota en ninguno); lo llama únicamente `core/limites.py` (añadida en la revisión de código del 2026-11-03, hallazgo 4: `admitir_llamada_al_modelo` llamaba a los pasos privados de `Limite`);
- `olvidar(clave)` borra la cuenta de esa clave.

El inicio de sesión, la recuperación y el cambio de contraseña SHALL llamar a `admitir` antes de esperar a su servicio, como hoy llaman a `espera()` y `anotar()`. Las llamadas al modelo (mensajes y saludos) SHALL pasar por `admitir_llamada_al_modelo`, que comprueba el día y el minuto con `admitir_todos` y anota los dos o ninguno. Así, N peticiones simultáneas contra la misma cuenta dejan pasar exactamente el máximo del límite. Umbrales, claves (el correo normalizado o el id del estudiante), memoria del proceso y excepciones son los de hoy: los decidió el PO el 2026-09-23.

#### Scenario: Un intento frenado no cuenta
- **GIVEN** un límite de 3 intentos cada 30 s con los 3 ya anotados para una clave
- **WHEN** se llama a `admitir` con esa clave
- **THEN** devuelve la espera en segundos, y el recuento de la clave sigue en 3
- **Verificado por**: `backend/tests/test_limites_de_intentos.py::TestUnaSolaOperacion::test_un_intento_frenado_no_cuenta`

#### Scenario: Inicio de sesión en paralelo
- **WHEN** llegan a la vez 30 inicios de sesión con contraseña errónea para la misma cuenta, y el servicio cede el bucle antes de responder
- **THEN** se prueban 10 contraseñas y las otras 20 peticiones reciben 429
- **Verificado por**: `backend/tests/test_limites_de_intentos.py::TestInicioDeSesion::test_en_paralelo_no_se_salta_el_limite` (existente)

#### Scenario: Recuperación en paralelo
- **WHEN** llegan a la vez 12 peticiones de recuperación para el mismo correo, y el servicio cede el bucle antes de responder
- **THEN** el servicio las atiende 5 veces y las otras 7 reciben 429
- **Verificado por**: `backend/tests/test_limites_de_intentos.py::TestRecuperacion::test_en_paralelo_no_se_salta_el_limite`

#### Scenario: Cambio de contraseña en paralelo
- **WHEN** llegan a la vez 30 cambios de contraseña con la actual equivocada para la misma cuenta
- **THEN** se comprueban 10 contraseñas y las otras 20 peticiones reciben 429
- **Verificado por**: `backend/tests/test_limites_de_intentos.py::TestCambioDeContrasena::test_en_paralelo_no_se_salta_el_limite`

#### Scenario: Mensajes en paralelo
- **WHEN** un estudiante envía a la vez 30 mensajes sin señales de riesgo
- **THEN** 20 llegan al modelo y los otros 10 reciben 429
- **Verificado por**: `backend/tests/test_limites_de_intentos.py::TestLlamadasAlModelo::test_en_paralelo_no_se_salta_el_limite`

#### Scenario: El día frena sin gastar el minuto
- **GIVEN** un estudiante con el cupo del día agotado
- **WHEN** hace otra llamada al modelo
- **THEN** recibe el 429 del día, y el minuto no anota nada
- **Verificado por**: `backend/tests/test_limites_de_intentos.py::TestLlamadasAlModelo::test_frenar_por_el_dia_no_gasta_el_minuto`

#### Scenario: Guarda invertida
- **WHEN** alguien hace cualquiera de estas cosas:
  - admite la recuperación o el cambio de contraseña después del `await` al servicio;
  - hace que `admitir` anote también cuando frena;
  - hace que `admitir_llamada_al_modelo` anote el minuto antes de comprobar el día.
- **THEN** falla la prueba del camino afectado
- **Verificado por**: mutaciones M5, M6, M7 y M8 del diseño

### Requirement: El 429 conserva su contrato fuera del núcleo
Cuando un límite frena, la respuesta SHALL seguir siendo un 429 con `Retry-After` en segundos y el mismo mensaje en español de cada camino, y el de las llamadas al modelo SHALL seguir recordando el botón SOS. Esa respuesta SHALL construirse en `backend/app/middleware/limites_http.py`, no en `backend/app/core/`. Un mensaje con señales de riesgo SHALL seguir pasando sin contar, como dice el requisito que ya existe en esta capacidad.

#### Scenario: Los mismos textos y la misma cabecera
- **WHEN** frena cada uno de los cinco caminos: el inicio de sesión, la recuperación, el cambio de contraseña, el minuto y el día del modelo
- **THEN** responde 429 con `Retry-After` y exactamente el texto de antes del cambio
- **Verificado por**:
  - `backend/tests/test_limites_de_intentos.py::TestElContratoDelFreno::test_los_textos_no_cambian`, nueva, que fija los cinco textos;
  - las pruebas existentes `::TestInicioDeSesion::test_al_decimo_fallo_frena_sin_mirar_la_contrasena`, `::TestRecuperacion::test_a_la_sexta_en_una_hora_frena_sin_enviar_nada`, `::TestLlamadasAlModelo::test_veinte_por_minuto` y `::TestLlamadasAlModelo::test_el_aviso_recuerda_el_boton_sos`

#### Scenario: La respuesta HTTP vive fuera del núcleo
- **WHEN** se recorren los imports de `backend/app/core/limites.py`
- **THEN** ninguno viene de `fastapi` ni de `starlette`
- **Verificado por**: `backend/tests/test_capas.py::test_el_nucleo_no_importa_la_capa_http`

#### Scenario: Guarda invertida
- **WHEN** se quita `Retry-After` o el recordatorio del SOS en `limites_http.py`, se cambia un texto, o se vuelve a importar FastAPI en `core/limites.py`
- **THEN** falla la prueba del caso afectado
- **Verificado por**: mutaciones M9 y M9b del diseño, y cualquier cambio de texto contra `test_los_textos_no_cambian`
