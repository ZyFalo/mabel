## Why

El camino que recorre cada estudiante del estudio tiene seis defectos medidos. Ninguno es visible en las pruebas actuales, y dos tocan directamente los datos o el coste del estudio:

- La mitad de los usuarios tiene el historial apagado. Con el historial apagado, el saludo personalizado se genera, se paga y se tira en cada entrada, y el estudiante nunca lo ve (ARQ2-01). Con Mabel-Gemma4 activo, cada saludo tirado es una generación en GPU que puede despertar Modal, y gasta cupo del límite de R-4.
- El turno del chat escribe sobre una foto vieja de la sesión (ARQ2-02). Un turno fallido puede borrar el rastro del ajuste del check-in, que la tesis necesita, y el título automático puede pisar uno puesto a mano.
- Si el token caduca justo al enviar, el estudiante pierde el borrador y no ve el aviso de sesión caducada (A-6).
- `SessionDetail` pinta «Invalid Date» (C-3a).
- Varios textos del lado del estudiante no llegan a 4,5:1 de contraste, empezando por las opciones del check-in (Q-5).
- El estudiante descarga el panel de administración entero en su primera visita (E-3a).

Hallazgos: ARQ2-01 y ARQ2-02 (`docs/AUDITORIA_CODIGO_2026-09-24.md` §3.bis), A-6, C-3 (su parte de `SessionDetail`, C-3a), Q-5 y E-3 (su parte de `React.lazy`, E-3a) (§4 de la misma auditoría y `docs/AUDITORIA_CODIGO_2026-09-20.md`). Horas, riesgo y validación en `docs/PLAN_DE_MITIGACION_2026-09-24.md` (P1).

## What Changes

- **El saludo tiene un contrato declarado**: `POST /sessions/{id}/greeting` pasa a tener `response_model`, con `id` anulable y `created_at` como fecha, en un solo formato con y sin historial (ARQ2-01).
- **Sin historial, Mabel saluda una sola vez por conversación** (flujo aprobado por el PO el 2026-09-26): el cliente añade al hilo en memoria el saludo que no se guardó y no lo vuelve a pedir; el servidor anota solo la hora del saludo, así que al recargar no lo genera otra vez. Aplica a `Chat.tsx` y a `Voice.tsx`, que repite el patrón y la auditoría no cita (ARQ2-01).
- **Sin historial, la conversación abierta tiene memoria** (hallazgo del 2026-09-26, fuera de las auditorías): hoy el servidor manda al modelo solo el último mensaje y Mabel no recuerda nada de lo anterior. El cliente enviará los turnos del hilo en memoria, firmados por el servidor con HMAC para que no se puedan falsificar, y el servidor no los guarda.
- **Un aviso permanente** en las conversaciones sin historial: no se guardan y empezarán de cero al recargar o salir.
- **Escrituras de la sesión sin foto vieja**:
  - el título automático se escribe con un `UPDATE` condicionado a que la sesión no tenga nombre;
  - toda escritura de `sessions.meta` (rastro de turnos fallidos, ajustes del check-in, check-in tardío) se fusiona sobre el valor vigente en la base, bajo bloqueo de fila (ARQ2-02).
- **El envío por streaming trata 401 y 403 como el cliente HTTP**: con 401 guarda el borrador, limpia la sesión y abre el aviso de sesión caducada; con 403 de consentimiento redirige a re-aceptar. La lógica sale de `api/client.ts` a una función compartida (A-6).
- **`SessionDetail` no pinta «Invalid Date»**: usa un formateador compartido con guarda, sin cambiar el formato que ve el estudiante (C-3a).
- **Textos del estudiante con contraste AA**: los usos de `--ink-400`, `--warn-600` y `--success-600` como color de texto pasan a tokens que cumplen 4,5:1, o quedan justificados (controles deshabilitados, iconos). Además, `tokens-de-color.test.ts` pasa a medir los **usos** de los tokens, no solo sus valores (Q-5).
- **El panel sale de la carga inicial**: `React.lazy` en `AdminLayout` y en las 8 páginas del panel, y esos trozos quedan fuera del precache del service worker, para que el móvil del estudiante no los descargue en segundo plano (E-3a).

## Capabilities

### New Capabilities
- `sesiones-de-chat`: el estado de una conversación (nombre, `meta`, saludo) y sus garantías frente a escrituras concurrentes.
- `cliente-del-chat`: el comportamiento del cliente del estudiante frente a errores de sesión y en las vistas de una conversación.
- `accesibilidad-estudiante`: el contraste y la legibilidad de lo que ve el estudiante.
- `carga-inicial`: lo que descarga un estudiante al entrar y lo que no.

### Modified Capabilities
- `historial-opcional`: se añade un requisito sobre el saludo cuando el historial está apagado. La crea el cambio `red-de-pruebas-y-ci`; si este se archiva antes, este delta pasa a ser su primer requisito. Ningún requisito existente cambia.

## Impact

- Backend:
  - `app/services/chat_service.py` (`generate_greeting`, `_anotar_turno_fallido`, `_maybe_title_session`, el ajuste del check-in);
  - `app/repositories/session_repository.py` (dos operaciones nuevas);
  - `app/routers/session_router.py` y `app/schemas/chat.py` (el contrato del saludo).
- Frontend:
  - `pages/Chat.tsx`, `pages/Voice.tsx`, `stores/chatStore.ts`, `api/client.ts`, `pages/SessionDetail.tsx` y `utils/formatoDeFechas.ts`;
  - los componentes del estudiante con texto bajo contraste;
  - `App.tsx`, `vite.config.js` y `test/tokens-de-color.test.ts`.
- Pruebas nuevas:
  - backend, con dobles y una prueba contra Postgres local que se salta sin base;
  - vitest;
  - un e2e con un servidor de modelo falso, solo para las pruebas.
- Sin migraciones ni cambios de esquema. La interfaz cambia (saludo visible sin historial, colores de texto), así que las e2e forman parte de la validación.

## Ventana y orden

Ventana A. No en la B:
- ARQ2-02 cambia cómo se escribe `sessions.meta`, y ahí vive el rastro del ajuste del check-in que usa la tesis;
- ARQ2-01 cambia la entrada al chat.

Va después de `red-de-pruebas-y-ci`, y de `capacidad-bajo-carga` y `costura-del-proveedor`, que tocan las mismas funciones de `chat_service` (`send_message` y `generate_greeting`). Así se evitan conflictos y se valida sobre su red. La parte de frontend que no depende del backend (A-6, C-3a, Q-5, E-3a) puede ir antes, en paralelo.

## Decisiones del PO que aplica

- 2026-09-24: el estudio corre con Mabel-Gemma4. Cada saludo tirado cuesta una generación en GPU y puede despertar Modal.
- 2026-09-25: formalizar en OpenSpec, con specs que crecen desde ahora, y desplegar cada cambio por separado.
- 2026-09-23 (R-4): el saludo gasta cupo del límite de llamadas al modelo, así que no volver a pedirlo también protege ese cupo.

## Qué NO se hace

- **No persistir el contenido del saludo cuando el historial está apagado**, ni en el servidor ni en el almacenamiento del navegador: el estudiante pidió no guardar.
- **No diferir las rutas del estudiante** con `React.lazy`: pesan entre 7 y 16 KB y solo añadirían parpadeos de `Suspense` en el camino que todos recorren (auditoría del 20, §9).
- **No activar `color-contrast` en `test/render.tsx`**: jsdom no resuelve variables CSS. El contraste se mide sobre los usos en `tokens-de-color.test.ts`.
- **No partir `chat_service.py`**: primero las operaciones atómicas de este cambio; la separación por responsabilidad (ARQ2-03b) va después del estudio.
- **No añadir una columna de versión ni migraciones** para la concurrencia de `meta`.
- **No unificar el resto de copias de funciones de fecha** (C-3b): solo `SessionDetail`, que es la que pinta «Invalid Date» al estudiante.
- **No meter los e2e en el CI** (Q-4) ni generar tipos TypeScript desde OpenAPI (ARQ2-05 va antes).
