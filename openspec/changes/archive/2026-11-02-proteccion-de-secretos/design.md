## Context

Verificado el 2026-10-18 sobre `618a71d` (`release/testing`), con git, Python 3.14 en local y 3.11 en el CI.

**Qué encontró la revisión** (informe del agente H-secretos, 2026-10-17, fuera del repositorio): ninguna clave de servicio ni `.env` en el historial; sí tres restos en el árbol (H1, H5, H9) y cuatro huecos en las protecciones (`.gitignore`, `.dockerignore`, gancho, CI). Lo importante que queda queda fuera del repositorio y es del PO: la copia filtrada del `.env` del `.rar` (H0) y la clave de Google.

**Lo que había** (`.gitignore`, `.dockerignore`, `scripts/install_pre_commit_hook.sh`, `.github/workflows/ci.yml`, `docker-compose.yml`):
- `.gitignore`: `.env`, `.env.local`, `.env.*.local`.
- `.dockerignore`: lista de permitidos de `backend/scripts/` y los archivos que la imagen no necesita. Nada sobre `.env*` ni claves.
- Gancho: se escribe en `$REPO_ROOT/.git/hooks/pre-commit`, que en un worktree no existe como directorio, y solo ejecuta `verify_docs.py --staged --report-only` si hay documentos preparados.
- CI: cuatro jobs (`backend`, `postgres`, `frontend`, `documentacion`). Ninguno mira secretos.
- Compose: `ports: "5433:5432"`.

**Medido hoy**, con el guion de este cambio sobre el árbol de HEAD: 1077 archivos rastreados, 14 PNG saltados, 2 hallazgos (H1 en dos archivos) en 2 s. Sobre el árbol limpio, 0.

## Decisiones

**D1 · Un guion propio y no una herramienta de terceros.** `scripts/buscar_secretos.py`, de unas 440 líneas, solo con la biblioteca estándar.
- *Alternativas descartadas.*
  - **gitleaks**: es un binario Go; en el CI habría que descargarlo o usar una acción, y la acción oficial pide licencia para organizaciones. Descargarlo de una URL en cada corrida es, justo, el tipo de dependencia que `fijar-dependencias` quitó.
  - **trufflehog**: verifica las claves contra el servicio que las emitió, es decir, contra la red; el proyecto no manda una clave candidata a un tercero para saber si es real.
  - **detect-secrets / el marco `pre-commit`**: dependencias de Python nuevas, que habría que fijar con hashes en `requirements-dev.lock` y regenerar los dos bloqueos (`docs/LOCAL_DEV_SETUP.md` §4.1.bis), y un `.pre-commit-config.yaml` que cada clon instala igual que hoy instala el gancho.
- *Por qué el guion.* No instala nada, corre igual en el gancho y en el CI, y sus formatos y sus excepciones se ajustan a este árbol (0 falsos positivos medidos). Su coste es que los formatos los mantiene este proyecto; D3 dice cuáles y por qué solo esos.

**D2 · El CI mira el árbol de HEAD, y el gancho mira el índice.** `--arbol` y `--preparado`.
- *Alternativa descartada.* Mirar solo lo nuevo en el push (`git diff $before..$sha`, o `--since`). Un push de una rama nueva no trae `before`: GitHub lo pasa como `000…0`, y el rango no se puede delimitar. Una fuerza-push o un rebase tiene el mismo problema. Un rango que no se puede delimitar es una comprobación que a veces no se hace.
- *Por qué el árbol.* Siempre se puede. Cuesta 2 s, porque el guion lee todo con un solo `git cat-file --batch` (hasta la revisión del 2026-11-01, con `git archive HEAD`, que respeta `export-ignore`).
- *La contrapartida*, dicha: un secreto que entró y se quitó antes del push no se ve en el árbol. Lo cubre el gancho para lo que se prepara (D7) y la revisión del 2026-10-17 para el historial anterior. El historial no se reescribe (decisión del PO), así que tampoco se escanea en cada corrida.
- *Por qué `--preparado` lee el índice (`git show :ruta`) y no el disco.* Lo que `git commit` guarda es el índice: con `git add -p` o con ediciones posteriores, el disco es otro archivo. Un gancho que mira el disco avisa de lo que no se sube y calla lo que sí.

**D3 · Qué formatos, y por qué solo esos.** Los de §5.2.4 del informe más los que el informe buscó en el historial:
- *Proveedores*: `AIza…` (Google, 39), `sk-ant-…` (Anthropic), `sk-…` y `sk-proj-…` (OpenAI), `re_…` (Resend), `ak-…`/`as-…` (Modal), `ghp_…`/`gho_…`/`github_pat_…` (GitHub), `hf_…` (Hugging Face), `AKIA…`/`ASIA…` (AWS), `xox…` (Slack), `sk_live_…`/`rk_live_…` (Stripe), `SG.….…` (SendGrid), `figd_…` (Figma), `ntn_…` (Notion).
- *Estructura*: JWT (`eyJ….eyJ….…`) y la cabecera de una clave privada (`-----BEGIN … PRIVATE KEY-----`).
- *Contexto*: `esquema://usuario:clave@host` cuando la clave no es un marcador, y un hexadecimal de 32 a 128 caracteres asignado a algo que se llama `*SECRET*` o `*KEY*`.
- *Alternativas descartadas.*
  - **Entropía.** En la revisión solo dio 16 nombres de archivo; en un repositorio donde los hashes y los SHA abundan, el ruido le quitaría el crédito a una comprobación que bloquea.
  - **`*PASSWORD*=valor` genérico.** El árbol tiene decenas de contraseñas de prueba legítimas (`Estudiante2026`, `Admin123!`…): un patrón así bloquearía el CI por código correcto, y la respuesta natural sería ampliar la lista de permitidos hasta que no sirva.
  - **`Authorization: Bearer valor`.** La revisión no encontró ninguno, y el código tiene `Bearer ${token}` y `Bearer re_clave_de_prueba`: sin una forma de clave en el valor, no se distingue de un nombre de variable. Un JWT sí se reconoce por su estructura.
- *Cómo se evitan los falsos positivos de un formato sin estructura.* `re_` es un prefijo de Python: `re_compilar_…` es un identificador. Una clave de Resend es `re_` más una ristra alfanumérica **mezclada**, así que el formato exige mayúsculas, minúsculas y dígitos (`_mezclado`). Con el mismo criterio, `sk-` (OpenAI) y `ak-`/`as-` (Modal) exigen letras y dígitos, `hf_` exige mayúsculas y minúsculas, y todos llevan un `(?<![A-Za-z0-9_-])` delante para no casar con el final de otra palabra (`risk-…`, `task-…`, `ask-…`).
- *Un hexadecimal largo solo cuenta asignado a un `*SECRET*` o una `*KEY*`.* Suelto es un hash, un SHA o un UUID sin guiones: el runbook (§3.3) tiene el ejemplo de la salida de `openssl rand -hex 32` y no es un hallazgo. El patrón no exige el prefijo del nombre (`JWT_SECRET`, `EXPORT_PSEUDONYM_KEY`, `clave.secret`): busca `SECRET` o `KEY`, sigue el resto del nombre, `=` o `:`, y el valor.

**D4 · Una lista de permitidos exacta, con su porqué, y una prueba que la mantiene honesta.**
- Dos mapas, `VALORES_PERMITIDOS` (comparación exacta, sin distinguir mayúsculas) y `PREFIJOS_PERMITIDOS` (`change-me`, `your-`), cada entrada con el motivo escrito. Más los marcadores por forma: `<…>`, `${…}`, `$VAR`, `{…}` y `%s`.
- Las entradas son las que el PO nombró en el encargo (`solo-para-ci-no-es-un-secreto-real`, `change-me…`, `not-used`/`not_used`, `your-…`, `clave-falsa`, `sin-clave`, `x:x@`, los `<…>`) más lo que el árbol usa de verdad en una URL: `pass`, `password`, `clave`, `contraseña`, `nada` y `mabel_dev`. Una parte (`contraseña`, `not-used`, `clave-falsa`, `sin-clave`, `change-me`, `your-`) no está hoy en ninguna URL del árbol; el comentario del guion lo dice, y están porque son los marcadores que el proyecto usa en variables y que alguien pondría en una URL.
- **Aplica solo a las URL y a los hexadecimales.** Una clave de proveedor no tiene marcador posible: ningún prefijo permitido puede ser el comienzo de una `AIza…`. Una prueba fija que solo esos dos formatos consultan la lista, para que no se pueda esconder una clave real detrás de un prefijo permitido.
- **Qué impide que la lista crezca hasta no servir.** `test_la_lista_de_permitidos_esta_explicada_y_sin_comodines` falla si falta el porqué, si una entrada lleva un comodín (`*`, `?`, `[`…), si no va en minúsculas o si un prefijo tiene menos de 5 caracteres. `test_lo_que_se_parece_a_lo_permitido_no_pasa` falla si la comparación deja de ser exacta (`xx`, `passw0rd`, `claves`).
- *Alternativa descartada.* Un archivo de excepciones por línea o por hash, como el de `verify_docs`. Allí la excepción es una cita concreta de un documento que caduca sola. Aquí lo que se permite es un valor de marcador, que no pertenece a un archivo ni a una línea, y la caducidad no tiene de dónde colgar.

**D5 · La salida nunca imprime el valor ni la línea.** Archivo, línea, tipo y `enmascarar(valor)`: los primeros caracteres (`min(4, largo // 5)`) y la longitud.
- *Por qué `largo // 5` y no «los 4 primeros»*. Con «los 4 primeros», una contraseña de 4 dígitos se imprimiría entera; una de 12, un tercio. Con la quinta parte, la de 4 no enseña ninguno y una clave de Google (39) enseña `AIza`, que es el prefijo y no es secreto.
- *Ni la línea.* Imprimir la línea para «dar contexto» es imprimir el secreto. El aviso queda en la terminal y en el registro del CI, que se conserva y lo ven más personas que el archivo.
- Lo prueba `test_la_salida_no_imprime_el_valor_ni_la_linea`, con los 24 valores inventados de todos los formatos: ninguna secuencia de 5 caracteres del valor aparece en la salida.

**D6 · Binarios por extensión y por byte nulo.** Los PNG por extensión (la captura de H9 no tiene forma de clave; se arregla retirándola) y cualquier archivo con un byte nulo en los primeros 8 KiB. En HEAD son 14 archivos, todos PNG.

**D7 · El gancho bloquea también cuando no pudo comprobar.**
- El guion sale con 1 si encuentra algo, 2 si no pudo comprobar (no es un repositorio, no hay HEAD, `git` falla) y 0 si no. El gancho detiene el commit con cualquier valor distinto de 0: una comprobación que no se pudo hacer no es una comprobación hecha.
- *Excepción:* si no hay Python en el equipo, el gancho avisa y no bloquea (no hay con qué comprobar); el CI lo mira igual.
- *Corre siempre*, no solo con documentos preparados. Antes, el gancho salía en cuanto no había documentos; la comprobación de secretos va antes de esa salida.
- *Instalación.* `git rev-parse --git-path hooks/pre-commit` y no `$REPO_ROOT/.git/hooks`: en un worktree `.git` es un archivo y los ganchos viven en el directorio común. La prueba lo instala desde un worktree. El gancho **sigue sin versionarse**: cada clon lo instala (`bash scripts/install_pre_commit_hook.sh`), y el CI es la red para el que no lo haga.
- *Se conserva* la verificación de documentos, en modo informe: avisa y no bloquea (su salida 2 también). Una prueba comprueba que se llama con `--staged --report-only` y que su fallo no detiene el commit.

**D8 · Dónde va en el CI.** Un paso en el job `documentacion`, antes de instalar las dependencias.
- *Alternativa:* el job `backend`. Descartado: corre dos veces (3.11 y 3.14) y su `working-directory` es `backend`; el guion está en la raíz.
- *Alternativa:* un job nuevo `secretos`. Funcionaría, pero el encargo pidió un paso en el job que mejor encaje, y `documentacion` ya hace un checkout completo y tiene Python. Un job más es otro nombre que el PO tendría que marcar como requerido en la protección de la rama.
- *Antes de instalar* para no depender de `pip`: la comprobación de secretos no necesita nada instalado, y un fallo de red en `pip install` no tiene que dejarla sin correr.
- Aparte, `test_el_arbol_del_repositorio_no_tiene_secretos` corre el mismo `--arbol` dentro del job `backend` (dos pasadas más), de modo que el árbol limpio se vigila también en local.

**D9 · `.gitignore`: la lista del informe, con la negación de la plantilla.** `.env.*` ignoraría `.env.example`; la negación `!.env.example` la conserva. Dos pruebas: cada ruta de una lista (incluidas `.env.production`, `.env.staging`, `id_rsa`, `*.rar`, `.mabel/prod-readonly.env`, `.claude/settings.local.json`, `.claude/worktrees/…`) está ignorada, y `git ls-files -ci --exclude-standard` está vacío (ninguna regla deja fuera un archivo que ya se versiona). `.claude/settings.local.json` y `.claude/worktrees/` entran porque hoy solo las ignora el archivo global del PO y `.git/info/exclude`: no viajan con un clon.

**D10 · `.dockerignore`: lo mismo, con el comparador que ya existe.** `**/.env`, `**/.env.*`, `!**/.env.example`, `**/*.pem`, `**/*.key`. `test_despliegue.py` ya reproduce la semántica de Docker (`_excluido`: la última regla que casa gana, `*` no cruza `/`, `**` sí). Las pruebas nuevas la usan para 15 rutas a varias profundidades, para la plantilla (que no se pierde por error) y para los archivos que de verdad hay en el disco, de modo que el `.env` de quien construye la imagen en su máquina no se cuele.

**D11 · La compose publica en `127.0.0.1`.** `"127.0.0.1:5433:5432"`. La contraseña de esa base (`mabel_dev`) está en el repositorio y no se rota (H2, de desarrollo); lo que cambia es quién puede alcanzarla: la propia máquina. Una prueba lee el YAML y exige `127.0.0.1:` en cada puerto publicado.

**D12 · Los tres restos.**
- **H1**: `postgresql+asyncpg://<usuario>:<contraseña>@localhost:5432/mabel_ia` en los dos `spec.md`. El valor sigue en el historial (no se reescribe). El archivado se edita porque el árbol de HEAD es lo que el CI y la entrega miran.
- **H5**: `ADMIN_PASSWORD='<contraseña-fuerte>'` en `.env.example`. Un marcador entre ángulos no cumple la política (8 caracteres, mayúscula, número y especial en el mismo orden): quien lo copie sin cambiarlo no crea un administrador, `seed_admin.py` sale con 1 y dice por qué. `test_configuracion.py` lee la plantilla y sigue pasando; una prueba nueva exige que todo lo que se llama contraseña, clave, secreto o token en la plantilla vaya vacío o sea un marcador.
- **H9**: `git rm` de la captura. No se abrió ni se miró: tiene datos personales. `git grep` confirma que nada la cita. Una prueba exige que siga ausente. Seguirá en el historial.

**D13 · La entrega.** `docs/DEPLOY_RUNBOOK.md` gana la entrega con `git clone` o `git archive`, nunca copiando la carpeta, y por qué: una carpeta copiada trae lo ignorado (el `.env` con permisos 644, legible por todo el sistema; `.claude/settings.local.json`; `.claude/worktrees/`, que son copias del árbol; `backend/.venv`; y las piezas inalcanzables de `.git`), y un clon no trae nada de eso. Y el `.env` local con permisos 600, y `python3 scripts/buscar_secretos.py --arbol` antes de entregar. No es verificable con una prueba (es un procedimiento), y por eso no es un requisito: queda como tarea y como texto.

## Risks / Trade-offs

- **Un falso positivo bloquea código legítimo.** El guion bloquea el CI y el commit. Se mitiga con tres cosas: el árbol actual da 0 (hay una prueba que lo exige en cada corrida); los formatos de estructura débil (`re_`, `sk-`, `ak-`, `as-`, `hf_`) exigen que el valor parezca aleatorio; y el aviso dice qué hacer (un marcador, o una entrada en la lista de permitidos con su porqué). Si un día bloquea algo legítimo, el arreglo es una línea y una prueba, no desactivarlo.
- **Un falso negativo deja pasar un secreto.** Los formatos son los de los proveedores que el proyecto usa o podría usar; un secreto partido, codificado o con un formato que no está pasa. La revisión lo dice igual (§7). Es una segunda red, no una garantía: la primera sigue siendo no ponerlas en el repositorio (`.gitignore`, `.dockerignore`).
- **El gancho se puede saltar** (`git commit --no-verify`) y no se versiona. El CI mira el árbol entero con la misma comprobación, así que saltar el gancho mueve el aviso, no lo quita. Un clon sin el gancho instalado no es una brecha, pero avisa tarde.
- **El CI mira el árbol, no el historial.** Un secreto que entra y se quita en el mismo push no se ve en el árbol. Lo cubre el gancho en la máquina de quien lo escribe. No se rehace el historial ni se escanea entero en cada corrida (D2).
- **La lista de permitidos puede crecer.** Cada entrada necesita su porqué y no admite comodines (D4). Quien la amplíe tiene que decirlo en la revisión de código.
- **`git archive` respeta `export-ignore`, y por eso `--arbol` ya no lo usa** (revisión del 2026-11-01). Una marca en un `.gitattributes` bastaba para dar verde sin haber mirado el archivo. Ahora lee cada blob de HEAD con `git ls-tree` y `git cat-file --batch`, que no miran atributos; lo vigila `test_arbol_no_depende_de_los_atributos_de_exportacion`.
- **`ruff` y el CI de Python no cubren `scripts/` de la raíz** (el CI corre `ruff check app tests scripts` desde `backend`). El guion se mantiene limpio con la misma configuración, pero nada lo exige. Queda como está: mismo trato que `verify_docs.py`.
- **La captura (H9) y las contraseñas del historial siguen ahí.** Ese riesgo lo aceptó el PO al excluir la reescritura.

## Plan de validación

**Pruebas nuevas** (en `backend/tests/`):
- `test_buscar_secretos.py`: un positivo inventado por formato (24 valores en tres contextos cada uno: variable, código, prosa), 38 líneas negativas del árbol, la lista de permitidos (explicada, sin comodines, exacta), la salida (no imprime el valor ni la línea), los dos modos sobre repositorios temporales (índice y no disco, HEAD y no lo suelto, binarios, líneas contadas como un editor, nombres con tilde y espacios, fuera de un repositorio, sin commits) y `--arbol` sobre el repositorio, que da 0.
- `test_proteccion_de_secretos.py`: `.gitignore` (26 rutas ignoradas, 6 conservadas, ningún rastreado ignorado), la compose, la plantilla `.env.example`, la captura retirada y el gancho de punta a punta (bloquea un secreto preparado, deja pasar lo limpio, mira el índice, bloquea con las salidas 1, 2 y 3 del guion, sigue verificando documentos sin bloquear, se reinstala, se instala desde un worktree).
- Ampliadas: `test_despliegue.py` (el `.dockerignore`) y `test_integracion_continua.py` (el paso del CI).

**Mutaciones** (las del encargo y las de cada guarda nueva; `design.md` se actualiza con el resultado al correrlas):

| Id | Qué se rompe | Prueba que cae |
|---|---|---|
| MS1 a MS17 | Se quita el patrón de cada formato, uno a uno (`google`, `anthropic`, `openai`, `resend`, `modal`, `github`, `huggingface`, `aws`, `slack`, `stripe`, `sendgrid`, `figma`, `notion`, `jwt`, `clave-privada`, `url-con-clave`, `hexadecimal`) | `test_cada_formato_se_detecta[<formato>-…]` |
| MS18 | La lista de permitidos gana un prefijo vacío (un comodín) | `test_la_lista_de_permitidos_esta_explicada_y_sin_comodines` |
| MS19 | La comparación con la lista deja de ser exacta (subcadena) | `test_lo_que_se_parece_a_lo_permitido_no_pasa` |
| MS20 | Una clave de proveedor consulta la lista de permitidos | `test_la_lista_de_permitidos_solo_se_consulta_en_las_urls_y_los_hexadecimales` |
| MS21 | La salida imprime el valor | `test_la_salida_no_imprime_el_valor_ni_la_linea` |
| MS22 | `--preparado` lee el disco y no el índice | `test_preparado_lee_el_indice_y_no_el_disco` |
| MS23 | El guion sale siempre con 0 | `test_preparado_detecta_y_dice_donde` y otras |
| MS24, MS25 | No se saltan los PNG / los archivos con byte nulo | `test_arbol_salta_los_binarios_pero_no_el_texto` |
| MS26 | El gancho no bloquea (sale con 0) | `test_el_gancho_bloquea_un_secreto_preparado` |
| MS27 | El gancho busca en el árbol y no en lo preparado | `test_el_gancho_bloquea_un_secreto_preparado` |
| MS28 | El gancho no llama al guion | `test_el_gancho_bloquea_un_secreto_preparado` |
| MS29 | El gancho solo bloquea con la salida 1 | `test_el_gancho_bloquea_si_la_busqueda_no_sale_limpia` |
| MS30 a MS33 | Se quita `**/.env`, la negación de `.env.example`, `**/*.pem` o `**/*.key` del `.dockerignore` | `test_ningun_secreto_viaja_en_la_imagen`, `test_la_plantilla_de_entorno_no_se_excluye_por_error` |
| MS34 a MS38 | Se quita de `.gitignore` `.env.*`, la negación, `*.pem`, `.mabel/` y `prod-readonly.env`, o `.claude/…` | `test_gitignore_cubre_los_secretos[…]`, `test_gitignore_no_ignora_lo_que_se_versiona[…]` |
| MS39 | La compose publica en todas las interfaces | `test_la_base_de_desarrollo_solo_escucha_en_localhost` |
| MS40 a MS42 | El CI busca con `--preparado`; el paso lleva `continue-on-error`; el paso se sustituye por otro | `test_el_ci_busca_secretos_en_el_arbol` |
| MS43 | `.env.example` vuelve a una contraseña que cumple la política | `test_la_plantilla_solo_lleva_marcadores` |
| MS44 | Los marcadores por forma dejan de reconocerse | `test_una_url_solo_cuenta_si_la_clave_no_es_un_marcador` |
| MS45 | El hexadecimal pierde su frontera final | `test_un_hexadecimal_solo_cuenta_si_se_asigna_a_un_secret_o_a_una_key` |
| MS46 | `_mezclado` acepta cualquier valor | `test_un_identificador_no_se_confunde_con_una_clave_de_resend` |
| MS47 | Las líneas se cuentan con `splitlines()` | `test_las_lineas_se_cuentan_como_las_cuenta_un_editor` |
| MS48 | Un fallo de git sale con 0 | `test_fuera_de_un_repositorio_sale_con_2` |

**Medición:** `python3 scripts/buscar_secretos.py --arbol` sobre el árbol final, con el número de archivos y el tiempo. Se espera 0 hallazgos.

**Comprobación en producción:** ninguna. No se despliega código de la aplicación: solo cambian el `.dockerignore` (la imagen deja de poder llevar un `.env`) y el CI. Tras el paso a `master`, el PO ve el paso «Buscar secretos en el árbol» en verde en GitHub Actions.

## Resultados de la validación (2026-10-18)

**Mutaciones: las 48 caen** (MS1 a MS48), cada una en la prueba que el cuadro nombra y con el mensaje esperado, y las 48 restauran idénticas (`cmp`, que hace `mutar.py`). Cada mutación corrió la suite entera de pytest; las que rompen más de una prueba lo hacen porque el cambio toca una guarda que varias leen (por ejemplo, MS18 rompe 24: la lista de permitidos con un prefijo vacío deja pasar cualquier clave de una URL).

**Contra el repositorio de antes** (`7d150cc`, con el guion y las pruebas copiados): caen 23 de las 26 rutas de `.gitignore` (las otras 3 ya se ignoraban), las 15 rutas de la imagen, la compose, el paso del CI, el bloqueo del gancho y su instalación desde un worktree. Es la prueba de que estas protecciones no estaban.

**Medición:** `python3 scripts/buscar_secretos.py --arbol` sobre el árbol de este cambio: 1085 archivos rastreados en HEAD con el último commit, 0 hallazgos, 2 s. Sobre el árbol de `618a71d`, con el guion y sin la limpieza: 2 hallazgos, que eran H1.

**Suite completa:** 3947 pasan, 78 saltadas y 27 xfail (línea base al empezar, sin este cambio: 3721, 78 y 27); `ruff check --no-cache app tests scripts` sin avisos; `scripts/verify_docs.py` con 0 violaciones; `openspec validate proteccion-de-secretos --strict` válido.

**Desviaciones del plan**, dichas:
- Los commits van en este orden: OpenSpec, **limpieza de los tres restos** y después protecciones y comprobación. El encargo las pedía al revés, pero con ese orden el commit de las protecciones habría dejado en rojo `test_el_arbol_del_repositorio_no_tiene_secretos` (H1 seguía en HEAD). Así cada commit deja el árbol en 0 hallazgos.
- `scripts/buscar_secretos.py` y su archivo de pruebas se escribieron juntos y no la prueba primero (tarea 3.1); lo que prueba que las pruebas valen es la guarda invertida de arriba.
- La verificación de que la lista de permitidos no esconde una clave de proveedor es estructural (solo `url-con-clave` y `hexadecimal` la consultan): ningún prefijo permitido puede ser el comienzo de una clave de proveedor, así que no hay un caso de comportamiento que escribir.
