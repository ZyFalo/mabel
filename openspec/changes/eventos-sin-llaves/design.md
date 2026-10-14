## Context

El panel tiene dos roles de personal. El administrador opera el sistema; el revisor clínico atiende a las personas. Solo el segundo puede saber quién está detrás de un evento de riesgo, y cada vez que lo mira queda una fila `view_student_identity`.

Hoy esa frontera es un solo campo: el servicio entrega `student: null` al administrador y nada más. El resto del evento (su `payload`, sus notas, su hora y la conversación a la que pertenece) sale igual para los dos roles, desde `_to_item` en `services/admin/safety_events_service.py`. Y lo que sale igual para los dos es justo lo que permite unir el evento con lo que el administrador ya ve con nombre en otras pantallas.

Las salidas que tocan eventos son cinco: la cola (`GET /admin/safety-events`), su PATCH, su CSV, el widget del Resumen y Métricas → Seguridad con su CSV. A ellas se suma la bitácora, que guarda una copia de cada nota.

## Goals / Non-Goals

**Goals:**
- Que el administrador no reciba nada que una un evento con un reporte, con una conversación con nombre o con una persona.
- Que la regla sea «solo sale lo permitido», para que un campo nuevo no vuelva a abrir la vía.
- Que cada llave tenga una prueba que caiga si vuelve.

**Non-Goals:**
- Llevar la correlación a cero. Con las horas de sesión y la bitácora intactas, queda una parte (pregunta 16 del plan).
- Cambiar lo que ve el revisor clínico, o Reportes.

## Decisions

### D1 · Dos vistas del mismo evento, y la del administrador es una lista de permitidos

`_to_item` se parte en dos: la vista clínica, que es la de hoy, y la del administrador. La segunda se construye campo por campo; no se parte de la primera quitando cosas.

Del `payload`, el administrador recibe solo cinco claves: `severity`, `keywords` y `filter`, de los eventos que escribe el filtro de riesgo, y `trigger` y `lines_shown`, de los que escribe el navegador al mostrar el panel de ayuda (`redirect_shown`, con su modelo cerrado). Son las que usa para priorizar y para saber qué detecta el filtro y qué se le enseñó a la persona. Cualquier otra clave, presente o futura, no sale.

- **Por qué no ampliar la lista de prohibidos.** Es lo que había, y por eso `report_id` salía: nadie lo prohibió al añadirlo. `message_id` está en el mismo caso: el filtro de salida lo guarda cuando se lo dan, y Reportes entrega el `message_id` de cada reporte junto a quién lo hizo. Hoy el chat no se lo da, así que no hay filas nuevas con él; con una lista de permitidos da igual.
- **Descartado: sacar los eventos `user_report` de las salidas del administrador.** El PO eligió que sigan viéndose, sin sus llaves (pregunta 15). Y sacarlos haría que los recuentos del Resumen y de la cola no cuadraran entre roles.

### D2 · Un evento que nace de un reporte no tiene conversación para el administrador

Para el administrador, `session_id_truncated` es `null` en los eventos `user_report`, en la cola y en el Resumen. En los dos CSV, la columna del seudónimo de conversación sale vacía en esas filas.

El prefijo es lo que agrupa un evento con los demás de su conversación. Sin él, el evento de un reporte queda suelto: el administrador sabe que alguien reportó algo, que es lo que ya sabe por Reportes, y nada lo une a un evento de riesgo.

En el panel, un evento sin conversación es su propio grupo. Hoy todos los que no tienen caen juntos bajo «(sin sesión)», y con este cambio serían todos los reportes de todos los estudiantes en una sola tarjeta.

### D3 · La hora: el administrador recibe la fecha

El administrador recibe `created_on`, la fecha del evento en la hora de Bogotá, y `created_at` en `null`. El revisor clínico recibe `created_at` como hoy, y `created_on` también.

- **Por qué un campo nuevo y no una hora a medianoche.** Una hora inventada se pinta como hora («00:00») y alguien acaba ordenando o restando con ella. Un `null` obliga a quien la use a decidir.
- **El orden.** La cola se ordena por estado, gravedad y hora. Para el administrador, el tercer criterio pasa a ser la fecha y, dentro del día, el `id` del evento. Los `id` son UUID al azar (`gen_random_uuid()`), así que el orden dentro del día no dice nada de la hora. Va en la consulta, no después: si se ordenara al final, la paginación seguiría cortando por hora.
- **El filtro por fechas** sigue igual: ya es por día.
- **La hora de la nota** no se toca. Es cuándo actuó el revisor, no cuándo ocurrió el evento.

### D4 · Las notas: que existen, no qué dicen

En la vista del administrador, cada entrada de `notes_history` lleva el estado, el rol y cuándo se escribió, con `note` en `null`. En la bitácora, la clave `notes` de una fila `review_safety_event` se sustituye por `notes_present` (verdadero o falso) al leerla para el administrador, en el listado y en el CSV.

Se filtra al leer. Las notas siguen guardadas enteras, el revisor las sigue leyendo, y las filas que ya existen quedan cubiertas sin tocar la base.

- **Descartado: avisar al revisor de que el administrador lee sus notas**, que era la salida sin código de la auditoría. Pide a la persona que cuide lo que la herramienta puede cuidar.

### D5 · Los CSV: sin seudónimo de persona

El CSV de la cola y el de Métricas → Seguridad pierden la columna `user_id_hash`. El de la cola cambia además `created_at` por `created_on`.

El seudónimo de persona es fijo: el mismo valor en todos los eventos de alguien. Eso permite juntar los eventos de una persona antes de atribuirlos, y un patrón de fechas es mucho más identificable que una fecha suelta. Los dos CSV firman en el mismo espacio, así que quitarlo de uno solo no cierra nada.

El seudónimo de conversación se queda, salvo en los eventos de un reporte (D2). Agrupa lo de una conversación, que es de un solo día, y es lo que permite contar conversaciones con eventos. Es el resto que se acepta.

A cambio, Métricas → Seguridad gana una cifra: cuántas personas distintas tuvieron al menos un evento en el rango, con el mismo filtro de quién entra en la investigación que el resto de la pestaña. Es un número, no una lista.

- **Lo que pierde la tesis**: contar eventos por participante desde un CSV. El PO ya había renunciado a unir los eventos de un participante con sus puntuaciones (R-1, 2026-09-22); esto lo extiende a agruparlos.
- **El `id` del evento** sigue en el CSV de la cola: es lo que une una fila del CSV con la misma fila del panel, y no une con ninguna otra cosa.

### D6 · El PATCH responde con la vista de quien lo hace

El PATCH devuelve la fila que el panel fusiona sobre la que tenía. Tiene que salir por la misma vista que el listado: si devolviera la clínica, el administrador recibiría la hora y las notas al marcar un evento.

### D7 · Dónde vive la decisión

La bandera que decide la vista es la que ya existe, `reveal_identity`, que el router calcula con `_reveals_identity`. No se añade otra: una segunda bandera podría quedar encendida con la primera apagada. Se renombra en el servicio a lo que significa ahora, que es la vista clínica entera y no solo la identidad.

El Resumen y Métricas son solo del administrador, así que usan siempre su vista.

## Risks / Trade-offs

- **El administrador pierde la hora para operar** (por ejemplo, ver que los eventos se concentran de noche) → la conserva el revisor, que es quien atiende. Si hiciera falta, una franja del día como dato agregado, sin fila por evento; no entra aquí.
- **El orden dentro del día deja de ser cronológico para el administrador** → el orden de atención lo dan el estado y la gravedad, que no cambian.
- **Queda correlación** → un evento con fecha y gravedad, frente a las sesiones con hora de cada estudiante. La auditoría estimó entre el 10 y el 35 % de las personas con eventos solo con quitar la hora; sin el seudónimo de persona baja, sin medir. Se documenta como riesgo aceptado.
- **Un evento de un reporte en un día con un solo reporte** se puede emparejar con ese reporte → no revela nada que Reportes no diga ya, y sin conversación ni seudónimos no lleva a ningún otro evento.
- **Una versión vieja del panel en caché** recibe `created_at: null` → el panel pinta «—» donde iba la hora; no rompe. El service worker se actualiza al recargar.

## Migration Plan

Sin migración. Se despliega de una vez: servidor y panel van en el mismo despliegue, y el panel nuevo entiende las dos formas. Para deshacerlo basta revertir el commit: no hay datos transformados.

## Open Questions

Ninguna para el PO: las dos decisiones están tomadas (preguntas 15 y 16).

Comprobado el 2026-10-13: la ficha de usuario solo cuenta los eventos de una persona para quien ya ve su identidad (`total_safety_events`, R-2), y el navegador solo escribe `redirect_shown`, con `trigger` y `lines_shown`. Por comprobar al empezar: que ninguna pestaña de Métricas entregue la hora exacta de un evento.
