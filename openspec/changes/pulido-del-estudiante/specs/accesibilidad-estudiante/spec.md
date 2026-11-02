## ADDED Requirements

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
