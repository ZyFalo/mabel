## Context

Después de `eventos-sin-llaves`, el administrador recibe de cada evento de seguridad su tipo, su gravedad, su estado, su día, unas pocas claves del `payload`, que hay notas (sin su texto) y, salvo en los eventos de un reporte, el prefijo de su conversación. Ninguno de esos campos nombra a nadie. Lo que quedaba abierto no era un campo, sino un **cambio**: dos de esas salidas cambian cuando un estudiante hace algo que el administrador también ve, y la comparación entre dos lecturas une el evento con la persona.

- La conversación: `safety_events.session_id` es `ON DELETE SET NULL`. Borrar una conversación, o la cuenta, deja el evento sin ella (D-14).
- El conjunto de la investigación: `metrics_safety` y el CSV de `tab=safety` filtran los eventos por `get_research_eligible_user_ids`, que depende del consentimiento vigente y del rol de cada cuenta en el momento de la consulta.

## Goals / Non-Goals

**Goals:**
- Que nada de lo que el administrador recibe de un evento cambie por algo que haga un estudiante, o por un cambio de rol.
- Que eso lo compruebe una prueba de la propiedad, y no solo una de cada campo.
- Que las cifras de seguridad de la tesis sigan saliendo de quienes aceptaron la investigación, en un sitio que el administrador no pueda restar.

**Non-Goals:**
- Cerrar lo que se ve en vivo (decisión 34).
- Tocar la vista del revisor clínico.
- Cambiar cómo se guarda un evento.

## Decisions

### D1 · Ningún evento lleva conversación para el administrador

`item_para_el_administrador` deja `session_id_truncated` en nulo para todos los eventos. Los dos CSV pierden la columna `session_id_hash`, en vez de dejarla vacía: una columna siempre vacía invita a rellenarla. El widget del Resumen deja de llevar el campo.

`conversacion_para_el_administrador` desaparece: la regla ya no distingue tipos de evento, y una función que siempre devuelve nulo es una trampa para quien la lea.

- **Por qué no una marca de grupo que sobreviva al borrado.** Es la otra salida que se le presentó al PO: conservaría la agrupación, pero dejaría en la base algo más de lo que hoy queda tras borrar una conversación, y el PO eligió esta (decisión 32).
- **Lo que pierde el administrador.** Agrupar por conversación, que reducía el ruido de los pares «señal de riesgo» + «se ofreció ayuda». Lo conserva quien atiende, que es quien lo necesita para el triaje.

### D2 · El panel lo pinta como lo que es

- **La cola del administrador es una lista.** La vista «Por sesión» solo le daría una tarjeta por evento, todas «Sin conversación asociada». El conmutador de vista se pinta solo para revisión clínica, y se decide por el rol de quien mira, como ya se decide el botón de la ficha del estudiante: decidirlo por los datos lo haría parpadear durante la primera carga.
- **El widget del Resumen** pasa a «Últimos eventos de seguridad»: una fila por evento, con fecha, tipo, gravedad y estado. El servidor manda cinco eventos, no treinta para agrupar: el nombre `last_5_safety_events` pasa a decir la verdad.

### D3 · La pestaña Seguridad cuenta todos los eventos

`metrics_safety` y el CSV de `tab=safety` dejan de filtrar por la investigación, en el numerador y en el denominador de la tasa (las respuestas de Mabel del rango, de todos). Ya no filtraban la cola, el Resumen ni las dos gráficas de la misma pestaña, que se tenían por operativas. La pestaña pasa a ser operativa entera, y sus textos lo dicen.

- **Por qué no bloquear el cambio de rol.** Cerraba solo la palanca del administrador; los cambios de consentimiento y los borrados de cuenta seguían moviendo las cifras. Lo que no se filtra por persona no se puede restar.
- **El consentimiento.** Que los eventos de seguridad cuenten para la operación de todos ya era así en el resto del panel (`consent_eligibility`, la tabla de lo que no se filtra: «required by SOS protocol»). El consentimiento v3.1 (bloque G) tiene que decirlo con esas palabras.

### D4 · Las cifras de la tesis, una vez y al cierre

Un script de solo lectura, `backend/scripts/cifras_de_seguridad_de_la_tesis.py`, saca para un rango de fechas las cifras de seguridad de quienes entran en la investigación en el momento de lanzarlo: eventos por día y por tipo, la tasa de respuestas con señal de riesgo, las claves más frecuentes y cuántas personas tuvieron detecciones. Solo agregados, sin identificadores. Se lanza una vez, al cerrar el estudio. Un solo número no se puede restar con nada.

### D5 · La prueba de la propiedad

Para cada salida del administrador (la cola, su PATCH, su CSV, el Resumen, la pestaña Seguridad y su CSV):

- lo que entrega de un evento es idéntico antes y después de ponerle `session_id` y `user_id` en nulo, que es lo que hace la base al borrar una conversación o una cuenta;
- lo que entrega la pestaña Seguridad y su CSV es idéntico con dos conjuntos de investigación distintos, y ninguna de sus consultas filtra por la persona del evento.

Es la propiedad que se rompió dos veces en A2, y la que una prueba campo a campo no ve.

## Risks / Trade-offs

- **La cola del administrador es más larga** → los filtros por tipo y estado siguen ahí, y la cola se ordena por estado y gravedad.
- **Las cifras de Seguridad del panel dejan de ser las de la tesis** → la pestaña lo dice, y el plan de cierre (G) apunta al script.
- **Una versión vieja del panel en caché** pide `session_id_truncated` y no lo encuentra → pinta los eventos sueltos, que es lo que este cambio quiere. El service worker se actualiza al recargar.

## Migration Plan

Sin migración. Servidor y panel van en el mismo despliegue. Revertir el commit lo deshace todo: no se transforma ningún dato.

## Open Questions

Ninguna para el PO: las decisiones 32, 33 y 34 están tomadas.
