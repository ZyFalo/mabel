# Auditoría de código — ronda 2 (2026-09-24)

> **Estado vigente en [`AUDITORIA_CODIGO_2026-09-27.md`](AUDITORIA_CODIGO_2026-09-27.md)** (tercera ronda, §4). Este documento conserva el detalle de la ronda 2; sus marcas de estado quedan como registro histórico.

> **Para**: el agente desarrollador del proyecto.
> **De**: revisión estructural coordinada por el rol de arquitectura. Es la segunda pasada del mismo equipo de seis ejes que produjo `AUDITORIA_CODIGO_2026-09-20.md`.
> **Anclaje**: `ce56fbc` (HEAD de `release/testing`, 2026-09-23). Su contenido es **idéntico** al de `origin/master`, es decir, al que está desplegado: los 37 commits en los que master «va por delante» son todos merges.
> **Línea base**: `6998fe5`, la de la ronda 1. Entre las dos hay 26 commits. Sin contar pruebas, `backend/app` pasa de 15 648 a 16 747 líneas (de 90 a 94 archivos) y `frontend/src` de 42 617 a 44 810 (de 145 a 157). Las pruebas pasan de 443 a 595 en pytest, de 172 a 371 en Vitest y de 68 a 121 en e2e.
> **Modo**: solo lectura. Para producir este informe no se modificó ningún archivo del proyecto; §9 declara las dos escrituras que hubo fuera del scratchpad, las dos efímeras.
> **Relación con el documento anterior**: el del 20 sigue siendo la referencia del *detalle* de cada hallazgo de la ronda 1. **El estado vigente de cada uno está aquí, en §4.**

---

## 0. Cómo usar este documento

Si solo vas a leer una sección, lee la §3.

- **Estados**:
  - RESUELTO: verificado en el código, no en el mensaje del commit.
  - PARCIAL.
  - ABIERTO.
  - EMPEORADO: con la cifra de antes y la de ahora.
  - OBSOLETO: una decisión del PO o un cambio de regla lo dejó sin objeto.
- **Severidades**:
  - **CRÍTICA**: expone datos de personas reales o rompe el sistema bajo una carga previsible.
  - **ALTA**: defecto real con consecuencia medible.
  - **MEDIA**: deuda que ya empuja al código hacia malos patrones.
  - **BAJA**: ruido que conviene barrer.
- **Coste**: S, una sesión de trabajo o menos · M, varias sesiones · L, un ciclo.
- **Identificadores**:
  - Los consolidados del documento del 20 (R-, T-, E-, A-, C-, Q-) conservan su nombre.
  - Los hallazgos nuevos llevan el prefijo de su eje seguido de «2»: ARQ2-, CON2-, MUE2-, PER2-, SEG2-, CAL2-.

Cada afirmación que cambia una decisión se verificó leyendo o ejecutando el código de `ce56fbc`. La §9 dice qué comprobé yo personalmente y dónde corregí a los auditores, a la ronda 1 y a mí mismo.

---

## 1. Diagnóstico

Los cuatro días entre rondas se dedicaron casi por completo a la privacidad y al panel de administración, y ese trabajo es sólido:

- Las tres vías por las que el administrador veía qué estudiante estaba en crisis están cerradas, y los arreglos aguantan 52 mutaciones.
- R-4 puso límites de intentos donde no había ninguno.
- El eje de seguridad sube de 4,5 a 7,5.

El resto no se movió:

- De los hallazgos de arquitectura y de rendimiento de la ronda 1 no se resolvió ninguno.
- No se retiró ni una línea de código muerto.
- La tanda de coste S que el plan ponía en segundo lugar (E-1, E-2, E-3, Q-1, C-5) sigue sin empezar.

Mientras tanto, el código nuevo añadió deuda justo donde más se nota:

- El turno del chat escribe sobre una foto vieja de la sesión.
- El saludo de Mabel se genera y se tira para la mitad de los usuarios.
- La capa compartida del panel quedó adoptada a medias y ya se contradice en pantalla.

**Dos descubrimientos reordenan las prioridades.**

1. **El job de backend del CI no puede pasar desde el 15 de septiembre.** Ninguna de las 595 pruebas protege un solo merge.
2. **El administrador tiene una cuarta vía de re-identificación**: crear un grupo con una sola persona y filtrar Métricas → Seguridad por ese grupo.

**Además, una premisa cambió durante la auditoría.** El proveedor activo es `mabel_gemma4` desde el 21 de septiembre a las 20:37 UTC, y **el PO confirmó el 24 que es intencionado: el estudio corre con el fine-tune**. Eso tiene tres consecuencias:

- E-1 vuelve a ser CRÍTICA.
- T-1 deja de ser una hipótesis: en una muestra de 300 respuestas, 255 registran un modelo que no las dio.
- **El arreglo de identidad del día 21 no llega al modelo activo**: la regla que impide a Mabel nombrar su modelo solo está en el prompt genérico (R2-6).

---

## 2. Notas

### Por eje

| Eje | `6998fe5` | `ce56fbc` | Hallazgos de la ronda 1 resueltos | Qué movió la nota |
|---|---|---|---|---|
| Seguridad y privacidad | 4,5 | **7,5** | 5 de 13, más 2 obsoletos por decisión del PO | R-1, R-2, T-4, R-4 y el borrado desde el panel, verificados por mutación. Resta la vía por grupo (§3, R2-1). |
| Calidad verificable | 5 | **6** | 1 de 17 | Las guardas nuevas llegan con red de verdad: 37 de 42 mutantes muertos. Pero el CI de backend no funciona, y las puertas de identidad y de consentimiento siguen sin prueba. |
| Consistencia | 5 | **6** | 0 de 15 (5 parciales, 2 obsoletos) | El enmascarado, los diálogos y las fechas se atacaron con módulos compartidos, pero cada extracción dejó copias vivas y el formato empeoró. |
| Código muerto | 5,5 | **6** | 1 de 50 | La duplicación de los listados desapareció de verdad. Del código muerto no se retiró nada. |
| Arquitectura | 6 | **5,5** | 0 de 12 (1 parcial, 1 empeorado) | El grafo sigue limpio, pero `chat_service` creció un 22 %, `core/` quedó acoplado a FastAPI y a un único proceso, y no hay ningún contrato nuevo en la frontera. |
| Rendimiento | 5 | **5** | 0 de 24 | Nada tocado. El código nuevo nace acotado: el limitador cuesta 0,31 µs por petición y el HMAC 1,3 µs por llamada. |

Las notas de `6998fe5` se recalcularon hoy con lo que ahora se sabe. Por eso la de calidad es un 5 y no el 6 que se habría puesto el día 20: el CI ya estaba roto entonces.

### Organización global: 8 → **7,5**

El día 20 le puse un 8/10. Hoy le pongo 7,5, y no porque el repositorio esté más desordenado. El grafo sigue limpio y la convención de fondo está intacta: 0 `any`, 0 `@ts-ignore`, 1 `TODO` y 106 de 106 componentes con `export default function`. Baja medio punto por dos razones:

- El CI ya estaba roto el día 20 y lo di por bueno.
- La capa compartida del panel, al adoptarse a medias, abrió variantes paralelas donde antes solo había copias.

| Lo que faltaba para un 10 (lista del 20) | Avance a `ce56fbc` |
|---|---|
| (1) Simetría de capas, con la regla escrita igual a la real | **0 %**. Siguen los mismos 85 `select(` en servicios y los mismos 4 commits en repositorios; no se creó ningún repositorio nuevo y la regla escrita sigue intacta. |
| (2) Contratos ejecutables en las fronteras | **~5 %**. Siguen 44 rutas con `response_model` de 72, el SSE y las métricas sin contrato, y ningún tipo generado. |
| (3) `pages/` significa ruta, y los archivos tienen techo | **~5 %**. Los archivos de más de 1 000 líneas pasan de 12 a 13, `Config.tsx` crece a 2 553 y `Settings.tsx` sigue en `pages/` sin ser ruta. |
| (4) Una sola forma de hacer cada cosa | **Parcial**. Los listados sí se unificaron. Las píldoras, la severidad, las etiquetas de estado y las fechas conviven en dos o más variantes. |
| (5) Herramientas que muerdan | **Peor de lo que se creía**. El CI de backend está roto, los archivos sin formato pasan de 48 a 50 y los avisos de ESLint de 19 a 20. |
| (6) Documentación que no mienta | **Parcial**. La fase 10 de `CLAUDE.md` ya es exacta; quedan unas 30 afirmaciones que el código desmiente (§10). |

---

## 3. Bloque rojo

Son seis. Los dos primeros cuestan minutos o casi nada y protegen todo lo demás.

### R2-1 · Cuarta vía de re-identificación: el administrador puede crear un grupo de una sola persona
**CRÍTICA** (el auditor la marcó ALTA; ver la verificación abajo) · **Coste S-M**

**Ubicación**:
- Asignación del grupo: `backend/app/routers/admin/users_router.py:473` (`set_user_cohort`, y su versión masiva) y `users_service.py:824`/`:869`.
- Filtro de la pestaña: `metrics_router.py:91-100`, con el parámetro `cohort`.
- Consulta filtrada: `metrics_service.py:1057` (`_apply_safety_cohort`) y `:346-395` (Resumen).

**La cadena, verificada:**
1. El administrador puede asignar el grupo de cualquier estudiante, individualmente o en bloque.
2. Las seis rutas de métricas aceptan un filtro `cohort` libre. `metrics_safety` lo aplica a todas sus consultas de eventos, y devuelve para ese grupo:
   - `top_keywords`: las palabras de crisis que dispararon el detector;
   - `safety_events_per_day`;
   - la distribución por tipo.
3. **No existe ningún tamaño mínimo de grupo** en el servicio ni en el router.

El auditor la dejó en ALTA con esta condición: «no la marco CRÍTICA solo porque depende de que hoy exista una cohorte de 1-2 personas». Esa condición no hace falta, porque **el administrador puede crear él mismo el grupo**. Asigna a un estudiante concreto un grupo propio, filtra por él y ve qué palabras de crisis disparó esa persona, con nombre y apellido, y en qué días. Es exactamente el vínculo que D-29 existe para impedir, y el PO confirmó que el administrador y el revisor clínico serán personas distintas.

- **A favor**: cambiar el grupo queda auditado como `update_cohort` (`users_service.py:929`).
- **En contra**: consultar las métricas de ese grupo no se audita, y la bitácora la lee el propio administrador.

**Propuesta**:
- Suprimir, o redondear a «menos de k», toda salida por grupo que toque `safety_events` cuando el grupo filtrado tenga menos de k participantes elegibles. Empezar por k = 5, en la pestaña Seguridad y en «Últimas conversaciones con eventos» del Resumen.
- Alternativa más barata: no admitir el filtro `cohort` en esas salidas.
- Documentarlo en `docs/ADMIN_PANEL.md` §6.

### R2-2 · El job de backend del CI no puede pasar desde el 15 de septiembre
**ALTA** · **Coste S** (minutos)

**Ubicación**: `.github/workflows/ci.yml:56-57` (paso «Pruebas») y `backend/app/core/config.py:10` (`DATABASE_URL: str`, sin valor por defecto).

**Evidencia, reproducida por mí.** La reproducción fue una copia limpia de `ce56fbc` sin `.env`, igual que la del CI:
- Sin variables, **22 de los 25 archivos de prueba no se llegan a recolectar** (`ValidationError: DATABASE_URL Field required`) y el proceso sale con **código 2**.
- Con las dos variables ficticias que el CI ya define en el paso siguiente, **pasan las 595**. También pasan en Python 3.11, la versión de producción.

El fallo empezó en `74b3bc2`, catorce minutos después de crearse el CI: desde entonces las variables solo están en el paso «La aplicación arranca». La ronda 1 no lo vio porque ejecutó las pruebas dentro del repositorio, donde hay `.env`. Desde aquí no se puede consultar el estado real de la CI (no hay `gh` y el repositorio es privado), pero tal como está escrito, ese job no puede pasar.

**Por qué importa**: cualquier «el CI está en verde» dicho desde el 15 de septiembre no ha protegido ningún merge del backend. La única red real ha sido la disciplina de ejecutar las pruebas a mano antes de cada commit, que la sesión de desarrollo sí practica.

**Propuesta**:
- Subir el bloque `env:` al nivel del job.
- De paso, ampliar el lint a `ruff check app tests scripts` (`scripts/` ya pasa limpio) y fijar `npx eslint . --max-warnings=20` como techo para que el número deje de crecer.
- **No** añadir Postgres para arreglar esto: son dos variables. La base de datos en el CI es Q-3, otro paso.

### R2-3 · Las puertas de identidad y de consentimiento siguen sin ninguna prueba
**ALTA** · **Coste S**

**Q-1 / SEG2-01: la identidad del estudiante en la cola de crisis.** `safety_events_router.py:48` (`_reveals_identity`) sigue siendo una sola línea sin ninguna prueba. Invertida en memoria, pasan las 595. Tampoco las detecta nada si se invierten estas tres:
- `list_events` revela la identidad sin la bandera;
- revela sin escribir la fila `view_student_identity`;
- el PATCH revela.

El auditor de calidad comprobó además que, con el mutante cargado, **la ruta real `/api/v1/admin/safety-events` entrega la identidad al administrador**. Es la única guarda de D-29 que sigue sin red.

**CAL2-02: la decisión de consentimiento.** Esto corrige la ronda 1, que la dio por protegida. Las pruebas de `require_consent` (`test_role_guards.py:436` y `:442`) solo comprueban dos cosas: que el personal no consulta la tabla de consentimientos y que el estudiante sí la consulta. **Ninguna comprueba que un estudiante sin consentimiento reciba un 403.** Todos estos mutantes pasan con la suite en verde:
- un `require_consent` que consulta la base y no rechaza nunca;
- un `get_consent_status` que trata un consentimiento revocado como vigente;
- un `revoke` que no escribe `revoked_at`;
- un `_scope_allows_retention` que acepta `solo_uso`.

La mutación de la ronda 1 se saltaba la consulta entera, y por eso la detectaban.

**Propuesta**: pruebas sin base de datos, con los dobles que ya existen en `backend/tests/support.py`:
- `_reveals_identity` devuelve `True` solo para `clinical_reviewer`;
- `list_events` entrega `student=None` sin revelación;
- con revelación se escribe una sola fila `view_student_identity`;
- el PATCH no revela;
- `require_consent` rechaza cada estado distinto de `ok`;
- `get_consent_status` trata como no vigente un consentimiento revocado.

Estas pruebas matan seis de los dieciséis mutantes que hoy sobreviven.

### R2-4 · T-1 ya no es una hipótesis: 255 de 300 respuestas registran un modelo que no las dio
**ALTA** · **Coste M**

**Ubicación**: `chat_service.py:879` y `:1174`, que graban `meta={"model": settings.LLM_MODEL}` sin mirar qué adaptador respondió. La capa LLM no ha cambiado ni una línea desde `6998fe5`.

**Lo que dice producción** (la bitácora, filas `change_config` de `llm_provider_active`, consultada hoy por otra sesión con el usuario de solo lectura):

| Desde | Proveedor activo |
|---|---|
| 2026-05-26 | `gemini` |
| 2026-09-20, 07:39 UTC | `mabel_gemma4` |
| 2026-09-21, 20:19 UTC | `gemini` |
| 2026-09-21, 20:37 UTC | `mabel_gemma4`, y así sigue |

En una muestra de 300 respuestas, **255 se dieron con Gemini activo y registran `mabel-gemma4-e4b-Q4_K_M`**. **El PO confirmó el 24 que el último cambio es intencionado: el estudio corre con Mabel-Gemma4.** Por tanto, los datos del piloto tienen dos periodos con motores distintos, y hoy nada en `messages` permite separarlos.

**Por qué importa**: el aporte central de la tesis es un fine-tune propio, y `messages.meta.model` es el único registro, mensaje a mensaje, de qué motor respondió. Hoy ese campo no es evidencia de nada.

**Propuesta**:
- Ampliar el Protocol con `model_name` y grabar `meta={"model": self.llm.model_name}`.
- Reconstruir la atribución de las filas ya escritas cruzando su `created_at` con las conmutaciones de la bitácora, que es la fuente de verdad.
- Corregir en el mismo commit `CLAUDE.md` líneas 61, 82 y 116-117, que describen mal qué elige el motor (§10).

**Consecuencia en la interfaz, ya confirmada.** `frontend/src/constants/llmWait.ts:21-29` calibra los textos de espera sobre Gemini («mediana 4,1 s · p90 7,4 s… Producción corre Gemini… no tiene arranque en frío»). El 24 se midieron con el fine-tune arranques en frío de **88 y 139 s** (2 de 8 respuestas), con un tope de 180 s. La cuenta atrás llega a «ya casi» hacia el segundo 8 y se queda ahí, así que el estudiante lee «ya casi» durante dos minutos. **Hay que recalibrar `llmWait.ts` para el motor activo.**

### R2-5 · El chat retiene una conexión durante toda la generación, y mi propuesta de arreglo estaba incompleta
**CRÍTICA**: `mabel_gemma4` es el proveedor activo por decisión del PO (con Gemini sería MEDIA) · **Coste S**

**E-1, medido**: con el pool real del proyecto (`AsyncAdaptedQueuePool` 5 + 10, espera de 30 s, `pre_ping=False`, `recycle=-1`), la conexión queda `idle in transaction` mientras el modelo genera. La 16.ª petición concurrente muere a los **30,0 s**. El techo depende del proveedor:

| Proveedor | Techo del sistema entero |
|---|---|
| Gemini | entre 120 y 220 mensajes por minuto |
| Modal en caliente | 45 mensajes por minuto |
| Modal en frío | 10-15 mensajes por minuto |

El pool es el mismo para el inicio de sesión y para el chequeo de salud de Railway: cuando se agota, se caen los tres.

**PER2-01 · Lo que me faltaba.** El documento del 20 decía «un `commit()` después de leer el contexto», y eso deja fuera dos casos:

1. El único `commit` previo al modelo en `send_message` está **dentro** de `if save_history:`. En la rama sin historial no hay ninguno, y la transacción que abren las lecturas de autenticación y de sesión dura todo el stream. Según un comentario del propio código (`chat_service.py:940`), el historial apagado es «5 de cada 10 usuarios en producción».
2. `generate_greeting` lee la base y llama al modelo sin ningún `commit` en medio.

**PER2-02 · El chequeo de salud.** `/llm/health` retiene una conexión durante el ping al proveedor (`llm_health_router.py:193`), aunque su comentario diga «0 conexiones». Medido:
- con la caché vencida, 12 conexiones retenidas;
- con un `commit`, 0;
- con Modal en frío, el pool entero durante el primer minuto.

**Propuesta, corregida**:
- Un `commit()` **inmediatamente antes** de `generate_stream`, fuera del `if`, en `send_message`.
- Otro antes de llamar al modelo en `generate_greeting`.
- Otro en `/llm/health`, justo después de `resolve_active_provider`.
- `pool_pre_ping=True, pool_recycle=1800` en `core/database.py:7`.

### R2-6 · La regla de identidad no llega al prompt del fine-tune
**ALTA** · **Coste S-M** · Verificado por mí

**Ubicación**: `backend/app/services/llm/prompts.py`. Cuando el proveedor es `mabel_gemma4`, `build_system_prompt` devuelve `MABEL_GEMMA4_SYSTEM_PROMPT` (`:41`). La regla que añadió `432e7c3` el día 21, «NUNCA nombres el modelo, la familia de modelos, la empresa que lo hizo, la arquitectura, los datos de entrenamiento ni quién te creó», vive en el bloque `IDENTIDAD` (`:93`), y ese bloque solo forma parte de `MABEL_GENERICO_SYSTEM_PROMPT` (`:167`). El prompt del fine-tune no la contiene.

**Por qué importa**:
- `CLAUDE.md` lo exige como convención obligatoria: «Mabel IA is the only identity».
- El arreglo se hizo tras una conversación real en la que Mabel dijo «me construyeron en Google DeepMind», y se midió con Gemini y el prompt genérico: 8 de 8 negativas explícitas.
- Con el motor que el PO acaba de confirmar, ese arreglo no se aplica a ninguna conversación, y nada lo avisa.

**Propuesta**: es una decisión de ML y no de código (§8):
- **Añadir la regla al prompt fijo** cambia el prompt con el que se entrenó el fine-tune, y puede mover su comportamiento.
- **Un post-filtro de salida** que detecte nombres de modelo o de proveedor protege con cualquier motor, en la línea del freno de bucles.

Decida lo que se decida, hay que pasar contra `mabel_gemma4` el caso del banco de prompts que creó `432e7c3`, con sus cuatro intentos reales, antes de dar el arreglo por válido con el motor activo.

---

## 3.bis Justo después del bloque rojo

### ARQ2-01 · Con el historial apagado, el saludo se genera, se paga y se tira, en cada entrada
**ALTA** · **Coste S** · Verificado por mí

Con `save_history=false`, `generate_greeting` devuelve el texto en la respuesta pero no lo guarda. El cliente (`Chat.tsx:438`) no usa ese texto: vuelve a pedir el hilo con `loadMessages(id)`, que llega vacío. Como el hilo sigue vacío, cada nueva entrada a esa conversación vuelve a llamar al modelo.

El resultado es que el estudiante nunca ve su saludo personalizado, cada vuelta cuesta una generación y además gasta cupo del límite de R-4. Con `mabel_gemma4` activo, cada saludo tirado es una generación en GPU y puede disparar un arranque en frío. El defecto existe desde marzo (`ff26858`). Los e2e no lo ven porque los siete sitios que pasan por el saludo lo sustituyen por `{greeting: null}`.

**Propuesta**:
- Declarar un `GreetingResponse` como `response_model`, con `id` anulable y `created_at: datetime`: hoy la fecha sale con dos formatos según haya o no historial.
- Que el cliente añada `res.data.greeting` al hilo en memoria cuando `id` sea nulo, y no vuelva a pedir el saludo si ya tiene uno.
- Un e2e con `save_history=false` que no intercepte `/greeting`.

### ARQ2-02 · El turno escribe sobre una foto vieja de la sesión
**ALTA** · **Coste S** · Verificado por mí

`_anotar_turno_fallido` copia `session.meta` del objeto cargado al empezar el turno y lo escribe entero (`chat_service.py:523`, con `SessionRepository.update`, que hace `setattr` y `flush`). `_maybe_title_session` comprueba `topic_hint` en esa misma foto vieja. Dos efectos:

- Si durante el turno el estudiante ajusta el check-in y el turno falla, **se borra el rastro del ajuste**, un dato que la tesis necesita.
- El título automático pisa un nombre que el estudiante haya puesto a mano durante la primera respuesta.

El auditor lo reprodujo ejecutando en memoria el código real, sobre SQLite. La ventana dura segundos, así que es poco frecuente, pero el patrón es estructural: gana el último que escribe, y lo repetirá cualquier campo nuevo de `meta`.

**Propuesta**: operaciones atómicas en `SessionRepository`. Para el título, `UPDATE … SET topic_hint = :t WHERE id = :id AND topic_hint IS NULL`. Para `meta`, fusión en la base (`meta = meta || :parche`).

### CON2-01 · La capa compartida del panel quedó a medias y se contradice en pantalla
**ALTA** · **Coste M** · Verificado por mí

El mismo evento de seguridad se nombra de dos maneras según la pantalla:

| Estado | Cola de crisis (`SafetyEvents.tsx:99`) | Resumen (`Dashboard.tsx:305`) |
|---|---|---|
| `active` | «Activo» | «Sin revisar» |
| `reviewed` | «Revisado» | «En revisión» |

No es una cuestión de estilo. «Revisado» dice que alguien ya lo miró; «En revisión», que alguien lo está mirando. Para quien atiende una cola de crisis son afirmaciones distintas. Hay más síntomas del mismo problema:

- El rol `admin` se pinta gris en Usuarios y rojo en Bitácora.
- El arreglo de accesibilidad de `Severidad.tsx` (`role="img"` más `aria-label`) no llegó a su copia en `Reports.tsx:260` (`SeverityBadge`) ni al `Chip` homónimo del Resumen, así que un lector de pantalla anuncia «4» a secas. La verificación WCAG no lo ve porque axe lo clasifica como *incompleto* y el arnés solo recoge violaciones (`e2e/apoyo-panel.ts:117`, `resultTypes: ['violations']`).
- `Chip` se usa en 2 páginas y conviven otras 5 bases de píldora.
- Hay 3 formas de pintar la severidad, 4 de «gráfica sin datos», 6 copias de las funciones de fecha y 2 banners de error.
- `fechaCorta` tiene 0 consumidores mientras su copia exacta sigue viva en el Resumen.

**Propuesta**: cerrar la capa en una sola pasada, empezando por `Dashboard.tsx`:
- un mapa de etiquetas por dominio de estado;
- `Chip`, `DistintivoDeSeveridad`, `PanelVacio`, `fechaCorta` y `BannerDeError` en las páginas que aún usan copias;
- que el arnés de axe falle también con un resultado `incomplete` de `aria-prohibited-attr`;
- el vocabulario de estados, que decide el PO (§8).

**No** fundir los vocabularios de Reportes, Eventos y Usuarios en un solo mapa: cada dominio debe ser coherente consigo mismo.

### Cuatro arreglos de una línea, o casi

| ID | Qué | Arreglo | Sev. |
|---|---|---|---|
| **PER2-03** | El CSV de la bitácora, que es un artefacto de cumplimiento, **duplica unas filas y pierde otras con HTTP 200**. `audit_log_repository.py:77` ordena solo por `created_at` y pagina con OFFSET. En PostgreSQL, `now()` devuelve la hora de inicio de la transacción, así que todas las filas de una acción en bloque comparten la misma hora exacta. El auditor lo reprodujo: 2 de 10 escenarios con páginas de 100 filas, 3 de 10 con páginas de 20. | `order_by(created_at.desc(), id.desc())` | MEDIA |
| **PER2-04** | `focus` es una lista **sin tope** (`schemas/chat.py:81`): cada elemento debe ser uno de ocho valores válidos, pero la lista no tiene límite de longitud. Una sola petición mete unos 950 000 caracteres en el prompt de cada mensaje, y 20 ajustes dejan 16,8 MiB en una fila de `sessions`. Hace falta un estudiante autenticado que construya la petición a mano, pero choca con el tope de gasto que ya tumbó el chat el 19 de septiembre. | `Field(max_length=8)` | MEDIA |
| **CAL2-03** | **Dos violaciones de WCAG 2.2 AA** que la afirmación «cero violaciones» no vio. Una: con un solo día de datos, las fichas P50 y P95 de Métricas → Rendimiento usan colores de gráfica como texto, con contrastes de 3,76:1 y 3,18:1. Otra: el visor del texto del consentimiento en Configuración no se puede desplazar con el teclado (`Config.tsx:241-246`). | `--success-700`/`--warn-700`; `keyboardScrollable` y `ariaLabel` en el `Scrollable` | MEDIA |
| **SEG-10** | La ficha del estudiante se audita como `view_user` para los dos roles (`users_service.py:362`), mientras `CLAUDE.md` promete que toda lectura de identidad del revisor queda como `view_student_identity`. | Emitir `view_student_identity` cuando `reveals_identity` sea cierto, y corregir `CLAUDE.md` en el mismo commit | MEDIA |

---

## 4. Estado de los hallazgos consolidados de la ronda 1

| ID | Qué | Estado en `ce56fbc` | Cómo se verificó |
|---|---|---|---|
| R-1 | La bitácora entregaba la identidad al administrador | ✅ **RESUELTO** | 21 mutaciones, todas detectadas: filtro por rol, correo enmascarado en origen, espacios de seudónimos y los dos caminos de borrado |
| R-2 | La ficha mostraba eventos de seguridad junto al nombre | ✅ **RESUELTO** | Mutación «recuento para todos»: fallan 3 pruebas |
| R-3 | Consentimiento sin voz ni acceso clínico | ⏸ **APARCADO** por el PO el 2026-09-23 | — |
| R-4 | Sin límite de intentos | ✅ **RESUELTO** | Todas las mutaciones detectadas salvo dos sobre umbrales ajustables por el PO. La clave de cuenta se normaliza: `Estudiante@…` y `estudiante@…` cuentan como la misma |
| T-1 | `meta.model` miente | **ABIERTO**, ahora medido: 255 de 300 (§3, R2-4) | Lectura; la capa LLM no cambió |
| T-2 | Métricas sin `response_model` | **ABIERTO** | Las seis rutas siguen devolviendo `dict[str, Any]` |
| T-3 | Estadística sin pruebas | **ABIERTO**. `1a7e892` corrigió por revisión una etiqueta del tamaño del efecto. | Mutantes `ddof=0` y signo invertido: 595 en verde. **Ojo**: `_paired_stats` y `_normal_two_tail_p` son código muerto; hay que retirarlas *antes* de escribirles pruebas |
| T-4 | Seudónimo del CSV adivinable | ✅ **RESUELTO** | HMAC con clave y `ambito` obligatorio. Hash sin clave: fallan 3 pruebas; clave constante: 5; ámbito ignorado: 6 |
| E-1 | Conexión retenida durante la generación | **ABIERTO**, y con la propuesta corregida (§3, R2-5) | Medido contra Postgres local |
| E-2 | bcrypt en el event loop | **ABIERTO** | 0 `to_thread` o `run_in_executor`; bcrypt(12) tarda 167 ms |
| E-3 | Bundle con el panel dentro | **ABIERTO** | El panel es el 53,3 % del JS del estudiante; con `React.lazy`, el JS inicial baja de 364 a 170 KB gzip. Los SVG del avatar no cambiaron: redondear coordenadas ahorra 288 KiB |
| E-4 | N+1 y exportaciones con OFFSET + COUNT | **ABIERTO** | Con 100 000 filas: 11,67 s frente a 0,15 s paginando por clave (×78) |
| E-5 | Repintado por token | **ABIERTO** | 300 repintados de la barra lateral por cada 300 tokens; con `useShallow`, 0 |
| A-1 | Sobre SSE sin contrato | **ABIERTO**. Hay además un segundo productor del sobre en `session_router.py:43-60` | Lectura |
| A-2 | Repositorios para medio backend | **ABIERTO**, 0 % de avance | 85 `select(` en servicios, igual que antes; la regla de privacidad nueva de la bitácora se escribió en un servicio |
| A-3 | Router con repositorio dentro | **ABIERTO** | `session_router.py:341-446` |
| A-4 | Transacciones sin dueño | **ABIERTO** | Los commits en servicios pasan de 31 a 33 |
| A-5 | Sin capa de API en el frontend | **ABIERTO**, con una semilla | `types/admin.ts` es una copia a mano de un schema, para 1 de 8 páginas. R-2 tuvo que añadir el campo en dos tipos por separado |
| A-6 | El stream se salta los interceptores | **PARCIAL** | El mensaje ya vuelve al cuadro, pero el 401 y el 403 siguen sin tratarse |
| A-7 | Archivos dios | **EMPEORADO** | Los archivos de más de 1 000 líneas pasan de 12 a 13; `chat_service` de 1 017 a 1 242 líneas |
| A-8 / A-9 / A-10 | Centinelas por subcadena · rol escrito a mano · `Settings` en `pages/` | **ABIERTOS** | — |
| C-1 | Cuatro enmascarados de correo | **PARCIAL** | El backend tiene una sola regla en `core/enmascarado.py` (una mutación la rompe y fallan 2 pruebas). La copia del frontend sigue igual |
| C-2 | Errores sin tildes | **ABIERTO**: 36, los mismos | R-4 reescribió `login` y dejó «Credenciales invalidas» a 20 líneas de sus propios 429 bien escritos |
| C-3 | `formatDateTime` ×9 | **PARCIAL** | 4 páginas adoptaron `utils/formatoDeFechas.ts`; quedan 6 copias; `SessionDetail.tsx` sigue sin la guarda de fecha inválida |
| C-4 | Diálogos sin trampa de foco | **PARCIAL** | De 8 archivos queda 1: `Config.tsx`, con los dos diálogos de la detección de riesgo |
| C-5 | Comando de formato roto | **EMPEORADO**: de 48 a 50 archivos | Dos pruebas nacieron sin formatear; el comando de `CLAUDE.md` sigue cortándose en el primer paso |
| C-6 | Helpers duplicados | **PARCIAL** | `_hash16`/`_sha16` quedaron absorbidos en `seudonimo()`; `_client_ip` sigue con 9 definiciones y 8 copias en línea |
| Q-1 | `_reveals_identity` sin prueba | **ABIERTO** (§3, R2-3) | Mutación: 595 en verde, y la ruta real entrega la identidad |
| Q-2 | Cron L2 sin prueba | **ABIERTO** | Hoy funciona, ejecutado contra PostgreSQL 18.1, pero nada lo vigila |
| Q-3 | CI sin base de datos | **ABIERTO** | Verificado a mano: las 12 migraciones aplican y se revierten, y `alembic check` no da diferencias |
| Q-4 | e2e fuera del CI | **ABIERTO**, y son ya 121 pruebas | No se pueden reproducir desde cero (CAL2-04) |
| Q-5 | Contraste en el lado del estudiante | **PARCIAL** | El panel se arregló; el check-in, el rechazo del consentimiento y la fuerza de contraseña siguen igual, y la causa raíz (`render.tsx:72`) intacta |
| Q-6 / Q-7 | Reversiones en los e2e · falso negativo fijado | **ABIERTOS** | Los archivos son idénticos a los de `6998fe5` |

**Estados por eje, contando todos los IDs de la ronda 1:**

| Eje | Resueltos | Parciales | Abiertos | Empeorados | Obsoletos |
|---|---|---|---|---|---|
| Seguridad | 5 | 1 | 5 | 0 | 2 |
| Calidad | 1 | 3 | 12 | 1 | 0 |
| Consistencia | 0 | 5 | 7 | 1 | 2 |
| Código muerto | 1 | 3 | 43 | 1 | 1 |
| Arquitectura | 0 | 1 | 10 | 1 | 0 |
| Rendimiento | 0 | 0 | 24 | 0 | 0 |

Siguen abiertos, con su severidad de la ronda 1:

- **Seguridad**: SEG-07 (reiniciar la contraseña no invalida las sesiones), SEG-08 (sin cabeceras de seguridad), SEG-09 (notas clínicas sin tope ni retención), SEG-11 y SEG-13.
- **Código muerto**:
  - `LLM_FLAVOR` y `is_mabel_gemma4()`, con `DEPLOY_RUNBOOK.md:133` mandando todavía configurarla en producción;
  - `SurveyResponseRepository`, cuyas consultas no aplican el filtro de consentimiento;
  - los cinco métodos muertos de `EmpathyRatingRepository`;
  - los tres scripts huérfanos;
  - los 42 tokens CSS;
  - la regla PWA de `/tts|/asr|/voice`.

---

## 5. Hallazgos nuevos de severidad media y baja

**Arquitectura**
- **ARQ2-03** (MEDIA, M): `chat_service.py` absorbió cinco responsabilidades nuevas: el freno de bucles, el rastro de turnos fallidos, el historial de ajustes del check-in, el renombrado y los ganchos del límite. El freno de bucles protege solo 1 de las 3 llamadas al modelo: el saludo, que lleva las líneas de crisis, queda sin él. Propuesta: un `ProveedorConFreno(LLMProvider)` en `services/llm/` y un `SessionService` separado, *después* de ARQ2-02.
- **ARQ2-04** (MEDIA, S-M): `core/limites.py` es el primer módulo de `core/` que importa FastAPI (`:62`). Construye respuestas 429 y sus 13 llamadas están repartidas en 3 módulos, con una interfaz de dos pasos (`espera()` + `anotar()`) que solo es atómica sin un `await` en medio. Uvicorn 0.41 toma `WEB_CONCURRENCY` como número de workers. Si alguien lo define en Railway, los límites se multiplican por N sin ningún error, y el desbloqueo al recuperar la contraseña (la mitigación que el PO aceptó) solo limpia el worker que atendió la petición. Propuesta: un `AlmacenDeLimites(Protocol)` con una sola operación atómica, la traducción a HTTP fuera de `core/`, y un aviso en el `lifespan` si hay más de un worker.
- **ARQ2-05** (MEDIA, S): los vocabularios cerrados (estados, motivos, roles) se tipan con `Literal` en las peticiones pero como `str` en las respuestas. Generar hoy los tipos TypeScript desde OpenAPI **empeoraría** el contrato. Primero hay que crear alias `Literal` compartidos en `schemas/`.
- **ARQ2-06** (MEDIA, S): 18 afirmaciones de la documentación que el código desmiente (§10).

**Consistencia**
- **CON2-02** (MEDIA; decisión del PO): la regla de idioma dice a la vez «el dominio nuevo, en español» y «sigue el idioma del módulo», y las dos cláusulas chocan en el caso más común: meter un concepto nuevo en un módulo antiguo en inglés.
  - Las funciones que mezclan idiomas pasan de 29 a 39 en Python y de 35 a 58 en TypeScript, y ninguna se ha corregido.
  - Ejemplo verificado: R-4, el primer commit de código escrito ya con la regla, metió `segundos`, `FALLOS_DE_INICIO.espera()` y `.anotar()` dentro de `login()` y `forgot_password()`, dos funciones en inglés de un módulo en inglés (`auth_router.py`).
  - No es un defecto que haya que corregir a ciegas: falta fijar qué cláusula manda (§8). Con la precedencia decidida, bastaría una prueba de trinquete con el clasificador AST de esta auditoría.
- **CON2-03** (BAJA): dos exclusiones de herramientas se justifican con un estado que ya no existe. El CI excluye `scripts/`, que ya pasa limpio, y ESLint desactiva Prettier por ocho archivos del panel que ya están formateados. El obstáculo real son tres archivos del estudiante.
- **CON2-04** (BAJA): hay 188 tamaños tipográficos fraccionarios, en contra de la regla de `CLAUDE.md`, y la capa compartida añade 5 más.

**Código muerto**
- **MUE2-02** (BAJA; el auditor la marcó MEDIA): `exigir_clave()` está copiada en las cuatro exportaciones y ninguna prueba vigila esas llamadas. No puede dispararse en producción, porque el servicio web no arranca sin `JWT_SECRET`, pero son justo las líneas que mueve una refactorización. Propuesta: un `respuesta_csv()` que la incluya.
- **MUE2-03** (BAJA, S): unas 200 líneas de ramas de render que ningún llamador alcanza: el modo compacto de `Composer`, `TrendIcon` y la variante «verification» de `ConfirmModal`.
- **MUE2-04** (BAJA, S): `varsIgnorePattern: '^[A-Z_]'` silencia cualquier import sin uso que empiece por mayúscula. Así sobrevivió `Card.tsx`, muerto entero. Propuesta: `'^_'`.
- **MUE2-05** (BAJA, S): nunca se ha emitido la acción `update_system_config`, y el filtro de la bitácora la ofrece junto a «Cambio de config»: quien la elige ve cero filas en la pantalla que existe para rendir cuentas. Antes de retirarla, el PO debe confirmar con el usuario de solo lectura que no hay filas históricas con esa acción.
- **MUE2-06** (BAJA, S-M): `ActionsForm` tiene 95 líneas idénticas en Reportes y en la cola de crisis, y el renombrado y el modal de finalizar están duplicados entre Chat y Voz.
- **MUE2-07** (BAJA): restos menores (`@keyframes bar-pulse`, `ROJO_OSCURO`, los SVG de la plantilla de Vite, y un parámetro que `build_system_prompt` ignora).

**Rendimiento**
- **PER2-05** (BAJA): el Resumen lanza 16 consultas agregadas cada 30 s aunque la pestaña esté oculta.
- **PER2-06** (BAJA): la guarda contra respuestas cruzadas de `useListadoAdmin` funciona, pero ninguna prueba la protege (confirmado con un mutante).

**Seguridad**
- **SEG2-03** (BAJA, S): el emisor de tokens de prueba sin contraseña (`backend/scripts/token_de_prueba.py`) viaja en la imagen Docker. **Se verificó que no hay ninguna vía para activarlo en producción**: exige a la vez una base de datos local y `CANONICAL_HOST` vacío. Pero ninguna prueba vigila esas dos guardas en `main()`. Propuesta: excluirlo en `.dockerignore`, sin borrarlo, porque lo usan los e2e.
- Deuda residual de R-1:
  - la lista `_CLAVES_IDENTIFICADORAS` (`audit_service.py:156-165`) es un contrato manual, y cualquier dato personal nuevo que no se añada ahí sobrevive al borrado;
  - `anonimizar_bitacora` sigue buscando también por el correo en claro, un criterio transitorio que habrá que retirar.

**Calidad**
- **CAL2-04** (MEDIA, M): los e2e no se pueden reproducir desde cero, y son la única evidencia de la afirmación WCAG del panel.
  - La contraseña por defecto la rechaza la política vigente desde marzo, y 14 archivos usan el dominio retirado `est.umb.edu.co`.
  - No existe ningún script de siembra.
  - El veredicto depende del orden de las filas: cuatro fallos se debían solo a eso.
  - También depende del volumen: `anillo-de-foco` pasa precisamente cuando no llega a medir el campo.
  - `TESTING_STRATEGY.md:198` afirma que los e2e no escriben en la base, y escriben filas de auditoría en cada corrida.
  - Propuesta: `backend/scripts/sembrar_e2e.py`, idempotente.
- **CAL2-05** (BAJA, S): tres guardas nuevas tienen prueba como función suelta, pero no en su cableado: `exigir_clave` ×4, `es_de_riesgo` (siempre `True` → 595 en verde) y el título sin historial, una promesa de privacidad de `CLAUDE.md` sin prueba explícita.

---

## 6. Lo que NO hay que hacer

**Sigue vigente de la ronda 1**:
- no optimizar el cron L2 (necesita una prueba, no una optimización);
- no virtualizar las tablas del panel;
- no diferir las rutas del estudiante (con el panel fuera, su chunk queda en 170 KB gzip);
- no tocar `useLlmPrewarm`, la caché de `system_config` ni la de `/llm/health`;
- no optimizar el motor de guardrails;
- no borrar índices sin mirar antes `pg_stat_user_indexes` en producción;
- no crear el índice de triaje antes de ~50 000 eventos;
- no auto-hospedar las fuentes ni añadir `GZipMiddleware`;
- no reescribir `metrics_service.py` entero.

**Nuevo en esta ronda:**

- **No añadir workers, réplicas ni `WEB_CONCURRENCY`.** Ahora hay tres motivos: multiplican los pools de 15 conexiones contra el mismo Postgres, multiplican los límites de R-4 que viven en memoria, y rompen el desbloqueo al recuperar la contraseña.
- **No llevar el limitador a Redis ni a Postgres conservando `espera()` + `anotar()`.** Con un `await` en medio se pierde la atomicidad; hace falta una operación única. Tampoco hay que optimizarlo: cuesta 0,31 µs y ocupa 41 MB como máximo, en su tope de 50 000 claves.
- **No generar los tipos TypeScript desde OpenAPI** antes de poner `Literal` en los schemas de respuesta (ARQ2-05). **No completar `types/admin.ts` copiando a mano**: serían terceras copias sin verificación.
- **No partir `chat_service.py` por rangos de líneas.** Primero las operaciones atómicas de ARQ2-02, después la separación por responsabilidad.
- **No sacar `anonimizacion.py` ni `enmascarado.py` de `core/`**: su sitio está justificado por la dirección de la dependencia. El único fuera de lugar es `limites.py`.
- **No migrar Dashboard, Métricas ni Configuración a `useListadoAdmin`**: no son listados. De la capa compartida solo les falta `BannerDeError` y el formato de fechas.
- **No fundir** los vocabularios de estado de Reportes, Eventos y Usuarios. **No poner `role="img"` a ciegas**: solo donde el `aria-label` sustituye al contenido visible.
- **No retirar `workbox-window`**: es una dependencia *peer* obligatoria de `vite-plugin-pwa` 1.3.0. Fue un falso positivo de la ronda 1.
- **No escribirles pruebas a `_paired_stats` ni a `_normal_two_tail_p`**: son código muerto, y hay que retirarlas primero.
- **No retirar** `token_de_prueba.py` del repositorio, ni `enmascarar_correos_de_la_bitacora.sql`, que es el remedio si se restaura una copia de seguridad anterior al 22 de septiembre. Tampoco `limites.vaciar()`, que es el gancho de las pruebas.
- **No meter los e2e en el CI tal como están.** Sin siembra y con dependencias del orden de las filas darían fallos ajenos al código, y enseñarían a ignorar el CI por segunda vez.
- **No arreglar R2-2 añadiendo Postgres**: son dos variables.
- **No activar `color-contrast` en `render.tsx`**: jsdom no resuelve variables CSS. La vía es medir los usos en `tokens-de-color.test.ts` y el contraste en los e2e.
- **No «arreglar» `anillo-de-foco` poniéndole un contorno al campo de mensaje**: el diseño marca el foco en el contenedor, y lo que falla es la heurística de la prueba. Sí conviene que una persona juzgue ese anillo, que al 18 % de opacidad queda en 1,38:1 sobre blanco.
- **No renombrar identificadores ni pruebas solo por idioma** (regla del PO). **No reformatear `alembic/versions/`**: va con `per-file-ignores`.
- **No cachear los seudónimos** (1,3 µs por llamada), no reducir la frecuencia del freno de bucles (≤ 87 µs por evento) y no precomprimir en brotli antes de resolver E-3.
- **No rotar `JWT_SECRET`, no volver a discutir R-3 y no pasar los límites a por-IP**: son decisiones del PO.

---

## 7. Plan de trabajo

**Tanda 0: minutos, y protege todo lo que viene después**
1. **R2-2**: `env:` a nivel de job en `ci.yml`, `ruff check app tests scripts` y `--max-warnings=20` como techo.
2. **PER2-03**: desempatar por `id` en la bitácora.
3. **PER2-04**: `max_length=8` en `focus`.

**Tanda 1: el contrato D-29 y el consentimiento (S-M)**
4. **R2-1**: tamaño mínimo de grupo en las salidas por grupo que tocan eventos de seguridad.
5. **R2-3**: las pruebas de `_reveals_identity`, `list_events`, el PATCH, `require_consent` y `get_consent_status`.
6. **SEG-10**: `view_student_identity` en la ficha que abre el revisor, y la corrección en `CLAUDE.md`.

**Tanda 2: el pool (S)**
7. **R2-5**: tres `commit()` más `pool_pre_ping` y `pool_recycle`.
8. **E-2**: `asyncio.to_thread` en las llamadas a bcrypt.

**Tanda 3: lo que la tesis necesita (M)**
9. **R2-4 / T-1**: `model_name` en el Protocol, reconstrucción de la atribución desde la bitácora (los dos periodos del piloto) y la documentación de qué elige el motor. Recalibrar `llmWait.ts` para los arranques en frío del fine-tune (88 y 139 s medidos).
    - **R2-6**, en la misma tanda: decidir cómo llega la regla de identidad al fine-tune (§8) y medirlo con el caso de `432e7c3` contra `mabel_gemma4`.
10. **T-3**: retirar primero `_paired_stats` y `_normal_two_tail_p`, y después las pruebas numéricas de `_ci95` y `_compute_paired_block`.

**Tanda 4: el flujo del estudiante (S)**
11. **ARQ2-01**: el saludo sin historial.
12. **ARQ2-02**: operaciones atómicas en `SessionRepository`.

**Tanda 5: coherencia del panel (M)**
13. **CON2-01 / MUE2-01**: cerrar la capa compartida, empezando por el Resumen.
14. **CAL2-03**: las dos violaciones WCAG, y corregir en `ADMIN_PANEL.md` §13 «21 estados» → 19 y «4,06:1» → 3,87:1.
15. **C-4**: los dos diálogos de `Config.tsx`.

**Tanda 6: el peso de la primera visita (S)**
16. **E-3**: `React.lazy` en las 9 importaciones del panel, SVGO sobre las capas del avatar y quitar la precarga de las 8 bocas en Home. La primera visita baja de ~1,43 a ~0,86 MB.
17. **E-5**: `useShallow` en los cuatro suscriptores sin selector y `memo` en `Markdown`.

**Tanda 7: barreras contra la deriva (S)**
18. **C-5**:
    - `per-file-ignores` para `alembic/versions/`;
    - `ruff format .` en un commit aislado de los 50 archivos;
    - `ruff format --check .` en el CI;
    - corregir el comando de `CLAUDE.md` y de `LOCAL_DEV_SETUP.md`.
19. **C-2 + CON-05**: las 20 cadenas sin tildes, `validar_contrasena` extraído, y una prueba que recorra los `detail=`.
20. **MUE2-04**: `varsIgnorePattern: '^_'`. **CON2-02**: el trinquete de idioma, en cuanto el PO fije la precedencia.

**Tanda 8: limpieza (S)**
21. Los cinco retiros de mayor beneficio y menor riesgo:
    - `LLM_FLAVOR` e `is_mabel_gemma4()`, con sus seis documentos;
    - las dos copias con el defecto de accesibilidad;
    - `SurveyResponseRepository`;
    - las tres ramas de render muertas y `Card.tsx`;
    - los tres scripts huérfanos.

    En total, ~990 líneas de código muerto y ~825 de duplicación.
22. Deriva documental (§10), cada corrección en el commit que toque su código.

**Ciclo siguiente (M-L)**
- Contratos, en este orden: ARQ2-05 → T-2 → A-1 → A-5, con `openapi.json` exportado en el CI.
- La separación de `chat_service` (ARQ2-03) y el puerto del limitador (ARQ2-04).
- La siembra de los e2e (CAL2-04) y un job e2e con `workflow_dispatch` (Q-4).
- Postgres en el CI con las migraciones (Q-3) y la prueba del cron (Q-2).
- Una prueba de trinquete `tests/test_capas.py`, para que los `select(` en servicios solo puedan bajar. Es el mismo patrón que `ESPACIOS_DE_CADA_ARCHIVO`.

---

## 8. Decisiones que necesitan al PO

1. ~~**El proveedor activo.**~~ **Respondida el 24: el cambio a `mabel_gemma4` es intencionado.** De ahí salen tres cosas: E-1 es CRÍTICA, hay que recalibrar `llmWait.ts`, y la tesis tiene que distinguir los dos periodos del piloto (R2-4).
2. **Cómo llega la regla de identidad al fine-tune (R2-6)**: añadirla al prompt fijo, a riesgo de mover el comportamiento entrenado, o un post-filtro de salida que valga para cualquier motor. Conviene decidirlo con el ingeniero de ML.
3. **La precedencia de la regla de idioma (CON2-02).** Una frase basta. Por ejemplo: «en un módulo existente, lo nuevo sigue el idioma del módulo; un concepto de dominio que merezca nombre español va a un módulo propio». O la contraria.
4. **El vocabulario de los estados de un evento de seguridad (CON2-01)**: «Activo / Revisado / Resuelto» o «Sin revisar / En revisión / Resuelto». Hoy la cola de crisis y el Resumen dicen cosas distintas del mismo evento.
5. **El umbral k de R2-1**: 5 es lo habitual en supresión de celdas pequeñas. La alternativa es no admitir el filtro por grupo en las salidas de seguridad.
6. **`update_system_config` (MUE2-05)**: confirmar con el usuario de solo lectura que no hay filas históricas antes de retirarla.
7. **El derecho de supresión.** `DELETE /users/me/messages` sigue sin un botón en Ajustes. Viene de la ronda 1 y sigue siendo una decisión de producto, no código muerto.

---

## 9. Notas de verificación

**Lo que verifiqué yo, además de los auditores:**
- R2-1: la cadena completa. El administrador asigna el grupo, la pestaña de seguridad lo filtra y no hay ningún umbral.
- R2-2: lo reproduje en una copia limpia. Sin variables, 22 errores de recolección y código de salida 2; con ellas, 595 en verde.
- R2-3: las aserciones reales de las pruebas de `require_consent`.
- R2-5 / PER2-01: la posición de los `commit` en `send_message` y en `generate_greeting`.
- ARQ2-01 y ARQ2-02: los dos extremos, servidor y cliente.
- CON2-01: las etiquetas de las dos pantallas.
- CON2-02: el ejemplo de R-4.
- MUE2-01: la copia sin `role="img"` y el arnés que solo lee violaciones.
- MUE2-02: las cuatro llamadas y la prueba que la sustituye.
- PER2-03: el orden y la paginación.
- PER2-04: el tipo del campo.
- La calibración de `llmWait.ts` sobre Gemini.
- R2-6: el prompt que se usa con `mabel_gemma4` y la ausencia de la regla de identidad en él.

**Correcciones a la ronda 1** (la del 20, incluida mi propia parte):
- **Mi propuesta para E-1 estaba incompleta** (PER2-01): el `commit` tiene que ir inmediatamente antes del modelo, fuera del `if`, y también en el saludo.
- **`workbox-window` no se debía retirar**: es una *peer* obligatoria.
- **`require_consent` no estaba protegido**: la mutación de entonces era demasiado burda.
- **PER-08** baja a MEDIA: un timeout es una sola llamada, no «hasta 72 minutos».
- **PER-10**: el titulado no retiene la conexión.
- **PER-14** baja de ALTA a BAJA: el trabajo de cadenas son 5,5 ms por respuesta.
- **CON**:
  - había 6 `eslint-disable`, no 0;
  - las copias en línea de `_client_ip` eran 8, no 1;
  - los `detail=` son 95 y no 83, porque el grep de la ronda 1 no veía los multilínea.
- **Código muerto**: tres alcances se midieron cortos (DUP-03, DUP-06 y DUP-09). Por eso el total retirable sube de ~1 208 a ~1 815 líneas sin que el código haya empeorado en esa medida: en el código real se retiraron unas 75 líneas y entraron unas 40.

**Correcciones a esta ronda:**
- **R2-1 sube a CRÍTICA**: la condición que el auditor ponía para no hacerlo, que ya existiera un grupo pequeño, no hace falta, porque el administrador puede crearlo.
- **MUE2-02 baja a BAJA**: el servicio web no arranca sin `JWT_SECRET`, así que el CSV truncado no puede darse en producción. El auditor de calidad llega a la misma conclusión en CAL2-05.
- **E-1 vuelve a CRÍTICA**: el briefing que di a los auditores decía que producción corre Gemini, y eso dejó de ser cierto el 21 a las 20:37 UTC. El PO confirmó el 24 que es intencionado. Los auditores lo calcularon con Gemini e incluyeron aparte el escenario con Modal, que es el que aplica.
- **R2-6 la encontré yo al consolidar**, porque ningún auditor podía verla con la premisa de Gemini: comprobé qué prompt devuelve `build_system_prompt` para el motor activo y dónde vive la regla de `432e7c3`.

**Escrituras fuera del scratchpad** (todas declaradas por los propios auditores):
- `vite build` creó y vació `frontend/node_modules/.vite-temp/`, una ruta que Git ignora.
- `uv` creó un enlace `~/.local/bin/python3.11` que se retiró en el acto.

El repositorio quedó intacto. El único cambio pendiente en el árbol es mío: el índice de `docs/README.md` que añadí el día 20 y nunca se commiteó, más la entrada de este documento.

---

## 10. Anexo: deriva documental

Estas son las afirmaciones que el código desmiente, con la línea del documento y la evidencia. Corregir cada una en el commit que toque su código.

| Documento | Dice | La realidad |
|---|---|---|
| `CLAUDE.md:20` | Cambiar de dominio solo necesita `CORS_ORIGINS` y dos registros DNS | También dependen del dominio `EMAIL_FROM` (`config.py:77`), la redirección (`CANONICAL_HOST`/`REDIRECT_HOSTS`) y el enlace de recuperación de contraseña |
| `CLAUDE.md:82`, `:116-117` | El motor lo elige `LLM_PROVIDER`; `LLM_FLAVOR` en producción es `mabel_gemma4` | Manda `system_config.llm_provider_active`, y el entorno es solo respaldo; `LLM_FLAVOR` no la lee nada |
| `CLAUDE.md:18`, `:61`, `:95` | LLM primario = Mabel-Gemma4 en Modal; `GeminiAdapter` = «legacy fallback» | Vuelve a ser cierto desde el 21 de septiembre (confirmado por el PO el 24), pero entre mayo y el 20 el «legacy fallback» sirvió todo el tráfico, y la tesis tiene que distinguir los dos periodos (R2-4). Además, lo que elige el motor está mal descrito (fila anterior) |
| `CLAUDE.md`, sección Roles | «every read is audited as `view_student_identity`» | La ficha se audita como `view_user` (SEG-10) |
| `CLAUDE.md:70`, `:76` | `pages/` son componentes de ruta, y `Settings` es uno; `roles.ts` es «single source» con `STAFF_ROLES` | `/settings` redirige a `/home`; `STAFF_ROLES` no la importa nadie |
| `CLAUDE.md:40`; `LOCAL_DEV_SETUP.md:171` | `ruff check . && ruff format .` | El primer paso sale con 37 errores y el segundo nunca se ejecuta (C-5) |
| `CLAUDE.md` (fase 10) y `ADMIN_PANEL.md` §13 | El panel verificado en WCAG 2.2 AA, «21 estados», «sin ninguna violación»; `--ink-400` a 4,06:1 | La red mide 19 estados con axe; hay 2 violaciones en estados alcanzables (CAL2-03); `--ink-400` da 3,87:1 |
| `DEPLOY_RUNBOOK.md:133` | «`LLM_FLAVOR` = `mabel_gemma4`… NO usar `generic` en prod» | La variable es inerte |
| `BACKEND_SERVICES.md:12`, `:16`, `:18` | «Patrón estricto de capas»; el repositorio «nunca commitea» | 85 `select(` en servicios y 7 en routers; 4 commits en repositorios |
| `BACKEND_SERVICES.md:556-606` | `get_llm_provider() -> LLMProvider` lee `settings.LLM_PROVIDER`; los prompts `MABEL_SYSTEM_PROMPT` y `_build_system_prompt_generic` | Es async, devuelve `(LLMProvider, str)` y consulta primero la base; esos dos símbolos no existen |
| `BACKEND_SERVICES.md:659-680` | Tabla de `config.py` con 87 líneas | 149 líneas; faltan 7 variables, entre ellas `EXPORT_PSEUDONYM_KEY` y las del correo |
| `BACKEND_SERVICES.md:345`, `:433`, `:458`, `:818` | `update_system_config`; `_hash16`; `AsrService` síncrono | Acción que nunca se emite; helper retirado en `4e84b8e`; servicio que ya no existe |
| `FRONTEND_COMPONENTS.md:11`, `:16`, `:1289` | React 18, Router v6; identificadores TS en inglés; `api/client` con «SSE» | React 19, Router 7; la regla de idioma vigente es otra; el SSE va por `fetch`, fuera del interceptor |
| `FASES_IMPLEMENTACION.md:268-270`; `README.md:28` | «Cero pruebas», «no existe `.github/workflows/`», «GitHub Actions — pendiente» | 595 + 371 + 121 pruebas y `ci.yml` con tres jobs |
| `TESTING_STRATEGY.md` §1, §5, §7, §9 y `:198` | «pytest NO instalado», «sin GitHub Actions»; dos conteos que se contradicen dentro del mismo documento; «nada escribe en la base» | Todo desfasado; los e2e escriben filas de auditoría en cada corrida |
| `FRONTEND_COMPONENTS.md:3`, `BACKEND_SERVICES.md:3` | «Alineado al 2026-05-24» / «al 2026-09-14» | Documentan contenido del 22 y del 23 de septiembre |

El verificador `scripts/verify_docs.py` da hoy 46 avisos y sigue como `continue-on-error` en el CI. Merece depurar sus falsos positivos conocidos y convertirlo en bloqueante.

---

*Esta auditoría es de solo lectura: no se modificó ningún archivo del proyecto para producirla. Los informes completos de cada eje, con sus scripts de medición y sus matrices de mutación, están disponibles a petición mientras dure la sesión.*
