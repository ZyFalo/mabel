# admin-ui Specification

## Purpose
Cómo se ve y se comporta el panel de administración: el layout con su barra lateral y su cabecera, el Resumen, las tablas operativas, la ficha de usuario en panel lateral, Métricas, Configuración, la bitácora de solo lectura y los diálogos destructivos, con la piel de la marca. Nació en el cambio `admin-brand-skin` (2026-05-22) y se amplió con la reforma del panel de septiembre.
## Requirements
### Requirement: Admin layout con sidebar brand y header limpio

El layout del panel administrativo SHALL renderizar un sidebar de 220px sobre `var(--ink-900)` a la izquierda y un header de 64px con fondo blanco y `border-bottom: 1px solid var(--ink-200)` arriba (decisiones D-A1 + D-A2). El sidebar SHALL agrupar la navegación en tres bloques con encabezado micro-caps: Operación (Dashboard, Safety events, Reportes), Datos (Métricas, Calificación empatía, Usuarios) y Sistema (Configuración, Logs). El sidebar SHALL incluir, fijo al pie, un pill de perfil con el email enmascarado del admin (`e***@academia.umb.edu.co`), su rol y un botón "Salir". El header SHALL renderizar un breadcrumb "Panel administrativo / {sección}" a la izquierda y un pill compacto "Admin · {nombre} · Salir" a la derecha. El layout SHALL eliminar cualquier uso de `bg-accent`, `text-accent` o `border-accent` en código admin (decisión D-A5).

#### Scenario: Sidebar pinta ink-900 sin depender de --color-accent

Given que el panel admin está montado y el archivo `AdminSidebar.tsx` se renderiza
When se inspecciona el `background-color` computado del `<aside>` raíz
Then SHALL resolver a `#1A1110` (valor de `var(--ink-900)`)
And el árbol del admin NO SHALL contener ninguna clase `bg-accent`, `text-accent` ni `border-accent`

#### Scenario: Header limpio sin barra roja

Given que el admin abre cualquier ruta `/admin/*`
When se renderiza el header del layout
Then el `background-color` del header SHALL ser blanco (`#FFFFFF`)
And SHALL existir un `border-bottom` de `1px solid var(--ink-200)`
And NO SHALL existir ningún bloque con `bg-primary` que ocupe el ancho completo del header

#### Scenario: Pill de perfil enmascara email

Given que el admin está autenticado con email `admin.test@academia.umb.edu.co`
When se renderiza el pill de perfil del sidebar o header
Then el texto visible del email SHALL ser `a***@academia.umb.edu.co`
And el email completo NO SHALL aparecer en ningún nodo del DOM del pill

---

### Requirement: Dashboard ejecutivo brand-styled

La página `/admin` SHALL renderizar un header editorial con eyebrow `Panel ejecutivo` en `mabel-600/80`, título `Dashboard` en `text-4xl font-display text-ink-900` y subtítulo en `ink-500`. SHALL mostrar siete `MetricCard` (Total usuarios, Sesiones hoy, Safety events 24h, Reportes pendientes, Latencia promedio, SUS promedio, Calificación promedio) en grid fluido `2 / 3 / 4 / 7` con el layout descrito en D-A4 (label top, value 3xl, hint bottom, badge delta opcional, punto threshold). SHALL renderizar a continuación cuatro `ChartCard` (Sesiones por día — últimos 30 días, Distribución de ánimo, Latencia por día con línea de referencia 20 s, Activaciones de guardrails — últimos 14 días) con paleta brand (`CHART_COLORS` migrado a `mabel-600`, `ink-700`, `success-600`, `warn-600`). SHALL finalizar con un donut de safety events por tipo (últimos 30 días) y una tabla "Últimos 5 safety events" estilo plano (D-A3). Auto-refresh cada 30 s SHALL preservarse.

#### Scenario: KPIs threshold visual

Given que el endpoint `/admin/dashboard` devuelve `latency_avg_ms: 18000` y `sus_avg: 72`
When la página `/admin` se renderiza
Then la `MetricCard` "Latencia promedio" SHALL mostrar un punto verde junto al value `18.0 s`
And la `MetricCard` "SUS promedio" SHALL mostrar un punto verde junto al value `72.0`

#### Scenario: Dashboard no muestra ningún mensaje de usuario

Given que el dashboard hace polling y obtiene `last_5_safety_events`
When se renderiza la tabla "Últimos 5 safety events"
Then las columnas SHALL ser exactamente: Fecha, Tipo, Severidad, Estado
And NO SHALL aparecer ninguna columna ni tooltip que muestre `messages.content` o texto del estudiante

---

### Requirement: Tablas operativas (patrón canónico SafetyEvents)

Toda página tabular del panel admin (SafetyEvents, Reports, Users, EmpathyRatings, AuditLogs) SHALL aplicar el patrón canónico descrito en D-A3:

- Wrapper `bg-white`, `border: 1px solid var(--ink-200)`, `border-radius: var(--r-lg)`, `overflow: hidden`, `shadow: none`.
- Filtros como pills horizontales con `border: 1px solid var(--ink-200)`, `border-radius: 9999px`, fondo `var(--white)`, estado activo `bg: var(--mabel-50)` + `border: var(--mabel-600)` + `text: var(--mabel-700)`. Filtros viven encima del wrapper, no dentro de la tabla.
- Header tabla `bg: var(--ink-50)`, `text-[10px] uppercase tracking-[0.14em] text-ink-500 font-semibold`, padding `py-2 px-4`.
- Filas con `border-bottom: 1px solid var(--ink-100)`, hover `bg: var(--ink-50)/60`, padding `py-2.5 px-4`, transición 150 ms.
- Badges semánticos con paleta brand: severidad/estado mapeados a `success-{50/600}`, `warn-{50/600}`, `danger-{50/600}`, `info-{50/600}` (chips redondos con borde `border-{semantic}-200`).
- Paginación al pie del wrapper, `border-top: 1px solid var(--ink-100)`, `bg: var(--ink-50)/40`.
- Botón "Exportar CSV" en barra de acciones del wrapper, estilo `bg: var(--ink-900) text-white hover: ink-700`. Genera siempre CSV anonimizado con ids `sha256(value)[:16]`.
- Toda mutación admin de fila (cambio de estado, marcar revisado) SHALL escribir un registro en `audit_log`.

#### Scenario: SafetyEvents renderiza patrón canónico

Given que el admin abre `/admin/safety-events` con 12 eventos en BD
When la página renderiza
Then existe exactamente un wrapper con `border: 1px solid var(--ink-200)` y `border-radius` `--r-lg`
And el header tabla usa `text-[10px]` uppercase sobre `bg: var(--ink-50)`
And cada fila con `severity: high` SHALL mostrar un chip `bg-danger-50 text-danger-700 border-danger-200`
And ninguna fila SHALL renderizar el contenido del mensaje del estudiante

#### Scenario: Export CSV anonimiza ids

Given que el admin pulsa "Exportar CSV" en `/admin/safety-events`
When se genera el archivo CSV
Then la columna `user_id` SHALL contener strings de 16 caracteres hexadecimales (sha256[:16])
And NO SHALL aparecer ningún UUID original ni email completo

#### Scenario: Cambio de estado escribe audit_log

Given que el admin marca un safety event de `open` a `triaged`
When la mutación termina con éxito
Then el backend SHALL crear un registro en `audit_logs` con `action: "safety_event.update_status"` y el `admin_user_id` del actor

---

### Requirement: Ficha de usuario en panel lateral

La ficha del usuario SHALL ser única y vivir en el panel lateral `UserDetailDrawer` sobre `/admin/users`; NO SHALL existir una ruta `/admin/users/:id` (la página se retiró el 2026-09-13 por duplicar el mismo endpoint). El panel SHALL abrirse al pulsar una fila de estudiante y SHALL reflejar su estado en la URL como `?user=<uuid>`, de modo que un enlace externo —el reportante en `/admin/reports`— o una URL pegada a mano abran esa misma ficha.

El panel SHALL mostrar, con el lenguaje brand: cabecera con el nombre, secciones Identidad / Estado / Cohorte de estudio / Consentimiento / Actividad / Preferencias, y en el pie las acciones del usuario. Todos los datos SHALL respetar D-03 (sin `messages.content`) y el email SHALL aparecer siempre enmascarado.

#### Scenario: Email enmascarado en la ficha

Given que el admin abre la ficha de `juan.perez@academia.umb.edu.co`
When el panel lateral se renderiza
Then la fila "Email" SHALL mostrar `j***@academia.umb.edu.co`
And el email completo NO SHALL aparecer en ningún nodo del panel

#### Scenario: Enlace desde Reportes abre la ficha

Given que el admin pulsa el id del reportante en la tabla de `/admin/reports`
When la navegación termina
Then la URL SHALL ser `/admin/users?user=<uuid del reportante>`
And el panel lateral SHALL abrirse con la ficha de ese estudiante

#### Scenario: Verja de dos pasos para eliminar

Given que el admin abre la ficha de una cuenta activa
When el pie del panel se renderiza
Then SHALL ofrecer "Deshabilitar cuenta" y NO SHALL ofrecer "Eliminar permanentemente"
And tras deshabilitar, el panel SHALL permanecer abierto mostrando "Reactivar cuenta" y "Eliminar permanentemente"

#### Scenario: Cuentas administrativas protegidas

Given que el admin abre la ficha de una cuenta con `role = admin`
When el pie del panel se renderiza
Then NO SHALL ofrecer ninguna acción de ciclo de vida
And SHALL explicar que las cuentas administrativas no se pueden deshabilitar ni eliminar

---

### Requirement: Métricas con tabs A-E brand

La página `/admin/metrics` SHALL renderizar cinco tabs (A: Uso, B: Sesiones, C: Latencia, D: Empatía, E: Bienestar) sobre el patrón brand. Tabs SHALL ser `text-sm font-semibold`, estado inactivo `text-ink-500 border-b-2 border-transparent`, estado activo `text-mabel-700 border-b-2 border-mabel-600`, hover `text-ink-700`. Cada tab muestra una grid de `MetricCard` + uno o dos `ChartCard` con la misma paleta brand del dashboard. Cada tab SHALL exponer botón "Exportar CSV" (anonimizado) en la cabecera del card-shell.

#### Scenario: Tabs pintan con paleta brand

Given que el admin abre `/admin/metrics` y la tab activa es "Uso"
When se renderiza la barra de tabs
Then la tab "Uso" SHALL tener `border-bottom: 2px solid var(--mabel-600)` y `color: var(--mabel-700)`
And las otras cuatro tabs SHALL tener `border-bottom: 2px solid transparent` y `color: var(--ink-500)`

#### Scenario: Export CSV por tab

Given que el admin está en `/admin/metrics` tab "Empatía"
When pulsa "Exportar CSV"
Then el archivo descargado SHALL contener las columnas relevantes a empatía con ids `sha256(value)[:16]`

---

### Requirement: Configuración brand

La página `/admin/config` SHALL renderizar cards de configuración (`bg: var(--white)`, `border: 1px solid var(--ink-200)`, `border-radius: var(--r-lg)`, `padding: 20px`) agrupadas por bloque: Guardrails, SOS, Sistema. Toggles SHALL usar paleta brand: pista `var(--ink-200)` inactiva / `var(--mabel-600)` activa, knob blanco con `shadow-sm`. Inputs `text-base` con `border: var(--ink-200)`, focus `ring: var(--ring-mabel)`. Botón "Guardar" en cada card: variante primary `bg: var(--mabel-600) text-white hover: mabel-700`. Toda edición de Config SHALL escribir un registro en `audit_logs` con `action: "system_config.update"`, `key`, `old_value`, `new_value`.

#### Scenario: Toggle activo en mabel-600

Given que el admin abre `/admin/config` y `guardrails_enabled` está activo
When se renderiza el toggle correspondiente
Then la pista del toggle SHALL ser `var(--mabel-600)` y el knob SHALL estar a la derecha

#### Scenario: Edición de Config escribe audit_log

Given que el admin cambia `sos_severity_threshold` de `3` a `2` y pulsa "Guardar"
When la mutación termina con éxito
Then el backend SHALL crear un registro en `audit_logs` con `action: "system_config.update"`, `key: "sos_severity_threshold"`, `old_value: "3"`, `new_value: "2"`

---

### Requirement: Auditoría read-only

La página `/admin/logs` SHALL renderizar la tabla de `audit_logs` con el patrón canónico (D-A3), columnas: Fecha, Actor (email enmascarado), Acción, Recurso, Detalles (collapsable). SHALL ofrecer filtros pills: rango de fecha, tipo de acción, actor. SHALL ser estrictamente read-only: ningún botón de edición ni de borrado. SHALL ofrecer "Exportar CSV" anonimizado.

#### Scenario: AuditLogs sin acciones de mutación

Given que el admin abre `/admin/logs` con 30 registros en BD
When la tabla se renderiza
Then cada fila SHALL mostrar las 5 columnas descritas
And NO SHALL existir ningún botón "Editar", "Borrar" ni "Anular" en ninguna fila

#### Scenario: Email de actor enmascarado

Given que un registro de audit_log tiene `actor_email: "admin.test@academia.umb.edu.co"`
When la fila se renderiza
Then la columna "Actor" SHALL mostrar `a***@academia.umb.edu.co`

---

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

