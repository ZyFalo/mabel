## Context

Todo lo de esta sección se comprobó en el código el 2026-09-25.

- **`LLM_FLAVOR`**: está declarada en `backend/app/core/config.py:38`, con su comentario en `:30-37`. De los 21 campos de `Settings`, es el único que ningún código lee: `CORS_ORIGINS`, `REDIRECT_HOSTS` e `INSTITUTIONAL_EMAIL_DOMAINS` también aparecen solo en `config.py`, pero se leen a través de sus propiedades `*_list`. `is_mabel_gemma4()` (`app/services/llm/prompts.py:170`) devuelve `True` constante, su docstring dice «DEPRECADO» y no tiene llamadores; `chat_service.py:319` solo la nombra en un docstring. `.env.example:27-30` la trae **activa** (`LLM_FLAVOR=mabel_gemma4`), y la citan como vigente `CLAUDE.md:117`, `docs/DEPLOY_RUNBOOK.md:133` y `:488`, `docs/BACKEND_SERVICES.md:600`, `:604` y `:670`, `docs/TECH_STACK.md` §5.3-5.4 y `:367`, `docs/LOCAL_DEV_SETUP.md:49` y `:63`, `docs/MODEL_TRAINING.md:115` y `docs/DECISIONES.md:195`.
- **`pydantic-settings` 2.13.1** trae `extra='forbid'` por defecto, y `Settings.model_config` solo fija `env_file`. Una clave del archivo `.env` que `Settings` no declara hace fallar el arranque; una variable del entorno del proceso que no declara se ignora. El `.env` de esta máquina no tiene `LLM_FLAVOR`; sus claves activas son todas campos de `Settings`, igual que las de `.env.example`.
- **`SurveyResponseRepository`** (`app/repositories/survey_response_repository.py`, 83 líneas): se importa en `metrics_service.py:39` y se asigna en `:316` (`self.survey_repo`), y nada más lo usa. Las lecturas vivas de `survey_responses` (`metrics_service.py:1294` con `:1451`, `:1621` y `:1649-1654`) aplican `research_user_id_filter`.
- **`EmpathyRatingRepository`** (250 líneas): solo se instancia en `metrics_service.py:1239` y solo se llama `stats()` (`:1241`), que recibe `eligible_user_ids`. `create`, `list_unrated_messages`, `count_unrated_messages`, `list_by_filters` y `get_by_id` no tienen llamadores, y sus consultas (`:84`, `:126`, `:154`, `:170`) no filtran por elegibilidad. La importación de instrumentos escribe con el modelo directamente (`study_import_service.py:877` y `:902`).
- **Los tres scripts huérfanos**, sin ninguna referencia en el código, el `Dockerfile`, `railway*.toml`, el CI ni la documentación vigente:
  - `backend/scripts/create_db.py` (48 líneas, contraseña de Postgres local en claro en `:17`; solo lo cita la historia de `docs/FASES_IMPLEMENTACION.md:68`);
  - `scripts/migrate_audit_logs_evo007.py` (124 líneas, superado por `alembic/versions/008_audit_logs_actor.py`);
  - `scripts/smoke_audit_evo007.py` (112 líneas).
- **La estadística**:
  - `_paired_stats` (`metrics_service.py:188`) no tiene llamadores, y `_normal_two_tail_p` (`:183`) solo la llama ella (`:209`).
  - `_ci95` (`:160`) se usa en `:816` y `_compute_paired_block` (`:213`) en `:1250`.
  - `_bogota_today` (`:59`) ancla el día a America/Bogota.
  - Ninguna prueba importa estas funciones.
- **`STAFF_ROLES`** (`frontend/src/constants/roles.ts:59`) no la usa nadie: `isStaffRole` (`:61-63`) repite el literal, contra lo que promete `CLAUDE.md:76`.
- **Candidatos opcionales, verificados**:
  - Nadie pasa `trend` a `MetricCard`, así que `TrendIcon` es inalcanzable.
  - Ni `Home.tsx:480` ni `Chat.tsx:1154` pasan `compact` a `Composer`.
  - Ningún llamador usa la variante `verification` de `ConfirmModal`.
  - `Card.tsx` solo se importa en `Settings.tsx:23` y nunca se pinta.
  - `@keyframes bar-pulse` (`index.css:698`) y `ROJO_OSCURO` (`email_templates.py:30`) no tienen ningún uso.
  - Nada referencia `public/vite.svg` ni `src/assets/react.svg`.
  - La regla PWA de `/api/v1/(tts|asr|voice)` (`vite.config.js:80-88`) apunta a rutas que ya no existen.
  - `formatReportReason`, `formatEventTypeCompact`, `formatRoleCompact` y `severityShort` no tienen uso.
  - `numpy` se importa en `metrics_service.py:26` sin estar declarado; llega de rebote por `scipy`.
  - `update_system_config` aparece en `AuditLogs.tsx:27`, `:118`, `:181` y `:742` y en `audit_service.py:34`, y hay 0 filas en producción (2026-09-24).

## Goals / Non-Goals

**Goals:**
- Que ninguna consulta analítica de datos del estudio pueda saltarse el filtro de consentimiento, y que una prueba lo vigile.
- Que la configuración no declare nada inerte, y que la documentación deje de mandar configurar una variable que nada lee.
- Que cada número de la comparación pre/post de la tesis tenga una prueba que falle si se rompe.
- Que la documentación deje de afirmar lo que el código desmiente, en lo que no depende de otros cambios.

**Non-Goals:**
- Cambiar el comportamiento del producto. Lo único visible, y solo en los opcionales, es que la opción «Actualizar config» sale del filtro de la Bitácora.
- Refactorizar `metrics_service.py` (A-2b, A-7), formatear el repositorio (C-5) o hacer bloqueante `verify_docs` (cambio `ci-completo`).
- Corregir la documentación que depende del código de otros cambios (tabla de la decisión 5).

## Decisions

1. **Retirar `LLM_FLAVOR`, no dejarla «deprecada».** Una variable deprecada sigue siendo una variable que alguien configura sin efecto, y el runbook ya lo pide. Descartado `extra="ignore"` en `Settings` para suavizar la retirada: haría que una errata en `.env` pasara en silencio, que es peor que un arranque que falla diciendo qué clave sobra. La ruptura local se mitiga quitándola de `.env.example` en el mismo commit y avisando al equipo. En producción no hay ruptura, y una prueba lo vigila.
2. **Retirar los accesos sin filtro, no arreglarlos.** Añadir el filtro a métodos que nadie llama invita a usarlos. Se retiran, y la prueba estructural impide que vuelvan. Descartado vigilar con una prueba de semántica: la regla ya está probada en `test_research_eligibility.py`, y lo que falta es garantizar que todo acceso pase por ella. La prueba recorre el AST de `metrics_service.py` y de `app/repositories/`, y exime a `study_import_service.py` por diseño.
3. **Los valores de referencia de T-3.**
   - **Rama Wilcoxon**: el conjunto `sleep` de Student (1908), el de R `datasets::sleep`. Calculado el 2026-09-25 con scipy 1.17.1 y numpy 2.4.2: diferencia media 1,58; DE 1,23; d_z 1,2846 (con `ddof=0` sería 1,3540); Shapiro W = 0,8299 y p = 0,0333; Wilcoxon p = 0,00390625. Como referencia cruzada, la t pareada publicada es t = 4,062 con 9 grados de libertad y p = 0,00283. La elección de rama y d_z no dependen de la versión de scipy; el p de Wilcoxon podría cambiar si scipy cambia su método por defecto, así que se compara con tolerancia y se deja escrita la versión.
   - **Rama t**: 12 pares construidos con diferencias que pasan Shapiro, con el p comparado contra la fórmula de la t calculada aparte con `scipy.stats.t.sf`. Descartado comparar contra `ttest_rel`: es lo mismo que llama el código, y la prueba sería una tautología.
4. **`isStaffRole` sale de `STAFF_ROLES`** en vez de corregir `CLAUDE.md` para que diga que hay dos copias. Es una línea, no cambia el comportamiento, y cumple lo que el contrato promete.
5. **El reparto de la deriva documental.** Cada afirmación se corrige en el commit que toca su código; si su código no es de este cambio, la corrige su cambio:

| Afirmación | La corrige |
|---|---|
| `LLM_FLAVOR` e `is_mabel_gemma4` en `CLAUDE.md:117`, `DEPLOY_RUNBOOK.md:133` y `:488` (solo la mención), `BACKEND_SERVICES.md:600`, `:604` y `:670`, `TECH_STACK.md`, `LOCAL_DEV_SETUP.md`, `MODEL_TRAINING.md`, y la nota en `DECISIONES.md:195` | este cambio |
| `SurveyResponseRepository` en `BACKEND_SERVICES.md:396` y `:629` y en `DB_SCHEMA.md:841` | este cambio |
| `CLAUDE.md:20` (lo que depende del dominio: también `EMAIL_FROM`, `CANONICAL_HOST`/`REDIRECT_HOSTS` y el enlace de recuperación) | este cambio |
| `CLAUDE.md:40` y `LOCAL_DEV_SETUP.md:171` (un comando de lint y formato que funcione hoy, hasta C-5) | este cambio |
| `CLAUDE.md:70` (`Settings` es el modal global y vive en `pages/` sin ser ruta; moverlo es A-10) | este cambio |
| `CLAUDE.md:76` (`STAFF_ROLES`, fuente única) | este cambio, con la decisión 4 |
| `CLAUDE.md:185` y `ADMIN_PANEL.md` §13 (`:1213`, `:1228`, `:1262`): 19 estados medidos con axe, `--ink-400` a 3,87:1 y dos violaciones conocidas (CAL2-03) | este cambio |
| `BACKEND_SERVICES.md:12`, `:16` y `:18` (la regla de capas que el proyecto de verdad sostiene, punto 2 de A-2) | este cambio; el trinquete `test_capas.py` es de `capas-y-transacciones` |
| `BACKEND_SERVICES.md:433` y `:458` (`_hash16`, retirado en `4e84b8e`) y `:818` (`AsrService`, que ya no existe) | este cambio |
| `BACKEND_SERVICES.md` §7 `config.py` (`:659`: 149 líneas, no 87; faltan `EXPORT_PSEUDONYM_KEY` y las variables del correo) y las fechas de cabecera de `BACKEND_SERVICES.md:3` y `FRONTEND_COMPONENTS.md:3` | este cambio |
| `FRONTEND_COMPONENTS.md:11` (React 19, Router 7), `:16` (la regla de idioma vigente) y `:1289` (el SSE va por `fetch`, fuera del interceptor) | este cambio |
| `FASES_IMPLEMENTACION.md:268-270` y `README.md:28` (hay pruebas y CI) | este cambio |
| `TESTING_STRATEGY.md:306-307` (pytest sí está instalado) y `:198` (los e2e sí escriben filas de auditoría) | este cambio; lo del CI y los recuentos lo corrige `red-de-pruebas-y-ci` |
| `CLAUDE.md:18`, `:61`, `:82` y `:95`, y `BACKEND_SERVICES.md:556-606` (qué elige el motor y los dos periodos del piloto) | `costura-del-proveedor` |
| `CLAUDE.md`, sección Roles («every read is audited as `view_student_identity`») | `privacidad-y-auditoria` |
| El texto de mitigación de `DEPLOY_RUNBOOK.md:488` («Soy Gemma») | `costura-del-proveedor`, cuando exista el filtro de salida |
| `verify_docs` bloqueante | `ci-completo` |

6. **Los opcionales van en commits propios**, después de los obligatorios, para que cualquiera se pueda revertir solo. Si la ventana B se acorta, se quedan fuera sin afectar al resto.

## Risks / Trade-offs

- **[Un `.env` local con `LLM_FLAVOR` deja de arrancar]** → se quita de `.env.example` en el mismo commit y se avisa al equipo (tarea 2.5). El error nombra la clave, así que se arregla en un minuto.
- **[Railway conserva `LLM_FLAVOR` en sus variables]** → no rompe nada, porque las variables del entorno no declaradas se ignoran, y lo vigila `test_una_variable_retirada_en_el_entorno_no_rompe_el_arranque`. El PO puede borrarla después del despliegue.
- **[Un método retirado se alcanzaba de forma dinámica]** → prueba de ausencia por todas las vías (búsqueda literal con `grep -rF`, sin globs sin comillas por la trampa de zsh, sin regex complejas por la de ugrep), suites completas y e2e.
- **[La contraseña de `create_db.py` sigue en el historial de git]** → es una credencial de la base local de desarrollo, no de producción. El PO confirma que no se reutiliza en ningún sitio (tarea 4.3).
- **[El p de Wilcoxon depende de la versión de scipy]** → tolerancia y versión anotada; la rama elegida y d_z no dependen de ella.
- **[Las correcciones de documentación chocan con las de `costura-del-proveedor`]** → este cambio va el último y rebasa sus ediciones sobre las ya integradas.
- **[Un opcional de interfaz cambia algo visible]** → tsc, vitest y los 121 e2e después de cada uno. La variante `verification` y el modo compacto no tienen llamadores.

## Plan de validación

Cada mutación se aplica, se corre la suite completa (`PYTHONDONTWRITEBYTECODE=1 python -B -m pytest`, o vitest), se comprueba que falla la prueba nombrada con el mensaje esperado, se restaura, y `cmp` confirma que el archivo es idéntico al original.

| # | Mutación | Debe fallar |
|---|---|---|
| M1 | Volver a declarar `LLM_FLAVOR: str = "generic"` en `Settings` | `test_cada_variable_declarada_se_lee` |
| M2 | Dejar `LLM_FLAVOR=mabel_gemma4` activa en `.env.example` | `test_la_plantilla_de_entorno_solo_declara_variables_existentes` |
| M3 | `ddof=0` en la desviación de `_compute_paired_block` | `test_conjunto_sleep_elige_wilcoxon_y_calcula_d_z` (1,3540 frente a 1,2846) |
| M4 | Diferencias pre − post | `test_conjunto_sleep_elige_wilcoxon_y_calcula_d_z` (signo) |
| M5 | Umbral de Shapiro invertido | `test_conjunto_sleep_…` y `test_diferencias_normales_usan_t_pareada` |
| M6 | `_ci95` con z = 1,96 | `test_el_ic95_usa_t_de_student` |
| M7 | `_bogota_today` con la fecha UTC | `test_hoy_es_el_dia_de_bogota_a_las_tres_utc` |
| M8 | Mínimo de pares de 10 a 2 | `test_sin_prueba_con_menos_de_diez_pares_o_sin_varianza` |
| M9 | Restaurar `SurveyResponseRepository` o un método retirado de `EmpathyRatingRepository` | `test_toda_lectura_analitica_aplica_el_filtro` |
| M10 | `isStaffRole` sin `clinical_reviewer` | el caso de `isStaffRole` en vitest |

Además, antes de cada retirada va la prueba de ausencia de uso, y después, suites completas y build. Los e2e se corren si entra un opcional de interfaz. `python scripts/verify_docs.py` se corre antes y después: el número de avisos no puede subir.

## Migration Plan

- No hay migración de base de datos.
- Hay un commit por grupo de tareas, para que cada uno se pueda revertir solo.
- **Tras el despliegue**: la aplicación arranca, `/api/v1/health` responde y Métricas → Bienestar se pinta igual. El PO puede borrar `LLM_FLAVOR` de las variables de Railway cuando quiera.
- **Marcha atrás**: revertir el commit del grupo afectado.

## Open Questions

- **`VITE_APP_VERSION`** (`Config.tsx:2239`) nunca se define, así que el panel muestra siempre `0.1.0`. ¿Se retira la fila o se le da un valor real, como el commit desplegado? Decide el PO. Hoy también `/api/v1/health` devuelve `0.1.0` fijo.
- **La auditoría del 20 contó cinco funciones muertas en `constants/` y `utils/`; hoy hay cuatro.** `STAFF_ROLES` deja de estar muerta con la decisión 4, y `MAX_GREETING_LENGTH` se queda porque la usa una prueba de diseño.
- **Si la nota de `DECISIONES.md:195` basta** o el PO prefiere no tocar el registro de decisiones.

## Decisiones del PO del 2026-09-26

- `VITE_APP_VERSION`: **valor real**, el hash corto del commit inyectado en el build, para que el panel diga qué versión está desplegada.
- La contraseña de `create_db.py` es **solo de la base local**: basta con retirar el guion.
