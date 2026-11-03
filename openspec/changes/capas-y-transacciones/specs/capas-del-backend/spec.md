## ADDED Requirements

### Requirement: El SQL fuera de los repositorios no crece
Fuera de `backend/app/repositories/` y `backend/app/models/`, cada archivo de `backend/app/` SHALL tener exactamente el número de consultas (`select`, `text`) y de escrituras (`update`, `delete` o `insert`, y `add`, `add_all`, `delete` o `merge` sobre la sesión) que declara su techo en `backend/tests/test_capas.py`. Un archivo sin techo SHALL tener cero. Los recuentos SHALL hacerse sobre el AST, de modo que comentarios, docstrings y llamadas homónimas de otros objetos (`dict.update`, `set.add`) no cuenten. Si un recuento pasa de su techo, la prueba MUST fallar nombrando el archivo y la regla de `docs/BACKEND_SERVICES.md` §1. Si queda por debajo, MUST fallar pidiendo que se baje el techo, para que el mapa diga siempre lo que hay.

#### Scenario: Recuento del código
- **WHEN** se recorre `backend/app/` salvo `repositories/` y `models/`
- **THEN** cada archivo tiene exactamente las consultas y escrituras de su techo, y ninguno sin techo tiene alguna
- **Verificado por**: `backend/tests/test_capas.py::test_el_sql_fuera_de_los_repositorios_no_crece`

#### Scenario: Qué cuenta y qué no
- **GIVEN** fragmentos sintéticos: un `select(...)`, un `sa.select(...)`, un `db.add(...)` y un `self.repo.db.delete(...)`, y también un `select` en un comentario y en un docstring, un `dict.update(...)` y un `set.add(...)`
- **WHEN** los cuenta el detector
- **THEN** cuentan los cuatro primeros y no cuenta ninguno de los otros
- **Verificado por**: `backend/tests/test_capas.py::test_el_detector_cuenta_lo_que_debe` (parametrizada por fragmento)

#### Scenario: Una consulta que desaparece
- **WHEN** un archivo queda por debajo de su techo
- **THEN** la prueba falla pidiendo bajar el techo al número nuevo
- **Verificado por**: mutación M3 del diseño

#### Scenario: Guarda invertida
- **WHEN** se añade un `select(...)` o un `db.add(...)` a un servicio
- **THEN** falla `test_el_sql_fuera_de_los_repositorios_no_crece`, nombrando el archivo
- **Verificado por**: mutaciones M1 y M2 del diseño

### Requirement: Ningún router construye SQL ni escribe con la sesión
Los módulos de `backend/app/routers/` NO SHALL construir SQL ni escribir con la sesión: toda lectura y escritura de la base SHALL pasar por un servicio o un repositorio. Eso incluye las valoraciones de sesión, la búsqueda de actores de la bitácora y la lista de grupos del panel.

#### Scenario: Recorrido de los routers
- **WHEN** se recorre `backend/app/routers/`
- **THEN** ningún archivo tiene consultas ni escrituras
- **Verificado por**: `backend/tests/test_capas.py::test_ningun_router_construye_sql_ni_escribe_con_el_orm`

#### Scenario: Guarda invertida
- **WHEN** se añade un `select(...)` a cualquier router
- **THEN** la prueba anterior falla nombrando el router
- **Verificado por**: mutación M4 del diseño

### Requirement: Ningún repositorio confirma una transacción
Ningún módulo de `backend/app/repositories/` SHALL llamar a `commit()`. Los repositorios solo hacen `flush`, y quien orquesta la escritura decide cuándo confirmar (D-12).

#### Scenario: Recorrido de los repositorios
- **WHEN** se recorre `backend/app/repositories/`
- **THEN** no hay ninguna llamada a `commit()`
- **Verificado por**: `backend/tests/test_capas.py::test_los_repositorios_no_confirman`

#### Scenario: Guarda invertida
- **WHEN** se devuelve un `commit()` a `PreferenceRepository`, `PasswordResetRepository`, `UserRepository` o a cualquier otro repositorio
- **THEN** la prueba anterior falla nombrando el archivo
- **Verificado por**: mutación M18 del diseño

### Requirement: Los routers no ganan commits
Cada archivo de `backend/app/routers/` SHALL tener exactamente los `commit()` que declara su techo en `backend/tests/test_capas.py`, y los techos solo SHALL bajar. Un router solo confirma en dos casos: para soltar la conexión antes de una espera externa (`/llm/health`, R2-5) y en los flujos heredados que escriben la bitácora con datos de la petición. `data_control_router.py` y `session_router.py` SHALL tener cero. Una escritura nueva SHALL confirmarse en su servicio.

#### Scenario: Recuento de los commits
- **WHEN** se recorre `backend/app/routers/`
- **THEN** cada archivo tiene exactamente los `commit()` de su techo, y `data_control_router.py` y `session_router.py` ninguno
- **Verificado por**: `backend/tests/test_capas.py::test_los_routers_no_ganan_commits`

#### Scenario: Guarda invertida
- **WHEN** se añade un `commit()` a un router que no lo tenía
- **THEN** la prueba anterior falla nombrando el router
- **Verificado por**: mutación M3b del diseño

### Requirement: Cada escritura que orquesta un servicio se confirma una sola vez, después de su bitácora
Borrar la propia cuenta, crear o cambiar las preferencias, las cinco acciones de control de datos y valorar una conversación (sus escenarios, en `valoracion-de-sesiones`) SHALL confirmarse con un único `commit()` de su servicio. Las cinco acciones de control de datos son apagar y encender el historial, ocultar una conversación, borrarla y borrarlas todas. El `commit()` SHALL llegar después de la fila de bitácora del flujo, cuando la tiene, y dentro de la misma transacción (D-12). Si algo falla antes del `commit()`, nada de ese flujo SHALL persistir. Las respuestas de esas rutas NO SHALL cambiar. Es una garantía de privacidad: de ella depende que el derecho de supresión (Ley 1581) se cumpla de verdad.

#### Scenario: Borrar la propia cuenta
- **GIVEN** un estudiante con filas previas en la bitácora
- **WHEN** borra su cuenta
- **THEN** la fila `user_delete`, la limpieza de la bitácora y el `DELETE` se confirman con un único `commit()`, posterior a los tres, y la cuenta ya no existe
- **Verificado por**: `backend/tests/test_bitacora_tras_eliminar_cuenta.py::TestAtomicidad::test_el_borrado_y_la_limpieza_viajan_en_la_misma_transaccion` (con el doble de repositorio que ya no confirma) y `backend/tests/postgres/test_transacciones_en_postgres.py::test_borrar_la_cuenta_persiste`

#### Scenario: Un fallo a mitad del borrado
- **GIVEN** la limpieza de la bitácora falla después de escribir la fila `user_delete`
- **WHEN** el estudiante borra su cuenta
- **THEN** la cuenta sigue existiendo, las filas previas de la bitácora siguen intactas y no queda ninguna fila `user_delete`
- **Verificado por**: `backend/tests/postgres/test_transacciones_en_postgres.py::test_un_fallo_a_mitad_no_deja_nada`

#### Scenario: Preferencias
- **WHEN** un estudiante crea sus preferencias por primera vez o cambia alguna
- **THEN** se confirman con un único `commit()` del servicio, y al volver a leerlas llegan como se guardaron
- **Verificado por**: `backend/tests/test_transacciones_de_escritura.py::test_guardar_preferencias_confirma_una_vez` (parametrizada: crear y actualizar), `backend/tests/postgres/test_transacciones_en_postgres.py::test_las_preferencias_persisten` y `frontend/e2e/autoguardado.spec.ts` (existente)

#### Scenario: Control de datos
- **WHEN** el estudiante hace cualquiera de las cinco acciones: apagar el historial (con `solo_uso` y con `uso_mejora_anon`), encenderlo, ocultar una conversación, borrarla o borrarlas todas
- **THEN** la acción, `save_history` cuando la acción lo cambia y la fila de bitácora se confirman con un único `commit()`, posterior a la bitácora, y la respuesta es la misma que antes del cambio
- **Verificado por**: `backend/tests/test_control_de_datos.py` (nueva): `::test_apagar_el_historial_confirma_una_vez_tras_la_bitacora` (parametrizada por alcance), `::test_apagar_el_historial_guarda_la_preferencia`, `::test_encender_el_historial_confirma_una_vez_tras_la_bitacora`, `::test_ocultar_una_sesion_confirma_una_vez_tras_la_bitacora`, `::test_borrar_una_sesion_confirma_una_vez_tras_la_bitacora`, `::test_borrar_todas_las_sesiones_confirma_una_vez_tras_la_bitacora` y `::test_las_respuestas_no_cambian`

#### Scenario: Ocultar lo que ya está oculto
- **GIVEN** una conversación ya oculta
- **WHEN** el estudiante la vuelve a ocultar
- **THEN** responde como hoy (`changed: false`) y no escribe bitácora (el commit vacío de siempre se conserva: no confirma ninguna escritura)
- **Verificado por**: `backend/tests/test_control_de_datos.py::test_ocultar_una_sesion_ya_oculta_no_escribe_bitacora`

#### Scenario: Guarda invertida
- **WHEN** alguien hace cualquiera de estas cosas:
  - quita el `commit()` de `AccountService.delete_account` o lo adelanta a antes de la limpieza;
  - quita el de `PreferenceService.upsert_preferences`;
  - en `HistoryService`, confirma antes de la bitácora, no pone `save_history` o audita una sesión que ya estaba oculta.
- **THEN** falla la prueba del flujo afectado
- **Verificado por**: mutaciones M15, M15b, M17, M19, M20 y M21 del diseño

### Requirement: El token de recuperación se confirma antes de enviar el correo
`AuthService.forgot_password` SHALL escribir el token de recuperación y la fila `password_reset_requested` y confirmarlos con un solo `commit()` antes de enviar el correo que contiene el enlace, de modo que ningún enlace salga con un token que no existe en la base ni sin su rastro. La ruta SHALL NOT confirmar en este camino. (Revisado el 2026-11-03, hallazgo 3 de la revisión de código: la primera versión dejaba la fila en la ruta, escrita y confirmada aparte después del envío.) Con una cuenta inexistente, borrada o deshabilitada NO SHALL escribirse ni confirmarse nada, y la respuesta SHALL ser la misma (anti-enumeración).

#### Scenario: Orden de la recuperación
- **GIVEN** una cuenta activa
- **WHEN** se pide recuperar su contraseña
- **THEN** el orden es: el token se escribe, la fila de bitácora se escribe, se confirma una sola vez, y después se envía el correo con ese token
- **Verificado por**: `backend/tests/test_correo_de_recuperacion.py::TestLaTransaccion::test_el_token_y_la_bitacora_se_confirman_antes_de_enviar_el_correo` y `::test_se_confirma_una_sola_vez`

#### Scenario: Sin cuenta que recuperar
- **GIVEN** un correo sin cuenta, o de una cuenta borrada o deshabilitada
- **WHEN** se pide recuperar la contraseña
- **THEN** no se escribe ni se confirma nada, no se envía ningún correo, y la respuesta es idéntica a la de una cuenta activa
- **Verificado por**: `backend/tests/test_correo_de_recuperacion.py::TestLaTransaccion::test_sin_cuenta_no_se_escribe_ni_se_confirma_nada` y `::TestAntiEnumeracion::test_no_se_envia_nada` (existente)

#### Scenario: Guarda invertida
- **WHEN** el `commit()` del token se mueve a después del envío, o se quita
- **THEN** falla `test_el_token_y_la_bitacora_se_confirman_antes_de_enviar_el_correo`
- **Verificado por**: mutación M16 del diseño

### Requirement: El núcleo no depende de la capa HTTP
Ningún módulo de `backend/app/core/` SHALL importar `fastapi` ni `starlette`. Lo que construye respuestas HTTP vive en `routers/` o en `middleware/`.

#### Scenario: Recorrido del núcleo
- **WHEN** se recorren los imports de `backend/app/core/`
- **THEN** ninguno viene de `fastapi` ni de `starlette`
- **Verificado por**: `backend/tests/test_capas.py::test_el_nucleo_no_importa_la_capa_http`

#### Scenario: Guarda invertida
- **WHEN** se vuelve a importar `HTTPException` en `core/limites.py`
- **THEN** la prueba anterior falla nombrando el archivo
- **Verificado por**: mutación M9 del diseño
