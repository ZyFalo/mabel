## Context

Verificado en el código actual (FastAPI 0.135.1, SQLAlchemy 2.0.48, bcrypt 4.2.1, uvicorn 0.41.0):

- **El pool**: `core/database.py:7` crea el motor con `create_async_engine(settings.DATABASE_URL, echo=False)`, sin opciones. Es decir, `QueuePool` de 5 + 10 conexiones, 30 s de espera, sin `pool_pre_ping` y sin `pool_recycle`. `:9` ya declara `expire_on_commit=False`: tras un `commit()`, los objetos ORM ya cargados siguen siendo legibles sin volver a la base.
- **`send_message`** (`services/chat_service.py:585`): lee la sesión (`validate_send`, `:596`) y las preferencias (`:598`). Con historial, crea el mensaje del estudiante y hace el único `commit()` previo al modelo (`:623`), pero **dentro** de `if save_history:`. Después `get_recent_context` (`:627`) y `_lineas_de_crisis()` (`:646`) vuelven a abrir la transacción, que sigue abierta durante todo `generate_stream` (`:704`) hasta el `commit()` de `:889`. Sin historial no hay ningún `commit()`: la transacción que abren las lecturas de autenticación, de la sesión y de las preferencias dura todo el stream. El prefiltro de guardrails hace su propio `commit()` solo cuando registra un evento (`services/guardrails_service.py:80`).
- **Discrepancia con la auditoría**: la ronda 2 sitúa el saludo en la llamada de `:962`, pero esa es la de **titulado** (`_maybe_title_session`, `:919`). `generate_greeting` empieza en `:1006` y llama al modelo en **`:1152`**, después de leer la sesión, los mensajes, las preferencias y las líneas de crisis, y sin ningún `commit()` en medio. Su `commit()` llega en `:1180`, tras el stream. El diagnóstico se mantiene; solo cambian las líneas.
- **El titulado no retiene conexión** (confirma PER-10): `_maybe_title_session` se llama después del `commit()` de `:889`, y no lee la base antes de su stream en `:962`.
- **`/llm/health`** (`routers/llm_health_router.py:170-210`): `get_current_user` y `resolve_active_provider(db)` (`:193`) leen la base; después viene el ping HTTP al proveedor, sin `commit()`. El comentario de `:189-192` promete «0 conexiones de Postgres», pero la transacción sigue abierta durante el ping. La ronda 2 midió 12 conexiones retenidas con la caché vencida y el pool entero durante el primer minuto de un arranque en frío de Modal.
- **bcrypt** corre en el event loop en cinco caminos: los helpers estáticos `AuthService.hash_password` y `AuthService.verify_password` (`services/auth_service.py:66-72`), llamados al registrarse (`:113`), al iniciar sesión (`:144`) y al restablecer (`:257`), y dos llamadas directas que duplican esos helpers en `services/account_service.py:131` (comprobar la actual) y `:135` (cifrar la nueva), con el mismo `rounds=12`. No hay ningún `to_thread` ni `run_in_executor` en el backend.
- **`focus`** (`schemas/chat.py:81`) es `list[Literal[…]] | Literal[…] | None`, sin tope. `CheckinPayload` se valida al crear la sesión (`:22`) y al ajustar el check-in (`:91`). Las respuestas devuelven `checkin_payload` como `dict` (`:42`), así que un tope nuevo no afecta a las filas ya guardadas.
- **Los procesos**: el `Dockerfile` arranca `uvicorn app.main:app` sin `--workers`, y uvicorn 0.41 toma `WEB_CONCURRENCY` como número de workers por defecto. El `lifespan` (`main.py:45`) ya valida `JWT_SECRET`. `core/limites.py:32` documenta que producción corre un solo proceso.
- **Los dobles de prueba**: `FakeAsyncSession` (`tests/support.py:193`) tiene `execute`, `flush` y `commit`, pero no sabe si hay una transacción abierta.

## Goals / Non-Goals

**Goals:**
- Que ninguna transacción siga abierta mientras un modelo genera, en el chat, el saludo y el chequeo de salud, con y sin historial.
- Que un pico de inicios de sesión no congele las conversaciones.
- Que ninguna entrada del check-in pueda inflar el prompt ni la fila de la sesión.
- Que un cambio de configuración que multiplique procesos no pase inadvertido.
- Medir el techo antes y después, en lugar de suponerlo.

**Non-Goals:**
- Cambiar el tamaño del pool, añadir workers o réplicas, o mover el limitador fuera de la memoria.
- Tocar las cachés de `/llm/health` o de `system_config`, o `useLlmPrewarm`.
- Separar `chat_service.py` o hacer atómicas las escrituras de la sesión (ARQ2-02, cambio `flujo-del-estudiante`).

## Decisions

1. **Un `commit()` inmediatamente antes de `generate_stream`, fuera de todo `if`.** La ronda 1 proponía hacerlo «después de leer el contexto», pero eso deja fuera la rama sin historial y la lectura de las líneas de crisis que viene después.
   - *Descartado*: abrir una sesión corta aparte para las lecturas. Es más invasivo y deja objetos ligados a una sesión que ya no existe.
   - *Descartado*: cerrar la sesión (`close()`). Desligaría los objetos que el turno usa después: `_anotar_turno_fallido` y el `update` del título reciben el objeto `session`.
   - Con `expire_on_commit=False`, el `commit()` no invalida nada. Si la transacción solo tenía lecturas, confirmar no escribe nada.
2. **En `generate_greeting`, el `commit()` va justo antes del stream**, después del gancho `antes_del_modelo` de R-4. Así, si el límite corta con un 429, no se ha confirmado nada que no se habría confirmado igual.
3. **En `/llm/health`, `await db.commit()` justo después de `resolve_active_provider`**, antes de mirar la caché. Tanto el camino de la caché como el del ping salen sin transacción.
   - *Descartado*: que `resolve_active_provider` abra su propia sesión. La comparte con la fábrica del chat, y cambiarla afecta a dos caminos.
   - Se corrige también su comentario.
4. **`pool_pre_ping=True` y `pool_recycle=1800`.** La verificación previa cuesta una ida y vuelta por préstamo, que son milisegundos frente a los segundos del modelo. El reciclado a media hora evita conexiones que el servidor o el proxy ya cerraron.
   - *Descartado*: subir `pool_size`. Esconde la retención en vez de quitarla y choca con el máximo de conexiones del Postgres de Railway.
5. **bcrypt con `asyncio.to_thread` en cada camino, y `account_service` reutiliza los helpers de `AuthService`** en vez de llamar a bcrypt directamente. Así solo queda un sitio con `rounds=12` y hay cinco llamadas que vigilar, no siete.
   - *Descartado*: una biblioteca asíncrona o un ejecutor propio. Es una dependencia o una pieza nueva, y el ejecutor por defecto basta para 30 estudiantes.
6. **El tope de `focus` va sobre el miembro lista de la unión**: `Annotated[list[Literal[…]], Field(max_length=8)] | Literal[…] | None`. Poner `max_length` sobre la unión entera no se aplica de forma fiable en Pydantic v2.
   - *Descartado*: un validador a mano. Es más código para la misma regla.
   - Ocho es el número de opciones distintas, así que el frontend nunca lo supera.
7. **Un aviso y no un error si `WEB_CONCURRENCY` > 1.** Un cambio de variable no debe tumbar el servicio durante el estudio; el aviso queda en los registros de Railway con la consecuencia explicada.
   - *Limitación conocida*: desde dentro de un worker no se ven ni `--workers` pasado por la línea de órdenes ni las réplicas de Railway. Por eso `docs/DEPLOY_RUNBOOK.md` lo dirá también.
8. **La prueba estructural observa la transacción, no el orden de las líneas.** `FakeAsyncSession` gana un indicador de transacción abierta (lo activan `execute` y `flush`; lo apagan `commit` y `rollback`), y un proveedor falso anota ese indicador en el instante en que empieza `generate_stream`. Así la prueba sigue valiendo aunque el código se reordene, y falla si alguien añade una lectura entre el `commit()` y el modelo.
   - *Reforzado tras la validación del 2026-09-26*: el proveedor falso responde en varios trozos y anota el indicador también en cada reanudación, y la prueba exige que siga cerrado en todos. Así falla además si alguien lee la base dentro del bucle que recibe los trozos, que es donde ④ y ⑥ van a trabajar (M9).
9. **La medición de capacidad es un script manual y no una prueba del CI**, porque el CI no tiene Postgres (Q-3). `backend/scripts/medir_pool_bajo_carga.py` arranca contra el Postgres de `docker compose` (puerto 5433) un proveedor falso compatible con OpenAI que tarda 30 s, dispara 20 envíos simultáneos con cuentas de prueba locales sin superar el límite de R-4, y muestrea `pg_stat_activity`. Cuando llegue Q-3, se convierte en prueba de integración.

## Risks / Trade-offs

- **[El `commit()` anticipado confirma algo que antes un fallo habría deshecho]** → No aplica: antes del modelo solo quedan lecturas. El mensaje del estudiante ya se confirmaba en `:623` y el evento del prefiltro se confirma solo.
- **[Una lectura añadida en el futuro entre el `commit()` y el modelo reabre la transacción]** → La prueba estructural lo detecta, porque mira el estado de la transacción y no la posición del `commit()`.
- **[El ciclo de vida de la sesión de la dependencia durante un `StreamingResponse` difiere del supuesto]** → La medición antes/después contra Postgres real es la que manda. Si la sesión ya se cerrara antes del cuerpo del stream, la medición lo mostraría y se replantea.
- **[bcrypt no soltara el GIL dentro del hilo]** → `to_thread` no ayudaría. La prueba de la corrutina que cuenta pasos lo detecta; pyca/bcrypt 4.x debería soltarlo.
- **[`pool_pre_ping` añade latencia]** → Una consulta trivial por préstamo, en milisegundos. Se ve en la medición.
- **[El tope de `focus` rechaza a un cliente antiguo]** → Solo una lista de más de 8 valores, que la interfaz no puede producir. El texto de un solo valor sigue valiendo. Antes del cambio se cuenta en producción, con el usuario de solo lectura, si alguna sesión guardada supera los 8 valores.
- **[El aviso de varios procesos pasa inadvertido en los registros]** → Se documenta en el runbook, y el aviso nombra la consecuencia concreta para que no parezca ruido.

## Plan de validación

Cada mutación se aplica sobre el código, se corre la suite completa con `PYTHONDONTWRITEBYTECODE=1 python -B -m pytest`, se comprueba que falla la prueba nombrada con el mensaje esperado, se restaura y se comprueba con `cmp` que el archivo es idéntico al original.

| # | Mutación | Debe fallar |
|---|---|---|
| M1 | Quitar el `commit()` nuevo de `send_message` | `test_send_message_sin_historial_suelta_la_conexion`, `test_send_message_con_historial_suelta_la_conexion` |
| M2 | Devolver ese `commit()` dentro de `if save_history:` | `test_send_message_sin_historial_suelta_la_conexion` |
| M3 | Quitar el `commit()` de `generate_greeting` | `test_el_saludo_suelta_la_conexion` |
| M3b | Meter el `commit()` de `generate_greeting` dentro de `if save_history:` (V6 de la validación del 2026-09-26) | `test_el_saludo_suelta_la_conexion[sin-historial]` |
| M4 | Quitar el `commit()` de `/llm/health` | `test_llm_health_suelta_la_conexion_antes_del_ping` |
| M4b | Bajar el `commit()` de `/llm/health` hasta justo antes del ping (V3 de la validación) | `test_llm_health_suelta_la_conexion_con_la_cache_fresca` |
| M5 | Quitar `pool_pre_ping` o `pool_recycle` (dos mutaciones) | `test_el_pool_verifica_y_recicla_conexiones` |
| M6 | Devolver al event loop una llamada a bcrypt (una por camino, cinco) | el caso de ese camino en `test_otra_corrutina_avanza_mientras_se_calcula_el_hash` |
| M7 | Quitar el tope de la lista de `focus` | `test_focus_con_nueve_valores_se_rechaza`, `test_el_ajuste_tambien_tiene_tope` |
| M8 | Quitar el aviso, o invertir su condición | `test_avisa_si_web_concurrency_pide_mas_de_un_worker` o `test_no_avisa_con_un_solo_proceso` |
| M9 | Leer la base dentro del bucle que recibe los trozos del modelo en `send_message` (V5 de la validación) | `test_send_message_sin_historial_suelta_la_conexion`, `test_send_message_con_historial_suelta_la_conexion` |

**Medición de capacidad** con `backend/scripts/medir_pool_bajo_carga.py`, antes y después del arreglo:
- *Antes* se espera que alguna de las 20 peticiones falle al agotar el pool a los ~30 s, con sesiones `idle in transaction` durante la generación.
- *Después*: las 20 terminan, ninguna falla por esperar una conexión y no queda ninguna sesión `idle in transaction` durante la generación. Medido el 2026-09-26: se cumple en las tres corridas, y al llegar las 20 a la vez el pool puede llenarse un instante sin que falle ninguna (ver la tarea 6.2).
- Se repite con `save_history` encendido y apagado, y para `/llm/health` con la caché vencida.

**En producción**, tras el despliegue que pida el PO: con el usuario de solo lectura, muestrear `pg_stat_activity` mientras se envía un mensaje de prueba, y confirmar que ninguna conexión del backend queda `idle in transaction` durante la respuesta.

## Migration Plan

- Sin migraciones de datos ni cambios de API.
- Se despliega solo, cuando el PO pida el merge. Tras el despliegue se hace la comprobación en producción descrita arriba.
- Marcha atrás: revertir el commit. El `commit()` anticipado y el pool son independientes, así que se puede revertir por partes si hiciera falta.

## Open Questions

- Si alguna sesión guardada en producción tiene más de 8 valores en `focus` (se cuenta con el usuario de solo lectura antes de aplicar el tope).
- Si en Railway hay configurada alguna variable `WEB_CONCURRENCY` o más de una réplica; el PO puede confirmarlo en el panel del servicio.

## Decisiones del PO del 2026-09-26

- Railway: **ni `WEB_CONCURRENCY` ni réplicas**; el servicio web corre un solo proceso, como asume el diseño.
