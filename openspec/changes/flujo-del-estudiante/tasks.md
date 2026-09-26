## 1. Verificar los hallazgos contra el código actual

- [ ] 1.1 Confirmar ARQ2-01:
  - el router del saludo sin `response_model` (`session_router.py:179-204`);
  - la comprobación de «ya saludó» que solo mira mensajes guardados (`chat_service.py:1017-1020`);
  - los dos formatos de `created_at` (`:1228` y `:1230`);
  - el patrón de recargar el hilo tras el saludo en `Chat.tsx:436-441` y en `Voice.tsx:215-235`.
- [ ] 1.2 Confirmar ARQ2-02: las copias de `meta` en `_anotar_turno_fallido` (`chat_service.py:504-523`) y en el ajuste del check-in (`:440-501`), y la comprobación de `topic_hint` sobre el objeto cargado en `_maybe_title_session` (`:919-990`)
- [ ] 1.3 Confirmar A-6 (`chatStore.ts:212-254` frente a `api/client.ts:67-125`), C-3a (`SessionDetail.tsx:60-68`) y la lista completa de usos de `--ink-400`, `--warn-600` y `--success-600` como color de texto en el código del estudiante
- [ ] 1.4 Confirmar E-3a: las importaciones estáticas de `App.tsx:9-17`, el precache sin `globIgnores` de `vite.config.js:64-76` y la importación de `InfoHint` en `Onboarding.tsx:5`. Medir y anotar el JS inicial (gzip) y la lista del precache de hoy

## 2. Contrato del saludo y saludo sin historial (ARQ2-01)

- [ ] 2.1 Escribir `backend/tests/test_contrato_del_saludo.py` (guardado, sin guardar, sin saludo) y ver fallar la del formato; declarar `GreetingResponse` en `schemas/chat.py` como `response_model` y devolver `created_at` como fecha; suites completas; mutación M3; restaurar y `cmp`
- [ ] 2.2 Escribir `frontend/src/pages/__pruebas__/saludo-sin-historial.test.tsx` (chat, voz, no volver a pedir) y verlo fallar; añadir `anadirSaludoEnMemoria` al store y usarla en `Chat.tsx` y `Voice.tsx` cuando `greeting.id` sea nulo; vitest, tsc y ESLint; mutaciones M1 y M2; restaurar y `cmp`
- [ ] 2.3 Escribir `frontend/e2e/modelo-falso.mjs` (servidor compatible con OpenAI, streaming determinista con trozo final de `usage`) y una prueba de backend que compruebe que el adaptador OpenAI-compat lee su stream
- [ ] 2.4 Escribir `frontend/e2e/saludo-sin-historial.spec.ts` sin interceptar `/greeting`, con una cuenta con `save_history=false`, contando las peticiones al volver a entrar; documentar cómo arrancar el backend contra el modelo falso

## 3. Escrituras atómicas de la sesión (ARQ2-02)

- [ ] 3.1 Escribir `backend/tests/test_escrituras_de_la_sesion.py` con dobles que simulan la escritura intermedia (turno fallido tras un ajuste, ajuste tras un turno fallido, título con renombrado en medio) y verlas fallar con el código actual
- [ ] 3.2 Añadir a `SessionRepository` `fusionar_meta(session_id, aplicar)` (con `SELECT … FOR UPDATE`, fusión y `flush`, sin commit: confirma el servicio justo después, D-12) y el título condicionado (`UPDATE … WHERE topic_hint IS NULL`); pasar por ellos los tres escritores de `meta` y el título automático; `rename_session` sin cambios
- [ ] 3.3 Escribir `backend/tests/postgres/test_sesion_atomica_en_postgres.py` con la marca `postgres` (se salta sin `PRUEBAS_POSTGRES_URL`) y ejecutarla contra la base de `docker compose` en el 5433: carrera de dos conexiones y título condicionado
- [ ] 3.4 Suites completas y la prueba de PostgreSQL; mutaciones M4, M5 y M6; restaurar y `cmp`

## 4. Errores de sesión en el stream (A-6)

- [ ] 4.1 Añadir a `frontend/src/stores/__pruebas__/chatStore.test.ts` los casos de 401 (chat y voz) y 403 de consentimiento, y verlos fallar
- [ ] 4.2 Extraer `atenderErrorDeSesion` en `api/client.ts`, usarla en el interceptor (sus pruebas siguen en verde) y en la ruta `fetch` de `chatStore` antes de lanzar `MensajeNoEnviado`
- [ ] 4.3 vitest, tsc y ESLint; e2e de chat y voz; mutaciones M7 y M8; restaurar y `cmp`

## 5. Fecha inválida en SessionDetail (C-3a)

- [ ] 5.1 Añadir a `vistas-de-sesion.test.tsx` los casos «una fecha inválida se muestra como —» y «el formato de una fecha válida no cambia», y ver fallar el primero
- [ ] 5.2 Añadir a `utils/formatoDeFechas.ts` un formateador público con el formato del estudiante y la guarda, y usarlo en `SessionDetail.tsx`; vitest; mutación M9; restaurar y `cmp`

## 6. Contraste del lado del estudiante (Q-5)

- [ ] 6.1 Ampliar `test/tokens-de-color.test.ts` para medir usos en el código del estudiante, con la lista de excepciones y su motivo, y verla fallar con los usos de hoy
- [ ] 6.2 **(pregunta 2 del PO, respondida el 2026-09-26: se corrigen todos los textos del estudiante por debajo de 4,5:1; fuera quedan solo iconos y controles deshabilitados, con su motivo)** Corregir los usos de texto: `CheckIn.tsx` (incluido el `onMouseLeave`), `PasswordRules.tsx`, `ConsentRejected.tsx`, y los de Ajustes y la cabecera de la sesión según la respuesta
- [ ] 6.3 Escribir `frontend/e2e/contraste-del-estudiante.spec.ts` (axe con `color-contrast` en Chromium, esperando a que no haya animaciones) sobre el check-in, el registro y la pantalla de rechazo
- [ ] 6.4 Capturas antes y después de las pantallas con cambio de color; mutaciones M10 y M11; restaurar y `cmp`

## 7. Carga inicial sin el panel (E-3a)

- [ ] 7.1 Escribir `frontend/scripts/comprobar-carga-inicial.mjs` (lee `dist/.vite/manifest.json` y el precache de `dist/sw.js`) y verlo fallar con el build de hoy
- [ ] 7.2 `React.lazy` y `Suspense` para `AdminLayout` y las 8 páginas; `build.manifest: true`; trozos `panel-` para las páginas y `recharts`; `workbox.globIgnores: ['**/panel-*']`. Build, comprobación y medición del JS inicial antes y después
- [ ] 7.3 Las 51 e2e del panel y el resto de las e2e; mutaciones M12 y M13; restaurar y `cmp`

## 8. Memoria, saludo único y aviso sin historial (hallazgo y flujo aprobados el 2026-09-26)

- [ ] 8.1 Escribir `backend/tests/test_memoria_sin_historial.py` (los turnos anteriores llegan al modelo; no se guarda ningún mensaje; un turno con la firma alterada, sin firma o de otra sesión se descarta; el contexto tiene tope) y verla fallar; implementar la firma HMAC en `app/core/` con su propio ámbito, `SendMessageRequest.contexto` con topes, su uso en `send_message` sin historial y las firmas en el evento `done`; suites completas; mutaciones M14, M15 y M16; restaurar y `cmp`
- [ ] 8.2 Después del grupo 3: anotar `saludo_generado_at` en `sessions.meta` con `fusionar_meta` y hacer que un segundo `POST /greeting` sin historial no llame al modelo; `backend/tests/test_saludo_sin_historial.py::test_tras_recargar_no_se_vuelve_a_generar`; mutación M17; restaurar y `cmp`
- [ ] 8.3 `chatStore`: guardar en memoria (nunca en `localStorage` ni `sessionStorage`) los turnos firmados del hilo y enviarlos como `contexto` con cada mensaje, en el chat y en el modo voz; vitest del store
- [ ] 8.4 Con el skill `frontend-design`: el aviso permanente de conversación sin guardar en `Chat.tsx` y `Voice.tsx` (`aviso-sin-historial.test.tsx`); e2e con el modelo falso registrando lo que recibe: el tercer mensaje llega con contexto, y tras recargar no hay segundo saludo y se ve el aviso
- [ ] 8.5 Documentación en el mismo commit: `API_REFERENCE.md` (el `contexto` y las firmas), `BACKEND_SERVICES.md`, `FRONTEND_COMPONENTS.md`, `DATA_RETENTION_POLICY.md` (qué viaja y qué no se guarda sin historial) y `CLAUDE.md` (el patrón del historial opcional)

## 9. Cierre

- [ ] 9.1 Suites completas: pytest, la prueba de PostgreSQL, vitest, tsc, ESLint con techo, build con `comprobar-carga-inicial.mjs`, y todas las e2e
- [ ] 9.2 Documentación en el mismo commit: `API_REFERENCE.md` (contrato del saludo), `BACKEND_SERVICES.md` (`fusionar_meta` y el título condicionado), `FRONTEND_COMPONENTS.md` (saludo en memoria, `atenderErrorDeSesion`, formateador, carga diferida del panel), `TESTING_STRATEGY.md` (marca `postgres`, modelo falso, recuentos) y el estado en `PLAN_DE_MITIGACION_2026-09-24.md`
- [ ] 9.3 Revisión de código de alto esfuerzo sobre lo preparado y resolución de sus hallazgos
- [ ] 9.4 Commit en `release/testing` y push
- [ ] 9.5 **(PO)** Pedir el merge a `master` cuando quiera; tras el despliegue, comprobar en producción que el JS de entrada no contiene el panel y que `sw.js` no precachea trozos `panel-`
- [ ] 9.6 **(PO)** Entrar con una cuenta de estudiante con el historial apagado y un check-in hecho, y ver el saludo una sola vez al volver a entrar
