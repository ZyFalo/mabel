# institucion Specification

## Purpose
TBD - created by archiving change institucion-en-un-sitio. Update Purpose after archive.
## Requirements
### Requirement: La institución se declara en un solo archivo por lado
La plataforma SHALL declarar todo lo propio de la institución a la que sirve en un solo archivo del servidor (`backend/app/core/institucion.py`) y un solo archivo del cliente (`frontend/src/constants/institucion.ts`), con la misma forma:
- el nombre corto, el nombre largo y el artículo que les corresponde («la» o «el»);
- el nombre de la oficina de bienestar;
- los dominios de correo institucional;
- el tono de marca;
- las líneas de crisis de respaldo.

El cliente SHALL declarar además las rutas del escudo y los textos propios de la institución que no se componen de los nombres. Ningún otro archivo de `backend/app`, de `frontend/src`, `frontend/index.html` ni `frontend/vite.config.js` SHALL escribir el nombre de la universidad; todo texto que la nombre SHALL componerse con los valores del archivo. La institución NO SHALL configurarse desde el panel de administración.

#### Scenario: El archivo del servidor describe la institución de hoy
- **WHEN** se lee `INSTITUCION` en `backend/app/core/institucion.py`
- **THEN** el nombre corto es «UMB», el largo «Universidad Manuela Beltrán», el artículo «la», la oficina «Bienestar UMB», el dominio `academia.umb.edu.co`, el color `#a51916`, y las líneas de respaldo son la 106, la 123 y la 155 con sus rótulos de hoy
- **Verificado por**: `backend/tests/test_la_institucion_del_servidor.py::TestElArchivoDelServidor::test_describe_la_institucion_de_hoy`

#### Scenario: Las formas con artículo
- **GIVEN** una institución con artículo «la» y otra con artículo «el»
- **WHEN** se piden sus formas «de …»
- **THEN** la primera da «de la UMB» y «de la Universidad Manuela Beltrán»; la segunda, «del …», nunca «de el …»
- **Verificado por**: `backend/tests/test_la_institucion_del_servidor.py::TestElArchivoDelServidor::test_las_formas_con_articulo` y `frontend/src/constants/__pruebas__/institucion.test.ts` («las formas con artículo»)

### Requirement: Una declaración mala de la institución impide arrancar
El servidor SHALL comprobar la declaración de la institución al importarla y lanzar un `ValueError` que nombre el campo defectuoso si: falta un nombre; el artículo no es «el» ni «la»; un dominio lleva arroba, mayúsculas o espacios, o se repite; el color no es `#rrggbb` en minúsculas; o una línea de respaldo no tiene nombre o su número no es marcable (tres dígitos, o de siete a doce).

#### Scenario: Cada defecto se nombra
- **GIVEN** una institución con un campo mal declarado (un nombre vacío, un artículo «los», un dominio con «@», un color «rojo», una línea con un número de cuatro dígitos)
- **WHEN** se construye
- **THEN** la construcción lanza `ValueError` y el mensaje nombra el campo
- **Verificado por**: `backend/tests/test_la_institucion_del_servidor.py::TestElArchivoDelServidor::test_una_declaracion_mala_no_arranca`

### Requirement: Una prueba falla si la universidad se escribe fuera de su archivo
Una prueba de la suite SHALL fallar si «UMB» (como palabra entera, en cualquier combinación de mayúsculas, o dentro de un identificador como `UmbAvatar`), «Manuela» o «Beltrán» (con o sin tilde, o como entidad HTML) aparecen:
- en una cadena de código de `backend/app` (sin contar comentarios ni docstrings);
- en el código, sin comentarios, de `frontend/src`, `frontend/index.html`, `frontend/vite.config.js` y `frontend/vite/`;

salvo en el archivo de la institución de cada lado, en las pruebas y sus datos, y en las excepciones declaradas con su razón. El rojo de marca (`#a51916`) SHALL vigilarse igual, con la excepción de `index.css`, que lo ata otra prueba. La lista de excepciones del cliente (`PENDIENTES_DE_LA_FASE_2`, que en la primera fase llevó los once archivos del estudiante) SHALL estar vacía desde la segunda fase, y una prueba SHALL exigir que siga vacía.

#### Scenario: El servidor no escribe la universidad fuera de su archivo
- **GIVEN** todas las cadenas de código de `backend/app`, salvo `core/institucion.py`
- **WHEN** se buscan «UMB», «Manuela» y «Beltrán»
- **THEN** no aparece ninguna
- **Verificado por**: `backend/tests/test_institucion_en_un_sitio.py::TestElGuardian::test_ninguna_institucion_fuera_del_archivo_en_el_servidor`

#### Scenario: El cliente no escribe la universidad fuera de su archivo
- **GIVEN** el código sin comentarios del cliente, salvo `constants/institucion.ts` y las pruebas
- **WHEN** se buscan las mismas palabras
- **THEN** no aparece ninguna
- **Verificado por**: `backend/tests/test_institucion_en_un_sitio.py::TestElGuardian::test_ninguna_institucion_fuera_del_archivo_en_el_cliente`

#### Scenario: No quedan excepciones en el cliente
- **GIVEN** la lista `PENDIENTES_DE_LA_FASE_2`
- **WHEN** se lee
- **THEN** está vacía: los once archivos del estudiante (`AuthShell`, `SessionHeader`, `StudentSidebarV3`, el escudo, `constants/auth.ts`, `Chat`, `CheckIn`, `ConsentRejected`, `Home`, `Landing` y `SessionDetail`) pasaron al archivo de la institución
- **Verificado por**: `backend/tests/test_institucion_en_un_sitio.py::TestElGuardian::test_no_quedan_excepciones_en_el_cliente`

#### Scenario: El vigilante reconoce lo que busca y no lo que no es
- **WHEN** se le pasan fuentes de muestra
- **THEN** reconoce «Universidad Manuela Beltr&aacute;n» en una cadena, `<UmbAvatar />` en JSX, `admin@umb` en un atributo, `'/brand/umb-shield.png'` en un literal y «UMB» en CSS o HTML; y no reconoce `number`, `umbral`, `columna`, `crumb`, ni la palabra en un comentario o un docstring
- **Verificado por**: `backend/tests/test_institucion_en_un_sitio.py::TestElGuardian::test_el_guardian_ve_lo_que_tiene_que_ver` y `::test_el_guardian_no_ve_lo_que_no_es`

#### Scenario: Guarda invertida
- **WHEN** un archivo vuelve a escribir la universidad (mutaciones C2-M1 a C2-M5, y C2-M30 en una pantalla del estudiante), o el vigilante deja de ver una palabra o toma por institución una que no lo es (C2-M6, C2-M7), o un archivo vuelve a la lista de excepciones (C2-M29, C2-M31)
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones C2-M1 a C2-M7, C2-M29, C2-M30 y C2-M31 de `design.md`

### Requirement: Todo lo que nombra a la universidad lee el archivo
Todo texto del servidor que nombre a la universidad —los dos prompts de Mabel, la frase de identidad, el sufijo del modo voz, los textos de correo, los patrones de la segunda capa de detección y del filtro de identidad que nombran la sigla, y el valor por defecto de `INSTITUTIONAL_EMAIL_DOMAINS`— SHALL componerse con `INSTITUCION`, de modo que sustituirla por otra institución antes de importar el resto cambie todos ellos y ninguno siga nombrando a la anterior.

#### Scenario: Otra institución
- **GIVEN** un proceso donde `INSTITUCION` es otra («Universidad Nacional de Colombia», «UNAL», artículo «la») antes de importar la aplicación
- **WHEN** se leen los dos prompts, la frase de identidad, el sufijo del modo voz, los siete textos de correo, el patrón de la segunda capa, el filtro de identidad y el valor por defecto de `Settings`
- **THEN** ninguno contiene «UMB», «Manuela» ni «Beltrán», y todos los que nombraban a la universidad nombran a la otra
- **Verificado por**: `backend/tests/test_la_institucion_del_servidor.py::TestUnaInstitucionDistinta` (los textos, los valores que no son texto y los patrones de la segunda capa y del filtro de identidad)

#### Scenario: Los textos de la interfaz y de los correos no cambian
- **GIVEN** la institución de hoy
- **WHEN** se generan los siete textos de correo (asunto, texto y HTML con las entidades resueltas), la frase de identidad y el sufijo del modo voz
- **THEN** son idénticos a los que el servidor generaba antes del cambio
- **Verificado por**: `backend/tests/test_la_institucion_del_servidor.py::TestLosTextosNoCambian`

### Requirement: Las pantallas del estudiante leen el archivo del cliente
Todo texto del cliente del estudiante que nombre a la universidad —la envoltura de las pantallas de entrada, la portada y su pie, el inicio, el rechazo del consentimiento, el lateral y el texto alternativo del escudo— SHALL componerse con `INSTITUCION` (y sus formas con artículo `de` y `en`), y el escudo SHALL pintarse con un componente (`EscudoDeLaInstitucion`) que lea `INSTITUCION.escudo` y no escriba ninguna ruta ni nombre. Las líneas de respaldo del panel SOS (`FALLBACK_NUMBERS`) SHALL salir de `INSTITUCION.lineasDeRespaldo`, de modo que en el cliente haya un solo sitio donde cambiarlas. Con la institución de hoy, ninguna pantalla SHALL cambiar de texto.

#### Scenario: Otra institución en el cliente
- **GIVEN** `INSTITUCION` sustituida, antes de importar ninguna pantalla, por otra (un instituto: artículo «el», otra sigla, dos dominios de correo, otro escudo, otras líneas de respaldo y otro pie de portada)
- **WHEN** se montan la portada, el inicio de sesión, el registro, la recuperación, el rechazo del consentimiento, el inicio, el lateral, el chat, la cabecera de la conversación, el check-in y el detalle de una conversación
- **THEN** ninguna pantalla contiene «UMB», «Manuela», «Beltrán» ni `umb-shield`; todas dicen al instituto («en el Instituto Tecnológico Metropolitano», «del ITM», «ITM · Bienestar») y pintan su escudo; y `FALLBACK_NUMBERS` es la lista del instituto
- **Verificado por**: `frontend/src/constants/__pruebas__/institucion-en-las-pantallas.test.tsx`

#### Scenario: Ninguna pantalla cambia de texto
- **GIVEN** la institución de hoy
- **WHEN** se monta cada pantalla del estudiante que nombraba a la universidad (14 estados: portada, inicio de sesión, registro, recuperación, rechazo del consentimiento, inicio con retrato, sin retrato y conectando, check-in, detalle, chat con mensajes y vacío, lateral y cabecera de la conversación)
- **THEN** su HTML es idéntico, byte a byte, al que producía el código anterior (salvo el saludo del inicio, que se elige al azar)
- **Verificado por**: captura del HTML antes y después de la segunda fase (2026-11-02), con una prueba temporal que no se conserva; lo que se conserva es `institucion-en-las-pantallas.test.tsx`

#### Scenario: El escudo
- **WHEN** se monta `EscudoDeLaInstitucion` con la institución de hoy
- **THEN** pinta `INSTITUCION.escudo.color` por defecto y `.blanco` con `variant="blanco"`, con el texto alternativo «Escudo <nombre largo>», o decorativo con `alt=""`
- **Verificado por**: `frontend/src/components/ui/__pruebas__/escudo-de-la-institucion.test.tsx`

### Requirement: El cliente y el servidor declaran lo mismo
Una prueba del cliente SHALL leer el archivo de la institución del servidor y fallar si el nombre corto, el nombre largo, el artículo, la oficina de bienestar, los dominios, el tono de marca o las líneas de respaldo difieren de los del cliente, y si `index.css` declara `--mabel-600`, `--color-primary` o `--color-accent` con un valor distinto del tono de marca.

#### Scenario: Los dos archivos coinciden
- **WHEN** se compara `constants/institucion.ts` con `app/core/institucion.py`
- **THEN** los campos compartidos son iguales
- **Verificado por**: `frontend/src/constants/__pruebas__/institucion.test.ts` («coincide con el archivo del servidor»)

#### Scenario: El CSS lleva el tono de marca
- **WHEN** se lee `frontend/src/index.css`
- **THEN** `--mabel-600`, `--color-primary` y `--color-accent` valen `colorDeMarca`
- **Verificado por**: `frontend/src/constants/__pruebas__/institucion.test.ts` («el CSS»)

#### Scenario: Guarda invertida
- **WHEN** el cliente cambia su dominio o su color (C2-M17, C2-M18) o el CSS cambia `--mabel-600` (C2-M19)
- **THEN** cae la prueba
- **Verificado por**: mutaciones C2-M17 a C2-M19 de `design.md`

### Requirement: `index.html` y el manifiesto de la PWA salen del archivo del cliente
`frontend/index.html` NO SHALL escribir el nombre, la descripción, el color ni el escudo de la institución: SHALL llevar los marcadores `%INSTITUCION_ESCUDO%`, `%INSTITUCION_COLOR%` y `%INSTITUCION_DESCRIPCION%`, que un plugin de Vite sustituye con los valores del archivo de la institución del cliente. El manifiesto de la PWA (`name`, `description`, `theme_color`, `background_color`) y los activos que precachea SHALL construirse con los mismos valores. Un marcador `%INSTITUCION_…%` que el plugin no conozca SHALL hacer fallar el build, nombrándolo.

#### Scenario: El HTML que sale
- **GIVEN** el `index.html` del repositorio
- **WHEN** el plugin lo transforma
- **THEN** no queda ningún marcador `%INSTITUCION_…%` y el HTML lleva el escudo, el color y la descripción de la institución
- **Verificado por**: `frontend/src/constants/__pruebas__/institucion-en-el-build.test.ts`

#### Scenario: Un marcador desconocido
- **WHEN** el HTML trae `%INSTITUCION_COLRO%`
- **THEN** el plugin lanza un error que nombra el marcador
- **Verificado por**: `frontend/src/constants/__pruebas__/institucion-en-el-build.test.ts`

#### Scenario: El manifiesto
- **WHEN** se construye el manifiesto
- **THEN** su nombre es «Mabel IA — Bienestar UMB», su descripción es la de la app, y sus dos colores son el tono de marca
- **Verificado por**: `frontend/src/constants/__pruebas__/institucion-en-el-build.test.ts`

### Requirement: El cliente conoce los dominios que acepta el servidor
El servidor SHALL exponer `GET /api/v1/system-config/institution`, **sin sesión**, con `{"email_domains": [...]}`: los dominios de `settings.institutional_email_domains_list`, es decir, los que acepta de verdad, sea cual sea su origen (el archivo o la variable de entorno `INSTITUTIONAL_EMAIL_DOMAINS`). No SHALL consultar la base de datos. El cliente SHALL partir de los dominios de su archivo, pedirlos a la API una sola vez, sustituirlos por los de la respuesta si es una lista no vacía de textos, y conservar los suyos si la petición falla. Las pantallas de entrada del estudiante (registro, inicio de sesión, recuperación y portada) SHALL usar esos dominios (`useCorreoInstitucional`) y no escribir ninguno: el registro SHALL admitir el correo de cualquiera de ellos, comparado entero y sin distinguir mayúsculas ni espacios alrededor, y nombrarlos todos en su error.

#### Scenario: El endpoint enseña lo que el servidor acepta
- **GIVEN** `INSTITUTIONAL_EMAIL_DOMAINS="a.edu.co, B.edu.co"`
- **WHEN** se pide `/api/v1/system-config/institution`
- **THEN** responde `{"email_domains": ["a.edu.co", "b.edu.co"]}`
- **Verificado por**: `backend/tests/test_dominios_de_la_institucion.py::TestLosDominios::test_el_endpoint_enseña_los_dominios_que_acepta_el_servidor`

#### Scenario: El endpoint es público
- **WHEN** se pide sin cabecera de autorización
- **THEN** responde 200
- **Verificado por**: `backend/tests/test_dominios_de_la_institucion.py::TestLosDominios::test_el_endpoint_es_publico`

#### Scenario: El cliente toma los de la API y, si falla, los suyos
- **WHEN** el almacén carga y la API responde dos dominios; y cuando la API falla o responde algo que no es una lista de textos
- **THEN** en el primer caso `dominiosDeCorreo` son los dos de la API; en el segundo, los del archivo, sin mensaje ni excepción
- **Verificado por**: `frontend/src/stores/__pruebas__/institucion.test.ts`

#### Scenario: Una comprobación de dominio por sufijo no pasa
- **WHEN** se pregunta si `ana@evilacademia.umb.edu.co` o `ana@academia.umb.edu.co.evil.com` es institucional
- **THEN** no lo es; `ana@ACADEMIA.UMB.EDU.CO` sí
- **Verificado por**: `frontend/src/utils/__pruebas__/correo-institucional.test.ts`

### Requirement: Lo que es de Colombia, y no de la universidad, no se mueve y está enumerado
Las leyes que cita el consentimiento (Ley 1581/2012, Decreto 1377/2013, Ley 1616/2013, Resolución 8430/1993), las líneas nacionales 106, 123 y 155, el español de Colombia (`es-CO`) y la zona horaria de Bogotá NO SHALL declararse en el archivo de la institución. La guía `docs/COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md` SHALL enumerarlos, cada uno con el archivo donde vive, y SHALL decir qué cambiar en una instalación fuera de Colombia.

#### Scenario: La guía enumera lo de Colombia
- **WHEN** se lee la guía
- **THEN** nombra las cuatro normas, las tres líneas, `es-CO` y la zona horaria, cada una con su archivo, y cada archivo existe
- **Verificado por**: `python3 scripts/verify_docs.py` (cita de archivos) y la revisión de la guía

