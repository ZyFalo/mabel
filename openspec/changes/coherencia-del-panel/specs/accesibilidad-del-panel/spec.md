## ADDED Requirements

### Requirement: La red de axe del panel ve los nombres accesibles prohibidos
El arnés de las e2e del panel (`violacionesAxe`, en `frontend/e2e/apoyo-panel.ts`) SHALL fallar con toda violación de las reglas que ya mide (WCAG 2.2 AA y buenas prácticas, con el contraste encendido). SHALL fallar además con todo resultado incompleto de una lista cerrada de reglas deterministas, que empieza por `aria-prohibited-attr`. NO SHALL fallar con los demás resultados incompletos, que son los que axe no puede decidir.

#### Scenario: Un nombre que el lector no lee
- **GIVEN** una pantalla del panel con un `<span aria-label="4 — Alta">4</span>` sin rol, inyectado en la página
- **WHEN** corre el arnés
- **THEN** devuelve `aria-prohibited-attr` con ese nodo
- **Verificado por**: `frontend/e2e/panel-accesibilidad.spec.ts`, caso «el arnés ve un aria-label que el lector no lee» (por crear)

#### Scenario: Un contraste que axe no puede decidir
- **GIVEN** una pantalla del panel con un texto inyectado sobre una imagen de fondo
- **WHEN** corre el arnés
- **THEN** ese resultado incompleto de `color-contrast` no cuenta como fallo
- **Verificado por**: `frontend/e2e/panel-accesibilidad.spec.ts`, caso «un contraste que axe no puede decidir no cuenta como fallo» (por crear)

#### Scenario: Guarda invertida
- **WHEN** el arnés vuelve a pedir solo violaciones, o empieza a contar cualquier resultado incompleto
- **THEN** falla una de las dos metapruebas
- **Verificado por**: mutaciones M9 y M10 del diseño

### Requirement: Un distintivo que se nombra aparte lo anuncia con su rol
Todo elemento del panel cuyo `aria-label` sustituye a su contenido visible SHALL llevar `role="img"`, y su nombre SHALL incluir lo que se ve. Son la severidad, el contador de la barra lateral y `Chip` con `descripcion`. Ninguna pantalla del panel SHALL dar `aria-prohibited-attr`, ni como violación ni como resultado incompleto.

#### Scenario: El contador de la barra lateral
- **GIVEN** 3 eventos sin revisar
- **WHEN** se pinta la barra lateral del administrador
- **THEN** el contador de «Eventos de seguridad» es un elemento con `role="img"` cuyo nombre es «3 eventos sin revisar»
- **Verificado por**: `frontend/src/components/admin/__pruebas__/barra-lateral.test.tsx`, caso «el contador se anuncia con su frase» (por crear)

#### Scenario: Las pantallas con pendientes y con severidad
- **GIVEN** simulados en el navegador: el Resumen con conversaciones de severidad 4 y 5 y con reportes y eventos pendientes, y Reportes con un reporte de severidad 4 y otro sin severidad
- **WHEN** corre el arnés en esas pantallas
- **THEN** no hay ningún fallo
- **Verificado por**: `frontend/e2e/panel-estados.spec.ts`, casos «Resumen · últimas conversaciones con eventos y contadores pendientes» y «Reportes · severidad con y sin nivel» (por crear), y las 18 pantallas de `frontend/e2e/panel-accesibilidad.spec.ts` (existentes), ya con el arnés nuevo

#### Scenario: Guarda invertida
- **WHEN** el contador o `DistintivoDeSeveridad` pierden `role="img"`
- **THEN** falla la prueba de vitest de la pieza, y la e2e de la pantalla con `aria-prohibited-attr`
- **Verificado por**: mutaciones M11 y M14 del diseño

### Requirement: Las cifras y los contadores del panel se leen
Todo texto de las fichas de Métricas → Rendimiento y de los contadores de la barra lateral SHALL alcanzar 4,5:1 sobre su fondo. Con un solo día de datos, P50, P95 y P99 SHALL pintarse con `--success-700`, `--warn-700` y `--danger-700`, no con los colores de la gráfica. El contador de reportes pendientes SHALL ir sobre `--warn-700`.

#### Scenario: Un solo día de datos
- **GIVEN** Métricas → Rendimiento con latencias de un solo día, simuladas en el navegador
- **WHEN** corre el arnés, con el contraste encendido
- **THEN** no hay ninguna violación de `color-contrast`, y las tres fichas usan los tonos 700
- **Verificado por**: `frontend/e2e/panel-estados.spec.ts`, caso «Métricas · Rendimiento con un solo día» (por crear), y `frontend/src/pages/admin/__pruebas__/metricas-rendimiento-un-dia.test.tsx`, caso «con un solo día, P50, P95 y P99 se pintan con los tonos 700» (por crear)

#### Scenario: Reportes pendientes
- **GIVEN** reportes pendientes
- **WHEN** se pinta la barra lateral del administrador
- **THEN** su contador, blanco sobre `--warn-700`, alcanza 4,5:1
- **Verificado por**: `frontend/src/components/admin/__pruebas__/barra-lateral.test.tsx`, caso «el contador de reportes pasa 4,5:1» (por crear), y la e2e «Resumen · últimas conversaciones con eventos y contadores pendientes»

#### Scenario: Guarda invertida
- **WHEN** las fichas vuelven a `CHART_COLORS`, o el contador de reportes vuelve a `--warn-600`
- **THEN** falla su prueba de vitest, y la e2e con `color-contrast`
- **Verificado por**: mutaciones M1 y M11b del diseño

### Requirement: El texto completo del consentimiento se desplaza con el teclado
En Configuración, el visor del texto completo de una versión del consentimiento SHALL entrar en el orden del tabulador, SHALL tener un nombre que dice qué versión muestra y SHALL poder desplazarse con las flechas.

#### Scenario: Un texto más largo que la caja
- **GIVEN** una versión del consentimiento con un texto más largo que la caja de 280 px, simulada en el navegador
- **WHEN** el administrador pulsa «Ver texto completo»
- **THEN** la caja entra en el orden del tabulador con el nombre «Texto completo del consentimiento, versión …», y axe no da `scrollable-region-focusable`
- **Verificado por**: `frontend/e2e/panel-estados.spec.ts`, caso «Configuración · el texto completo desplegado» (existente; pasa a simular un texto largo), y `frontend/src/pages/admin/__pruebas__/consentimiento-en-configuracion.test.tsx`, caso «el texto completo entra en el orden del tabulador y tiene nombre» (por crear)

#### Scenario: Guarda invertida
- **WHEN** se quita `keyboardScrollable` o `ariaLabel` del visor
- **THEN** fallan las dos pruebas anteriores
- **Verificado por**: mutaciones M2 y M2b del diseño

### Requirement: Los diálogos de la detección de riesgo son diálogos de verdad
«Vas a apagar la detección de riesgo» y «Override del bloqueo de estudio» SHALL cumplir el contrato de `useDialogoModal`:
- se anuncian como diálogo con su título;
- el foco entra al abrir;
- el tabulador no sale;
- Escape cierra sin llegar a la pantalla de detrás.

Mientras se aplica el cambio, Escape NO SHALL cerrarlos. El de apagar la detección SHALL empezar con el foco en «Mantener la detección activa» y, al cerrarse, SHALL devolver el foco al interruptor de la detección, porque «Aplicar» queda deshabilitado.

#### Scenario: Contrato de diálogo
- **WHEN** se abre cualquiera de los dos
- **THEN** cumplen los casos de la prueba de contrato de los diálogos
- **Verificado por**: `frontend/src/components/__pruebas__/modales-son-dialogos.test.tsx`, casos «Admin · Apagar la detección de riesgo» y «Admin · Override del bloqueo de estudio» (por crear)

#### Scenario: La opción segura y la vuelta del foco
- **GIVEN** la detección encendida en Configuración
- **WHEN** el administrador apaga el interruptor, pulsa «Aplicar» y cancela con Escape
- **THEN** el diálogo empezó con el foco en «Mantener la detección activa», la detección sigue encendida y el foco vuelve al interruptor «Detección de riesgo y filtro de respuestas»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/dialogos-de-configuracion.test.tsx`, caso «el foco empieza en la opción segura y vuelve al interruptor» (por crear), y `frontend/e2e/panel-estados.spec.ts`, caso «Configuración · apagar la detección de riesgo, con el teclado» (por crear), que pasa además axe sobre el diálogo abierto

#### Scenario: Mientras se aplica
- **GIVEN** el diálogo de apagar la detección con el cambio en curso
- **WHEN** se pulsa Escape
- **THEN** el diálogo no se cierra
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/dialogos-de-configuracion.test.tsx`, caso «mientras se aplica, Escape no cierra» (por crear)

#### Scenario: Guarda invertida
- **WHEN** uno de los dos pierde `useDialogoModal`, el foco inicial deja la opción segura, Escape cierra durante el cambio o el foco no vuelve al interruptor
- **THEN** falla la prueba del caso afectado
- **Verificado por**: mutaciones M3, M4, M5, M6 y M6b del diseño
