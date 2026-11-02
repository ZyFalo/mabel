## MODIFIED Requirements

### Requirement: JWT authentication middleware
El sistema SHALL ofrecer la dependencia `get_current_user`, que lee el JWT de la cabecera `Authorization: Bearer <token>`, lo decodifica con `JWT_SECRET` y HS256, extrae `sub` (el id de la cuenta), carga la cuenta de `users` y la devuelve. SHALL rechazar con 401 un token ausente, caducado, ilegible, firmado con otro secreto o sin `sub`, y el de una cuenta inexistente o eliminada (`deleted_at IS NOT NULL`). SHALL rechazar con 403 «Cuenta deshabilitada» el de una cuenta con `disabled_at`, aunque el token siga vivo. El rol que aplican las guardas es el de la cuenta cargada, no el claim `role` del token.

Además, SHALL comparar el claim `ver` del token con `users.token_version` de la cuenta y rechazar con 401 «Token invalido» si no coinciden. Un token sin `ver`, como los emitidos antes de este cambio, SHALL contar como versión 0, y un `ver` que no sea un entero SHALL rechazarse como token inválido. La comparación SHALL hacerse sobre la fila que el middleware ya carga, sin consultas nuevas.

#### Scenario: Valid JWT
- **WHEN** una petición trae un JWT válido, sin caducar, de una cuenta sana y con la versión de sesión de esa cuenta
- **THEN** la dependencia devuelve la cuenta
- **Verificado por**: `backend/tests/test_role_guards.py::TestGetCurrentUser::test_cuenta_sana_pasa_con_cualquiera_de_los_tres_roles`, y con un `ver` explícito `backend/tests/test_sesiones_revocables.py::test_un_token_con_la_version_de_la_cuenta_pasa`

#### Scenario: Missing Authorization header
- **WHEN** una petición no trae la cabecera `Authorization`
- **THEN** la dependencia responde 401 con `{ detail: "No autenticado" }`
- **Verificado por**: `backend/tests/test_role_guards.py::TestGetCurrentUser::test_sin_credenciales_es_401`

#### Scenario: Expired JWT
- **WHEN** una petición trae un JWT caducado
- **THEN** la dependencia responde 401 con `{ detail: "Token expirado" }`
- **Verificado por**: `backend/tests/test_role_guards.py::TestGetCurrentUser::test_token_caducado_es_401_con_mensaje_propio`

#### Scenario: Invalid JWT
- **WHEN** una petición trae un JWT ilegible, firmado con otro secreto o sin `sub`
- **THEN** la dependencia responde 401
- **Verificado por**: `backend/tests/test_role_guards.py::TestGetCurrentUser::test_token_ilegible_es_401`, `::test_token_firmado_con_otro_secreto_es_401` y `::test_token_sin_sub_es_401`

#### Scenario: Deleted user
- **WHEN** una petición trae un JWT válido de una cuenta eliminada o inexistente
- **THEN** la dependencia responde 401, sin confirmar que la cuenta existiera
- **Verificado por**: `backend/tests/test_role_guards.py::TestGetCurrentUser::test_cuenta_eliminada_es_401_y_no_403` y `::test_usuario_inexistente_es_401`

#### Scenario: Cuenta deshabilitada
- **WHEN** una petición trae un JWT válido de una cuenta con `disabled_at`
- **THEN** la dependencia responde 403 con `{ detail: "Cuenta deshabilitada" }`
- **Verificado por**: `backend/tests/test_role_guards.py::TestGetCurrentUser::test_cuenta_deshabilitada_es_403_aunque_el_token_siga_vivo`

#### Scenario: Token de una versión anterior
- **GIVEN** una cuenta con `token_version = 1`
- **WHEN** llega un token firmado con `ver = 0`, sin caducar
- **THEN** la dependencia responde 401 y no devuelve la cuenta
- **Verificado por**: `backend/tests/test_sesiones_revocables.py::test_un_token_de_una_version_anterior_es_401`

#### Scenario: Token sin versión de una cuenta que nunca cambió su contraseña
- **GIVEN** una cuenta con `token_version = 0` y un token sin claim `ver`, emitido antes del despliegue
- **WHEN** llega una petición con ese token
- **THEN** la dependencia devuelve la cuenta: desplegar no expulsa a nadie
- **Verificado por**: `backend/tests/test_sesiones_revocables.py::test_un_token_sin_version_vale_mientras_la_cuenta_siga_en_cero`

#### Scenario: Token sin versión tras un cambio de contraseña
- **GIVEN** una cuenta con `token_version = 1` y un token sin claim `ver`
- **WHEN** llega una petición con ese token
- **THEN** la dependencia responde 401
- **Verificado por**: `backend/tests/test_sesiones_revocables.py::test_un_token_sin_version_no_vale_tras_un_cambio`

#### Scenario: Versión que no es un entero
- **WHEN** llega un token firmado con `ver = "1"` o `ver = null`
- **THEN** la dependencia responde 401 «Token invalido»
- **Verificado por**: `backend/tests/test_sesiones_revocables.py::test_una_version_que_no_es_un_entero_es_401`

#### Scenario: Guarda invertida
- **WHEN** el middleware deja de comparar la versión, o da por bueno siempre un token sin `ver`
- **THEN** falla la prueba del token de una versión anterior o la del token sin versión tras un cambio
- **Verificado por**: mutaciones M21 y M22 del diseño

## ADDED Requirements

### Requirement: Cambiar o restablecer la contraseña cierra las demás sesiones
Toda escritura de la contraseña de una cuenta ya creada SHALL incrementar `users.token_version` en el mismo `UPDATE` que escribe el hash, de forma atómica (`token_version = token_version + 1 … RETURNING`). Esto incluye cambiarla (`PUT /auth/change-password`), restablecerla (`POST /auth/reset-password`) y el reinicio del administrador en `seed_admin.py` (`ADMIN_RESET_PASSWORD`). Así, todo token emitido antes deja de valer. En la misma transacción SHALL marcar como usados todos los enlaces de recuperación pendientes de esa cuenta, no solo el que se usó.

`PUT /auth/change-password` SHALL devolver un token nuevo, firmado con la versión nueva y con el mismo `exp` que el token con el que se pidió el cambio, para que el dispositivo que cambia la contraseña siga dentro sin alargar ni acortar su sesión. `POST /auth/reset-password` no SHALL emitir token.

Todo token que se emita, también el del emisor de pruebas `scripts/token_de_prueba.py`, SHALL llevar la versión vigente de la cuenta en `ver`.

#### Scenario: Cambiar la contraseña
- **GIVEN** un estudiante con sesión abierta en dos dispositivos, A y B
- **WHEN** cambia la contraseña desde A
- **THEN** el siguiente uso del token de B responde 401, y la respuesta del cambio trae a A un token nuevo que sí pasa el middleware
- **Verificado por**: `backend/tests/test_sesiones_revocables.py::test_cambiar_la_contrasena_cierra_las_demas_sesiones` y `::test_el_dispositivo_que_cambia_recibe_un_token_nuevo`; de extremo a extremo, `frontend/e2e/cambio-de-contrasena.spec.ts`, con dos contextos de navegador

#### Scenario: El token nuevo conserva el vencimiento
- **GIVEN** una sesión abierta con «recordarme», cuyo token vence dentro de 7 días
- **WHEN** cambia la contraseña
- **THEN** el token nuevo tiene el mismo `exp` que el anterior
- **Verificado por**: `backend/tests/test_sesiones_revocables.py::test_el_token_nuevo_conserva_el_vencimiento`

#### Scenario: Restablecer la contraseña
- **GIVEN** una cuenta con sesiones abiertas
- **WHEN** se restablece la contraseña con un enlace válido
- **THEN** todos los tokens anteriores responden 401 y la respuesta no trae ningún token
- **Verificado por**: `backend/tests/test_sesiones_revocables.py::test_restablecer_la_contrasena_cierra_todas_las_sesiones`

#### Scenario: Los enlaces de recuperación pendientes
- **GIVEN** una cuenta con dos enlaces de recuperación vigentes
- **WHEN** se restablece con uno de ellos, o se cambia la contraseña desde Ajustes
- **THEN** el otro enlace deja de valer: `GET /auth/reset-password/{token}` responde `valid: false` y usarlo responde 400
- **Verificado por**: `backend/tests/test_sesiones_revocables.py::test_restablecer_anula_los_demas_enlaces` y `::test_cambiar_anula_los_enlaces_pendientes`

#### Scenario: Dos cambios a la vez
- **GIVEN** una cuenta en una base PostgreSQL desechable
- **WHEN** dos transacciones cambian su contraseña a la vez
- **THEN** cada una obtiene una versión distinta, y el token emitido por la primera deja de valer cuando confirma la segunda
- **Verificado por**: `backend/tests/postgres/test_version_de_sesion_en_postgres.py::test_dos_cambios_simultaneos_dejan_versiones_distintas` (marca `postgres`)

#### Scenario: El reinicio del administrador
- **GIVEN** la cuenta del administrador con una sesión abierta
- **WHEN** `seed_admin.py` arranca con `ADMIN_RESET_PASSWORD=1` y una `ADMIN_PASSWORD` distinta de la guardada
- **THEN** la versión de la cuenta sube y la sesión anterior responde 401; con la misma contraseña no cambia nada
- **Verificado por**: `backend/tests/test_seed_admin.py::test_el_reinicio_cierra_las_sesiones_del_administrador`

#### Scenario: Ninguna escritura de la contraseña se salta la versión
- **WHEN** se recorren con AST `backend/app` y `backend/scripts`
- **THEN** las únicas asignaciones a `hashed_password` son la creación de la cuenta y los dos caminos que incrementan la versión
- **Verificado por**: `backend/tests/test_sesiones_revocables.py::test_toda_escritura_de_la_contrasena_sube_la_version`

#### Scenario: El token de las pruebas e2e
- **GIVEN** una cuenta local con `token_version = 2`
- **WHEN** `token_de_prueba.py` emite su token
- **THEN** el token lleva `ver = 2` y pasa el middleware
- **Verificado por**: `backend/tests/test_token_de_prueba.py::test_el_token_lleva_la_version_de_la_cuenta`

#### Scenario: Guarda invertida
- **WHEN** `update_password` deja de incrementar, incrementa en Python leyendo y escribiendo, el cambio no devuelve token o lo firma con la versión vieja o con 24 h fijas, no se anulan los enlaces pendientes, `seed_admin` reinicia sin incrementar, aparece una escritura nueva de `hashed_password` o el emisor de pruebas omite la versión
- **THEN** falla la prueba del caso afectado
- **Verificado por**: mutaciones M23 a M30 del diseño

### Requirement: Una contraseña actual errónea no se confunde con una sesión caducada
`PUT /auth/change-password` SHALL responder **403** cuando la contraseña actual no coincide, y SHALL seguir contando ese fallo para el límite de intentos de R-4, igual que hoy. En esa ruta, un 401 SHALL significar solo que la sesión no vale. El diálogo de Ajustes SHALL decir que la contraseña actual no es correcta sin cerrar la sesión. Ante un 401, la aplicación SHALL tratarlo como una sesión caducada, igual que en cualquier otra ruta autenticada.

#### Scenario: Contraseña actual errónea
- **GIVEN** un estudiante con sesión válida
- **WHEN** pide cambiar la contraseña con una contraseña actual que no es la suya
- **THEN** recibe 403, el fallo cuenta para el límite de R-4 y, al décimo, recibe 429 como hoy
- **Verificado por**: `backend/tests/test_contrasena_del_personal.py::test_la_contrasena_actual_incorrecta_no_parece_una_sesion_caducada` y `backend/tests/test_limites_de_intentos.py::TestCambioDeContrasena`, con sus 401 pasados a 403

#### Scenario: El diálogo lo dice y la sesión sigue
- **GIVEN** el diálogo «Cambiar contraseña» abierto
- **WHEN** el servidor responde 403 a la contraseña actual
- **THEN** el diálogo dice que la contraseña actual no es correcta, el token sigue en el almacenamiento y no se abre el aviso de sesión caducada
- **Verificado por**: `frontend/src/components/settings/__pruebas__/cambio-de-contrasena.test.tsx` › «una contraseña actual errónea no cierra la sesión y lo dice»

#### Scenario: Un 401 en el cambio sí es una sesión caducada
- **GIVEN** el diálogo «Cambiar contraseña» abierto con una sesión ya revocada
- **WHEN** el servidor responde 401
- **THEN** se abre el aviso de sesión caducada, como en cualquier ruta autenticada
- **Verificado por**: `frontend/src/components/settings/__pruebas__/cambio-de-contrasena.test.tsx` › «un 401 al cambiar la contraseña sí cierra la sesión»

#### Scenario: Guarda invertida
- **WHEN** la contraseña errónea vuelve a responder 401, el diálogo deja de tratar el 403, o la ruta se exime del tratamiento de sesión en el interceptor
- **THEN** falla la prueba del backend o una de las dos del diálogo
- **Verificado por**: mutaciones M1, M2 y M3 del diseño
