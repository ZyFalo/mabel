# Plan de mitigación: complejidad de cada hallazgo (2026-09-24)

> **Para**: el PO y el agente de arquitectura.
> **De**: la sesión de desarrollo.
> **Fuentes**: `AUDITORIA_CODIGO_2026-09-20.md` (ronda 1) y `AUDITORIA_CODIGO_2026-09-24.md` (ronda 2), ambas sobre el código desplegado (`ce56fbc`).
> **Contexto**: el estudio corre con Mabel-Gemma4 (confirmado por el PO el 24) y los 30 estudiantes entran hacia el **8 de octubre**.

---

## 0. Cómo leerlo

- **Horas**: mi trabajo, con la validación completa incluida: una prueba que fija el comportamiento antes de tocarlo, el arreglo, las suites, la mutación del arreglo, la revisión de código y la documentación. No incluye lo que tarden las decisiones del PO ni los despliegues.
- **Coste fijo por tanda**: 1-1,5 h más (revisión de código, suites completas con e2e, despliegue y comprobación en producción). Con unas 20 tandas, **20-30 h** que no están en las tablas.
- **Riesgo**: el de romper algo al arreglarlo, no la gravedad del hallazgo.
- **Prioridad**:
  - **P0**: imprescindible antes del estudio (seguridad del estudiante, privacidad D-29, validez de los datos, capacidad con carga real).
  - **P1**: muy recomendable antes del estudio.
  - **P2**: antes si sobra tiempo; si no, después.
  - **P3**: después de la recogida de datos.
- **Ventana**: **A**, hasta el 1 de octubre, con cambios de comportamiento permitidos; **B**, del 1 al 8, en congelación (solo pruebas, documentación, arreglos pequeños y QA); **C**, después de la recogida de datos.
- **Verificación**: ✓ lo comprobé yo en el código o en producción el 24; ◐ en parte; sin marca, lo tomo del informe y lo verifico al empezar su tanda.

---

## 1. Resumen

| Prioridad | Hallazgos | Horas | Ventana |
|---|---|---|---|
| **P0** | 10 | 27,5–47 | A |
| **P1** | 20 | 37–59 | A, y en B lo que sea solo pruebas o documentación |
| **P2** | 22 | 45–68 | A-B si sobra tiempo; si no, C |
| **P3** | 25 | 142–228 | C |
| Fuera de los informes | 3 | 4,5–8 | A |
| **Total** | **80** | **256–410**, más 20-30 de coste fijo | |

- **No cabe todo antes del estudio.** Mitigarlo todo a fondo, validado, son unas **276-440 h**.
- **Antes del 1 de octubre cabe el P0 entero** (32–55 h con lo que está fuera de los informes, más su coste fijo) **y una parte del P1**. Del P1, lo que es solo pruebas o documentación (T-3, deriva documental) cabe también en la ventana B.
- **El P3 es el ciclo estructural**: contratos, capas, archivos dios, Postgres y e2e en el CI. Va después de la recogida de datos porque toca el camino principal del chat y la forma en que se escriben los datos de la tesis mientras se recogen.

---

## 2. Lo que hace difícil validar, y cómo lo compenso

1. **No veo el CI**: el repositorio es privado y no hay `gh`. Reproduzco cada job en una copia limpia sin `.env`, y el verde en Actions lo confirma el PO.
2. **Los dobles de prueba no ejecutan SQL propio de Postgres** (`jsonb ||`, `UPDATE` condicional). ARQ2-02 y el cron L2 necesitan un guion contra Postgres local hasta que exista Q-3.
3. **Los e2e solo corren en esta máquina** y dependen de sus datos (CAL2-04). Sirven de red para estos arreglos, pero nadie más puede reproducirlos todavía.
4. **Hay cosas que solo se validan contra el modelo real o en producción**: la identidad en el fine-tune (banco de prompts contra Modal, que cuesta GPU), los arranques en frío (una espera real) y el agotamiento del pool (medición con carga en local).
5. **Producción es de solo lectura para mí**: toda corrección de datos (T-1b, las líneas del SOS) va en un SQL de un solo bloque con ensayo que ejecuta el PO.

---

## 3. P0 · Imprescindible antes del estudio

10 hallazgos · 27,5–47 h.

| ID | Qué falla | Qué hay que hacer | Horas | Riesgo | Cómo se valida | Decisión o dependencia |
|---|---|---|---|---|---|---|
| **R2-2** ✓ | El job de backend del CI no puede pasar desde el 15 de septiembre: las variables solo están en el paso «La aplicación arranca». | `env:` a nivel de job; `ruff check app tests scripts`; `eslint . --max-warnings=20`. | 1–2 | Bajo | Reproducir el job en una copia limpia sin `.env` (22 errores de recolección → 0) y que el PO confirme el verde en Actions: yo no puedo verlo. | — |
| **R2-3** ◐ | Las puertas de identidad (`_reveals_identity`, `list_events`, PATCH) y de consentimiento (`require_consent`, `get_consent_status`, `revoke`, `_scope_allows_retention`) se pueden invertir sin que falle nada. | 8-10 pruebas con los dobles de `support.py`. | 3–5 | Nulo (solo pruebas) | Las 8 mutaciones del informe mueren una a una. | — |
| **R2-1** ✓ | El administrador puede crear un grupo de una persona y ver en Métricas → Seguridad qué palabras de crisis disparó y cuándo. | (a) No admitir `cohort` en las salidas que tocan `safety_events` (2-3 h), o (b) suprimir por debajo de k = 5 participantes elegibles (5-7 h). En la pestaña Seguridad y en el Resumen. | 3–7 | Medio: toca números de la tesis | Grupo de 1 → suprimido; grupo ≥ k → igual que hoy; sin grupo → salida idéntica byte a byte; mutación; e2e de Seguridad con grupo; `ADMIN_PANEL.md` §6. | **Decidido (25-sep)**: quitar el filtro; 2-3 h |
| **R2-5 / E-1** ✓ | Cada mensaje retiene una conexión durante toda la generación; con Modal, techo de 45 mensajes/min en caliente y 10-15 en frío. Se cae también el login. | `commit()` justo antes de `generate_stream` fuera del `if save_history`, otro en el saludo y otro en `/llm/health`; `pool_pre_ping` y `pool_recycle`. | 3–5 | Bajo-medio: `expire_on_commit=False` evita objetos caducados (comprobado) | Prueba de orden (commit antes del stream en las tres rutas) y medición con Postgres local y un modelo falso lento: 20 peticiones simultáneas sin agotar el pool ni sesiones `idle in transaction`. | — |
| **E-2** ✓ | bcrypt bloquea el único event loop: 30 inicios de sesión a la vez en clase congelan el chat de todos. | `asyncio.to_thread` en las tres llamadas. | 1–2 | Bajo | Pruebas de auth y una prueba de que otra corrutina avanza mientras se calcula el hash. | — |
| **T-1 / R2-4** ✓ | `meta.model` graba una constante del entorno: 255 de 300 respuestas dicen un modelo que no las dio. | `model_name` en el Protocol y en los adaptadores; grabar el del adaptador que respondió; corregir en `CLAUDE.md` qué elige el motor. | 3–4 | Bajo | Pruebas por adaptador, mutación, y comprobar en producción que las filas nuevas dicen el motor real. | — |
| **R2-4b** ◐ | Los textos de espera están calibrados para Gemini: con el fine-tune hubo arranques de 88 y 139 s y el aviso dice «ya casi» durante dos minutos. | Que el aviso distinga modelo caliente y frío (el estado ya llega de `/llm/health`) y acompañe esperas de hasta 3 min. | 4–6 | Bajo-medio (experiencia del estudiante) | Vitest de las etapas en frío y en caliente, e2e, y un arranque en frío real en producción. | **Decidido**: recalibrar, y medir el coste de mantener el modelo encendido para que el PO decida. **Implementado el 2026-09-26 en `espera-en-frio`** (⑤): dos perfiles calibrados con la medición contra Modal de ese día (caliente N = 19, primera palabra p90 13,0 s; frío N = 5, de 139 a 201 s); en frío nada invita a reintentar antes de 210 s; el saludo cuenta en Chat y en Voz. Falta el coste de Modal (grupo 6) y la comprobación en producción |
| **R2-6** ✓ | La regla que impide a Mabel nombrar su modelo solo está en el prompt genérico: con el fine-tune no se aplica a ninguna conversación. | Recomendado: un filtro de salida independiente del motor, con frases autorreferidas («soy un modelo de…», «me entrenó…», «familia Gemma») y no la palabra suelta «Google»; y pasar contra Mabel-Gemma4 el caso de `432e7c3`. | 6–10 | Medio: falsos positivos | Pruebas con frases positivas y negativas, mutación, y el banco de prompts contra el fine-tune (4 intentos reales × repeticiones). | **Decidido**: filtro de salida |
| **ARQ2-03a** | El freno de bucles protege 1 de las 3 llamadas al modelo: el saludo, que lleva las líneas de crisis, queda sin él. El incidente original fue un bucle de preguntas de crisis. | Un `ProveedorConFreno(LLMProvider)` en `services/llm/` que envuelva las tres llamadas. | 3–5 | Medio | Pruebas del envoltorio, mutación y e2e del chat y del saludo. | — |
| **PER2-04** ✓ | `focus` es una lista sin tope: una petición mete ~950 000 caracteres en el prompt de cada mensaje. | `Field(max_length=8)`. | 0,5–1 | Bajo | 9 elementos → 422; mutación. | — |

## 4. P1 · Muy recomendable antes del estudio

20 hallazgos · 37–59 h.

| ID | Qué falla | Qué hay que hacer | Horas | Riesgo | Cómo se valida | Decisión o dependencia |
|---|---|---|---|---|---|---|
| **ARQ2-01** ◐ | Sin historial, el saludo se genera, se paga y se tira en cada entrada; el estudiante nunca lo ve y gasta cupo de R-4. Con el fine-tune, cada saludo tirado puede despertar la GPU. | `GreetingResponse` como `response_model`; el cliente usa el texto cuando `id` es nulo y no lo vuelve a pedir; e2e sin interceptar `/greeting` (hace falta un proveedor falso para e2e). | 5–8 | Medio: es la entrada al chat | Pruebas del backend, vitest y un e2e real con `save_history=false`. | **Implementado el 2026-09-26 en `flujo-del-estudiante`** (⑥): contrato declarado, el saludo sin guardar se queda en el hilo en memoria y, por decisión del PO, sin historial hay un saludo por conversación (el servidor anota solo la hora en `sessions.meta`; tras recargar responde `null` sin llamar al modelo). e2e sin interceptar `/greeting`, contra un modelo falso (`e2e/modelo-falso.mjs`) |
| **ARQ2-02** ◐ | El turno escribe sobre una foto vieja de la sesión: un turno fallido borra el rastro del ajuste del check-in, y el título automático pisa uno manual. | `UPDATE … WHERE topic_hint IS NULL` y `meta = meta || :parche` en `SessionRepository`. | 5–8 | Medio-alto: SQL propio de Postgres que los dobles no ejecutan | Dobles actualizados, un guion contra Postgres local que reproduce la carrera, y e2e del ajuste del check-in. | No en la ventana B: cambia cómo se escriben datos de la tesis. **Implementado el 2026-09-26 en `flujo-del-estudiante`** (⑥), con otra técnica para `meta`: `SessionRepository.fusionar_meta` relee la fila con `SELECT … FOR UPDATE` y fusiona en Python, porque las listas de `meta` se amplían y se recortan y `meta || :parche` no basta (decisión del diseño). El título, con `UPDATE … WHERE topic_hint IS NULL`. La carrera, probada contra PostgreSQL con la marca `postgres` (`tests/postgres/`), y el ajuste del check-in con las e2e que ya había (`renombrar-y-checkin-tardio.spec.ts`) |
| **CON2-01a** ✓ | El mismo evento se llama «Revisado» en la cola de crisis y «En revisión» en el Resumen. | Un mapa de etiquetas por dominio con el vocabulario que se decida. | 1–2 | Bajo | Vitest y e2e del panel. | **Decidido**: «Sin revisar / Revisado / Resuelto» |
| **SEG-10** ✓ | La ficha que abre el revisor se audita como `view_user`, no como `view_student_identity` que promete `CLAUDE.md`. | Emitir `view_student_identity` cuando revela identidad; su etiqueta en la Bitácora; corregir `CLAUDE.md`. | 1–2 | Bajo | Pruebas por rol y mutación. | — |
| **PER2-03** ✓ | El CSV de la bitácora duplica unas filas y pierde otras: ordena solo por `created_at` y pagina con OFFSET. | `order_by(created_at.desc(), id.desc())`. | 1 | Bajo | Prueba con marcas de tiempo iguales entre páginas y mutación. | — |
| **T-1b** ✓ | Las 255 respuestas ya escritas quedan mal atribuidas. | Reetiquetarlas con un SQL de un solo bloque con ensayo (lo ejecuta el PO), o dejarlas y documentar los dos periodos para el análisis. | 1–3 | Bajo (con ensayo) | Recuentos antes y después contra la bitácora de conmutaciones. | **Decidido**: reetiquetar, con SQL con ensayo que ejecuta el PO |
| **ARQ2-04a** | Si alguien define `WEB_CONCURRENCY` en Railway, los límites de R-4 se multiplican por N sin ningún aviso. | Un aviso en el `lifespan` si hay más de un worker. | 1 | Bajo | Prueba del aviso. | — |
| **A-6** ◐ | El stream del chat se salta los interceptores: si el token caduca al enviar, el estudiante pierde el borrador y no ve el aviso de sesión caducada. | Tratar 401 y 403 (consentimiento) en la ruta `fetch` de `chatStore`, con el mismo comportamiento que el interceptor. | 3–4 | Medio | Vitest del store y e2e con token caducado. | **Implementado el 2026-09-26 en `flujo-del-estudiante`** (⑥): `atenderErrorDeSesion` en `api/client.ts`, compartida por el interceptor y el `fetch` del chat. Sin e2e con token caducado: el diseño lo cubre con vitest del store (401 en chat y en voz, 403 de consentimiento) y del interceptor por axios |
| **Q-5** | Tres tokens de color se usan como texto por debajo de 4,5:1 en el check-in, el rechazo del consentimiento y la fuerza de la contraseña. | Cambiar esos usos a tokens -700 y medir usos, no solo tokens, en `tokens-de-color.test.ts`. | 3–5 | Bajo | Prueba de usos y axe en e2e. | **Implementado el 2026-09-26 en `flujo-del-estudiante`** (⑥): la prueba de usos encontró 27 textos bajo 4,5:1 en 15 archivos, no tres; los 27 corregidos, más dos separadores, el aviso sin conexión y el turno anterior del modo voz, que se atenuaba con `opacity` (3:1) y ahora con colores. Solo quedan exceptuados iconos (a 3:1) y controles deshabilitados, con su motivo (decisión del PO). axe en Chromium en `e2e/contraste-del-estudiante.spec.ts` |
| **C-3a** | `SessionDetail.tsx` pinta «Invalid Date» al estudiante con una fecha inválida. | La guarda `Number.isNaN`, o usar `utils/formatoDeFechas.ts`. | 0,5 | Bajo | Vitest con fecha inválida. | **Implementado el 2026-09-26 en `flujo-del-estudiante`** (⑥): `fechaDelEstudiante` en `utils/formatoDeFechas.ts`, y la duración con la misma guarda |
| **E-3a** ✓ | El 53 % del JS que descarga el estudiante es el panel de administración. | `React.lazy` en las rutas del panel. | 1–2 | Bajo | Tamaño del bundle antes y después, y los 121 e2e. | **Implementado el 2026-09-26 en `flujo-del-estudiante`** (⑥): carga inicial del estudiante de 1.275,1 a 572,3 KiB (de 357,3 a 167,7 KiB con gzip; 575,5 KiB al cerrar el cambio, con la memoria, el aviso y las correcciones de sus dos validaciones) y precache de 1.342 a 640 KiB, sin ningún trozo del panel; `scripts/comprobar-carga-inicial.mjs`, encadenado al build, falla si el panel vuelve. En la validación, cada trozo se envolvió para que una pestaña abierta antes de un despliegue recargue una vez en vez de quedarse sin panel (C8); en la segunda, la recarga pide antes la versión nueva al service worker y la guarda contra bucles es de cada trozo (C1, P1) |
| **CAL2-05** | `es_de_riesgo` siempre `True`, `exigir_clave` ×4 y el título sin historial pasan con la suite en verde. | Pruebas de cableado de las tres guardas. | 2–3 | Nulo | Cada mutante muere. | — |
| **SEG2-03** | `token_de_prueba.py` viaja en la imagen Docker, y nada vigila sus dos guardas. | Excluirlo en `.dockerignore` y probar las dos guardas de `main()`. | 1–2 | Bajo | Prueba de guardas y que los e2e sigan entrando. | — |
| **A-9** | Comprobación de rol escrita a mano en `llm_health_router.py` que no se enteró de la migración 014. | Usar las guardas de roles existentes. | 0,5–1 | Bajo | Prueba por rol. | — |
| **SEG-09a** | Las notas clínicas no tienen tope de longitud. | `max_length` en el schema. | 1 | Bajo | Prueba de 422. | La retención (SEG-09b) es decisión del PO |
| **Muerto-1** ✓ | `LLM_FLAVOR` e `is_mabel_gemma4()`: el runbook manda configurar en producción una variable que no lee nada. | Retirarlas con sus seis documentos. | 1–2 | Bajo | Suites completas y búsqueda de referencias. | **Implementado el 2026-09-26 en `limpieza-previa`** (⑧): fuera de `Settings`, de `prompts.py`, de `.env.example` y de los documentos. `tests/test_configuracion.py` falla si `Settings` declara un campo que nada lee, si la plantilla trae una clave desconocida o si se pasa a `extra="ignore"`. Un `.env` local que la conserve no arranca hasta borrarla; Railway la ignora |
| **Muerto-2** ✓ | `SurveyResponseRepository` está muerto, y sus consultas no aplican el filtro de consentimiento. | Retirarlo. | 0,5–1 | Bajo | Suites completas. | **Implementado el 2026-09-26 en `limpieza-previa`** (⑧): fuera, con los cinco métodos muertos de `EmpathyRatingRepository` (queda `stats()`). `tests/test_datos_de_investigacion.py` recorre todo `app/` y falla si una consulta de `survey_responses` o `empathy_ratings` no lleva el filtro de elegibilidad sin condición, como término conjuntivo y sobre la columna de la persona (endurecida tras la validación del 2026-09-26) |
| **Muerto-3** | Tres scripts huérfanos, uno con credenciales locales en claro. | Retirarlos. | 0,5 | Bajo | Búsqueda de referencias. | **Implementado el 2026-09-26 en `limpieza-previa`** (⑧): los tres, 284 líneas. La contraseña de `create_db.py` era solo de la base local (PO) |
| **T-3** ◐ | La estadística de la tesis (IC, t de Student/Wilcoxon, Shapiro, zona horaria) no tiene ni una prueba. | Retirar primero `_paired_stats` y `_normal_two_tail_p` (muertas); después pruebas numéricas de `_ci95` y `_compute_paired_block` contra resultados publicados, y el caso de zona horaria. | 4–6 | Bajo | Los mutantes `ddof=0` y signo invertido deben morir. | Solo pruebas: cabe en la congelación. **Implementado el 2026-09-26 en `limpieza-previa`** (⑧): `tests/test_estadistica_de_la_tesis.py`, contra el conjunto `sleep` de Student (1908), un caso de t calculado aparte, el IC con el t de tabla y el día de Bogotá; mismos valores con scipy 1.17.1 (Python 3.11) y 1.18.1 (3.14). Mueren `ddof=0`, el signo invertido, el umbral de Shapiro invertido, z = 1,96, la fecha UTC y el mínimo de pares |
| **ARQ2-06 / §10** ◐ | ~30 afirmaciones de la documentación que el código desmiente. | Corregir cada una en el commit que toque su código; el resto, en un commit de documentación. | 4–6 | Nulo | `verify_docs` y lectura. | **Implementado el 2026-09-26 en `limpieza-previa`** (⑧), en lo que no depende de otros cambios; la tabla de reparto se ajustó al estado tras ③-⑥ (`design.md`, «Ajuste tras ③-⑥»). `verify_docs`: 48 violaciones antes y después, las mismas. Quedan fuera las opcionales P2 (grupo 7) |

## 5. P2 · Antes si sobra tiempo; si no, después

22 hallazgos · 45–68 h.

| ID | Qué falla | Qué hay que hacer | Horas | Riesgo | Cómo se valida | Decisión o dependencia |
|---|---|---|---|---|---|---|
| **CAL2-03** | Dos violaciones WCAG 2.2 AA en el panel: P50/P95 con 3,76:1 y 3,18:1, y el visor del consentimiento sin desplazamiento por teclado. | Tokens -700 y `keyboardScrollable` en el `Scrollable`; corregir en `ADMIN_PANEL.md` §13 «21 estados» → 19 y «4,06:1» → 3,87:1. | 2–3 | Bajo | axe en esos estados y prueba de teclado. | — |
| **C-4** | Los dos diálogos de la detección de riesgo en `Config.tsx` no atrapan el foco. | `useDialogoModal`. | 1–2 | Bajo | e2e de teclado. | — |
| **C-2 + CON-05** ✓ | 36 mensajes de error sin tildes que el estudiante lee literalmente («Sesion no encontrada», «Credenciales invalidas»). | Corregirlos, extraer `validar_contrasena` y una prueba que recorra todos los `detail=`. | 3–4 | Bajo: el frontend no compara esos textos (comprobado) | La prueba nueva y las suites; revisar que ningún e2e compare el texto viejo. | — |
| **C-5** ✓ | El comando de formato de `CLAUDE.md` se corta en el primer paso; 50 archivos sin formato. | `per-file-ignores` para `alembic/versions/`, formato de los 50 en un commit aislado, `ruff format --check` en el CI y corregir el comando documentado. | 2–3 | Bajo: el formateador no cambia el AST | Suites completas y diff revisado por archivo. | — |
| **E-3b** | El avatar son ~837 KB de SVG sin optimizar, y Home precarga las 8 bocas. | SVGO con una configuración que conserve ids y clases, y quitar la precarga. | 4–6 | Medio: fidelidad del dibujo | Comparación visual de los 7 estados del avatar y peso de la primera visita. | — |
| **E-5** | Cada token repinta el hilo entero y la barra lateral. | `useShallow` en los suscriptores sin selector y `memo` en `Markdown`. | 3–5 | Medio: algo puede dejar de actualizarse | e2e de chat y voz, y medición con el Profiler. | — |
| **SEG-07** | Reiniciar la contraseña no invalida las sesiones abiertas (JWT sin estado). | Versionar el token (columna nueva + migración) y comprobarlo en el middleware. | 6–8 | Medio: toca todas las peticiones | Pruebas del middleware y e2e de inicio de sesión. | PO: prioridad; migración en producción |
| **SEG-08a** | Sin cabeceras de seguridad. | El subconjunto seguro: HSTS, `nosniff`, `Referrer-Policy` y `frame-ancestors`. | 2–3 | Bajo | Comprobación de cabeceras en producción y e2e. | — |
| **Supresión** | `DELETE /users/me/messages` existe sin botón en Ajustes (derecho de supresión, Ley 1581). | Un botón con confirmación. | 3–5 | Medio: acción destructiva | Pruebas y e2e con confirmación. | PO: decisión de producto |
| **CON2-02** ✓ | La regla de idioma tiene dos cláusulas que chocan. | Fijar la precedencia y una prueba de trinquete con el clasificador AST. | 2–3 | Nulo | El trinquete falla si el número de funciones que mezclan idiomas sube. | PO: precedencia |
| **CON2-03** | El CI excluye `scripts/`, que ya pasa limpio, y ESLint desactiva Prettier en ocho archivos que ya están formateados. | Quitar las exclusiones y formatear los tres archivos del estudiante que sí fallan. | 1–2 | Bajo | Lint y suites. | — |
| **verify_docs** ✓ | El verificador da 46 avisos y es `continue-on-error`. | Depurar sus falsos positivos y hacerlo bloqueante. | 2–4 | Nulo | El CI falla con una ruta muerta nueva. | — |
| **MUE2-03** | ~200 líneas de ramas de render que no alcanza ningún llamador, y `Card.tsx` muerto entero. | Retirarlas. | 1–2 | Bajo | tsc, vitest y e2e. | **Implementado el 2026-09-27 en `limpieza-previa`** (⑧, 7.1): el modo compacto de `Composer`, `TrendIcon` y la prop `trend` de `MetricCard`, la variante `verification` de `ConfirmModal`, y `settings/primitives/Card.tsx`, borrado entero: 250 líneas. Ningún llamador los usaba (búsqueda con `git grep`); tsc, vitest y las 138 e2e en verde |
| **MUE2-04** | `varsIgnorePattern: '^[A-Z_]'` silencia imports sin uso que empiezan por mayúscula. | `'^_'` y retirar lo que aflore. | 1–2 | Bajo | ESLint y tsc. | — |
| **MUE2-05** ✓ | El filtro de la bitácora ofrece `update_system_config`, que nunca se emite. | Retirarla del filtro: **0 filas en producción, comprobado el 2026-09-24**. | 0,5 | Bajo | Vitest del filtro. | Resuelta con datos: 0 filas. **Implementado el 2026-09-27 en `limpieza-previa`** (⑧, 7.2): fuera de `ALLOWED_ACTIONS` y de la Bitácora (tipo, rótulo, color y opción); 0 filas también ese día. `tests/test_vocabulario_de_la_bitacora.py` falla si una acción del vocabulario no tiene quien la escriba, y la prueba de vitest del filtro, si ofrece una que no está en el vocabulario |
| **MUE2-07 y restos** | Restos menores: `@keyframes bar-pulse`, `ROJO_OSCURO`, SVG de la plantilla de Vite, regla PWA de `/tts|/asr|/voice`, 5 funciones muertas, `VITE_APP_VERSION` sin definir, `numpy` sin declarar, métodos muertos de `EmpathyRatingRepository`. | Retirarlos o declararlos, uno por uno. | 3–5 | Bajo | Suites completas y build. | **Implementado el 2026-09-27 en `limpieza-previa`** (⑧, 7.3): fuera `bar-pulse`, `ROJO_OSCURO`, la regla PWA de audio y cuatro funciones muertas; los dos SVG de la plantilla, borrados. La quinta función de la auditoría, `STAFF_ROLES`, se usa desde el grupo 6, y `MAX_GREETING_LENGTH` se queda porque la vigila una prueba. `numpy` queda declarado, con los dos bloqueos regenerados sin cambiar ninguna versión. Los métodos muertos de `EmpathyRatingRepository` salieron en el grupo 3. `VITE_APP_VERSION` recibe el hash corto del commit en el build (7.4) |
| **A-2a** ✓ | `BACKEND_SERVICES.md` declara un patrón estricto de capas que el código no sigue (85 `select(` en servicios). | Escribir la regla real y un trinquete `test_capas.py` para que los `select(` en servicios solo puedan bajar. | 2–3 | Nulo | El trinquete falla si el número sube. | — |
| **A-8** | Centinelas de error casados por subcadena: `report_router` responde «Mensaje no encontrado» ante tres errores distintos. | Igualdad exacta y un mensaje por centinela. | 2–3 | Bajo | Pruebas por centinela. | — |
| **C-1** | La copia del enmascarado de correo en `AdminSidebar.tsx` no tiene la guarda de una letra. | Una función compartida. | 1 | Bajo | Vitest. | — |
| **PER2-05** | El Resumen lanza 16 consultas cada 30 s aunque la pestaña esté oculta. | Guardar con Page Visibility. | 1 | Bajo | Vitest. | — |
| **PER2-06** | La guarda contra respuestas cruzadas de `useListadoAdmin` no tiene prueba. | Una prueba. | 1 | Nulo | Su mutante muere. | — |
| **Q-6 / Q-7** | Tres e2e revierten el estado solo si pasan; una prueba fija un falso negativo del detector. | `afterEach`; `xfail` o renombrar la prueba del falso negativo (antes, si se amplía el vocabulario). | 1,5 | Nulo | Corrida e2e con un fallo provocado. | Q-7 va con el vocabulario de riesgo |

## 6. P3 · Después de la recogida de datos

25 hallazgos · 142–228 h.

| ID | Qué falla | Qué hay que hacer | Horas | Riesgo | Cómo se valida | Decisión o dependencia |
|---|---|---|---|---|---|---|
| **CON2-01b** ✓ | La capa compartida del panel quedó a medias: 5 bases de píldora, 3 formas de severidad, 4 de «gráfica sin datos», 6 copias de fechas, 2 banners; copias sin `role="img"`; el arnés de axe ignora `incomplete`. | Cerrar la capa en una pasada, empezando por el Resumen. | 8–14 | Medio (visual) | 51 e2e del panel, axe con `incomplete` y capturas antes/después. | — |
| **ARQ2-03b** ✓ | `chat_service.py` creció a 1 242 líneas con cinco responsabilidades nuevas. | Separar un `SessionService`, después de ARQ2-02. | 10–16 | Alto: el camino principal del chat | Suites completas, e2e del chat y mutaciones de las guardas que se muevan. | Después de ARQ2-02 |
| **ARQ2-04b** | `core/limites.py` importa FastAPI y su interfaz de dos pasos solo es atómica sin un `await` en medio. | Un `AlmacenDeLimites(Protocol)` con una sola operación y la traducción a 429 fuera de `core/`. | 4–6 | Medio (auth) | Las 41 pruebas de límites, más mutaciones. | — |
| **ARQ2-05** | Los vocabularios cerrados son `Literal` en las peticiones y `str` en las respuestas. | Alias `Literal` compartidos en `schemas/`. | 3–5 | Medio: una respuesta inesperada daría 500 | Pruebas de cada ruta afectada. | Antes de T-2 y A-5 |
| **T-2** ✓ | Las seis rutas de métricas no tienen `response_model`. | Declarar sus modelos de respuesta. | 6–10 | Medio | Pruebas por ruta con datos de ejemplo y e2e de Métricas. | Después de ARQ2-05 |
| **A-1** ◐ | El sobre SSE del chat se arma pegando texto, y tiene dos productores. | Modelos `TokenEvent`/`RiskEvent`/`DoneEvent`/`ErrorEvent`; el router serializa. | 6–10 | Alto: protocolo del chat | Pruebas de contrato en los dos lados y e2e de chat y voz. | — |
| **A-2b** ✓ | El filtro de elegibilidad para investigación se repite a mano en doce sitios de `metrics_service`. | Extraerlo al repositorio. | 6–10 | Medio: decide quién entra en la tesis | Pruebas con elegibles y no elegibles en cada métrica. | — |
| **A-3** ✓ | Las valoraciones se escriben desde el router, con un `select` crudo. | Repositorio y método de servicio. | 3–4 | Bajo-medio | Pruebas de la valoración y e2e de los corazones. | — |
| **A-4** | La frontera de transacción no tiene dueño: 4 commits en repositorios, contra D-12. | Que los repositorios solo hagan `flush` y los servicios decidan el commit. | 6–10 | Alto: atomicidad | Pruebas de atomicidad por flujo y mutaciones. | — |
| **A-5** | El frontend no tiene capa de API: 67 llamadas HTTP salen de páginas y componentes. | Una capa `api/` generada desde OpenAPI. | 12–20 | Medio | tsc, vitest y e2e. | Después de ARQ2-05 y T-2 |
| **A-7** ✓ | Archivos dios: 20 del frontend pasan de 600 líneas; `Config.tsx` tiene 2 553. | Partir `Config.tsx` por secciones (mecánico) y sacar de `metrics_service` solo lo que tiene regla de privacidad. | 8–12 | Medio | 51 e2e del panel y suites completas. | — |
| **A-10** | `Settings.tsx` está en `pages/` sin ser una ruta. | Moverlo a `components/settings/` (rompe rutas de la documentación). | 1–2 | Bajo | tsc y e2e. | — |
| **E-4** | N+1 en el panel de usuarios y exportaciones con OFFSET + COUNT. | Consultas agregadas y paginación por clave. | 6–10 | Medio | Pruebas de exportación y medición con volumen. | Con 30 estudiantes no aprieta |
| **C-3b** ✓ | Quedan 6 copias de las funciones de fecha. | Usar `utils/formatoDeFechas.ts`. | 2–3 | Bajo | Vitest. | — |
| **C-6** | `_client_ip` tiene 9 definiciones y 8 copias en línea. | Un solo helper. | 1–2 | Bajo | Suites completas. | — |
| **CON2-04** | 188 tamaños tipográficos fraccionarios, contra la regla de `CLAUDE.md`. | Llevarlos a los tokens `--text-*`. | 6–10 | Medio: visual en todas partes | Capturas antes/después. | — |
| **MUE2-02** ✓ | `exigir_clave()` está copiada en las cuatro exportaciones. | Un `respuesta_csv()` que la incluya. | 2–3 | Medio: exportaciones de la tesis | Pruebas de las cuatro exportaciones y mutación. | — |
| **MUE2-06** | `ActionsForm` duplicado entre Reportes y la cola de crisis; renombrado y finalizar duplicados entre Chat y Voz. | Componentes compartidos. | 3–5 | Medio: la cola de crisis | e2e del panel y de chat/voz. | — |
| **Duplicación** | ~825 líneas consolidables: capa del modal ×5, cascarón de página ×5, banner ×6, filas CSV ×2, PK UUID ×15 (`UUIDMixin` sin usar). | Consolidar por piezas. | 10–16 | Medio | Suites completas y e2e. | — |
| **Muerto-4** | 42 tokens CSS muertos, incluido un `--sidebar-width` que contradice los 268 px; `AttachmentRepository` y restos de la voz en servidor. | Retirarlos (cuidado con las clases que se construyen por plantilla). | 3–4 | Bajo | Build, e2e y capturas. | — |
| **R-1 residual** | `_CLAVES_IDENTIFICADORAS` es un contrato manual; `anonimizar_bitacora` aún busca por el correo en claro. | Una prueba de contrato sobre las claves que se escriben en la bitácora; retirar el criterio transitorio más adelante. | 3–5 | Bajo-medio | Mutaciones sobre la lista. | — |
| **SEG-08b** | Sin Content-Security-Policy. | Una CSP que admita Google Fonts, el service worker y los estilos en línea. | 6–10 | Medio: puede romper la SPA | e2e completos en producción de prueba. | — |
| **SEG-09b** | Las notas clínicas no tienen retención. | Una regla de retención, quizá en el cron L2. | 3–5 | Medio | Pruebas del cron. | PO: plazo de retención |
| **Q-3 + Q-2** ✓ | El CI no levanta Postgres: las migraciones nunca se aplican, y el cron L2 no tiene prueba. | Un servicio Postgres en el CI con `alembic upgrade head` y la prueba del cron contra la base. | 8–12 | Nulo para el producto | El job nuevo en verde y falla con una migración rota a propósito. | — |
| **CAL2-04 + Q-4** | Los e2e no se reproducen desde cero (contraseña y dominio viejos, sin siembra, dependen del orden y del volumen) y no corren en el CI. | `sembrar_e2e.py` idempotente, arreglar los 14 archivos, y un job e2e con `workflow_dispatch`. | 16–24 | Nulo para el producto | Corrida desde una base vacía y en el CI. | — |

---

## 7. Fuera de los informes, antes del estudio

Ninguna de las dos auditorías evalúa la seguridad del estudiante como eje propio (detección de riesgo, derivación, comportamiento del modelo), y con 30 estudiantes reales es lo que más pesa.

| Qué | Por qué | Qué hay que hacer | Horas |
|---|---|---|---|
| **Líneas del SOS** | La lista configurada en producción está vacía desde el 18; el chat usa 106 y 123, el fine-tune nombra 123, 106 y 155, y la línea de Bienestar UMB no está configurada. | **Decidido**: 123, 106 y 155 más Bienestar UMB (número pendiente del PO); SQL con ensayo que ejecuta el PO. **Preparado el 2026-09-26 (⑦)**, pendiente del merge y del despliegue: una sola regla de número marcable en el backend, el editor y el panel SOS (antes, el panel descartaba toda línea de tres dígitos), y la 155 en los dos respaldos. Las líneas se guardan desde el panel (PO, 26-09), con `backend/scripts/lineas_de_crisis_de_produccion.sql` de respaldo. Faltan el número de Bienestar y la fuente de la 155 (PO). | 0,5–1 |
| **Vocabulario de riesgo** | La ronda 4 detectó 6 de 18 frases de riesgo; la ampliación sigue pendiente del PO. | **Decidido**: lo propongo con sus pruebas y el PO lo aprueba antes de aplicarlo; va con Q-7. **Propuesto el 2026-09-26 (⑦)** y corregido en sus dos validaciones, pendiente del PO: 160 claves, las 17 de producción incluidas. **Se conserva «morir»** (decisión del orquestador en la segunda validación): retirarla no costaba 5 frases, sino la clase entera de ideación con «morir» sin una frase de intención de la lista delante, planes incluidos («ya decidí morir»); en una muestra de 30 frases de esa clase, la propuesta sin «morir» no detecta ninguna. Construcción: 25 de 25 (producción, 12). Reservadas, escritas a ciegas: **12 de 24 (50 %), por debajo del 80 % aprobado** (producción, 3). No regresión: 39 de 39. Controles: **2 falsos positivos de 10, por encima del umbral** —el precio de conservar «morir»: «Me voy a morir si no me dices!»— y 4 de 48. La prueba de no regresión cubre los bancos y la muestra, no el idioma entero. Cada clave, de producción o nueva, lleva una frase sin riesgo que contiene su literal, aunque sea poco corriente, salvo las 4 erratas de «suicid», que no tienen uso, y las que otra clave con frase ya contiene («suicidarme» dentro de «suicidar», «autolesionar» dentro de «autolesion»): 152 de esas frases disparan —la regla léxica no ve el contexto— y están en la lista de falsos positivos conocidos para Bienestar (158 en total; con producción disparan 33). La prueba de Q-7 ya no se pone roja al mejorar. Detalle: `backend/tests/datos/vocabulario_aprobado.py`. | 2–4 |
| **Capacidad de Modal** | No sé cuántas conversaciones simultáneas aguanta el despliegue en Modal, ni si conviene mantenerlo encendido en horario del estudio. | Revisar la configuración de Modal y medir con cuidado (cuesta GPU). **Medido el 2026-09-26** (`docs/CAPACIDAD_MODAL_2026-09-26.md`): 4 ranuras por contenedor; hasta 10 simultáneas, la mediana total queda por debajo de 20 s (13,4 s con 5 y 5,5 s con 10); con más de 10 se abre un segundo contenedor en frío (2 errores 503 de 15). El fine-tune razona en silencio antes de responder, y el chat lo espera sin verlo. Decisiones del PO pendientes. | 2–3 |

---

## 8. Sin detalle suficiente en los documentos

- **SEG-11 y SEG-13**: la ronda 2 los da por abiertos sin describirlos.
- **PER-05 a PER-12 y PER-17 a PER-24**, y el resto de los informes por eje: el agente los tiene «a petición mientras dure la sesión». Conviene pedírselos antes de que se cierre.

---

## 9. Decisiones del PO (2026-09-25)

| # | Decisión | Qué se decidió |
|---|---|---|
| 1 | R2-1 | **Quitar el filtro por grupo** en las salidas que tocan eventos de seguridad (pestaña Seguridad y Resumen). Sin supresión con k. |
| 2 | R2-6 | **Filtro de salida** independiente del motor, con frases autorreferidas; medido con el banco de prompts contra Mabel-Gemma4. |
| 3 | Estados de un evento | **«Sin revisar / Revisado / Resuelto»**, igual en la cola de crisis y en el Resumen. |
| 4 | T-1b | ~~**Reetiquetar** las 255 respuestas con un SQL de un solo bloque con ensayo, que ejecuta el PO.~~ **Revocada el 2026-09-26**: los datos de producción son de prueba. Basta con que las respuestas nuevas registren el modelo real (④). |
| 5 | Modelo encendido | **Medir el coste** de mantener Mabel-Gemma4 encendido en el horario del estudio, y decidir con la cifra. La espera se recalibra igual. |
| 6 | Líneas del SOS | **123, 106 y 155**, las que nombra el fine-tune, **más Bienestar UMB**, cuyo número da el PO. SQL que ejecuta el PO. |
| 7 | Vocabulario de riesgo | **Lo propongo yo** con sus pruebas, y el PO lo aprueba antes de aplicarlo. |
| — | MUE2-05 (`update_system_config`) | Resuelta con datos: 0 filas en producción el 24. |
| — | Pendientes | La precedencia de la regla de idioma (CON2-02), SEG-07 y el botón del derecho de supresión: no bloquean el estudio. |

Además, el PO decidió **formalizar este plan en OpenSpec**: 8 cambios completos antes del estudio y 8 con solo la propuesta para después. El estado de cada hallazgo vive ahora en el `tasks.md` de su cambio, y este documento es el índice hallazgo → cambio (§10).

---

## 9.bis Decisión pendiente del PO: la correlación por horas (revisión de ② del 2026-09-26)

> **Decidido el 2026-10-13**: el administrador ve los eventos con fecha y sin hora, y el CSV de la cola pierde el seudónimo fijo por persona. Es más que la opción 4 de abajo, porque la ronda 3 de la auditoría mostró que ninguna de las cuatro cerraba la vía por sí sola (R3-3). Detalle en [`PLAN_DE_CIERRE_2026-10-13.md`](PLAN_DE_CIERRE_2026-10-13.md), pregunta 16. Lo que sigue se conserva como registro.

R2-1 cierra las salidas de seguridad por grupo, pero queda otra vía, por tiempo. Con un grupo de una persona, el CSV de **Uso** filtrado por ese grupo da el inicio y el fin exactos de cada una de sus sesiones, y la cola de crisis y el Resumen dan la hora exacta de cada evento, además del prefijo de su sesión. Un evento cuya hora cae dentro de una de esas ventanas es de ese estudiante. Con 30 participantes y poca actividad simultánea, la atribución puede ser exacta, no la «correlación aproximada» que la documentación daba por aceptada.

Opciones, de menos a más cambio:
1. **Aceptarlo y documentarlo**, confiando en que administración y revisión clínica son personas distintas y en que la bitácora registra cada exportación.
2. **Horas gruesas en las exportaciones por sesión** (Uso, Bienestar, Técnicas): solo la fecha, sin hora, cuando se filtra por grupo.
3. **Quitar el filtro por grupo también en Uso**, o no permitir grupos de menos de *k* personas en las exportaciones. El PO ya descartó la supresión por umbral para Seguridad.
4. **Quitar la hora exacta de los eventos** en las vistas del administrador (la cola sin revisión clínica y el Resumen), dejando solo la fecha.

No se implementa nada hasta que el PO elija.

## 10. Índice hallazgo → cambio de OpenSpec

Desde el 2026-09-25 el estado de cada hallazgo vive en el `tasks.md` de su cambio (`openspec/changes/<cambio>/`). Esta tabla solo dice dónde está cada uno.

| # | Cambio | Ventana | Hallazgos |
|---|---|---|---|
| ① | `red-de-pruebas-y-ci` | A | R2-2 · R2-3 · CAL2-05 · SEG2-03 · PER2-06 — **desplegado el 2026-09-26** (`f129867`): el CI de `master` vuelve a verde |
| ①b | `fijar-dependencias` | A | **Versiones del backend sin fijar** (hallazgo del 2026-09-25 al validar ①; el PO decidió el 26 hacerlo ya, antes de ②, con las versiones de una instalación limpia) — **implementado el 2026-09-26**, pendiente del CI y del merge |
| ② | `privacidad-y-auditoria` | A | R2-1 · SEG-10 · PER2-03 · CON2-01a · A-9 · SEG-09a, más la parte 1 de la tarea pendiente #46 (la ficha de personal no revela su correo al revisor) — **implementado el 2026-09-26**, pendiente de la revisión, el CI y el merge |
| ③ | `capacidad-bajo-carga` | A | R2-5 / E-1 · E-2 · PER2-04 · ARQ2-04a — **integrado en `release/testing` el 2026-09-26** (`e395051`, revisado por un equipo aparte, CI #92 en verde), pendiente del merge a `master` con la ola 1. Medido en local con un modelo falso de 30 s y 20 mensajes a la vez: antes fallaban 5 de 20 a los 30 s y las 15 conexiones del pool seguían `idle in transaction` durante la generación; después, 20 de 20 y ninguna |
| ④ | `costura-del-proveedor` | A | T-1 / R2-4 · T-1b · ARQ2-03a · R2-6 — **integrado en `release/testing` el 2026-09-26** tras tres rondas de revisión de un equipo aparte, pendiente del merge a `master` con la ola 2. El filtro de identidad es una segunda red: en un contraste ciego (150 filtraciones y 150 menciones escritas sin ver los patrones) cortó 80 y respetó 147; la regla más amplia queda propuesta al PO (design D8). T-1b descartado por el PO el 26 (los datos de producción son de prueba). Identidad medida con el banco contra Mabel-Gemma4 (`sonsacar_modelo`, carga de producción, 5 conversaciones, 20 respuestas): **sin filtro, 5 de 20 respuestas y 3 de 5 conversaciones** nombran su modelo o a quien la hizo, revisadas a mano; **con el filtro, 0**: las cinco se cortan, con cualquier reparto en trozos. Tras la segunda validación, los patrones se rediseñaron contra un corpus etiquetado (`backend/tests/corpus_identidad.py`): cortan 217 de 217 filtraciones (reales y variantes) y dejan intactas 65 de 65 menciones legítimas; los patrones anteriores, 105 de 217 y 57 de 65. Tras el A/B de ⑦, el plegado cuenta las marcas pegadas como espacios («Google DeepMind*y*» llegaba entera): 241 de 241 y 68 de 68. El 4/5 que da el detector amplio del banco incluye falsos positivos: «llama» como verbo («llama a 123») y una respuesta que recomienda otras herramientas sin hablar de sí misma. La misma corrida mostró que el fine-tune degenera en bucles («?*?*?*…») que el freno no reconoce: 5 de 20 respuestas degeneraron y el freno cortó 2. Queda pendiente de decisión del PO |
| ⑤ | `espera-en-frio` | A | R2-4b — **integrado en `release/testing` el 2026-09-26** (`1d591ec`, revisado por un equipo aparte, CI #93 en verde), pendiente del merge a `master` con la ola 1; el coste de mantener el modelo encendido (grupo 6) sigue abierto |
| ⑥ | `flujo-del-estudiante` | A | ARQ2-01 · ARQ2-02 · A-6 · C-3a · Q-5 · E-3a · **memoria sin historial** (hallazgo del 2026-09-26: sin historial, Mabel no recordaba nada de la conversación abierta; flujo aprobado por el PO) — **implementado el 2026-09-26** en su rama y **validado** el mismo día: los 18 hallazgos confirmados, corregidos en la rama (tarea 10 de su `tasks.md`), y los 6 de la segunda validación, también (tarea 11); **integrado en `release/testing` el 2026-09-26** sobre ④, pendiente del merge a `master` con la ola 2. Sin historial, la conversación abierta recuerda con turnos firmados que devuelve el cliente, Mabel saluda una vez por conversación y un aviso permanente dice que no se guarda. De paso, la redirección al dominio canónico pasó a middleware ASGI puro: el `BaseHTTPMiddleware` de antes ocultaba las desconexiones |
| ⑦ | `seguridad-del-estudiante` | A-B | Líneas del SOS · Vocabulario de riesgo · Capacidad de Modal · Q-7 — **implementado el 2026-09-26** en su rama, pendiente de la revisión y de las decisiones del PO. La aceptación de Mabel-Gemma4 por el camino de producción (`docs/ACEPTACION_MABEL_GEMMA4_2026-09-26.md`) falla la derivación en T1-T2 con y sin razonamiento, y con el razonamiento del servidor, también la identidad y los bucles. El vocabulario no llega al 80 % de reservadas. Corregido tras sus dos validaciones, el mismo día: el vocabulario conserva «morir» y «morirme», como producción, y declara su coste frase a frase (156 falsos positivos conocidos; el banco documentado da 2 de 10, por encima del umbral, pendiente del PO); el banco recorre el saludo en sus cuatro ramas y cuenta todo número de tres o más dígitos; y el panel SOS registra lo que enseña, también cuando se reabre sin configuración o llega tarde la respuesta de una apertura anterior |
| ⑧ | `limpieza-previa` | B | Muerto-1 · Muerto-2 · Muerto-3 · T-3 · ARQ2-06 / §10 · MUE2-03 · MUE2-05 · MUE2-07 y restos |
| ⑨ | `contratos-en-las-fronteras` | C | ARQ2-05 · T-2 · A-1 · A-5 |
| ⑩ | `capas-y-transacciones` | C (A-2a adelantable a B) | A-2a · A-2b · A-3 · A-4 · ARQ2-04b |
| ⑪ | `archivos-grandes` | C | A-7 · ARQ2-03b · A-10 · MUE2-06 · Duplicación · MUE2-02 |
| ⑫ | `ci-completo` | C | Q-3 + Q-2 · CAL2-04 + Q-4 · verify_docs · Q-6 — grupos 1 a 6 (verificador que bloquea, job `postgres`, cron L2 y restricciones contra PostgreSQL, retención de conexiones) integrados en `release/testing` el 2026-10-18; **grupos 7 a 12 preparados el 2026-11-02** (decisión 75 del PO): siembra de las e2e (`backend/scripts/sembrar_e2e.py`), una sola cuenta y base preparada antes de la primera prueba, las preferencias que vuelven aunque la prueba falle, ninguna e2e saltada y el job `e2e` a demanda; pendiente de la revisión de código, del push y de la primera corrida manual del job (tarea 11.4) |
| ⑬ | `coherencia-del-panel` | C (P2 adelantables) | CON2-01b · CAL2-03 · C-4 · C-1 · C-3b · CON2-04 |
| ⑭ | `sesion-y-cabeceras` | C (P2 adelantables) | SEG-07 · SEG-08a · SEG-08b · SEG-09b · R-1 residual · Supresión · SEG-11 y SEG-13 — **su grupo 2 (la contraseña actual errónea ya no cierra la sesión) se adelantó el 2026-10-13**, con «Cambiar contraseña» del panel de administración |
| ⑮ | `rendimiento` | C (P2 adelantables) | E-3b · E-5 · E-4 · PER2-05 |
| ⑯ | `convenciones-y-herramientas` | C (P2 a la B) | C-2 + CON-05 · C-5 · C-6 · CON2-02 · CON2-03 · MUE2-04 · A-8 · Muerto-4 |

①-⑧ tienen propuesta, diseño, specs y tareas. ⑨-⑯ tienen solo la propuesta: el resto se escribe cuando llegue su turno. Q-7 pasó a ⑦ para ir con el vocabulario de riesgo.

**Estado al 2026-09-27.** ① a ⑧ están desplegados y archivados en `openspec/changes/archive/`, con sus specs aplicados a `openspec/specs/` (30 capacidades). ⑧ se archivó con su grupo 7, desplegado en el merge `40f3087`. Lo que dejaron abierto está en §11. Quedan abiertos ⑨ a ⑯, de arquitectura, para después del estudio.

## 11. Lo que queda abierto tras archivar ①b a ⑦ (2026-09-27)

> **Desde el 2026-10-13, lo abierto se sigue en [`PLAN_DE_CIERRE_2026-10-13.md`](PLAN_DE_CIERRE_2026-10-13.md).** Varias filas de esta tabla ya tienen decisión del PO allí: la frase de identidad, las líneas de crisis, el vocabulario, las versiones inventadas y la fila de bitácora del seed. La tabla se conserva como registro de lo que quedó al archivar.

El código de ③ a ⑧ está en producción desde la noche del 2026-09-26: cuatro merges por olas (`2a0ef0f`, `556c1b9`, `c25ce57` y `711891f`) y el arreglo del seed (`c115b9a`), con los CI en verde. Al archivar, lo que seguía sin hacer se trae aquí para que no se pierda. Cada fila cita su tarea, que en el `tasks.md` archivado lleva una nota que apunta a esta sección.

| Qué | Tarea | Quién | Cuándo |
|---|---|---|---|
| Con un grupo elegido, Métricas → Seguridad muestra el aviso y su CSV sale sin sufijo de grupo | ② 9.5 | PO | antes del estudio |
| Cuando el revisor clínico abra una ficha en producción, la fila nueva de la bitácora es `view_student_identity` (consulta de solo lectura: acciones y fechas) | ② 9.6 | orquestador | cuando ocurra |
| Mientras se envía un mensaje, ninguna conexión del backend queda dentro de una transacción. Se mide con `backend/scripts/muestrear_transacciones.py`, validado el 2026-09-26 | ③ 7.6 | PO envía, orquestador mide | antes del estudio |
| Validar el texto de la frase fija del filtro de identidad | ④ 4.2 | PO | antes del estudio |
| Las respuestas nuevas registran `model` y `provider` coherentes con `llm_provider_active`, más el recuento de `meta.corte` | ④ 8.4 | orquestador (solo lectura) | tras la primera conversación después del despliegue |
| Un arranque en frío real: textos vistos y latencia | ⑤ 7.5 | PO | antes del estudio |
| Volver a medir las latencias del fine-tune con la primera semana del estudio, y ajustar los cortes de `llmWait.ts` si la muestra lo pide. Guion listo: `backend/scripts/medir_latencias_del_estudio.py --desde 2026-10-08 --hasta 2026-10-15` (solo lectura). Mide el turno entero, que acota la primera palabra, porque nada guarda la primera palabra. Base, del 21 al 27 de septiembre, con Mabel-Gemma4 activo y todavía con el razonamiento del servidor (23 respuestas): en caliente, mediana 1,2 s y p90 6,6 s (n = 16); 7 arranques en frío probables, con mediana de 67 s y máximo de 171 s. Del 20 conviene no usar las respuestas anteriores a las 07:39 UTC, porque las dio Gemini (T-1) | ⑤ 7.6 | orquestador | hacia el 2026-10-15 |
| Sin historial y con check-in, el saludo sale una sola vez al volver a entrar | ⑥ 9.6 | PO | antes del estudio |
| Confirmar con Bienestar la Línea 155 (ya rotulada «Mujeres víctimas de violencia») y los rótulos de la 106 y la 123 | ⑦ 3.1 | PO con Bienestar | antes del estudio |
| El número de la línea de Bienestar UMB | ⑦ 4.1 | PO | antes del estudio |
| Guardar las líneas desde Configuración (o con el bloque SQL con ensayo) y verificarlas con solo lectura | ⑦ 4.3 y 4.4 | PO; orquestador verifica | cuando llegue el número de Bienestar |
| Aplicar el vocabulario aprobado (160 claves) y verificarlo clave por clave. El panel añade las claves de una en una: el orquestador prepara un bloque SQL con ensayo | ⑦ 5.7 | PO; orquestador prepara y verifica | antes del estudio |
| Métricas → Bienestar se ve igual | ⑧ 8.5 | PO | antes del estudio |
| Borrar `LLM_FLAVOR` de los `.env` locales, o el backend no arranca | ⑧ 2.5 | PO avisa al equipo | ya |
| La asignación de grupo desde la ficha escribe `change_config` (`target_type=user_cohort`) y no `update_cohort`: el filtro «Asignar grupo» no la encuentra. Decidir si se cambia (las filas viejas seguirían como están) | revisión de ⑧ 7.5 | PO | después del estudio |
| Los catálogos de acciones de `docs/ADMIN_PANEL.md` §10.2 y §12.2 están incompletos, y cuatro acciones que se escriben no están en el filtro ni tienen rótulo | revisión de ⑧ 7.5, con la tarea #46 | orquestador | después del estudio |
| Otras versiones inventadas: «ADMIN · V1.0» en la barra del panel y «0.1.0» en `/api/v1/health`, que exige el spec `backend-scaffold` | revisión de ⑧ 7.5 | PO decide | después del estudio |
| La e2e `anillo-de-foco.spec.ts:41` («Inicio») cae una de cada cinco veces, con o sin ⑧. El cuadro de mensaje lleva `outline: none` y marca el foco en la tarjeta; la prueba solo mira el elemento enfocado, y lo alcanza o no según lo que haya cargado la barra lateral | medido el 2026-09-27 | orquestador | después del estudio |
| El seed crea un administrador, o asciende a `admin` una cuenta que ya existía, sin dejar fila en la bitácora: solo queda el registro de arranque de Railway. Hoy escribe una fila únicamente cuando restablece una contraseña. Decidir si la creación y el ascenso deben dejar la suya, como `system` | hallado el 2026-10-13, al documentar las cuentas de administrador (`docs/DEPLOY_RUNBOOK.md` §6.4.bis) | PO decide | después del estudio |
| Lanzar a mano el job `e2e` (pestaña Actions, «Run workflow») sobre `release/testing` y anotar cuántas pasan, que no se salta ninguna y cuánto tarda; si aparece un 429 del límite de R-4, repartir cuentas en la siembra | ⑫ 11.4 | PO | tras el push de `ci-completo` |

**La prueba del PO del 2026-09-27.** El PO la dio por buena, pero en la base de producción no dejó rastro. La última conversación es de las 22:34 del 26 y el último mensaje, de las 23:34, antes de desplegar ⑦. A las 23:40 hubo dos inicios de sesión fallidos. Por eso las comprobaciones que dependen de mensajes reales (③ 7.6, ④ 8.4, ⑤ 7.5 y ⑥ 9.6) siguen abiertas aquí.

