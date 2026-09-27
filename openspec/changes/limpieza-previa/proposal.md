## Why

El código muerto de este repositorio no es inofensivo. `SurveyResponseRepository` y cinco métodos de `EmpathyRatingRepository` consultan datos del estudio **sin el filtro de consentimiento de investigación**: son una trampa esperando a que alguien los use. `LLM_FLAVOR` es peor que código muerto: `docs/DEPLOY_RUNBOOK.md` manda configurarla en producción y ningún código la lee. Mientras tanto, la estadística que sostiene los números de la tesis (d de Cohen, intervalos de confianza, la elección entre t pareada y Wilcoxon) no tiene ni una prueba, y el tamaño del efecto ≥ 0,3 es un criterio de éxito declarado. Y unas 30 afirmaciones de la documentación las desmiente el código. Todo esto se puede cerrar sin cambiar el comportamiento del producto, por eso va en la congelación, al final.

Hallazgos: Muerto-1 (`LLM_FLAVOR` e `is_mabel_gemma4()`), Muerto-2 (`SurveyResponseRepository`), Muerto-3 (tres scripts huérfanos), T-3 y ARQ2-06, de `docs/AUDITORIA_CODIGO_2026-09-24.md` (§4, §5 y §10) y `docs/AUDITORIA_CODIGO_2026-09-20.md` (§7 y §12). Opcionales P2: MUE2-03, MUE2-05 y MUE2-07. Horas, riesgo y validación de cada uno en `docs/PLAN_DE_MITIGACION_2026-09-24.md`.

## What Changes

- **Se retira `LLM_FLAVOR`** de `Settings` y de `.env.example`, **y `is_mabel_gemma4()`** de `prompts.py`, con sus seis documentos (`CLAUDE.md`, `DEPLOY_RUNBOOK.md`, `BACKEND_SERVICES.md`, `TECH_STACK.md`, `LOCAL_DEV_SETUP.md`, `MODEL_TRAINING.md`) y una nota en `DECISIONES.md`. **BREAKING para entornos locales**: `pydantic-settings` rechaza una clave del archivo `.env` que `Settings` no declara, así que quien conserve `LLM_FLAVOR` en su `.env` no podrá arrancar hasta borrarla. En producción las variables llegan por el entorno del proceso, donde una variable no declarada se ignora.
- **Pruebas de configuración**: fallan si `Settings` declara una variable que nada lee, si `.env.example` declara una que `Settings` no conoce, o si una variable retirada en el entorno impide arrancar.
- **Se retiran `SurveyResponseRepository` y los cinco métodos muertos de `EmpathyRatingRepository`** (`create`, `list_unrated_messages`, `count_unrated_messages`, `list_by_filters`, `get_by_id`); `stats()` se queda. Una prueba estructural falla si alguna lectura analítica de `survey_responses` o `empathy_ratings` no aplica el filtro de elegibilidad.
- **Se retiran los tres scripts huérfanos**: `backend/scripts/create_db.py` (con una contraseña local en claro), `scripts/migrate_audit_logs_evo007.py` y `scripts/smoke_audit_evo007.py`, que suman 284 líneas. La evolución 007 ya está en `alembic/versions/008_audit_logs_actor.py`.
- **T-3**: se retiran `_paired_stats` y `_normal_two_tail_p` (aproximación normal, sin llamadores) y se escriben pruebas numéricas de `_compute_paired_block`, `_ci95` y el anclaje a la hora de Bogotá, contra valores de referencia.
- **Deriva documental**: se corrigen las afirmaciones que este cambio puede hacer verdaderas sin tocar código de otros cambios, incluido el arreglo de una línea para que `isStaffRole` salga de `STAFF_ROLES`, como promete `CLAUDE.md`.
- **Opcionales P2**, solo si caben en la ventana B: ramas de render muertas (MUE2-03), la acción `update_system_config` en el filtro de la Bitácora (MUE2-05, 0 filas en producción) y los restos de MUE2-07.

## Capabilities

### New Capabilities
- `estadistica-de-la-tesis`: qué calcula el sistema para la comparación pre/post del estudio y cómo se ancla el tiempo.
- `configuracion`: qué variables declara la configuración y qué garantías tienen.
- `datos-de-investigacion`: cómo se leen los datos de los instrumentos del estudio.

### Modified Capabilities
- `bitacora-de-auditoria`: se AÑADE un requisito, sin cambiar los existentes: el vocabulario de acciones es exactamente lo que se escribe (grupo 7, MUE2-05).
- `despliegue`: se AÑADE un requisito, sin cambiar los existentes: el panel dice con qué commit se construyó la app (decisión 7.4, implementada el 2026-09-27).

## Impact

- **Backend**: `app/core/config.py`, `app/services/llm/prompts.py`, `app/services/admin/metrics_service.py` (import, `survey_repo` y dos funciones muertas), `app/repositories/empathy_rating_repository.py`; se borran `app/repositories/survey_response_repository.py`, `scripts/create_db.py` y los dos scripts de `scripts/`.
- **Frontend**: `src/constants/roles.ts` (una línea).
- **Configuración**: `.env.example`.
- **Pruebas nuevas**: `test_configuracion.py`, `test_datos_de_investigacion.py`, `test_estadistica_de_la_tesis.py` y un caso de `isStaffRole`.
- **Documentación**: la lista completa está en el diseño.
- **Opcionales**: `MetricCard.tsx`, `Composer.tsx`, `ConfirmModal.tsx`, `Settings.tsx`, `components/settings/primitives/Card.tsx`, `AuditLogs.tsx`, `audit_service.py`, `vite.config.js`, `index.css`, `email_templates.py`, `public/vite.svg`, `src/assets/react.svg`, cuatro funciones de `constants/` y `utils/`, y `requirements.txt` (declarar `numpy`). Para la 7.4: `Dockerfile`, `pages/admin/Config.tsx` y `utils/versionDeLaApp.ts`, con sus pruebas (`test_despliegue.py`, `version-de-la-app.test.ts` y `version-en-configuracion.test.tsx`).

## Ventana y orden

Ventana B (del 2026-10-01 al 2026-10-08), el último de los ocho cambios previos al estudio. Va después de `costura-del-proveedor` porque los dos corrigen `BACKEND_SERVICES.md` y `CLAUDE.md` en secciones vecinas: este cambio rebasa sus correcciones de documentación sobre las de aquel. Las retiradas y las pruebas de T-3 no dependen de nadie más que de `red-de-pruebas-y-ci`.

## Decisiones del PO que aplica

- 2026-09-25: formalizar la mitigación en OpenSpec con specs que crecen desde ahora, y desplegar cada cambio por separado.
- 2026-09-24 (plan de mitigación §9): `update_system_config` se puede retirar del filtro; 0 filas en producción.
- 2026-09-22: la regla de idioma de los identificadores (sigue el módulo), que corrige lo que dice `FRONTEND_COMPONENTS.md`.

## Qué NO se hace

- **No se retira lo que la auditoría protege**: `MabelPortrait`, `NativeSelect`, la tabla y el modelo `empathy_ratings` ni `EmpathyRatingRepository.stats()`, `GeminiAdapter`, `workbox-window`, `token_de_prueba.py`, `enmascarar_correos_de_la_bitacora.sql`, `limites.vaciar()` y las migraciones aplicadas. Tampoco `MAX_GREETING_LENGTH`: es un límite de diseño que vigila una prueba.
- **No se escriben pruebas a `_paired_stats` ni a `_normal_two_tail_p`**: se retiran primero.
- **No se reescribe `metrics_service.py`** ni se tocan sus agregados (A-2b y A-7, después del estudio).
- **No se corrigen las afirmaciones de la documentación que dependen del código de otros cambios**; quedan asignadas en el diseño.
- **No se formatean archivos enteros**: C-5 es el cambio `convenciones-y-herramientas`.
- **No se reescriben documentos históricos**: las auditorías y `AUDITORIA_MANUALES_2026-05-24.md` quedan como están; `DECISIONES.md` solo recibe una nota.
