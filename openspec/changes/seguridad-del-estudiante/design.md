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
6. **La capacidad se mide antes de tocar nada.**
   - Primero las propiedades de `llama-server` (`/props`): ranuras y contexto por ranura.
   - Después, peticiones simultáneas y cortas directamente al endpoint, con el modelo caliente y fuera del horario del estudio.
   - Si no alcanza, las opciones son subir `--parallel` (escalando `--ctx-size` para que cada ranura conserve el contexto de hoy), subir `max_containers` o mantenerlo encendido. Se hacen en el repositorio externo y solo con decisión del PO.
   - Se propone además fijar la versión de la imagen de llama.cpp: hoy un redespliegue puede cambiar el binario que sirve el modelo del estudio.

## Risks / Trade-offs

- **[Más eventos en la bandeja clínica por falsos positivos del vocabulario ampliado]** → el banco de control con umbral, y la lista la aprueba el PO, idealmente con Bienestar.
- **[Sobreajuste al banco]** → frases reservadas, que no se usan para construir el vocabulario, con su propio umbral.
- **[Una raíz nueva casa de más]** → cada clave nueva lleva al menos una frase de control que no debe dispararla.
- **[El respaldo nuevo cambia `lines_shown` de los eventos `redirect_shown`]** → se documenta; las métricas que cuenten líneas mostradas verán la tercera.
- **[La corrida y la medición contra Modal comparten el despliegue con estudiantes y cuestan GPU]** → fuera del horario del estudio, con repeticiones acotadas (unas 40 generaciones; la T4 cuesta ~0,59 USD por hora activa según `mabel_app.py:75`), y con autorización del PO.
- **[El editor, ya arreglado, deja guardar un número de tres dígitos que no es una línea real]** → la regla es sintáctica; que la línea exista lo confirma una persona contra la fuente oficial. Se documenta en el editor.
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
