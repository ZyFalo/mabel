## ADDED Requirements

### Requirement: Lo que ve el estudiante dice «conversación»
En las pantallas del estudiante, todo texto visible o leído por un lector de pantalla que nombre una conversación con Mabel SHALL decir «conversación» y no «sesión» (P05, decisión 48). «Sesión» SHALL quedarse donde es la de la cuenta: «Iniciar sesión», «Cerrar sesión», «Sesión expirada» y las sesiones abiertas en otros dispositivos. El panel y los identificadores del código no cambian.

#### Scenario: La barra lateral y el menú de la conversación
- **WHEN** el estudiante abre la barra lateral y el menú ⋮ de una conversación
- **THEN** lee «Nueva conversación», «Buscar conversaciones», «Mis conversaciones» y «Finalizar conversación»
- **Verificado por**: `frontend/src/test/vocabulario-del-estudiante.test.ts`, que recorre el texto visible del lado del estudiante y falla con «sesión» fuera de la lista de la cuenta

#### Scenario: Guarda invertida
- **WHEN** «Finalizar sesión» vuelve al menú
- **THEN** cae la prueba, nombrando el archivo
- **Verificado por**: mutación D1E-M7

### Requirement: «Mis datos» se lee en español
El diálogo «Ver mis datos» (derecho de acceso, Ley 1581) SHALL rotular cada dato en español, con las fechas en formato largo, «Sí», «No» o «—» para los valores, el alcance del consentimiento con el nombre que el estudiante eligió, y los interruptores de voz uno por uno. NO SHALL enseñar claves internas, fechas ISO ni JSON. El archivo que se descarga SHALL conservar las claves.

#### Scenario: Una cuenta con «También para el estudio»
- **WHEN** el estudiante abre «Ver mis datos»
- **THEN** lee «Participación: También para el estudio de la universidad» y una fecha como «17 de octubre de 2026», y no `uso_mejora_anon` ni `display_name`
- **Verificado por**: `frontend/src/components/settings/__pruebas__/mis-datos-legibles.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** el diálogo vuelve a pintar las claves
- **THEN** cae la prueba
- **Verificado por**: mutación D1E-M10
