# textos-para-el-usuario Specification

## Purpose
La ortografía de los textos en español que llegan a una pantalla, del estudiante o del personal: tildes, eñes y signos de apertura. Dice qué textos cubre, cuáles se dejan como están a propósito (lo que se le envía al modelo, los patrones de detección y los valores que se guardan) y qué prueba falla, en el servidor y en el cliente, si uno vuelve a salir mal escrito.
## Requirements
### Requirement: Los textos que lee una persona llevan su ortografía
Todo texto en español que el servidor envía a una pantalla (el detalle de un error, un mensaje de validación, un aviso del chat, un correo) y todo texto visible del cliente SHALL llevar sus tildes, sus eñes y sus signos de apertura «¿» y «¡». Quedan fuera, y NO SHALL cambiarse por ortografía, los textos que se le envían al modelo, los patrones de detección de riesgo y de identidad, y los valores que se guardan o viajan como códigos.

#### Scenario: Ningún texto del servidor sale sin tilde
- **GIVEN** cada literal de cadena de `backend/app/` que no es un docstring, salvo `services/llm/prompts.py`, `services/llm/vigilancia.py` y `services/guardrails_service.py`
- **WHEN** se buscan las faltas del diccionario compartido: palabras sin lectura válida sin tilde, terminaciones «-ción», «-xión» y «-sión» en singular, formas que dependen del contexto («ya esta», «el limite»), interrogativos sin tilde y frases con «?» o «!» sin su signo de apertura
- **THEN** no hay ninguna
- **Verificado por**: `backend/tests/test_ortografia_de_los_textos.py::TestTextosDeLaAplicacion::test_ningun_texto_de_usuario_sale_sin_tilde`

#### Scenario: Ningún texto del cliente sale sin tilde
- **GIVEN** el texto visible de `frontend/src/`: JSX, atributos, plantillas y valores de `label`, sin los comentarios
- **WHEN** se buscan las mismas faltas, con el mismo diccionario
- **THEN** no hay ninguna
- **Verificado por**: `frontend/src/test/ortografia-de-los-textos.test.ts` («Los textos de la aplicación»)

#### Scenario: El detector ve lo que tiene que ver
- **WHEN** se le dan textos con cada tipo de falta, textos correctos, texto en inglés y palabras sueltas que nadie lee
- **THEN** marca los primeros y deja pasar los demás, en los dos lados
- **Verificado por**: `backend/tests/test_ortografia_de_los_textos.py::TestElDetectorFunciona` y `frontend/src/test/ortografia-de-los-textos.test.ts` («El detector de ortografía funciona»)

#### Scenario: Las excepciones no engordan solas
- **WHEN** un texto listado como excepción deja de necesitarla, o un archivo excluido deja de existir
- **THEN** cae la prueba
- **Verificado por**: `test_cada_excepcion_sigue_haciendo_falta` y `test_los_archivos_excluidos_existen` (servidor), y «cada excepción sigue haciendo falta» (cliente)

#### Scenario: Guarda invertida
- **WHEN** se devuelve «Sesion no encontrada» a un router, o «Guardar lineas» a Configuración
- **THEN** cae el trinquete de ese lado, nombrando el archivo y la palabra
- **Verificado por**: mutaciones A1-M13 y A1-M14 (`tasks.md`, grupo 10)

### Requirement: Los mensajes de validación de la configuración están en español
Los mensajes con los que el servidor rechaza un valor de la configuración del panel SHALL estar en español. Los nombres de las claves y de los campos (`safety_keywords`, `critical`) se dejan como son.

#### Scenario: El panel recibe el motivo en español
- **WHEN** se intenta guardar un valor inválido en cada clave de la configuración
- **THEN** el mensaje que llega dice el motivo en español
- **Verificado por**: `backend/tests/test_ortografia_de_los_textos.py::TestLosMensajesDeValidacionDeLaConfiguracion`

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

