## 1. Verificar los hallazgos contra el código actual

- [ ] 1.1 Confirmar las cinco superficies de R2-1 y sus líneas: `metrics_router.py:93-100`, `metrics_service.py:1048/1057/1165` (`metrics_safety`), las cinco cifras de seguridad de `dashboard_kpis` (`:383-398`, `:465`, `:467-469`, `:477-498`) y la rama `tab == "safety"` de `export_csv` (`:1400-1421`); en el frontend, `Metrics.tsx:104`, `:992-1003` y `:1719-1728`, y que `Dashboard.tsx` no tiene selector de grupo
- [ ] 1.2 Confirmar SEG-10: `users_service.py:304` (decisión de revelar) y `:357-366` (`view_user` para los dos roles), y la etiqueta existente en `AuditLogs.tsx:140`
- [ ] 1.3 Reproducir PER2-03 contra Postgres local (`docker compose up -d`): insertar 250 filas de `audit_logs` con la misma `created_at`, recorrerlas con `list_with_filters` en páginas de 100 y anotar repetidos y ausentes; borrar las filas al terminar
- [ ] 1.4 Confirmar CON2-01a: `SafetyEvents.tsx:97-101`, `Dashboard.tsx:303-314` y el CHECK `chk_safety_events_status`; buscar en `frontend/src` y `frontend/e2e` cualquier prueba que compare «Activo», «Revisado», «Sin revisar» o «En revisión»
- [ ] 1.5 Confirmar A-9: correr `tests/test_llm_provider_hidden.py` y comprobar que el caso `clinical_reviewer` está cubierto
- [ ] 1.6 Confirmar SEG-09a: `schemas/admin.py:345-349` sin `max_length`

## 2. Seguridad sin filtro por grupo: backend (R2-1)

- [ ] 2.1 Escribir `backend/tests/test_seguridad_sin_filtro_de_grupo.py` con los cuatro casos del spec `privacidad-d29`: la ruta de Seguridad, el CSV (sin fila `export_data`), el Resumen con grupo (con un doble que registra sentencias y devuelve ceros) y el Resumen sin grupo. Comprobar que hoy fallan
- [ ] 2.2 Implementar el 400 en `get_metrics_safety` y en `export_metrics_csv` con `tab=safety`, antes de `exigir_clave()` y de la auditoría; y en `dashboard_kpis`, que con `cohort` no se ejecuten las cinco consultas de seguridad y lleguen nulas con `safety_hidden_for_cohort: true`
- [ ] 2.3 pytest completo en verde; mutaciones M1, M2 y M3; restaurar y comprobar con `cmp`

## 3. Seguridad sin filtro por grupo: panel (R2-1)

- [ ] 3.1 Escribir `frontend/src/pages/admin/__pruebas__/metricas-seguridad-sin-grupo.test.tsx`: con un grupo elegido, la petición de Seguridad y la del CSV no llevan `cohort`, el nombre del archivo no lleva el grupo y la pestaña muestra el aviso. Comprobar que hoy falla
- [ ] 3.2 Implementar en `Metrics.tsx`: `TabSafety` sin grupo, el aviso en la pestaña, «no aplica a Seguridad» en el resumen de la barra, y el botón de exportar sin `cohort` ni sufijo en Seguridad
- [ ] 3.3 Añadir el caso «Seguridad con un grupo elegido muestra el aviso» a `frontend/e2e/panel-estados.spec.ts` y ese estado a la pasada de axe de `panel-accesibilidad.spec.ts`; correr los e2e del panel
- [ ] 3.4 vitest, tsc y ESLint en verde; mutaciones M4 y M5; restaurar y `cmp`

## 4. La ficha que abre el revisor (SEG-10)

- [ ] 4.1 Añadir los dos casos de rol a `backend/tests/test_ficha_del_estudiante.py` y el caso de destino oculto a `backend/tests/test_bitacora_para_el_administrador.py`. Comprobar que el del revisor falla hoy
- [ ] 4.2 En `get_user_detail`, escribir `view_student_identity` (destino el estudiante, `details={"source": "user_detail"}`) cuando revela, y `view_user` cuando no
- [ ] 4.3 pytest completo en verde; mutaciones M6 y M7; restaurar y `cmp`

## 5. Orden total de la bitácora (PER2-03)

- [ ] 5.1 Escribir `backend/tests/test_orden_de_la_bitacora.py::test_el_listado_desempata_por_id`, que compila la consulta con el dialecto PostgreSQL y comprueba su `ORDER BY`. Comprobar que hoy falla
- [ ] 5.2 `order_by(AuditLog.created_at.desc(), AuditLog.id.desc())` en `list_with_filters`
- [ ] 5.3 Repetir la reproducción de 1.3: 250 ids distintos, sin repetidos ni ausentes; borrar las filas
- [ ] 5.4 pytest completo en verde; mutación M8; restaurar y `cmp`

## 6. Un solo vocabulario de estados (CON2-01a)

- [ ] 6.1 Escribir `frontend/src/constants/__pruebas__/estados-de-eventos.test.ts` y `frontend/src/pages/admin/__pruebas__/estados-de-eventos-en-el-panel.test.tsx` (la cola y el widget del Resumen con un evento `reviewed` y otro `active`). Comprobar que hoy fallan
- [ ] 6.2 Crear `frontend/src/constants/estadosDeEventos.ts` con «Sin revisar / Revisado / Resuelto», usarlo en `SafetyEvents.tsx` y `Dashboard.tsx`, y retirar del Resumen los cinco estados que un evento no puede tener
- [ ] 6.3 vitest, tsc y ESLint en verde; mutación M9; restaurar y `cmp`

## 7. Tope de las notas de revisión (SEG-09a)

- [ ] 7.1 **(PO)** Confirmar el tope de 2 000 caracteres, y si se aplica también a `ReportStatusUpdate.notes`
- [ ] 7.2 Escribir `backend/tests/test_notas_de_revision.py` (2 000 se acepta, 2 001 da 422) y el caso del campo en `estados-de-eventos-en-el-panel.test.tsx`. Comprobar que hoy fallan
- [ ] 7.3 `max_length=2000` en `SafetyEventStatusUpdate.notes` y `maxLength` en el campo de notas de la cola
- [ ] 7.4 pytest y vitest en verde; mutación M10; restaurar y `cmp`

## 8. A-9

- [ ] 8.1 **(PO)** Confirmar que A-9 se cierra sin cambio de código, con `tests/test_llm_provider_hidden.py` como evidencia, y anotarlo en `docs/PLAN_DE_MITIGACION_2026-09-24.md`

## 9. Cierre

- [ ] 9.1 Suites completas: pytest, vitest, tsc, ESLint, build y los e2e (los 121 y el caso nuevo)
- [ ] 9.2 Documentación en el mismo commit:
  - `docs/ADMIN_PANEL.md`: §3 (el Resumen con grupo), §4 (vocabulario de estados), §4.bis (la ficha del revisor), §6.1 y §6.5 (Seguridad sin grupo) y §10 (orden y `view_student_identity`);
  - `docs/API_REFERENCE.md`: el 400 y `safety_hidden_for_cohort`;
  - la sección Roles de `CLAUDE.md`;
  - el estado de los hallazgos en `docs/PLAN_DE_MITIGACION_2026-09-24.md`.
- [ ] 9.3 Revisión de código de alto esfuerzo sobre lo preparado y resolución de sus hallazgos
- [ ] 9.4 Commit en `release/testing` y push
- [ ] 9.5 **(PO)** Pedir el merge a `master`. Tras el despliegue, elegir un grupo en Métricas y abrir Seguridad: debe verse el aviso, y el CSV debe salir sin sufijo de grupo
- [ ] 9.6 Cuando el revisor clínico abra una ficha en producción, comprobar con el usuario de solo lectura que la fila nueva es `view_student_identity`, contando solo acciones y fechas
