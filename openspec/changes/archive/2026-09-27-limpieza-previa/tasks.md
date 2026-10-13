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

- [x] 2.1 Escribir `backend/tests/test_configuracion.py` con los tres casos del spec `configuracion`; comprobar que `test_cada_variable_declarada_se_lee` falla hoy nombrando `LLM_FLAVOR`. **Hecho**: antes del arreglo cae con «propiedad: ['LLM_FLAVOR']» y las demás pasan.
  - El recorrido usa el AST de `app/`, `scripts/` y `alembic/`, sin `config.py`. Cuenta las lecturas (`settings.X` y `getattr`) y las que llegan por una `@property` de `Settings`, hasta el punto fijo. Una cadena no cuenta: `{"LLM_FLAVOR": …}` en el entorno de otro proceso no es una lectura.
  - **Añadida** una cuarta prueba, `test_una_clave_desconocida_en_el_archivo_env_impide_arrancar_nombrandola`, que fija la decisión 1 (nada de `extra="ignore"`). Tiene su escenario en el spec.
  - Comprobado con Context7 y en el entorno: `pydantic-settings` 2.15.0 (el diseño decía 2.13.1) rechaza una clave del archivo con `extra_forbidden` y la nombra en minúsculas; una variable del entorno que no declara, la ignora.
- [x] 2.2 Retirar `LLM_FLAVOR` y su comentario de `Settings`, `is_mabel_gemma4()` de `prompts.py`, su mención en el docstring de `chat_service.py:319`, y las líneas de `LLM_FLAVOR` de `.env.example`. **Hecho**:
  - `config.py` deja en su lugar un comentario de tres líneas: qué se retiró y qué hacer si un `.env` la conserva.
  - `prompts.py` pierde la función y el `from app.core.config import settings  # noqa: F401` de la línea 1, que nadie importaba desde ahí.
  - El docstring de `chat_service.py:298` cambia sin nombrar la función; es una edición de cuatro líneas, lejos del respaldo de las líneas de crisis que toca ⑦.
  - `.env.example` pierde sus dos líneas de `LLM_FLAVOR`.
  - **Además**:
    - la «Opción 2» de `.env.example`, que activaba Gemini de una forma que no cambia el motor, se reescribe para decir que se elige en el panel;
    - el arranque en frío de `.env.example` pasa de «~60-90s» a lo medido;
    - el bloque del seed de `.env.example` avisa que las `ADMIN_*` no van en el archivo;
    - se quita la cadena de `medir_pool_bajo_carga.py:245`.
- [x] 2.3 Suites completas en verde; mutaciones M1 y M2; restaurar y `cmp`. **Hecho**:
  - pytest: 1742 pasan y 3 se saltan (1745 = 1741 + 4). ruff limpio, y los cinco `.py` tocados con formato (ninguno lo tenía roto en HEAD). La aplicación se importa: 73 operaciones en 64 rutas.
  - Mutaciones (`casos-grupo-2.json`), cada una con su mensaje y el archivo restaurado idéntico:
    - M1 hace caer `test_cada_variable_declarada_se_lee`;
    - M2 hace caer `test_la_plantilla_de_entorno_solo_declara_variables_existentes`;
    - M2b (`"extra": "ignore"`) hace caer `test_una_clave_desconocida_en_el_archivo_env_impide_arrancar_nombrandola`.
  - `test_una_variable_retirada_en_el_entorno_no_rompe_el_arranque` no tiene mutación en el diseño: fija un comportamiento de la librería del que depende el despliegue.
- [x] 2.4 Documentación en el mismo commit: `CLAUDE.md:117`, `docs/DEPLOY_RUNBOOK.md:133` y la mención de `:488`, `docs/BACKEND_SERVICES.md:600`, `:604` y `:670`, `docs/TECH_STACK.md` §5.3-5.4 y `:367`, `docs/LOCAL_DEV_SETUP.md:49` y `:63`, `docs/MODEL_TRAINING.md:115`, y una nota en `docs/DECISIONES.md:195`. **Hecho**, con las líneas de hoy:
  - `CLAUDE.md:134`.
  - `DEPLOY_RUNBOOK.md`: la fila pasa a la tabla de variables que no hay que definir, y sale la mención de `:510`.
  - `BACKEND_SERVICES.md:150`, que decía además que el prompt base era el mismo para los dos motores; `:633`; la fila de `:722`; y «404 líneas» de `prompts.py` pasa a 386.
  - `TECH_STACK.md` §5.3-5.4, reescritas; la fila de §10 y el ADR #15.
  - `LOCAL_DEV_SETUP.md`: `LLM_FLAVOR` y la receta de Modal. **Además**, las `ADMIN_*` salen del `.env` de ejemplo, porque con ellas tampoco arranca (`extra_forbidden`, comprobado), y el seed las recibe en la línea de órdenes.
  - `MODEL_TRAINING.md:115`, y su cita de `prompts.py` pasa a `:43-58`.
  - La nota en `DECISIONES.md:195`.
  - `verify_docs.py`: 48, las mismas violaciones que antes.
- [ ] 2.5 **(PO)** Avisar al equipo de que borre `LLM_FLAVOR` de su `.env` local; si quiere, borrarla también de las variables de Railway tras el despliegue
  - Sigue abierta tras archivar el cambio (2026-09-27): vive en `docs/PLAN_DE_MITIGACION_2026-09-24.md` §11.

## 3. Datos del estudio sin accesos sin filtro (Muerto-2)

- [x] 3.1 Escribir `backend/tests/test_datos_de_investigacion.py` (recorrido del AST de `metrics_service.py` y `app/repositories/`, con `study_import_service.py` eximido); comprobar que hoy falla en `SurveyResponseRepository` y en los métodos muertos de `EmpathyRatingRepository`. **Hecho**:
  - Antes del arreglo cae nombrando las cuatro consultas de `SurveyResponseRepository` y `list_by_filters` y `get_by_id` de `EmpathyRatingRepository`.
  - `list_unrated_messages` y `count_unrated_messages` pasan: sí filtran (ver 1.2).
  - **Más estricta que el diseño, sin cambiar su alcance**:
    - Recorre **todo `app/`**, no solo métricas y repositorios, con `study_import_service.py` eximido por nombre (y falla si la exención apunta a un archivo que ya no existe).
    - Comprueba **consulta a consulta**: cada lectura tiene que acabar en un `.where(...)` con el filtro, en la misma sentencia, continuando una consulta filtrada o en una sentencia posterior que usa su variable con el filtro (así pasa `stats()` por `_attach_chain`).
    - Con el criterio por función, quitar el filtro de la pestaña Estudio de `export_csv` pasaba sin fallar, porque sus otras cuatro pestañas filtran. `test_research_eligibility.py` prueba la consulta de elegibles, no que cada lectura la use.
  - El spec `datos-de-investigacion` se ajustó a esto.
  - Control de que el instrumento midió: exige alguna lectura en `metrics_service.py`. Antes del arreglo encuentra 12 funciones que leen, y después 4 (`stats()` y tres de métricas), con 9 consultas. Que las encuentra todas lo prueban M9c, M9d y M9e.
- [x] 3.2 Borrar `app/repositories/survey_response_repository.py`, su import (`metrics_service.py:39`) y `self.survey_repo` (`:316`); retirar `create`, `list_unrated_messages`, `count_unrated_messages`, `list_by_filters` y `get_by_id` de `EmpathyRatingRepository`, conservando `stats()`. **Hecho**:
  - `EmpathyRatingRepository` pasa de 250 a 116 líneas y pierde el import de `IntegrityError`; su docstring de módulo se reescribe en español con lo que queda y por qué.
  - Prueba de ausencia (`git grep -F`, en `backend/` y `frontend/`): ninguna referencia viva; solo las menciones del docstring nuevo.
  - Formato: los dos archivos ya estaban sin formato en HEAD. `formato_de_mis_tramos.py` (en la carpeta del equipo) confirma que lo que añado sale igual al formatear.
- [x] 3.3 Suites completas en verde, incluida `test_research_eligibility.py`; mutación M9; restaurar y `cmp`. **Hecho**:
  - pytest: 1743 pasan y 3 se saltan; `test_research_eligibility.py` y la nueva, 21 pasan. ruff limpio.
  - Mutaciones (`casos-grupo-3.json`), todas con el archivo restaurado idéntico, y cada una nombra la consulta:
    - M9a (restaurar `list_by_filters`) cae;
    - M9c (pestaña Estudio de `export_csv` sin `.where(eligible_survey_filter)`) cae;
    - M9d (`_attach_chain` sin el `.in_(eligible_user_ids)`) cae;
    - M9e (`_sus_scores` sin `eligible_filter`) cae.
  - M9b (restaurar `survey_response_repository.py` entero), a mano porque el archivo no existe: cae nombrando sus cuatro consultas. Se volvió a borrar, y `git status --porcelain` quedó idéntico (`cmp`).
- [x] 3.4 Documentación en el mismo commit: `docs/BACKEND_SERVICES.md:396` y `:629`, `docs/DB_SCHEMA.md:841`, y la descripción de `EmpathyRatingRepository`. **Hecho**, con las líneas de hoy:
  - `BACKEND_SERVICES.md`:
    - el constructor de métricas (`:424`) y su recuento de líneas;
    - la tabla de repositorios: 14 a 13, la fila de empatía reescrita, la de encuestas fuera y una nota con quién lee y escribe `survey_responses`;
    - el párrafo histórico de la cola (`:404`);
    - `INVALID_SCORE`, `ALREADY_RATED` y `RATING_NOT_FOUND` salen de la lista de códigos, porque ya no los emite nada.
  - `DB_SCHEMA.md`: 14 archivos a 13, `survey_responses` sin repositorio, y `EmpathyRatingRepository` con lo que tiene de verdad (describía `list_queue` y `list_rated`, que nunca existieron).
  - `verify_docs.py`: 48, las mismas.

## 4. Scripts huérfanos (Muerto-3)

- [x] 4.1 Borrar los tres scripts y repetir la prueba de ausencia; suites completas en verde. **Hecho**: `git rm` de los tres (284 líneas).
  - Antes del borrado, la única referencia fuera de la historia era el docstring del propio `create_db.py`. Después, solo quedan `docs/FASES_IMPLEMENTACION.md:68` y cambios archivados de `openspec/` (`git grep -F`).
  - pytest: 1743 pasan y 3 se saltan, `test_despliegue.py` incluida. ruff limpio.
- [x] 4.2 Anotar en `docs/FASES_IMPLEMENTACION.md:68` que `create_db.py` se retiró, sin reescribir la historia. **Hecho**: la entrada de la fase 1 se conserva y añade la fecha, el motivo y los dos guiones borrados con él. `verify_docs.py`: 48, las mismas (la nota lleva «Borrado», y el verificador no cuenta como rutas muertas las citas de archivos retirados).
- [x] 4.3 **(PO)** Confirmar que la contraseña local de `create_db.py`, que queda en el historial de git, no se reutiliza en ningún sitio. **Confirmado por el PO el 2026-09-26**: es solo de la base local; basta retirar el guion

## 5. Estadística de la tesis (T-3)

- [x] 5.1 Retirar `_paired_stats` y `_normal_two_tail_p` de `metrics_service.py`. **Hecho**, después de escribir la prueba (5.2), que antes caía solo en `test_no_quedan_estadisticas_muertas`: las otras cinco fijan un comportamiento que ya era correcto.
  - `metrics_service.py` pasa de 1750 a 1719 líneas.
  - En la misma zona se corrigen dos comentarios que el código desmentía: el encabezado «numpy only — no scipy», que usa scipy, y la frase del docstring de `_ci95` que prometía pasar a z con n ≥ 30, cosa que no hace.
  - Mis tramos salen igual al formatear (`formato_de_mis_tramos.py`); el archivo ya estaba sin formato en HEAD.
- [x] 5.2 Escribir `backend/tests/test_estadistica_de_la_tesis.py` con los casos del spec `estadistica-de-la-tesis`: conjunto `sleep`, diferencias normales, muestra pequeña y sin varianza, `_ci95`, el día de Bogotá y la ausencia de las funciones retiradas. Anotar en la prueba las versiones de scipy y numpy de los valores de referencia. **Hecho**, con seis pruebas:
  - **`sleep`**: da `wilcoxon`, Shapiro 0,0333, d_z 1,2846 y p 0,00390625 (con tolerancia de 1e-9).
  - **Rama t**: 12 pares con Shapiro 0,997 y d_z 0,687; el p se compara con `2·t.sf(|t|, n−1)` calculado aparte (0,0364), no con `ttest_rel`.
  - **Muestras sin prueba**: 9 pares, y 12 con diferencias enteras iguales.
  - **IC 95 %**: con t(0,975; 4) = 2,7764 de tabla, y `(None, None)` con menos de 2 valores.
  - **Día de Bogotá**: el reloj se para a las 03:00 UTC del 2026-10-02 y el servidor está en UTC, así que también `date.today()` da el día 2. `_date_range` sin fechas acaba el 2026-10-01.
  - **Funciones retiradas**: ninguna de las dos existe.
  - Versiones, anotadas en la prueba: se calculó con scipy 1.17.1 y numpy 2.4.6 (Python 3.11), y **también con scipy 1.18.1 y numpy 2.5.3 (Python 3.14, el otro Python del CI)**, en el `venv3.14` que ya existía, usado solo para leer. Dan lo mismo: Shapiro solo cambia en la décima cifra decimal y Wilcoxon da exactamente 2/2⁹, porque con ceros o empates y n ≤ 13 scipy ≥ 1.15 hace una permutación exacta (comprobado en su código con Context7).
  - Las once pruebas nuevas de este cambio pasan en 3.14.
  - **Observación**: con scipy 1.18.1, Shapiro sobre diferencias constantes da `NaN` en vez de 1,0. La API lo sirve como `null` (comprobado con FastAPI: 200, sin error), y en ese caso no hay prueba (`zero_variance`). Producción usa Python 3.11.
- [x] 5.3 Suites completas en verde; mutaciones M3 a M8 con `PYTHONDONTWRITEBYTECODE=1 python -B`; restaurar y `cmp`. **Hecho**:
  - pytest: 1749 pasan y 3 se saltan (1752). ruff limpio.
  - Mutaciones (`casos-grupo-5.json`), todas con su mensaje y el archivo restaurado idéntico:
    - M3 (`ddof=0`, d_z 1,3540) y M4 (pre − post, d_z −1,2846) hacen caer las pruebas de `sleep` y de la rama t;
    - M5 (umbral de Shapiro invertido) hace caer las mismas dos;
    - M6 (z = 1,96) hace caer la del IC;
    - M7 (fecha UTC) y **M7b** (`date.today()`, añadida) hacen caer la del día de Bogotá;
    - M8 (mínimo de 2 pares) hace caer la de las muestras sin prueba.
  - Documentación en el mismo commit (`BACKEND_SERVICES.md` §3.3): la comparación pre/post estaba atribuida a `metrics_wellbeing`, y la calcula `metrics_study`. Se describen las dos, se enlazan las pruebas y se actualiza el recuento de líneas.

## 6. Deriva documental (ARQ2-06)

- [x] 6.1 `CLAUDE.md:20` (lo que depende del dominio), `:40` y `docs/LOCAL_DEV_SETUP.md:171` (un comando de lint y formato que funcione hoy), `:70` (`Settings` es el modal global) y `:185` (19 estados, con las dos violaciones conocidas de CAL2-03). **Hecho**, con las líneas de hoy:
  - **`:20`, el dominio**: además de `CORS_ORIGINS` y el DNS, dependen de él `CANONICAL_HOST` (enlace de recuperación), `REDIRECT_HOSTS` y `EMAIL_FROM`, cuyo valor por defecto es el único sitio del código que lo escribe (comprobado con `git grep`). Remite al runbook §3.4 y §3.8.
  - **`:46-47`, el formato**: ESLint como el CI, y prettier solo sobre los archivos tocados. `npx prettier --check .` falla hoy en 24 archivos y el CI no lo corre. El comando de ruff ya lo había corregido `red-de-pruebas-y-ci`; «~50 archivos» sigue siendo cierto (49 en `backend/`). Lo mismo en `LOCAL_DEV_SETUP.md:209`.
  - **`:75`, `Settings`**: 16 rutas más `Settings`, el modal global que abre `StudentLayout`; `/settings` redirige a `/home`.
  - **`:82`, `roles.ts`**: con 6.2.
  - **La fila de la fase 10, WCAG**: 22 pantallas y **20** estados (no 19: ② añadió uno), y dejó de decir «verified»; las dos violaciones de CAL2-03, con sus contrastes según axe (medidos aquí aparte: 3,77:1 y 3,19:1).
- [x] 6.2 `isStaffRole` a partir de `STAFF_ROLES` (`frontend/src/constants/roles.ts:61-63`), con un caso de vitest que recorra `STAFF_ROLES` y un rol que no es de personal; tsc, ESLint y vitest en verde; mutación M10; restaurar y `cmp`. **Hecho**:
  - `return role != null && (STAFF_ROLES as readonly string[]).includes(role)`.
  - `src/constants/__pruebas__/roles.test.ts` tiene cuatro casos:
    - cada rol de `STAFF_ROLES` es de personal;
    - `student`, `system`, `administrador`, `ADMIN`, `''`, `null` y `undefined` no lo son;
    - un rol añadido a la lista queda reconocido sin tocar nada más: la propiedad «fuente única», que antes del cambio fallaba;
    - la lista coincide con `_STAFF_ROLES` del backend, leyendo `users_service.py` con `?raw`, como `tokens-de-color.test.ts`.
  - vitest: 491 (487 + 4). tsc limpio. ESLint en 20 avisos, los mismos 20 que en la línea base (comparados línea a línea). prettier bien en los dos archivos. Build bien.
  - Mutaciones (`casos-grupo-6.json`, vitest), las tres con el archivo restaurado idéntico:
    - M10 (`role === 'admin'`) hace caer «reconoce como personal…» con «clinical_reviewer: expected false to be true»;
    - M10b (el literal repetido) hace caer «sale de la lista»;
    - M10c (`STAFF_ROLES` sin `clinical_reviewer`) hace caer «coincide con `_STAFF_ROLES` del backend».
  - No es interfaz: la skill `frontend-design` no aplica, y no hacen falta e2e.
- [x] 6.3 `docs/BACKEND_SERVICES.md`: la regla de capas real (`:12`, `:16`, `:18`), `_hash16` (`:433`, `:458`), `AsrService` (`:818`), la sección de `config.py` (`:659` en adelante) y la fecha de cabecera. **Hecho**:
  - **§1**: la regla que se sostiene, según el punto 2 de A-2: repositorio para escribir y para toda lectura con regla de privacidad. Además, dónde no se cumple, medido: 84 `select(` en servicios (42 en métricas, 21 en usuarios), 7 en routers, la importación que escribe con el modelo y el filtro de elegibilidad a mano. El repositorio «nunca commitea» pasa a los 4 `commit()` que lo incumplen, y «voice subprocess» sale.
  - **`_hash16`**: sale de los helpers de reportes y eventos, y la línea de `export_csv` dice qué espacio de seudónimos usa cada pestaña (comprobado en el código).
  - **`AsrService`**: tachado en «Drift / pendientes».
  - **§7 `config.py`**:
    - 143 líneas;
    - qué rechaza el archivo `.env` y qué ignora el entorno;
    - las siete variables que faltaban (`EXPORT_PSEUDONYM_KEY`, `CANONICAL_HOST`, `REDIRECT_HOSTS` y las cuatro del correo) y las tres propiedades.
  - **Cabecera**: dice qué se revisó el 2026-09-26, sin afirmar que todo el documento esté al día.
  - **Complemento, en un commit aparte**: la tabla gemela de `TECH_STACK.md` §10, que el ajuste del diseño asignaba a este grupo y se había quedado fuera. Cambian:
    - la fecha de la fuente;
    - qué rechaza el `.env`;
    - `LLM_PROVIDER` como solo respaldo;
    - las filas de `EXPORT_PSEUDONYM_KEY`, `CANONICAL_HOST` y `REDIRECT_HOSTS`;
    - las dos citas `config.py:73-83`, que ya apuntaban mal, pasan a `:129-139`.

    `verify_docs.py` sigue en 48, las mismas.
- [x] 6.4 `docs/FRONTEND_COMPONENTS.md`: `:3` (fecha), `:11` (React 19, Router 7), `:16` (regla de idioma vigente) y `:1289` (SSE por `fetch`, fuera del interceptor). **Hecho**:
  - `:3`: la cabecera dice cuándo fue la última revisión de conjunto y cuándo la última sección.
  - `:11`: React 19, Vite 7, Router 7 y Zustand 5, según `package.json`.
  - `:17`: la regla de idioma del PO del 2026-09-22, con ejemplos que existen en el código.
  - El diagrama (`:1370`): el SSE va por `fetch` en `chatStore`, fuera de axios, y comparte `atenderErrorDeSesion`.
  - La sección de `roles.ts` recoge 6.2.
- [x] 6.5 `docs/FASES_IMPLEMENTACION.md:268-270` y `README.md:28` (pruebas y CI existen); `docs/TESTING_STRATEGY.md:306-307` y `:198`; `docs/ADMIN_PANEL.md` §13 (`:1213`, `:1228`, `:1262`). **Hecho**:
  - **`FASES_IMPLEMENTACION.md`**: pruebas ✅, CI ✅ y WCAG 🟡, con remisión al recuento vigente. En la misma tabla, `vite.config.ts` pasa a `.js`. El párrafo del riesgo se fecha, y se anota que esas pruebas ya existen.
  - **`README.md:28`**: el CI y sus tres jobs; los e2e, en local; Railway despliega cada push a `master`. **Además**, `README.md:12`: PostgreSQL 18.6 en producción, no «16 dev/prod».
  - **`TESTING_STRATEGY.md`**:
    - `:324-325`: pytest, vitest y compañía sí están; falta `pytest-cov`;
    - `:220`: las e2e del panel sí escriben en la bitácora (`view_user` y `view_student_identity` en cada ficha, comprobado en `users_service.py:375`);
    - la tabla de `:215`: 20 estados.
  - **`ADMIN_PANEL.md` §13**:
    - la cabecera;
    - §13.2: los 20 estados enumerados;
    - §13.4 y §13.5: `--ink-400` a 3,87:1;
    - §13.5: CAL2-03, con sus dos causas en el código y su arreglo;
    - §13.6: 28 pruebas y 20 estados;
    - §13.8: la conclusión ya no dice «sin ninguna violación», y el total pasa a 52 pruebas.
  - **No tocado**: el comentario «Nada de esto escribe en la base» de `frontend/e2e/panel-estados.spec.ts:17`, que dice lo mismo que se corrigió en `TESTING_STRATEGY.md`. No es documentación de `docs/`, y tocar una e2e no lo pide el diseño.
- [x] 6.6 `python scripts/verify_docs.py` antes y después: el número de avisos no sube. **Hecho**: 48 antes (`verify-docs-antes.log`) y 48 después, con **las mismas** violaciones, comparadas una a una. Una cita nueva de `tests/test_capas.py`, que aún no existe, subió el recuento a 49 hasta que se escribió como pendiente, que es lo que es.

## 7. Opcionales P2 (solo si caben en la ventana B)

- [x] 7.1 MUE2-03: retirar el modo compacto de `Composer`, `TrendIcon` y la prop `trend` de `MetricCard`, la variante `verification` de `ConfirmModal`, y `components/settings/primitives/Card.tsx` con su import en `Settings.tsx:23`; tsc, vitest y e2e en verde. **Hecho el 2026-09-27**, sobre `c115b9a` (el árbol de `cfec8e7`):
  - **Prueba de ausencia antes de tocar nada** (`git grep`):
    - `Composer` tiene dos llamadores, `Home.tsx:480` y `Chat.tsx:1190`, y ninguno pasa `compact`;
    - `MetricCard` tiene 17 usos, en `Dashboard`, `Metrics` y `Reports`, y ninguno pasa `trend`;
    - los tres llamadores de `ConfirmModal` (`UserMenu`, `Chat` y `Voice`) no pasan `variant` ni `verificationText`, y su prueba no cubre la variante;
    - `Card` solo aparecía en su import de `Settings.tsx:23`. ESLint no lo señalaba porque `varsIgnorePattern: '^[A-Z_]'` exime los nombres con mayúscula (MUE2-04).
  - **Retirado**: 256 líneas quitadas y 6 añadidas en cinco archivos.
    - `Composer.tsx`: la prop y la rama compacta entera (104 líneas).
    - `MetricCard.tsx`: la prop `trend` y `TrendIcon` (52 líneas).
    - `ConfirmModal.tsx`: la variante con su estado y su campo. El botón de confirmar ya no puede estar deshabilitado, y sus dos clics siguen sin pasar el evento a quien llama.
    - `Card.tsx` entero.
  - **Después**, la misma búsqueda no encuentra nada. En `HEAD` encuentra 4, 6, 7 y 1: el instrumento mide.
  - tsc limpio. vitest: 538, las mismas. ESLint: 20 avisos, los mismos 20, comparados uno a uno. prettier bien en los cuatro archivos. Build bien: carga inicial de 573,7 KiB (168,8 con gzip).
  - e2e: las 138 pasan (6,8 min), con el backend conectado al modelo falso.
  - **Documentación**, en `FRONTEND_COMPONENTS.md`:
    - `Composer`, `MetricCard`, `Card.tsx` y `ConfirmModal`;
    - la frase de `MetricCard` decía además que con `onClick` la tarjeta era un `<button>`, y el botón es solo su título: se corrige en la misma frase;
    - la fila de MUE2-03 del plan de mitigación.

    `verify_docs.py`: 48, las mismas.
  - Sin mutación: es código muerto. La evidencia es la búsqueda más las suites.
- [x] 7.2 MUE2-05: retirar `update_system_config` de `AuditLogs.tsx` (`:27`, `:118`, `:181`, `:742`) y de `audit_service.py:34`, con la documentación (`BACKEND_SERVICES.md:68` y `:365`, `ADMIN_PANEL.md:761`, `:767` y `:1101`); vitest y e2e de la Bitácora. **Hecho el 2026-09-27**:
  - **Dato de producción**, del orquestador con el usuario de solo lectura ese día: 0 filas de `audit_logs` con esa acción, como el 2026-09-24. Retirarla no deja filas sin rótulo.
  - **Prueba primero**. `backend/tests/test_vocabulario_de_la_bitacora.py` lee el AST de `app/` y `scripts/`, y exige que cada acción de `ALLOWED_ACTIONS` llegue como `action=` a `audit_log_action`. Cuenta tres vías: una cadena, una rama de un `if` en línea, o un nombre asignado así. Si el valor es un parámetro, la función es un ayudante y cuentan sus llamadores (los consentimientos). Una lectura (`filter_by(action=…)`, `AuditLog.action == …`) no cuenta.
    - Antes del arreglo caía con «que nada escribe: ['update_system_config']».
    - Con el mismo detector, ninguna acción se escribe fuera del vocabulario.
  - **La de vitest**, `pages/admin/__pruebas__/filtro-de-acciones-de-la-bitacora.test.tsx`: pinta la Bitácora y exige que cada opción del filtro «Acción» esté en `ALLOWED_ACTIONS`, leído de `audit_service.py` con `?raw` como `roles.test.ts`. No podía caer antes del arreglo, porque el filtro y el vocabulario coincidían y el defecto estaba en el vocabulario. Se valida por mutación. Juntas, las dos dicen que ninguna opción del filtro sale siempre vacía.
  - **Arreglo**: fuera de `ALLOWED_ACTIONS`, y de `AuditLogs.tsx` en sus cuatro sitios (tipo, rótulo, color y opción). Después, `git grep` no la encuentra en `backend/` ni en `frontend/`.
  - pytest: 2278 pasan y 3 se saltan, más 15 fallos esperados (2281 = 2280 + 1). vitest: 539 (538 + 1). ruff limpio y los dos `.py` con formato; tsc limpio; ESLint en los mismos 20 avisos; prettier bien; build bien.
  - e2e: las 138 pasan, con el backend conectado al modelo falso. La Bitácora la recorren `panel-accesibilidad` y `panel-estados`.
  - **Mutaciones** (`grupo-7/casos-7.2.json` y `salida-7.2.log`), las seis con su mensaje y el archivo restaurado idéntico:
    - M-7.2a devuelve la acción al vocabulario;
    - M-7.2b-lectura la devuelve junto con una lectura suya, `filter_by(action="update_system_config")`, que no la salva;
    - M-7.2c-filtro la devuelve al filtro y cae la de vitest;
    - DV1 a DV3 quitan al detector sus tres vías (el `if` en línea, el nombre asignado y el ayudante), y cae nombrando `login`, las dos del rol clínico y `consent_revoked`.
  - **Documentación**:
    - `BACKEND_SERVICES.md` §2.3: 30 acciones, no 29, con `profile_updated` y `study_import`, que faltaban en la lista. La nota que decía que el CHECK de Postgres valida la acción pasa a decir la verdad: el CHECK es sobre `actor_role`, y lo que vigila el vocabulario son las dos pruebas. También §3.1 y la cabecera.
    - `ADMIN_PANEL.md` §10.2, §10.3 y §12.2, y la cabecera. §10.3 anota además un **defecto conocido** que midió el detector: `delete_user`, `password_changed`, `profile_updated` y `session_rated` se escriben, pero no están en el filtro ni en `ACTION_LABELS`.
    - El plan de mitigación, y los recuentos de `CLAUDE.md` y `TESTING_STRATEGY.md` §4.5.

    `verify_docs.py`: 48, las mismas.
- [x] 7.3 MUE2-07:
  - retirar `@keyframes bar-pulse` (`index.css:698`), `ROJO_OSCURO` (`email_templates.py:30`), `public/vite.svg`, `src/assets/react.svg` y la regla PWA de `vite.config.js:80-88`;
  - retirar `formatReportReason`, `formatEventTypeCompact`, `formatRoleCompact` y `severityShort`, con sus menciones en `FRONTEND_COMPONENTS.md` y `ADMIN_PANEL.md`;
  - declarar `numpy` en `backend/requirements.txt`, compatible con la 2.4.2 instalada;
  - build, suites y e2e en verde
  - **Hecho el 2026-09-27.** Lo empezó el implementador del grupo 7, que se atascó antes de las e2e. Lo cerró el orquestador sobre `release/testing`:
    - **Ausencia**: `git grep` no encuentra `ROJO_OSCURO`, `bar-pulse`, `vite.svg`, `react.svg`, `formatReportReason`, `formatEventTypeCompact`, `formatRoleCompact` ni `severityShort` en `backend/app`, `backend/scripts`, `frontend/src`, `frontend/index.html`, `frontend/public` ni `frontend/e2e`.
      - `EVENT_TYPE_LABEL_COMPACT` y `ROLE_LABEL_COMPACT` se quedan: los usan directamente `AdminHeader`, `AdminSidebar`, el Resumen y Métricas. Solo sobraban sus funciones envoltorio.
      - La API no tiene ninguna ruta `/tts`, `/asr` ni `/voice`, así que la regla PWA de audio no protegía nada.
    - **`numpy`**: `numpy>=2.0,<3` en `requirements.txt`, con su motivo (`metrics_service.py` lo importa directamente). En los dos bloqueos solo cambia la anotación de origen (`-r requirements.txt`); las versiones siguen siendo 2.4.6 para Python < 3.12 y 2.5.3 para ≥ 3.12. `test_dependencias_fijadas.py` pasa.
    - **Suites**: pytest 2281 y 15 fallos esperados, con PostgreSQL; ruff limpio; vitest 539; tsc limpio; ESLint en 19 avisos (uno menos); build bien.
      - `vite.config.js` y `email_templates.py` ya estaban sin formato antes del cambio (C-5), y el cambio solo borra líneas: no se formatean enteros.
    - `verify_docs.py`: 48, las mismas. Sin mutación: es código muerto, y la evidencia es la búsqueda más las suites.
    - e2e: las 138, con todo el grupo y la revisión (ver la 7.5).
- [x] 7.4 **(PO)** Decidir si la fila «Versión de la app» (`Config.tsx:2239`, `VITE_APP_VERSION`) se retira o recibe un valor real. **Decidido el 2026-09-26**: recibe el hash corto del commit en el build
  - **Implementado el 2026-09-27** por el orquestador (la decisión estaba marcada, pero nada la hacía: el panel enseñaba siempre «0.1.0»).
    - `frontend/src/utils/versionDeLaApp.ts`: el hash corto (7 caracteres) si llega un SHA; «compilación local» si no llega nada (en español desde la 7.5); el valor tal cual en otro caso. Configuración lo usa en la fila de siempre, sin cambiar la interfaz.
    - El `Dockerfile` declara `ARG RAILWAY_GIT_COMMIT_SHA` en la etapa del frontend y construye con `VITE_APP_VERSION` = sus 7 primeros caracteres. Railway solo pasa sus variables a un build con Dockerfile si la etapa las declara con `ARG` (docs.railway.com/guides/dockerfiles, consultado ese día).
    - **Prueba primero**:
      - `frontend/src/utils/__pruebas__/version-de-la-app.test.ts` (6 casos): caía porque el módulo no existía;
      - `backend/tests/test_despliegue.py::test_el_build_del_frontend_recibe_el_hash_del_commit`: caía con «no declara ARG RAILWAY_GIT_COMMIT_SHA».
    - **Comprobado a mano**: la línea del Dockerfile en `sh` da `d0beb8f` con el SHA y queda vacía sin él. Un build con `VITE_APP_VERSION=d0beb8f` lo mete en el trozo `panel-Config-*.js`, y ya no aparece «0.1.0».
    - **Mutaciones** (`grupo-7/casos-7.4.json`), 4 de 4, que caen y quedan restauradas idénticas: vuelve «0.1.0» en el ayudante; Configuración sin el ayudante; sin `ARG`; y el build sin la versión.
    - **Documentación**: `DEPLOY_RUNBOOK.md` §3.7 (el hash sirve para confirmar qué versión corre), `TECH_STACK.md` (etapa 1), `ADMIN_PANEL.md` (sección 05) y la fila MUE2-07 del plan.
    - pytest 2282 y 15 fallos esperados; vitest 545 (con la 7.5, 2283 y 546).
- [x] 7.5 Revisión del grupo 7 por un agente aparte, sin editar nada (2026-09-27)
  - Sin gravedad alta: lo que se da por muerto está muerto, en los bloqueos solo cambian anotaciones, y la línea del Dockerfile es correcta en sh, dash y bash.
  - **Aplicado en el mismo cambio**:
    - la prueba del Dockerfile exige el `ARG` antes del build y la variable pegada a npm, sin `;` ni `&&` (hallazgo 3);
    - Configuración se prueba pintándola con `vi.stubEnv` (`version-en-configuracion.test.tsx`), en vez de buscar texto en el código (hallazgo 4);
    - la prueba inversa `test_nada_escribe_una_accion_fuera_del_vocabulario`, y el detector ya no entra en funciones anidadas (hallazgo 10);
    - textos del panel en español: «compilación local» y «Hash del commit, puesto al compilar» (hallazgo 12);
    - documentación: los grupos en la bitácora y la API (hallazgo 1), la frase de la 7.4 en `TESTING_STRATEGY.md` (2), el runbook sobre `RAILWAY_GIT_COMMIT_SHA` y el coste de fijar el hash en el build (5 y 6), qué valida de verdad la acción (8), lo retirado que seguía citado (9), y detalles: el Dockerfile tiene 84 líneas, la fila en §9 de `ADMIN_PANEL.md` y `versionDeLaApp.ts` en el catálogo;
    - dos requisitos añadidos a los specs de este cambio: `bitacora-de-auditoria` y `despliegue`.
  - **Mutaciones de la revisión**, que caen todas y quedan restauradas idénticas: R-3a a R-3c, en `test_despliegue`; R-4a y R-4b, en la prueba de render; y R-10, en la inversa.
  - **Suites con todo el grupo y la revisión**:
    - pytest 2283 y 15 fallos esperados, con PostgreSQL; ruff limpio; vitest 546; tsc limpio; ESLint en 19 avisos; prettier bien en lo tocado; build bien; `verify_docs.py`, 48.
    - **e2e: 138 de 138** (6,9 min), con el backend conectado al modelo falso y sin ningún 5xx.
    - En una corrida anterior había caído `anillo-de-foco.spec.ts:41` («Inicio»). Es inestable y ya existía: cayó 1 de 5 repeticiones con el grupo y 1 de 5 sin él, sobre `release/testing`.
  - **Pasa a `docs/PLAN_DE_MITIGACION_2026-09-24.md` §11**:
    - la asignación de grupo desde la ficha escribe `change_config` y no `update_cohort` (hallazgo 1; cambiar el código es decisión del PO);
    - los catálogos de acciones de `ADMIN_PANEL.md` §10.2 y §12.2, incompletos (hallazgo 7, con #46);
    - otras versiones inventadas: «ADMIN · V1.0» en la barra del panel y «0.1.0» en `/api/v1/health` (hallazgo 13);
    - la e2e inestable `anillo-de-foco.spec.ts:41`, «Inicio», que cae una de cada cinco veces también sin el grupo 7.

## 8. Cierre

- [x] 8.1 Suites completas: pytest, vitest, tsc, ESLint, build y e2e si entró algún opcional de interfaz. **Hecho** sobre la punta de la rama (`6e89305`):
  - pytest: 1749 pasan y 3 se saltan, en Python 3.11 y también en 3.14 (el `venv3.14` que ya existía, solo lectura). ruff limpio. La aplicación se importa (73 operaciones en 64 rutas).
  - vitest: 491. tsc limpio. ESLint en 20 avisos, los mismos. Build bien, carga inicial de 575,5 KiB.
  - e2e no, porque no entró ningún opcional (grupo 7). El único cambio de frontend, `roles.ts`, es lógica sin interfaz y lo cubre vitest.
- [x] 8.2 Actualizar los recuentos de `docs/TESTING_STRATEGY.md` y el estado de los hallazgos en `docs/PLAN_DE_MITIGACION_2026-09-24.md`. **Hecho**:
  - `TESTING_STRATEGY.md` §4.5 recoge el recuento integrado de ③ a ⑥, que faltaba (1741 de pytest: el documento terminaba en los 768 de la rama de ⑥), y el de este cambio: 1752 de pytest, 491 de vitest y 138 e2e.
  - `CLAUDE.md`: 1752 y 491.
  - `PLAN_DE_MITIGACION_2026-09-24.md`: Muerto-1, Muerto-2, Muerto-3, T-3 y ARQ2-06 quedan como implementados en `limpieza-previa`.
  - `verify_docs.py`: 48, las mismas (`verify-docs-despues.log`).
  - Los recuentos son los de esta rama sobre `796df15`. Al integrarla después de ⑦ hay que sumarle las pruebas de ⑦.
- [x] 8.3 Revisión de código de alto esfuerzo sobre lo preparado y resolución de sus hallazgos. **Hecho el 2026-09-26** por un equipo aparte (workflow `validar-cambio`, run `wf_bb8a8725-b0f`: corrección y alcance, pruebas y mutaciones, convenciones y OpenSpec, con un verificador escéptico por dimensión): 11 hallazgos confirmados, resueltos en `f5d07c5`-`da6c2d4` (la guarda de elegibilidad exige ahora el filtro sin condición y como término conjuntivo; el umbral de Shapiro, fijado; la documentación, corregida); 8 refutados
- [x] 8.4 Un commit por grupo en `release/testing`, para que cada uno se pueda revertir solo, y push. **Hecho el 2026-09-26**: los 13 commits de la rama (uno por grupo y uno por corrección de grupo) entran con un merge sin aplanar, así que cada uno se puede revertir por separado
- [ ] 8.5 **(PO)** Pedir el merge a `master` cuando quiera; tras el despliegue, comprobar que la aplicación arranca, que `/api/v1/health` responde y que Métricas → Bienestar se pinta igual. Desde el grupo 7, también que Configuración → Estado del sistema enseña en «Versión de la app» el hash corto del commit desplegado
  - **Grupo 7 desplegado el 2026-09-27**: merge `40f3087` en `master`, activo en Railway, arranque sin errores, `/api/v1/health` en 200 y `www` redirigiendo.
    - El trozo de Configuración que sirve producción (`panel-Config-SCmkzUpK.js`) lleva `40f3087`, el hash del commit desplegado, y ya no «0.1.0»: Railway pasó `RAILWAY_GIT_COMMIT_SHA` al build.
    - De paso, el registro del arranque confirma el arreglo del seed: «la cuenta ya existe y su contraseña no se toca».
  - Falta lo del PO: mirar Métricas → Bienestar. Sigue abierta tras archivar el cambio (2026-09-27): vive en `docs/PLAN_DE_MITIGACION_2026-09-24.md` §11.
  - El merge lo pidió el PO la noche del 2026-09-26: `c25ce57`, activo en Railway. La aplicación arrancó sin errores, sin ninguna queja de `llm_flavor`. `/api/v1/health` responde 200 y `www` sigue redirigiendo.
  - Falta que el PO mire Métricas → Bienestar con su cuenta de administrador.

## 9. Correcciones de la validación (hallazgos de 8.3)

La validación del 2026-09-26 confirmó 11 hallazgos y refutó 8 (`.../equipo/limpieza-previa/validacion-resultado.json`). Cada corrección va en un commit nuevo del grupo al que pertenece, sin enmendar los anteriores. 8.3 sigue sin marcar: la revisión es de otro equipo.

- [x] 9.1 **D2** (grupo 2): la historia del prompt coincide con git.
  - El 2026-05-25 (`4180838`) el prompt se **unificó**: los dos motores recibían el del fine-tune, también Gemini, que sirvió producción hasta el 2026-09-20. `provider_name` solo decidía el camino del contexto y el sufijo del modo voz.
  - El prompt propio del motor genérico llegó el 2026-09-19 (`5210d0e`). Comprobado con `git show 5210d0e^:backend/app/services/llm/prompts.py`: `build_system_prompt` no recibía el motor y devolvía siempre `MABEL_GEMMA4_SYSTEM_PROMPT`.
  - Corregido en `TECH_STACK.md` §5.3, en el ADR #15 y en la nota de D-18 de `DECISIONES.md`. P7, que el validador refutó, también pedía la nota de D-18; se alinea igual, para que los tres sitios digan lo mismo.
- [x] 9.2 **C1, P1 y P2** (grupo 3): la guarda de elegibilidad sigue el flujo y la columna. `test_datos_de_investigacion.py` exige el filtro sin condición, como término conjuntivo y sobre la columna de la persona (reglas en su docstring y en «Correcciones tras la validación» del diseño).
  - **Antes**, se escapaban: el filtro solo en el `else` o solo en la rama con grupo (M-B1 a M-B4, V-P1-sangria), la consulta ejecutada antes de filtrarla (V-P1-orden), el filtro de otra tabla por la variable o por la columna (V-P2-variable, V-P2-columna) y el filtro bajo `|` (V-P2-or).
  - **Formas sintéticas**: 21 que no filtran y 8 que sí. El detector de HEAD daba por filtradas 17 de las 21 (`detector-viejo-contra-formas.log`); el nuevo rechaza las 21 y acepta las 8.
  - **Mutaciones** (`casos-correcciones-3.json`, `salida-correcciones-3.log`), todas con su mensaje y el archivo restaurado idéntico:
    - M-B1 a M-B4, V-P1-sangria, V-P1-orden, V-P2-variable, V-P2-columna, V-P2-or, V-P2-not y V-P2-sin-uniones hacen caer la guarda, nombrando la consulta;
    - DT1 a DT8 invierten cada regla del detector, y cada una deja pasar su forma sintética.
  - **Repetidas con la guarda nueva**: M9a, M9c, M9d y M9e caen (`salida-grupo-3-repetido.log`), y M9b, a mano, cae nombrando las cuatro consultas del repositorio, con `git status` idéntico al restaurar.
  - pytest: 1778 pasan y 3 se saltan (+29). ruff limpio, y el archivo con formato.
  - Documentación: el spec `datos-de-investigacion` (requisito, detector y guarda invertida), `BACKEND_SERVICES.md` §5 y la fila de Muerto-2 del plan.
- [x] 9.3 **D4** (grupo 3): `ADMIN_PANEL.md` §7 decía que `empathy_rating_repository.py` se conservó «íntegro». Ahora dice que salieron los cinco métodos de la cola el 2026-09-26, recuperables del historial. Además, la ruta de reactivación avisa de que la guarda rechazaría `list_by_filters` y `get_by_id` tal como estaban.
- [x] 9.4 **P4** (grupo 5): el umbral 0,05 de Shapiro-Wilk queda fijado. `test_el_umbral_de_shapiro_es_0_05` sustituye Shapiro en `metrics_service` por uno que devuelve el p que se le pide, y el resto de `scipy.stats` es el de verdad.
  - Con p = 0,05 tiene que salir `paired_t`, y con p = 0,0499, `wilcoxon`.
  - **Mutaciones** (`casos-correcciones-5.json`), cada una restaurada idéntica:
    - V-P4-0.5, V-P4-0.1 y M5b (`<= 0.05`) hacen caer el caso `p=0.05`;
    - M5c (`< 0.049`) hace caer el caso `p=0.0499`.
  - **Además (C3 y D3)**: `test_no_quedan_estadisticas_muertas` no tenía mutación. Ahora la tienen M11a y M11b (vuelven `_paired_stats` y `_normal_two_tail_p`), y la prueba lleva mensajes que las nombran.
  - **Repetidas con el archivo nuevo**: M3 a M8 y M7b caen (`salida-grupo-5-repetido.log`); M5 tumba ahora también los dos casos del umbral.
  - pytest: 1780 pasan y 3 se saltan. En Python 3.14 (scipy 1.18.1) pasan las 42 de las tres pruebas nuevas del cambio.
- [x] 9.5 **C4 y D5** (grupo 6): la regla de capas de §1 contaba bien cuatro `commit()` en repositorios, pero remitía a §5 y §10, que decían que también commitea `update_password`, y §9 añadía `mark_used`. Los dos solo hacen `flush()` desde el 2026-05-24 (comprobado en `user_repository.py:35-44` y `password_reset_repository.py:30-39`).
  - §1, §5 (las filas de `user_repository` y `password_reset_repository`), §9 y §10.4 nombran ya los mismos cuatro: `PreferenceRepository.create` y `.update`, `PasswordResetRepository.create` y `UserRepository.delete`.
  - §5 dice además quién escribe el audit y confirma: el router (`auth_router.change_password` y `auth_router.reset_password`), no el servicio (comprobado en el código).
- [x] 9.6 **C3, P5 y D3, la parte de vitest** (grupo 6): el caso «no toma por personal al estudiante, al sistema ni a lo desconocido» de `roles.test.ts` no caía con ninguna mutación. Ahora caen dos (`casos-correcciones-6.json`), las dos restauradas idénticas:
  - M10d (`return role != null`), con «student: expected true to be false»;
  - M10e (`includes(role.toLowerCase())`), con «ADMIN: expected true to be false».
- [x] 9.7 **C3, P5 y D3, el recuento** (cierre): `TESTING_STRATEGY.md` §4.5 decía «cada una se validó por mutación» de las pruebas nuevas, y no lo cumplían tres. Ahora dice cuáles caen y con qué, y nombra el control que no tiene mutación.
  - Con 9.4 y 9.6 caen dos de las tres. La tercera, `test_una_variable_retirada_en_el_entorno_no_rompe_el_arranque`, queda como control sin mutación posible: fija que pydantic-settings ignora en el entorno una variable que `Settings` no declara, y ningún cambio del código de la aplicación lo rompe.
  - Lo mismo se hizo con las 29 formas sintéticas de 9.2: DT1 a DT8 tumbaban 14 de las 21 que no filtran, y ninguna de las 8 que sí.
  - Se añadieron DT9 a DT13, para las 7 restantes, y DA1 a DA8, una por forma que filtra (`casos-detector-completo.json`, `salida-detector-completo.log`). Las 15 caen y quedan restauradas idénticas.
  - Resultado: de las 46 pruebas nuevas del cambio (42 de backend, contando cada forma, y 4 de vitest), 45 caen con alguna mutación.
  - Recuentos: pytest 1783 (1780 pasan y 3 se saltan) en Python 3.11 y en 3.14, y vitest 491, en `CLAUDE.md` y en `TESTING_STRATEGY.md`. ruff limpio. El frontend no cambió en esta ronda (tsc, ESLint y build, como en 8.1).
  - `verify_docs.py`: 48, las mismas.
