# Cómo adaptar la plataforma a otra universidad

> **Para**: quien quiera poner Mabel al servicio de otra universidad (u otro instituto o corporación): el equipo de otra institución, o la UMB el día que cambie algo propio.
> **De dónde sale**: el cambio `institucion-en-un-sitio` (2026-10-18), adicional 1 del PO: «una plataforma de salud ... de (por el momento) la Universidad Manuela Beltrán, pero que sea fácilmente adaptable y ajustable a cualquier universidad en el futuro». Diseño y decisiones en `openspec/changes/archive/2026-11-02-institucion-en-un-sitio/design.md`.
> **En corto**: todo lo propio de la institución vive en **dos archivos** (uno por lado), más las **dos imágenes del escudo** y **una advertencia sobre el prompt fijo de Mabel v1**. Una prueba falla si el nombre de la universidad vuelve a escribirse en cualquier otro sitio, así que lo que esta guía no menciona no hay que tocarlo. La institución **no se configura desde el panel**: es parte del despliegue, como las fichas de los motores (`docs/COMO_CONECTAR_OTRO_MODELO.md`).

---

## 1. Los dos archivos

| Lado | Archivo | Lo lee |
|---|---|---|
| Servidor | `backend/app/core/institucion.py` | los dos prompts de Mabel, la frase de identidad, el sufijo del modo voz, los correos, los patrones de detección que nombran la sigla, el dominio de correo por defecto y las líneas de respaldo del chat |
| Cliente | `frontend/src/constants/institucion.ts` | el panel de administración, `index.html`, el manifiesto de la PWA, las gráficas y todas las pantallas del estudiante: la portada, el inicio de sesión, el registro y la recuperación, el rechazo del consentimiento, el inicio, el chat, el check-in, el detalle de una conversación, el lateral, el panel de ayuda (SOS) y el escudo |

Tienen la misma forma. Los campos del servidor están en `snake_case` y los del cliente en `camelCase`:

| Campo | Qué es | Ejemplo (hoy) |
|---|---|---|
| `nombre_corto` / `nombreCorto` | La sigla | `UMB` |
| `nombre_corto_hablado` | Cómo se lee la sigla en voz alta. **Solo servidor**: el sufijo del modo voz le pide al modelo que la escriba en letras, para que la voz del navegador no la lea como una palabra | `u eme b` |
| `nombre_largo` / `nombreLargo` | El nombre entero | `Universidad Manuela Beltrán` |
| `articulo` | El que les corresponde a los dos nombres: `la` o `el`. Con él, ningún texto tiene que saber gramática: «de la UMB», «del ITM» (nunca «de el ITM») | `la` |
| `oficina_de_bienestar` / `oficinaDeBienestar` | El servicio al que Mabel deriva cuando hace falta apoyo psicológico. Va en los prompts detrás de «de» (`el apoyo psicológico de Bienestar UMB`): escríbelo como un nombre propio | `Bienestar UMB` |
| `dominios_de_correo` / `dominiosDeCorreo` | Dominios de correo que pueden registrarse como estudiantes, en minúsculas y sin arroba. Es el **valor por defecto** de `INSTITUTIONAL_EMAIL_DOMAINS` (D-24); si el despliegue define la variable, manda ella y el cliente la aprende de la API (§3) | `academia.umb.edu.co` |
| `color_de_marca` / `colorDeMarca` | El tono de marca, `#rrggbb` en **minúsculas**: el rojo del escudo (§4) | `#a51916` |
| `lineas_de_respaldo` / `lineasDeRespaldo` | Las líneas de crisis que se enseñan y se nombran cuando la configuración del panel está vacía. Son **nacionales**, no de la universidad (§5) | 106, 123 y 155 |
| `escudo` (solo cliente) | Las rutas de las dos imágenes del escudo, desde `public/`: la de color y la blanca (para fondos de marca) | `/brand/umb-shield.png` y `/brand/umb-shield-white.png` |
| `pieDeLaPortada` (solo cliente) | La línea de créditos de la portada: nombra el programa, la ciudad y el año de la tesis. No se compone de los nombres | `Proyecto de tesis - Ingeniería de Software, UMB, Bogotá, 2026.` |

**Una declaración mala impide arrancar al servidor**, y el mensaje nombra el campo defectuoso (`Institucion.__post_init__`): un nombre vacío, un artículo que no es `el` ni `la`, un dominio con arroba, mayúsculas o espacios (o repetido), un color que no es `#rrggbb` en minúsculas, o una línea de respaldo sin nombre o con un número que no se puede marcar (tres dígitos, o de siete a doce).

---

## 2. Pasos, en orden

1. **Edita `backend/app/core/institucion.py`** con los valores de la nueva institución.
2. **Edita `frontend/src/constants/institucion.ts`** con los mismos valores (más el escudo y los créditos de la portada). `frontend/src/constants/__pruebas__/institucion.test.ts` lee el archivo del servidor y falla, nombrando el campo, si los dos divergen.
3. **Cambia las dos imágenes del escudo** en `frontend/public/brand/` (o apunta `escudo` a otras). Los archivos de hoy se llaman `umb-shield.png` y `umb-shield-white.png`; no hace falta renombrarlos, pero si lo haces, cambia `escudo` en el cliente. El componente que los pinta, `frontend/src/components/ui/EscudoDeLaInstitucion.tsx`, no escribe ninguna ruta ni nombre: lee `escudo` y dice «Escudo <nombre largo>» de texto alternativo. Cambia también los iconos de la PWA que llevan el escudo (`frontend/public/icons/`: `icon-192.png`, `icon-512.png`, `icon-maskable-192.png`, `icon-maskable-512.png` y `apple-touch-icon.png`): el manifiesto los cita por su ruta.
4. **Rehaz la escala de color si cambió el tono** (§4).
5. **Resuelve el prompt fijo de Mabel v1** (§6). Si no, el servidor no pasa sus pruebas, a propósito.
6. **Revisa lo que no se parametriza** (§7) y lo que cambia por despliegue (§8).
7. **Corre las pruebas**: `pytest` (en `backend/`) y `npx vitest run` (en `frontend/`). Tres archivos de datos de prueba nombran la institución a propósito y se **regeneran**, no se esquivan, una vez decidido lo del prompt (§6): `backend/tests/datos/prompt_fijo_mabel_v1.txt`, `prompt_generico.txt` y `textos_de_hoy.json` (la frase de identidad, el sufijo del modo voz y los correos de la institución de hoy). Se reescriben con `python -m scripts.regenerar_textos_de_la_institucion`, desde `backend/`.

No hay que buscar la sigla por el código: `backend/tests/test_institucion_en_un_sitio.py` recorre `backend/app`, `frontend/src`, `frontend/index.html`, `frontend/vite.config.js` y `frontend/vite/` y falla, con el archivo y la línea, si «UMB» (como palabra, o dentro de un identificador), «Manuela» o «Beltrán» aparecen fuera de los dos archivos (los comentarios y los docstrings no cuentan: no los lee nadie que use la aplicación). Las pruebas y sus datos están exentos: una prueba de correo tiene que escribir un correo de la universidad. **No hay más excepciones**: la lista de archivos pendientes (`PENDIENTES_DE_LA_FASE_2` de `backend/tests/vigilante_de_la_institucion.py`) quedó vacía el 2026-11-02, cuando las pantallas del estudiante pasaron al archivo, y `test_no_quedan_excepciones_en_el_cliente` exige que siga así.

Que los usos *lean* el archivo (y no solo que no escriban la universidad) lo prueban dos pruebas que sustituyen la institución por otra: `backend/tests/test_la_institucion_del_servidor.py` (`TestUnaInstitucionDistinta`) para el servidor, y `frontend/src/constants/__pruebas__/institucion-en-las-pantallas.test.tsx` para el cliente, que monta cada pantalla del estudiante con un instituto (artículo «el», otra sigla, dos dominios, otro escudo y otras líneas) y falla si alguna dice todavía la universidad de hoy. Si añades una pantalla que nombre a la institución, añádela a esa prueba.

---

## 3. Los dominios de correo llegan al cliente por la API

`INSTITUTIONAL_EMAIL_DOMAINS` existe para cambiar **por despliegue** (D-24), sin tocar el código: una variable de entorno con los dominios separados por comas. Un archivo fijo en el cliente rechazaría en pantalla un correo que el servidor acepta. Por eso el cliente los pide: `GET /api/v1/system-config/institution` responde `{"email_domains": [...]}` sin sesión (la pantalla de registro lo necesita antes de entrar), sin tocar la base de datos, con lo que `Settings` acepta de verdad, venga del archivo o de la variable.

`frontend/src/stores/institucionStore.ts` parte de los dominios del archivo del cliente, los pide una sola vez y, si la petición falla (o responde algo que no es una lista de textos), se queda con los suyos, sin mensaje. Lo usa `frontend/src/hooks/useCorreoInstitucional.ts`, con las funciones de `frontend/src/utils/correoInstitucional.ts` (comparan el dominio entero, no por sufijo: `ana@academia.umb.edu.co.evil.com` no es institucional). Lo usan el diálogo «Cambiar correo» del panel y las cuatro pantallas de entrada del estudiante: el registro (valida y nombra los dominios), el inicio de sesión y la recuperación (el ejemplo del campo, `tu.nombre@<primer dominio>`) y la portada (el primer paso). Desde el 2026-11-02 el cliente no escribe ningún dominio: la constante que tenía para el registro se retiró. Un detalle que cambió con ello: el registro comprueba el correo como lo normaliza el envío y el servidor (sin mayúsculas ni espacios alrededor), así que `Ana@Academia.UMB.edu.co ` ya no se rechaza en pantalla.

Un despliegue con un segundo dominio solo necesita la variable: `INSTITUTIONAL_EMAIL_DOMAINS=academia.umb.edu.co,otra.edu.co`.

---

## 4. El color: la marca es de la institución, la escala es del producto

El tono (`color_de_marca`) es el rojo del escudo y lo leen sitios que no pueden leer una variable CSS: `<meta name="theme-color">`, el manifiesto de la PWA, la plantilla de los correos (los clientes de correo no entienden `var()`) y las gráficas del panel (Recharts pide valores literales). Esos cuatro lo toman del archivo.

La escala `--mabel-50` … `--mabel-900` de `frontend/src/index.css` y los tokens `--color-primary` y `--color-accent` son del **producto**: las pruebas de contraste (`tokens-de-color.test.ts`) se miden sobre ellos, y derivar una escala entera de un tono no es automático (el contraste de cada paso hay que medirlo). Por eso el CSS no se genera: se **ata**. `institucion.test.ts` falla si `--mabel-600`, `--color-primary` o `--color-accent` no valen `colorDeMarca`, y su mensaje dice qué línea del CSS tocar.

Para cambiar el tono:

1. Cambia `color_de_marca` y `colorDeMarca`.
2. En `index.css`, cambia `--mabel-600`, `--color-primary` y `--color-accent` al tono nuevo y rehaz el resto de la escala `--mabel-*` alrededor de él (el sistema de diseño usa `--mabel-600` para los botones primarios, las burbujas del estudiante y el anillo de foco).
3. Corre `npx vitest run src/test`: el contraste de cada texto sobre su fondo tiene que seguir en 4,5:1 o más.
4. Mira la aplicación: el anillo de foco, el halo de Mabel cuando habla y el botón SOS (`--danger-*`, que **no** es de la marca).

---

## 5. Lo que es de Colombia y no de la universidad

Estas cosas **no están en los archivos de la institución, a propósito**: valen para cualquier universidad colombiana y adaptarlas a otro país es un trabajo aparte.

| Qué | Dónde | Por qué se queda |
|---|---|---|
| Las leyes que cita el consentimiento: Ley 1581/2012, Decreto 1377/2013, Ley 1616/2013 y Resolución 8430/1993 | El texto del consentimiento es **contenido de la base** (`consent_versions`), no código: se publica desde Configuración (`docs/CONSENTIMIENTO_v3.2.md`). También las citan las pantallas de Ajustes que atienden los derechos ARCO (`frontend/src/components/settings/`) y `docs/DATA_RETENTION_POLICY.md` | Son la ley colombiana de datos, salud mental e investigación. Otro país necesita otras |
| Las líneas nacionales 106, 123 y 155 | El prompt fijo de Mabel v1, `lineas_de_respaldo` y el respaldo del panel SOS (`lineasDeRespaldo` en `frontend/src/constants/institucion.ts`, que `frontend/src/components/sos/lineasDeRespaldo.ts` entrega al panel) | Son números del Estado colombiano, no de la universidad. Las configuradas desde el panel mandan; estas son el respaldo |
| El español de Colombia: `es-CO` en la voz del navegador (reconocimiento y síntesis), en el manifiesto de la PWA y en el formato de fechas y números; «español colombiano» en los prompts | `frontend/src/hooks/useSpeechRecognition.ts`, `frontend/vite.config.js`, `frontend/src/utils/` y `backend/app/services/llm/prompts.py` | Es el idioma del producto |
| La zona horaria de Bogotá y el prefijo 601 de los teléfonos fijos | `backend/app/core/fechas.py` (el día de un evento se corta en Bogotá) y `backend/app/services/telefonos.py` (la guarda de números lee un fijo de Bogotá) | Son de la ciudad, no de la universidad |

La línea de la propia universidad (la de Bienestar) **no está** en el archivo: no tiene un número que el código pueda saber. La carga el administrador desde el panel (Configuración → Líneas de crisis). Para producción, `backend/scripts/lineas_de_crisis_de_produccion.sql`.

---

## 6. El prompt fijo de Mabel v1 y la institución

El fine-tune se entrenó con un texto exacto, que nombra a la UMB una vez («estudiantes universitarios colombianos de la UMB») y a su oficina una vez («Bienestar UMB»). El prompt se compone ahora con `INSTITUCION`, y con la institución de hoy sale **idéntico, byte a byte** (decisión 38 del PO: se construye sobre Mabel v1 y su prompt no se toca). `backend/tests/datos/prompt_fijo_mabel_v1.txt` guarda ese texto, y `backend/tests/test_la_institucion_del_servidor.py` lo compara.

**Si cambias la institución, el modelo recibirá un prompt con el que no se entrenó.** La prueba cae a propósito y su mensaje dice qué hacer: nadie cambia sin querer lo que recibe un modelo entrenado. Elige:

- **Reentrénalo** con el prompt nuevo (`docs/MODEL_TRAINING.md`) y regenera `backend/tests/datos/prompt_fijo_mabel_v1.txt` con el texto que sale (`python -m scripts.regenerar_textos_de_la_institucion`, desde `backend/`); o
- **declara otra ficha** de motor con su propio prompt (`docs/COMO_CONECTAR_OTRO_MODELO.md`), medido con el banco de prompts, y deja la de Mabel v1 como está.

El prompt genérico (el de Gemini) se compone igual, y `backend/tests/datos/prompt_generico.txt` fija su texto por la misma razón: lo que se mide con el banco es lo que se despliega. Si cambias la institución, regenéralo.

Otros textos cambian con la institución y también tienen su copia de hoy en `backend/tests/datos/textos_de_hoy.json`: la frase de identidad (`FRASE_DE_IDENTIDAD`), el sufijo del modo voz y los siete correos. El mismo guion los reescribe (`backend/tests/datos/textos_de_la_institucion.py` es la lista de lo que se captura).

---

## 7. Lo que no se parametriza

- **La palabra «universidad» en minúscula** («escribe a la universidad cuanto antes», en los correos de cambio de correo). Vale para cualquier universidad; para un instituto o una corporación habría que cambiarla en `backend/app/services/email_templates.py`.
- **Bogotá y «Ingeniería de Software»** solo aparecen en los créditos de la portada, que son un texto propio de la institución y por eso van enteros en `pieDeLaPortada`.
- **El género más allá del artículo y el plural.** `articulo` es `el` o `la`; no hay más.
- **Lo que la detección lee del nombre de la oficina.** `oficina_de_bienestar` cambia los textos, pero la guarda de números (`telefonos.py`) y la exención de las preguntas informativas (`derivacion.py`) siguen buscando la palabra «bienestar». Si la oficina se llama de otra forma («Consejería Estudiantil»), hay que añadirla en esos dos sitios y en sus corpus de prueba, o «Consejería Estudiantil: 167» no se leerá como un teléfono presentado.
- **Los comentarios del código.** Algunos dicen «UMB» («el rojo UMB», «Bienestar UMB: 167»). No llegan a ninguna pantalla ni deciden nada, y la prueba que vigila no los cuenta.
- **La documentación** (`docs/`, `CLAUDE.md`, la tesis) habla de la UMB porque es la institución de este proyecto.
- **El dominio público** (`soymabel.com`) y el remitente de los correos (`EMAIL_FROM`): son del producto y se cambian por variables de entorno (`docs/DEPLOY_RUNBOOK.md` §3.4).

---

## 8. Lo que cambia por despliegue

Variables de entorno, sin tocar el código:

| Variable | Qué cambia |
|---|---|
| `INSTITUTIONAL_EMAIL_DOMAINS` | Los dominios de correo que pueden registrarse (§3) |
| `CANONICAL_HOST`, `REDIRECT_HOSTS`, `CORS_ORIGINS` | El dominio público |
| `EMAIL_FROM`, `EMAIL_REPLY_TO`, `RESEND_API_KEY` | El remitente de los correos (el dominio tiene que estar verificado en Resend) |
| `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` | El modelo (`docs/COMO_CONECTAR_OTRO_MODELO.md`) |

Y desde el panel, ya con la aplicación en marcha: las líneas de crisis (incluida la de Bienestar), las palabras clave de seguridad y el consentimiento vigente.

---

## 9. Lista de comprobación

- [ ] `backend/app/core/institucion.py` y `frontend/src/constants/institucion.ts` con los mismos valores.
- [ ] Las dos imágenes del escudo y los iconos de la PWA cambiados.
- [ ] Si cambió el tono: `--mabel-*`, `--color-primary` y `--color-accent` rehechos, y el contraste medido.
- [ ] Decidido qué se hace con el prompt fijo de Mabel v1 (reentrenar o declarar otra ficha) y regenerados los datos de prueba (`prompt_fijo_mabel_v1.txt`, `prompt_generico.txt`, `textos_de_hoy.json`).
- [ ] `INSTITUTIONAL_EMAIL_DOMAINS` en el despliegue, y el dominio del remitente verificado.
- [ ] Líneas de crisis de la institución cargadas desde el panel.
- [ ] Consentimiento revisado por quien responda legalmente por la institución y publicado desde Configuración.
- [ ] `pytest`, `npx vitest run`, `npx tsc --noEmit`, `npm run build` y `python3 scripts/verify_docs.py` en verde.
