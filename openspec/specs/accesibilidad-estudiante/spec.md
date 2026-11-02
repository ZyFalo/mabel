# accesibilidad-estudiante Specification

## Purpose
Que todo texto del lado del estudiante sea legible: ningún uso de color en su código queda por debajo de un contraste de 4,5:1 (WCAG 2.2 AA). Nació en el cambio `flujo-del-estudiante` (Q-5).
## Requirements
### Requirement: Ningún texto del estudiante usa un color por debajo de 4,5:1
En las pantallas del estudiante, todo texto SHALL tener un contraste de al menos 4,5:1 sobre blanco y sobre papel (`--ink-50`). Los usos de tokens por debajo de ese umbral como `color` SHALL limitarse a una lista de excepciones justificadas en la propia prueba: controles deshabilitados, iconos con al menos 3:1 y marcadores de posición. `tokens-de-color.test.ts` SHALL medir los **usos** de los tokens en el código del estudiante, además de sus valores, y SHALL fallar ante cualquier uso nuevo fuera de la lista.

#### Scenario: Opciones del check-in no seleccionadas
- **WHEN** el estudiante ve las opciones de ánimo sin seleccionar
- **THEN** su texto cumple 4,5:1 sobre el fondo en que se pinta
- **Verificado por**: `frontend/src/test/tokens-de-color.test.ts`, caso «ningún texto del estudiante usa un token bajo 4,5:1», y `frontend/e2e/contraste-del-estudiante.spec.ts` (axe con `color-contrast` en Chromium)

#### Scenario: Fuerza de la contraseña y contacto tras rechazar el consentimiento
- **WHEN** se muestran las etiquetas «Regular», «Buena» o «Fuerte», o el texto de contacto de la pantalla de rechazo del consentimiento
- **THEN** cumplen 4,5:1
- **Verificado por**: las etiquetas de fuerza, solo la prueba de usos de `tokens-de-color.test.ts` (la e2e mide el registro sin teclear una contraseña, que el contrato del equipo prohíbe, así que no llegan a pintarse); el contacto del rechazo, la prueba de usos y `contraste-del-estudiante.spec.ts`, caso «el contacto tras rechazar el consentimiento»

#### Scenario: El turno anterior del modo voz, atenuado
- **GIVEN** el modo voz en móvil, con dos turnos a la vista y el anterior atenuado
- **WHEN** se pinta ese turno, sea del estudiante o de Mabel
- **THEN** su texto cumple 4,5:1 sobre su burbuja. Se atenúa con colores y no con `opacity`, para que el contraste no dependa del fondo de la página y axe lo mida como lo pinta el navegador. Añadido al implementar: la atenuación con `opacity: 0.55` dejaba el blanco sobre el rojo en 3:1
- **Verificado por**: `tokens-de-color.test.ts`, caso «el turno anterior del modo voz se lee aunque se atenúe», y `contraste-del-estudiante.spec.ts`, caso «el turno anterior del modo voz»

#### Scenario: Un color partido en varias líneas o guardado bajo otra clave
- **WHEN** un color de texto por debajo de 4,5:1 va en un ternario que prettier parte en varias líneas —con el operador al principio de la línea siguiente (`?`, `:`) o, en una condición larga o un color de respaldo, al final de la que acaba (`&&`, `||`, `??`)—, con el valor en la línea siguiente a `color:`, o en la clave `text` de los tonos que `MabelStatus` pinta como color
- **THEN** la prueba de usos lo encuentra igual: lee la expresión, no la línea, y un comentario dentro de ella no la corta. Añadido en la validación (D2): el detector línea a línea no lo veía; y en la segunda (C2/P2), el operador al final de la línea, que es como lo deja el prettier del repo
- **Verificado por**: `tokens-de-color.test.ts`, caso «el inventario mide», con un fragmento formateado por el prettier del repo, y las mutaciones MD2 (las palabras ya leídas del subtítulo de Voz a `--ink-400`), MD2b (el tono neutro de `utils/mabelStatus.ts` a `--ink-400`), MN-D2cond y V-P2b (ese mismo color con una condición larga partida por `&&` o `||`)

#### Scenario: Guarda invertida
- **WHEN** alguien vuelve a pintar texto con `var(--ink-400)`, `var(--warn-600)` o `var(--success-600)` fuera de la lista de excepciones
- **THEN** la prueba de usos falla y nombra el archivo
- **Verificado por**: mutaciones M10 y M11 del diseño

### Requirement: El diálogo de apagar el historial se oye entero
El diálogo de apagar el historial SHALL tener como descripción accesible (`aria-describedby`) lo que va a pasar, porque el foco entra directo al campo, y esa descripción SHALL ser una región viva que anuncie el resultado de la comprobación al resolverse.

#### Scenario: Se resuelve la comprobación
- **GIVEN** el diálogo abierto, comprobando
- **WHEN** el servidor responde lo que hará
- **THEN** la misma región viva, que ya existía, trae el texto nuevo, y el diálogo se describe con él
- **Verificado por**: `frontend/src/components/settings/__pruebas__/ocultar-historial.test.tsx`

### Requirement: El foco no se pierde al pulsar «Reintentar»
Al pulsar «Reintentar», que se desmonta con el aviso, el foco SHALL ir a un destino estable de la conversación, y no caer en `body`. El cuadro y «Hablar» no sirven: están deshabilitados mientras se espera.

#### Scenario: En el chat y en el modo voz
- **WHEN** se pulsa «Reintentar»
- **THEN** el foco queda al final de la conversación en el chat y en los turnos en el modo voz
- **Verificado por**: `frontend/src/components/chat/__pruebas__/aviso-de-turno.test.tsx` y `frontend/src/pages/__pruebas__/aviso-sin-respuesta-en-voz.test.tsx`

### Requirement: La entrada tiene su cabecera y su título en el móvil
En las pantallas de `AuthShell`, la franja roja del móvil SHALL ser un `<header>` (landmark), y el título de la página SHALL ser el `<h1>` de la columna del formulario, que es la que se pinta en el móvil. La columna lateral NO SHALL tener otro `<h1>`.

#### Scenario: Consentimiento en el móvil
- **WHEN** se abre `/consent` a 390 × 844
- **THEN** hay exactamente un `<h1>` visible y ningún contenido queda fuera de un landmark
- **Verificado por**: `frontend/src/pages/__pruebas__/entrada-en-el-movil.test.tsx` y la matriz de la decisión 51

#### Scenario: Guarda invertida
- **WHEN** la franja vuelve a ser un `div`
- **THEN** cae la prueba
- **Verificado por**: mutación D1E-M17

### Requirement: El menú de una conversación no tapa a medias a sus vecinas
El menú ⋮ de una conversación de la barra lateral SHALL abrirse en el flujo, bajo su fila, y NO SHALL dejar ningún control vecino parcialmente cubierto (axe `target-size`).

#### Scenario: Menú abierto
- **WHEN** se abre el menú de la segunda conversación de la lista
- **THEN** el menú es hijo del flujo (no posicionado) y las filas siguientes bajan
- **Verificado por**: `frontend/src/components/layout/__pruebas__/menu-de-conversacion.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** el menú vuelve a `position: absolute`
- **THEN** cae la prueba
- **Verificado por**: mutación D1E-M19

### Requirement: Dos botones distintos se llaman distinto
Dos controles que hacen cosas distintas NO SHALL compartir nombre accesible en la misma vista. En Ajustes → Mis datos, «Ir a Cuenta» para corregir el nombre y para eliminar la cuenta SHALL anunciarse cada uno con lo que hace.

#### Scenario: Mis datos
- **WHEN** se abre Ajustes → Mis datos
- **THEN** los dos botones tienen nombres accesibles distintos
- **Verificado por**: `frontend/src/components/settings/__pruebas__/mis-datos-legibles.test.tsx`

### Requirement: Un diálogo enfocado no dibuja el anillo del navegador
Un diálogo que recibe el foco como contenedor (`role="dialog"` con `tabindex="-1"`) NO SHALL dibujar el anillo azul del navegador; sus controles SHALL seguir dibujando el anillo del sistema.

#### Scenario: Sesión expirada
- **WHEN** se abre «Sesión expirada» con el teclado
- **THEN** el cuadro no lleva contorno y el botón «Iniciar sesión» sí lo lleva al enfocarse
- **Verificado por**: `frontend/src/components/ui/__pruebas__/sesion-expirada.test.tsx`

