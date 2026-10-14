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
- **El filtro por fechas** ya era por día, pero cortaba el día en UTC, y `created_on` es el día de Bogotá. Un evento de las 21:00 no salía al pedir su día y sí al pedir el siguiente: a quien no ve la hora, esa diferencia le decía que había sido después de las 19:00. Ahora corta en Bogotá, para los dos roles: al revisor le pasaba lo mismo, con la hora a la vista.
- **Una ventana móvil es un reloj.** El Resumen contaba los eventos de las últimas 24 horas (`safety_events_24h`). Cada evento sale de esa cuenta justo 24 horas después de ocurrir, y el panel pide el Resumen cada minuto para los contadores del menú: bastaba mirar cuándo bajaba la cifra para saber, al minuto, a qué hora había sido cada evento de ayer. Pasa a contar los de hoy en Bogotá (`safety_events_today`), que se vacían todos a medianoche. Las otras ventanas del Resumen (14 y 30 días) ya empezaban en una medianoche.
- **La hora de la nota** no se toca. Es cuándo actuó el revisor, no cuándo ocurrió el evento.

### D4 · Las notas: que existen, no qué dicen

En la vista del administrador, cada entrada de `notes_history` lleva el estado, el rol y cuándo se escribió, con `note` en `null` y `note_hidden` en `true`. En la bitácora, la clave `notes` de una fila `review_safety_event` se sustituye por `notes_present` (verdadero o falso) al leerla para el administrador. El CSV de la bitácora no exporta `details`, así que ahí no había nada que quitar.

- **Por qué una marca propia, `note_hidden`.** En el panel, `note` vacío ya significaba otra cosa: «se cambió el estado sin dejar nota». Sin la marca, una nota oculta se habría pintado con esa frase, que es falsa.
- **Las notas de otro administrador sí se entregan.** El administrador también puede marcar un evento y anotar, y esa nota es suya. Se ocultan las de revisión clínica y las antiguas sin rol, que no se sabe de quién son.
- **En la bitácora, por el destino y no por la acción.** `fila_para_el_administrador` no recibe la acción; `safety_event` con `notes` solo lo escribe `review_safety_event`. Las notas de un reporte, que escribe el administrador al moderar, no se tocan.

Se filtra al leer. Las notas siguen guardadas enteras, el revisor las sigue leyendo, y las filas que ya existen quedan cubiertas sin tocar la base.

- **Descartado: avisar al revisor de que el administrador lee sus notas**, que era la salida sin código de la auditoría. Pide a la persona que cuide lo que la herramienta puede cuidar.

### D5 · Los CSV: sin seudónimo de persona

El CSV de la cola y el de Métricas → Seguridad pierden la columna `user_id_hash`. El de la cola cambia además `created_at` por `created_on`.

El seudónimo de persona es fijo: el mismo valor en todos los eventos de alguien. Eso permite juntar los eventos de una persona antes de atribuirlos, y un patrón de fechas es mucho más identificable que una fecha suelta. Los dos CSV firman en el mismo espacio, así que quitarlo de uno solo no cierra nada.

El seudónimo de conversación se queda, salvo en los eventos de un reporte (D2). Agrupa lo de una conversación, que es de un solo día, y es lo que permite contar conversaciones con eventos. Es el resto que se acepta.

- **Descartado: dar a cambio una cifra de personas con eventos.** La primera versión de este cambio añadía a Métricas → Seguridad cuántas personas distintas tuvieron detecciones en el rango (`people_with_risk_events`), y se retiró antes de salir. Parece inocuo, un número y no una lista, pero la pestaña acepta cualquier rango de fechas, y restando rangos sale qué eventos son de la misma persona: si el día 3 hay una, el día 9 hay una, y entre el 3 y el 9 hay una sola, es la misma. Con pocas personas con eventos, que es lo esperable con 30 participantes, eso recompone el patrón de fechas de cada una: lo mismo que daba el seudónimo. Sin rango (desde siempre) deja de poderse restar hacia atrás, pero quien la mire cada día sigue sabiendo si el evento de hoy es de alguien nuevo. La cifra, si la tesis la necesita, se saca una vez, al cierre del estudio, con una consulta de agregados: un solo número no se puede restar con nada. Una prueba falla si alguna consulta de eventos del panel vuelve a contar o agrupar por persona.

Las filas de los dos CSV salen por día y después por `id`. En orden de hora, el propio archivo diría cuál fue antes.

- **Lo que pierde la tesis**: contar eventos por participante desde un CSV. El PO ya había renunciado a unir los eventos de un participante con sus puntuaciones (R-1, 2026-09-22); esto lo extiende a agruparlos.
- **El `id` del evento** sigue en el CSV de la cola: es lo que une una fila del CSV con la misma fila del panel, y no une con ninguna otra cosa.

### D6 · El PATCH responde con la vista de quien lo hace

El PATCH devuelve la fila que el panel fusiona sobre la que tenía. Tiene que salir por la misma vista que el listado: si devolviera la clínica, el administrador recibiría la hora y las notas al marcar un evento.

### D7 · Dónde vive la decisión

La bandera que decide la vista es la que ya existe, `reveal_identity`, que el router calcula con `_reveals_identity`. No se añade otra: una segunda bandera podría quedar encendida con la primera apagada. Conserva su nombre, aunque ahora decida la vista entera y no solo la identidad: renombrarla tocaba la ruta, el servicio y las pruebas de D-29 sin cambiar nada.

El nombre del tipo de evento que nace de un reporte vive junto al modelo (`models/safety_event.py::TIPO_DE_REPORTE`), y lo usan quien lo escribe (`report_service`) y quienes lo tratan distinto. Escrito a mano en cada sitio, una errata dejaba la regla sin efecto y nada fallaba.

El Resumen y Métricas son solo del administrador, así que usan siempre su vista.

Cada regla está escrita una vez, y las cuatro salidas del administrador (la cola, su CSV, el Resumen y el CSV de Seguridad) la toman de ahí. La primera versión las repetía, y la revisión de código lo señaló: quien arreglara una dejaría las otras.

- La conversación que el administrador puede asociar a un evento: `conversacion_para_el_administrador`.
- La vista de la cola y de su PATCH: `item_para_el_administrador`. El CSV de la cola, el widget del Resumen y las filas del CSV de Seguridad no arman ese objeto, pero leen cada campo con las mismas funciones; una prueba fija los seis campos que entrega el widget, y ninguno más.
- El día por el que se ordena en SQL: `core/fechas.py::dia_de_bogota_sql`, junto a `dia_de_bogota`, que es el día que se muestra. La zona horaria de `app/` también vive ahí.
- La gravedad: `extract_severity`, que la lee como la consulta que ordena la cola y con su mismo patrón (`CIFRAS_DE_GRAVEDAD`, de una a nueve cifras). Antes había tres lecturas distintas, y una gravedad guardada como cadena salía con valor en dos exportaciones y vacía en la tercera. El patrón de la consulta era `^\d+$`: once cifras lo pasaban y reventaban el CAST, y con él la cola entera.

## Risks / Trade-offs

- **El administrador pierde la hora para operar** (por ejemplo, ver que los eventos se concentran de noche) → la conserva el revisor, que es quien atiende. Si hiciera falta, una franja del día como dato agregado, sin fila por evento; no entra aquí.
- **El orden dentro del día deja de ser cronológico para el administrador** → el orden de atención lo dan el estado y la gravedad, que no cambian.
- **Queda correlación** → un evento con fecha y gravedad, frente a las sesiones con hora de cada estudiante. La auditoría estimó entre el 10 y el 35 % de las personas con eventos solo con quitar la hora; sin el seudónimo de persona baja, sin medir. Se documenta como riesgo aceptado.
- **Quien mira en vivo ve llegar el evento** → el contador de pendientes sube dentro del minuto en que ocurre, y lo mismo la cola si se recarga. Con el panel abierto, o con un programa que pregunte cada minuto, la hora de los eventos nuevos se sabe sin que ningún campo la lleve. No se cierra sin que el administrador vea los eventos con retraso (por ejemplo, al día siguiente), que es cambiarle la función; no entra aquí y se le plantea al PO. Lo que sí se cierra es lo que permitía saberla después: la hora guardada, el orden, el corte del filtro y la ventana de 24 horas.
- **La hora de una revisión acota la del evento** → una nota lleva cuándo se escribió, y la bitácora, cuándo se revisó cada evento. Si el revisor atiende un evento el mismo día, el administrador sabe que ocurrió antes de esa hora. Es la huella del trabajo del revisor, que el administrador supervisa; no se toca.
- **Un evento de un reporte en un día con un solo reporte** se puede emparejar con ese reporte → no revela nada que Reportes no diga ya, y sin conversación ni seudónimos no lleva a ningún otro evento.
- **Una versión vieja del panel en caché** recibe `created_at: null` → el panel pinta «—» donde iba la hora; no rompe. El service worker se actualiza al recargar.

## Migration Plan

Sin migración. Se despliega de una vez: servidor y panel van en el mismo despliegue, y el panel nuevo entiende las dos formas. Para deshacerlo basta revertir el commit: no hay datos transformados.

## Open Questions

Ninguna para el PO: las dos decisiones están tomadas (preguntas 15 y 16).

Comprobado el 2026-10-13: la ficha de usuario solo cuenta los eventos de una persona para quien ya ve su identidad (`total_safety_events`, R-2), y el navegador solo escribe `redirect_shown`, con `trigger` y `lines_shown`. Ninguna pestaña de Métricas entrega la hora de un evento: sus rangos ya cortaban el día en Bogotá (`_to_dt`), y el CSV de Técnicas lleva el día de cada respuesta, no su hora.

## Lo que este cambio encontró y no cierra

Las dos cosas son de la misma familia: algo de lo que el administrador ve de un evento **cambia** cuando un estudiante hace algo que el administrador también ve. Comparar dos lecturas dice qué eventos cambiaron, y la otra pantalla dice de quién eran.

**La conversación de un evento se vacía cuando se borra.** Al borrar una conversación, o una cuenta, sus eventos se conservan con `session_id` en nulo (D-14). Para el administrador pasan de «Sesión a1b2c3d4» a «Sin conversación asociada», y en los dos CSV pierden su seudónimo de conversación, con el mismo `id` de siempre. La bitácora le dice qué estudiante borró una conversación y cuándo (oculta cuál, no quién), y Usuarios, qué cuenta ya no está. Lo encontró la revisión de código de este cambio. Dos salidas, las dos del PO: que el administrador no vea la conversación de ningún evento (cada evento suelto, como ya los de un reporte), o que cada evento guarde al nacer una marca de grupo que sobreviva al borrado. La primera le quita al administrador la agrupación por conversación; la segunda deja en el evento algo más de lo que hoy queda tras borrar.

**La investigación filtra los eventos por algo que cambia persona a persona.** La tasa de respuestas con señal de riesgo, las claves más frecuentes y el CSV de Métricas → Seguridad cuentan solo los eventos de quien entra en la investigación (`consent_eligibility`: consentimiento con alcance de investigación y rol `student`). Ese filtro se aplica hoy a los eventos de siempre, así que cuando alguien entra o sale del conjunto, todos sus eventos aparecen o desaparecen a la vez de esas tres salidas. Comparar dos exportaciones, una de antes y otra de después, dice cuáles son. Y el administrador sabe quién entró o salió:

- **Porque lo hizo él.** Conceder el rol de revisión clínica a un estudiante lo saca del conjunto; quitárselo lo devuelve. Deja dos filas en la bitácora, que solo lee él.
- **Porque lo ve en la bitácora.** Un estudiante que cambia el alcance de su consentimiento, o lo revoca, entra o sale.
- **Porque lo ve en Usuarios, o lo hizo él.** Al borrarse una cuenta, sus eventos quedan sin dueño. Salen del CSV de Seguridad, que solo lleva los de quien entra; y, si la cuenta no entraba, entran en las dos cifras de la pestaña, que sí cuentan los eventos sin dueño. (La pestaña y su CSV no tratan igual esos eventos: otra cosa que resolver allí.)

Con el seudónimo de conversación, que el CSV de la cola comparte con el de Seguridad, las filas que cambian se llevan a la cola. No se arregla aquí: decidir qué eventos entran en las cifras de la tesis, y cuándo, es una decisión de método del PO, y la palanca que el administrador controla es el cambio de rol, que es el asunto de `alcances-del-admin`. Queda anotado en el plan de cierre para ese bloque.
