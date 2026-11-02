## Context

Medido el 2026-10-18 sobre la base del cambio (`feat/cierre-d1`, que trae `release/testing`, el rediseño del panel y el retiro del estudio). Las cifras se cuentan con un recorrido de los archivos, no a ojo; el recuento «antes» y el «después» van en `tasks.md`.

- **Dónde se nombra la universidad.** Palabra «UMB» (o `umb`), «Manuela», «Beltrán», el dominio `academia.umb.edu.co`, «Bienestar UMB», el escudo (`umb-shield*.png`) y el color `#a51916`:

  | Ámbito | Archivos con apariciones, comentarios incluidos (sin pruebas) | Apariciones de código (sin comentarios ni docstrings) |
  |---|---|---|
  | `backend/app` | 12 | 15 cadenas, en 6 archivos |
  | `frontend/src` | 24 | 33 líneas, en 12 archivos |
  | `frontend/index.html` | 1 | 2 líneas (el escudo del favicon y la descripción) |
  | `frontend/vite.config.js` | 1 | 4 líneas (nombre y descripción del manifiesto, y los dos escudos de `includeAssets`) |

  Aparte, el rojo (`#a51916`) está escrito en 8 sitios: la plantilla de correo (`ROJO`), tres declaraciones de `index.css`, la gráfica del panel (`chartTheme.ts`), `index.html` y dos líneas del manifiesto. La variable CSS `--mabel-600` se usa 157 veces en el cliente: es el token del sistema de diseño, no una aparición de la universidad.
- **El dominio del correo.** El servidor: `Settings.INSTITUTIONAL_EMAIL_DOMAINS` (lista separada por comas, `academia.umb.edu.co` por defecto, D-24), leída por `validar_correo_institucional` (registro y cambio de correo del administrador). El cliente: `constants/auth.ts` (`INSTITUTIONAL_EMAIL_DOMAIN`, **uno**, y la expresión regular y el marcador que salen de él), que usan el registro, el inicio de sesión, la recuperación, la portada y el diálogo de cambio de correo del panel.
- **Las líneas de respaldo.** `chat_service._LINEAS_DE_CRISIS_POR_DEFECTO` y `components/sos/lineasDeRespaldo.ts` (106, 123 y 155, con rótulos), comparadas por `TestCoherenciaConElPanel`; y la semilla de la migración original (`a1b2c3d4e5f6`, de 2026-03-07), que siembra `sos_hotline_numbers` con «Linea 106 ICBF» (018000112440), «Linea 141 Linea de la Vida» (018000113113) y «Linea UMB Bienestar» (`POR_DEFINIR`). Producción tiene la lista vacía desde el 2026-09-18.
- **El prompt fijo de Mabel v1** (`MABEL_GEMMA4_SYSTEM_PROMPT`) nombra «la UMB» una vez y «Bienestar UMB» una vez; el genérico, «la UMB» tres veces y «Bienestar UMB» dos. No existe una prueba que fije su texto exacto: `test_lineas_de_crisis_en_el_prompt.py` lo compara consigo mismo.

## Goals / Non-Goals

**Goals:**
- Que todo lo propio de la institución se declare en un solo sitio por lado, y que adaptar la plataforma a otra universidad sea editar esos dos archivos, reemplazar las imágenes del escudo y seguir una guía.
- Que una prueba impida que la universidad vuelva a escribirse fuera, y que demuestre que reconoce lo que busca.
- Que el cliente y el servidor no puedan divergir en lo que comparten (nombres, dominios, color, líneas).
- Que el dominio que el cliente cree válido sea el que el servidor acepta, aunque el despliegue lo cambie.
- Que nada de lo que hoy funciona cambie: ni un texto de la interfaz, ni un byte del prompt fijo, ni el valor guardado en producción.

**Non-Goals:**
- Configurar la institución desde el panel (adicional 1).
- Mover lo que es de Colombia: leyes, líneas nacionales, `es-CO`, zona horaria (D2).
- Reescribir el consentimiento (es contenido de la base).
- Rediseñar nada: el cliente del estudiante lo rediseña D1-estudiante a la vez; este cambio solo le cambia de dónde saca los nombres.

## Decisions

### D1 · Un archivo por lado, con la misma forma

**Servidor: `backend/app/core/institucion.py`.** Un `dataclass` inmutable, `Institucion`, y la instancia `INSTITUCION`. En `core/`, junto a `config.py`, porque no importa nada de la aplicación (así `Settings` puede leerlo sin ciclos) y porque es configuración del despliegue que vive en el código, como las fichas de los motores.

| Campo | Qué es | Quién lo lee |
|---|---|---|
| `nombre_corto` | La sigla: «UMB» | prompts, frase de identidad, sufijo del modo voz, patrones de detección |
| `nombre_corto_hablado` | Cómo se lee en voz alta: «u eme b» (solo servidor) | sufijo del modo voz |
| `nombre_largo` | «Universidad Manuela Beltrán» | correos |
| `articulo` | `"la"` o `"el"`: el género del nombre | las formas «de la UMB», «del …» |
| `oficina_de_bienestar` | «Bienestar UMB»: cómo se llama el servicio al que Mabel deriva | prompts |
| `dominios_de_correo` | `("academia.umb.edu.co",)`: el valor por defecto de `INSTITUTIONAL_EMAIL_DOMAINS` | `Settings`, la API pública |
| `color_de_marca` | `"#a51916"` | los correos |
| `lineas_de_respaldo` | Las líneas de crisis que se enseñan y se nombran si la configuración está vacía | el chat, la guarda de números, la segunda capa |

Propiedades derivadas, para que ningún texto tenga que saber gramática: `nombre_corto_plegado` (minúsculas y sin tildes, como el filtro lo lee), `corta_con_articulo` («la UMB»), `larga_con_articulo`, `de_la_corta` («de la UMB», o «del …» si el artículo es «el») y `de_la_larga`.

**Una declaración mala impide arrancar**, nombrándose: `Institucion.__post_init__` comprueba al construir —y `INSTITUCION` se construye al importar— y lanza `ValueError` si falta un nombre, si el artículo no es «el» o «la», si un dominio lleva arroba, mayúsculas o espacios o se repite, si el color no es `#rrggbb` en minúsculas, o si una línea de respaldo no es marcable (tres dígitos, o de siete a doce; la misma regla que el panel y el chat).

**Cliente: `frontend/src/constants/institucion.ts`.** Un objeto `INSTITUCION` con los mismos campos, en camelCase, más lo que solo el cliente necesita: `escudo` (las rutas de las dos imágenes: color y blanco) y `pieDeLaPortada` (la línea de créditos de la portada, que no se compone de los nombres: nombra el programa, la ciudad y el año de la tesis). Junto a él, las funciones que dan las formas con artículo (`conArticulo`, `de`, `en`) y las derivadas que dos o más sitios necesitan (`descripcionDeLaApp`, `nombreDeLaApp`). Se queda en `constants/` como `roles.ts`: es dato, no un componente.

### D2 · Qué es de la institución, qué del producto y qué de Colombia

| De la institución (se declara en el archivo) | Del producto (se queda) | De Colombia, no de la universidad (se queda, la guía lo enumera) |
|---|---|---|
| Nombre corto y largo, y su artículo | El nombre «Mabel» y su personaje | Las leyes que cita el consentimiento: Ley 1581/2012, Decreto 1377/2013, Ley 1616/2013, Resolución 8430/1993 |
| La oficina de bienestar | Los tokens del sistema de diseño (`--mabel-50` … `--mabel-900`, `--ink-*`, `--danger-*`…) | Las líneas nacionales 106, 123 y 155: en el prompt fijo, la plantilla de correo y la guarda de números |
| Los dominios de correo | Los textos de la interfaz, que no nombran a la universidad | El español de Colombia: `es-CO` en la voz y en el manifiesto, «español colombiano» en los prompts |
| El tono de marca (`#a51916`) | La estructura del manifiesto de la PWA | La zona horaria de Bogotá, el prefijo 601 de los teléfonos fijos que lee la guarda de números |
| El escudo (dos imágenes) | | |
| Las líneas de respaldo por defecto | | |
| Los créditos de la portada | | |

Sobre las **líneas de respaldo**: son tres líneas nacionales, no de la universidad. Están en el archivo de la institución porque son *el valor por defecto de una instalación* y porque quien adapte la plataforma a otro país tiene que poder cambiarlas en un solo sitio. La línea de la propia universidad (Bienestar) no está: no tiene un número que el código pueda saber; la carga el administrador desde el panel.

### D3 · El color: la marca es de la institución, la escala es del producto

El tono de marca (`colorDeMarca`, `#a51916`) es **de la institución**: es el rojo del escudo, y lo leen sitios que no pueden leer una variable CSS: `<meta name="theme-color">`, el manifiesto de la PWA, la plantilla de correo (los clientes de correo no entienden `var()`) y las gráficas (Recharts pide valores literales).

La escala `--mabel-50` … `--mabel-900` y los tokens `--color-primary`/`--color-accent` son **del producto**: las pruebas de contraste y el sistema de diseño se miden sobre ellos, y derivar una escala entera a partir de un tono no es automático (el contraste de cada paso hay que medirlo). Por eso `index.css` no se genera: se ata. `constants/__pruebas__/institucion.test.ts` lee `index.css` y falla si `--mabel-600`, `--color-primary` o `--color-accent` no son `colorDeMarca`. Quien adapte la plataforma cambia el tono en el archivo, y la prueba le dice qué líneas del CSS tocar; la guía le explica cómo rehacer la escala y qué prueba de contraste correr.

Se descarta generar el CSS desde el archivo: añadiría un paso de build para un valor que cambia una vez en la vida de una instalación, y las pruebas de contraste (`tokens-de-color.test.ts`) leen el CSS tal cual.

### D4 · Los dominios llegan al cliente por la API

Había dos caminos: que el cliente los reciba de la API, o fijarlos en su archivo con una prueba que los ate a los del servidor, como `roles.test.ts` hace con los roles. **Se elige la API**, con el archivo como valor de arranque. Por qué:

- `INSTITUTIONAL_EMAIL_DOMAINS` **existe para cambiar por despliegue** (D-24): una variable de entorno, sin tocar el código. La prueba de correspondencia ata el cliente al *valor por defecto del servidor*, no al que tiene el despliegue. Si el despliegue añade un segundo dominio, el cliente fijo lo seguiría rechazando antes de enviar lo que el servidor acepta. Un roles-test no lo detecta: el valor del entorno no está en el repositorio.
- Quitar la variable para que no haya dos fuentes reabriría D-24.
- La API cuesta poco: un endpoint público sin base de datos, un almacén de una línea, un hook. Y el archivo sigue ahí: es el valor con el que se pinta la primera vez y el que se usa si la API no contesta, así que ninguna pantalla espera.

**El endpoint**: `GET /api/v1/system-config/institution` → `{"email_domains": ["academia.umb.edu.co"]}`. **Público**, sin sesión: la pantalla de registro lo necesita antes de entrar. No toca la base de datos. Devuelve `settings.institutional_email_domains_list`, es decir, lo que el servidor acepta de verdad, venga del archivo o del entorno. No es sensible: el dominio ya está escrito en la portada.

**El cliente**: `stores/institucionStore.ts` (Zustand; parte de `INSTITUCION.dominiosDeCorreo`, `cargar()` una sola vez, y un fallo se traga sin mensaje: el usuario no puede hacer nada con él), `hooks/useCorreoInstitucional.ts` (dispara `cargar` y entrega `dominios`, `esInstitucional(correo)`, `etiqueta` —«@a», «@a o @b»— y `ejemplo(usuario)`), y `utils/correoInstitucional.ts` (las funciones puras). Con un dominio, el texto de hoy sale idéntico («Tiene que ser un correo @academia.umb.edu.co.»).

La primera fase pasó al diálogo de cambio de correo del panel. Las pantallas del estudiante (registro, inicio de sesión, recuperación, portada) usaban `constants/auth.ts` y pasaron al hook en la segunda fase (2026-11-02), que retiró ese archivo.

### D5 · `index.html` y el manifiesto: el build los genera

`index.html` no puede importar. El servidor de Vite sustituye en él los marcadores `%VAR%` solo con variables de entorno `VITE_*`; el valor que necesitamos no es una variable, es un archivo del código. Se añade un plugin con `transformIndexHtml` (en `order: 'pre'`, antes de que Vite mire sus propios marcadores) que sustituye tres marcadores con los valores del archivo del cliente:

- `%INSTITUCION_ESCUDO%`: la ruta del escudo (el favicon);
- `%INSTITUCION_COLOR%`: `colorDeMarca` (`theme-color`);
- `%INSTITUCION_DESCRIPCION%`: la descripción de la app, sin el prefijo «Mabel IA — » que escribe `index.html`.

Un marcador que el plugin no conozca hace fallar el build, nombrándolo: un `%INSTITUCION_X%` mal escrito no se queda en la página. El plugin y el constructor del manifiesto viven en `frontend/vite/institucion.js`; `vite.config.js` los importa. Así el manifiesto (`name`, `description`, `theme_color`, `background_color`) y `includeAssets` salen de `INSTITUCION`, y una prueba de Vitest los ejecuta (`constants/__pruebas__/institucion-en-el-build.test.ts`): el HTML que sale no tiene marcadores sin sustituir y lleva los valores del archivo.

`vite.config.js` importa un `.ts`: el cargador de configuración de Vite lo empaqueta con esbuild, que lo resuelve; y la prueba que ya importa `vite.config.js` (`sesion-en-el-dispositivo.test.ts`) lo carga con la resolución de Vitest.

### D6 · La prueba que vigila

`backend/tests/test_institucion_en_un_sitio.py`, en Python como la de los motores: lee los dos lados y comparte con ella los lectores. Falla si la universidad se escribe fuera de su archivo.

**Qué busca**: la palabra «UMB» (en cualquier combinación de mayúsculas, como palabra entera: no `number`, `columna` ni `umbral`), un identificador con «Umb» (`UmbAvatar`, `esUmb`), «Manuela» y «Beltrán» (con tilde, sin ella o como entidad HTML). Y, aparte, el rojo `#a51916`.

**Dónde**:
- **Servidor**: cada cadena de código de `backend/app/**/*.py` (el AST, sin docstrings ni comentarios), incluidas las partes literales de una f-string.
- **Cliente**: el código sin comentarios (`//`, `/* */`, `<!-- -->`) de `frontend/src` (`.ts`, `.tsx`, `.js`, `.jsx`, `.css`), `frontend/index.html`, `frontend/vite.config.js` y `frontend/vite/`.

**Por qué no cuentan los comentarios ni los docstrings**: no los lee nadie que use la aplicación ni deciden nada; un comentario que dice «el rojo UMB» explica una decisión y no pasa a ninguna pantalla. Contarlos obligaría a reescribir unos cuarenta comentarios que describen lo medido («Bienestar UMB: 167» es la frase real que un modelo inventó) y esa precisión valdría menos que la vigilancia. Es la regla de la prueba de los motores. Lo que sí se vigila es lo que llega a una persona o decide algo.

**Excepciones, explícitas y con su porqué**:
1. El propio archivo de cada lado (`app/core/institucion.py`, `constants/institucion.ts`).
2. Las pruebas y sus datos: `backend/tests/`, y en el cliente `__pruebas__/`, `*.test.*`, `src/test/` y los `*.casos.json`. Una prueba de correo tiene que escribir un correo de la universidad; es dato de prueba.
3. **Pendientes de la segunda fase** (`PENDIENTES_DE_LA_FASE_2`): once archivos del cliente del estudiante, que D1-estudiante rediseñaba a la vez. Cada uno con su razón. **Vacía desde el 2026-11-02**: los once pasaron al archivo y `test_no_quedan_excepciones_en_el_cliente` exige que siga vacía. Una excepción nueva no es un parche que se añada a una lista: es una decisión de diseño y se escribe aquí. Se conserva el nombre y el mecanismo (un diccionario que el guardián consulta) para que quien quiera exceptuar algo tenga que tocar la prueba y verla fallar.

**La contraprueba** (`test_el_guardian_ve_lo_que_tiene_que_ver` y `…_no_ve_lo_que_no_es`): fija, con fuentes de muestra, lo que el vigilante reconoce («Universidad Manuela Beltr&aacute;n» en una cadena, `<UmbAvatar />` en JSX, `admin@umb` en un atributo, `'/brand/umb-shield.png'`) y lo que no (`number`, `umbral`, `columna`, `crumb`, un comentario, un docstring). Sin ella, un vigilante que deja de ver pasaría siempre.

**La prueba de una institución distinta** (`TestUnaInstitucionDistinta`): lo que el vigilante no puede probar es que los usos *lean* el archivo (podrían estar escritos sin la palabra, o con otra forma). Un subproceso sustituye `INSTITUCION` por otra («Universidad Nacional de Colombia», «UNAL») antes de importar el resto, y recoge los dos prompts, la frase de identidad, el sufijo del modo voz, los siete textos de correo, el patrón de la segunda capa y el valor por defecto de `Settings`: ninguno nombra ya a la UMB y todos nombran a la otra. Es la prueba de que adaptar la plataforma funciona en el servidor.

### D7 · Los prompts: el texto de Mabel v1 no cambia, byte a byte

Los dos prompts pasan a ser `f-strings` que leen `INSTITUCION`. Para cada uno, `backend/tests/datos/` guarda el texto de hoy en un archivo (`prompt_fijo_mabel_v1.txt` y `prompt_generico.txt`), capturado **antes** de tocar el código, y una prueba compara el texto de hoy con su archivo, byte a byte. Los archivos son datos de prueba: pueden decir «UMB».

Qué falla si alguien edita el archivo de la institución: el prompt de Mabel v1 cambia, la prueba cae, y su mensaje dice por qué y qué hacer: *el fine-tune se entrenó con el texto de la UMB (decisión 38); si adaptas la plataforma a otra institución, el modelo recibirá un prompt con el que no se entrenó; reentrénalo con el nuevo o declara otra ficha con su propio prompt, y regenera este archivo*. Es a propósito: nadie cambia sin querer lo que recibe un modelo entrenado.

El texto del genérico (el de Gemini, medido con el banco) tiene la misma prueba y por la misma razón: lo que se mide es lo que se despliega.

### D8 · Las formas con artículo

Hay que decir «de la UMB», «en la UMB», «de la Universidad Manuela Beltrán», y otra institución diría «del Politécnico Grancolombiano» o «en el Rosario». Con un campo de artículo y tres funciones (`de`, `en`, `conArticulo`) ningún texto tiene que saber gramática: «de» + «el» = «del». No se modela el género más allá del artículo ni el plural.

Lo que NO se parametriza: la palabra genérica «universidad» en minúscula («escribe a la universidad cuanto antes»). Vale para cualquier universidad; para una institución que no lo sea (un instituto, una corporación), la guía lo señala entre lo que revisar. Tampoco «Bogotá» ni «Ingeniería de Software» salvo en los créditos de la portada, que son un texto propio de la institución y por eso van enteros en el archivo del cliente.

### D9 · Los correos

Los textos de los correos se componen con `INSTITUCION`. Dos detalles para que lo que llega al buzón sea idéntico:
- El pie en texto plano está cortado a mano a 72 columnas. Se compone con `textwrap.fill(…, width=72)`, que corta en los mismos sitios con el nombre de hoy (una prueba compara las líneas) y sigue cortando bien con un nombre más largo.
- El HTML escribía las tildes como entidades con nombre (`Beltr&aacute;n`); `_html()` las escribe numéricas (`&#225;`). Se renderizan igual; la prueba compara los correos con las entidades resueltas.

### D10 · DEF-25: la semilla de las líneas, solo donde nadie la tocó

La semilla vive en una migración ya desplegada (`a1b2c3d4e5f6`); no se reescribe. Se añade `018_lineas_de_la_semilla`, de datos, reversible:

- **Sube**: `UPDATE system_config SET value = <las tres líneas nacionales>, description = <con tildes>, updated_at = now() WHERE key = 'sos_hotline_numbers' AND value = <la semilla original, exacta>`. Si el valor no es exactamente la semilla original, no toca nada: el administrador ya las cambió, o (producción) las vació.
- **Baja**: la inversa, con la misma condición sobre el valor corregido.
- **Qué pasa en producción**: la lista está vacía desde el 2026-09-18, así que la condición no se cumple y la 018 no cambia nada. El PO carga las suyas al final con `backend/scripts/lineas_de_crisis_de_produccion.sql`, que no se toca. Una base local de desarrollo con la semilla vieja (la del PO) la recibe corregida al migrar.
- **Los valores** son una copia literal de las líneas de respaldo de hoy, con sus rótulos: «Línea 106 — Apoyo psicológico» (106), «Línea 123 — Emergencias» (123) y «Línea 155 — Mujeres víctimas de violencia» (155). Una migración no importa código de la aplicación: es historia y no cambia aunque el código cambie. Por eso no hay una prueba de igualdad con el archivo de la institución: quien adapte la plataforma cambia el archivo, no la historia. Una prueba comprueba que la semilla es marcable, que lleva tildes y que nombra las tres líneas que nombra el prompt fijo.
- No se siembra la línea de Bienestar: no tiene número que el código pueda saber.

Se descarta sembrar `[]`: dejaría la semilla vacía como producción, y el administrador de una instalación nueva vería la lista vacía mientras el estudiante ve tres líneas. Es mejor que lo que ve uno sea lo que ve el otro.

Se descarta reescribir la migración original: Alembic no guarda sumas de comprobación, pero las bases que ya la pasaron no la volverían a leer, y el historial deja de decir lo que se desplegó.

### D11 · Decisión 68: la guarda de números no cambia

`_lineas_reconocidas` suma a las líneas del turno las de respaldo, que son las que nombra el prompt fijo. Hoy la lista de respaldo es `_LINEAS_DE_CRISIS_POR_DEFECTO`; pasa a construirse desde `INSTITUCION.lineas_de_respaldo`, con los mismos valores en el mismo orden. La regla (configuradas + 106, 123 y 155) es la misma, y sus pruebas (`test_numeros_inventados.py`, `test_deteccion_en_dos_capas.py`, `TestCoherenciaConElPanel`) siguen pasando sin cambiarlas. Se mantiene el nombre `_LINEAS_DE_CRISIS_POR_DEFECTO` en `chat_service.py` porque once pruebas lo importan.

### D12 · El escudo

El escudo son dos imágenes (`public/brand/umb-shield.png` y `umb-shield-white.png`) y su nombre de archivo lleva la sigla. Las **rutas** viven en el archivo del cliente (`escudo`); `index.html` y el manifiesto las leen del build y el componente que las pinta, que en la segunda fase (2026-11-02) pasó de `UmbAvatar` a **`EscudoDeLaInstitucion`** —se llama por lo que es, no por la universidad— y lee `INSTITUCION.escudo` y `textoAlternativoDelEscudo()` en vez de escribir las dos rutas y «Escudo Universidad Manuela Beltrán». Su prop `variant` valía `'red' | 'white'` (colores de un escudo concreto) y hoy vale `'color' | 'blanco'`, las claves de `INSTITUCION.escudo`: otra institución cuyo escudo no sea rojo no tiene que mentir en el código. Los archivos no se renombran en este cambio: es un cambio binario que ensucia el historial sin cambiar nada que se vea, y una institución nueva reemplaza las imágenes o apunta a otras desde el archivo.

## Risks / Trade-offs

- **~~El cliente del estudiante queda con apariciones hasta la segunda fase.~~** Resuelto el 2026-11-02: el rebase sobre el rediseño no tuvo conflictos de código (solo de documentación) y la segunda fase vació la lista.
- **La API de los dominios añade una petición** en la primera visita. Es pequeña, sin base de datos y sin sesión; el cliente no espera por ella.
- **Los comentarios no se vigilan.** Un comentario puede seguir diciendo «UMB». Es la regla de la prueba de los motores y la elección está justificada en D6.
- **El prompt de Mabel v1 y otra institución.** Si alguien adapta el archivo sin reentrenar, el modelo recibe un prompt que no vio al entrenar. La prueba lo detiene a propósito y la guía lo dice en el primer paso.
- **`vite.config.js` importa TypeScript.** Si algún día se reemplaza el cargador de configuración, la importación se rompería. El build y la prueba del build lo dirían a la primera.
- **Lo que no se parametriza** («la universidad» genérica, la zona horaria, las leyes) está enumerado en la guía, con su archivo.

## Mutaciones

| # | Mutación | Cae |
|---|---|---|
| C2-M1 | `FRASE_DE_IDENTIDAD` vuelve a llevar «la UMB» escrito | `test_institucion_en_un_sitio.py::TestElGuardian::test_ninguna_institucion_fuera_del_archivo_en_el_servidor` (y `test_la_institucion_del_servidor.py::TestUnaInstitucionDistinta`) |
| C2-M2 | El pie del correo vuelve a decir «Universidad Manuela Beltrán» | `test_institucion_en_un_sitio.py::TestElGuardian::test_ninguna_institucion_fuera_del_archivo_en_el_servidor` (y `TestUnaInstitucionDistinta`) |
| C2-M3 | El marcador del filtro de `AuditLogs.tsx` vuelve a ser `admin@umb o uuid` | `test_institucion_en_un_sitio.py::TestElGuardian::test_ninguna_institucion_fuera_del_archivo_en_el_cliente` |
| C2-M4 | `index.html` vuelve a decir «Universidad Manuela Beltrán» | `test_institucion_en_un_sitio.py::TestElGuardian::test_ninguna_institucion_fuera_del_archivo_en_el_cliente` |
| C2-M5 | El manifiesto de `vite.config.js` vuelve a llevar el nombre escrito | `test_institucion_en_un_sitio.py::TestElGuardian::test_ninguna_institucion_fuera_del_archivo_en_el_cliente` |
| C2-M6 | El vigilante deja de reconocer «Manuela» | `test_institucion_en_un_sitio.py::TestElGuardian::test_el_guardian_ve_lo_que_tiene_que_ver` |
| C2-M7 | El vigilante toma `number` por «umb» (pierde el borde de palabra) | `test_institucion_en_un_sitio.py::TestElGuardian::test_el_guardian_no_ve_lo_que_no_es` (y los dos guardianes, que empiezan a ver `number`) |
| C2-M8 | `oficina_de_bienestar` pierde el nombre («Bienestar UMB» → «Bienestar») | `test_la_institucion_del_servidor.py::TestLosTextosNoCambian::test_el_prompt_fijo_de_mabel_v1_es_el_de_hoy` (y el genérico, y `TestElArchivoDelServidor`) |
| C2-M9 | El prompt fijo escribe «de UMB» donde decía «de la UMB» (usa `nombre_corto` en vez de `de_la_corta`) | `test_la_institucion_del_servidor.py::TestLosTextosNoCambian::test_el_prompt_fijo_de_mabel_v1_es_el_de_hoy` |
| C2-M10 | El prompt genérico cambia un espacio de «Bienestar UMB» | `test_la_institucion_del_servidor.py::TestLosTextosNoCambian::test_el_prompt_generico_es_el_de_hoy` |
| C2-M11 | El pie del correo se corta a 60 columnas | `test_la_institucion_del_servidor.py::TestLosTextosNoCambian::test_los_correos_dicen_lo_de_hoy` (los siete correos) |
| C2-M12 | El patrón de la segunda capa pierde la sigla de la institución (queda escrita) | `test_la_institucion_del_servidor.py::TestUnaInstitucionDistinta::test_la_segunda_capa_y_el_filtro_de_identidad_leen_la_sigla_del_archivo` (y el guardián del servidor) |
| C2-M13 | El filtro de identidad deja de leer la sigla del archivo | `test_la_institucion_del_servidor.py::TestUnaInstitucionDistinta::test_la_segunda_capa_y_el_filtro_de_identidad_leen_la_sigla_del_archivo` (y el guardián del servidor) |
| C2-M14 | `Settings.INSTITUTIONAL_EMAIL_DOMAINS` vuelve a llevar su valor escrito | `test_la_institucion_del_servidor.py::TestUnaInstitucionDistinta::test_los_valores_que_no_son_texto_tambien_leen_el_archivo` y el guardián del servidor. `test_dominios_de_la_institucion.py::TestLosDominios::test_el_valor_por_defecto_sale_de_la_institucion` NO cae: con la institución de hoy el valor escrito es el mismo, y solo otra institución lo distingue |
| C2-M15 | El endpoint devuelve los dominios del archivo y no los de `Settings` | `test_dominios_de_la_institucion.py::TestLosDominios::test_el_endpoint_enseña_los_dominios_que_acepta_el_servidor` |
| C2-M16 | El endpoint exige sesión | `test_dominios_de_la_institucion.py::TestLosDominios::test_el_endpoint_es_publico` |
| C2-M17 | El cliente cambia su dominio de correo | `frontend/src/constants/__pruebas__/institucion.test.ts` («coincide con el archivo del servidor») |
| C2-M18 | El cliente cambia su `colorDeMarca` | `frontend/src/constants/__pruebas__/institucion.test.ts` («coincide con el archivo del servidor» y «el CSS») |
| C2-M19 | `--mabel-600` cambia en `index.css` | `frontend/src/constants/__pruebas__/institucion.test.ts` («el CSS lleva el tono de marca…») |
| C2-M20 | El plugin de Vite no sustituye `%INSTITUCION_COLOR%` | `frontend/src/constants/__pruebas__/institucion-en-el-build.test.ts` («con la institución de hoy, el HTML que sale no tiene marcadores…») |
| C2-M21 | El manifiesto vuelve a llevar el color escrito (`#A51916`) | `frontend/src/constants/__pruebas__/institucion-en-el-build.test.ts` («vite.config.js lo usa…») y el guardián del cliente |
| C2-M22 | El almacén ignora la respuesta de la API | `frontend/src/stores/__pruebas__/institucion.test.ts` («toma los dominios que contesta la API») |
| C2-M23 | `esCorreoInstitucional` acepta un dominio por sufijo | `frontend/src/utils/__pruebas__/correo-institucional.test.ts` («no acepta un dominio que solo contiene al institucional») |
| C2-M24 | La semilla vuelve a llevar «Linea 106 ICBF» | `test_semilla_de_las_lineas.py::TestLaSemilla::test_las_lineas_de_la_semilla_son_las_nacionales_con_sus_rotulos` |
| C2-M25 | La 018 pisa el valor aunque el administrador lo hubiera cambiado (`WHERE` sin la condición del valor) | `tests/postgres/test_semilla_de_lineas_en_postgres.py::test_no_toca_lo_que_alguien_cambio` (y lista vacía, subir dos veces y bajada) |
| C2-M25b | Lo mismo, visto sin base de datos | `test_semilla_de_las_lineas.py::TestLaSemilla::test_solo_cambia_una_fila_y_solo_si_sigue_siendo_la_semilla` |
| C2-M26 | `_lineas_reconocidas` deja de sumar el respaldo (decisión 68) | `test_la_institucion_del_servidor.py::TestLasLineasDeRespaldo::test_la_guarda_de_numeros_sigue_dejando_pasar_la_106_la_123_y_la_155` y tres pruebas que ya existían (`test_numeros_inventados.py::TestEnElChat`, `test_deteccion_en_dos_capas.py::TestElTurno`) |
| C2-M27 | El sufijo del modo voz pierde cómo se lee la sigla | `test_la_institucion_del_servidor.py::TestLosTextosNoCambian::test_el_sufijo_del_modo_voz_es_el_de_hoy` |
| C2-M28 | La bajada de la 018 aplica la subida | `tests/postgres/test_semilla_de_lineas_en_postgres.py::test_la_bajada_restaura_solo_la_semilla_corregida` |
| C2-M29 | Un archivo del panel entra en `PENDIENTES_DE_LA_FASE_2` | Fase 1: `test_los_pendientes_de_la_fase_2_son_del_estudiante_y_siguen_pendientes`. Con la lista vacía (fase 2) esa prueba ya no existe y la cubre C2-M31 |
| C2-M30 | La portada vuelve a decir «Bienestar emocional UMB» escrito (fase 2) | `test_institucion_en_un_sitio.py::TestElGuardian::test_ninguna_institucion_fuera_del_archivo_en_el_cliente` (C2-M30) y `institucion-en-las-pantallas.test.tsx` («la portada dice la institución…», C2-M30b) |
| C2-M31 | Un archivo vuelve a `PENDIENTES_DE_LA_FASE_2` (fase 2) | `test_institucion_en_un_sitio.py::TestElGuardian::test_no_quedan_excepciones_en_el_cliente` |
| C2-M32 | `lineasDeRespaldo.ts` vuelve a llevar su lista escrita, sin nombrar a la universidad (fase 2; el guardián no puede verlo) | `institucion-en-las-pantallas.test.tsx` («las líneas de respaldo del panel SOS son las del archivo…») |

Resultado de la fase 1 (2026-10-18): las 31 mutaciones caen y cada archivo se restaura idéntico (`cmp`). Se corrieron acotadas a las pruebas de la institución (los tres lados con PostgreSQL con su cerrojo), y la suite completa se corrió una vez, sin mutar, al terminar. C2-M14 muestra algo que el diseño no preveía: la prueba del valor por defecto de `Settings` no distingue el valor escrito del leído mientras la institución sea la de hoy; lo distinguen `TestUnaInstitucionDistinta` y el guardián, así que el escenario «guarda invertida» de `specs/configuracion/spec.md` se verifica con ellos.

## Notas de la implementación (fase 1)

Lo que se apartó del diseño al escribirlo, y por qué:

- **La prueba grande se partió** en `test_institucion_en_un_sitio.py` (solo el guardián y su contraprueba), `test_la_institucion_del_servidor.py` (el archivo, los textos y «otra institución»), `test_dominios_de_la_institucion.py`, `test_semilla_de_las_lineas.py` y el módulo `vigilante_de_la_institucion.py` (los detectores, las rutas y los pendientes). Cada archivo tiene un propósito y las citas de este cambio los nombran.
- **Son siete correos, no seis** (recuperación, los dos avisos de cambio de correo, los dos de cambio de rol, el alta de revisión clínica y el resumen diario).
- **Un pie más largo se corta en otro sitio**: con «Universidad Nacional de Colombia», `textwrap.fill` parte «Universidad Nacional de / Colombia». La prueba de «otra institución» compara con los espacios colapsados.
- **El HTML de los correos** escribe las tildes del nombre como entidades numéricas (`Beltr&#225;n`); `textos_de_hoy.json` conserva las entidades con nombre del código anterior, y la prueba compara con las entidades resueltas. `scripts/regenerar_textos_de_la_institucion.py` reescribe los tres archivos de datos cuando alguien cambia la institución a propósito.
- **`vite/institucion.js` sustituye los marcadores con un valor escapado** para ir en un atributo (`&`, `"`, `<`, `>`), por si el nombre de otra institución los lleva. El tono sale en **minúsculas** (`#a51916`) en `theme-color` y en el manifiesto; antes `#A51916`. Es el mismo color; es el único cambio de byte de la salida del build.
- **`lineasDeRespaldo` está también en el archivo del cliente**, atado al servidor y a `components/sos/lineasDeRespaldo.ts` (que sigue teniendo su copia hasta la segunda fase, cuando `FALLBACK_NUMBERS` pase a leer `INSTITUCION`).
- **`useCorreoInstitucional(activo)`** recibe si debe pedir los dominios: el diálogo «Cambiar correo» está montado pero cerrado en el panel y no pide nada hasta abrirse.
- **`constants/auth.ts` queda como está** (es de las pantallas del estudiante, fase 2). El diálogo del panel ya no lo importa.
- **La migración 018 escribe `updated_at = now()`** y deja `updated_by` nulo; sus valores son copia literal de las líneas de hoy. Verificada con subir, bajar, volver a subir, `downgrade base`, `upgrade head` y `alembic check` en una base desechable creada y borrada por el guion.
- **e2e: no se corrieron** (el encargo los deja para la segunda fase). Ninguna pantalla cambia de texto; el diálogo de cambio de correo conserva sus pruebas sin cambios.

## Segunda fase: el cliente del estudiante (2026-11-02)

Resultado de las mutaciones de la fase 2: C2-M30, C2-M30b, C2-M31 y C2-M32 caen y cada archivo se restaura idéntico (`cmp`). No se repiten las 31 de la fase 1.

**Recuento de apariciones, antes y después de la segunda fase** (código sin comentarios; `scratchpad/c2/medir_codigo.py` y `medir_servidor.py`). Servidor: 15 cadenas en 6 archivos al empezar el cambio, 4 en 1 archivo (el de la institución) desde la fase 1. Cliente (`frontend/src`, sin pruebas): 33 líneas en 12 archivos al empezar, 38 en 12 tras la fase 1 (6 del archivo nuevo y 32 de los once pendientes), **6 líneas en 1 archivo** hoy: el de la institución. `index.html` y `vite.config.js`, 0. El rojo `#a51916`, en 5 sitios (los dos archivos de la institución y las 3 líneas de `index.css`, atadas por una prueba). Quedan 17 menciones en comentarios del cliente (por ejemplo «el rojo UMB»), que la prueba no cuenta por la regla de D6.

Lo que se hizo, y lo que se apartó del diseño al hacerlo:

- **Rebase**: los siete commits propios de C2 sobre `feat/cierre-d1` (`8551363`). Un solo choque, en la documentación (`CLAUDE.md` y `docs/DB_SCHEMA.md`), resuelto conservando las dos informaciones. En código no hubo ninguno: el rediseño del estudiante no tocó las líneas de los archivos de C2 que nombran la universidad.
- **La migración pasó a `018_lineas_de_la_semilla`** (`down_revision = "017_preferencias_retiradas"`): entre tanto entró otra 017 (las preferencias retiradas). Renombrada en el archivo, sus dos pruebas, `DB_SCHEMA.md`, `DEPLOY_RUNBOOK.md` y este cambio; `alembic heads` da una sola cabeza; subir, bajar, volver a subir, `downgrade base`, `upgrade head` y `alembic check` en una base desechable, sin tocar `mabel_ia`.
- **Los textos dorados no se volvieron a capturar**: ningún texto cambió entre medias por otra decisión.
- **`UmbAvatar` → `EscudoDeLaInstitucion`** (`components/ui/`), con `variant: 'color' | 'blanco'` (antes `'red' | 'white'`). Nueva función `textoAlternativoDelEscudo()` en `constants/institucion.ts`. Se actualizaron los nueve usos (cabecera del chat, `AuthShell` ×2, lateral, `Chat` ×2, `SessionDetail`, `Home` ×2 y `CheckIn`).
- **`constants/auth.ts` se borró.** El registro, el inicio de sesión, la recuperación y la portada usan `useCorreoInstitucional` (que ya existía). Un detalle que cambia, para bien: el registro comprobaba el correo con una expresión que no ignoraba mayúsculas del dominio ni espacios alrededor, aunque el envío ya los normalizaba y el servidor los admite; ahora usa `esCorreoInstitucional`, la misma comprobación que el panel. El texto de ningún error cambia con un dominio.
- **`components/sos/lineasDeRespaldo.ts` conserva su nombre y su `FALLBACK_NUMBERS`** (`SosPanel` y tres pruebas los importan) pero ya no escribe las líneas: las deriva de `INSTITUCION.lineasDeRespaldo`. La prueba del servidor que leía `FALLBACK_NUMBERS` como texto (`_respaldo_del_panel` en `test_lineas_de_crisis_en_el_prompt.py`) ahora lee `lineasDeRespaldo` de `constants/institucion.ts`: cambia **dónde** lee, no lo que compara; la decisión 68 queda intacta (`_LINEAS_DE_CRISIS_POR_DEFECTO`, `telefonos.py` y la regla de la guarda no cambian de contenido).
- **Ninguna pantalla cambia de texto.** Se capturó el HTML de 14 estados (portada, inicio de sesión, registro, recuperación, rechazo del consentimiento, inicio con retrato, sin retrato y conectando, check-in, detalle, chat con mensajes y vacío, lateral y cabecera de la conversación) con una prueba temporal, antes y después: idéntico byte a byte, salvo el saludo del inicio, que se elige al azar. La prueba temporal no se conserva. Lo que se conserva es `institucion-en-las-pantallas.test.tsx`, que sustituye la institución por un instituto y monta esas pantallas (la versión del cliente de `TestUnaInstitucionDistinta`).
- **Sin cambios de `data-testid` ni de `alt`**: el texto alternativo del escudo sigue siendo «Escudo Universidad Manuela Beltrán» (lo fija `entrada-con-mabel.test.tsx`). Las e2e no buscan nada que haya cambiado de nombre; no se corrieron ni se tocó ninguna (las corre el orquestador al integrar).
- **No se usó el skill `frontend-design`**: no cambia nada visible.
