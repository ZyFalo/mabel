## Context

- **El CI de backend** (`.github/workflows/ci.yml`) define `JWT_SECRET` y `DATABASE_URL` solo en el paso «La aplicación arranca». El paso «Pruebas» corre sin ellas, y `app/core/config.py` exige `DATABASE_URL`. Así, en una copia limpia 22 de los 25 archivos de prueba no se recolectan y pytest sale con código 2. Localmente pasa porque existe `backend/.env`. Nadie lo vio desde el 15 de septiembre (`74b3bc2`) porque el estado del CI no se consulta: el repositorio es privado y en esta máquina no hay `gh`.
- **Las guardas de D-29**: `_reveals_identity` (`routers/admin/safety_events_router.py:48`) decide la revelación en el listado (`:81`) y en el PATCH (`:178`). El servicio escribe `view_student_identity` (`services/admin/safety_events_service.py:212`). Ninguna prueba falla si se invierte cualquiera de las tres cosas.
- **El consentimiento**: `require_consent` (`middleware/auth.py:96`), `ConsentService.get_consent_status` (`services/consent_service.py:187`), la revocación (`:143`) y `HistoryService._scope_allows_retention` (`services/history_service.py:56`). Las pruebas actuales de `require_consent` (`tests/test_role_guards.py`) solo comprueban quién consulta la tabla, no que el estudiante sin consentimiento reciba 403.
- **Cableado sin prueba**: `exigir_clave()` en las cuatro exportaciones (`metrics_router.py:131`, `audit_logs_router.py:213`, `safety_events_router.py:137`, `reports_router.py:84`); `service.es_de_riesgo` en `session_router.py:233`; la condición de `_maybe_title_session` (`chat_service.py:953`).
- **La imagen Docker**: `.dockerignore` en la raíz no excluye `backend/scripts/token_de_prueba.py`. Sus guardas viven en `exigir_entorno_sin_dominio_publico` y en la comprobación de base local, y `main()` las llama (`scripts/token_de_prueba.py:79-83`).
- **`useListadoAdmin`**: ya tiene `hooks/__pruebas__/listado-admin.test.tsx`, pero ningún caso cubre dos peticiones que se cruzan.

## Goals / Non-Goals

**Goals:**
- Que el job de backend pueda pasar, y falle, desde una copia limpia.
- Que cada guarda de privacidad y de consentimiento tenga una prueba que falla si se invierte, en su cableado real y no solo como función suelta.
- Dejar la red lista antes de tocar código en los otros siete cambios.

**Non-Goals:**
- Postgres en el CI (Q-3) y e2e en el CI (Q-4): cambio `ci-completo`, después del estudio.
- Arreglar defectos que destapen las pruebas nuevas: se registran y se deciden aparte.
- Cambiar comportamiento del producto.

## Decisions

1. **`env:` a nivel de job en vez de un `.env` de CI o valores por defecto en `config.py`.** Un `.env` generado ocultaría el problema. Un valor por defecto de `DATABASE_URL` en `config.py` haría que producción arrancara en silencio sin base, que es peor que fallar. Dos variables ficticias al nivel del job son lo mínimo y ya existen en el paso siguiente.
2. **`--max-warnings=20` como techo, no 0.** Llevar ESLint a cero es C-5/CON2-03, otro cambio. Aquí solo se impide que crezca.
3. **Pruebas con los dobles de `tests/support.py` y la app real vía `TestClient`/`httpx`, no con funciones sueltas.** La ronda 2 mostró que probar la función sin su cableado deja pasar mutantes (CAL2-05). Cada prueba atraviesa la ruta real hasta el servicio real con los dobles de datos.
4. **`.dockerignore` como lista de permitidos para `backend/scripts/`, no mover nada.** Moverlo rompería los e2e y la documentación que lo cita. La primera versión excluía solo el emisor; la revisión del 2026-09-25 mostró que los smoke tests, `create_db.py` y el banco de prompts viajaban igual. Ahora solo viajan `__init__.py`, `seed_admin.py` y `redact_old_message_ids.py`. La prueba evalúa el archivo con la semántica de Docker (la última regla gana; `*`, `**` y directorios), contrastada con `docker.utils.build.exclude_paths` sobre todo el repositorio, porque el daemon de Docker no está en marcha en esta máquina. Además comprueba que todo guion que usan el CMD y el cron está permitido: una lista de permitidos mal mantenida tumbaría el arranque.
5. **La reproducción del CI en una copia limpia es parte de la validación.** Como no se ve el CI, se clona `HEAD` en el scratchpad, se retira `.env`, se ejecutan los pasos del job con su entorno, y después el PO confirma el verde en Actions.

## Risks / Trade-offs

- **[Una prueba nueva destapa un defecto real]** → se para, se documenta y se decide con el PO. No se arregla dentro de este cambio para no mezclar red y producto.
- **[La matriz del CI (3.11 y 3.14) falla en una versión]** → la reproducción local se hace con las dos versiones disponibles; si solo hay una, se dice.
- **[`--max-warnings=20` bloquea un merge por un aviso legítimo]** → el aviso se arregla o se sube el techo en el mismo commit, con el motivo escrito.
- **[Excluir el script rompe algo en la imagen]** → nada en `app/` lo importa; se comprueba con una búsqueda y, si hay Docker, con la construcción.

## Plan de validación

Cada mutación se aplica sobre el código, se corre la suite completa con `PYTHONDONTWRITEBYTECODE=1 python -B -m pytest`, se comprueba que falla la prueba nombrada con el mensaje esperado, se restaura y se comprueba con `cmp` que el archivo es idéntico al original.

| # | Mutación | Debe fallar |
|---|---|---|
| M1 | `_reveals_identity` devuelve `True` para `admin` | `test_el_administrador_recibe_la_cola_sin_identidad`, `test_el_patch_del_administrador_no_revela` |
| M2 | El servicio ignora `reveal_identity` en el listado y en el PATCH | las mismas dos |
| M3 | La revelación no escribe la fila `view_student_identity` | `test_cada_revelacion_escribe_una_fila` |
| M4 | `require_consent` consulta y no rechaza nunca | `test_require_consent_rechaza_cada_estado_distinto_de_ok` |
| M5 | `get_consent_status` trata un revocado como vigente | `test_un_consentimiento_revocado_no_esta_vigente` |
| M6 | Revocar no escribe `revoked_at` | `test_revocar_escribe_revoked_at` |
| M7 | `_scope_allows_retention` acepta `solo_uso` | `test_solo_uso_no_retiene_el_historial` |
| M8 | Se quita `exigir_clave()` de una ruta (×4) | el caso parametrizado de esa ruta |
| M9 | `es_de_riesgo` devuelve siempre `True` | `test_sin_riesgo_y_sin_cupo_recibe_429` |
| M10 | Se quita `not save_history` de `_maybe_title_session` | `test_sin_historial_no_se_genera_titulo` |
| M11 | `main()` no comprueba el dominio | `test_main_se_niega_con_dominio_publico` |
| M12 | `main()` no comprueba la base | `test_main_se_niega_con_base_remota` |
| M13 | `useListadoAdmin` sin la comprobación de petición vigente | el caso «descarta una respuesta que llega después de otra más nueva» |
| M14 | La rama `hard_delete` oculta en vez de borrar | `test_apagar_el_historial_borra_u_oculta_segun_el_alcance[solo_uso]` y `[None]` |
| M15 | La rama de ocultar borra | los casos de `uso_mejora_anon` y `uso_investigacion` |
| M16 | Una exportación CSV nueva sin la prueba de la clave | `test_todas_las_exportaciones_csv_estan_cubiertas` |
| D1-D4 | `.dockerignore`: sin lista de permitidos; negación amplia al final; sin el permiso del cron; `backend/scripts/**` al final | las pruebas de `test_despliegue.py` |

Además: la copia limpia del CI con y sin el `env:` de job, y `npx eslint . --max-warnings=20` y `ruff check app tests scripts` con un error a propósito.

## Migration Plan

- No hay migración de datos. El cambio del CI surte efecto en el primer push a `release/testing`.
- El despliegue a producción solo cambia la imagen (un archivo menos que no se ejecuta). Se integra en `master` cuando el PO lo pida.
- Marcha atrás: revertir el commit.

## Open Questions

- Si en esta máquina hay Docker para construir la imagen; si no, la exclusión queda vigilada solo por la prueba que lee `.dockerignore`.
- Si el PO puede mirar Actions tras el push. Sin esa confirmación, R2-2 queda validado solo por la reproducción local.
