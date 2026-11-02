## Why

El PO quiere que la plataforma sobreviva a la universidad, como ya quiere que sobreviva al modelo: «una plataforma de salud con todas sus facilidades y cuidados a los estudiantes de (por el momento) la Universidad Manuela Beltrán, pero que sea fácilmente adaptable y ajustable a cualquier universidad en el futuro» (propósito del 2026-10-13, adicional 1 del plan de cierre). Hoy no se puede sin buscar por el código:

- **La universidad está escrita a mano en todas partes.** Medido el 2026-10-18: «UMB», «Manuela», «Beltrán» o el dominio del correo aparecen en **12 archivos de `backend/app`** y en **24 de `frontend/src`** (sin contar las pruebas), más `frontend/index.html` y `frontend/vite.config.js`. En el servidor, 15 de esas apariciones son cadenas de código, en 6 archivos (el prompt fijo de Mabel v1, el genérico, la frase del filtro de identidad, seis textos de correo, el patrón de la segunda capa de detección, el patrón del filtro de identidad, el sufijo del modo voz y el valor por defecto del dominio); en el cliente, 33 líneas de código, en 12 archivos, sin contar comentarios (la portada, el inicio, el lateral, la envoltura de las pantallas de entrada, el escudo, el dominio y un marcador del panel). El resto son comentarios y docstrings.
- **El dominio del correo está en tres sitios.** El servidor lo declara en `INSTITUTIONAL_EMAIL_DOMAINS` (puede cambiar por despliegue); el cliente lo repite en `constants/auth.ts` (un solo dominio), y el diálogo de cambio de correo del panel y el registro del estudiante lo comprueban con esa copia. Si un despliegue añade un dominio, el cliente rechaza lo que el servidor acepta.
- **Las líneas de crisis de respaldo viven en dos copias** (`chat_service.py` y `lineasDeRespaldo.ts`) y una tercera, equivocada, en la migración semilla: en una instalación nueva el panel SOS dice «Linea 106 ICBF» y «Linea 141 Linea de la Vida», sin tildes, con el rótulo de otra entidad y un número que no es el de la 106 (DEF-25, hallado por la revisión del lote D1). Una instalación nueva es justo lo que el propósito del PO pone en juego.
- **El color y el escudo de la institución se confunden con los del producto.** El rojo `#a51916` está escrito en la plantilla de correo, el CSS, la gráfica del panel, `index.html` y el manifiesto de la PWA; el escudo, por su nombre de archivo, en `index.html`, el manifiesto y el componente `UmbAvatar`.

Decisiones del PO (`docs/PLAN_DE_CIERRE_2026-10-13.md` §2): adicional 1 (todo lo propio de la institución en un solo sitio por lado, con una guía para adaptarla y una prueba que impida que vuelva a escribirse fuera; no se configura desde el panel), 38 (el prompt fijo de Mabel v1 no cambia) y 68 (la guarda de números deja pasar las líneas configuradas más la 106, la 123 y la 155 del prompt fijo).

## What Changes

- **Un archivo de la institución por lado.** `backend/app/core/institucion.py` y `frontend/src/constants/institucion.ts`, con la misma forma: nombre corto y largo, el artículo que les corresponde, el nombre de la oficina de bienestar, los dominios de correo, el color de marca, las líneas de crisis de respaldo y, en el cliente, el escudo y los textos que no se componen de los nombres. Es el único sitio donde se escribe la universidad. No se configura desde el panel.
- **Todo uso pasa a leerlo.** En el servidor: los prompts de los dos motores, la frase de identidad, el sufijo del modo voz, los siete textos de correo y su color, los patrones de la segunda capa y del filtro de identidad que nombran la sigla, el dominio por defecto de `Settings` y las líneas de respaldo del chat. En el cliente: el diálogo de cambio de correo del panel, el marcador del filtro de la bitácora y el color de las gráficas.
- **`index.html` y el manifiesto de la PWA se generan desde el archivo del cliente.** `index.html` no puede importar: un pequeño plugin de Vite sustituye sus marcadores (`%INSTITUCION_…%`) con los valores del archivo, y `vite.config.js` construye el manifiesto con ellos.
- **Una prueba falla si la universidad vuelve a escribirse fuera.** `backend/tests/test_institucion_en_un_sitio.py` recorre las cadenas de código de `backend/app` y el código sin comentarios de `frontend/src`, `frontend/index.html` y `frontend/vite.config.js`, y falla ante «UMB», «Manuela», «Beltrán» o un identificador con «Umb», fuera del archivo de la institución y de las excepciones declaradas. Lleva su contraprueba. Las excepciones del cliente del estudiante, que el agente D1-estudiante rediseña a la vez, quedan **marcadas como pendientes** y se retiran en la segunda fase de este cambio.
- **El cliente se ata al servidor.** `constants/__pruebas__/institucion.test.ts` lee el archivo del servidor, como `roles.test.ts` lee `users_service.py`, y falla si los nombres, el artículo, la oficina, los dominios, el color o las líneas de respaldo divergen.
- **Los dominios del correo llegan al cliente por la API.** `GET /api/v1/system-config/institution` (público: la pantalla de registro lo necesita antes de entrar) devuelve los dominios que el servidor acepta de verdad, `INSTITUTIONAL_EMAIL_DOMAINS`, que puede cambiar por despliegue. El cliente parte de los del archivo, para el primer pintado y para el caso de que la API no conteste, y los sustituye por los de la API. El diálogo de cambio de correo del panel los usa; las pantallas del estudiante, en la segunda fase.
- **El valor por defecto de `INSTITUTIONAL_EMAIL_DOMAINS` sale del archivo.** La variable de entorno sigue mandando.
- **El prompt fijo de Mabel v1 no cambia, byte a byte.** Los dos prompts leen la institución; una prueba compara el texto que recibe el modelo con el texto de hoy, guardado en `backend/tests/datos/`.
- **DEF-25.** La migración `018_lineas_de_la_semilla` corrige la semilla de `sos_hotline_numbers` solo donde nadie la tocó: si el valor sigue siendo exactamente el que sembró la migración original, lo cambia por las tres líneas nacionales con sus rótulos y tildes. Producción tiene la lista vacía (el PO carga las suyas con su SQL al final), así que no cambia.
- **Una guía, `docs/COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md`**: qué es propio de la institución, qué es propio de Colombia y no de la universidad, cómo adaptarla paso a paso y qué comprobar.

## Capabilities

### New Capabilities

- `institucion`: el archivo de la institución por lado y su correspondencia, lo que la prueba vigila y cómo, el build que genera `index.html` y el manifiesto, los dominios que el cliente recibe de la API y el color de marca como parte de la institución.

### Modified Capabilities

- `comportamiento-del-modelo`: el prompt fijo de Mabel v1 sale de la institución y su texto no cambia.
- `configuracion`: el valor por defecto de `INSTITUTIONAL_EMAIL_DOMAINS` sale del archivo de la institución.
- `database-migrations`: la migración 018 corrige la semilla de las líneas de crisis solo donde no se tocó.
- `admin-ui`: el diálogo de cambio de correo conoce todos los dominios que acepta el servidor.

## Impact

- **Backend**:
  - nuevo `app/core/institucion.py`;
  - `core/config.py` (el valor por defecto del dominio), `services/llm/prompts.py` (los dos prompts), `services/llm/vigilancia.py` (la frase de identidad y el patrón del filtro), `services/chat_service.py` (el sufijo del modo voz y las líneas de respaldo), `services/derivacion.py` (el patrón), `services/email_templates.py` (los textos y el color) y `routers/system_config_router.py` (el endpoint público de la institución), con su esquema en `schemas/system_config.py`;
  - nueva migración `alembic/versions/018_lineas_de_la_semilla.py`.
- **Frontend (primera fase)**:
  - nuevos `constants/institucion.ts`, `stores/institucionStore.ts`, `hooks/useCorreoInstitucional.ts` y `utils/correoInstitucional.ts`;
  - `components/admin/ChangeEmailModal.tsx`, `components/admin/charts/chartTheme.ts` y `pages/admin/AuditLogs.tsx`;
  - `index.html`, `vite.config.js` y un plugin de Vite nuevo en `vite/institucion.js`.
- **Frontend (segunda fase, tras D1-estudiante; hecha el 2026-11-02)**: la portada, el inicio, el lateral, la envoltura de las pantallas de entrada, el escudo (`UmbAvatar`), el rechazo del consentimiento, el registro, el inicio de sesión, la recuperación de contraseña y el respaldo del panel SOS pasan al archivo.
- **API**: un endpoint nuevo, público: `GET /api/v1/system-config/institution`.
- **Base de datos**: ningún cambio de esquema; una migración de datos (018), reversible, que solo toca una fila de `system_config` si sigue siendo la semilla original.
- **Variables de entorno**: ninguna nueva. `INSTITUTIONAL_EMAIL_DOMAINS` cambia de valor por defecto en el código (el mismo valor, desde el archivo).
- **Documentación**: `docs/COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md` (nueva), `docs/FRONTEND_COMPONENTS.md`, `docs/BACKEND_SERVICES.md`, `docs/TECH_STACK.md`, `docs/API_REFERENCE.md`, `docs/README.md`, `docs/DB_SCHEMA.md` (la migración) y `CLAUDE.md`.

## Qué NO se hace

- **No se configura la institución desde el panel** (adicional 1): se declara en el código, un archivo por lado.
- **No se cambia el prompt fijo de Mabel v1** (38): el texto que recibe el modelo es idéntico, byte a byte, con la institución de hoy. Con otra institución recibiría un texto con el que el modelo no se entrenó; la guía lo dice.
- **No se mueve lo que es de Colombia y no de la universidad**: las leyes que cita el consentimiento (Ley 1581/2012, Decreto 1377/2013, Ley 1616/2013, Resolución 8430/1993), las líneas nacionales 106, 123 y 155 (en el prompt fijo, la plantilla de correo y la guarda de números), el español de Colombia (`es-CO` en la voz) y la zona horaria de Bogotá. Se quedan donde están y la guía los enumera con su archivo.
- **No se reescribe el texto del consentimiento**: es contenido de la base (`consent_versions`), no código.
- **No se renombran los archivos del escudo** (`umb-shield.png`): la ruta vive en el archivo de la institución y quien adapte reemplaza las imágenes o cambia la ruta.
- **No se cambian los tokens del sistema de diseño** (`--mabel-50` … `--mabel-900`): son del producto. Solo el tono de marca se declara en la institución, y una prueba ata `--mabel-600` a él.
- **No se mueven los textos de la interfaz**: ninguno cambia. Los que nombran a la universidad se componen con los nombres del archivo y salen idénticos.
- **No se toca el cliente del estudiante en la primera fase** (lo rediseña D1-estudiante a la vez).
