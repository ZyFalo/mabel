## ADDED Requirements

### Requirement: La red de axe del panel ve los nombres accesibles prohibidos
El arnés de las e2e del panel (`violacionesAxe`, en `frontend/e2e/apoyo-panel.ts`) SHALL fallar con toda violación de las reglas que ya mide (WCAG 2.2 AA y buenas prácticas, con el contraste encendido). SHALL fallar además con todo resultado incompleto de una lista cerrada de reglas deterministas, que empieza por `aria-prohibited-attr`. NO SHALL fallar con los demás resultados incompletos.

#### Scenario: Un nombre que el lector no lee
- **GIVEN** una pantalla del panel con un `<span aria-label="4 — Alta">4</span>` sin rol, inyectado en la página
- **WHEN** corre el arnés
- **THEN** devuelve `aria-prohibited-attr` con ese nodo
- **Verificado por**: `frontend/e2e/panel-accesibilidad.spec.ts`, caso «el arnés ve un aria-label que el lector no lee»

#### Scenario: Un contraste que axe no puede decidir
- **GIVEN** una pantalla del panel con un texto inyectado sobre una imagen de fondo
- **WHEN** corre el arnés
- **THEN** ese resultado incompleto de `color-contrast` no cuenta como fallo
- **Verificado por**: `frontend/e2e/panel-accesibilidad.spec.ts`, caso «un contraste que axe no puede decidir no cuenta como fallo»

#### Scenario: Guarda invertida
- **WHEN** el arnés vuelve a pedir solo violaciones
- **THEN** falla la primera metaprueba
- **Verificado por**: mutación D1P-M9 del diseño

### Requirement: Un distintivo que se nombra aparte lo anuncia con su rol
Todo elemento del panel cuyo `aria-label` sustituye a su contenido visible SHALL llevar `role="img"`, y su nombre SHALL incluir lo que se ve: la severidad, los contadores de la barra lateral y `Chip` con `descripcion`. Ninguna pantalla del panel SHALL dar `aria-prohibited-attr`, ni como violación ni como resultado incompleto.

#### Scenario: El contador de la barra lateral
- **GIVEN** 3 eventos sin revisar
- **WHEN** se pinta la barra lateral
- **THEN** el contador de «Eventos de seguridad» tiene `role="img"` y se llama «3 eventos sin revisar»
- **Verificado por**: `frontend/src/components/admin/__pruebas__/barra-lateral.test.tsx`, caso «el contador se anuncia con su frase»

#### Scenario: Guarda invertida
- **WHEN** el contador pierde `role="img"`
- **THEN** cae la prueba de la barra lateral
- **Verificado por**: mutación D1P-M10 del diseño

### Requirement: Las cifras y los contadores del panel se leen
Todo texto de las fichas de Métricas → Rendimiento y de los contadores de la barra lateral SHALL alcanzar 4,5:1 sobre su fondo. Con un solo día de datos, P50, P95 y P99 SHALL pintarse con `--success-700`, `--warn-700` y `--danger-700`. El contador de reportes pendientes SHALL ir sobre `--warn-700`.

#### Scenario: Un solo día de datos
- **GIVEN** Métricas → Rendimiento con latencias de un solo día
- **WHEN** se pinta
- **THEN** las tres fichas usan los tonos 700
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/metricas-rendimiento-un-dia.test.tsx`, y con axe el caso «Métricas · Rendimiento con un solo día» de `frontend/e2e/panel-estados.spec.ts`

#### Scenario: Reportes pendientes
- **GIVEN** reportes pendientes
- **WHEN** se pinta la barra lateral
- **THEN** su contador, blanco sobre `--warn-700`, alcanza 4,5:1
- **Verificado por**: `frontend/src/components/admin/__pruebas__/barra-lateral.test.tsx`, caso «el contador de reportes pasa 4,5:1»

#### Scenario: Guarda invertida
- **WHEN** las fichas vuelven a los colores de la gráfica, o el contador de reportes vuelve a `--warn-600`
- **THEN** cae su prueba
- **Verificado por**: mutaciones D1P-M1 y D1P-M10b del diseño

### Requirement: El texto completo del consentimiento se desplaza con el teclado
En Configuración, el visor del texto completo de una versión del consentimiento SHALL entrar en el orden del tabulador, SHALL tener un nombre que dice qué versión muestra y SHALL poder desplazarse con las flechas. En Cargar datos del estudio, el ejemplo del CSV y la tabla de líneas rechazadas SHALL cumplir lo mismo (DEF-24).

#### Scenario: Un texto más largo que la caja
- **GIVEN** una versión del consentimiento más larga que la caja
- **WHEN** el administrador pulsa «Ver texto completo»
- **THEN** la caja entra en el orden del tabulador con el nombre «Texto completo del consentimiento, versión …»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/consentimiento-en-configuracion.test.tsx`, y con axe el caso «Configuración · el texto completo desplegado» de `frontend/e2e/panel-estados.spec.ts`, que simula un texto largo

#### Scenario: Cargar datos
- **WHEN** se pinta Cargar datos del estudio en un móvil
- **THEN** axe no da `scrollable-region-focusable`
- **Verificado por**: `frontend/e2e/panel-responsive.spec.ts` y `frontend/e2e/panel-accesibilidad.spec.ts`

#### Scenario: Guarda invertida
- **WHEN** se quita `keyboardScrollable` del visor
- **THEN** cae la prueba de Configuración
- **Verificado por**: mutación D1P-M2 del diseño

### Requirement: Los diálogos de la detección de riesgo son diálogos de verdad
«Vas a apagar la detección de riesgo» y «Override del bloqueo de estudio» SHALL cumplir el contrato de `useDialogoModal`: se anuncian como diálogo con su título, el foco entra al abrir, el tabulador no sale y Escape cierra. Mientras se aplica el cambio, Escape NO SHALL cerrarlos. El de apagar la detección SHALL empezar con el foco en «Mantener la detección activa» y, al cerrarse, SHALL devolver el foco al interruptor de la detección.

#### Scenario: Contrato de diálogo
- **WHEN** se abre cualquiera de los dos
- **THEN** cumplen los casos de la prueba de contrato de los diálogos
- **Verificado por**: `frontend/src/components/__pruebas__/modales-son-dialogos.test.tsx`

#### Scenario: La opción segura y la vuelta del foco
- **GIVEN** la detección encendida
- **WHEN** el administrador apaga el interruptor, pulsa «Aplicar» y cancela con Escape
- **THEN** el diálogo empezó con el foco en «Mantener la detección activa», la detección sigue encendida y el foco vuelve al interruptor
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/dialogos-de-configuracion.test.tsx`

#### Scenario: Mientras se aplica
- **GIVEN** el cambio en curso
- **WHEN** se pulsa Escape
- **THEN** el diálogo no se cierra
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/dialogos-de-configuracion.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** uno pierde `useDialogoModal`, el foco inicial deja la opción segura o Escape cierra durante el cambio
- **THEN** cae la prueba del caso afectado
- **Verificado por**: mutaciones D1P-M3 a D1P-M6 del diseño

### Requirement: El panel se ve completo en todo tamaño de pantalla
Cada pantalla del panel, en los estados que recorre la e2e de la matriz, SHALL cumplir en los 17 tamaños de la decisión 51 del PO (320×568, 360×640, 375×667, 390×844, 412×915, 430×932, 667×375, 844×390, 768×1024, 820×1180, 1024×1366, 1180×820, 1280×800, 1366×768, 1440×900, 1920×1080 y 2560×1440):
- ni el documento ni el área principal se desplazan de lado;
- ningún control tapa a otro;
- ningún texto queda recortado, salvo una elipsis que tenga el texto entero en su `title`;
- ningún control queda fuera de lo que su contenedor deja alcanzar;
- todo control mide al menos 24×24 px, o su cuadrado de 24 px no toca otro control, salvo un enlace dentro de una frase;
- a 1920 y 2560 px, el contenedor de la página mide como mucho 1440 px y queda centrado.

#### Scenario: La matriz
- **WHEN** se recorren las pantallas del panel en los 17 tamaños
- **THEN** ninguna medición encuentra un defecto
- **Verificado por**: `frontend/e2e/panel-responsive.spec.ts`

#### Scenario: Las mediciones ven los defectos
- **WHEN** se inyecta en una pantalla real un elemento más ancho que la ventana, dos botones superpuestos, un texto recortado, un botón fuera de su contenedor, un control de 16×16 junto a otro y un contenedor de 2400 px
- **THEN** la medición correspondiente lo nombra
- **Verificado por**: las metapruebas de `frontend/e2e/panel-responsive.spec.ts`

#### Scenario: Guarda invertida
- **WHEN** se desactiva una medición
- **THEN** cae su metaprueba
- **Verificado por**: mutación D1P-M34 del diseño
