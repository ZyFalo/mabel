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

- [ ] 2.1 Prueba que con el código de hoy FALLA: no existe `ESTADO_SIN_REVISAR` ni `SafetyEventRepository.count_sin_revisar()` (`TestLaRegla`)
- [ ] 2.2 `ESTADO_SIN_REVISAR` en `models/safety_event.py`; `count_sin_revisar()` en el repositorio; `count_pending()` del servicio, a llamarlo
- [ ] 2.3 Mutaciones B3-M2 (la constante cambia de estado) y B3-M3 (`count_pending` vuelve a escribir el estado a mano)

## 3. La plantilla del correo (D3 y D10)

- [ ] 3.1 Pruebas que con el código de hoy FALLAN: no existe `resumen_diario_de_eventos` (`TestElCorreo`: las cifras, el escape del nombre, el singular, lo que dice sobre la espera)
- [ ] 3.2 `resumen_diario_de_eventos(nombre, pendientes, enlace, hora_de_envio)` en `email_templates.py`, con texto y HTML
- [ ] 3.3 Mutaciones B3-M18 (una cifra de más), B3-M19 (el nombre sin escapar) y B3-M20 (el texto promete inmediatez)

## 4. El guion (D2, D6, D7, D8, D9 y D11)

- [ ] 4.1 Pruebas que con el código de hoy FALLAN: no existe el guion (`TestCuandoSale`, `TestQuienRecibe`, `TestLaVentana`, `TestFallos`, `TestElRegistro`, `TestLoQueLee`)
- [ ] 4.2 `backend/scripts/resumen_diario_al_revisor.py`: ventana de envío, recuento con la regla compartida, destinatarios, un correo por cuenta con su clave, una línea de registro y los códigos de salida de D7. Sin escrituras
- [ ] 4.3 Mutaciones B3-M1, B3-M4 a B3-M17, B3-M21 y B3-M22

## 5. El servicio y la imagen (D4 y D5)

- [ ] 5.1 Pruebas que con el código de hoy FALLAN: no existe el `.toml` (`TestElServicio`), y `test_despliegue.py` no permite ni lee el guion nuevo
- [ ] 5.2 `railway.resumen-diario.toml`, con los pasos para el PO en la cabecera; `.dockerignore`; `PERMITIDOS` y la lectura de todos los `railway*.toml` en `test_despliegue.py`
- [ ] 5.3 Mutaciones B3-M23 a B3-M27

## 6. Contra PostgreSQL

- [ ] 6.1 `tests/postgres/test_resumen_diario_en_postgres.py`: el recuento de los tres estados contra el servicio del menú; los destinatarios entre cuentas de los tres roles, deshabilitadas y eliminadas; y el correo completo contra eventos y estudiantes con textos reconocibles
- [ ] 6.2 Correr las pruebas `postgres` con el cerrojo, y las mutaciones B3-M2, B3-M4, B3-M5 y B3-M6 con ellas activas

## 7. Documentación

- [ ] 7.1 `docs/DEPLOY_RUNBOOK.md`: la arquitectura (tres a cuatro servicios), §5.bis (crear el servicio, `Config Path`, variables, comprobar el primer envío, qué línea esperar) y los problemas (§6.3.bis)
- [ ] 7.2 `docs/BACKEND_SERVICES.md` (el guion, la plantilla y la regla compartida) y `docs/ADMIN_PANEL.md` (lo que recibe revisión clínica y lo que la guía tiene que explicar)
- [ ] 7.3 `CLAUDE.md`: Hosting, un segundo servicio cron
- [ ] 7.4 Los recuentos globales de pruebas de `CLAUDE.md` y `docs/TESTING_STRATEGY.md` **no** se tocan: los pone el orquestador al integrar

## 8. Revisión de código y despliegue

- [ ] 8.1 Revisión de código de alto esfuerzo sobre lo preparado; los hallazgos, resueltos o trasladados
- [ ] 8.2 pytest entero, ruff sobre `app tests scripts` y las pruebas `postgres`
- [ ] 8.3 **(orquestador)** Merge a `master` con el CI en verde
- [ ] 8.4 **(PO)** Crear el servicio `cron-resumen` en Railway con los pasos de `DEPLOY_RUNBOOK.md` §5.bis y comprobar el primer envío con `RESUMEN_DIARIO_FORZAR=1`
- [ ] 8.5 Archivar el cambio y avisar al PO
