# auth-backend Specification

## Purpose
Creada al archivar fase-2-auth-consentimiento y fase-5-preferencias-historial-legal (marzo-mayo de 2026). El 2026-09-26 se le dio el formato de especificación (seguía escrita como delta y OpenSpec no podía fusionar en ella los cambios que la amplían), sin revisar sus requisitos: lo viejo no se reconstruye (decisión del PO del 2026-09-25).
## Requirements
### Requirement: User registration endpoint
The system SHALL expose `POST /api/v1/auth/register` that creates a new user. The request body SHALL include `email` (string, required), `password` (string, required), and `display_name` (string, required). The endpoint SHALL hash the password with bcrypt (cost factor 12) and store it in `users.hashed_password`. The `users.role` SHALL default to `'student'`. The response SHALL return the created user's `id`, `email`, `display_name`, and `created_at` with HTTP 201.

#### Scenario: Successful registration
- **WHEN** a POST request is sent to `/api/v1/auth/register` with `{"email": "test@academia.umb.edu.co", "password": "Abc12345!", "display_name": "Test User"}`
- **THEN** a new row is inserted into `users` with `hashed_password` (bcrypt hash), `role='student'`, `created_at=CURRENT_TIMESTAMP`, and `deleted_at=NULL`, and the response is HTTP 201 with `{ id, email, display_name, created_at }`

#### Scenario: Email domain validation
- **WHEN** a POST request is sent with `email` that does not match `@academia.umb.edu.co`
- **THEN** the response is HTTP 422 with error message "El email debe ser institucional (@academia.umb.edu.co)"

#### Scenario: Duplicate email
- **WHEN** a POST request is sent with an `email` that already exists in `users`
- **THEN** the response is HTTP 409 with error message "Este email ya esta registrado"

#### Scenario: Weak password
- **WHEN** a POST request is sent with `password` that does not meet strength requirements (min 8 chars, 1 uppercase, 1 number, 1 special character)
- **THEN** the response is HTTP 422 with specific validation error

#### Scenario: Short display name
- **WHEN** a POST request is sent with `display_name` shorter than 2 characters
- **THEN** the response is HTTP 422 with validation error

### Requirement: User login endpoint
The system SHALL expose `POST /api/v1/auth/login` that authenticates a user and returns a JWT. The request body SHALL include `email` (string, required), `password` (string, required), and `remember_me` (boolean, optional, default false). The JWT payload SHALL contain `sub` (string, user UUID), `role` (string, 'student' or 'admin'), and `exp` (timestamp). Default expiration SHALL be 24 hours; if `remember_me` is true, expiration SHALL be 7 days. The JWT SHALL be signed with HS256 using `JWT_SECRET` from environment.

#### Scenario: Successful login as student
- **WHEN** a POST request is sent with valid email and password for a user with `role='student'`
- **THEN** the response is HTTP 200 with `{ access_token, token_type: "bearer", user: { id, email, display_name, role } }`

#### Scenario: Successful login as admin
- **WHEN** a POST request is sent with valid email and password for a user with `role='admin'`
- **THEN** the response is HTTP 200 with the same structure, and `user.role` is `"admin"`

#### Scenario: Invalid credentials
- **WHEN** a POST request is sent with invalid email or password
- **THEN** the response is HTTP 401 with generic message "Credenciales invalidas" (SHALL NOT reveal which field is incorrect)

#### Scenario: Deleted account
- **WHEN** a POST request is sent for a user where `deleted_at IS NOT NULL`
- **THEN** the response is HTTP 401 with "Credenciales invalidas"

#### Scenario: Disabled account
- **WHEN** a POST request is sent for a user where `disabled_at IS NOT NULL`
- **THEN** the response is HTTP 403 with message "Cuenta deshabilitada" and the `disabled_reason` field

#### Scenario: Remember me extends token
- **WHEN** `remember_me` is true
- **THEN** the JWT `exp` claim SHALL be set to 7 days from now instead of 24 hours

### Requirement: Forgot password endpoint
The system SHALL expose `POST /api/v1/auth/forgot-password` that initiates password recovery. The request body SHALL include `email` (string, required). The system SHALL generate 32 random bytes, compute SHA-256, and store the hash in `password_reset_tokens.token_hash`. The `expires_at` SHALL be 1 hour from creation. In MVP, the response SHALL include the raw token (simulated — no SMTP).

#### Scenario: Successful password reset request
- **WHEN** a POST request is sent with a registered email
- **THEN** a new row is inserted into `password_reset_tokens` with `user_id`, `token_hash` (SHA-256), `expires_at` (now + 1 hour), `used_at=NULL`, and the response is HTTP 200 with `{ message, reset_link }` where `reset_link` contains the raw token

#### Scenario: Unregistered email
- **WHEN** a POST request is sent with an email not in `users`
- **THEN** the response is HTTP 200 with the same success message (SHALL NOT reveal whether email exists)

### Requirement: Reset password endpoint
The system SHALL expose `POST /api/v1/auth/reset-password` that resets a user's password using a valid token. The request body SHALL include `token` (string, required) and `new_password` (string, required). The system SHALL hash the token with SHA-256, look up the hash in `password_reset_tokens`, validate it has not expired and `used_at IS NULL`, update `users.hashed_password`, and set `password_reset_tokens.used_at` to current timestamp.

#### Scenario: Successful password reset
- **WHEN** a POST request is sent with a valid, unexpired token and a strong new password
- **THEN** `users.hashed_password` is updated with the new bcrypt hash, `password_reset_tokens.used_at` is set, and the response is HTTP 200 with `{ message: "Contrasena actualizada exitosamente" }`

#### Scenario: Expired token
- **WHEN** a POST request is sent with a token whose `expires_at < NOW()`
- **THEN** the response is HTTP 400 with "Este enlace ha expirado. Solicita uno nuevo."

#### Scenario: Already used token
- **WHEN** a POST request is sent with a token whose `used_at IS NOT NULL`
- **THEN** the response is HTTP 400 with "Este enlace ya fue utilizado"

#### Scenario: Invalid token
- **WHEN** a POST request is sent with a token whose SHA-256 hash is not found in `password_reset_tokens`
- **THEN** the response is HTTP 400 with "Token invalido"

### Requirement: Validate reset token endpoint
The system SHALL expose `GET /api/v1/auth/reset-password/:token` that validates a token without consuming it. This is used by the frontend to check if the token is valid before showing the form.

#### Scenario: Valid token
- **WHEN** a GET request is sent with a valid, unexpired, unused token
- **THEN** the response is HTTP 200 with `{ valid: true }`

#### Scenario: Invalid or expired token
- **WHEN** a GET request is sent with an invalid, expired, or used token
- **THEN** the response is HTTP 200 with `{ valid: false, reason: "expired" | "used" | "invalid" }`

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

### Requirement: Role-based access control dependency
The system SHALL provide a FastAPI dependency `require_role(role: str)` that wraps `get_current_user` and additionally checks that `user.role` matches the required role.

#### Scenario: Matching role
- **WHEN** the authenticated user has the required role
- **THEN** the dependency returns the user object

#### Scenario: Mismatching role
- **WHEN** the authenticated user does not have the required role
- **THEN** the dependency raises HTTP 403 with `{ detail: "Acceso denegado" }`

### Requirement: Get current user profile
The system SHALL expose `GET /api/v1/users/me` (authenticated) that returns the current user's profile data.

#### Scenario: Authenticated request
- **WHEN** an authenticated request is sent to `/api/v1/users/me`
- **THEN** the response is HTTP 200 with `{ id, email, display_name, role, created_at }`

### Requirement: User repository layer
The system SHALL implement `UserRepository` in `backend/app/repositories/user_repository.py` that provides async data access methods for the `users` table: `get_by_id(id)`, `get_by_email(email)`, `create(data)`, `update_password(user_id, hashed_password)`.

#### Scenario: Repository methods use async session
- **WHEN** any repository method is called
- **THEN** it uses the injected `AsyncSession` and executes queries asynchronously

### Requirement: Password reset repository layer
The system SHALL implement `PasswordResetRepository` in `backend/app/repositories/password_reset_repository.py` that provides: `create(user_id, token_hash, expires_at)`, `get_by_token_hash(token_hash)`, `mark_used(id)`.

#### Scenario: Repository respects partial index
- **WHEN** `get_by_token_hash` is called
- **THEN** the query filters by `token_hash` and `used_at IS NULL` to leverage the `idx_prt_token_active` partial index

### Requirement: Auth service layer
The system SHALL implement `AuthService` in `backend/app/services/auth_service.py` that orchestrates registration, login, forgot-password, and reset-password business logic, using `UserRepository` and `PasswordResetRepository`.

#### Scenario: Service validates business rules
- **WHEN** `register` is called
- **THEN** the service validates email domain, password strength, email uniqueness, hashes the password with bcrypt, and delegates to UserRepository

### Requirement: Pydantic schemas for auth
The system SHALL define Pydantic schemas in `backend/app/schemas/auth.py`: `RegisterRequest` (email, password, display_name), `LoginRequest` (email, password, remember_me), `LoginResponse` (access_token, token_type, user), `ForgotPasswordRequest` (email), `ResetPasswordRequest` (token, new_password), `UserResponse` (id, email, display_name, role, created_at).

#### Scenario: Schema validation
- **WHEN** a request body does not match the schema
- **THEN** FastAPI returns HTTP 422 with field-level validation errors

### Requirement: El correo del inicio de sesión y de la recuperación tiene tope
`POST /auth/login` y `POST /auth/forgot-password` SHALL rechazar con un 422 y el mensaje «El email es demasiado largo» todo correo que pase de 254 caracteres, medido tal como llega y antes de normalizarlo. El rechazo SHALL ocurrir antes de entrar a la ruta: ese correo NO SHALL quedar como clave en el limitador de intentos ni dejar fila en la bitácora. Un correo de 254 caracteres o menos SHALL seguir su camino normal.

#### Scenario: Un correo por encima del tope no llega a ninguna parte
- **GIVEN** la aplicación entera, con el servicio de acceso y la bitácora sustituidos
- **WHEN** llega un inicio de sesión o una recuperación con un correo de 255 caracteres, o de dos millones
- **THEN** la respuesta es 422 con «El email es demasiado largo», el servicio no recibe ninguna llamada, el limitador no tiene ninguna clave y la bitácora no tiene ninguna fila
- **Verificado por**: `backend/tests/test_tope_del_correo.py::test_un_correo_por_encima_del_tope_no_llega_a_ninguna_parte`, `::test_un_correo_de_megas_tampoco`

#### Scenario: En el tope, el intento cuenta
- **WHEN** llega un correo de exactamente 254 caracteres, o un correo corriente con espacios alrededor
- **THEN** la ruta se ejecuta y el intento queda contado con el correo normalizado
- **Verificado por**: `backend/tests/test_tope_del_correo.py::test_en_el_tope_sigue_su_camino`, `::test_un_correo_corriente_con_espacios_alrededor_entra`

#### Scenario: Se mide lo que llega
- **WHEN** llega un correo corto entre megas de espacios
- **THEN** se rechaza sin recortarlo ni pasarlo a minúsculas
- **Verificado por**: `backend/tests/test_tope_del_correo.py::test_el_tope_mide_lo_que_llega_y_no_lo_que_queda_al_recortar`

#### Scenario: Guarda invertida
- **WHEN** se quita la comprobación del tope de `correo_de_acceso`, o se mide después de normalizar
- **THEN** cae `test_un_correo_por_encima_del_tope_no_llega_a_ninguna_parte`, o `test_el_tope_mide_lo_que_llega_y_no_lo_que_queda_al_recortar`
- **Verificado por**: mutaciones A1-M1 y A1-M18 (`tasks.md`, grupo 2)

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

