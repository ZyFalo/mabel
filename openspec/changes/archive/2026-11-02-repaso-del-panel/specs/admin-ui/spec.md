## MODIFIED Requirements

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

La página `/admin` («Resumen») SHALL ordenarse en cuatro secciones, cada una con su `h2`, en este orden:
1. «Lo que pide atención»: «Eventos sin revisar» y «Reportes sin atender» como `TarjetaDeAtencion` (la cifra, su explicación y un enlace a la cola o a los reportes), y la lista «Últimos eventos de seguridad»;
2. «Cómo responde Mabel»: la media del tiempo de respuesta en la cabecera de su gráfica por día, con la referencia de 20 s;
3. «Cómo se usa»: usuarios registrados (los nuevos de la semana bajan de línea antes que tapar la etiqueta), conversaciones de hoy y satisfacción, y la gráfica de conversaciones por día;
4. «Señales de riesgo»: la gráfica de los últimos 14 días y el reparto por tipo de los últimos 30.

Las cifras SHALL ser las mismas que antes del cambio, y NO SHALL añadirse ningún dato a lo que recibe el administrador. NO SHALL mostrar nada del check-in, ni el SUS ni otra cifra de los cuestionarios del estudio (decisión 63: los cuestionarios del estudio se pasan y se analizan fuera de la aplicación, con Google Forms). La línea de estado de la cabecera (el modelo, «Actualizado» y «Actualizar») SHALL partirse en varias líneas antes que solaparse. Se refresca cada 30 s.

#### Scenario: Lo que pide atención va primero

- **GIVEN** 247 eventos sin revisar y 2 reportes sin atender
- **WHEN** se pinta el Resumen
- **THEN** el primer `h2` es «Lo que pide atención», sus dos tarjetas van antes que cualquier otra cifra en el documento, y cada una tiene un enlace a su sección
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/resumen-por-preguntas.test.tsx`

#### Scenario: KPIs threshold visual

- **GIVEN** que `/admin/dashboard` devuelve `latency_avg_ms: 18000`
- **WHEN** se pinta el Resumen
- **THEN** el tiempo de respuesta lleva el punto verde
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/resumen-por-preguntas.test.tsx`

#### Scenario: Sin el SUS

- **WHEN** se pinta el Resumen
- **THEN** no aparece «Usabilidad (SUS)» ni nada de los cuestionarios del estudio, y «Cómo se usa» enseña tres cifras
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/resumen-por-preguntas.test.tsx`, caso «no enseña el SUS ni nada de los cuestionarios del estudio»

#### Scenario: La línea de 20 s se ve aunque la media quede por debajo

- **GIVEN** tiempos de respuesta por día de entre 9,8 y 12,4 s
- **WHEN** se pinta la gráfica del tiempo de respuesta
- **THEN** el eje llega a 20 s y la línea de referencia se pinta (el mismo cálculo, `ejeDeLatencia`, que Métricas → Rendimiento)
- **Verificado por**: `frontend/src/utils/__pruebas__/ejes-de-graficas.test.ts` y `frontend/e2e/panel-estados.spec.ts` («Resumen · la línea de 20 s se ve aunque la media quede por debajo»), mutaciones D1P-M47 y M47b

#### Scenario: El eje de segundos no repite marcas

- **GIVEN** tiempos de respuesta por día de entre 0,1 y 1,8 s
- **WHEN** se pinta su gráfica
- **THEN** las marcas del eje son distintas entre sí y llevan un decimal
- **Verificado por**: `frontend/src/utils/__pruebas__/ejes-de-graficas.test.ts`

#### Scenario: El Resumen no muestra el check-in

- **WHEN** el administrador abre el Resumen
- **THEN** no aparece «Cómo se sienten» ni ninguna otra gráfica del check-in
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/checkin-fuera-del-panel.test.tsx`

#### Scenario: Dashboard no muestra ningún mensaje de usuario

- **WHEN** se pinta la lista «Últimos eventos de seguridad»
- **THEN** cada evento lleva exactamente su día, su tipo, su severidad y su estado, y nada del contenido de un mensaje
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/eventos-sueltos.test.tsx`

#### Scenario: Guarda invertida

- **WHEN** las cifras de uso vuelven a pintarse antes que las de atención
- **THEN** cae la prueba del orden
- **Verificado por**: mutación D1P-M25 del diseño

---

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

### Requirement: Métricas con tabs A-E brand

La página `/admin/metrics` SHALL tener cuatro pestañas, navegables con las flechas: Uso, Bienestar, Rendimiento y Seguridad. La pestaña Estudio se retiró (decisión 63), con sus rutas del servidor: una dirección con `tab=study` SHALL abrir Uso, y el cliente NO SHALL pedir `/admin/metrics/study` ni su CSV. La Bitácora NO SHALL ofrecer `study_import` en su filtro, y SHALL seguir pintando con su nombre las filas viejas de esa acción. Su barra SHALL elegir el rango con `RangoDeFechas` y el grupo con su desplegable, y bajo 768 px SHALL plegarse con el rango y el grupo a la vista en su resumen. «Actualizar» y «Exportar CSV» SHALL ir en la cabecera de la página; Bienestar no tiene CSV. Los ejes que cuentan SHALL marcar números enteros, los de tiempo SHALL usar segundos sin marcas repetidas, y los números grandes SHALL llevar separador de miles. Bienestar SHALL mostrar solo la Satisfacción, con un aviso fijo de que el panel no muestra el check-in.

#### Scenario: Las pestañas

- **WHEN** se pinta Métricas en un móvil
- **THEN** las cuatro pestañas van de dos en dos, sin una fila desigual, y la activa es la única en el orden del tabulador
- **Verificado por**: `frontend/src/components/admin/__pruebas__/pestanas.test.tsx` y `frontend/e2e/panel-responsive.spec.ts`

#### Scenario: Cambiar de pestaña no llena el historial

- **GIVEN** Métricas abierta desde otra página
- **WHEN** se recorren las pestañas con las flechas y se pulsa «Atrás»
- **THEN** se sale de Métricas: cada pestaña sustituye la entrada del historial
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/pestanas-sin-historial.test.tsx`, mutación D1P-M50

#### Scenario: Un enlace viejo a la pestaña Estudio

- **GIVEN** la dirección `/admin/metrics?tab=study`
- **WHEN** se abre Métricas
- **THEN** está activa «Uso», la dirección dice `tab=usage` y no sale ninguna petición a una ruta del estudio
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/metricas-sin-estudio.test.tsx`

#### Scenario: Bienestar sin check-in

- **WHEN** el administrador abre la pestaña Bienestar
- **THEN** ve la Satisfacción y el aviso, y ni una gráfica del check-in ni «Exportar CSV»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/checkin-fuera-del-panel.test.tsx`

#### Scenario: Un eje que cuenta personas

- **GIVEN** usuarios activos por día de 1 a 3
- **WHEN** se pinta su gráfica
- **THEN** ninguna marca del eje es un decimal
- **Verificado por**: `frontend/src/utils/__pruebas__/ejes-de-graficas.test.ts`

#### Scenario: Export CSV por tab

- **WHEN** el administrador pulsa «Exportar CSV» en la pestaña Uso
- **THEN** el archivo lleva las columnas de Uso, con los identificadores seudonimizados
- **Verificado por**: `backend/tests/test_espacios_de_seudonimos.py`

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

## ADDED Requirements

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
