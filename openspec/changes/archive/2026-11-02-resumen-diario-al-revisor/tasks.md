> **Archivado el 2026-11-02**, desplegado en producción ese día. Lo que sigue sin marcar es del PO o quedó a propósito para después; la lista viva está en `docs/PLAN_DE_CIERRE_2026-10-13.md` §7.

Protocolo de cada tarea de código, que no se repite en cada línea:
1. La prueba se escribe primero, y se comprueba que hoy cae con el mensaje esperado.
2. Después, el arreglo.
3. Las suites completas: pytest y ruff.
4. La mutación: revertirlo, ver caer la prueba nombrada, restaurarlo y comprobar con `cmp` que el archivo es idéntico.
5. La documentación en el mismo commit que el código.

El cambio no toca el cliente, así que no hay vitest, tsc, ESLint, build ni e2e. Antes de escribir código de una biblioteca se consulta Context7 (aquí: httpx y SQLAlchemy, que el proyecto ya usa tal cual).

## 1. Verificar contra el código actual

- [x] 1.1 Comprobar la regla de «sin revisar» (`safety_events_service.py:341-343`, `safety_event_repository.py:165-175`, `models/safety_event.py:23,40`) y que el Resumen (`metrics_service.py:340`) la cuenta aparte. Hecho el 2026-10-17 sobre `c8f7f43`
- [x] 1.2 Comprobar `EmailService` (`idempotency_key`, `enabled`, el enmascarado), las plantillas (`_html`, `_envoltorio`, `_boton`, `_PIE_EN_TEXTO`) y `settings.public_base_url`. Hecho el 2026-10-17
- [x] 1.3 Comprobar el cron actual (`railway.cron.toml`, `redact_old_message_ids.py`), el modelo de guion con correo (`seed_admin.py`), el `.dockerignore` y `test_despliegue.py`, y que `DEPLOY_RUNBOOK.md` §5.3 da por hecho que Railway ejecuta el `startCommand` en cada despliegue. Hecho el 2026-10-17

## 2. La regla de «sin revisar», en un solo sitio (D1)

- [x] 2.1 Prueba que con el código de hoy FALLA: no existe `ESTADO_SIN_REVISAR` ni `SafetyEventRepository.count_sin_revisar()` (`TestLaRegla`: 2 pruebas). Cayó por `ImportError` el 2026-10-17
- [x] 2.2 `ESTADO_SIN_REVISAR` en `models/safety_event.py`; `count_sin_revisar()` en el repositorio; `count_pending()` del servicio, a llamarlo
- [x] 2.3 Mutaciones B3-M2 (la constante cambia de estado), B3-M3 (`count_pending` vuelve a escribir el estado a mano) y B3-M3b (el guion lo escribe a mano): las tres caen. Una consulta idéntica no delata la copia: por eso la prueba del centinela

## 3. La plantilla del correo (D3 y D10)

- [x] 3.1 Pruebas que con el código de hoy FALLAN: no existe `resumen_diario_de_eventos` (`TestElCorreo`, 6 pruebas: las cifras, lo que no nombra, el escape del nombre, sin nombre, lo que dice sobre la espera, el enlace y la hora)
- [x] 3.2 `resumen_diario_de_eventos(nombre, pendientes, enlace, hora_de_envio)` en `email_templates.py`, con texto y HTML
- [x] 3.3 Mutaciones B3-M18 (una cifra de más), B3-M19 (el nombre sin escapar), B3-M20 (el texto promete inmediatez), B3-M31 (sin singular) y B3-M33 (sin enlace): las cinco caen

## 4. El guion (D2, D6, D7, D8, D9 y D11)

- [x] 4.1 Pruebas que con el código de hoy FALLAN: no existe el guion (`TestCuandoSale`, `TestQuienRecibe`, `TestLaVentana`, `TestFallos`, `TestElRegistro`, `TestLoQueLee`; 40 pruebas con las parametrizadas)
- [x] 4.2 `backend/scripts/resumen_diario_al_revisor.py`: ventana de envío, recuento con la regla compartida, destinatarios, un correo por cuenta con su clave, una línea de registro y los códigos de salida de D7. Sin escrituras. Probado a mano fuera de la ventana (verde, una línea) y forzado contra una base caída (rojo, `ERROR` en stderr)
- [x] 4.3 Mutaciones B3-M1, B3-M4 a B3-M17, B3-M21, B3-M22, B3-M28 a B3-M30 y B3-M32: todas caen

## 5. El servicio y la imagen (D4 y D5)

- [x] 5.1 Pruebas que con el código de hoy FALLAN: no existe el `.toml` (`TestElServicio`, 4 pruebas), y `test_despliegue.py` no lee el guion nuevo (`test_lo_que_ejecuta_produccion_esta_permitido` cayó)
- [x] 5.2 `railway.resumen-diario.toml`, con los pasos para el PO en la cabecera; `.dockerignore`; `PERMITIDOS` y la lectura de todos los `railway*.toml` en `test_despliegue.py`
- [x] 5.3 Mutaciones B3-M23 a B3-M27 (y M27b): todas caen

## 6. Contra PostgreSQL

- [x] 6.1 `tests/postgres/test_resumen_diario_en_postgres.py` (4): el recuento de los tres estados contra el servicio del menú; los destinatarios entre cuentas de los tres roles, deshabilitadas y eliminadas; el asunto y la clave de idempotencia que viajan a Resend (con un `MockTransport`); y el correo completo contra eventos y estudiantes con textos reconocibles
- [x] 6.2 Las pruebas `postgres` con el cerrojo (2621 pasan con ellas activas, 0 saltadas) y las mutaciones B3-M2, B3-M4, B3-M5 y B3-M6 con ellas activas: caen las de PostgreSQL y las de la suite sin base

## 7. Documentación

- [x] 7.1 `docs/DEPLOY_RUNBOOK.md`: la arquitectura (tres a cuatro servicios), §5.bis (crear el servicio, `Config Path`, variables, comprobar el primer envío, qué línea esperar, pausar), §6.3.bis (problemas), §7.3 y §8.1
- [x] 7.2 `docs/BACKEND_SERVICES.md` (§2.13, §2.14, §3.5 y §5), `docs/ADMIN_PANEL.md` (§4.bis: lo que recibe revisión clínica y lo que la guía tiene que explicar) y `docs/TECH_STACK.md` (§8.3.bis)
- [x] 7.3 `CLAUDE.md`: Hosting, un segundo servicio cron
- [x] 7.4 Los recuentos globales de pruebas de `CLAUDE.md` y `docs/TESTING_STRATEGY.md` **no** se tocan: los pone el orquestador al integrar

## 8. Revisión de código y despliegue

- [x] 8.1 (2026-11-02) Revisión de código de alto esfuerzo sobre lo preparado; los hallazgos, resueltos o trasladados
- [x] 8.2 pytest entero (2606 pasan, 15 saltadas —las 11 de siempre y las 4 de este cambio—, 15 xfail; con PostgreSQL, 2621 y 0 saltadas), ruff sobre `app tests scripts` limpio, y `openspec validate resumen-diario-al-revisor --strict`. 2026-10-17
- [x] 8.3 (2026-11-02) **(orquestador)** Merge a `master` con el CI en verde
- [ ] 8.4 **(PO)** Crear el servicio `cron-resumen` en Railway con los pasos de `DEPLOY_RUNBOOK.md` §5.bis y comprobar el primer envío con `RESUMEN_DIARIO_FORZAR=1`
- [x] 8.5 (2026-11-02) Archivar el cambio y avisar al PO
