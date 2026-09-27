## Context

Comprobado contra el código el 2026-09-25:

- **R2-1, cinco superficies y no dos.** El grupo es texto libre de hasta 64 caracteres (`schemas/admin.py`, `cohort: str | None = Field(default=None, max_length=64)`), y el administrador lo asigna de uno en uno. Las salidas de seguridad que aceptan `cohort` son:
  1. La pestaña Seguridad: `routers/admin/metrics_router.py:93-100` → `metrics_service.py:1048` (`metrics_safety`, con `_apply_safety_cohort` en `:1057` y las palabras clave en `:1165`).
  2. Las cifras de seguridad del Resumen dentro de `dashboard_kpis` (`metrics_service.py:346`): `safety_events_24h` (`:383-386`), `safety_events_active` (`:393-398`), `safety_events_by_type_30d` (`:465`), `guardrails_activations_14d` (`:467-469`) y `last_5_safety_events` (`:477-498`).
  3. **La exportación CSV de la pestaña Seguridad**, `export_csv` con `tab == "safety"` (`metrics_service.py:1400-1421`). **La auditoría no la listaba**: con un grupo de una persona entrega sus eventos fila a fila (fecha, tipo, estado y severidad).

  En el frontend, el selector de grupo de Métricas es global (`pages/admin/Metrics.tsx:1797-1815`). `useTabFetch` lo añade a cada pestaña (`:104`), incluida `TabSafety` (`:992-1003`), y el botón de exportar lo añade al CSV (`:1719-1728`). **El Resumen (`Dashboard.tsx`) no tiene selector de grupo**: su `cohort` solo se alcanza llamando a la API a mano.
- **SEG-10.** `users_service.py:304` decide `reveals_identity = actor_role == "clinical_reviewer"`, y `:357-366` escribe `view_user` para los dos roles. La Bitácora ya tiene etiqueta para `view_student_identity` (`AuditLogs.tsx:140`, «Consultó identidad de estudiante»): **no hace falta una etiqueta nueva**, al contrario de lo que suponía la auditoría.
- **PER2-03.** `repositories/audit_log_repository.py:77` ordena solo por `created_at` y pagina con OFFSET. El CSV de `routers/admin/audit_logs_router.py:245-275` recorre páginas de 100. Los dobles de `tests/support.py` no aplican `ORDER BY` ni `OFFSET`, así que no pueden reproducir el defecto.
- **CON2-01a.** `SafetyEvents.tsx:97-101` dice «Activo / Revisado / Resuelto» y `Dashboard.tsx:303-314` dice «Sin revisar / En revisión / Resuelto». Además, **el mapa del Resumen mezcla cinco estados que un evento no puede tener** (`open`, `reviewing`, `triaged`, `closed` y `dismissed`): el CHECK `chk_safety_events_status` solo admite `active`, `reviewed` y `resolved`. Esos estados son el vocabulario de Reportes y en este mapa están muertos.
- **A-9 no se sostiene como defecto.** `_visible_para` (`routers/llm_health_router.py:148-167`) compara `user.role == "admin"`, y `tests/test_llm_provider_hidden.py:27-29` ya fija, parametrizada con `clinical_reviewer`, que el revisor no ve el motor: el caso de la migración 014 está cubierto. Solo queda la forma (el literal `"admin"`). Se propone cerrarlo sin cambio de código.
- **SEG-09a.** `SafetyEventStatusUpdate.notes: str | None = None` (`schemas/admin.py:345-349`) no tiene tope, y cada nota se acumula en `safety_events.payload.admin_notes`. `ReportStatusUpdate.notes` (`:338-342`) tiene la misma carencia; queda fuera de este cambio (ver Open Questions).

## Goals / Non-Goals

**Goals:**
- Que ninguna salida del panel permita cruzar un grupo elegido por el administrador con eventos de seguridad.
- Que toda lectura de identidad del revisor quede registrada como tal, también la de la ficha.
- Que el CSV de la bitácora sea completo y sin repetidos.
- Que un evento se llame igual en todas las pantallas.

**Non-Goals:**
- Supresión con umbral k (descartada por el PO).
- Cerrar la capa compartida del panel (CON2-01b) o paginar la bitácora por clave (E-4).
- Cambiar la conducta de revelación de la cola (la fija `red-de-pruebas-y-ci`).

## Decisions

1. **La pestaña Seguridad y su CSV rechazan `cohort` con un 400 explícito.**
   - Descartado quitar el parámetro de la firma: FastAPI ignora en silencio los parámetros desconocidos, así que un marcador guardado o una URL hecha a mano recibirían datos globales creyendo que estaban filtrados.
   - Descartado aceptarlo y devolver datos globales con una bandera: la bandera se puede pasar por alto en pantalla.
   - El 400 no deja duda y se prueba trivialmente. En la exportación, el rechazo va antes de `exigir_clave()` y de la fila `export_data`: no se exportó nada, así que no hay nada que registrar.
2. **El Resumen con `cohort` no calcula las cifras de seguridad: llegan nulas con `safety_hidden_for_cohort: true`.**
   - Descartado rechazar `cohort` en todo el Resumen: quitaría un filtro de las cifras que no son de seguridad sin motivo de privacidad.
   - Descartado calcularlas sin filtro y marcarlas: junto a cifras filtradas por grupo, un recuento global se lee como del grupo.
   - Al no ejecutar esas consultas, una prueba estructural puede demostrar que ninguna sentencia tocó `safety_events`. Los nombres de campo siguen el inglés del módulo.
3. **El panel deja de enviar el grupo a Seguridad; el selector no se desactiva ni se oculta.** El selector conserva su valor para las demás pestañas y la URL. La pestaña Seguridad lo omite y muestra un aviso: «Esta pestaña no se filtra por grupo: con un grupo pequeño, sus cifras dirían qué estudiante tuvo cada evento». El resumen de la barra añade «no aplica a Seguridad». El botón de exportar omite `cohort` y el sufijo de grupo del nombre del archivo cuando la pestaña es Seguridad.
   - Descartado desactivar el selector en Seguridad: el grupo seguiría en la URL y en la barra, y el control parecería roto.
   - Descartado ocultarlo: la barra saltaría al cambiar de pestaña.
4. **El vocabulario de estados vive en un módulo nuevo, `frontend/src/constants/estadosDeEventos.ts`.** El precedente es `constants/roles.ts`, única fuente del vocabulario de roles. Lo importan `SafetyEvents.tsx` y `Dashboard.tsx`, y el mapa del Resumen pierde sus cinco estados imposibles. El nombre va en español porque es un módulo de dominio nuevo (regla de idioma de `CLAUDE.md`). Descartado un mapa común con Reportes: la auditoría lo prohíbe y en Reportes «En revisión» (`triaged`) sí es correcto.
5. **SEG-10 cambia solo la acción que se escribe, no la decisión de revelar.** Con `reveals_identity`, la fila es `view_student_identity`, con destino el estudiante y `details={"source": "user_detail"}`, para distinguirla de la consulta de la cola. Sin él, sigue siendo `view_user`. La ocultación del destino para el administrador ya la hace `destino_para_el_administrador` (R-1).
6. **El desempate de la bitácora es por `id`.** Es un UUID aleatorio, así que el orden entre filas con la misma hora es arbitrario pero total y estable, que es lo que necesita la paginación. Descartado la paginación por clave para el CSV: es E-4, después del estudio.
7. **Tope de 2 000 caracteres para la nota de revisión**, en el schema de Pydantic y con `maxLength` en el campo. Sin migración de datos. 2 000 caracteres son varias veces una nota profesional larga.

## Risks / Trade-offs

- **[Una versión vieja del panel, en la caché del service worker, sigue enviando `cohort` a Seguridad]** → recibe el 400 con su mensaje, que dice qué hacer. Al recargar, llega la versión nueva.
- **[Alguien llama a `/admin/dashboard?cohort=` fuera del panel y esperaba las cifras de seguridad]** → la respuesta lo dice con `safety_hidden_for_cohort`, y queda documentado en `docs/API_REFERENCE.md`.
- **[Cambiar etiquetas rompe pruebas que buscan el texto viejo]** → hoy ninguna prueba unitaria ni e2e busca «Activo», «Revisado», «Sin revisar» ni «En revisión». Se repite la búsqueda en la tarea 1.
- **[El desempate cambia el orden visible de filas con la misma hora]** → solo entre esas filas, cuyo orden ya era indefinido.
- **[El tope corta una nota legítima]** → el campo impide escribir más; el 422 solo llega a peticiones hechas a mano.
- **[El aviso nuevo de la pestaña Seguridad incumple WCAG]** → texto con tokens de 4,5:1 o más, y la pasada de axe de `panel-accesibilidad.spec.ts` sobre ese estado.

## Plan de validación

Cada mutación se aplica, se corre la suite que la cubre (pytest con `PYTHONDONTWRITEBYTECODE=1 python -B`, o vitest), se comprueba que falla la prueba nombrada con el mensaje esperado, se restaura y se comprueba con `cmp`.

| # | Mutación | Debe fallar |
|---|---|---|
| M1 | `get_metrics_safety` vuelve a pasar `cohort` al servicio, sin el 400 | `test_la_pestana_seguridad_rechaza_el_grupo` |
| M2 | La exportación vuelve a aceptar `cohort` con `tab=safety` | `test_el_csv_de_seguridad_rechaza_el_grupo_sin_dejar_rastro` |
| M3 | `dashboard_kpis` vuelve a calcular `safety_events_24h` con el grupo | `test_el_resumen_con_grupo_no_calcula_cifras_de_seguridad` |
| M4 | `TabSafety` vuelve a enviar `cohort` | `metricas-seguridad-sin-grupo.test.tsx` |
| M5 | El botón de exportar vuelve a incluir `cohort` en Seguridad | `metricas-seguridad-sin-grupo.test.tsx` |
| M6 | La ficha registra `view_user` para el revisor | `test_la_ficha_que_abre_el_revisor_se_registra_como_consulta_de_identidad` |
| M7 | La ficha registra `view_student_identity` para el administrador | `test_la_ficha_que_abre_el_administrador_sigue_siendo_view_user` |
| M8 | Se quita el desempate por `id` | `test_el_listado_desempata_por_id` y la reproducción contra Postgres |
| M9 | El Resumen vuelve a su mapa propio con «En revisión» | `estados-de-eventos-en-el-panel.test.tsx` |
| M10 | Se quita `max_length` de `SafetyEventStatusUpdate.notes` | `test_una_nota_de_mas_de_2000_caracteres_se_rechaza` |
| M11 | La ficha vuelve a revelar sin mirar el rol de la cuenta (`and user.role == "student"` fuera) | `test_el_revisor_no_recibe_el_correo_del_personal` |
| M12 | Se quita `max_length` de `ReportStatusUpdate.notes`, o `maxLength` de uno de los dos campos | el caso `[reporte]` de las pruebas de notas, y el caso del campo en `estados-de-eventos-en-el-panel.test.tsx` |
| M13 | `_visible_para` decide con su propia condición y deja ver el motor a `clinical_reviewer` | `test_ve_el_motor_quien_pasa_la_guarda_de_administrador[clinical_reviewer]` |
| M14 | La exportación de la bitácora pagina sin el corte fijo | `test_la_exportacion_no_ve_lo_que_se_escribe_mientras_tanto` |
| M15 | El listado de reportes pierde el desempate por `id` | `test_los_reportes_desempatan_por_id` |
| M16a/b | El listado de usuarios lo pierde, en el camino SQL o en el de Python | `test_los_usuarios_desempatan_por_id[paginado en SQL]` / `[paginado en Python]` |
| M17/b | Seguridad o el Resumen tratan `?cohort=` vacío como un grupo | `test_un_grupo_vacio_es_sin_grupo` |
| M18 | OpenAPI deja de marcar `cohort` de Seguridad como obsoleto | `test_openapi_dice_que_seguridad_no_admite_grupo` |

Además:
- **La reproducción de PER2-03 contra Postgres local** (`docker compose up -d`): 250 filas con la misma `created_at`, recorridas en páginas de 100, antes y después del arreglo.
- **Los 121 e2e** más el caso nuevo de Seguridad con grupo, y la pasada de axe del panel.

## Migration Plan

- Sin migración de esquema ni de datos.
- Se integra en `master` cuando el PO lo pida, separado de los demás cambios.
- Tras el despliegue, el PO elige un grupo en Métricas y abre Seguridad: debe ver el aviso, y el CSV de esa pestaña sale sin sufijo de grupo.
- Cuando el revisor clínico abra una ficha en producción, compruebo con el usuario de solo lectura que la fila nueva es `view_student_identity` (solo un recuento por acción y fecha).
- Marcha atrás: revertir el commit. No deja datos a medias.

## Open Questions

- ¿Vale el tope de 2 000 caracteres para la nota de revisión, o el PO prefiere otro?
- ¿Se aplica el mismo tope a `ReportStatusUpdate.notes`, que tiene la misma carencia? Es una línea, pero está fuera de los hallazgos de este cambio.
- ¿Se cierra A-9 sin cambio de código, con la prueba existente como evidencia?
- ¿Se registra en la bitácora el intento rechazado de exportar Seguridad por grupo? La propuesta es no, porque no se exportó nada.

## Decisiones del PO del 2026-09-26

Y lo que se decidió al implementar, el mismo día:

- **La tarea pendiente #46, parte 1, entra en este cambio.** `reveals_identity` miraba solo el rol de quien consulta; con SEG-10 tal cual, un revisor que abriera la ficha de un administrador habría quedado registrado como lector de «identidad de estudiante» sobre una cuenta de personal. Una condición más (`and user.role == "student"`). Las partes 3 y 4 de #46 (vocabulario de acciones de la bitácora y rastros que faltan) siguen fuera. La 2b tampoco entra: que el PATCH de un evento devuelva la identidad sin una fila `view_student_identity` es una decisión documentada del servicio («no se audita otra vez»), no un defecto.
- **El servicio tampoco acepta grupo en Seguridad**: `metrics_safety` pierde el parámetro, los dos helpers de seguridad del Resumen también, y `export_csv` rechaza `tab="safety"` con grupo (`SAFETY_WITHOUT_COHORT`). El 400 de la ruta sigue siendo la puerta; esto cierra el camino a cualquier otro llamador.
- **El aviso de la pestaña Seguridad es neutro, no de advertencia**: papel (`--ink-50`), borde `--ink-200`, texto `--ink-600`, con `role="note"`. Explica una regla, no un error.

- Tope de **2 000 caracteres** en las notas de un evento de seguridad **y** en las de los reportes (`ReportStatusUpdate.notes`).
- A-9: **usar las guardas igualmente**. La ruta `/llm/health` sigue abierta a los estudiantes, que la usan para despertar el modelo, así que no puede llevar `require_admin`; lo que cambia es que la decisión de mostrar el motor use la definición de rol compartida en vez de la cadena `"admin"` escrita a mano, con su prueba.
- No se registran en la bitácora los intentos rechazados de exportar Seguridad por grupo (recomendación del diseño; el PO no la objetó).
