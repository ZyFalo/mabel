# Capacidad de Mabel-Gemma4 en Modal · 2026-09-26

> Cambio `seguridad-del-estudiante`, tareas 7.2 y 7.3. La medición la hizo el orquestador contra el despliegue de producción en Modal, autorizado por el PO (tarea 7.1), fuera del horario del estudio. Este informe recoge solo cifras: ninguna respuesta del modelo sale de la máquina de desarrollo.
>
> Datos crudos, fuera del repositorio, en el directorio de trabajo del equipo (`tmp/equipo/seguridad-del-estudiante/modal-capacidad/`): la medición en JSON del 2026-09-26 a las 17:53, la consola, la comparación del razonamiento y el medidor.

## Qué se quería saber

Antes de que entren 30 estudiantes (hacia el 2026-10-08): cuántas generaciones atiende a la vez el despliegue y con qué latencia. El criterio del spec: si con la concurrencia de una sesión de clase la mediana supera 20 s (criterio de éxito de la tesis) o la p95 se acerca a los 180 s del tiempo máximo de espera del backend, el PO decide un ajuste antes del estudio (tarea 7.4).

## Lo que sirve el endpoint (`/props` de llama-server, 7.2)

| Propiedad | Valor |
|---|---|
| Ranuras (`total_slots`) | **4** generaciones a la vez por contenedor |
| Contexto por ranura (`n_ctx`) | 8192 tokens |
| Binario de llama.cpp (`build_info`) | `b9294-0f3cb3fc8`. La imagen `ghcr.io/ggml-org/llama.cpp:server-cuda` no está fijada en el despliegue (repositorio externo Gemma4-Mabel, archivo modal/mabel_app.py): un redespliegue puede cambiar el binario. El PO decidió fijarla antes del estudio (2026-09-26); se hace en ese repositorio. |
| Modelo | `/models/gemma-4-E4B-mabel-Q4_K_M.gguf` |
| Muestreo por defecto | temperatura 1,0 · top_p 0,95 · top_k 64 · min_p 0,05 · `repeat_penalty` 1,0 (**sin penalización por repetición**) · `n_predict` −1 (sin tope) |
| Contenedores | `max_containers=2`, `@modal.concurrent(max_inputs=10)`, reposo a los 300 s (del mismo archivo del despliegue) |

El chat no envía temperatura ni tope de tokens (`ChatService` llama al adaptador sin `config`), así que en producción mandan estos valores del servidor.

## Latencia con peticiones simultáneas (7.3)

Método: directo al endpoint, con el prompt fijo del fine-tune y preguntas cortas y neutras, `max_tokens` 400 y el modelo caliente. El arranque en frío previo tardó 75,9 s hasta que `/props` respondió.

| Simultáneas | Primera palabra: mediana · p95 (s) | Total: mediana · p95 (s) | Errores | Respuestas vacías |
|---|---|---|---|---|
| 1 | 0,21 · 0,21 | 0,74 · 0,74 | 0 | 0 de 1 |
| 5 | 1,45 · 2,05 | 13,36 · 13,39 | 0 | 3 de 5 |
| 10 | 1,94 · 6,41 | 5,49 · 14,12 | 0 | 2 de 10 |
| 15 | 5,57 · 15,25 | 10,03 · 23,86 (máx. 26,69) | **2 (503)** | 4 de 13 |

- **Hasta 10 a la vez, en caliente, la mediana queda muy por debajo de 20 s** y la p95 muy lejos de 180 s.
- **Con 15, dos peticiones fallan con 503 «Loading model».** Con más de 10 en vuelo (`max_inputs=10`), Modal abre un segundo contenedor, y ese contenedor arranca en frío. En el chat, el adaptador reintenta ese 503 durante 80 s y luego se rinde; un arranque en frío medido ese mismo día tardó de 139 a 201 s (`docs/BACKEND_SERVICES.md` §4.3). Quien caiga en el segundo contenedor espera, y puede recibir un error.
- **Las respuestas vacías no son de capacidad.** Las explica el hallazgo siguiente: con un tope de 400 tokens, el razonamiento oculto se los come antes de la primera palabra. En producción no hay tope, así que no saldrían vacías, pero la espera sería más larga que la medida aquí.

## Hallazgo: el razonamiento oculto

El fine-tune escribe a menudo, antes de responder, un «Thinking Process» en inglés de 1500 a 2700 caracteres. llama-server lo manda aparte, en `delta.reasoning_content`, y el adaptador del chat solo lee `delta.content` (`docs/BACKEND_SERVICES.md` §4.3). No se ve ni se guarda, pero el estudiante lo espera en silencio.

Comparación con 8 + 8 peticiones seguidas:

| | Razonan | Primera palabra: mediana · máx. (s) | Total, mediana (s) | Degeneradas |
|---|---|---|---|---|
| Por defecto | 5 de 8 | 8,5 · 13,5 | 10,9 | 1 (8182 caracteres en 175 s) |
| Con `chat_template_kwargs.enable_thinking=false` | 0 de 8 | 0,2 · 0,34 | 0,9 | 0 |

Con el razonamiento apagado las respuestas salen más cortas (de 74 a 413 caracteres). Si eso cambia el tono o la derivación se mide con el banco en modo producción, en A/B: `--razonamiento servidor` frente a `--razonamiento apagado` (tarea 6.4). **El adaptador de producción no cambia** hasta que el PO lo decida con ese A/B.

## Lo que queda para el PO (tarea 7.4)

1. **Más de 10 generaciones a la vez abren un contenedor frío.** Opciones, todas en el repositorio Gemma4-Mabel:
   - subir `max_inputs` para que la cola se forme dentro del contenedor caliente (4 ranuras);
   - mantener dos contenedores encendidos en el horario del estudio (coste en `espera-en-frio`);
   - o aceptarlo, si una sesión de clase no pasa de 10 generaciones simultáneas.
2. **El razonamiento oculto:** apagarlo en el chat según el A/B de la 6.4. Es un cambio pequeño en el adaptador, pero solo para Mabel-Gemma4: el mismo adaptador puede apuntar a otros endpoints OpenAI-compat, que no conocen `chat_template_kwargs`.
3. **Fijar la imagen de llama.cpp** (decidido el 2026-09-26): la versión medida es `b9294-0f3cb3fc8`.

La mediana y la p95 de hoy no obligan a ajustar nada por sí solas. Lo que puede tocar a un estudiante es el contenedor frío por encima de 10 y la espera silenciosa del razonamiento.

## Repetición del 2026-11-02, tras la decisión 46

Modal ya servía el ajuste de la decisión 46: `@modal.concurrent(max_inputs=32)` y la imagen de llama.cpp fijada por su digest (repositorio externo Gemma4-Mabel, commit 50e3b06 de ese repositorio, desplegado ese día). El método es el mismo de arriba, con lo que manda producción desde el grupo 9 de `seguridad-del-estudiante`: `chat_template_kwargs.enable_thinking = false` y `max_tokens` 1000. Las preguntas eran 16 cortas y neutras, repartidas en orden. Primero se calentó el modelo y después vinieron las tres rondas, seguidas.

| Simultáneas | Primera palabra: mediana · p95 (s) | Total: mediana · p95 (s) | Errores | Respuestas vacías |
|---|---|---|---|---|
| 1 | 0,31 · 0,31 | 1,22 · 1,22 | 0 | 0 de 1 |
| 15 | 3,88 · 9,10 | 7,64 · 28,69 (máx. 29,29) | 0 | 0 de 15 |
| 30 | 6,43 · 11,34 | 7,78 · 12,39 (máx. 12,51) | 0 | 0 de 30 |

- **Ya no hay errores por encima de 10.** Los dos 503 de septiembre venían del segundo contenedor, que arrancaba en frío. Con 32 entradas, la cola se forma en el contenedor caliente.
- **Con 30 a la vez, la mediana de la primera palabra es de 6,4 s y la de la respuesta completa, de 7,8 s.** Las dos quedan muy por debajo del criterio de 20 s. Que la p95 total sea mayor con 15 que con 30 se debe a la longitud de unas pocas respuestas, no a la carga.
- **Ninguna respuesta vacía**: con el razonamiento oculto apagado, los 1000 tokens alcanzan.
- **El arranque en frío de ese día tardó 484 s** (11 intentos hasta la primera respuesta), frente a los 139-201 s medidos el 2026-09-26. No se averiguó la causa: puede ser la variación de Modal al asignar una T4 o la imagen nueva. Pasa del plazo del adaptador (225 s) y del tope de la interfaz (240 s). **Antes de la sesión guiada del piloto hay que despertar el modelo unos diez minutos antes** (decisión 86 del plan de cierre), abriendo Mabel en cualquier pantalla del estudiante. Con uso continuo no se vuelve a dormir: Modal apaga el contenedor a los 300 s sin peticiones.

