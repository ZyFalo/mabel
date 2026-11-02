# sesion-en-el-dispositivo Specification

## Purpose
TBD - created by archiving change sesion-y-cabeceras. Update Purpose after archive.
## Requirements
### Requirement: Lo que el navegador guarda del historial no pasa de una cuenta a otra
La aplicación SHALL borrar las cachés de la API del service worker (hoy, `mabel-sessions-history`) al entrar en una cuenta, al salir de ella, al recibir un 401 de sesión, al borrar la cuenta y al suprimir el historial. El borrado de la cuenta SHALL pasar por la misma salida que el botón de cerrar sesión, que también reinicia el store. La purga no SHALL lanzar nunca, y SHALL ser inocua donde no exista `caches` (jsdom, HTTP, navegadores sin service worker). Toda regla del service worker que guarde respuestas de `/api/` SHALL usar una caché que la purga conozca.

#### Scenario: Salir
- **GIVEN** un estudiante con respuestas de `/api/v1/sessions` guardadas en la caché del service worker
- **WHEN** cierra la sesión
- **THEN** la caché de la API queda vacía
- **Verificado por**: `frontend/src/stores/__pruebas__/sesion-en-el-dispositivo.test.ts` › «salir borra las cachés de la API»

#### Scenario: Entrar en un dispositivo donde quedó otra cuenta
- **GIVEN** la caché de la API con el listado de otra cuenta, que nunca cerró su sesión
- **WHEN** otra persona inicia sesión en ese navegador
- **THEN** la caché queda vacía antes de pedir nada con la cuenta nueva
- **Verificado por**: `frontend/src/stores/__pruebas__/sesion-en-el-dispositivo.test.ts` › «entrar borra las cachés de la API»

#### Scenario: Sesión caducada
- **WHEN** cualquier petición autenticada recibe un 401
- **THEN** además del aviso de sesión caducada, la caché de la API queda vacía
- **Verificado por**: `frontend/src/api/__pruebas__/errores-de-sesion.test.ts` › «un 401 borra las cachés de la API»

#### Scenario: Borrar la cuenta
- **WHEN** el estudiante borra su cuenta desde Ajustes
- **THEN** el store queda sin sesión, el almacenamiento sin token ni usuario, y la caché de la API vacía
- **Verificado por**: `frontend/src/components/settings/__pruebas__/eliminar-cuenta.test.tsx` › «borrar la cuenta cierra el store y borra las cachés»

#### Scenario: Toda caché de la API está en la purga
- **WHEN** se leen las reglas de `runtimeCaching` de `frontend/vite.config.js`
- **THEN** todo `cacheName` de una regla que guarda rutas de `/api/` está en la lista que borra la purga
- **Verificado por**: `frontend/src/stores/__pruebas__/sesion-en-el-dispositivo.test.ts` › «toda caché de la API está en la purga»

#### Scenario: Sin API de cachés
- **GIVEN** un entorno sin `window.caches`
- **WHEN** se entra, se sale o se recibe un 401
- **THEN** no se lanza ningún error y el flujo sigue igual
- **Verificado por**: `frontend/src/stores/__pruebas__/sesion-en-el-dispositivo.test.ts` › «sin caches la purga no hace nada»

#### Scenario: Guarda invertida
- **WHEN** entrar, salir, el 401 o el borrado de cuenta dejan de purgar, o aparece una caché de `/api/` que la purga no conoce
- **THEN** falla la prueba de ese caso
- **Verificado por**: mutaciones M4 a M8 del diseño

### Requirement: El borrador que se guarda al caducar la sesión vuelve solo a su cuenta
Cuando un 401 guarda lo que el estudiante estaba escribiendo, la aplicación SHALL guardarlo con el id de su cuenta, y el chat SHALL restaurarlo solo a esa misma cuenta. Salir no lo borra, porque el aviso de sesión caducada pasa por la salida antes de volver a entrar. Entrar con otra cuenta sí lo borra.

#### Scenario: La misma cuenta vuelve a entrar
- **GIVEN** un borrador guardado al caducar la sesión de una cuenta
- **WHEN** esa misma cuenta vuelve a entrar y abre el chat
- **THEN** el borrador vuelve al cuadro de texto, como hoy
- **Verificado por**: `frontend/src/pages/__pruebas__/borrador-de-otra-cuenta.test.tsx` › «el borrador vuelve a su cuenta»

#### Scenario: Entra otra cuenta
- **GIVEN** un borrador guardado al caducar la sesión de una cuenta
- **WHEN** entra otra cuenta en ese navegador y abre el chat
- **THEN** el cuadro de texto está vacío y el borrador ya no está en el almacenamiento
- **Verificado por**: `frontend/src/pages/__pruebas__/borrador-de-otra-cuenta.test.tsx` › «el borrador de otra cuenta no se restaura»

#### Scenario: Guarda invertida
- **WHEN** el chat vuelve a restaurar el borrador sin mirar la cuenta, o entrar con otra cuenta deja de borrarlo
- **THEN** falla la prueba de la otra cuenta
- **Verificado por**: mutación M9 del diseño

### Requirement: Tras cambiar la contraseña, el dispositivo guarda el token nuevo
Cuando `PUT /auth/change-password` responde bien, el diálogo SHALL sustituir el token guardado por el que trae la respuesta, sin tocar el usuario, antes de cerrarse. Así las peticiones siguientes de todas las pestañas de ese navegador usan el token nuevo.

#### Scenario: Cambio correcto
- **GIVEN** el diálogo «Cambiar contraseña» con datos válidos
- **WHEN** el servidor responde con un `access_token` nuevo
- **THEN** el almacenamiento guarda ese token, el usuario no cambia y la siguiente petición lo envía
- **Verificado por**: `frontend/src/components/settings/__pruebas__/cambio-de-contrasena.test.tsx` › «tras cambiarla, el dispositivo guarda el token nuevo»; de extremo a extremo, `frontend/e2e/cambio-de-contrasena.spec.ts`

#### Scenario: Guarda invertida
- **WHEN** el diálogo deja de guardar el token nuevo
- **THEN** falla la vitest del cambio correcto, y la e2e ve el aviso de sesión caducada en el propio dispositivo
- **Verificado por**: mutación M25 del diseño

