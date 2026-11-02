# admin-ui Specification

## Purpose
Cómo se ve y se comporta el panel de administración: el layout con su barra lateral y su cabecera, el Resumen, las tablas operativas, la ficha de usuario en panel lateral, Métricas, Configuración, la bitácora de solo lectura y los diálogos destructivos, con la piel de la marca. Nació en el cambio `admin-brand-skin` (2026-05-22) y se amplió con la reforma del panel de septiembre.
## Requirements
### Requirement: Admin layout con sidebar brand y header limpio

El layout del panel SHALL renderizar a la izquierda una barra lateral de 220 px sobre `var(--ink-900)`, que bajo 769 px se vuelve un cajón, y arriba una cabecera blanca de al menos 64 px con `border-bottom: 1px solid var(--ink-200)`. La barra SHALL agrupar la navegación del administrador en tres bloques: «Atención diaria» (Resumen, Eventos de seguridad, Reportes), «Datos» (Métricas y Usuarios) y «Sistema» (Configuración, Bitácora); a revisión clínica solo le SHALL mostrar «Eventos de seguridad», sin encabezados de grupo. Su pie SHALL llevar el correo enmascarado de quien entra, su rol, «Cambiar contraseña», «Cerrar sesión» y la versión de la app con el commit del despliegue. Los contadores de pendientes SHALL llevar `role="img"` y decir qué cuentan. La cabecera SHALL llevar la miga de pan dentro de `<nav aria-label="Ubicación">`; bajo 640 px la miga SHALL decir solo la sección, sin cortarla. El código del panel NO SHALL usar `bg-accent`, `text-accent` ni `border-accent`.

#### Scenario: Sidebar pinta ink-900

- **WHEN** se inspecciona el `background-color` computado del `<aside>` de la barra lateral
- **THEN** es el de `var(--ink-900)`
- **Verificado por**: `frontend/src/components/admin/__pruebas__/barra-lateral.test.tsx`

#### Scenario: Pill de perfil enmascara email

- **GIVEN** una cuenta de personal con el correo `admin.test@academia.umb.edu.co`
- **WHEN** se pinta el pie de la barra lateral
- **THEN** el correo visible es `a***@academia.umb.edu.co`, y el completo no aparece en ningún nodo
- **Verificado por**: `frontend/src/components/admin/__pruebas__/barra-lateral.test.tsx`

#### Scenario: La versión, para los dos roles

- **GIVEN** un build con `VITE_APP_VERSION=d0beb8f`
- **WHEN** entra administración o revisión clínica
- **THEN** el pie del menú dice «Mabel IA 1.0.0 · d0beb8f»
- **Verificado por**: `frontend/src/components/admin/__pruebas__/barra-lateral.test.tsx`, caso «el pie dice la versión a los dos roles»

#### Scenario: La miga de pan en el móvil

- **GIVEN** una pantalla de 390 px en «Eventos de seguridad»
- **WHEN** se pinta la cabecera
- **THEN** la miga dice «Eventos de seguridad» entero y no pinta «Panel administrativo»
- **Verificado por**: `frontend/e2e/panel-responsive.spec.ts` (texto cortado) y `frontend/src/components/admin/__pruebas__/barra-lateral.test.tsx`

#### Scenario: El menú no ofrece la carga del estudio

- **WHEN** entra administración
- **THEN** el grupo «Datos» tiene Métricas y Usuarios, y ningún enlace lleva a «Cargar datos del estudio» (decisión 63)
- **Verificado por**: `frontend/src/components/admin/__pruebas__/barra-lateral.test.tsx`, caso «el menú no ofrece «Cargar datos del estudio»»

---

### Requirement: Dashboard ejecutivo brand-styled

La página `/admin` («Resumen») SHALL mostrar, sobre el patrón brand:
- seis tarjetas: Usuarios registrados, Sesiones hoy, Eventos sin revisar, Reportes sin atender, Tiempo de respuesta y Satisfacción;
- tres gráficas: Sesiones por día (últimos 30 días), Tiempo de respuesta por día (con la referencia de 20 s) y Señales de riesgo detectadas (últimos 14 días);
- el donut de eventos de seguridad por tipo (últimos 30 días) y la tabla «Últimos eventos de seguridad».

NO SHALL mostrar nada del check-in: desde el cambio `alcances-del-admin` (decisión 35 del PO) no está la gráfica «Cómo se sienten». NO SHALL mostrar el SUS: desde el cambio `retiro-del-estudio` (decisión 63 del PO) el servidor ya no envía `sus_avg` y no está la tarjeta «Usabilidad (SUS)». Se refresca cada 30 s.

#### Scenario: KPIs threshold visual

Given que el endpoint `/admin/dashboard` devuelve `latency_avg_ms: 18000`
When la página `/admin` se renderiza
Then la tarjeta «Tiempo de respuesta» SHALL mostrar un punto verde junto a su valor

#### Scenario: El Resumen no muestra el SUS

Given que el endpoint `/admin/dashboard` no trae `sus_avg`
When la página `/admin` se renderiza
Then NO SHALL aparecer «Usabilidad (SUS)» ni ninguna tarjeta vacía en su lugar

#### Scenario: El Resumen no muestra el check-in

Given que el administrador abre el Resumen
When la página termina de cargar
Then NO SHALL aparecer «Cómo se sienten» ni ninguna otra gráfica del check-in
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/checkin-fuera-del-panel.test.tsx`

#### Scenario: Dashboard no muestra ningún mensaje de usuario

Given que el dashboard hace polling y obtiene `last_5_safety_events`
When se renderiza la tabla «Últimos eventos de seguridad»
Then las columnas SHALL ser exactamente: Fecha, Tipo, Severidad, Estado
And NO SHALL aparecer ninguna columna ni tooltip que muestre `messages.content` o texto del estudiante

### Requirement: Tablas operativas (patrón canónico SafetyEvents)

Las páginas tabulares del panel (Usuarios, Reportes, la Bitácora y la vista de lista de Eventos de seguridad) SHALL listar con `DataTable`, filtrar con `FilterBar` y `RangoDeFechas`, paginar con `Pagination` y pedir sus datos con `useListadoAdmin`. Cada una SHALL declarar el ancho mínimo en que su tabla se lee, y por debajo `DataTable` SHALL pintar tarjetas. La página de calificaciones de empatía se retiró el 2026-09-13 y no forma parte del panel.

Los estados, motivos, acciones, roles y consentimientos de sus filas SHALL pintarse con `Chip` o `ChipDeRol`, con texto de nivel 700 sobre fondo 50 y borde 200, salvo el azul de información y el gris neutro (texto 600), y cada combinación SHALL alcanzar 4,5:1. La severidad SHALL pintarse con `DistintivoDeSeveridad`. Las fechas con hora NO SHALL partirse en dos líneas.

Reportes, Eventos de seguridad (para el administrador) y la Bitácora SHALL ofrecer «Exportar CSV», con cada columna que identifica a una persona, una sesión o un evento seudonimizada con HMAC-SHA256 truncado a 16 caracteres, con la clave del despliegue y en el espacio de seudónimos propio de esa exportación. Toda mutación de una fila SHALL escribir una fila en `audit_logs` con quien la hizo como actor: el estado de un reporte o de un evento (`review_report`, `review_safety_event`) y deshabilitar, reactivar o eliminar una cuenta, o cambiar su grupo o su rol. Ninguna fila SHALL mostrar el contenido de un mensaje del estudiante (D-03).

#### Scenario: Estado y severidad de un evento en la cola

- **GIVEN** un evento `active` de severidad 4
- **WHEN** el administrador abre la lista de Eventos de seguridad
- **THEN** su estado dice «Sin revisar», y su severidad es un elemento con `role="img"` cuyo nombre empieza por «4 — Alta»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/severidad-en-el-panel.test.tsx` y `frontend/src/pages/admin/__pruebas__/estados-de-eventos-en-el-panel.test.tsx`

#### Scenario: Las piezas comunes

- **WHEN** se recorre el código de Usuarios, Reportes, Eventos de seguridad y la Bitácora
- **THEN** las cuatro importan `DataTable`, `FilterBar`, `RangoDeFechas`, `Pagination` y `useListadoAdmin`, y ninguna define su propia píldora ni su propio distintivo de severidad
- **Verificado por**: `frontend/src/test/capa-compartida-del-panel.test.ts`

#### Scenario: Tras un fallo, la lista no dice cuántos hay

- **GIVEN** que el servidor falla al pedir la lista de la cola o de Reportes
- **WHEN** se pinta la página
- **THEN** sale el aviso rojo y no la barra de páginas («Mostrando 0 – 0 de 0» diría que no hay ninguno)
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/paginacion-tras-un-fallo.test.tsx`, mutaciones D1P-M46 y M46b

#### Scenario: Exportar CSV seudonimiza

- **WHEN** el administrador exporta la cola de crisis
- **THEN** no lleva ningún identificador en claro ni seudónimo de persona
- **Verificado por**: `backend/tests/test_espacios_de_seudonimos.py` y `backend/tests/test_eventos_sin_llaves.py::TestLosCsv`

#### Scenario: Cambiar el estado deja rastro en la bitácora

- **GIVEN** un reporte `open`, un evento `active` y una cuenta de estudiante deshabilitada
- **WHEN** el administrador pasa el reporte a `triaged`, pasa el evento a `reviewed` o reactiva la cuenta
- **THEN** se escribe exactamente una fila en `audit_logs` (`review_report`, `review_safety_event` o `enable_user`), con el administrador como actor
- **Verificado por**: `backend/tests/test_mutaciones_del_panel_dejan_rastro.py`

#### Scenario: Ninguna fila muestra el mensaje

- **WHEN** se construye una fila de Reportes o de la cola de crisis
- **THEN** no lleva el contenido del mensaje
- **Verificado por**: `backend/tests/test_admin_no_message_content.py`

#### Scenario: Guarda invertida

- **WHEN** una página tabular vuelve a su propia píldora o a su propio distintivo, o una revisión deja de escribir su fila
- **THEN** falla la prueba del caso afectado
- **Verificado por**: mutaciones D1P-M11, D1P-M13 y D1P-M39 del diseño

---

### Requirement: Ficha de usuario en panel lateral

La ficha del usuario SHALL ser única y vivir en el panel lateral `UserDetailDrawer` sobre `/admin/users`, con su estado en la URL como `?user=<uuid>`. NO SHALL existir una ruta `/admin/users/:id`.

La ficha SHALL abrir con lo que se mira primero: el nombre, el correo enmascarado, el rol y el estado de la cuenta. Después, en este orden: Consentimiento, Actividad, Grupo (editable), Preferencias y los datos técnicos (código y fecha de registro). Las preferencias de voz SHALL decir lo que el estudiante tiene guardado; NO SHALL mostrar «Voz elegida» (decisión 24).

El pie SHALL llevar «Cerrar» y un único desplegable «Acciones sobre la cuenta» (`MenuDeAcciones`) con lo que se puede hacer: «Cambiar correo», «Conceder revisión clínica» o «Retirar revisión clínica», y, separadas y en rojo, «Deshabilitar…» en una cuenta activa, o «Reactivar cuenta» y «Eliminar permanentemente…» en una deshabilitada. Lo que no se ofrece SHALL explicarse dentro del desplegable. Una cuenta de administración NO SHALL ofrecer ninguna acción. Todos los datos respetan D-03 y el correo va siempre enmascarado.

#### Scenario: Email enmascarado en la ficha

- **GIVEN** la ficha de `juan.perez@academia.umb.edu.co`
- **WHEN** se pinta
- **THEN** dice `j***@academia.umb.edu.co`, y el correo completo no aparece en ningún nodo
- **Verificado por**: `frontend/src/components/admin/__pruebas__/cajon-de-usuario.test.tsx`

#### Scenario: Enlace desde Reportes abre la ficha

- **WHEN** el administrador pulsa «Ver ficha» en un reporte
- **THEN** la URL es `/admin/users?user=<uuid del reportante>` y se abre su ficha
- **Verificado por**: `frontend/e2e/panel-estados.spec.ts`

#### Scenario: Las acciones, agrupadas

- **GIVEN** la ficha de una cuenta de estudiante activa
- **WHEN** se pinta el pie
- **THEN** solo hay «Cerrar» y «Acciones sobre la cuenta»; al abrirlo aparecen «Cambiar correo», «Conceder revisión clínica» y, tras un separador, «Deshabilitar…» en rojo, y «Eliminar permanentemente» no se ofrece
- **Verificado por**: `frontend/src/components/admin/__pruebas__/ficha-con-acciones-agrupadas.test.tsx`

#### Scenario: Verja de dos pasos para eliminar

- **GIVEN** una cuenta deshabilitada
- **WHEN** se abre «Acciones sobre la cuenta»
- **THEN** ofrece «Reactivar cuenta» y «Eliminar permanentemente…», y no «Deshabilitar…»
- **Verificado por**: `frontend/src/components/admin/__pruebas__/ficha-con-acciones-agrupadas.test.tsx`

#### Scenario: La voz que tiene el estudiante

- **GIVEN** un estudiante con la voz general encendida y la lectura en voz alta encendida
- **WHEN** el administrador abre su ficha
- **THEN** dice que escucha a Mabel en voz alta y que le habla por voz, y no hay fila «Voz elegida»
- **Verificado por**: `frontend/src/components/admin/__pruebas__/ficha-con-acciones-agrupadas.test.tsx` y la prueba del backend de la ficha

#### Scenario: Sin `accessibility`, lo que hace la app

- **GIVEN** un estudiante con fila de preferencias y `accessibility` nula
- **WHEN** el administrador abre su ficha
- **THEN** dice que le habla a Mabel por voz y que no la escucha en voz alta, como la app (`voice_enabled !== false`); solo sin fila de preferencias dice «Sin datos»
- **Verificado por**: `backend/tests/test_ficha_del_estudiante.py::TestLaVoz`, mutación D1P-M51

#### Scenario: Cuentas administrativas protegidas

- **GIVEN** la ficha de una cuenta `admin`
- **WHEN** se pinta el pie
- **THEN** no ofrece «Acciones sobre la cuenta», y explica que las cuentas administrativas no se cambian desde el panel
- **Verificado por**: `frontend/src/components/admin/__pruebas__/ficha-con-acciones-agrupadas.test.tsx`

#### Scenario: Guarda invertida

- **WHEN** «Deshabilitar…» vuelve al pie, fuera del desplegable
- **THEN** cae la prueba de la ficha
- **Verificado por**: mutación D1P-M28 del diseño

---

### Requirement: Configuración brand

La página `/admin/config` SHALL empezar por un índice de sus cinco secciones (Consentimiento informado, Detección de riesgo, Líneas de crisis, Modelo de lenguaje y Estado del sistema), con enlaces a cada una. Cada sección SHALL ser una tarjeta blanca con borde `var(--ink-200)`. El interruptor de la detección de riesgo SHALL pintar su pista en verde encendido y en el rojo de peligro (`var(--danger-600)`) apagado: apagarla no es un estado neutro, y con la pista `var(--mabel-600)` de la marca encendido y apagado serían dos rojos. Un error de carga SHALL avisarse con `BannerDeError`, que ofrece reintentar. «Estado del sistema» SHALL decir la versión de la app y el commit del despliegue. Toda edición de Configuración SHALL escribir una fila `change_config` en `audit_logs`.

#### Scenario: El índice

- **WHEN** se abre Configuración
- **THEN** antes de la primera sección hay un `nav` con cinco enlaces, y cada uno lleva a la sección de su nombre
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/consentimiento-en-configuracion.test.tsx`

#### Scenario: El interruptor de la detección dice su estado

- **GIVEN** la detección de riesgo encendida
- **WHEN** se pinta su interruptor, y después se apaga
- **THEN** su pista es verde encendida y `var(--danger-600)` apagada
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/dialogos-de-configuracion.test.tsx`

#### Scenario: Edición de Config escribe audit_log

- **WHEN** el administrador guarda un cambio de configuración
- **THEN** el backend escribe una fila `change_config` con el antes y el después
- **Verificado por**: `backend/tests/test_admin_config.py`

---

### Requirement: Auditoría read-only

La página `/admin/logs` («Bitácora») SHALL renderizar `audit_logs` con el patrón de las tablas del panel: fecha y hora sin partir, actor (correo enmascarado), rol (`ChipDeRol`), acción (`Chip` con su color de familia; la consulta de identidad, rellena en rojo), detalle e IP; filtros por actor, rol, acción y rango de fechas, que corta el día en Bogotá. SHALL ser estrictamente de solo lectura y ofrecer «Exportar CSV» seudonimizado.

#### Scenario: AuditLogs sin acciones de mutación

- **WHEN** se pinta la Bitácora
- **THEN** ninguna fila tiene un botón de editar, borrar ni anular
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/bitacora-sin-identidades.test.tsx`

#### Scenario: Email de actor enmascarado

- **GIVEN** una fila cuyo actor es `admin.test@academia.umb.edu.co`
- **WHEN** se pinta
- **THEN** la columna «Actor» dice `a***@academia.umb.edu.co`
- **Verificado por**: `backend/tests/test_bitacora_para_el_administrador.py`

### Requirement: Modal destructivo `DisableUserModal`

El modal de deshabilitar usuario SHALL renderizar sobre un backdrop `bg: rgba(26, 17, 16, 0.45)` (ink-900 a 45 %). La card centrada SHALL tener `bg: var(--white)`, `border-radius: var(--r-xl)`, `box-shadow: var(--shadow-brand)`, `max-width: 480px`, `padding: 0` (el padding lo lleva el header band + body). SHALL tener un header band con `bg: var(--danger-50)`, `border-bottom: 1px solid var(--danger-200)`, icono de advertencia y título "Deshabilitar usuario" en `text-lg font-display text-danger-700`. El body SHALL mostrar el email enmascarado del usuario, un textarea opcional para "Motivo (interno)" y los dos botones al pie: "Cancelar" (variante ghost, `text-ink-700`) y "Deshabilitar" (variante destructive `bg: var(--danger-600) text-white`). Al confirmar SHALL escribir audit_log con `action: "user.disable"`, `target_user_id`, `reason`.

#### Scenario: Modal centrado con backdrop brand

Given que el admin pulsa "Deshabilitar" en `/admin/users/abc123`
When el modal monta
Then existe un backdrop con `background-color` `rgba(26, 17, 16, 0.45)`
And la card del modal SHALL tener `max-width: 480px` y `border-radius: var(--r-xl)`
And el header band del modal SHALL tener `background-color: var(--danger-50)`

#### Scenario: Confirmación escribe audit_log

Given que el admin completa "Motivo: comportamiento abusivo" y pulsa "Deshabilitar"
When la mutación termina con éxito
Then el backend SHALL crear un registro en `audit_logs` con `action: "user.disable"`, `target_user_id: "abc123"`, `metadata: {"reason": "comportamiento abusivo"}`
And el modal SHALL cerrarse y la lista de usuarios SHALL reflejar el estado "Deshabilitado"

### Requirement: Los listados del panel descartan respuestas que llegan fuera de orden
`useListadoAdmin` SHALL mostrar siempre la respuesta de la petición más reciente. Una respuesta de una petición anterior que llegue después NO SHALL reemplazar lo que se muestra.

#### Scenario: Dos peticiones que se cruzan
- **GIVEN** un filtro cambiado dos veces seguidas
- **WHEN** la respuesta de la primera petición llega después que la de la segunda
- **THEN** el listado muestra los datos de la segunda
- **Verificado por**: `frontend/src/hooks/__pruebas__/listado-admin.test.tsx`, caso «descarta una respuesta que llega después de otra más nueva»

#### Scenario: Guarda invertida
- **WHEN** se quita la comprobación de la petición vigente
- **THEN** el caso anterior falla
- **Verificado por**: mutación M13 del diseño

### Requirement: El Resumen no mantiene encendido el modelo
El Resumen del panel SHALL comprobar la salud del modelo una vez al abrirse y otra cada vez que se pulsa «Actualizar» o «Reintentar», y NO SHALL sondearla con un temporizador mientras el modelo esté despierto o caído. El refresco periódico de las cifras del Resumen NO SHALL llamar a la ruta de salud del modelo.

Mientras la respuesta sea que el modelo está despertando, el Resumen SHALL volver a preguntar cada 30 s, ocho veces como mucho, y SHALL dejar de hacerlo en cuanto la respuesta sea otra.

#### Scenario: Una comprobación al entrar y ninguna más
- **GIVEN** el Resumen abierto con la pestaña visible, usando el gancho real de la salud del modelo, y el modelo despierto
- **WHEN** pasan diez minutos
- **THEN** hubo una sola petición a `/llm/health`, y varias a `/admin/dashboard`
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/resumen-no-despierta-al-modelo.test.tsx` («comprueba el modelo una vez al entrar y no vuelve a preguntar solo»)

#### Scenario: «Actualizar» y «Reintentar» vuelven a comprobar
- **WHEN** el administrador pulsa «Actualizar», o «Reintentar» cuando las cifras no cargaron
- **THEN** sale una segunda petición a `/llm/health`
- **Verificado por**: `resumen-no-despierta-al-modelo.test.tsx` («“Actualizar” vuelve a comprobarlo» y «“Reintentar”, cuando las cifras no cargaron, también comprueba el modelo»)

#### Scenario: Mientras despierta, se le sigue, y al responder se para
- **GIVEN** un modelo que responde «despertando» dos veces y después «despierto»
- **WHEN** pasa el tiempo
- **THEN** hay una petición más a los 30 s y otra a los 60 s, y ninguna en los diez minutos siguientes
- **Verificado por**: `resumen-no-despierta-al-modelo.test.tsx` («si el modelo estaba despertando, vuelve a preguntar hasta que responde, y ahí se detiene»)

#### Scenario: El seguimiento tiene tope
- **GIVEN** un modelo que nunca termina de despertar
- **WHEN** pasan veinte minutos
- **THEN** hubo nueve peticiones a `/llm/health`: la de entrada y ocho de seguimiento
- **Verificado por**: `resumen-no-despierta-al-modelo.test.tsx` («si no llega a despertar, deja de preguntar a los cuatro minutos»)

#### Scenario: Guardas invertidas
- **WHEN** el Resumen vuelve a pasar un intervalo de sondeo, «Actualizar» deja de comprobar, el seguimiento pierde su tope, deja de preguntar o corre con el modelo despierto
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones A1-M16, A1-M17 y A1-M21 a A1-M23 (`tasks.md`, grupo 6)

### Requirement: Los filtros por fecha del panel cortan el día en Bogotá

Los filtros «Desde» y «Hasta» de Reportes (listado y CSV), Usuarios (fecha de registro), la Bitácora (listado y CSV) y la cola de eventos SHALL cortar el día en la zona de Bogotá: pedir el día D SHALL devolver lo ocurrido entre las 00:00 y las 23:59:59,999999 de D en Bogotá, y nada de D+1. La regla SHALL vivir en `backend/app/core/fechas.py`, y las cotas de Métricas SHALL salir de allí. Las fechas que el panel pinta SHALL estar en la hora de Bogotá, esté donde esté el navegador, y los «hoy» del panel (los revisados hoy de Reportes, el rango por defecto de Métricas) SHALL ser días de Bogotá; la ficha de una conversación del estudiante sigue la zona de su navegador.

#### Scenario: Un registro de las 21:00

- **GIVEN** un reporte, una cuenta, una fila de la bitácora y un evento de las 21:00 del 13 de octubre en Bogotá (las 02:00 del 14 en UTC)
- **WHEN** se filtra por el 13 de octubre
- **THEN** cada uno sale, y al filtrar por el 14 no sale ninguno
- **Verificado por**: `backend/tests/test_filtros_de_fecha_en_bogota.py`

#### Scenario: Lo que se pinta, también en Bogotá

- **GIVEN** el navegador en UTC y un instante de las 21:30 del 12 de octubre en Bogotá (las 02:30 del 13 en UTC)
- **WHEN** el panel lo pinta, o cuenta los reportes revisados hoy a las 22:00 de Bogotá
- **THEN** dice 12/10/2026 a las 09:30 p. m., y el reporte revisado ese día cuenta como de hoy
- **Verificado por**: `frontend/src/utils/__pruebas__/formato-de-fechas.test.ts` y `frontend/src/pages/admin/__pruebas__/hoy-en-bogota.test.tsx`

#### Scenario: Guarda invertida

- **WHEN** un filtro vuelve a cortar en UTC, Métricas vuelve a escribir sus propias cotas, o una fecha o un «hoy» del panel vuelve a la zona del navegador
- **THEN** cae su caso
- **Verificado por**: mutaciones D1P-M36, M49, M49b, M49c y M52 del diseño

### Requirement: Métricas con cuatro pestañas brand

La página `/admin/metrics` SHALL renderizar cuatro pestañas sobre el patrón brand: Uso, Bienestar, Rendimiento y Seguridad. Cada pestaña SHALL exponer el botón «Exportar CSV» (anonimizado), salvo Bienestar, que no tiene CSV. NO SHALL haber pestaña «Estudio» (decisión 63 del PO).

Bienestar SHALL mostrar solo la Satisfacción (los corazones con que se califica una conversación). Un aviso fijo SHALL decir que el panel no muestra el check-in y que los check-ins de la tesis salen al cierre del estudio (decisión 35 del PO).

#### Scenario: Tabs pintan con paleta brand

Given que el admin abre `/admin/metrics` y la tab activa es «Uso»
When se renderiza la barra de tabs
Then la tab «Uso» SHALL tener `border-bottom: 2px solid var(--mabel-600)` y `color: var(--mabel-700)`
And las otras tres tabs SHALL tener `border-bottom: 2px solid transparent` y `color: var(--ink-500)`

#### Scenario: Sin pestaña Estudio

Given que el admin abre `/admin/metrics`
When se renderiza la barra de tabs
Then NO SHALL aparecer una pestaña «Estudio» ni se SHALL pedir `GET /admin/metrics/study`

#### Scenario: Bienestar sin check-in

Given que el admin abre la pestaña Bienestar
When termina de cargar
Then SHALL ver la Satisfacción y el aviso de que el check-in no se muestra
And NO SHALL ver ninguna gráfica del check-in ni el botón «Exportar CSV»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/checkin-fuera-del-panel.test.tsx`

#### Scenario: Export CSV por tab

Given que el admin está en `/admin/metrics`, en la pestaña Uso
When pulsa «Exportar CSV»
Then el archivo descargado SHALL contener las columnas de Uso, con los identificadores seudonimizados

### Requirement: El diálogo de cambio de correo conoce todos los dominios que acepta el servidor
El diálogo «Cambiar correo» del panel SHALL comprobar el correo nuevo contra los dominios que la API de la institución devuelve (o, mientras no la tenga, contra los del archivo de la institución del cliente), y NO SHALL escribirlos. El texto del error SHALL nombrar todos ellos; con un solo dominio, SHALL seguir siendo «Tiene que ser un correo @academia.umb.edu.co.». El marcador del filtro «Actor» de la bitácora NO SHALL escribir el nombre de la universidad.

#### Scenario: Con dos dominios, el segundo vale
- **GIVEN** la API responde `email_domains: ["academia.umb.edu.co", "otra.edu.co"]`
- **WHEN** el administrador escribe `ana@otra.edu.co` y un motivo válido
- **THEN** el botón «Cambiar correo» se habilita y no aparece el error de dominio
- **Verificado por**: `frontend/src/components/admin/__pruebas__/cambio-de-correo-con-varios-dominios.test.tsx`

#### Scenario: Con un dominio, el texto es el de siempre
- **WHEN** el administrador escribe un correo de otro dominio
- **THEN** el error dice «Tiene que ser un correo @academia.umb.edu.co.»
- **Verificado por**: `frontend/src/components/admin/__pruebas__/cambio-de-correo-institucional.test.tsx` (sin cambios)

#### Scenario: El marcador del filtro de la bitácora
- **WHEN** se abre la bitácora
- **THEN** el campo «Actor» muestra «admin@umb o uuid», compuesto con el nombre corto de la institución
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/` (las pruebas existentes de la bitácora, sin cambios) y `backend/tests/test_institucion_en_un_sitio.py::TestElGuardian::test_ninguna_institucion_fuera_del_archivo_en_el_cliente`

### Requirement: La sección «Modelo de lenguaje» muestra las fichas declaradas
La sección «Modelo de lenguaje» de `/admin/config` SHALL pintar lo que recibe de `GET /admin/llm-info`, sin ningún motor escrito en el cliente:
- una entrada por ficha declarada, con su nombre y su descripción, y cuál responde ahora;
- la ficha entera del motor activo: modelo, dirección, clave enmascarada, tiempo de espera, plazo del arranque en frío, topes, ventana, cómo se apaga su razonamiento, el prompt (plegado) y los nombres que el filtro de identidad no le deja decir, y, en cada valor que sale del entorno, la variable de la que sale;
- la última prueba de conexión, el botón para repetirla y el aviso cuando se probó otro modelo.

Para elegir otro motor, cada ficha no activa SHALL ofrecer un botón que manda su id a `PATCH /admin/config/llm_provider_active`. Si la ficha declara un aviso, SHALL preguntarse antes; si el administrador no confirma, NO SHALL mandarse nada. El nombre del motor activo que pinta el chip del Resumen SHALL ser el `provider_label` que manda el servidor.

#### Scenario: Pinta los motores que declara el servidor
- **GIVEN** un servidor que declara un motor con un nombre que el cliente no conoce
- **WHEN** el administrador abre la sección
- **THEN** ve ese motor con su nombre, y cuál responde ahora
- **Verificado por**: `frontend/src/components/admin/__pruebas__/seccion-del-modelo.test.tsx` › «pinta los motores que declara el servidor»

#### Scenario: Elegir un motor
- **WHEN** el administrador pulsa el botón de una ficha no activa
- **THEN** sale un `PATCH` con su id; si la ficha declara aviso, antes se pregunta, y si no confirma, no sale nada
- **Verificado por**: `seccion-del-modelo.test.tsx` › «al elegir un motor manda su id» y «un motor con aviso pregunta antes de activarse»

#### Scenario: El chip pinta el nombre de la ficha
- **WHEN** la salud del modelo trae `provider_label`
- **THEN** el chip dice «Motor activo» con ese nombre, y no con el id
- **Verificado por**: `frontend/src/components/chat/__pruebas__/chip-con-el-nombre-de-la-ficha.test.tsx`

#### Scenario: En el navegador, sin violaciones
- **WHEN** el administrador abre Configuración contra el servidor de verdad
- **THEN** ve las fichas declaradas, cuál responde, puede elegir otra y volver, y axe no encuentra violaciones
- **Verificado por**: `frontend/e2e/motores-declarados.spec.ts`

#### Scenario: Guardas invertidas
- **WHEN** la sección pinta una lista escrita en el cliente, elegir un motor con aviso no pregunta, el cambio manda el nombre en vez del id, o el chip pinta el id
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones C1-M19, C1-M20, C1-M21 y C1-M22 del diseño

