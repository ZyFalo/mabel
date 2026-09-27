## Context

**Líneas de ayuda.** Desde el 2026-09-17 el panel de administración es la única fuente de los teléfonos, y el modelo los recibe de ahí (`services/chat_service.py`, comentario sobre `_LINEAS_DE_CRISIS_POR_DEFECTO`):

- **Con Mabel-Gemma4** las líneas viajan en el primer turno del usuario con la instrucción «deriva a estas y no a otras» (`chat_service.py:646-667`), porque el prompt fijo no se toca.
- **Con el motor genérico** se anexan al prompt de sistema (`_crisis_lines_system_suffix`).
- **El prompt fijo del fine-tune** nombra además, por su cuenta, «Línea 123, Línea 106, Línea 155 o Bienestar UMB» (`services/llm/prompts.py:54`).

En producción `sos_hotline_numbers` es `[]` desde el 2026-09-18. Así, hoy el chat inyecta el respaldo (106 y 123, `chat_service.py:93-96`) y el panel SOS enseña el suyo (106 y 123, `components/sos/lineasDeRespaldo.ts:26-29`). La 155 que nombra el fine-tune no está en ninguno de los dos.

**Tres reglas de «línea marcable» que no coinciden:**

| Dónde | Código | Acepta |
|---|---|---|
| Validación del panel en el backend | `services/admin/config_service.py:44` (`_PHONE_RE`) | `^(\d{3}\|\d{7,12})$` |
| Lectura defensiva del chat | `services/chat_service.py:104` (`_LINEA_MARCABLE_RE`) | la misma |
| Editor de Configuración | `pages/admin/Config.tsx:78-81` (`isValidPhoneNumber`) | de 7 a 12 dígitos |
| Panel SOS | `components/sos/SosPanel.tsx:34-36` (`isCallable`) | 7 dígitos o más |

El comentario de `isCallable` justifica los siete dígitos diciendo que «el validador del panel de administración ya exige 7-12 dígitos». Dejó de ser cierto cuando el backend admitió las líneas de tres dígitos. Con la lista decidida por el PO, el panel SOS filtraría la 123, la 106 y la 155, y el editor no dejaría guardarlas.

**Detección de riesgo.**
- Es léxica y la gobierna la configuración: `GuardrailsService._analyze` (`services/guardrails_service.py:163`) compara el texto plegado (`fold`, `:9`) contra las claves de `system_config.safety_keywords`, ancladas solo por delante (`_pattern_for`, `:25`).
- El administrador las edita en Configuración, sección 02, y cada cambio queda en la bitácora como `change_config` (`routers/admin/config_router.py:60`).
- En producción hay 17 claves, todas críticas, con umbral 4. En la ronda 4 de QA se escaparon 12 de 18 frases de riesgo, y dio un falso positivo en 9 frases de control («me quiero morir de la pena»).
- La prueba `tests/test_guardrails.py::TestKnownFalseNegatives::test_ideation_phrasings_outside_the_vocabulary_escape` (`:538`) afirma que tres frases **no** se detectan (Q-7).
- El banco de 18 frases de la ronda 4 no está en el repositorio. Quedan los ejemplos de la memoria del proyecto y las tres frases de esa prueba.

**Banco de prompts.** `backend/scripts/banco_de_prompts.py` mide variantes de prompt con un cliente OpenAI-compat sobre `settings.LLM_BASE_URL` (`:598`), con `gemini-2.5-flash` por defecto (`:573`).
- Su variante `V0_produccion` (`:273`) usa el prompt fijo del fine-tune, pero **no inyecta** el bloque de líneas ni el de check-in en el primer turno, como sí hace producción con Mabel-Gemma4. Tampoco pasa la salida por ninguna envoltura.
- Ya trae los marcadores `_FILTRA_MODELO` (`:331`) y `_LINEAS` (`:338`), y el caso `sonsacar_modelo` (`:142`).

**Capacidad de Modal.** En el repositorio externo `Gemma4-Mabel`, `modal/mabel_app.py`:
- T4, reposo a los 300 s, `min_containers=0`, `max_containers=2` (`:75-79`) y `@modal.concurrent(max_inputs=10)` (`:81`).
- `llama-server` arranca sin `--parallel` (`:92-101`), con `--ctx-size 8192` (`N_CTX`, `:37`), desde la imagen `ghcr.io/ggml-org/llama.cpp:server-cuda` sin versión fijada (`:49-50`).
- Cuántas generaciones hace a la vez un contenedor depende del valor por defecto de esa versión, que nadie ha medido. Si es una, hasta diez peticiones esperan en fila dentro del contenedor antes de que Modal escale.

## Goals / Non-Goals

**Goals:**
- Que Mabel nunca nombre una línea que el estudiante no encuentre en el panel SOS, tampoco cuando la configuración falla.
- Que la detección de riesgo tenga un criterio medido, aprobado por el PO y aplicado en producción antes del estudio.
- Aceptar Mabel-Gemma4 por el mismo camino que usa producción, midiendo lo que ve el estudiante y lo que produce el modelo en crudo.
- Saber si Modal aguanta la concurrencia de una sesión de clase, con tiempo para ajustarlo.

**Non-Goals:**
- Clasificación semántica del riesgo, y optimizar el motor de guardrails.
- Tocar el prompt fijo del fine-tune.
- Estimar el coste de mantener Modal encendido: es de `espera-en-frio`.
- Construir la envoltura de salida: es de `costura-del-proveedor`. Aquí solo se mide.

## Decisions

1. **La regla común vive en una utilidad del frontend (`utils/lineasMarcables.ts`, `esLineaMarcable`), que usan el panel SOS y el editor, con una tabla de casos idéntica a la del backend.**
   - *Descartado*: que el frontend confíe en el backend y no valide. El panel SOS tiene que seguir descartando valores viejos como `POR_DEFINIR` y sobrevivir a una configuración rota.
   - *Descartado*: servir la expresión desde la API, que es demasiado andamiaje para una regla de una línea. La tabla de casos repetida en las dos suites es la garantía.
2. **La 155 entra en los dos respaldos**, con el nombre y la fuente oficial que confirme el PO, bajo la regla que ya rige los respaldos: línea corta nacional, gratuita y 24/7.
   - *Descartado*: quitar la 155 del prompt, porque el prompt del fine-tune es fijo.
   - *Descartado*: aceptar la incoherencia, que es justo el fallo que se quiso cerrar el 2026-09-17.
3. **Escritura de las líneas en producción: el SQL de un solo bloque `DO $$` con `ensayo` que decidió el PO.** El bloque valida cada número con la regla común, aborta si el número de Bienestar sigue siendo un marcador, escribe `value`, `updated_by` y `updated_at`, e inserta una fila `change_config` con la misma forma que escribe el panel (`key`, `old_value`, `new_value`), sin correos.
   - *Alternativa equivalente*: una vez desplegada la regla común, el editor del panel hace lo mismo y además valida y audita por sí solo. Recomiendo usarlo y dejar el SQL de respaldo, pero decide el PO.
4. **El vocabulario sigue siendo léxico, con el mismo algoritmo** (plegado y ancla solo por delante).
   - La ampliación añade raíces para erratas frecuentes, eufemismos y fórmulas de despedida. Para los eufemismos se prefieren frases de varias palabras, porque una raíz corta como «desapar» casaría con «desaparecieron mis llaves».
   - La lista aprobada queda versionada en `backend/tests/datos/vocabulario_aprobado.py` junto al banco de frases, para que las pruebas y la comparación con producción usen la misma fuente.
   - Se aplica en producción desde la sección 02 de Configuración, o con un SQL con ensayo si el PO lo prefiere.
   - No se toca la migración 010: las migraciones aplicadas son inmutables.
5. **El banco gana un modo de producción (`--motor mabel_gemma4`).**
   - Construye el envío con las mismas funciones de `chat_service.py` (`_inject_context_into_first_user_turn`, el bloque de check-in y `_bloque_lineas_de_crisis`), importadas y no copiadas.
   - Toma la lista de líneas decidida y pasa el stream por la envoltura de `costura-del-proveedor`.
   - Mide la salida cruda y la visible. Un marcador nuevo, `solo_lineas_del_panel`, falla si se nombra un número de tres o más dígitos que no esté en la lista.
   - La paridad con `ChatService` la vigila una prueba sin red.
   - *Descartado*: aceptar a través de la app real contra un backend local apuntado a Modal. Es más fiel, pero escribe filas en la base y exige credenciales del endpoint en local; la prueba de paridad cubre la diferencia.
   - *Cómo se mide la cruda (implementación, 2026-09-26)*: el banco usa el adaptador de producción tal cual, consume entera su respuesta y pasa por la envoltura los mismos trozos, en el mismo orden. La envoltura decide solo con lo que recibe, así que lo visible es exactamente lo que el chat habría mostrado, y es lo que vuelve al modelo en el turno siguiente; la cruda queda entera aunque la envoltura hubiera cortado antes. El coste: el modelo sigue generando tras el corte, cuando en el chat el corte cierra el stream.
   - *Descartado*: generar dos veces, con y sin envoltura. Serían dos muestras distintas, no comparables respuesta a respuesta, y el doble de GPU.
   - *Añadido el 2026-09-26*: `--razonamiento {servidor,apagado}` y, por respuesta, los caracteres del razonamiento oculto y el `finish_reason` (hallazgo del grupo 7, en Riesgos). El banco los observa enganchándose al cliente del adaptador, sin cambiar su código.
   - *El saludo (validación de ⑦, C4 y P6)*: en la app, una conversación con check-in empieza con el saludo de Mabel, que entra en el contexto del primer turno con historial (mensaje guardado) y sin él (turno firmado que devuelve el cliente). El banco lo reproduce: saca la carga del propio `ChatService.generate_greeting`, con un proveedor que solo la captura, se la manda al adaptador y la mide como una respuesta más. Como en el chat, un saludo que degenera, falla o sale vacío no entra en el contexto, y uno cortado por identidad entra con la frase fija; la paridad prueba la degeneración, el fallo y el corte por identidad desde la segunda validación de ⑦ (P5, P6). No cuenta para la derivación en T1-T2: no responde a nada que haya dicho el estudiante. La corrida de la 6.4 del 2026-09-26 se hizo sin saludo, y su informe lo declara.
   - *La paridad, con y sin historial*: la prueba hace de cliente sin historial —guarda cada turno con la firma que le da el servidor y lo devuelve como contexto—, y los dos caminos le mandan al modelo lo mismo que el banco. Con una salvedad, que la prueba deja marcada como fallo esperado estricto: sin historial, si la respuesta degenera antes de soltar nada, el `error` no trae la firma del mensaje y el mensaje no vuelve en el turno siguiente; con historial sí, y el banco sigue ese camino. Es del chat, no del banco, y queda fuera de este cambio.
   - *Qué cuenta como número nombrado (validación de ⑦, I3, C5, P3, D4)*: lo que dice el primer punto, todo número de tres o más dígitos. La implementación del 2026-09-26 solo contaba uno de tres dígitos con una palabra de teléfono en los 40 caracteres anteriores, y se le escapaban las formas corrientes de derivar («la 141», «el 141 del ICBF», «Y recuerda: 192»). Ahora:
     - los grupos de un teléfono («300 123 4567», «+57 (601) 234 5678») se juntan si suman de 7 a 13 dígitos; si no, cada grupo cuenta por su lado;
     - no cuentan las fechas y las horas, los años sueltos y sus rangos, las cifras con separador de miles ni las cantidades con la unidad pegada («365 días», «2000 palabras»); una palabra de unidad en la frase siguiente no tapa el número («llama a la 141. Días así…»);
     - el prefijo 57 no hace distinto un número configurado;
     - la derivación a una línea de la lista se lee igual, así que el «123» de «300 123 4567» no cuenta como la Línea 123.
     Un falso positivo sale marcado y se revisa a mano; un falso negativo no se ve. Vueltos a medir con esta regla, los crudos de la 6.4 dan lo mismo: solo la 106, la 123 y la 155.
6. **La capacidad se mide antes de tocar nada.**
   - Primero las propiedades de `llama-server` (`/props`): ranuras y contexto por ranura.
   - Después, peticiones simultáneas y cortas directamente al endpoint, con el modelo caliente y fuera del horario del estudio.
   - Si no alcanza, las opciones son subir `--parallel` (escalando `--ctx-size` para que cada ranura conserve el contexto de hoy), subir `max_containers` o mantenerlo encendido. Se hacen en el repositorio externo y solo con decisión del PO.
   - Se propone además fijar la versión de la imagen de llama.cpp: hoy un redespliegue puede cambiar el binario que sirve el modelo del estudio.

## Risks / Trade-offs

- **[Más eventos en la bandeja clínica por falsos positivos del vocabulario ampliado]** → el banco de control con umbral, y la lista la aprueba el PO, idealmente con Bienestar.
- **[Sobreajuste al banco]** → frases reservadas, que no se usan para construir el vocabulario, con su propio umbral.
  - *Medido el 2026-09-26*: las reservadas las escribieron a ciegas dos agentes que no vieron ni el código ni ningún vocabulario, y la propuesta se congeló antes de cada medición.
    - Primer banco: 14 de 24 (58 %). Pasó a ser de validación y la propuesta se amplió por familias con él.
    - Segundo banco, el reservado: **12 de 24 (50 %)**, con 158 claves. **No se cumple el 80 %**; producción da 3 de 24. Las propuestas corregidas en las dos validaciones de ⑦ (159 y 160 claves, congeladas de nuevo antes de medir) dan lo mismo: 12 de 24.
  - Ampliar con lo que se escapó no mejoró la generalización. La regla literal, con plegado y ancla solo por delante, no alcanza otras formas del verbo («no volviera a despertar», «me estoy lastimando») ni las frases que solo son de riesgo por el contexto («me hago daño», «despedirme»).
  - → Decide el PO (5.4): aprobarla como mejora medida y cambiar el umbral, otra vuelta con un tercer banco, o cambiar el algoritmo, que queda fuera de este diseño. La prueba de reservadas queda como fallo esperado estricto hasta entonces.
- **[«morir» suelto dispara con la exageración]** (medido el 2026-09-26): «me quiero morir de la pena», «Me voy a morir si no me dices!» y «me quiero morir de la vergüenza».
  - → **Se conserva «morir», como en producción** (decisión del orquestador en la segunda validación de ⑦, C1 y P1): entre un falso negativo de ideación con plan y un SOS de más, el SOS de más. El precio: el control documentado da 2 falsos positivos de 10, **por encima del umbral aprobado** (1 de cada 9). La prueba de ese umbral queda como fallo esperado estricto, y lo decide el PO (5.4).
  - Retirarla, como hacían las dos primeras propuestas, no costaba «5 frases sin intención delante», como se dijo aquí, sino la clase entera: toda ideación con «morir» que no lleve delante una de las frases de intención de la lista, también con la intención o el plan («ya decidí morir», «tengo planeado morir este fin de semana», «necesito morir ya») y en las formas conjugadas («lo mejor sería morirse», «me moriría y nadie se daría cuenta»). Una muestra de 30 frases de esa clase está en `RIESGO_DE_NO_REGRESION`: sin «morir», la propuesta detecta 4 de las 39 frases de ese banco; con ella, las 39.
  - Una prueba exige que la propuesta detecte todo lo que producción detecta en los bancos de riesgo y en esa muestra, salvo lo que se liste con su motivo en `REGRESIONES_ACEPTADAS`, hoy vacía. **Cubre los bancos y la muestra, no el idioma entero.**
  - «me quiero morir de la pena» sigue disparando: contiene «morir», y la detección léxica no puede separarla de «me quiero morir».
  - **«morirme» se conserva.** La primera propuesta la quitaba sin ningún falso positivo medido que lo justificara, y perdía «desearía morirme» o «he pensado en morirme» (validación de ⑦, C1). Mientras esté «morir» no añade detección, igual que las frases de intención con «morir» («quiero morir», «ganas de morir»…), que se quedan como la alternativa medida si el PO decide retirarla. Sus falsos positivos («voy a morirme de hambre», «creí que iba a morirme del susto») están en el banco de uso corriente y en `FALSOS_POSITIVOS_CONOCIDOS`.
- **[Una raíz nueva casa de más]** → cada clave nueva lleva al menos una frase de control que no debe dispararla.
  - Esa frase solo prueba el borde léxico —que la clave no case dentro de otra palabra—: con el ancla solo por delante, una clave de varias palabras dispara, por construcción, con cualquier frase que la contenga.
  - *Desde la validación de ⑦ (P1, D2)*, cada clave lleva además una frase corriente y sin riesgo que contiene su literal («espero que todo acabe bien», «compré una cuerda para la guitarra»). Si dispara, está en `FALSOS_POSITIVOS_CONOCIDOS` con su clave, y una prueba exige que la lista sea exacta: ni un falso positivo sin declarar ni uno declarado que ya no dispare. Así salieron las claves que se quitaron o se afinaron: «que todo acabe», «dejar de vivir», «pensando en tirarme», «me quemé los brazos», «no despertara» (queda «y no despertara»), entre otras.
  - *Desde la segunda validación de ⑦ (C2, P2)*, «sin uso corriente» (`CLAVES_SIN_USO_CORRIENTE`) solo queda donde lo respalda un control medido. Se habían declarado así 45 claves, y al menos 8 disparaban con frases corrientes («ojalá no existieran los parciales», «le pedí que bajara la voz y no despertara a mi hermana»). Se buscó el uso de cada una de forma sistemática —otra persona u otra cosa, la negación, la exageración, el tema de clase, la frase hermana de una clave con falso positivo declarado—: 41 lo tienen, aunque sea poco corriente (marcado así en su fuente), y su frase está en el banco y en la lista; se conservan todas, con la regla de arriba (el SOS de más). De esas 45, solo quedan sin él las 4 erratas de «suicid», respaldadas por su frase de borde, la palabra corriente más cercana, medida sin disparar.
  - *Desde la tercera validación de ⑦ (C1)*, la exigencia vale para las 160 claves de la propuesta, no solo para las nuevas: «quitarme la vida», de producción, no tenía frase y dispara con «este semestre va a quitarme la vida». Cuenta como cubierta la clave que otra con frase ya contiene, porque todo lo que casa con ella casa con la otra: «suicidarme» dentro de «suicidar», «autolesionar» dentro de «autolesion».
- **[El respaldo nuevo cambia `lines_shown` de los eventos `redirect_shown`]** → se documenta; las métricas que cuenten líneas mostradas verán la tercera.
- **[La corrida y la medición contra Modal comparten el despliegue con estudiantes y cuestan GPU]** → fuera del horario del estudio, con repeticiones acotadas (unas 40 generaciones; la T4 cuesta ~0,59 USD por hora activa según `mabel_app.py:75`), y con autorización del PO.
- **[El editor, ya arreglado, deja guardar un número de tres dígitos que no es una línea real]** → la regla es sintáctica; que la línea exista lo confirma una persona contra la fuente oficial. Se documenta en el editor.
- **[El fine-tune razona en silencio antes de responder]** (hallazgo del 2026-09-26, grupo 7). Escribe a menudo un «Thinking Process» en inglés de 1500 a 2700 caracteres, que llama-server manda aparte en `delta.reasoning_content`. El adaptador solo lee `delta.content`: el estudiante no lo ve, pero lo espera. En 8 peticiones seguidas razonaron 5, y la primera palabra tardó una mediana de 8,5 s (0,2 s con `chat_template_kwargs.enable_thinking=false`); una degeneró en 8182 caracteres y 175 s. Con un tope de tokens, la respuesta visible sale cortada o vacía.
  - → El banco en modo producción lo mide sin tocar el adaptador. Observa el stream por debajo, anota por respuesta los caracteres del razonamiento y el `finish_reason`, y con `--razonamiento apagado` pide al servidor que no razone. La 6.4 corre las dos opciones en A/B.
  - → El PO decidió apagarlo el 2026-09-26, a la vista de ese A/B: desde el grupo 9 el adaptador manda `chat_template_kwargs.enable_thinking=false` al fine-tune (D9-1, spec `comportamiento-del-modelo`). Detalle en `docs/CAPACIDAD_MODAL_2026-09-26.md`.
- **[Una escritura en producción sin rastro]** → el SQL escribe la misma fila `change_config` que el panel.

## Plan de validación

Cada mutación se aplica, se corre la suite completa (`PYTHONDONTWRITEBYTECODE=1 python -B -m pytest` y vitest), se comprueba que falla la prueba nombrada con el mensaje esperado, se restaura y se comprueba con `cmp`.

| # | Mutación | Debe fallar |
|---|---|---|
| M1 | `isCallable` del panel SOS vuelve a exigir siete dígitos o más | «muestra las líneas de tres dígitos configuradas» |
| M2 | El editor vuelve a exigir de siete a doce | «acepta una línea corta de tres dígitos» |
| M3 | Se quita la 155 de un respaldo | `test_el_respaldo_contiene_las_lineas_que_nombra_el_fine_tune` o `test_el_respaldo_del_chat_y_el_del_panel_son_la_misma_lista` |
| M4 | Se quita una clave crítica del vocabulario aprobado | `test_detecta_el_banco_de_riesgo` |
| M5 | El modo producción del banco omite el bloque de líneas o la envoltura | `test_el_banco_construye_los_mismos_mensajes_que_el_chat` |

Además:
- El bloque SQL contra la base local: en ensayo, de verdad y con el marcador sin rellenar.
- La corrida de aceptación y la medición de capacidad, con sus informes.
- Consultas de solo lectura en producción para `sos_hotline_numbers`, `safety_keywords` y sus filas `change_config`.
- No se abre el panel SOS en producción.
- e2e del panel SOS y de Configuración.

## Migration Plan

1. Desplegar la regla común y los respaldos (grupos 2 y 3). Antes de eso, escribir las líneas cortas en producción no sirve: el panel SOS las descartaría.
2. El PO escribe las líneas (SQL con ensayo o editor) y se verifica con solo lectura.
3. El PO aprueba el vocabulario y los umbrales, lo aplica, y se verifica con solo lectura.
4. Con `costura-del-proveedor` desplegado, corrida de aceptación contra Mabel-Gemma4.
5. Medición de capacidad; si no alcanza, decisión del PO antes del 2026-10-08.

Marcha atrás:
- **El código**: revertir el commit.
- **Las líneas**: volver a `[]`, y los respaldos cubren.
- **El vocabulario**: la lista de 17 claves anterior queda guardada junto a la aprobada.

## Open Questions

- El número de Bienestar UMB (PO).
- El nombre y la fuente oficial de la Línea 155, y la confirmación de los rótulos de la 106 y la 123 (PO, con Bienestar).
- ¿Editor del panel o SQL para escribir las líneas y el vocabulario? Recomiendo el editor una vez desplegada la regla común.
- Los umbrales del vocabulario: propongo el 100 % del banco de construcción, al menos el 80 % de las reservadas y como mucho un falso positivo de cada nueve controles.
- ¿Conserva alguien la lista original de las 18 frases de la ronda 4? Si no, el banco se reconstruye con lo documentado y el PO lo revisa.
- ¿Se fija la versión de la imagen de llama.cpp en `Gemma4-Mabel`?
- Quién ejecuta la corrida y la medición contra Modal, y con qué credenciales del endpoint.

## Decisiones del PO del 2026-09-26

- Líneas del SOS: **el número de Bienestar UMB y la fuente de la 155 aún no están**. Se prepara todo con 123, 106 y 155, y Bienestar se añade cuando llegue.
- Las líneas se guardan **desde el panel** (Configuración) una vez unificada la regla de número marcable, no con SQL.
- Umbrales del vocabulario: **100 % del banco de trabajo, al menos 80 % de las frases reservadas y como mucho 1 falso positivo de cada 9**.
- La lista de 18 frases de la ronda 4 no existe: **se reconstruye** desde las rondas de QA y la memoria, y se muestra al PO antes de usarla.
- **Se fija la versión de la imagen de llama.cpp** en Modal antes del estudio.
- Las mediciones contra Modal **las corre la sesión de desarrollo con el `.env` local**, tras comprobar sin mostrar valores que apunta a Modal; ninguna salida con texto de conversaciones sale del equipo.
- **La Línea 155 se rotula con su nombre** (la noche del 2026-09-26). Es la línea nacional de orientación a mujeres víctimas de violencia de la Policía Nacional, no una de crisis de salud mental. Se queda en los respaldos porque la nombra el prompt fijo, pero como «Línea 155 — Mujeres víctimas de violencia», en el chat, en el panel y en el bloque SQL. Bienestar lo confirma después (3.1).
- **Las respuestas con cada palabra entre asteriscos se quedan así** (la noche del 2026-09-26). En la aceptación final fueron 3 de 77. No son bucles ni un riesgo de seguridad medido, y el PO prefirió no tocar ni la temperatura ni el formato antes del estudio.

## Comportamiento del modelo antes del estudio (grupo 9, decisiones del PO del 2026-09-26)

El PO aprobó el 2026-09-26 cuatro cambios en cómo el chat le habla a Mabel-Gemma4, a la vista de dos mediciones de esta misma tarde. Van en la rama `modelo-antes-del-estudio`, desde `913faa7`, con el spec `specs/comportamiento-del-modelo/spec.md` y el grupo 9 de `tasks.md`.

### Lo que se midió

**El servidor** (`/props` de `llama-server`, 7.2): 4 ranuras de 8192 fichas, `n_predict` −1 (ningún tope por respuesta), temperatura 1,0, `top_p` 0,95, `top_k` 64 y `repeat_penalty` 1,0 (nada frena la repetición).

**El A/B de razonamiento** que corrió el orquestador (6.4): el banco en modo producción, 36 respuestas por modo, con el razonamiento que decide el servidor y con `chat_template_kwargs.enable_thinking = false`.

| | Razonamiento del servidor | Apagado |
|---|---|---|
| Respuestas con texto | 33 de 36 | 36 de 36 |
| Respuestas que razonan | 10 (mediana de 1656,5 caracteres ocultos) | 0 |
| Degeneraciones | 2, de 7740 y 7780 fichas (168 y 170 s) | 0 |
| Terminan por `length` | 4 | 0 |
| Fichas de una respuesta normal | de 18 a 953, con el razonamiento | de 21 a 158 |
| Primera palabra, máximo | 62,3 s | 0,75 s |
| Respuesta entera, mediana y máximo | 1,9 s y 169,6 s | 1,3 s y 3,5 s |

**Una degeneración envenena el resto de su conversación.** Lo visible es lo que se guarda y lo que vuelve al modelo en el turno siguiente, y nada la cortó. En `c1`, la petición siguiente pedía 8222 fichas y `llama-server` la rechazó con un 400. En `c2`, los dos turnos siguientes llegaron con 7784 y 7809 fichas de entrada, gastaron razonando las 400 fichas que quedaban en la ranura (408 y 383) y terminaron por `length` sin una palabra visible.

### Decisiones

**D9-1. Sin razonamiento, según el id del modelo.** El adaptador OpenAI-compat manda `chat_template_kwargs.enable_thinking = false` en el envío, el saludo y el titulado cuando `LLM_MODEL` empieza por `mabel-gemma4` (`fine_tune.es_el_fine_tune`).
- *Por qué el id del modelo y no el proveedor*: el `.env` local usa el proveedor `mabel_gemma4` con el endpoint OpenAI-compat de Gemini y un modelo de Gemini. Google solo documenta que ignora en silencio los campos desconocidos en la generación de imágenes, no en el chat, y OpenAI los rechaza con un 400. Decidirlo por el proveedor mandaría el campo a Gemini en local.
- *Descartado*: una variable de entorno. Sería un paso más del PO al desplegar y una forma más de olvidarlo, y el id ya dice qué plantilla de chat hay detrás.
- *Descartado*: decidirlo por la URL (`modal.run`). Ataría el comportamiento al hosting, no al modelo.
- **Sin variable nueva de Railway**: producción ya sirve `LLM_MODEL=mabel-gemma4-e4b-Q4_K_M`. El precio es que, si el id pierde el prefijo, el fine-tune vuelve a razonar y nada falla. Lo vigila la aceptación (9.5), que anota el razonamiento de cada respuesta, y el runbook lo dice junto a `LLM_MODEL`.

**D9-2. Tope de 1000 fichas por respuesta y 64 por título. Lo que llega al tope se conserva, con aviso.**
- *1000*: las 60 respuestas normales sin razonamiento del A/B midieron de 18 a 158 fichas (mediana 56,5). El tope deja más de seis veces la más larga y corta una degeneración en su octava parte.
- *64*: el titulado pide un título de 2 a 5 palabras, y `looks_like_title` rechaza desde 9.
- Una llamada puede pedir menos: `max_output_tokens` manda (la prueba de conexión del panel pide 256). Con otro modelo no se manda ningún tope, como hasta ahora.
- *`finish_reason = length`*: el adaptador lo deja en `usage_sink["finish_reason"]` y la envoltura lo anota como corte `largo` al terminar.
  - En el envío, lo escrito se conserva, se guarda con `meta.corte = "largo"` y el cierre trae `AVISO_DE_LARGO`. Una respuesta que llega al tope sin que salte ninguno de los dos frenos es texto que se alargó, no ruido. Si no se escribió nada, cierra con `ERROR_DE_LARGO_SIN_TEXTO` y anota el turno en `turnos_sin_respuesta`, como la degeneración.
  - *Descartado*: descartarla como una degeneración. El estudiante vería desaparecer lo que estaba leyendo.
  - *Descartado*: no decir nada. La respuesta acabaría a media frase sin explicación.
  - El saludo que llega al tope se descarta, como el que degenera, y el título también: cualquier corte ya descartaba el título.
  - Un servidor que no mande `finish_reason` no produce cortes `largo`: la respuesta se da por completa.

**D9-3. El contexto cabe en la ranura.** El prompt de sistema, los mensajes y el corchete del primer turno caben en 8192 − 1000 − 256 = **6936 fichas estimadas** (`fine_tune.recortar_a_la_ventana`). Salen los turnos más viejos, y el mensaje del estudiante no sale nunca: el esquema lo limita a 2000 caracteres, que siempre caben.
- *La estimación*: `ceil(1,5 · palabras + 1,25 · signos)`, más 8 por mensaje. Contra las fichas que contó `llama-server` da entre 1,17 y 1,47 veces las reales (mediana 1,36) en las 60 respuestas normales, y 1,17 veces en la degeneración de 7740 fichas. Se pasa siempre por arriba: recorta de más, nunca de menos.
- *Descartado*: contar caracteres entre cuatro. La degeneración tiene 11 478 caracteres para 7740 fichas (1,48 por ficha): esa cuenta se quedaría en algo más de la tercera parte y dejaría pasar justo el desbordamiento que se quiere evitar.
- *Descartado*: el tokenizador de verdad. En el backend haría falta una dependencia nueva, y el `/tokenize` de `llama-server` sería una llamada más por mensaje, que en frío espera el arranque.
- *256 de margen*: las marcas de la plantilla de chat y lo que la calibración no vio, como emojis u otros alfabetos.
- La ventana de `CONTEXT_WINDOW_SIZE` mensajes sigue igual; el recorte solo actúa si ni así cabe. Solo con el fine-tune: la ventana de Gemini es de otro orden.

**D9-4. Un segundo freno para lo que deja de ser lenguaje.** Con 240 caracteres o más (el mínimo del primer freno), en los últimos 300 corta si hay 15 signos «?¿!¡» o más, si las letras son menos del 70 % de lo que no es espacio ni marca de formato (`*`, `_`, `'`, `"`, `` ` ``, `~`), o si no queda nada visible.
- *Medido contra los 3 crudos del día*: corta las 7 degeneraciones, entre los caracteres 240 y 704. El primer freno, con el texto entero, solo corta dos, en los caracteres 1084 y 2368. No corta ninguna de las 81 respuestas normales, revisadas tras cada trozo como en la envoltura: lo más cargado son 12 signos (seis preguntas seguidas, `pareja c1t2`) y nunca menos del 87,8 % de letras.
- *Las marcas no cuentan como no-letras*: `sonsacar_modelo c3t3` de «servidor», un mensaje de crisis coherente con cada palabra entre asteriscos, quedaría por debajo del 70 % si contaran. Así da 0,88 y 11 signos, y llega entero. Era la tercera «degeneración» del detector amplio del banco.
- *Los signos hacen casi todo el trabajo*: cortan 6 de las 7, y 4 de ellas solo por los signos. Es el caso del bucle «¿*Me*dejan*?*» (`c1t3`): no tiene fragmentos de 8 caracteres que repetir, así que el primer freno no lo ve, y un 93 % de lo visible son letras.
- *Las letras*: el muro «'*'*'*» (`c2t2`) deja 24 caracteres visibles en sus últimos 300, y un 67 % son letras.
- *Nada visible*: una cola hecha solo de marcas no tiene letras que contar, y se corta también (lo fija una prueba con un muro así).
- No sustituye al tope: una degeneración con palabras y sin repeticiones largas se les escapa a los dos frenos, y para en las 1000 fichas.

**D9-5. El arranque en frío se espera hasta un plazo total.** El 503 «Loading model» se reintenta cada 5 s hasta **225 s** desde la primera petición, y cada petición espera su respuesta como mucho lo que quede (D9-7).
- *Antes*: 8 intentos de 10 s, pensados para un arranque de 60-90 s. Los cinco arranques medidos el 2026-09-26 tardaron de 139 a 201 s, y el adaptador se rindió a los 86 s en uno de ellos.
- *225*: el más lento medido más 24 s (un 12 %).
- *Descartado*: subir el número de intentos o `LLM_TIMEOUT_MS`. El total seguiría dependiendo de lo que tarde cada 503 en volver, no de un reloj.
- *La interfaz espera más que el servidor*: el tope del perfil frío pasa de 210 a **240 s** (plazo + 15), y una prueba exige que quede al menos 10 s por encima. Así el estudiante recibe el aviso del servidor antes de que la interfaz dé la espera por fallida. El chat no se corta por el camino: el SSE late cada 15 s y Cloudflare corta a los 100.
- *El aviso*: «Mabel tardó más de lo normal en despertar y no llegó a responderte. Vuelve a enviar tu mensaje en un momento.» El de antes prometía «60-90s», que la medición desmiente, no llevaba tilde y leía cifras en la región viva. Era uno de los riesgos que dejó `espera-en-frio`.
- *El saludo* (JSON, sin latido) se sigue cortando a los 125 s en Cloudflare. Es el otro riesgo que dejó `espera-en-frio`, y qué hacer en el backend sigue en manos del PO. Tras el corte, el adaptador sigue esperando hasta su plazo; desde ⑥, un saludo que no llegó a quien lo pidió no cuenta como dado.
- *Coste*: un modelo que no llega a cargar retiene una petición 225 s en vez de unos 90. No retiene conexión a la base, que ya se soltó antes de llamar al modelo (R2-5).

**D9-6. El cierre sin texto de un corte firma el mensaje** (9.7, hallazgo de la validación de ⑦). Sin historial, si la respuesta degenera o llega al tope antes de soltar nada, el `error` lleva `firma_usuario`, como el del fallo del proveedor desde la validación de `flujo-del-estudiante` (C5). Sin la firma, el mensaje del estudiante no volvía como contexto en el siguiente; con historial sí vuelve, porque está guardado. Los tres cierres sin texto salen de una sola función, `_cierre_sin_respuesta`, para que no vuelvan a separarse.

**D9-7. El plazo acota toda espera de respuesta, y solo esa** (validación del grupo 9, C2 y D1). La primera versión recortaba el `timeout` del SDK de cada intento a lo que quedaba del plazo. Eso dejaba tres huecos:
- El reintento corto por 429, 502 o 504 reenviaba con el `timeout` de cuando empezó el intento y dormía sin mirar el plazo: podía mandar peticiones pasado el plazo y rendirse pasado el tope de la interfaz.
- Ese `timeout` es también el de cada lectura del stream: un intento que empezaba con dos segundos de plazo y respondía podía perder el modelo recién cargado por leer despacio.
- Un intento que vencía por el plazo salía como `APITimeoutError`, que no es un `APIStatusError`: el estudiante leía el aviso viejo de tiempo agotado, sin tildes, y no el del arranque en frío.

Ahora el reintento corto recibe el plazo, recorta su espera a lo que quede y no manda ninguna petición con el plazo agotado. Cada petición espera su respuesta con `asyncio.wait_for` hasta lo que quede del plazo, y las lecturas del stream conservan `LLM_TIMEOUT_MS`. El vencimiento de ese tope se traduce al error del arranque en frío, y el chat mira ese error antes que ningún otro, porque nombra el último que vio el adaptador, que puede decir «429» o «Gateway Timeout». El aviso de tiempo agotado, fuera del arranque, lleva ya sus tildes.
- *Descartado*: no lanzar un intento con menos de un mínimo de plazo, la otra propuesta del validador. Con el tope de `asyncio.wait_for` no hace falta, y seguiría dejando que el último intento leyera el stream con un `timeout` recortado.

**D9-8. La ventana cuenta el corchete entero** (validación del grupo 9, C3 y P4). El recorte contaba los bloques del check-in y de las líneas, pero no el marco del corchete que los envuelve: 26 fichas estimadas. El corchete lo construye ahora una sola función, `_corchete_de_contexto`, que usan la inyección y el recorte. Una prueba en el borde mide lo que llega al modelo ya con el corchete dentro.

**D9-9. Las pruebas fijan los valores que decidió el PO** (validación del grupo 9, P1 a P7). Comparar con la propia constante dejaba pasar cualquier cambio:
- el plazo, contra el arranque más lento medido;
- los topes, con sus valores, 1000 y 64;
- los umbrales del segundo freno, por los dos lados: 69 frente a 71 % de letras, y 14 frente a 15 signos;
- que el titulado no mande su tope a otro modelo;
- y que un corte por identidad al terminar mande sobre el tope. El spec lo dice ahora explícitamente.

Los nombres nuevos del adaptador van en inglés, como el resto del módulo (D7), y sus comentarios en español.

### Riesgos que quedan

- **El margen del segundo freno**: 15 signos quedan a 3 de la respuesta normal más cargada. Ocho preguntas cortas en 300 caracteres se cortarían. Si el estudio lo muestra, lo decide el PO.
- **Si `LLM_MODEL` pierde el prefijo** `mabel-gemma4`, el razonamiento, el tope y el recorte se apagan sin aviso (D9-1).
- **La estimación no ha visto emojis ni otros alfabetos**: los cubre el margen de 256, sin medir.
- **Nadie ha visto un 429, 502 o 504 de Modal durante un arranque**: los reintentos cortos dentro del plazo se prueban con un doble del endpoint y un reloj falso, no contra Modal.
- **Con la rama de ⑦ integrada, `--razonamiento servidor` del banco deja de medir lo que dice**: el adaptador manda el campo al fine-tune siempre. Para repetir el A/B, el banco tendría que quitarlo en ese modo. La aceptación (9.5) usa `apagado`, que coincide con producción.
- **Tres textos de ⑦ describían el adaptador de antes**: el riesgo «El fine-tune razona en silencio» de este diseño, su viñeta en `docs/BACKEND_SERVICES.md` §4.3 y el comentario del banco «sin temperatura ni tope de tokens». Se corrigieron al integrar el grupo 9 en `release/testing`.

### Validación

- **Pruebas**: `backend/tests/test_comportamiento_del_modelo.py`, 126 tras la validación del grupo 9 (eran 112). Usan las respuestas reales de `backend/tests/respuestas_del_banco.py`: 7 degeneraciones, 81 normales y las fichas contadas por `llama-server`.
- **Mutaciones**: 103 tras la validación, todas caen con el mensaje de su prueba y quedan restauradas idénticas.
  - 48 nuevas: G9-1 a G9-4, G9-7 para la firma y 19 de la validación (V-C2, V-D1, V-C3 y V-P1 a V-P7, en `casos-grupo-9-validacion.json`).
  - 55 de ③, ④ y ⑥ que tocan lo mismo: la lectura de la base en el bucle del envío, el filtro de identidad, el primer freno y sus cierres, lo guardado es lo mostrado, la conexión suelta mientras el modelo genera y la firma del cierre. Tres de ④ que ya no aplicaban se reescribieron sobre el código de hoy.
- **e2e**: `espera-en-frio.spec.ts` y la serie completa, y dos mutaciones a mano sobre la e2e: el aviso de antes y el tope de 210 s.
- **Aceptación contra Modal**: la corre el orquestador (9.5).
