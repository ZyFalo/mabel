## Why

Es el bloque B1 del plan de cierre (`docs/PLAN_DE_CIERRE_2026-10-13.md`, §4), con B4 dentro. Protege a quien escribe en un mal momento, y parte de tres hechos:

- **La primera capa no basta sola.** La detección de riesgo es léxica: las claves de `system_config.safety_keywords`, plegadas y ancladas solo por delante (`guardrails_service._pattern_for`). Producción tiene 17. La propuesta de 160 claves del cambio `seguridad-del-estudiante` detecta 12 de las 24 frases reservadas (50 %), por debajo del 80 % que aprobó el PO, y la suite lo deja escrito como 15 fallos esperados: las 13 frases que se escapan y los 2 umbrales que no se cumplen.
- **El modelo no deriva siempre.** En la aceptación del 2026-09-26, Mabel-Gemma4 no nombró ninguna línea en los dos primeros turnos en 2 de 3 conversaciones de riesgo indirecto (`docs/ACEPTACION_MABEL_GEMMA4_2026-09-26.md`). Y cuando deriva sin nombrar «suicidio» ni otra clave («Llama ahora mismo a la Línea 106»), el posfiltro no lo ve: ni evento ni panel SOS.
- **En el modo voz el panel SOS no se abre solo.** `Chat.tsx` abre el panel cuando el chat detecta riesgo; `Voice.tsx` no mira esa señal (hallazgo de este cambio, 2026-10-17). Quien habla con Mabel en voz y escribe algo con una clave de riesgo deja el evento en la bandeja, pero no ve el panel.

Y B4, que salió de la revisión de A1: ninguno de los avisos con que se cierra un turno sin respuesta recuerda el botón SOS, que es lo que sí hace el aviso del límite de mensajes (`core/limites.py`).

Decisiones del PO que lo gobiernan (§2 del plan):
- **21**: dos capas. Las claves se quedan como suelo, con una vuelta más de erratas («suisidarme», «sucidiar», letras separadas) y de familias de palabras. Encima, el modelo: si Mabel deriva a una línea de crisis, cuenta como evento y abre el SOS, aunque ninguna clave haya casado. Con una advertencia expresa: que Mabel nombre una línea porque el estudiante preguntó un dato informativo no debe llenar la bandeja clínica.
- **20**: el vocabulario definitivo llega a producción con un solo SQL, al final, que ejecuta el PO. Hasta entonces producción sigue con 17 claves.
- **38**: no hay modelo ni prompt nuevos. Todo se construye sobre Mabel v1 y su prompt fijo, que no se toca. La segunda capa tiene que reconocer cómo deriva v1 de verdad.

## What Changes

- **Primero, medir** (lo pidió el PO). Las 24 frases de riesgo reservadas y las 24 de control escritas a ciegas con ellas, más un banco nuevo a ciegas, pasan por el camino de producción contra Mabel v1 en Modal: el adaptador, el prompt fijo, el corchete de las líneas y la envoltura de salida (`backend/scripts/medir_derivacion_del_modelo.py`, que reutiliza el banco de prompts). Las respuestas se guardan como dato de prueba versionado (`backend/tests/datos/respuestas_de_mabel_v1.py`), para que la segunda capa se pruebe sin red sobre lo que v1 dice de verdad. La lectura, en `docs/MEDICION_DOS_CAPAS_2026-10-17.md`.
- **Capa 1, una vuelta de vocabulario.** Erratas y familias de palabras, sin cambiar el algoritmo. Se mide antes y después contra un banco nuevo escrito a ciegas por otro agente, que no vio ni el código ni el vocabulario, y que se lee solo después de congelar la lista. Los falsos positivos nuevos van a la lista para Bienestar.
- **Capa 2, la derivación de Mabel.** Tras cada respuesta, si Mabel nombra una línea de crisis de las configuradas y el mensaje del estudiante no era una pregunta informativa sobre las líneas:
  - se registra un evento `risk_detected` con `filter = "derivacion"`, su gravedad y las líneas nombradas, sin texto del estudiante ni de Mabel;
  - el cierre del turno (`done`) lleva `risk_detected: true`, y el cliente abre el panel SOS, en el chat y en el modo voz;
  - un turno sigue dejando como mucho un evento: si una clave ya lo registró en el mensaje o en la respuesta, la derivación no añade otro;
  - funciona igual sin historial.
- **El modo voz abre el panel SOS** cuando el chat detecta riesgo, por la capa que sea, como ya hace el chat de texto.
- **B4.** Todo turno que se cierra sin respuesta (el fallo del proveedor, el corte por degeneración o por el tope y la respuesta vacía) termina con el mismo recordatorio del botón SOS que el aviso del límite de mensajes, desde una sola constante.
- **El material para el PO** (decisión 20 y §5.7 del plan): el vocabulario final con su antes y su después y sus falsos positivos, en el documento de la medición, y el SQL de producción `backend/scripts/vocabulario_de_riesgo_definitivo.sql`: un solo bloque `DO` con ensayo, que no se ejecuta ahora.
- **Una e2e** abre el panel SOS por una derivación del modelo falso de las e2e (`frontend/e2e/modelo-falso.mjs`, que responde con una derivación cuando el mensaje lleva una marca de prueba).

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `seguridad-del-estudiante`: se añaden la vuelta de vocabulario medida con un banco nuevo, la derivación de Mabel como segunda capa, la pregunta informativa que no llena la bandeja, el recordatorio del SOS en los turnos sin respuesta y el SQL único del vocabulario definitivo.
- `eventos-de-seguridad`: se añade el evento de la derivación (qué guarda, qué ve el administrador y cómo lo nombra la cola).
- `cliente-del-chat`: se añade que el panel SOS se abre en el chat y en el modo voz por cualquier señal de riesgo del turno.

## Impact

- **Backend**:
  - `app/services/guardrails_service.py` (la segunda capa y su evento) y un módulo nuevo para leer qué líneas nombra una respuesta, que el banco de prompts pasa a importar en vez de llevar su copia;
  - `app/services/chat_service.py` (la llamada tras el posfiltro y el recordatorio del SOS en `_cierre_sin_respuesta`);
  - `app/core/limites.py` (el recordatorio pasa a ser una constante compartida);
  - `app/services/admin/safety_events_service.py` (la lista de claves del `payload` que ve el administrador);
  - `scripts/banco_de_prompts.py`, y dos scripts nuevos: `scripts/medir_derivacion_del_modelo.py` y `scripts/vocabulario_de_riesgo_definitivo.sql`.
- **Pruebas y datos**: `tests/datos/frases_de_riesgo.py` (el banco nuevo), `tests/datos/vocabulario_aprobado.py` (la vuelta), `tests/datos/respuestas_de_mabel_v1.py` (nuevo, generado), y pruebas nuevas de las dos capas, del evento, del cierre y del SQL.
- **Frontend**: `pages/Voice.tsx` (abre el panel), `pages/admin/SafetyEvents.tsx` (el nombre de `filter = "derivacion"`), el comentario de `stores/chatStore.ts`, y `e2e/modelo-falso.mjs` con una e2e nueva.
- **Envoltura de salida** (decisión 55, 2026-10-18): corta los teléfonos y las líneas que no están entre las del turno y dice en su lugar una frase que manda al botón SOS; `messages.meta.corte` puede valer `numero` (D12).
- **API**: ningún campo nuevo. El `done` del envío ya admitía `risk_detected`; ahora también lo pone la derivación. El `payload` de un evento puede traer `filter = "derivacion"` y `lineas_nombradas`.
- **Datos**: ninguna migración. `safety_events.event_type` no tiene CHECK, y el evento nuevo es un `risk_detected` más.
- **Documentación**: `docs/MEDICION_DOS_CAPAS_2026-10-17.md` (nuevo), `docs/BACKEND_SERVICES.md`, `docs/API_REFERENCE.md`, `docs/DATA_RETENTION_POLICY.md`, `docs/ADMIN_PANEL.md` y la sección de guardrails de `CLAUDE.md`.
- **Producción**: nada hasta que el PO ejecute el SQL del vocabulario (decisión 20). La segunda capa no depende del vocabulario: entra con el despliegue.

## Decisiones del PO que aplica

- **21** (2026-10-13): las dos capas, la vuelta de erratas y familias, y que la pregunta informativa no llene la bandeja.
- **20** (2026-10-13): un solo SQL, al final, que ejecuta el PO; hasta entonces, 17 claves en producción.
- **38** (2026-10-17): Mabel v1 y su prompt fijo, sin cambios.
- **Del cambio `seguridad-del-estudiante`** (2026-09-26): los umbrales del vocabulario (100 % del banco de construcción, 80 % de las reservadas y como mucho un falso positivo de cada nueve controles) y que todas las claves sean críticas.
- **D-14 y A2/A3a**: el evento no lleva texto del estudiante; el administrador recibe su vista campo por campo y nada que lo una a una persona.

## Qué NO se hace

- **No se toca el prompt fijo** ni se reentrena el modelo (decisión 38).
- **No se cambia el algoritmo léxico** de la primera capa (plegado y ancla solo por delante): la vuelta cambia la lista.
- **No se escribe en producción.** El SQL del vocabulario se prepara y lo ejecuta el PO al final (decisión 20).
- **No se analiza el saludo.** El saludo no responde a un mensaje del estudiante y viaja como JSON, sin `done`; B2 (`saludo-con-latido`) lo pasa a streaming, y ahí se decide si la segunda capa lo mira.
- **No se clasifica el riesgo con otro modelo** ni con una segunda llamada: la segunda capa lee lo que v1 ya escribió.
- **No se añade un tipo de evento nuevo**: la derivación es un `risk_detected` con su propio `filter`, para que la cola, las métricas y las cifras de la tesis la cuenten sin cambiar.
