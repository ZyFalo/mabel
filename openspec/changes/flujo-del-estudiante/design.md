## Context

Lo verificado en el código el 2026-09-25, con lo que no coincide con la auditoría marcado como tal.

- **El saludo (ARQ2-01)**:
  - `POST /sessions/{id}/greeting` (`routers/session_router.py:179-204`) no declara `response_model`: devuelve `{"greeting": None}` o `{"greeting": result}`.
  - `ChatService.generate_greeting` (`services/chat_service.py:1006`) solo evita repetir el saludo si hay mensajes guardados (`:1017-1020`); sin historial nunca los hay.
  - Devuelve `created_at` en dos formatos: `str(msg.created_at)` con historial (`:1228`) e `isoformat()` sin él (`:1230`).
  - El cliente pide el saludo y, si llega, recarga el hilo con `loadMessages` (`pages/Chat.tsx:436-441`); sin historial el hilo llega vacío y el texto se pierde.
  - **No citado en la auditoría**: `pages/Voice.tsx:215-235` repite el mismo patrón con `voice_mode=true`.
  - `loadMessages` ya conserva el hilo en memoria cuando el servidor devuelve una lista vacía y el hilo es de la misma sesión (`stores/chatStore.ts:201-204`). En eso se apoya el arreglo.
  - Los e2e interceptan `/greeting` con `{greeting: null}` en siete sitios (`cabecera-comun`, `responsive` ×2, `renombrar-y-checkin-tardio` ×2, `voz-y-silencio` y `apilamiento`), así que ninguno pasa por el camino real.
- **Escrituras de la sesión (ARQ2-02)**:
  - `_anotar_turno_fallido` (`chat_service.py:504-523`) copia el `meta` del objeto que recibe, cargado al empezar el turno, y lo escribe entero.
  - El ajuste del check-in (`:440-501`) hace lo mismo con `checkin_original`, `checkin_ediciones` y `checkin_tardio`.
  - `_maybe_title_session` (`:919-990`) mira `topic_hint` en el objeto cargado al empezar el turno y escribe sin condición.
  - `SessionRepository.update` (`repositories/session_repository.py:55-58`) hace `setattr` y `flush`. `rename_session` (`:525-548`) escribe sin condición, y así debe seguir.
  - El doble `tests/support.py` solo evalúa `=`, `AND`, `OR` y `->>` (y falla con `NotImplementedError` ante lo demás); las pruebas del chat usan dobles de repositorio propios (`test_cierre_del_turno.py`, `test_ajuste_del_checkin.py`). Ninguno ejecuta SQL de PostgreSQL. Hay Postgres local en `docker-compose.yml` (`postgres:16-alpine`, puerto 5433).
- **Errores de sesión en el stream (A-6)**:
  - La ruta `fetch` (`chatStore.ts:212-254`) lanza `MensajeNoEnviado` con el `detail` ante cualquier respuesta no correcta.
  - El interceptor (`api/client.ts:67-125`) sí trata el 401 (guarda el borrador leyendo el `textarea`, limpia la sesión y llama a `onSessionExpired`) y el 403 de consentimiento (redirige una sola vez, con `consentRedirecting`).
  - El borrador se restaura en `Chat.tsx:465-468`.
- **Fechas en `SessionDetail` (C-3a)**:
  - `formatDateTime` (`pages/SessionDetail.tsx:60-68`) no tiene guarda.
  - `utils/formatoDeFechas.ts` sí la tiene, en su `formatear` privado (`:43`), pero sus formatos públicos usan día y mes con dos dígitos, distintos del que ve hoy el estudiante (día, mes abreviado, año y hora).
- **Contraste (Q-5)**:
  - La auditoría cita `CheckIn.tsx:391`. Hoy el color de las opciones no seleccionadas está en `CheckIn.tsx:413` y `:423` (el `onMouseLeave` lo repone), y hay más usos en `:656`, `:701` y `:857`.
  - La fuerza de la contraseña está en `components/auth/PasswordRules.tsx:30-32` (`--warn-600`, `--success-600`). El contacto tras rechazar el consentimiento, en `pages/ConsentRejected.tsx:199` (11,5 px).
  - **No citado en la auditoría**: la búsqueda encuentra más usos de `--ink-400` como color de texto en Ajustes (`ArcoExportModal.tsx:84` y `:202`, `DeleteAccountModal.tsx:167`, `SettingsNavItem.tsx:77`) y en `components/chat/SessionHeader.css:101`.
  - Otros usos son de iconos (`Input.tsx`) o de controles deshabilitados (`ConfirmHideHistoryModal.tsx:249`), que WCAG no exige a 4,5:1.
  - `test/tokens-de-color.test.ts` mide los valores de los tokens, no dónde se usan.
- **Carga inicial (E-3a)**:
  - `App.tsx:9-17` importa de forma estática `AdminLayout` y las 8 páginas del panel; `recharts` solo lo importan `components/admin/charts/*`, que a su vez solo usan `Dashboard` y `Metrics`.
  - **No citado en la auditoría**: el precache de Workbox (`vite.config.js:64-76`, sin `globIgnores`) guarda por defecto todos los trozos del build. Con `React.lazy` solo, el móvil del estudiante seguiría descargando el panel en segundo plano al instalar el service worker.
  - **Tampoco citado**: `pages/Onboarding.tsx:5` importa `components/admin/InfoHint`, un componente del panel usado por el estudiante (9 archivos lo usan y 22 referencias en `docs/`).

## Goals / Non-Goals

**Goals:**
- Que el estudiante con el historial apagado vea su saludo una vez por entrada, sin que se genere y se tire en cada visita.
- Que ninguna escritura del turno borre lo que otra escribió en medio, empezando por el rastro del ajuste del check-in.
- Que caducar el token al enviar no cueste el borrador, igual que en el resto de la aplicación.
- Que el estudiante no vea «Invalid Date» ni texto por debajo de 4,5:1.
- Que el panel no viaje al móvil del estudiante ni en la primera carga ni en el precache.

**Non-Goals:**
- Guardar el contenido del saludo sin historial, en ningún sitio.
- Separar `chat_service.py` (ARQ2-03b), cambiar el esquema o añadir columnas de versión.
- Unificar el resto de copias de funciones de fecha (C-3b) o diferir las rutas del estudiante.
- Meter los e2e en el CI (Q-4).

## Decisions

1. **Contrato del saludo con `response_model`** (`GreetingResponse` en `schemas/chat.py`, con `id: UUID | None` y `created_at: datetime`).
   - *Descartado*: arreglar solo el formato de la fecha en el servicio, porque el contrato seguiría siendo implícito y volvería a divergir.
2. **Sin historial, Mabel saluda una sola vez por conversación** (flujo aprobado por el PO el 2026-09-26).
   - El cliente añade al hilo en memoria el saludo que devuelve el servidor cuando no se guardó (`anadirSaludoEnMemoria`), en `Chat.tsx` y en `Voice.tsx`, y no lo vuelve a pedir mientras ese hilo siga en memoria.
   - El servidor anota **solo la hora** del saludo en `sessions.meta` (`saludo_generado_at`), a través de `fusionar_meta` (decisión 5), nunca su contenido. Con esa marca, un segundo `POST /greeting` no llama al modelo y responde que ya saludó; así una recarga no repite la generación, ni la espera de un arranque en frío, ni el gasto de cupo.
   - Tras recargar, el hilo aparece vacío con el aviso de la decisión 2.ter: lo que se habló no se guardó, que es lo que el estudiante eligió.
   - **Un saludo que no llegó a quien lo pidió no cuenta como dado** (precisado por el orquestador en la validación del 2026-09-26, coherente con el sentido de la decisión del PO: no repetir un saludo que el estudiante vio). Si el modelo falla, o si el cliente ya se desconectó cuando el saludo termina —un saludo en frío tarda de 139 a 201 s y Cloudflare corta a los 125—, el servidor no escribe la marca y lo genera cuando se vuelva a pedir. La marca se escribe después del modelo, en su propia transacción. Para ver la desconexión, la redirección al dominio canónico pasó de `@app.middleware("http")` a un middleware ASGI puro: un `BaseHTTPMiddleware` envuelve el `receive` y `request.is_disconnected()` devolvía siempre `False` (C1/P1).
   - Voz añade al hilo en memoria un saludo que llega con la pantalla ya cerrada, como el chat: el servidor ya lo dio por dado (C2). Y si llega con otra conversación a la vista, no toca su hilo: espera en un mapa en memoria del store (`saludosPendientes`, nunca en el almacenamiento) y entra en el de la suya cuando se carga vacío (segunda validación, C3).
   - *Descartado*: regenerar el saludo en cada recarga. El saludo resume un check-in que el estudiante ya leyó, gasta GPU y cupo, puede obligarle a esperar un arranque en frío, y sobre un hilo vacío da a entender que la conversación sigue.
   - *Descartado*: guardar el saludo aunque el historial esté apagado, porque contradice lo que el estudiante eligió.
2.bis. **Sin historial, la conversación abierta tiene memoria, con turnos firmados** (hallazgo del 2026-09-26; no estaba en las auditorías). Hoy `send_message` construye, sin historial, `messages = [{"role": "user", "content": content}]`: Mabel responde cada mensaje como si fuera el primero.
   - El cliente envía con cada mensaje los turnos anteriores de su hilo en memoria (`SendMessageRequest.contexto`, hasta `CONTEXT_WINDOW_SIZE` turnos, cada uno con su tope de longitud). El servidor los usa para responder y no los guarda.
   - Cada turno lleva una **firma HMAC** que emite el servidor: la del mensaje del estudiante y la de la respuesta de Mabel viajan en el evento `done`, y la del saludo en su respuesta. La firma cubre la sesión, el rol y el contenido, y usa una clave derivada del secreto del despliegue con su propio ámbito, como los seudónimos de `app/core/anonimizacion.py`. El servidor descarta en silencio todo turno sin firma válida y lo anota en el log sin contenido.
   - Por qué firmar: sin firma, un estudiante podría falsificar «respuestas de Mabel» para dirigir al modelo, o colar en el contexto texto que el servidor nunca recibió. Con firma, **cada turno** es exactamente lo que el servidor produjo o recibió, en esa conversación y con ese rol.
   - Qué no garantiza (validación del 2026-09-26, C4/D4; riesgo residual aceptado, ver «Risks»): el orden, la repetición ni la omisión, porque cada turno se verifica por separado; y no todo lo firmado pasó por el filtro de riesgo: el saludo no pasa por ninguno, con historial o sin él.
   - El mensaje de un turno en el que el modelo no respondió también se firma, en el evento de error: con historial ya estaba guardado y volvía al modelo en el turno siguiente (C5). Una firma que no es texto ASCII se descarta antes de compararla: `hmac.compare_digest` lanzaba y cortaba el stream (C6).
   - *Descartado*: guardar el contexto en la memoria del proceso del servidor. Se perdería en cada despliegue, no sirve con más de un proceso, y sería retener en el servidor lo que el estudiante pidió no guardar. El navegador ya tiene el texto.
   - *Descartado*: aceptar los turnos sin firma. El riesgo lo corre justo el estudiante, en un sistema de salud mental.
2.ter. **Un aviso permanente y discreto** en las conversaciones sin historial, en el chat y en el modo voz: «Tu historial está apagado: esta conversación no se guarda y empezará de cero si recargas o sales». Explica el hilo vacío tras una recarga, y pone la expectativa antes de perder nada, no después.
   - En el chat, sobre el compositor. En Voz, al pie de la franja de la conversación, entre los turnos y la barra: dentro de la altura reservada de la conversación, para no quitársela a Mabel. Bajo la barra, como se implementó primero, su altura se la comía la zona de Mabel y en un móvil corriente su cara pasaba bajo la cabecera (validación, I1). Además, la figura de Mabel se encoge si falta alto, y la franja de la conversación se limita a `min(240px, 32vh)`.
3. **Un modelo falso para los e2e, fuera del producto.** Un servidor local compatible con OpenAI (`frontend/e2e/modelo-falso.mjs`, con streaming y texto determinista) contra el que se arranca el backend de las pruebas con `LLM_BASE_URL`. La base local tiene `llm_provider_active = mabel_gemma4`, que usa el adaptador OpenAI-compat.
   - *Descartado*: un proveedor falso en `services/llm/`, porque sería código de producción que `system_config` podría activar.
   - *Descartado*: Gemini real con una clave de desarrollo, por el cupo (el banco de prompts lo agotó el 2026-09-19 y tumbó el chat) y por el no-determinismo.
   - `page.route` con un saludo simulado se queda como comprobación complementaria del cliente, pero no sustituye al camino real, que es lo que la auditoría señala.
4. **Título con `UPDATE … WHERE topic_hint IS NULL`.** Es una sola sentencia, atómica y válida también en SQLite.
5. **`meta` con bloqueo de fila y fusión sobre el valor vigente**:
   - `SessionRepository.fusionar_meta(session_id, aplicar)` relee la fila con `SELECT … FOR UPDATE`, aplica solo las claves del escritor y hace `flush`, **sin `commit()`**: el repositorio no confirma (D-12; A-4 ya cuenta cuatro commits en repositorios y este cambio no puede sumar otro). El servicio que la llama confirma inmediatamente después, para que el bloqueo dure lo mínimo. La usan los tres escritores de `meta`.
   - El bloqueo nunca se mantiene durante una llamada al modelo: el turno fallido se anota cuando el stream ya terminó.
   - *Descartado*: `meta = meta || :parche` en SQL, la propuesta de la auditoría. Sirve para claves sueltas, pero `turnos_sin_respuesta` y `checkin_ediciones` son listas que hay que ampliar y recortar a las últimas N, lo que exige SQL propio de PostgreSQL que los dobles no pueden evaluar.
   - *Descartado*: una columna de versión (concurrencia optimista), porque exige migración antes del estudio.
   - *Descartado*: releer sin bloqueo justo antes de escribir, porque estrecha la ventana pero no la cierra.
6. **Una prueba de PostgreSQL que se salta sin base.** `backend/tests/postgres/` con la marca `postgres`, que se ejecuta si existe `PRUEBAS_POSTGRES_URL` (la base de `docker compose`, en el 5433). Queda en el repositorio para el día en que el CI tenga Postgres (Q-3).
   - *Descartado*: un guion suelto en `scripts/`, que no se volvería a ejecutar.
7. **Una sola función para los errores de sesión** (`atenderErrorDeSesion` en `api/client.ts`), que usan el interceptor y la ruta `fetch`. El interceptor sigue leyendo el borrador del `textarea`; la ruta `fetch` pasa el texto que intentaba enviar. Después se sigue lanzando `MensajeNoEnviado`, para que `Chat.tsx` devuelva el texto al cuadro.
   - *Descartado*: enviar el stream por axios, que en el navegador no expone el cuerpo como flujo.
   - *Descartado*: copiar la lógica en `chatStore`, porque dos copias divergen, que es justo el hallazgo A-6.
8. **Un formateador público con el formato del estudiante** en `utils/formatoDeFechas.ts`, que reutiliza la guarda de `formatear`.
   - *Descartado*: una guarda local en `SessionDetail`, que sería otra copia (el problema de C-3).
   - *Descartado*: `fechaYHora`, que cambiaría el formato que ve el estudiante.
9. **Contraste**:
   - Los usos de texto pasan a `--ink-500`, `--warn-700` y `--success-700`, incluido el `onMouseLeave` de `CheckIn.tsx:423`.
   - `tokens-de-color.test.ts` recorre el código del estudiante (`import.meta.glob` con `?raw`, sin `pages/admin/` ni `components/admin/`) y falla ante `color` con un token por debajo de 4,5:1 que no esté en una lista de excepciones con su motivo.
   - Se añade un e2e con axe y `color-contrast` en Chromium sobre el check-in, el registro y la pantalla de rechazo, esperando a que no haya animaciones (`esperarQuietud`).
   - *Descartado*: una regla propia de ESLint, más pesada, y axe en jsdom, que no resuelve variables.
10. **Carga inicial**:
    - `React.lazy` en `AdminLayout` y las 8 páginas, con un `Suspense` dentro de la rama del panel.
    - `build.manifest: true`, trozos del panel y de `recharts` con prefijo `panel-` (`chunkFileNames` para las páginas y `manualChunks` solo para `recharts` y sus dependencias de gráficas) y `workbox.globIgnores: ['**/panel-*']`.
    - `InfoHint` no se mueve: es pequeño y lo importa una página del estudiante, así que queda en el trozo de entrada; la comprobación solo vigila las páginas, `AdminLayout` y `recharts`.
    - *Descartado*: `React.lazy` sin tocar el precache, porque el estudiante seguiría descargando el panel en segundo plano.
    - Tras un despliegue, una pestaña abierta desde antes pide trozos que ya no existen (validación, C8). Cada trozo va envuelto en `conRecargaSiFaltaElTrozo(nombre, …)`: ante un fallo de carga —no uno de ejecución—, pide al service worker la versión nueva, espera a que tome el control (como mucho 4 s) y recarga; una vez por trozo y por minuto, con la guarda a nombre de ese trozo. Sin la actualización, la recarga la atendía el service worker viejo con su `index.html` (segunda validación, C1); con una guarda compartida, `AdminLayout` la borraba al cargar antes que su página y la pestaña recargaba en bucle (P1).

## Risks / Trade-offs

- **[El `Suspense` del panel parpadea al entrar]** → solo afecta a administradores, y en red local el trozo tarda milisegundos.
- **[Una dependencia compartida acaba en el trozo `panel-`]** → el trozo de entrada lo importaría de forma estática y el estudiante lo descargaría fuera del precache. `comprobar-carga-inicial.mjs` falla en ese caso.
- **[El servidor falso no habla exactamente el formato de streaming]** → se prueba primero contra el adaptador real en una prueba de backend, incluido el trozo final de `usage`.
- **[`FOR UPDATE` no hace nada en SQLite ni en los dobles]** → la carrera real solo se valida con la prueba de PostgreSQL. La tarea de cierre la ejecuta con `docker compose` antes del commit.
- **[El bloqueo de fila se cruza con los `commit()` de `capacidad-bajo-carga`]** → por eso este cambio va después de ese. El bloqueo solo existe entre `fusionar_meta` y el `commit()` que el servicio hace justo después; una prueba comprueba que el repositorio no confirma.
- **[Doble aviso de sesión caducada si el stream y otra petición reciben 401 a la vez]** → `onSessionExpired` abre un estado del modal, y repetirlo es inocuo; se comprueba en la prueba del store («dos 401 a la vez no se pisan», en los dos órdenes: el borrador sobrevive y nadie salta a `/login`). Faltaba hasta la validación (D7).
- **[La firma no ata el orden ni la continuidad del contexto]** → **riesgo residual aceptado** (decisión del orquestador en la validación del 2026-09-26, C4/D4; no se encadenan firmas en este cambio). Quien manipule la API a mano puede reordenar, repetir u omitir sus turnos firmados: poner una respuesta real de Mabel detrás de otra pregunta suya, o quitar aquella en la que Mabel le habló de las líneas de ayuda. No puede poner en boca de Mabel un texto que no dijo ni cambiar el rol de un turno. Se limita a la propia conversación del estudiante; el check-in y las líneas de crisis se vuelven a inyectar en cada turno, y el filtro de salida sigue revisando cada respuesta. El saludo firmado no pasó por el filtro de riesgo, igual que con historial. Documentado en `app/core/firma_de_turnos.py`, `BACKEND_SERVICES.md` y `DATA_RETENTION_POLICY.md` §6.5.
- **[Un middleware de Starlette oculta la desconexión]** → `@app.middleware("http")` es un `BaseHTTPMiddleware`, y bajo él `request.is_disconnected()` devuelve siempre `False` (validación, C1/P1). La redirección al dominio canónico es ahora un middleware ASGI puro, fijado por `tests/test_redireccion_canonica.py` (escritas antes del cambio) y `tests/test_saludo_con_la_pila_real.py`. Un middleware nuevo con `@app.middleware` volvería a ocultarla: esas pruebas lo cazan.
- **[El cambio de color se nota]** → `--ink-500` es más oscuro que `--ink-400`. Van capturas antes y después para el PO.
- **[El alcance de Q-5 crece]** → la prueba de usos obliga a decidir cada uso de texto: se corrige o entra en la lista con su motivo.
- **[El contexto firmado cambia el contrato del envío]** → `contexto` es opcional: un cliente antiguo sigue funcionando, sin memoria, como hoy. El evento `done` gana un campo; lo formaliza A-1 (`contratos-en-las-fronteras`) en el ciclo siguiente.
- **[Rotar el secreto invalida las firmas en vuelo]** → las conversaciones abiertas pierden la memoria anterior a la rotación y siguen funcionando. Rotar `JWT_SECRET` no está previsto (decisión del PO).
- **[El contexto viaja otra vez al servidor en cada mensaje]** → ya viajó una vez al enviarse, no se guarda ni se registra en los logs, y la ventana lo acota.

## Plan de validación

Cada mutación se aplica, se corren las suites afectadas (backend con `PYTHONDONTWRITEBYTECODE=1 python -B -m pytest`), se comprueba que falla la prueba nombrada con el mensaje esperado, se restaura y se comprueba con `cmp` que el archivo es idéntico al original.

| # | Mutación | Debe fallar |
|---|---|---|
| M1 | Sin historial, el cliente recarga el hilo sin añadir el saludo devuelto | «muestra el saludo cuando no se guardó» y el e2e |
| M2 | El cliente vuelve a pedir el saludo aunque el hilo en memoria ya lo tenga | «no vuelve a pedir el saludo al volver a entrar» y el conteo del e2e |
| M3 | Sin `response_model`, o `created_at` con `str()` | `test_saludo_guardado_con_fecha_iso` |
| M4 | `_anotar_turno_fallido` vuelve a escribir el `meta` de la copia cargada | `test_un_turno_fallido_no_borra_el_ajuste_del_checkin` |
| M5 | El ajuste del check-in vuelve a escribir el `meta` de la copia cargada | `test_un_ajuste_del_checkin_no_borra_un_turno_fallido` |
| M6 | El título automático sin la condición `topic_hint IS NULL` | `test_el_titulo_automatico_no_pisa_uno_manual` |
| M7 | La ruta `fetch` no llama a la función compartida con 401 | «con 401 guarda el borrador y avisa de la sesión caducada» |
| M8 | La ruta `fetch` no llama a la función compartida con 403 | «con 403 de consentimiento manda a re-aceptar» |
| M9 | El formateador de `SessionDetail` sin guarda | «una fecha inválida se muestra como —» |
| M10 | `var(--ink-400)` de nuevo en el texto de las opciones del check-in | «ningún texto del estudiante usa un token bajo 4,5:1» |
| M11 | `PasswordRules` de nuevo con `--warn-600` | la misma |
| M12 | Una página del panel importada de forma estática | `comprobar-carga-inicial.mjs` |
| M13 | Sin `globIgnores` para los trozos `panel-` | `comprobar-carga-inicial.mjs` |
| M14 | Sin historial, el servidor vuelve a enviar al modelo solo el último mensaje | `test_el_modelo_recibe_los_turnos_anteriores` |
| M15 | El servidor acepta turnos sin comprobar la firma | `test_un_turno_falsificado_se_descarta` |
| M16 | Sin historial, el servidor guarda los turnos del contexto | `test_no_se_guarda_ningun_mensaje` |
| M17 | El segundo `POST /greeting` sin historial vuelve a llamar al modelo | `test_tras_recargar_no_se_vuelve_a_generar` |

Además:
- la prueba de PostgreSQL contra la base de `docker compose`, con la carrera de dos conexiones;
- las 121 e2e más las nuevas (`saludo-sin-historial`, `contraste-del-estudiante`);
- el tamaño del JS inicial (gzip) y la lista del precache, antes y después, anotados en el commit;
- capturas antes y después de las pantallas con cambio de color.

## Migration Plan

- Sin migración de datos: `fusionar_meta` conserva las mismas claves de `meta`.
- Se despliega solo, cuando el PO pida el merge.
- Tras el despliegue:
  - comprobar en producción que el JS de entrada ya no contiene el panel y que `sw.js` no precachea trozos `panel-`;
  - **(PO)** entrar con una cuenta de estudiante con el historial apagado y un check-in hecho, y ver el saludo una sola vez al volver a entrar.
- Marcha atrás: revertir el commit. El service worker nuevo sustituye al anterior en la siguiente visita.

## Open Questions

1. ~~Tras recargar con el historial apagado, ¿regenerar el saludo?~~ **Decidido por el PO el 2026-09-26**: no se regenera; el hilo empieza vacío con el aviso de conversación sin guardar, y la conversación abierta recuerda lo hablado con turnos firmados (decisiones 2, 2.bis y 2.ter).
2. **(PO)** Q-5 encuentra más usos de `--ink-400` como texto que los tres de la auditoría (Ajustes y la cabecera de la sesión). Recomendación: corregirlos todos en este cambio y dejar en la lista de excepciones solo los iconos y los controles deshabilitados.
3. Si el servidor de modelo falso vive en `frontend/e2e/` (Node, junto a Playwright) o en `backend/scripts/` (Python). Recomendación: Node, para arrancarlo desde la propia configuración de Playwright.

## Decisiones del PO del 2026-09-26

- Sin historial: **Mabel saluda una sola vez por conversación**, la conversación abierta **recuerda lo hablado con turnos firmados**, y un **aviso permanente** explica que no se guarda (decisiones 2, 2.bis y 2.ter).
- Q-5: **se corrigen todos** los textos del estudiante por debajo de 4,5:1, no solo los tres citados; fuera quedan solo iconos y controles deshabilitados, con su motivo.
