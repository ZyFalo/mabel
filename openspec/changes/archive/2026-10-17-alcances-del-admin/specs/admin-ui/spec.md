## MODIFIED Requirements

### Requirement: Dashboard ejecutivo brand-styled

La página `/admin` («Resumen») SHALL mostrar, sobre el patrón brand:
- siete tarjetas: Usuarios registrados, Sesiones hoy, Eventos sin revisar, Reportes sin atender, Tiempo de respuesta, Usabilidad (SUS) y Satisfacción;
- tres gráficas: Sesiones por día (últimos 30 días), Tiempo de respuesta por día (con la referencia de 20 s) y Señales de riesgo detectadas (últimos 14 días);
- el donut de eventos de seguridad por tipo (últimos 30 días) y la tabla «Últimos eventos de seguridad».

NO SHALL mostrar nada del check-in: desde el cambio `alcances-del-admin` (decisión 35 del PO) no está la gráfica «Cómo se sienten». Se refresca cada 30 s.

#### Scenario: KPIs threshold visual

Given que el endpoint `/admin/dashboard` devuelve `latency_avg_ms: 18000` y `sus_avg: 72`
When la página `/admin` se renderiza
Then la tarjeta «Tiempo de respuesta» SHALL mostrar un punto verde junto a su valor
And la tarjeta «Usabilidad (SUS)» SHALL mostrar un punto verde junto a `72.0`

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

---

### Requirement: Métricas con tabs A-E brand

La página `/admin/metrics` SHALL renderizar cinco pestañas sobre el patrón brand: Uso, Bienestar, Rendimiento, Seguridad y Estudio. Cada pestaña SHALL exponer el botón «Exportar CSV» (anonimizado), salvo Bienestar, que no tiene CSV.

Bienestar SHALL mostrar solo la Satisfacción (los corazones con que se califica una conversación). Un aviso fijo SHALL decir que el panel no muestra el check-in y que los check-ins de la tesis salen al cierre del estudio (decisión 35 del PO).

#### Scenario: Tabs pintan con paleta brand

Given que el admin abre `/admin/metrics` y la tab activa es «Uso»
When se renderiza la barra de tabs
Then la tab «Uso» SHALL tener `border-bottom: 2px solid var(--mabel-600)` y `color: var(--mabel-700)`
And las otras cuatro tabs SHALL tener `border-bottom: 2px solid transparent` y `color: var(--ink-500)`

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
