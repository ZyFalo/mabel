## 1. Verificar contra el código y reproducir

- [x] 1.1 Releer la cadena de R3-1 en el código de hoy y anotar aquí cada eslabón con su ruta
  - `backend/app/services/report_service.py`: todo reporte crea, en la misma transacción, un evento `user_report` con el `user_id` de quien reporta, su conversación y `payload={"report_id": …}`. No mira la gravedad.
  - `safety_events_service.py::_sanitize_payload`: una lista de prohibidos (el contenido y las notas). `report_id` pasaba.
  - `frontend/src/pages/admin/SafetyEvents.tsx`: lo rotulaba «Código del reporte».
  - `schemas/admin.py::ReportAdminItem`: entrega `id`, `message_id` y `reporter_id` completos, con `created_at`.
- [x] 1.2 Montar la reproducción como prueba que hoy FALLA: `backend/tests/test_eventos_sin_llaves.py::TestLaReproduccion`. Antes del cambio encontraba el código del reporte, el prefijo de la conversación, la hora al microsegundo y el seudónimo de persona
- [x] 1.3 Comprobar que ninguna pestaña de Métricas entrega la hora exacta de un evento
  - Ninguna la entrega en un campo: sus rangos cortan el día en Bogotá (`_to_dt`) y el CSV de Técnicas lleva el día de cada respuesta.
  - Pero la hora salía por tres sitios que no son campos, y los tres se cierran aquí (grupo 3): el Resumen contaba una ventana móvil de 24 horas, el filtro por fechas de la cola cortaba el día en UTC, y el orden dentro del día.
- [x] 1.4 Línea base, la de A1: 2412 de pytest, 616 de vitest y 147 e2e

## 2. Dos vistas del evento (D1, D2, D6, D7)

- [x] 2.1 La vista del administrador se construye campo por campo (`item_para_el_administrador`); del `payload` salen solo `severity`, `keywords`, `filter`, `trigger` y `lines_shown` (`CLAVES_PARA_EL_ADMINISTRADOR`)
- [x] 2.2 En los eventos `user_report`, la vista del administrador no lleva el prefijo de la conversación. La regla está escrita una vez (`conversacion_para_el_administrador`) y la usan las cuatro salidas: la cola, su CSV, el Resumen y el CSV de Seguridad. El nombre del tipo vive en `models/safety_event.py::TIPO_DE_REPORTE`, y lo usa también quien lo escribe
- [x] 2.3 El PATCH responde con la vista de quien lo hace
- [x] 2.4 Pruebas: `TestLaVistaDelAdministrador` (7), `TestElTipoDelEventoDeUnReporte` (2) y `TestLaVistaClinica` (2)
- [x] 2.6 `payload` es JSONB libre: si no es un objeto, las dos vistas salen sin gravedad, sin payload y sin notas en vez de fallar, y el PATCH con nota lo sustituye por un objeto. La gravedad se lee en un solo sitio (`extract_severity`), igual que la lee la consulta que ordena la cola y con su mismo patrón (`CIFRAS_DE_GRAVEDAD`: de una a nueve cifras; con `^\d+$`, once cifras reventaban el CAST y la cola entera). La usan la cola, su CSV, el Resumen y el CSV de Seguridad, y el payload que recibe el administrador lleva esa misma. Pruebas: `TestUnPayloadConOtraForma` (23), `TestAnotarUnEventoConOtraForma` (6) y, contra PostgreSQL, `test_la_gravedad_que_ordena_es_la_que_se_ve`, con veinte `payload` distintos. Mutaciones: A2-M40 y A2-M41 (el Resumen o el CSV de Seguridad vuelven a leer la gravedad por su cuenta), A2-M43 (unas notas en un payload con otra forma tumban la vista), A2-M45 (anotar un evento con un payload que no es un objeto vuelve a fallar), A2-M46 (la gravedad vuelve a aceptar las cifras que no caben) y A2-M47 (el payload del administrador lleva otra gravedad que el campo)
- [x] 2.5 Mutaciones: A2-M1 (la lista vuelve a ser de prohibidos), A2-M2 (el prefijo vuelve), A2-M3 (el PATCH devuelve la vista clínica), A2-M20 (el reporte crea su evento con otro nombre) y A2-M39 (la regla de la conversación deja de mirar el tipo: caen la cola, el PATCH, los CSV, el Resumen y la reproducción)

## 3. La hora (D3)

- [x] 3.1 `created_on` para los dos roles, con `core/fechas.py::dia_de_bogota`; `created_at` en `null` para el administrador
- [x] 3.2 El orden de la cola para el administrador: estado, gravedad, día de Bogotá y, dentro del día, `id`. En la consulta (`list_with_filters(sin_hora=True)`), con la misma expresión de día que el Resumen y el CSV de Seguridad (`core/fechas.py::dia_de_bogota_sql`)
- [x] 3.3 El filtro por fechas de la cola corta el día en Bogotá, para los dos roles. Lo cortaba en UTC
- [x] 3.4 El Resumen cuenta los eventos de hoy (`safety_events_today`), entre dos medianoches de Bogotá, y no los de las últimas 24 horas (`safety_events_24h`), que era una ventana que se vaciaba evento a evento. El panel lo dice así: «N ocurrieron hoy»
- [x] 3.5 Pruebas: `TestLaHora` (6) y `TestElResumenNoEsUnReloj` (1); con PostgreSQL, el orden, la paginación, el día que ordena, el día que filtra y la cifra de hoy con el reloj parado (`tests/postgres/test_eventos_sin_llaves_en_postgres.py`, 5 con la de la gravedad)
- [x] 3.6 Mutaciones: A2-M4 (vuelve `created_at`), A2-M5 y A2-M6 (el orden vuelve a ser por hora), A2-M7 (el día es el de UTC), A2-M29 (la cifra vuelve a ser una ventana de 24 horas), A2-M30 y A2-M31 (el filtro vuelve a cortar en UTC), A2-M34 (la tarjeta vuelve a hablar de las últimas 24 horas), A2-M37 (el día que ordena es el de UTC), A2-M38 («hoy» se corta en el día de UTC) y A2-M42 (el orden vuelve a seguir la hora, con la zona bien puesta)

## 4. Las notas (D4)

- [x] 4.1 `notes_history` del administrador: estado, rol y cuándo; `note` en `null` y `note_hidden` en `true`. Las de otro administrador se entregan; una antigua sin rol se trata como clínica
- [x] 4.2 La bitácora para el administrador: en las filas de revisión de un evento, `notes` pasa a `notes_present`, salvo que la escribiera un administrador. El CSV de la bitácora no exporta `details`: no había nada que quitar allí
- [x] 4.3 Pruebas: `TestLasNotas` (4) y `test_bitacora_para_el_administrador.py::TestLasNotasDeLaRevision` (7). Una nota con un nombre y un correo dentro no llega al administrador por la cola, por el PATCH ni por la bitácora; el revisor la lee entera
- [x] 4.4 Mutaciones: A2-M8 (vuelve el texto), A2-M9 (una nota sin rol se da por del administrador), A2-M28 (la nota oculta no se marca), A2-M18 (la bitácora deja pasar la nota clínica) y A2-M19 (la bitácora oculta también la del administrador)

## 5. El Resumen (D2, D3)

- [x] 5.1 `_last_safety_events`: seis campos, y cada uno se lee con las mismas funciones que la vista del administrador de la cola. `created_on` sin hora, sin prefijo en los `user_report`, y orden por día y después por `id`
- [x] 5.2 Pruebas (`TestElResumen`, 4: una fija los seis campos que entrega el widget, y ninguno más) y mutaciones A2-M13 (vuelve la hora), A2-M14 (vuelve la conversación del reporte), A2-M15 (el orden vuelve a ser por hora) y A2-M44 (el widget gana un campo que nadie miró)

## 6. Los CSV, y lo que no se cuenta (D5)

- [x] 6.1 El CSV de la cola: sin `user_id_hash`, con `created_on` en vez de `created_at`, sin seudónimo de conversación en los `user_report`, y con las filas por día y después por `id`
- [x] 6.2 El CSV de Métricas → Seguridad: sin `user_id_hash`, sin seudónimo de conversación en los `user_report`, y con las filas por día y después por `id`. El día y la gravedad de cada fila se leen como en la cola y en su CSV
- [x] 6.3 Ninguna salida cuenta personas con eventos. La primera versión añadía esa cifra a Métricas → Seguridad (`people_with_risk_events`) y se retiró antes de salir: con el rango de fechas libre, restando rangos dice qué eventos son de la misma persona (`design.md`, D5)
- [x] 6.4 Pruebas: `TestLosCsv` (6), `TestElOrdenDeLosCsv` (2), `TestNadaCuentaPersonas` (3, con la contraprueba de su patrón) y `test_espacios_de_seudonimos.py`, que sigue en verde
- [x] 6.5 Mutaciones: A2-M10 y A2-M12 (un CSV une el reporte con su conversación), A2-M11 (el de la cola vuelve a llevar la hora), A2-M32 (la pestaña vuelve a traer una cifra de personas), A2-M33 (una consulta vuelve a contar personas con eventos), A2-M35 (el CSV de la cola pide sus filas en orden de hora) y A2-M36 (el de Seguridad sale en orden de hora). Las A2-M16 y A2-M17 eran de la cifra retirada y se fueron con ella

## 7. El panel

- [x] 7.1 La cola pinta el día cuando no hay hora (`diaSinHora`, sin pasar por `Date`), y la columna se llama «Fecha» y no «Fecha / hora»
- [x] 7.2 Un evento sin conversación es su propio grupo, «Sin conversación asociada»; ya no existe el grupo «(sin sesión)»
- [x] 7.3 Las notas ocultas: «Hay una nota de revisión clínica. Su texto solo lo ve quien atiende el caso». El rótulo «Código del reporte» se queda en el código: es lo que sigue viendo revisión clínica, que sí recibe `report_id`
- [x] 7.4 El Resumen: el día sin hora en el widget de últimas conversaciones, una fila por cada evento sin conversación, y «N ocurrieron hoy» en la tarjeta
- [x] 7.5 Métricas → Seguridad no cambia: la tarjeta de personas que esta tarea preveía se retiró con su cifra (6.3)
- [x] 7.6 Pruebas: `cola-sin-llaves.test.tsx` (9), nueve más en `formato-de-fechas.test.ts`, y dos casos de `e2e/panel-estados.spec.ts` («sin llaves: …»), con axe. `panel-accesibilidad.spec.ts` no cambia: mide la cola en reposo con los datos locales y sigue en verde
- [x] 7.7 Mutaciones: A2-M21 (el día vuelve a pasar por `Date`), A2-M22 y A2-M26 (los eventos sin conversación vuelven a un solo grupo, en la cola y en el Resumen), A2-M23 (una nota oculta se pinta como «sin nota»), A2-M24 (la columna promete una hora), A2-M25 (la cola solo sabe leer la hora) y A2-M27 (el Resumen pinta el día en crudo)

## 8. La reproducción, cerrada

- [x] 8.1 `TestLaReproduccion::test_un_reporte_no_lleva_a_ningun_evento` pasa: ningún valor común entre Reportes y las cinco salidas del administrador (la cola, la respuesta de su PATCH, su CSV, el Resumen y el CSV de Seguridad). `::test_el_evento_del_reporte_no_comparte_nada_con_los_demas` comprueba que el evento del reporte tampoco lleva a los otros eventos de esa persona
- [x] 8.2 `::test_como_revisor_clinico_la_union_sigue_ahi`: la misma búsqueda, como revisor clínico, sigue encontrando la conversación y la hora. Lo suyo no cambió

## 9. Documentación

- [x] 9.1 `docs/ADMIN_PANEL.md`: §4 («Dos vistas del mismo evento», con lo que queda), §4.bis, §3.1 y §3.3 (el Resumen), §6.5 (Seguridad) y §10.4.bis (la bitácora)
- [x] 9.2 `docs/API_REFERENCE.md`: las dos formas de `SafetyEventAdminItem`, los CSV, `safety_events_today`, que el filtro es por día de Bogotá, y que TODO reporte crea un evento. `docs/BACKEND_SERVICES.md`, `docs/FRONTEND_COMPONENTS.md` y `docs/DB_SCHEMA.md`, lo que les toca
- [x] 9.3 `docs/DATA_RETENTION_POLICY.md` (§6.6) y `CLAUDE.md` (sección Roles y recuentos): lo que el administrador ya no ve, y lo que queda. `docs/TESTING_STRATEGY.md`, las pruebas
- [x] 9.4 La guía de la persona de revisión clínica pasa al bloque G del plan: se escribe cuando exista el resumen diario (B3), que es lo que más tiene que explicar. Lo que este cambio le aporta queda anotado allí
- [x] 9.5 `docs/PLAN_DE_CIERRE_2026-10-13.md`: el estado (§7), el riesgo que queda (§3) y lo que este cambio encontró para los bloques siguientes (§4: A3, E y G)

## 10. Validación y despliegue

- [x] 10.1 pytest (2493, 8 de ellas contra PostgreSQL), vitest (634), tsc, ESLint, ruff, la construcción del panel y e2e (149) enteros, sobre el código que se commitea. Además, la vista del administrador se calculó con ese código sobre los 92 eventos que hay en producción, en solo lectura y sacando solo recuentos: ninguno lleva hora, identidad ni código de reporte, y los cuatro que nacen de un reporte salen sin conversación
- [x] 10.2 Revisión de código antes del commit, en tres pasadas
  - Antes de la primera, repasando el cambio como lo haría quien quiere saltárselo, salieron tres cosas que no viajan en ningún campo: la cifra de personas que el cambio añadía (retirada, 6.3), la ventana móvil de 24 horas del Resumen (3.4) y el corte en UTC del filtro por fechas (3.3).
  - Primera pasada, 8 hallazgos: seis atendidos (pruebas del orden de los dos CSV, la zona del día fuera de PostgreSQL, la regla de la conversación en un solo sitio, la zona horaria en un solo sitio, el rango de «hoy», y el texto de la ruta del CSV) y dos que quedan escritos como residuo: la hora de una revisión acota la del evento, y la conversación de un evento se vacía al borrarla.
  - Segunda pasada, 8 hallazgos, ninguno de fuga: la unidad del `date_trunc` en la prueba del orden, un `payload` que no es un objeto, la gravedad leída de tres maneras, el día en SQL en dos copias, los campos del widget sin prueba, y dos textos que decían de más.
  - Tercera pasada, 5 hallazgos, todos alcanzables solo con un `payload` escrito a mano: el PATCH con nota, las cifras que no caben en un entero (reventaban la cola entera, y ya lo hacían antes de este cambio), el payload del administrador con otra gravedad que el campo, y dos casos que le faltaban a la prueba de PostgreSQL.
  - Lo que el cambio encontró y no cierra va a `alcances-del-admin`: `design.md`, última sección.
- [x] 10.3 Commit `f1f27fa`, CI #125 en verde (3 min 6 s), paso a `master` como `93cb2a4` (22:08) y comprobación en producción, sin sesión de administrador y sin escribir nada:
  - el panel que sirve producción es el de `93cb2a4` (la versión que pinta Configuración) y trae los textos nuevos («Sin conversación asociada», «ocurrieron hoy»);
  - el esquema que publica la API (`/openapi.json`) trae `created_on`, `created_at` nulable y `note_hidden`;
  - la vista del administrador, calculada con ese código sobre los 93 eventos de producción en solo lectura: ninguno lleva hora, identidad ni código de reporte, y los cuatro que nacen de un reporte salen sin conversación.
