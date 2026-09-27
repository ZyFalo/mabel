## 1. Verificar los hallazgos contra el código actual

Línea base al empezar, sobre `796df15` con el entorno del CI (`JWT_SECRET` y `DATABASE_URL` ficticios, sin `.env`):
- pytest: 1738 pasan y 3 se saltan (1741). vitest: 487. e2e: 138 listadas.
- ruff limpio, tsc limpio y ESLint en 20 avisos, que es el techo.
- `scripts/verify_docs.py`: 48 violaciones.

- [x] 1.1 Confirmar que `LLM_FLAVOR` (`backend/app/core/config.py:38`) es el único campo de `Settings` que nada lee, y que `is_mabel_gemma4()` (`app/services/llm/prompts.py:170`) no tiene llamadores; releer las menciones en `.env.example` y en la documentación (lista en el diseño). **Hecho**:
  - De los 21 campos, `LLM_FLAVOR` es el único que no se lee con `settings.X` ni a través de una propiedad fuera de `config.py`. Su única aparición fuera es una cadena: `backend/scripts/medir_pool_bajo_carga.py:245` (de ③) la pone en el entorno del backend que lanza.
  - `LLM_API_KEY` solo se lee por `effective_llm_api_key`; `CORS_ORIGINS`, `REDIRECT_HOSTS` e `INSTITUTIONAL_EMAIL_DOMAINS`, por sus propiedades `*_list`.
  - `is_mabel_gemma4()` está en `prompts.py:174`, sin llamadores; solo la nombra el docstring de `chat_service.py:298`.
  - `.env.example` la trae activa (`:27-30`) y comentada (`:39`).
  - El `.env` de la máquina no la tiene: solo se miraron nombres de claves, las 11 activas son campos de `Settings`.
  - Menciones en la documentación: ver 1.6.
- [x] 1.2 Confirmar que `SurveyResponseRepository` solo aparece en `metrics_service.py:39` y `:316`, y que de `EmpathyRatingRepository` solo se usa `stats()` (`metrics_service.py:1239-1241`); prueba de ausencia con `grep -rF` en `backend/` y `frontend/`. **Hecho**:
  - `SurveyResponseRepository` solo aparece en `metrics_service.py:39` y `:316`.
  - `EmpathyRatingRepository` solo se instancia en `:1243` y solo se llama `stats()` (`:1245`).
  - `list_unrated_messages`, `count_unrated_messages` y `list_by_filters` solo aparecen en su propio archivo. `create` y `get_by_id` no tienen llamadores de este repositorio: la importación escribe con el modelo en `study_import_service.py:823` y `:849`.
  - Ninguna relación ORM apunta a `survey_responses` ni a `empathy_ratings`. Fuera de `metrics_service.py` y `repositories/`, solo `study_import_service.py` toca las dos tablas.
  - **Discrepancia**: `list_unrated_messages` y `count_unrated_messages` sí filtran por `eligible_user_ids` (ver el ajuste del diseño).
- [x] 1.3 Confirmar que `backend/scripts/create_db.py`, `scripts/migrate_audit_logs_evo007.py` y `scripts/smoke_audit_evo007.py` no aparecen en el código, el `Dockerfile`, `railway*.toml`, `.github/` ni `package.json`, y que `alembic/versions/008_audit_logs_actor.py` cubre la evolución 007. **Hecho**:
  - Solo los citan `docs/FASES_IMPLEMENTACION.md:68` (historia) y cambios archivados de `openspec/`; nada en el código, el `Dockerfile`, `railway.cron.toml`, `.github/`, `package.json` ni `.dockerignore`.
  - `008_audit_actor` hace lo mismo que el guion: renombra `admin_id` a `actor_id`, añade `actor_role` con su CHECK y los dos índices.
  - Suman 48 + 124 + 112 = 284 líneas.
- [x] 1.4 Confirmar que `_paired_stats` (`metrics_service.py:188`) no tiene llamadores, que `_normal_two_tail_p` (`:183`) solo la llama ella, y dónde se usan `_ci95` (`:816`), `_compute_paired_block` (`:1250`) y `_bogota_today` (`:59`). **Hecho**:
  - `_paired_stats` (`:188`) no tiene llamadores, y `_normal_two_tail_p` (`:183`) solo la llama ella (`:209`).
  - `_ci95` (`:160`) se usa en `:829`; `_compute_paired_block` (`:213`) en `:1254`; `_bogota_today` (`:59`) en `:72` (`_date_range`), `:348` y `:1752`.
  - Ninguna prueba las importa.
- [x] 1.5 Aplicar M3 y M7 una vez cada una y confirmar que hoy la suite sigue en verde (el hallazgo T-3 es real); restaurar y comprobar con `cmp`. **Hecho** con `mutar.py` (`casos-1.5-hoy.json`): con M3 (`ddof=0`) y con M7 (fecha UTC) la suite sigue en 1738 pasadas y 3 saltadas. En los dos casos el archivo quedó restaurado idéntico.
- [x] 1.6 Releer qué afirmaciones de la documentación corrigieron ya los cambios anteriores (en especial `red-de-pruebas-y-ci` y `costura-del-proveedor`) y ajustar la tabla del diseño antes de tocar ningún documento. **Hecho**: la tabla se releyó fila por fila; el resultado está en la sección «Ajuste tras ③-⑥» de `design.md`.
  - **Ya corregido**: ④ marcó `LLM_FLAVOR` como inerte y corrigió qué elige el motor; ② corrigió la fila de Roles; `red-de-pruebas-y-ci` corrigió los comandos de ruff y el aviso de `TESTING_STRATEGY.md`.
  - **Añadido a este cambio**: la «Opción 2» de `.env.example`, la tabla de variables de `TECH_STACK.md` §10, `vite.config.ts` en `FASES_IMPLEMENTACION.md`, el recuento de `TESTING_STRATEGY.md`, el import muerto de `prompts.py` y la cadena de `medir_pool_bajo_carga.py`.
  - **Corregido en la tabla**: hoy son 20 estados con axe, no 19.

## 2. Configuración sin variables inertes (Muerto-1)

- [ ] 2.1 Escribir `backend/tests/test_configuracion.py` con los tres casos del spec `configuracion`; comprobar que `test_cada_variable_declarada_se_lee` falla hoy nombrando `LLM_FLAVOR`
- [ ] 2.2 Retirar `LLM_FLAVOR` y su comentario de `Settings`, `is_mabel_gemma4()` de `prompts.py`, su mención en el docstring de `chat_service.py:319`, y las líneas de `LLM_FLAVOR` de `.env.example`
- [ ] 2.3 Suites completas en verde; mutaciones M1 y M2; restaurar y `cmp`
- [ ] 2.4 Documentación en el mismo commit: `CLAUDE.md:117`, `docs/DEPLOY_RUNBOOK.md:133` y la mención de `:488`, `docs/BACKEND_SERVICES.md:600`, `:604` y `:670`, `docs/TECH_STACK.md` §5.3-5.4 y `:367`, `docs/LOCAL_DEV_SETUP.md:49` y `:63`, `docs/MODEL_TRAINING.md:115`, y una nota en `docs/DECISIONES.md:195`
- [ ] 2.5 **(PO)** Avisar al equipo de que borre `LLM_FLAVOR` de su `.env` local; si quiere, borrarla también de las variables de Railway tras el despliegue

## 3. Datos del estudio sin accesos sin filtro (Muerto-2)

- [ ] 3.1 Escribir `backend/tests/test_datos_de_investigacion.py` (recorrido del AST de `metrics_service.py` y `app/repositories/`, con `study_import_service.py` eximido); comprobar que hoy falla en `SurveyResponseRepository` y en los métodos muertos de `EmpathyRatingRepository`
- [ ] 3.2 Borrar `app/repositories/survey_response_repository.py`, su import (`metrics_service.py:39`) y `self.survey_repo` (`:316`); retirar `create`, `list_unrated_messages`, `count_unrated_messages`, `list_by_filters` y `get_by_id` de `EmpathyRatingRepository`, conservando `stats()`
- [ ] 3.3 Suites completas en verde, incluida `test_research_eligibility.py`; mutación M9; restaurar y `cmp`
- [ ] 3.4 Documentación en el mismo commit: `docs/BACKEND_SERVICES.md:396` y `:629`, `docs/DB_SCHEMA.md:841`, y la descripción de `EmpathyRatingRepository`

## 4. Scripts huérfanos (Muerto-3)

- [ ] 4.1 Borrar los tres scripts y repetir la prueba de ausencia; suites completas en verde
- [ ] 4.2 Anotar en `docs/FASES_IMPLEMENTACION.md:68` que `create_db.py` se retiró, sin reescribir la historia
- [x] 4.3 **(PO)** Confirmar que la contraseña local de `create_db.py`, que queda en el historial de git, no se reutiliza en ningún sitio. **Confirmado por el PO el 2026-09-26**: es solo de la base local; basta retirar el guion

## 5. Estadística de la tesis (T-3)

- [ ] 5.1 Retirar `_paired_stats` y `_normal_two_tail_p` de `metrics_service.py`
- [ ] 5.2 Escribir `backend/tests/test_estadistica_de_la_tesis.py` con los casos del spec `estadistica-de-la-tesis`: conjunto `sleep`, diferencias normales, muestra pequeña y sin varianza, `_ci95`, el día de Bogotá y la ausencia de las funciones retiradas. Anotar en la prueba las versiones de scipy y numpy de los valores de referencia
- [ ] 5.3 Suites completas en verde; mutaciones M3 a M8 con `PYTHONDONTWRITEBYTECODE=1 python -B`; restaurar y `cmp`

## 6. Deriva documental (ARQ2-06)

- [ ] 6.1 `CLAUDE.md:20` (lo que depende del dominio), `:40` y `docs/LOCAL_DEV_SETUP.md:171` (un comando de lint y formato que funcione hoy), `:70` (`Settings` es el modal global) y `:185` (19 estados, con las dos violaciones conocidas de CAL2-03)
- [ ] 6.2 `isStaffRole` a partir de `STAFF_ROLES` (`frontend/src/constants/roles.ts:61-63`), con un caso de vitest que recorra `STAFF_ROLES` y un rol que no es de personal; tsc, ESLint y vitest en verde; mutación M10; restaurar y `cmp`
- [ ] 6.3 `docs/BACKEND_SERVICES.md`: la regla de capas real (`:12`, `:16`, `:18`), `_hash16` (`:433`, `:458`), `AsrService` (`:818`), la sección de `config.py` (`:659` en adelante) y la fecha de cabecera
- [ ] 6.4 `docs/FRONTEND_COMPONENTS.md`: `:3` (fecha), `:11` (React 19, Router 7), `:16` (regla de idioma vigente) y `:1289` (SSE por `fetch`, fuera del interceptor)
- [ ] 6.5 `docs/FASES_IMPLEMENTACION.md:268-270` y `README.md:28` (pruebas y CI existen); `docs/TESTING_STRATEGY.md:306-307` y `:198`; `docs/ADMIN_PANEL.md` §13 (`:1213`, `:1228`, `:1262`)
- [ ] 6.6 `python scripts/verify_docs.py` antes y después: el número de avisos no sube

## 7. Opcionales P2 (solo si caben en la ventana B)

- [ ] 7.1 MUE2-03: retirar el modo compacto de `Composer`, `TrendIcon` y la prop `trend` de `MetricCard`, la variante `verification` de `ConfirmModal`, y `components/settings/primitives/Card.tsx` con su import en `Settings.tsx:23`; tsc, vitest y e2e en verde
- [ ] 7.2 MUE2-05: retirar `update_system_config` de `AuditLogs.tsx` (`:27`, `:118`, `:181`, `:742`) y de `audit_service.py:34`, con la documentación (`BACKEND_SERVICES.md:68` y `:365`, `ADMIN_PANEL.md:761`, `:767` y `:1101`); vitest y e2e de la Bitácora
- [ ] 7.3 MUE2-07:
  - retirar `@keyframes bar-pulse` (`index.css:698`), `ROJO_OSCURO` (`email_templates.py:30`), `public/vite.svg`, `src/assets/react.svg` y la regla PWA de `vite.config.js:80-88`;
  - retirar `formatReportReason`, `formatEventTypeCompact`, `formatRoleCompact` y `severityShort`, con sus menciones en `FRONTEND_COMPONENTS.md` y `ADMIN_PANEL.md`;
  - declarar `numpy` en `backend/requirements.txt`, compatible con la 2.4.2 instalada;
  - build, suites y e2e en verde
- [x] 7.4 **(PO)** Decidir si la fila «Versión de la app» (`Config.tsx:2239`, `VITE_APP_VERSION`) se retira o recibe un valor real. **Decidido el 2026-09-26**: recibe el hash corto del commit en el build

## 8. Cierre

- [ ] 8.1 Suites completas: pytest, vitest, tsc, ESLint, build y e2e si entró algún opcional de interfaz
- [ ] 8.2 Actualizar los recuentos de `docs/TESTING_STRATEGY.md` y el estado de los hallazgos en `docs/PLAN_DE_MITIGACION_2026-09-24.md`
- [ ] 8.3 Revisión de código de alto esfuerzo sobre lo preparado y resolución de sus hallazgos
- [ ] 8.4 Un commit por grupo en `release/testing`, para que cada uno se pueda revertir solo, y push
- [ ] 8.5 **(PO)** Pedir el merge a `master` cuando quiera; tras el despliegue, comprobar que la aplicación arranca, que `/api/v1/health` responde y que Métricas → Bienestar se pinta igual
