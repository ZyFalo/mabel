## Why

Quedan abiertos cinco frentes de seguridad y privacidad que la auditoría no considera bloqueantes para el estudio, pero que son reales. La verificación del 2026-09-27 añadió dos más, del mismo terreno.

- **Las sesiones no se cierran al cambiar o restablecer la contraseña.** El JWT no tiene estado y vale 24 h, o 7 días con «recordarme». Restablecer solo gasta el enlace usado, y los demás enlaces de recuperación pendientes siguen vivos durante una hora (SEG-07).
- **La aplicación no envía ninguna cabecera de seguridad.** Medido en producción el 2026-09-27: ni el documento, ni la API, ni `sw.js` llevan HSTS, `nosniff`, `Referrer-Policy`, protección contra el enmarcado ni CSP (SEG-08).
- **Las notas clínicas no tienen retención ni borrado, y viven en dos sitios.** Están en `safety_events.payload.admin_notes` y, copiadas, en la fila `review_safety_event` de la bitácora (`audit_logs.detail.notes`). El cron L2 no toca ninguna de las dos, y borrar la cuenta del estudiante tampoco (SEG-09b).
- **La limpieza de la bitácora al borrar una cuenta depende de una lista mantenida a mano.** Las 41 llamadas a `audit_log_action` escriben 53 claves distintas. La lista de claves identificadoras tiene 8 y cubre 5 de esas 53; las otras 48 no están clasificadas en ningún sitio. Además, la limpieza aún busca por el correo en claro (deuda residual de R-1).
- **El derecho de supresión del historial no tiene botón**, aunque tres documentos dicen que sí (Supresión).
- **SEG-11**: el panel SOS registra su evento con el `session_id` que le llegue, también el de otra persona o uno inexistente.
- **SEG-13**: la URL del servidor del modelo está publicada en `.env.example` con `LLM_API_KEY=not-used`, mientras el runbook dice que Modal exige una clave. **Cambiado el 2026-10-17**: el PO decidió dejar el servidor sin clave (decisión 9 del plan de cierre); queda la plantilla y que el runbook no se contradiga.
- **Nuevo (2026-09-27): equivocarse de contraseña actual en Ajustes cierra la sesión.** `PUT /auth/change-password` responde 401. El interceptor de axios toma cualquier 401 de una ruta autenticada por sesión caducada: borra el token y abre el aviso «Tu sesión ha expirado». **Resuelto el 2026-10-13**: se adelantó al llevar «Cambiar contraseña» al panel de administración (grupo 2 de las tareas).
- **Nuevo (2026-09-27): el navegador conserva siete días las conversaciones de quien usó el dispositivo.** El service worker guarda `GET /api/v1/sessions*`, y nada borra esa caché al salir, al entrar ni al suprimir. El listado tiene la misma URL para todas las cuentas. Con la red lenta (más de 5 s), Workbox responde desde la caché: en un navegador compartido, quien entra después podría ver los títulos de las conversaciones de quien salió. Y el borrador que se guarda al caducar una sesión se restaura en el chat de la cuenta que entre después, sea cual sea.

### Hallazgos y su estado el 2026-09-27

Referencias: `docs/AUDITORIA_CODIGO_2026-09-24.md` (§4 y §5, estado vigente), `docs/AUDITORIA_CODIGO_2026-09-20.md` (ronda 1) y `docs/PLAN_DE_MITIGACION_2026-09-24.md` (§5, §6, §9 y §10). SEG-11 y SEG-13, que el plan tenía «sin detalle» (§8), están descritos en el informe del eje de seguridad de la ronda 1. Ese informe no llegó a `docs/`; se recuperó de los registros de la sesión de auditoría.

| Hallazgo | Estado | Dónde está hoy | Nota |
|---|---|---|---|
| **SEG-07** | vigente | El token no lleva versión (`auth_service.py:82-94`) y el middleware no la compara (`middleware/auth.py:21-57`). Restablecer gasta solo su enlace (`auth_service.py:248-269`, `:267`; `password_reset_repository.py:21-39`). Cambiar la contraseña: `auth_router.py:245-295` y `account_service.py:129-140`. Vigencia: `auth_service.py:26-27` | Hay un tercer camino que escribe la contraseña: el reinicio del administrador en `seed_admin.py:135-150` (desde `cfec8e7`) |
| **SEG-08a** | vigente | `main.py` solo añade CORS (`:111-117`) y la redirección canónica (`:152-188`). En producción no llega ninguna de las cinco cabeceras; HTTP → HTTPS lo hace el borde con un 301 | Medido con `curl` el 2026-09-27 a las 05:26 UTC |
| **SEG-08b** | vigente | Lo que la política tiene que admitir: las fuentes de Google (`index.html:10-15`), el service worker, cuatro `<style>` en línea del panel (`BulkActionModal.tsx:678`, `ChangeRoleModal.tsx:580`, `DisableUserModal.tsx:419`, `EnableUserModal.tsx:381`) y un worklet de audio cargado desde `blob:` (`useVoiceActivity.ts:139-140`) | La propuesta del 25 no contaba con el worklet. El build no tiene scripts en línea ni URI `data:` |
| **SEG-09b** | cambiado | El tope ya está hecho en ② (SEG-09a, 2 000 caracteres). La retención sigue sin existir: `safety_event_repository.py:173-216` acumula cada nota (`:201`), el cron solo quita `message_id` (`redact_old_message_ids.py:80-87`) y borrar la cuenta deja las notas | Hay una segunda copia, que la propuesta no contaba: `safety_events_service.py:278-285` escribe la nota en la bitácora (`"notes"`, `:283`) |
| **R-1 residual** | vigente | La lista está en `audit_service.py:156-165` y la limpieza en `:168-223`, con el criterio transitorio del correo en claro en `:208` | Inventario del 27: 41 llamadas, 38 con `details` y 2 de ellas no literales (`consent_service.py:175`, `config_router.py:121`); 53 claves, 5 clasificadas |
| **Supresión** | vigente | `DELETE /users/me/messages` (`data_control_router.py:219-245`) no tiene consumidor en `frontend/src`, y «Mis datos» (`Settings.tsx:1246-1287`) no lo ofrece | Dicen que existe un botón `DATA_RETENTION_POLICY.md:29` y `:103`, `ADMIN_PANEL.md:837` y el comentario de `data_control_router.py:215` |
| **SEG-11** | vigente | `safety_event_router.py:12-30`; guarda `session_id=body.session_id` (`:21`) sin comprobar de quién es | Deducido, sin reproducir: un `session_id` inexistente choca con la clave foránea (`models/safety_event.py:27`) y da 500. Pasa sin manipular nada, con la URL de una conversación recién borrada, porque el panel lee la sesión de la URL (`StudentLayout.tsx:44`) |
| **SEG-13** | **cambiado el 2026-10-17**: el servidor se queda sin clave (riesgo aceptado); en el repositorio, vigente | `.env.example:32-33`, que contradicen `DEPLOY_RUNBOOK.md:133-134` | Si la función de Modal exige hoy una clave se ve en el repositorio externo `Gemma4-Mabel`. Comprobarlo con una petición despierta la GPU, así que no se hizo |
| **Contraseña actual errónea** (nuevo) | **resuelto el 2026-10-13** (grupo 2, adelantado) | `auth_router.py:285-289` respondía 401. `client.ts:29-34` no exime la ruta, `:84-99` cierra la sesión y `ChangePasswordModal.tsx:155-158` pinta además su propio error | Verificado leyendo el código y la prueba del interceptor (`api/__pruebas__/errores-de-sesion.test.ts`). Reproducido en navegador el 2026-10-13, antes de arreglarlo: 401, el token borrado y «Sesión expirada» |
| **Caché del historial** (nuevo) | vigente | `vite.config.js:137-149` (`NetworkFirst`, 5 s, 7 días, 100 entradas); en `frontend/src` no aparece `caches.`. `authStore.ts:143-158` no borra nada, y `DeleteAccountModal.tsx:31-43` limpia el almacenamiento sin cerrar el store. El borrador se guarda sin cuenta (`client.ts:90-92`) y se restaura sin mirarla (`Chat.tsx:482-487`) | La exposición a otra cuenta está deducida del código de Workbox instalado (`NetworkFirst._getTimeoutPromise` cae a la caché, y la caché casa por URL); sin reproducir en navegador |
| **SEG-12** | fuera de este cambio | Riesgo aceptado por el PO el 2026-09-08 | SEG-07 no lo mitiga: quien tenga `JWT_SECRET` también puede firmar la versión |

Esfuerzo: **31-50 h**, más el coste fijo de las tandas. La propuesta del 25 estimaba 23-36 h sin SEG-11, SEG-13 ni los dos hallazgos nuevos.

## What Changes

- **Contraseña actual errónea (nuevo; hecho el 2026-10-13)**: `PUT /auth/change-password` responde **403**, y no 401, cuando la contraseña actual no coincide. Sigue contando para el límite de R-4. El modal trata el 403 como hoy trata el 401, y un 401 en esa ruta vuelve a significar solo «tu sesión ya no vale».
- **Caché del historial (nuevo)**: entrar, salir, recibir un 401, borrar la cuenta y suprimir el historial borran las cachés de la API del service worker. El borrador guardado al caducar la sesión lleva el id de su cuenta y solo vuelve a ella. El borrado de cuenta pasa por `logout()`. Una prueba falla si aparece una caché de `/api/` que la purga no conoce.
- **SEG-08a**: un middleware ASGI puro añade a toda respuesta `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options: DENY` y `Content-Security-Policy: frame-ancestors 'none'`. Con `CANONICAL_HOST` configurado añade también `Strict-Transport-Security`: un día en el primer despliegue y un año tras una semana sin incidencias.
- **Supresión**: un botón en Ajustes → «Mis datos» para borrar todas las conversaciones. Abre un diálogo que dice qué se borra y qué se conserva, y exige escribir «CONFIRMAR». El backend pasa a exigir esa confirmación, como `DELETE /users/me` exige «ELIMINAR». Al terminar borra la caché y avisa de cuántas se borraron. Se corrigen los tres documentos que ya lo daban por hecho.
- **SEG-11**: el evento `redirect_shown` guarda la sesión solo si es del propio estudiante, incluidas sus conversaciones ocultas. Si es ajena o no existe, lo registra sin sesión, en vez de atribuirlo a otra persona o de fallar con un 500.
- **SEG-07**: una columna `users.token_version` (migración 015, diseñada con el skill `database-schema-designer`) y el claim `ver` en el JWT, que el middleware compara.
  - Cambiar o restablecer la contraseña incrementa la versión en el mismo `UPDATE` que escribe el hash y anula los enlaces de recuperación pendientes. También el reinicio del administrador de `seed_admin`.
  - El dispositivo que cambia la contraseña recibe un token nuevo con el mismo vencimiento y sigue dentro.
  - Un token sin `ver` vale como versión 0, así que el despliegue no expulsa a nadie.
- **R-1 residual**: cada clave que se escribe en la bitácora queda clasificada en una de tres listas: la que identifica al actor, la que no lleva datos personales y la de texto libre del personal. Una prueba AST falla si aparece una sin clasificar. El criterio del correo en claro se retira solo si una lectura de producción confirma que no queda ninguna fila con `detail ? 'email'`.
- **SEG-09b**:
  - El cron L2 vacía el texto de cada nota de revisión cuando cumple el plazo que decida el PO, contado desde la fecha de la propia nota, en las dos copias. Conserva la fecha, el estado y el rol, y deja una marca de nota retirada que el panel enseña.
  - Borrar la cuenta del estudiante retira sus notas en el acto, por los dos caminos de borrado.
  - El campo de notas avisa de que la administración técnica también las lee y de cuándo se borran.
- **SEG-08b**: la política de contenido completa, en la misma cabecera: `script-src 'self'` sin `blob:` ni scripts en línea, estilos propios y de Google con `'unsafe-inline'`, y fuentes de Google también en `connect-src`, que usa el service worker. El worklet del medidor de voz pasa a un archivo estático. La serie e2e se corre contra el build servido por FastAPI con un detector de violaciones.
- **SEG-13** (reducido por el PO, 2026-10-17): el servidor del modelo **no** exige clave; es un riesgo aceptado, acotado por `max_containers=2`. `.env.example` deja de publicar la URL y `not-used`, una prueba lo vigila, y el runbook dice que no se exige, su cota y qué poner en `LLM_API_KEY`. Nada en Modal ni en Railway.

## Capabilities

### New Capabilities
- `cabeceras-de-seguridad`: las cabeceras HTTP que envía la aplicación (SEG-08a y SEG-08b).
- `derechos-del-titular`: cómo ejerce el estudiante la supresión de su historial desde la aplicación.
- `sesion-en-el-dispositivo`: qué conserva el navegador de una sesión, y cuándo lo borra.

### Modified Capabilities
- `auth-backend`: se modifica el requisito «JWT authentication middleware», que pasa a comparar la versión de sesión. Se añaden dos requisitos: cambiar o restablecer la contraseña cierra las demás sesiones, y una contraseña actual errónea no se confunde con una sesión caducada.
- `eventos-de-seguridad`: se añaden la retención de las notas de revisión (SEG-09b) y la atribución del evento del panel SOS (SEG-11).
- `bitacora-de-auditoria`: se añaden el contrato de las claves y la limpieza sin el correo en claro (R-1 residual).
- `proveedor-llm`: se añade que el repositorio no publica la dirección del servidor del modelo y que su falta de clave es un riesgo aceptado y documentado (SEG-13).

La propuesta del 25 ponía la retención y el contrato de la bitácora en `privacidad-d29`. Ningún requisito de ese spec describe lo que cambia (trata de quién ve la identidad), así que van a los specs de su tema.

## Impact

- **Backend**:
  - `app/middleware/auth.py`, `app/services/auth_service.py`, `app/routers/auth_router.py`, `app/services/account_service.py`, `app/schemas/auth.py`, `app/repositories/user_repository.py`, `app/repositories/password_reset_repository.py`, `app/models/user.py` y la migración nueva `alembic/versions/015_…`;
  - `app/main.py` y un middleware nuevo en `app/middleware/`;
  - `app/routers/safety_event_router.py`, `app/routers/data_control_router.py`, `app/schemas/preferences.py`, `app/services/history_service.py`;
  - `app/services/audit_service.py`, `app/services/account_service.py` y `app/services/admin/users_service.py` (los dos caminos de borrado), `app/repositories/safety_event_repository.py`, `app/services/admin/safety_events_service.py` y `app/schemas/admin.py`;
  - `scripts/redact_old_message_ids.py`, `scripts/seed_admin.py` y `scripts/token_de_prueba.py`.
- **Frontend**:
  - `api/client.ts`, `stores/authStore.ts`, un módulo nuevo en `utils/` para la purga, `components/settings/ChangePasswordModal.tsx`, `DeleteAccountModal.tsx` y un diálogo nuevo para la supresión;
  - `pages/Settings.tsx` (o su ruta nueva, si ⑪ la movió antes), `pages/admin/SafetyEvents.tsx`, `hooks/useVoiceActivity.ts` y un worklet en `public/`;
  - `playwright.config.ts`, con un proyecto contra el build, y tres e2e nuevas.
- **Configuración**: `.env.example`, `.gitignore` (`backend/static/`) y el comentario de `railway.cron.toml`.
- **Documentación**: `docs/API_REFERENCE.md`, `BACKEND_SERVICES.md`, `DB_SCHEMA.md` y `db/schema_postgresql.sql`, `DATA_RETENTION_POLICY.md`, `DEPLOY_RUNBOOK.md`, `ADMIN_PANEL.md`, `FRONTEND_COMPONENTS.md`, `INTERFACES_MVP.md`, `TESTING_STRATEGY.md`, el plan de mitigación y `CLAUDE.md`.
- **Fuera del repositorio**: nada. La clave en Modal y la variable en Railway quedaron fuera del alcance por la decisión 9 del PO.
- **Datos**: una migración aditiva, sin escrituras manuales. La primera corrida del cron retira el texto de las notas vencidas: antes del merge se hace un ensayo de solo lectura y el PO lo aprueba.

## Ventana y orden

**Ventana C**, salvo lo que el PO adelante:
- **Grupos 2 y 3** (los dos hallazgos nuevos): arreglos pequeños, sin migración ni API nueva. Caben en la ventana B si el PO lo pide.
- **Grupo 4** (SEG-08a): riesgo bajo; cabe en A o en B.
- **Grupo 5** (supresión): es comportamiento nuevo y borra datos del estudio, así que solo cabe en A (hasta el 2026-10-01) o en C. Si se adelanta, cambia cómo se recogen los datos (ver `design.md`).
- **SEG-07, SEG-09b, R-1 y SEG-08b**: van en C. SEG-07 toca todas las peticiones y trae migración, y SEG-08b puede romper la SPA.

Orden respecto de los otros siete cambios de arquitectura:
- **Después del grupo 7 de ⑧ `limpieza-previa`**, que se está haciendo en otra rama: toca `Settings.tsx`, `ConfirmModal.tsx`, `audit_service.py:34` y `vite.config.js`, los mismos archivos que la supresión, el contrato de claves y la purga.
- **Después de ⑫ `ci-completo`** para los grupos 7 y 9. Su PostgreSQL en el CI (Q-3) aplica la migración 015 con subida, bajada y `alembic check`, y su prueba del cron (Q-2) cubre la corrida que SEG-09b amplía. Sin ⑫, las dos cosas se validan solo en local, con la marca `postgres`. No afecta a los grupos 2 a 6.
- **Con ⑪ `archivos-grandes`** hay solo una dependencia de rutas: A-10 mueve `Settings.tsx` a `components/settings/`, y el que vaya segundo sigue la ruta del primero.
- **Con ⑯ `convenciones-y-herramientas`**: los mensajes nuevos se escriben ya con tildes (C-2) y los centinelas nuevos se comparan por igualdad (A-8).
- **Con ⑨, ⑩, ⑬ y ⑮** no hay dependencia. Si ⑨ entra antes, las llamadas nuevas van por su capa de API. Las notas de SEG-09b tocan `SafetyEvents.tsx`, que ⑬ reorganiza, así que el segundo en llegar adapta el aviso.
- Dentro del cambio, **SEG-08b va la última y en su propio merge**, para poder revertirla sola.

## Decisiones del PO que aplica

- **2026-09-08**: no rotar `JWT_SECRET`. SEG-12 queda como riesgo aceptado, y la versión de sesión no lo sustituye.
- **2026-09-23**: límites de R-4 por cuenta, en memoria y no por IP. El cambio de contraseña sigue compartiendo el límite del inicio de sesión, y la versión de sesión no toca R-4.
- **2026-09-22 (R-1)**: los dos caminos de borrado limpian igual, y el borrado desde el panel conserva el rastro del administrador. La retirada de notas al borrar una cuenta sigue esa misma regla.
- **2026-09-13 (D-29)**: la identidad del estudiante solo la ve el revisor clínico. El administrador ya lee las notas de revisión en la cola y en la bitácora; este cambio no lo re-discute, solo avisa en el campo y pone plazo al texto.
- **2026-09-26 (SEG-09a, en ②)**: tope de 2 000 caracteres por nota. Aquí queda la retención.
- **D-15** (PWA, 2026-03-01) y la revisión de su alcance sin conexión del 2026-05-25 (CR-04): la PWA lee el historial sin conexión. La caché se conserva, y lo que se añade es borrarla al entrar, al salir y al suprimir.
- **D-14**: borrado duro, y `safety_events.user_id` en `SET NULL`. La supresión borra las conversaciones y deja los eventos sin su conversación.
- **2026-09-25**: formalizar en OpenSpec, desplegar cada cambio por separado, y ⑭ en la ventana C con sus P2 adelantables.
- **Pendientes (PO)**, detalladas en `design.md`:
  - el plazo de retención de las notas;
  - si se retiran las notas al borrar la cuenta;
  - el botón de supresión y su texto;
  - si se adelanta alguno de los grupos 2 a 5.

## Qué NO se hace

- **No se rota `JWT_SECRET`** (PO, 2026-09-08).
- **No se pasan los límites de R-4 a por IP** (PO, 2026-09-23).
- **No se retira `enmascarar_correos_de_la_bitacora.sql`**: es el remedio si se restaura una copia anterior al 22 de septiembre, y el runbook lo dirá.
- **No se mueve el token a una cookie `httpOnly` con CSRF**, la propuesta completa de SEG-08. Es un cambio de flujo de todo el cliente, y la versión de sesión ya da la revocación que faltaba.
- **No se acorta «recordarme»** (7 días) sin decisión del PO: sería cambiar una constante.
- **Ni HSTS `preload` ni `includeSubDomains`**, ni `Permissions-Policy`, COOP o COEP.
- **No se añade una ruta de informes de CSP**, ni se despliega en `Report-Only` (motivo en `design.md`, D9).
- **No se añade `Vary: Authorization`**: Workbox caduca las entradas borrando por URL, y con `Vary` no las encontraría.
- **No se deja de cachear el historial** en el service worker (D-15 y CR-04 del 2026-05-25).
- **No se cambia qué ve el administrador** de las notas en la cola y en la bitácora (D-29).
- **No se toca el texto del consentimiento** (R-3, aparcado por el PO el 2026-09-23).
- **No se retiran las notas de Reportes** (`review_report`): no son clínicas y caen en cascada con el mensaje o la cuenta.
- **Deshabilitar una cuenta no incrementa su versión**: el middleware ya la corta en cada petición.
- **No hay un botón de «cerrar todas mis sesiones»**, aunque la versión lo haría posible.
- **No se escribe en producción a mano**. La migración la aplica el despliegue (`alembic upgrade head` del `Dockerfile`) y la retención la hace el cron; antes de su primera corrida hay un ensayo de solo lectura.
- **No se toca el repositorio `Gemma4-Mabel`** desde este cambio: lo hace su dueño.
