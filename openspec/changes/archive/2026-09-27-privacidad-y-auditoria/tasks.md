## 1. Verificar los hallazgos contra el código actual

- [x] 1.1 Confirmar las cinco superficies de R2-1 y sus líneas: `metrics_router.py:93-100`, `metrics_service.py:1048/1057/1165` (`metrics_safety`), las cinco cifras de seguridad de `dashboard_kpis` (`:383-398`, `:465`, `:467-469`, `:477-498`) y la rama `tab == "safety"` de `export_csv` (`:1400-1421`); en el frontend, `Metrics.tsx:104`, `:992-1003` y `:1719-1728`, y que `Dashboard.tsx` no tiene selector de grupo. **2026-09-26**: confirmadas, con las mismas líneas. `Dashboard.tsx` y la insignia de `adminStore.ts` llaman a `/admin/dashboard` sin grupo
- [x] 1.2 Confirmar SEG-10: `users_service.py:304` (decisión de revelar) y `:357-366` (`view_user` para los dos roles), y la etiqueta existente en `AuditLogs.tsx:140`. **2026-09-26**: confirmado. Además, `:304` solo miraba el rol de quien consulta: un revisor recibía también el correo de una cuenta de personal (tarea pendiente #46, parte 1)
- [x] 1.3 Reproducir PER2-03 contra Postgres local (`docker compose up -d`): insertar 250 filas de `audit_logs` con la misma `created_at`, recorrerlas con `list_with_filters` en páginas de 100 y anotar repetidos y ausentes; borrar las filas al terminar. **2026-09-26**, contra el Postgres local del 5432 (no hizo falta Docker), con un guion que se niega a correr si el host no es local: **sin filtro, como la exportación completa, 134 distintas, 116 repetidas y 116 ausentes**; filtrando por acción no se reproduce, porque Postgres usa el índice `(action, created_at DESC)` y devuelve los empates en orden estable. Filas borradas
- [x] 1.4 Confirmar CON2-01a: `SafetyEvents.tsx:97-101`, `Dashboard.tsx:303-314` y el CHECK `chk_safety_events_status`; buscar en `frontend/src` y `frontend/e2e` cualquier prueba que compare «Activo», «Revisado», «Sin revisar» o «En revisión». **2026-09-26**: confirmado, también el filtro de la cola (`:1499-1501`, «Activo»). Ninguna prueba compara esos textos (solo `chip.test.tsx` usa «Resuelto» como texto genérico)
- [x] 1.5 Confirmar A-9: correr `tests/test_llm_provider_hidden.py` y comprobar que el caso `clinical_reviewer` está cubierto. **2026-09-26**: cubierto; `_visible_para` comparaba con el literal `"admin"`
- [x] 1.6 Confirmar SEG-09a: `schemas/admin.py:345-349` sin `max_length`. **2026-09-26**: confirmado, y lo mismo en `ReportStatusUpdate.notes` (`:338-342`)

## 2. Seguridad sin filtro por grupo: backend (R2-1)

- [x] 2.1 Escribir `backend/tests/test_seguridad_sin_filtro_de_grupo.py` con los cuatro casos del spec `privacidad-d29`: la ruta de Seguridad, el CSV (sin fila `export_data`), el Resumen con grupo (con un doble que registra sentencias y devuelve ceros) y el Resumen sin grupo. Comprobar que hoy fallan. **2026-09-26**: 7 casos (los cuatro, sus contrapruebas y el rechazo en el servicio). Los cuatro que debían fallar fallaban por lo esperado; el del CSV acababa en `ClaveDeAnonimizacionAusente`, es decir, llegaba a exigir la clave en vez de rechazar el grupo
- [x] 2.2 Implementar el 400 en `get_metrics_safety` y en `export_metrics_csv` con `tab=safety`, antes de `exigir_clave()` y de la auditoría; y en `dashboard_kpis`, que con `cohort` no se ejecuten las cinco consultas de seguridad y lleguen nulas con `safety_hidden_for_cohort: true`. **2026-09-26**: además, `metrics_safety` y los dos helpers de seguridad del Resumen pierden el parámetro de grupo, y `export_csv` rechaza `tab="safety"` con grupo (`SAFETY_WITHOUT_COHORT`)
- [x] 2.3 pytest completo en verde; mutaciones M1, M2 y M3; restaurar y comprobar con `cmp`. **2026-09-26**: M1, M2, M2b y M3 caen con su prueba y su mensaje; restauradas idénticas

## 3. Seguridad sin filtro por grupo: panel (R2-1)

- [x] 3.1 Escribir `frontend/src/pages/admin/__pruebas__/metricas-seguridad-sin-grupo.test.tsx`: con un grupo elegido, la petición de Seguridad y la del CSV no llevan `cohort`, el nombre del archivo no lleva el grupo y la pestaña muestra el aviso. Comprobar que hoy falla. **2026-09-26**: 4 casos; los tres que debían fallar fallaban, y la contraprueba (Uso sigue filtrando y exportando por grupo) pasaba
- [x] 3.2 Implementar en `Metrics.tsx`: `TabSafety` sin grupo, el aviso en la pestaña, «no aplica a Seguridad» en el resumen de la barra, y el botón de exportar sin `cohort` ni sufijo en Seguridad. **2026-09-26**: el aviso es una nota neutra (`role="note"`, papel `--ink-50`, texto `--ink-600`), no una advertencia
- [x] 3.3 Añadir el caso «Seguridad con un grupo elegido muestra el aviso» a `frontend/e2e/panel-estados.spec.ts` y ese estado a la pasada de axe de `panel-accesibilidad.spec.ts`; correr los e2e del panel. **2026-09-26**: «Métricas · Seguridad con un grupo elegido muestra el aviso» en `panel-estados.spec.ts`, que comprueba en la red que la petición sale sin `cohort` y pasa axe (WCAG 2.2 AA con contraste) sobre ese estado; por eso no se duplica en `panel-accesibilidad.spec.ts`. Pasa
- [x] 3.4 vitest, tsc y ESLint en verde; mutaciones M4 y M5; restaurar y `cmp`. **2026-09-26**: M4, M5 y M5b (sin el aviso) caen; ESLint del proyecto sigue en 20 avisos, el techo

## 4. La ficha que abre el revisor (SEG-10)

- [x] 4.1 Añadir los dos casos de rol a `backend/tests/test_ficha_del_estudiante.py` y el caso de destino oculto a `backend/tests/test_bitacora_para_el_administrador.py`. Comprobar que el del revisor falla hoy. **2026-09-26**: fallaba («el revisor recibió el correo y la bitácora dice ['view_user']»). Añadidos también los de la tarea #46: la ficha de una cuenta de personal no revela su correo al revisor, y su contraprueba
- [x] 4.2 En `get_user_detail`, escribir `view_student_identity` (destino el estudiante, `details={"source": "user_detail"}`) cuando revela, y `view_user` cuando no. **2026-09-26**: y solo revela si la cuenta es de un estudiante (`and user.role == "student"`)
- [x] 4.3 pytest completo en verde; mutaciones M6 y M7; restaurar y `cmp`. **2026-09-26**: M6, M7 y M11 caen

## 5. Orden total de la bitácora (PER2-03)

- [x] 5.1 Escribir `backend/tests/test_orden_de_la_bitacora.py::test_el_listado_desempata_por_id`, que compila la consulta con el dialecto PostgreSQL y comprueba su `ORDER BY`. Comprobar que hoy falla. **2026-09-26**: parametrizada con cada filtro del panel; fallaba en los cinco
- [x] 5.2 `order_by(AuditLog.created_at.desc(), AuditLog.id.desc())` en `list_with_filters`
- [x] 5.3 Repetir la reproducción de 1.3: 250 ids distintos, sin repetidos ni ausentes; borrar las filas. **2026-09-26**: sin filtro, 250 distintas, 0 repetidas, 0 ausentes; filas borradas
- [x] 5.4 pytest completo en verde; mutación M8; restaurar y `cmp`. **2026-09-26**: M8 cae en los cinco casos

## 6. Un solo vocabulario de estados (CON2-01a)

- [x] 6.1 Escribir `frontend/src/constants/__pruebas__/estados-de-eventos.test.ts` y `frontend/src/pages/admin/__pruebas__/estados-de-eventos-en-el-panel.test.tsx` (la cola y el widget del Resumen con un evento `reviewed` y otro `active`). Comprobar que hoy fallan. **2026-09-26**: la cola fallaba («Sin revisar» no aparecía: decía «Activo») y el Resumen también («Revisado» no aparecía: decía «En revisión»)
- [x] 6.2 Crear `frontend/src/constants/estadosDeEventos.ts` con «Sin revisar / Revisado / Resuelto», usarlo en `SafetyEvents.tsx` y `Dashboard.tsx`, y retirar del Resumen los cinco estados que un evento no puede tener. **2026-09-26**: también en el filtro de la cola y en la línea de tiempo
- [x] 6.3 vitest, tsc y ESLint en verde; mutación M9; restaurar y `cmp`. **2026-09-26**: M9 (el Resumen con su mapa propio) y M9b (la cola con «Activo») caen

## 7. Tope de las notas de revisión (SEG-09a)

- [x] 7.1 **(PO)** Confirmar el tope de 2 000 caracteres, y si se aplica también a `ReportStatusUpdate.notes`. **2026-09-26**: 2 000, para eventos **y** reportes
- [x] 7.2 Escribir `backend/tests/test_notas_de_revision.py` (2 000 se acepta, 2 001 da 422) y el caso del campo en `estados-de-eventos-en-el-panel.test.tsx`. Comprobar que hoy fallan. **2026-09-26**: parametrizadas por evento y reporte, en el schema y en la ruta real (una app FastAPI con los dos routers y `httpx.ASGITransport`): con 2 001 la ruta da 422 y el servicio no llega a ejecutarse; con 2 000 sí llega. Fallaban (la ruta daba 404, es decir, la nota de más llegaba al servicio). Los campos de la cola y de Reportes, también
- [x] 7.3 `max_length=2000` en `SafetyEventStatusUpdate.notes` y `maxLength` en el campo de notas de la cola. **2026-09-26**: y en `ReportStatusUpdate.notes` y el campo de Reportes; constantes `REVIEW_NOTE_MAX_LENGTH` (backend) y `NOTA_DE_REVISION_MAX` (`constants/notasDeRevision.ts`)
- [x] 7.4 pytest y vitest en verde; mutación M10; restaurar y `cmp`. **2026-09-26**: M10, M12a (el schema de reportes), M12b y M12c (los dos campos) caen

## 8. A-9

- [x] 8.1 **(PO)** Confirmar que A-9 se cierra sin cambio de código, con `tests/test_llm_provider_hidden.py` como evidencia, y anotarlo en `docs/PLAN_DE_MITIGACION_2026-09-24.md`. **2026-09-26**: el PO decidió lo contrario, «usar las guardas igualmente»
- [x] 8.2 `is_admin` en `middleware/auth.py`, la misma definición que `require_admin` (`ADMIN_ROLE`), y `_visible_para` decide con ella. Prueba de equivalencia: para cada rol del CHECK `chk_users_role`, ve el motor si y solo si pasa `require_admin`. Pasa antes y después, porque vigila que las dos decisiones no se separen; la mutación M13 (el filtro deja ver el motor a `clinical_reviewer`) la hace caer

## 9. Cierre

- [x] 9.1 Suites completas: pytest, vitest, tsc, ESLint, build y los e2e (los 121 y el caso nuevo). **2026-09-26**: 676 pytest, 383 vitest, tsc, ESLint (20 avisos, el techo), Prettier y **122 e2e** contra un backend en Python 3.11 con `requirements.lock`, arrancado con la cadena del `CMD`; en su registro, 1 681 peticiones sin ningún 5xx. **Repetido tras los arreglos de la revisión**: 684 pytest, 383 vitest, y otra vez las 122 e2e en verde contra el mismo backend, sin ningún 5xx
- [x] 9.2 Documentación en el mismo commit:
  - `docs/ADMIN_PANEL.md`: §3 (el Resumen con grupo), §4 (vocabulario de estados), §4.bis (la ficha del revisor), §6.1 y §6.5 (Seguridad sin grupo) y §10 (orden y `view_student_identity`);
  - `docs/API_REFERENCE.md`: el 400 y `safety_hidden_for_cohort`;
  - la sección Roles de `CLAUDE.md`;
  - el estado de los hallazgos en `docs/PLAN_DE_MITIGACION_2026-09-24.md`.
- [x] 9.3 Revisión de código de alto esfuerzo sobre lo preparado y resolución de sus hallazgos
  - **La revisión del 2026-09-26 encontró 10 puntos.** Verificados contra el código y resueltos así:
    1. **La correlación por horas sigue abierta**: con un grupo de una persona, el CSV de Uso da las ventanas exactas de sus sesiones y la cola y el Resumen la hora exacta de cada evento. No es de R2-1 (ninguna salida de seguridad se filtra ya por grupo) y cerrarla es una decisión de diseño: **pasa al PO** (`docs/PLAN_DE_MITIGACION_2026-09-24.md` §9.bis, con cuatro opciones). `CLAUDE.md` y `ADMIN_PANEL.md` §6.5 ya no la llaman «aproximada».
    2. El CSV de la bitácora seguía repitiendo filas si se escribían otras mientras se exportaba (OFFSET): **corte fijo al empezar**, el mismo en todas las páginas (M14). Paginar por clave sigue siendo E-4.
    3. El mismo orden no total en **Reportes y Usuarios** (los dos caminos del listado): desempate por `id` (M15, M16a, M16b; `test_orden_total_de_los_listados.py`).
    4. `?cohort=` vacío contaba como grupo: normalizado a «sin grupo» en todas las rutas de métricas (M17, M17b).
    5. SEG-10 solo cambia las filas nuevas: **no se reetiquetan las antiguas** (datos de prueba, decisión del PO del 2026-09-26 sobre datos históricos); `ADMIN_PANEL.md` §4.bis dice cómo encontrarlas.
    6. La e2e comprobaba la petición una sola vez, justo al ver el aviso (que se pinta mientras carga): ahora `expect.poll`.
    7. `Metrics.tsx` mezclaba nombres en español en funciones que nombran en inglés, contra la regla de idioma de `CLAUDE.md`: pasan a inglés (`selectedCohort`, `cohortNotice`, `SafetyWithoutCohortNotice`, `cohortApplies`, `tabCohort`). Los textos en pantalla siguen en español.
    8. Los recuentos (52 e2e del panel; la frase de `TESTING_STRATEGY.md` mezclaba dos ejecuciones).
    9. OpenAPI ofrecía `cohort` en Seguridad como un filtro más: ahora sale `deprecated`, con el 400 descrito (M18).
    10. **No se cambia**: las comparaciones con literales de rol en `get_user_detail` (`"clinical_reviewer"`, `"student"`) fallan hacia el lado seguro —un rol nuevo no revela nada— y centralizar el vocabulario de roles del backend es del cambio `convenciones-y-herramientas`, no de este.
  - **Revalidación**: M14-M18 caen con su prueba y su mensaje, y M4, M5 y M5b se repitieron sobre el código renombrado. En una primera pasada M16a/M16b salieron «no cayeron» por un defecto del instrumento (el parser de ids cortaba en el primer espacio, `paginado en SQL`); corregido, caen. 684 pytest.
- [x] 9.4 Commit en `release/testing` y push. **Hecho el 2026-09-26**: `aa653b3`, CI #88 en verde; merge `ea33456` en `master`, activo en Railway
- [ ] 9.5 **(PO)** Pedir el merge a `master`. Tras el despliegue, elegir un grupo en Métricas y abrir Seguridad: debe verse el aviso, y el CSV debe salir sin sufijo de grupo
  - Sigue abierta tras archivar el cambio (2026-09-27): vive en `docs/PLAN_DE_MITIGACION_2026-09-24.md` §11.
- [ ] 9.6 Cuando el revisor clínico abra una ficha en producción, comprobar con el usuario de solo lectura que la fila nueva es `view_student_identity`, contando solo acciones y fechas
  - Sigue abierta tras archivar el cambio (2026-09-27): vive en `docs/PLAN_DE_MITIGACION_2026-09-24.md` §11.
