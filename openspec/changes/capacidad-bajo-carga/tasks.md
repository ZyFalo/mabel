## 1. Verificar los hallazgos contra el código actual

- [ ] 1.1 Confirmar las líneas del diseño: el `commit()` dentro de `if save_history:` (`chat_service.py:623`), las lecturas posteriores (`:627` y `:646`), el stream de `send_message` (`:704`), el de `generate_greeting` (`:1152`, sin `commit()` previo) y el del titulado (`:962`, sin lecturas desde el `commit()` de `:889`); `/llm/health` (`llm_health_router.py:193`); el motor (`core/database.py:7`); las cinco llamadas a bcrypt (`auth_service.py:66-72`, `:113`, `:144`, `:257`, `account_service.py:131`, `:135`); `focus` (`schemas/chat.py:81`)
- [ ] 1.2 Escribir `backend/scripts/medir_pool_bajo_carga.py`: proveedor falso compatible con OpenAI que tarda 30 s, 20 envíos simultáneos contra el Postgres de `docker compose` (puerto 5433) con cuentas de prueba locales sin superar el límite de R-4, y muestreo de `pg_stat_activity`
- [ ] 1.3 Medir **antes** del arreglo, con `save_history` encendido y apagado, y `/llm/health` con la caché vencida; anotar cuántas peticiones fallan al agotar el pool y cuántas sesiones quedan `idle in transaction`
- [x] 1.4 Con el usuario de solo lectura de producción, contar las sesiones cuyo `checkin_payload` tiene más de 8 valores en `focus`; si hay alguna, parar y decidir con el PO antes del grupo 5. **Hecho el 2026-09-25**: 17 sesiones con lista, ninguna con más de 8 (máximo 4)

## 2. El chat y el saludo sueltan la conexión (R2-5 / PER2-01)

- [ ] 2.1 Ampliar `FakeAsyncSession` en `backend/tests/support.py` con el indicador de transacción abierta (lo activan `execute` y `flush`; lo apagan `commit` y `rollback`), sin cambiar el comportamiento de las pruebas existentes
- [ ] 2.2 Escribir `backend/tests/test_conexion_libre_durante_el_modelo.py` con los casos de `send_message` con y sin historial, del saludo y del titulado, usando un proveedor falso que anota el indicador al empezar `generate_stream`; comprobar que hoy fallan los de `send_message` sin historial, con historial y del saludo
- [ ] 2.3 Añadir el `commit()` inmediatamente antes de `generate_stream` en `send_message`, fuera de `if save_history:`, y en `generate_greeting` justo antes del stream y después del gancho `antes_del_modelo`
- [ ] 2.4 Suites completas en verde
- [ ] 2.5 Mutaciones M1, M2 y M3; restaurar y comprobar con `cmp`

## 3. El chequeo de salud y el pool (PER2-02, R2-5)

- [ ] 3.1 Añadir el caso de `/llm/health` a `test_conexion_libre_durante_el_modelo.py` y escribir `backend/tests/test_pool_de_conexiones.py`; comprobar que hoy fallan
- [ ] 3.2 `await db.commit()` en `/llm/health` justo después de `resolve_active_provider`, y corregir su comentario de «0 conexiones»; `pool_pre_ping=True` y `pool_recycle=1800` en `core/database.py`
- [ ] 3.3 Suites completas en verde
- [ ] 3.4 Mutaciones M4 y M5; restaurar y `cmp`

## 4. bcrypt fuera del event loop (E-2)

- [ ] 4.1 Escribir `backend/tests/test_bcrypt_fuera_del_bucle.py`, parametrizada por los cinco caminos (registro, inicio de sesión, restablecer, comprobar la actual y cifrar la nueva al cambiarla), con una corrutina que cuenta pasos del event loop; comprobar que hoy falla
- [ ] 4.2 `asyncio.to_thread` en las llamadas de `auth_service`; `account_service` pasa a usar los helpers de `AuthService`, también con `to_thread`
- [ ] 4.3 Suites completas en verde, incluidas `test_limites_de_intentos.py` y las de cambio y recuperación de contraseña
- [ ] 4.4 Mutación M6, una vez por camino; restaurar y `cmp`

## 5. Tope de `focus` (PER2-04)

- [ ] 5.1 Escribir `backend/tests/test_topes_del_checkin.py` con los cuatro casos del spec (9 valores al crear y al ajustar, 8 valores, texto de un solo valor); comprobar que hoy fallan los de 9 valores
- [ ] 5.2 Tope `max_length=8` sobre el miembro lista de la unión de `focus` en `schemas/chat.py`
- [ ] 5.3 Suites completas en verde, incluidos vitest y los e2e del check-in
- [ ] 5.4 Mutación M7; restaurar y `cmp`

## 6. Aviso de varios procesos y medición final (ARQ2-04a)

- [ ] 6.1 Escribir `backend/tests/test_aviso_de_varios_procesos.py`; añadir el aviso al `lifespan` de `main.py`; suites en verde; mutación M8; restaurar y `cmp`
- [ ] 6.2 Medir **después** con `medir_pool_bajo_carga.py`, en los mismos tres escenarios de la tarea 1.3; comparar con la medición de antes y anotar ambas en el commit
- [ ] 6.3 Actualizar `docs/BACKEND_SERVICES.md` (transacciones del chat, del saludo y del chequeo de salud; opciones del pool; bcrypt), `docs/DEPLOY_RUNBOOK.md` (no definir `WEB_CONCURRENCY` ni réplicas, y por qué) y `docs/PLAN_DE_MITIGACION_2026-09-24.md` con el estado de los hallazgos

## 7. Cierre

- [ ] 7.1 Suites completas: pytest, vitest, tsc, ESLint con techo, build y los e2e del chat, el saludo y el check-in
- [ ] 7.2 Revisión de código de alto esfuerzo sobre lo preparado y resolución de sus hallazgos
- [ ] 7.3 Commit en `release/testing` y push
- [ ] 7.4 **(PO)** Confirmar en GitHub Actions que los jobs están en verde
- [x] 7.5 **(PO)** Confirmar en el panel de Railway que no hay `WEB_CONCURRENCY` ni más de una réplica. **Confirmado por el PO el 2026-09-26**: un solo proceso, sin `WEB_CONCURRENCY` ni réplicas
- [ ] 7.6 **(PO)** Pedir el merge a `master` cuando quiera; tras el despliegue, muestrear `pg_stat_activity` con el usuario de solo lectura mientras se envía un mensaje de prueba, y confirmar que ninguna conexión del backend queda `idle in transaction` durante la respuesta
