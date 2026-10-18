# Auditoría de código — ronda 3 (2026-09-27)

> **Para**: el agente desarrollador y el PO.
> **De**: revisión estructural coordinada por el rol de arquitectura. Es la tercera pasada del equipo de seis ejes, después de `AUDITORIA_CODIGO_2026-09-20.md` y `AUDITORIA_CODIGO_2026-09-24.md`.
> **Anclaje**: `35d052a`, HEAD de `release/testing` del 2026-09-27. Tiene **el mismo código** que `origin/master` (`40f3087`), que es lo desplegado, y solo le suma dos commits de documentación de OpenSpec (§9).
> **Línea base**: `ce56fbc`, la de la ronda 2. Entre las dos hay 88 commits (47 sin contar merges) y 9 cambios de OpenSpec archivados (① a ⑧, más ①b). Sin contar pruebas, `backend/app` pasa de 16 747 a 18 061 líneas y `frontend/src` de 44 810 a 46 425. Los archivos de prueba del backend pasan de 25 a 67.
> **Modo**: solo lectura. Todo se ejecutó sobre copias de `35d052a` y `ce56fbc` en el scratchpad, con PostgreSQL efímeros y modelos falsos. Las dos únicas escrituras fuera del scratchpad están declaradas en §8.
> **Estado vigente**: este documento sustituye al del 24 como fuente del estado de cada hallazgo. Los dos anteriores conservan el detalle de sus rondas.

---

## 0. Cómo usar este documento

Si solo lees una sección, lee la §3: es lo que hay que hacer **antes del 8 de octubre**, cuando entran los 30 estudiantes.

Estados, severidades y costes son los de las rondas anteriores. «Diferido» quiere decir que el hallazgo está asignado a uno de los cambios ⑨-⑯, que el PO dejó para después del estudio. Que siga abierto no es un hallazgo nuevo. Los hallazgos nuevos llevan el prefijo de su eje seguido de «3»: ARQ3-, CON3-, MUE3-, PER3-, SEG3-, CAL3-.

Las marcas de «cerrado» de OpenSpec y del plan se trataron como afirmaciones de quien implementó. **Cada «resuelto» de este documento está verificado en el código de `35d052a`**, y en las guardas, por mutación en memoria.

---

## 1. Diagnóstico

**①-⑧ hicieron lo que prometían, y está demostrado:**

- El CI de backend vuelve a proteger los merges: se reprodujeron sus tres jobs en una copia limpia y pasan.
- **En calidad, las pruebas matan 148 de 162 mutantes**, frente a 47 de 63 en la ronda 2.
- **En seguridad, mueren 104 de 111 mutaciones.**
- El pool de conexiones aguanta 60 de 60 mensajes a la vez sin ninguna conexión abierta mientras se espera al modelo. En la ronda 2 fallaba el 16.º.
- Un inicio de sesión ya no congela el servidor: de 1 442 ms a 66 ms con 30 a la vez.
- El panel salió del JS del estudiante: de 364 a 173 kB.
- El código muerto bajó de ~990 líneas a ~160, con pruebas que impiden que vuelva.
- La documentación dice la verdad en casi todo lo que decía mal.

**La estructura se quedó donde estaba, a propósito.** Contratos, capas, archivos grandes y convenciones son ⑨-⑯, para después del estudio. Aun así, el código nuevo la tensó un poco:
- `chat_service.py` crece de 1 242 a 1 499 líneas;
- el sobre del SSE pasa de 9 a 11 claves sin esquema;
- la duplicación sube de ~825 a ~865 líneas.

**Esta ronda encontró una vía que ninguna anterior vio: un solo reporte de mensaje le revela al administrador quién es el estudiante y todo su historial de crisis** (SEG3-01, CRÍTICA). Ya existía en `ce56fbc`. Hoy la base solo tiene datos de prueba, pero desde el primer reporte de cualquier participante del estudio queda expuesto. **Mientras no se cierre, el sistema no está listo para el estudio.** El arreglo es de coste S-M y está acotado.

---

## 2. Notas

### Por eje

| Eje | 20-sep (`6998fe5`) | 24-sep (`ce56fbc`) | **27-sep (`35d052a`)** | Qué movió la nota |
|---|---|---|---|---|
| Calidad verificable | 5 | 6 | **8** | El CI funciona, la matriz de mutación es mucho más fuerte y las e2e pasan 135 de 138 contra una base sembrada |
| Código muerto | 5,5 | 6 | **7,5** | ⑧ retiró de verdad casi todo el código muerto y dejó trinquetes; la duplicación, diferida, crece un poco |
| Rendimiento | 5 | 5 | **7** | E-1, E-2 y E-3a cerrados y medidos; lo nuevo cuesta poco. Quedan tres hallazgos medios |
| Seguridad y privacidad | 4,5 | 7,5 (6 con lo que se sabe hoy) | **7** | Todo lo prometido aguanta por mutación, pero aparecen SEG3-01 y SEG3-02, que ya estaban en `ce56fbc` |
| Arquitectura | 6 | 5,5 | **6,5** | Seis hallazgos resueltos con mutación; lo diferido crece un poco |
| Consistencia | 5 | 6 | **6,5** | Los estados de un evento, unificados; el formato deja de empeorar; la mezcla de idiomas crece mucho más despacio |

**Salud media de los seis ejes: 7,1/10**, frente a 6,0 el 24 de septiembre.

### Organización global: 7,5 → **8**

Sube medio punto por la higiene:
- el CI que protege de verdad;
- las dependencias fijadas con hashes;
- los trinquetes de configuración, contraste, espacios de seudónimos y vocabulario de roles;
- el código muerto retirado;
- la documentación alineada.

No sube más porque los tres puntos estructurales siguen casi donde estaban, por decisión del PO:

| Lo que faltaba para un 10 | 24-sep | 27-sep |
|---|---|---|
| (1) Simetría de capas, con la regla escrita igual a la real | 0 % | **~15 %**: la regla se reescribió con cifras y la primera escritura nueva fue al repositorio. La asimetría sigue: 84 `select(` en servicios y 16 escrituras fuera de repositorios, de las que el documento reconoce 5 |
| (2) Contratos ejecutables en las fronteras | ~5 % | **~15 %**: el saludo tiene `response_model`, 6 pruebas leen el otro lado de una frontera, y el build comprueba que el panel no entre en la carga del estudiante. En contra: el sobre del SSE ganó 2 claves sin esquema |
| (3) `pages/` significa ruta, y los archivos tienen techo | ~5 % | **~5 %**: 13 archivos de más de 1 000 líneas, que suman 430 más, y 8 aristas invertidas donde había 7 |
| (4) Una sola forma de hacer cada cosa | Parcial | **Parcial, mejor**: los estados de un evento tienen una sola fuente; las píldoras, la severidad y las fechas siguen repartidas (⑬) |
| (5) Herramientas que muerdan | Peor de lo creído | **Bien**: CI, *locks* y trinquetes. Falta que el CI compruebe el formato |
| (6) Documentación que no mienta | Parcial | **Casi**: 15 de las 18 afirmaciones falsas del 24 están corregidas; aparecieron 5 nuevas (§10) |

---

## 3. Antes del 8 de octubre

### Bloque rojo

#### R3-1 · Un solo reporte le revela al administrador la identidad del estudiante y todo su historial de crisis
**CRÍTICA** · **Coste S-M** · Verificado por mí en el código y reproducido por el auditor con las rutas reales como `admin`

**La cadena:**
1. Al reportar una respuesta de Mabel, `report_service.py` crea en la misma transacción un evento `user_report` con el `user_id` de quien reporta y `payload={"report_id": …}`.
2. `_sanitize_payload` (`safety_events_service.py:67`) solo oculta `content`, `message`, `text`, `raw_message` y `admin_notes`. **`report_id` llega al administrador**, y la cola lo rotula «Código del reporte» (`SafetyEvents.tsx:112`).
3. En Reportes, `ReportAdminItem` entrega ese mismo `id` junto al `reporter_id` completo, con enlace a la ficha del estudiante (`Reports.tsx:736`). La hora coincide al microsegundo y el prefijo de la conversación también, así que la unión ni siquiera necesita el código.
4. El CSV de la cola asigna un seudónimo **fijo por persona**. Desde ese único evento se llega a **todos** los eventos de crisis del estudiante, de cualquier día y conversación.

No queda ninguna fila `view_student_identity`, y ninguna prueba vigila esta unión. Se activa con el primer reporte de cualquier participante que tenga algún evento de riesgo.

**Propuesta** (la mínima, del auditor):
- solo para el administrador y solo en los `user_report`, quitar `report_id` y el prefijo de sesión en la cola y en el Resumen;
- quitar los seudónimos de persona y de sesión de esas filas en los CSV de la cola y de Métricas → Seguridad, o sacar esas filas de las salidas del administrador, porque Reportes ya las cubre;
- dos o tres pruebas, con el montaje de su reproducción, que fallen si vuelve cualquiera de las tres llaves.

No cambia lo que ve el revisor ni el flujo del estudiante. Quitar `reporter_id` de Reportes cambiaría la moderación: eso lo decide el PO.

#### R3-2 · Las notas del revisor clínico llegan en claro al administrador
**ALTA** · **Coste S** · Reproducido por el auditor

La cola le entrega al administrador el texto de cada nota (`notes_history`) y la bitácora lo guarda en `details.notes`. Si el revisor escribe el nombre o el correo del estudiante, cosa natural en su trabajo, el administrador lo ve junto al evento. No hay ninguna pauta que le advierta de ello.

**Propuesta**:
- **Hoy y sin código**: avisar por escrito al revisor de que el administrador lee sus notas.
- **Si cabe antes de la congelación**: ocultarle al administrador el texto de las notas, dejando solo que existen y cuándo se escribieron.

#### R3-3 · La correlación por horas: la premisa de la decisión pendiente estaba mal
**Decisión del PO** (§9.bis del plan) · Medido por el auditor, con una simulación basada en supuestos y no en datos reales

La decisión se planteó como un riesgo «con un grupo de una persona». **No hace falta ningún grupo:**
- Sin grupo, el CSV de Uso se invierte con `last_session_at`, que el administrador ve en Usuarios, y da las ventanas de sesión identificadas de cada participante.
- El seudónimo fijo del CSV de la cola agrupa todos los eventos de una persona antes de atribuirlos.

Con los supuestos de la ronda 2, eso atribuye **entre el 60 y el 100 % de las personas con eventos**. Esto es lo que cerraría cada opción:

| Opción de §9.bis | Qué cierra |
|---|---|
| 1 · Aceptar y documentar | Nada |
| 2 · Horas gruesas en las exportaciones por sesión, con grupo | Prácticamente nada: sin grupo, la inversión da lo mismo |
| 3 · Sin grupo en Uso, o k | Prácticamente nada |
| 4 · Solo la fecha en los eventos de la cola y del Resumen | Nada, si no incluye el CSV de la cola. Si lo incluye, baja al 10-35 % por persona |

Llegar cerca de 0 exige además quitar el seudónimo fijo de ese CSV o engrosar las horas del lado identificado: Uso, `last_session_at` y la bitácora. **Ninguna opción toca R3-1 ni R3-2**, que no dependen de la hora.

### Arreglos pequeños, con riesgo real para el estudio

| ID | Qué | Arreglo | Coste |
|---|---|---|---|
| **PER3-01** | El correo del inicio de sesión y de la recuperación no tiene tope (`email: str` en `LoginRequest` y `ForgotPasswordRequest`), y el limitador guarda cada correo como clave en memoria, sin límite de tamaño. **Alguien sin cuenta** sube el proceso de 184 a 362 MB con 8 intentos de 20 MB, y esa memoria no vuelve hasta reiniciar. Además, cada intento deja en la bitácora una fila del tamaño del dominio. Con un solo proceso, es un riesgo de caída | `Field(max_length=254)` en los dos esquemas | S (2 líneas) |
| **CAL3-01** | Ninguna prueba fija el umbral del primer freno de bucles (`_REPETICIONES_PARA_CORTAR = 3`): con 2 o con 4, pasan las mismas 2 280 pruebas. Con 2, una respuesta de crisis que insiste en «Llama a la Línea 106» se corta a los 264 de 477 caracteres y pierde el «llama al 123». Es la guarda que más tentación habrá de tocar durante la recogida | Dos pruebas: una respuesta de crisis con dos repeticiones que no se corta, y un bucle de tres que sí | S (~30 min) |
| **ARQ3-03** | Si el modelo termina sin escribir nada y sin error, el turno se cierra con `done`: el estudiante ve una burbuja vacía de Mabel y no queda rastro en `turnos_sin_respuesta`. Los caminos del error (`chat_service.py:963`) y del corte (`:1004`) sí lo tratan | Tratar el texto vacío tras el stream como un turno fallido, con su prueba | S |
| **MUE3-01** | El banco de prompts mide la degeneración con una copia del segundo freno anterior a su ajuste: no excluye las marcas de formato. Si se vuelve a pasar antes del estudio, dará un mensaje de crisis con asteriscos como «el freno dejó pasar una degeneración», y la reacción natural sería endurecer el freno, justo lo que ⑦ descartó | Que `banco_de_prompts.py` importe `_se_esta_deshaciendo` de `vigilancia.py` | S (~10 líneas) |
| **PER3-03** | El Resumen del panel sondea la salud del modelo cada 30 s mientras la pestaña está visible, así que Modal nunca se apaga: unos 5,7 US$ por jornada con la pestaña abierta. No encaja con la decisión de no mantener el modelo encendido | `pollIntervalMs: 0` en el Resumen (una línea). Además, que el PO mire hoy en Modal las horas encendidas por día desde el 21 | S |
| **SEG3-04** (1 de 4) | `new_version_required` no tiene prueba. El día que se publique otra versión del consentimiento, una regresión dejaría seguir sin volver a consentir | Una prueba que lo calcule a partir de una versión vieja | S |
| **SEG3-03** (documento) | `ADMIN_PANEL.md:837-840` documenta un `session_id` en `details` que el código no escribe, y el filtro de la bitácora es una lista negra que no lo quitaría. Quien «alinee» el código con el documento reabre la vía que cerró R-1 | Corregir el documento | S |

**Opcionales**, solo si se abren esos archivos por otro motivo:
- quitar el prefijo «Value error, » de Pydantic en `formatApiError`, que hoy llega a la pantalla del estudiante;
- las seis cadenas sin tildes del editor de líneas SOS (CON3-01), la pantalla que el PO usará antes del estudio;
- cambiar «21 estados» por 20 en `CLAUDE.md`, mencionando las dos violaciones conocidas (CAL3-03).

### Decisiones del PO antes de la congelación (1 de octubre)

1. **El saludo en un arranque en frío** (ARQ3-04 y PER3-02). Los mensajes llevan un latido cada 15 s para no llegar a los 125 s en los que Cloudflare corta, **pero el saludo no**. Como los arranques en frío midieron entre 139 y 201 s, todo saludo que coincida con uno se corta. Además, se sigue generando entero después del corte: en un inicio de clase en frío, 60 generaciones para 30 estudiantes. Y, con historial, entra en las métricas de latencia de la tesis con su tiempo de arranque. `DEPLOY_RUNBOOK.md:419` ya dice que lo decide el PO, pero no figura en §11 del plan. Las opciones, de menor a mayor cambio:
   - mantener el modelo encendido en el horario del estudio, que es la decisión 5 pendiente de su cifra;
   - abandonar la generación cuando el cliente se va;
   - darle latido o SSE al saludo.

   Sea cual sea, **conviene excluir o marcar los saludos en el análisis de latencia de la tesis**.
2. **`max_inputs` en Modal.** En frío, la ráfaga de un inicio de clase supera siempre las 10 peticiones por contenedor. Subir el límite hace que se encolen en el contenedor caliente en vez de abrir otro frío.
3. **El «Step 0» de `TESTING_STRATEGY.md`** (CAL3-02) se declara bloqueante del piloto y «no implementado». Hace falta una decisión escrita: si la aceptación del 26 lo cumple o no.
4. **SEG-13, cinco minutos**: comprobar si el endpoint de Modal acepta peticiones sin clave. Si las acepta, cualquiera con la URL compite con los estudiantes por las ranuras del modelo.
5. **Tres consecuencias de decisiones ya tomadas**, para mirarlas una vez sin re-litigarlas:
   - **Bienestar con un grupo de una persona**, o sin grupo tras invertir el CSV de Uso, le da al administrador las respuestas del check-in de un estudiante identificado: ánimo, sueño y focos como «Pareja» o «Salud». No rompe D-29, que habla de eventos, pero son datos de salud.
   - **El cambio de correo admite cualquier dominio**, así que el administrador podría tomar una cuenta de estudiante a través de la recuperación de contraseña. Es ruidoso (queda rastro y el estudiante pierde el acceso), pero está al alcance del rol.
   - **El rol clínico lo concede el propio administrador** a cualquier cuenta existente.

### Comprobaciones en producción con los primeros mensajes reales

Siguen abiertas en §11 del plan: ③ 7.6, ④ 8.4, ⑤ 7.5, ⑥ 9.6 y ② 9.6. Dos matices de esta ronda:

- En ④ 8.4, comprobar que `meta.model` **empiece por `mabel-gemma4`**. Si ese prefijo se pierde, el tope de fichas, el razonamiento apagado y el recorte del contexto se desactivan sin avisar.
- Cuando el PO aplique el vocabulario de riesgo aprobado (⑦ 5.7), comprobar en solo lectura que producción tiene **exactamente** `VOCABULARIO`. Toda la red de detección mide el vocabulario del código, no el de la base.

---

## 4. Estado de los hallazgos de la ronda 2

| ID | Qué | Estado en `35d052a` | Cómo se verificó |
|---|---|---|---|
| R2-1 | Re-identificación por grupo | ✅ **RESUELTO** | Seguridad y su CSV rechazan `cohort` con un 400, y el Resumen anula sus cinco cifras. Mutación: 7 de 7 |
| R2-2 | CI de backend roto | ✅ **RESUELTO** | Los tres jobs reproducidos en una copia limpia; sin el `env:` de job hay 50 errores de recolección |
| R2-3 | Guardas de identidad y consentimiento sin prueba | ✅ **RESUELTO** | Invertir la guarda de identidad tumba 2 pruebas y dejar pasar sin consentimiento, 16. Sigue sin prueba CAL-03 (reaceptar y reducir el alcance) |
| R2-4 / T-1 | `meta.model` miente | ✅ **RESUELTO** | `model_name` del adaptador que respondió, más `provider` y `corte` |
| R2-5 / E-1 | Pool retenido durante la generación | ✅ **RESUELTO** | 16 de 16 y 60 de 60, sin ninguna conexión abierta mientras se espera: chat con y sin historial, saludo, `/llm/health`, titulado y arranque en frío. Mutación: 12 de 12 |
| R2-6 | Identidad que no llegaba al fine-tune | ✅ **RESUELTO** como segunda red | Filtro de salida en las tres llamadas al modelo; mutación: 8 de 8. Cubre lo que declara (§5) |
| E-2 | bcrypt en el event loop | ✅ **RESUELTO** | Con 30 inicios de sesión a la vez: 1 442 ms → 66 ms. Queda PER3-04 (la conexión retenida durante bcrypt), para después |
| E-3a | El panel en el JS del estudiante | ✅ **RESUELTO** | De 364 a 173 kB comprimidos, y el build lo comprueba |
| ARQ2-01 | Saludo sin historial que se tiraba | ✅ **RESUELTO** | Un saludo por conversación, con turnos firmados |
| ARQ2-02 | Escrituras sobre una foto vieja | ✅ **RESUELTO** | Reproducido contra PostgreSQL 18 efímero; con el arreglo quitado en memoria, el rastro se pierde |
| ARQ2-03a · ARQ2-04a · A-9 | Freno como decorador · aviso de varios procesos · rol escrito a mano | ✅ **RESUELTOS** | Mutación |
| SEG-10 | Ficha auditada como `view_user` | ✅ **RESUELTO** | `view_student_identity` con `source: user_detail`; 3 de 3 mutantes |
| PER2-03 · PER2-04 | Orden de la bitácora · `focus` sin tope | ✅ **RESUELTOS** | Mutación |
| CON2-01a | Estados de un evento | ✅ **RESUELTO** | Una sola fuente. Queda la vista «Lista de eventos» sin prueba (CON3-04) |
| Q-1 · Q-5 · Q-7 · T-3 · CAL2-05 · SEG2-03 | Pruebas y contraste | ✅ **RESUELTOS** | Mutación. Además, axe en Chromium da 0 violaciones en 19 estados del estudiante |
| Código muerto de ⑧ | `LLM_FLAVOR`, `SurveyResponseRepository`, scripts, ramas muertas, `update_system_config` y restos | ✅ **RESUELTOS** | 17 de 55 identificadores, uno a uno; los que protegían algo, por mutación |
| A-6 | El stream se salta los interceptores | 🟡 **PARCIAL** | El 401 y el 403 ya se atienden; la URL base y el token siguen duplicados |
| ARQ2-06 | Documentación desmentida | 🟡 **PARCIAL** | 15 de 18 corregidas; 5 nuevas (§10) |
| SEG-09 | Notas clínicas | 🟡 **PARCIAL** | El tope está; la retención, pendiente del PO. Ver R3-2 |
| C-1 · C-3 · C-4 · C-5 · C-6 | Enmascarado · fechas · diálogos · formato · helpers | 🟡 **PARCIALES** | El formato ya no empeora: ruff 50 → 48, Prettier 25 → 24, ESLint 20 → 19 |
| CAL2-03 | Dos violaciones WCAG en el panel | **ABIERTO** (⑬) | Siguen en el código: son 2 de las 3 e2e que caen |
| Q-2 · Q-3 · Q-4 · Q-6 · CAL2-04 | Cron · base en el CI · e2e fuera del CI · reversiones · siembra | **ABIERTOS** (⑫) | El job e2e de ⑫ nacería en rojo mientras ⑬ no arregle CAL2-03, y esa dependencia no está anotada |
| A-1 · A-7 · A-10 · ARQ2-03b | SSE · archivos grandes · `Settings` · `chat_service` | **EMPEORADOS**, diferidos | Sobre del SSE de 9 a 11 claves; +430 líneas en archivos grandes; una arista invertida más; `chat_service` de 1 242 a 1 499 |
| A-2 · A-3 · A-4 · A-5 · A-8 · T-2 · ARQ2-04b · ARQ2-05 | Capas y contratos | **ABIERTOS** (⑨ y ⑩) | Cifras casi idénticas a las del 24 |
| E-3b · E-4 · E-5 · PER2-05 | Bundle · exportaciones · repintados · sondeo del Resumen | **ABIERTOS** (⑮) | Exportar 100 000 filas de la bitácora tarda 35,9 s, corrigiendo los 11,67 s de la ronda 2 |
| SEG-07 · SEG-08 · SEG-11 · SEG-13 | Sesiones · cabeceras · `session_id` ajeno · endpoint de Modal | **ABIERTOS** (⑭) | SEG-13 conviene comprobarlo antes (§3) |
| CON2-02 | Mezcla de idiomas | **EMPEORADO**, precedencia pendiente del PO | Python 39 → 40 y TS 58 → 64. El ritmo baja mucho: +7 funciones frente a +34 |
| CON-06 · CON-09 · CON-12 · CON-13 | `catch {}` · inyección · `status_code` · `model_config` | **ABIERTOS, sin dueño** en ⑨-⑯ | Hay que asignarlos a un cambio o descartarlos |

---

## 5. Hallazgos nuevos de severidad media y baja

**Arquitectura**
- **ARQ3-01** (MEDIA; solo si se vuelve a Gemini): una respuesta que Gemini bloquea le llega al estudiante como «límite del proveedor alcanzado», porque `"rate" in err_lower` (`chat_service.py:907`) casa con «generate-content» en la URL del mensaje de error del SDK. Reproducido con el SDK real.
- **ARQ3-02** (MEDIA): el Protocol solo ganó `model_name`, y lo propio de cada motor sigue en cuatro sitios fuera de los adaptadores. Uno ya contradice a la fábrica: si se cambia el motor desde el panel, la ficha del modelo mezcla la URL y el tiempo de espera de Modal con el modelo de Gemini (reproducido).
- **ARQ3-05** (BAJA): la regla de capas que reescribió ⑧ tampoco es la real. Hay 16 escrituras a la base fuera de repositorios y el documento reconoce 5; entre las no reconocidas están los borrados de cuentas y de historial.

**Consistencia**
- **CON3-01** (BAJA): ⑥ y ⑦ repitieron el patrón de R-4: cada cambio escribe su texto nuevo con tildes y deja sin tocar el de al lado. Pasa en el mapa de errores del chat, el editor de líneas SOS y los validadores de configuración. C-2 es además más amplio de lo que se contó: hay 14 mensajes de validación de la configuración en inglés y el prefijo «Value error, » llega a la pantalla.
- **CON3-02** (BAJA): dos constantes duplicadas entre frontend y backend sin ninguna prueba que las ate: `MAX_TURNOS_DE_CONTEXTO` (40 frente a 50, a propósito) y el tope de las notas.
- **CON3-03** (BAJA): comentarios que ya no son ciertos. Tres hablan todavía de la píldora «Activo», y de las 25 citas `archivo:línea` del código, 22 caducaron. ①-⑧ citan por nombre, que es lo correcto.
- **CON3-04** (BAJA): ninguna prueba de estados vigila la vista «Lista de eventos» de la cola.

**Código muerto**
- **MUE3-02** (BAJA): la espera del modelo conserva la API de un solo perfil anterior a ⑤ (`thinkingStage()`, `stage?` opcional). Una pantalla nueva que olvide pasar la etapa volvería en silencio al defecto que ⑤ corrigió.
- **MUE3-03** (BAJA): `prompts.py` describe lo contrario de lo que hace, y `.env.example:30` sigue diciendo «8 × 10 s», cuando ahora hay un plazo total de 225 s.
- **MUE3-04** (BAJA): 15 restos sin dueño en el plan. Dos figuran como hechos sin estarlo (`Composer.autoFocus` y el parámetro de `build_system_prompt`), y hay un árbol vacío, `frontend/frontend/src/*/.gitkeep`.

**Rendimiento**
- **PER3-04** (BAJA): el inicio de sesión retiene la conexión mientras bcrypt calcula en el hilo.
- **PER3-05** (BAJA): `/llm/health` hace un ping a Modal por cada sondeo simultáneo, con un cliente HTTP nuevo cada vez.
- **Lo nuevo es barato y lineal**:
  - el filtro de salida cuesta 4-12 ms por respuesta típica;
  - la ventana de retención añade ~1,5 s a la primera palabra a 35 fichas/s, y 9 de 36 respuestas reales llegan enteras al final;
  - el limitador cuesta 0,31 µs por petición y el HMAC 1,3 µs por llamada.
- **La capacidad con Modal**:
  - el pool ya no pone el techo; lo pone Modal, con unos 95 mensajes por minuto por contenedor en caliente (estimado);
  - una clase de 30 tiene de media ~1,2 peticiones en vuelo;
  - el p90 de 13 s que se dio como premisa se midió con el razonamiento oculto encendido, así que hoy debería ser menor.

**Seguridad**
- **SEG3-03** (BAJA): el filtro de la bitácora para el administrador es una lista negra de dos claves. Ver §3 para el documento que invita a reabrirla.
- **SEG3-04**, las otras tres guardas sin prueba: la derivación de la clave de turnos con su etiqueta, la comparación en tiempo constante y los roles que se pueden firmar. El código de hoy es correcto; solo falta la prueba.
- **Verificado sin hallazgo**:
  - los turnos firmados atan conversación, rol y contenido, y un turno de otra conversación u otro usuario no verifica;
  - el filtro de identidad cubre las tres llamadas al modelo, y lo que se guarda es exactamente lo que se mostró;
  - el emisor de tokens ya no viaja en la imagen;
  - las dependencias con hashes cubren el Dockerfile y el CI.

**Calidad**
- **CAL3-02** (MEDIA): la decisión escrita sobre el «Step 0» (§3).
- **CAL3-03** (BAJA): la documentación dice que las dos violaciones de CAL2-03 están en estados «que la red no pinta», y la red sí los mide. Y `CLAUDE.md` dice «21 estados».
- **CAL3-04** (BAJA): el trinquete de contraste no ve un color escrito en hexadecimal ni un texto atenuado con opacidad. Hoy no hay casos.
- **CAL3-05** (BAJA): la cobertura de Vitest se infla hasta el 61,4 % por las importaciones `?raw` del trinquete. La real es 56,6 %, y los guards siguen sin ejecutarse.
- **La e2e `anillo-de-foco.spec.ts:41`** cae por la heurística de la prueba, no por el producto. La marca de foco del cuadro de mensaje es tenue (1,98:1 el borde, 1,38:1 el halo); decidir si basta es cosa del PO.

---

## 6. Lo que NO hay que hacer

Sigue vigente la lista de la ronda 2. Se añaden o cambian estos puntos:

- **No bajar `_REPETICIONES_PARA_CORTAR`** para frenar antes los bucles: con 2 corta respuestas de crisis. Para eso está el segundo freno, que protegen 81 respuestas reales.
- **No endurecer el segundo freno por lo que diga el banco** mientras no importe el criterio de producción (MUE3-01).
- **No quitar `reporter_id` de Reportes para cerrar R3-1**: cambiaría la moderación. Hay que cortar las llaves del lado del evento.
- **No elegir una opción de §9.bis creyendo que cierra la re-identificación.** Con la premisa corregida, ninguna la cierra por sí sola (R3-3).
- **No meter los e2e en el CI (⑫) antes de arreglar CAL2-03 (⑬)**: nacerían en rojo.
- **No «arreglar» `anillo-de-foco` poniéndole un contorno al campo de mensaje.** Lo que falla es la heurística.
- **No alinear el código de la bitácora con `ADMIN_PANEL.md:837-840`**: reabriría la vía que cerró R-1.
- **No reformatear en masa ni renombrar por idioma antes ni durante el estudio.**
- **No añadir workers, réplicas ni `WEB_CONCURRENCY`**, y no subir `pool_size`. Esto se mantiene.

---

## 7. Después del estudio

- **⑨ a ⑯, en el orden del plan.** El más rentable es ⑪ empezando por `ActionsForm`: ya obligó a aplicar dos veces el mismo arreglo en la cola de crisis. Conviene anotar en ⑫ que depende de ⑬.
- **Asignar o descartar lo que no tiene dueño**: CON-06, CON-09, CON-12, CON-13 y los 15 restos de MUE3-04.
- **Pruebas que faltan**: CAL-03 (reaceptar y reducir el alcance), las tres de SEG3-04 y la de CON3-04.
- **ARQ3-01 y ARQ3-02**, cuando se retome el cambio de motor en caliente.
- **SEG3-03 como lista de permitidos**, dentro de ⑭.
- **La precedencia de la regla de idioma (CON2-02)**: sigue pendiente del PO. El ritmo de mezcla bajó, pero no se ha frenado.

---

## 8. Notas de verificación

**Lo que verifiqué yo, además de los auditores:**
- **La rama que va por delante (§9)**: 0 archivos con cambios no integrados en las 8 ramas locales.
- **R3-1**: la cadena completa en el código (`report_service.py`, `_sanitize_payload`, el rótulo de la cola, `ReportAdminItem` y el enlace de Reportes), y la reproducción del auditor con las rutas reales.
- **PER3-01**: los dos esquemas sin tope y el diccionario del limitador.
- **CAL3-01**: ninguna prueba nombra ni fija las constantes del primer freno.
- **ARQ3-03**: los dos caminos que sí tratan el texto vacío y el que no.
- **ARQ3-04**: el latido de los mensajes y la ausencia de latido en el saludo.
- **MUE3-01**: el criterio de `vigilancia.py` frente a la copia del banco.
- **El prefijo «Value error, »**: `formatApiError` no lo quita.

**Correcciones a la ronda 2:**
- **SEG3-01 y SEG3-02 ya estaban en `ce56fbc`** y ninguna ronda los vio. Con lo que se sabe hoy, la nota de seguridad de aquel código habría sido un 6, no el 7,5 que se le dio.
- **Exportar 100 000 filas de la bitácora tarda 35,9 s, no 11,67 s**: aquella medida usaba un índice que producción no tiene.
- **El limitador de R-4 sí tenía un problema**: la ronda 2 contó sus claves, pero no su tamaño (PER3-01).
- **El p90 de 13 s que di como premisa** se midió con el razonamiento oculto encendido.

**Escrituras fuera del scratchpad** (declaradas por los propios auditores):
- Al correr Vitest a través del enlace a `frontend/node_modules` que **yo sugerí en el briefing**, Vitest escribió su caché en `frontend/node_modules/.vite/`. Esa ruta está ignorada por Git y el árbol sigue limpio.
- Para próximas rondas: copiar `node_modules` o fijar el directorio de caché de Vitest al scratchpad.

El repositorio quedó intacto.

---

## 9. Qué rama se revisó

La pregunta de partida fue cuál de `master`, `release/testing` y el trabajo local iba por delante.

| Rama | Punta | Estado |
|---|---|---|
| `release/testing` (local = remota) | `35d052a`, 27-sep 08:50 | **Revisada.** El mismo código que `master` y dos commits más de documentación (el archivado de ⑧) |
| `master` (local = remota) | `40f3087`, 27-sep 08:47 | Lo desplegado. Solo le suma merges |
| `modelo-antes-del-estudio` | 3ac7b54, rama local que nunca se publicó (ese hash solo existe en la copia donde se hizo la revisión) | Integrada con otros hashes (`5805787` y sucesores): 10 archivos ya aplicados, 1 que divergió después y 0 con cambios pendientes |
| `arreglo/identidad-asteriscos` y seis `worktree-agent-*` | 26-sep | Integradas: 0 archivos con cambios pendientes en las ocho |
| Árbol local | — | Limpio |

No existe ninguna rama `master_testing`: se entendió que era `release/testing`.

---

## 10. Anexo: deriva documental nueva

Las 15 afirmaciones corregidas desde el 24 no se repiten aquí. Estas son las nuevas o las que siguen:

| Documento | Dice | La realidad |
|---|---|---|
| `BACKEND_SERVICES.md` (regla de capas) | 5 escrituras fuera de repositorios | Son 16, entre ellas los borrados de cuentas y de historial (ARQ3-05) |
| `CLAUDE.md` (fase 10) y `ADMIN_PANEL.md` §13 | Panel verificado en «21 estados», y las violaciones en estados «que la red no pinta» | La red mide 20, y sí mide esos dos estados: en una base recién migrada, las dos pruebas caen (CAL3-03) |
| `ADMIN_PANEL.md:837-840` · `API_REFERENCE.md:369` | `session_id` en los `details` de tres acciones; lo que devuelve un consentimiento de versión vieja | El código no escribe ese `session_id`, y alinearse con el documento reabriría una vía que cerró R-1 (SEG3-03) |
| `prompts.py` (docstring) · `.env.example:30` | Un solo prompt para los dos motores; «8 × 10 s» | Un prompt por motor; plazo total de 225 s (MUE3-03) |
| `TESTING_STRATEGY.md` | «Step 0» bloqueante del piloto y no implementado | Nadie ha dicho si la aceptación del 26 lo cumple (CAL3-02) |
| `CLAUDE.md`, sección Roles | La correlación por horas es un riesgo «con un grupo de una persona» | No hace falta ningún grupo (R3-3) |
| `useListadoAdmin.ts:164-166` (comentario) | Describe la guarda de carreras al revés | La guarda existe, funciona y ya tiene su prueba |

---

*Esta auditoría es de solo lectura: no se modificó ningún archivo del proyecto para producirla. Los informes completos de cada eje, con sus scripts, sus matrices de mutación y sus reproducciones, están en el scratchpad de la sesión mientras dure.*
