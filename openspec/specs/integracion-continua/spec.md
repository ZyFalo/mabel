# integracion-continua Specification

## Purpose
Qué comprueba el CI de GitHub Actions en cada push y en qué condiciones corre. Creada al archivar `red-de-pruebas-y-ci` (2026-09-26).
## Requirements
### Requirement: El job de backend corre desde una copia limpia
El job de backend del CI SHALL recolectar y ejecutar toda la suite de pytest partiendo de una copia del repositorio sin `.env`. Las variables que la aplicación exige para importarse (`DATABASE_URL`, `JWT_SECRET`) SHALL estar definidas a nivel de job, con valores ficticios que no son secretos, y no solo en un paso.

#### Scenario: Copia limpia sin .env
- **GIVEN** una copia del repositorio sin `backend/.env`
- **WHEN** se ejecutan los pasos del job `backend` con su entorno de job
- **THEN** pytest recolecta todos los archivos de prueba, sin ningún `ValidationError` de configuración, y sale con código 0 si las pruebas pasan
- **Verificado por**: reproducción del job en una copia limpia (tarea 2.2) y el job `backend` en verde en GitHub Actions, que confirma el PO

#### Scenario: Guarda invertida
- **GIVEN** que alguien devuelve las variables al paso «La aplicación arranca»
- **WHEN** corre el job en una copia limpia
- **THEN** la recolección falla con código 2, igual que hoy
- **Verificado por**: la misma reproducción con el `env:` movido de vuelta (tarea 2.3)

### Requirement: El lint del CI cubre todo el código Python mantenido y tiene techo en el frontend
El CI SHALL ejecutar `ruff check app tests scripts` en el backend. En el frontend SHALL ejecutar ESLint con `--max-warnings=20`, de modo que superar la línea base haga fallar el job. Es un techo y no un trinquete: quien arregle avisos MUST bajar el número en el mismo commit, para que el hueco no lo ocupe un aviso nuevo.

#### Scenario: Un aviso de ESLint más que la línea base
- **GIVEN** la línea base de 20 avisos de ESLint
- **WHEN** un cambio añade un aviso nuevo
- **THEN** el paso ESLint del job `frontend` falla
- **Verificado por**: ejecutar localmente `npx eslint . --max-warnings=20` con un aviso añadido a propósito (tarea 2.4)

#### Scenario: Un error de ruff en scripts/
- **GIVEN** un error de ruff introducido a propósito en `backend/scripts/`
- **WHEN** corre el paso de lint del backend
- **THEN** el paso falla
- **Verificado por**: `ruff check app tests scripts` local con el error a propósito (tarea 2.4)

### Requirement: La comprobación de secretos reconoce los formatos conocidos
`scripts/buscar_secretos.py`, solo con la biblioteca estándar, SHALL detectar en un archivo de texto: las claves de proveedor (Google `AIza…`, Anthropic `sk-ant-…`, OpenAI `sk-…`/`sk-proj-…`, Resend `re_…`, Modal `ak-…`/`as-…`, GitHub `ghp_…`/`github_pat_…`, Hugging Face `hf_…`, AWS `AKIA…`/`ASIA…`, Slack `xox…`, Stripe `sk_live_…`/`rk_live_…`, SendGrid `SG.….…`, Figma `figd_…`, Notion `ntn_…`), los JWT firmados, la cabecera de una clave privada, una URL con `usuario:clave@` cuya clave no sea un marcador y un valor hexadecimal de 32 a 128 caracteres asignado a algo que se llame `*SECRET*` o `*KEY*`. Un formato cuyo prefijo también es un identificador común (`re_`, `sk-`, `ak-`, `as-`, `hf_`) SHALL exigir además que el valor parezca aleatorio.

#### Scenario: Cada formato
- **GIVEN** un valor inventado con la forma de cada formato (24 valores, en una variable, en código y en prosa), armado en tiempo de ejecución para que el corpus no se encuentre a sí mismo
- **WHEN** se busca en su línea
- **THEN** se detecta, con el formato correcto
- **Verificado por**: `backend/tests/test_buscar_secretos.py::test_cada_formato_se_detecta` y `::test_todo_formato_tiene_su_positivo`

#### Scenario: Un hexadecimal solo cuenta con nombre de secreto
- **WHEN** un hexadecimal de 64 caracteres se asigna a `JWT_SECRET`, a `export_pseudonym_key` o a `clave.secret`
- **THEN** se detecta
- **WHEN** va suelto, en un comentario, asignado a `hash`, con 31 o con 130 caracteres, o pegado a letras que no son hexadecimales
- **THEN** no se detecta
- **Verificado por**: `backend/tests/test_buscar_secretos.py::test_un_hexadecimal_solo_cuenta_si_se_asigna_a_un_secret_o_a_una_key`

#### Scenario: Un identificador no es una clave
- **WHEN** la línea trae `re_` seguido de palabras con guiones bajos, o un lema con la forma `sk-…`, `ak-…`, `as-…` o `hf_…`
- **THEN** no se detecta
- **Verificado por**: `backend/tests/test_buscar_secretos.py::test_un_identificador_no_se_confunde_con_una_clave_de_resend` y `::test_los_negativos_del_arbol_no_se_detectan`

#### Scenario: Guarda invertida
- **WHEN** se quita el patrón de cualquiera de los 17 formatos, o `_mezclado` acepta cualquier valor
- **THEN** falla el caso de ese formato (o el del identificador), con el formato y la longitud del valor inventado
- **Verificado por**: mutaciones MS1 a MS17 y MS46 del diseño

### Requirement: La comprobación de secretos no da falsos positivos sobre el árbol y su lista de permitidos es exacta
Sobre el árbol del repositorio, `scripts/buscar_secretos.py --arbol` SHALL dar 0 hallazgos. La lista de permitidos SHALL ser explícita: cada valor y cada prefijo con su porqué escrito, sin comodines, comparados sin distinguir mayúsculas, con prefijos de al menos 5 caracteres. SHALL aplicarse solo a las URL y a los hexadecimales: ninguna clave de proveedor puede ser un marcador. Los marcadores por forma (`<…>`, `${…}`, `$VAR`, `{…}`, `%s`) SHALL tampoco ser un hallazgo.

#### Scenario: El árbol
- **WHEN** corre `--arbol` sobre HEAD del repositorio
- **THEN** sale con 0 y dice «sin hallazgos»
- **Verificado por**: `backend/tests/test_buscar_secretos.py::test_el_arbol_del_repositorio_no_tiene_secretos`

#### Scenario: Negativos del árbol
- **WHEN** se busca en 38 líneas tomadas del árbol (identificadores con forma de clave, variables con marcadores, URL de las pruebas, del CI y de la compose, un hexadecimal sin nombre de secreto)
- **THEN** ninguna se detecta
- **Verificado por**: `backend/tests/test_buscar_secretos.py::test_los_negativos_del_arbol_no_se_detectan`

#### Scenario: La lista, explicada y exacta
- **WHEN** se leen sus entradas
- **THEN** cada una tiene un porqué de al menos 20 caracteres, ninguna lleva un comodín y los prefijos tienen al menos 5 caracteres; cada entrada deja pasar su valor en una URL, y un valor que solo se le parece (`xx`, `passw0rd`, `claves`, `mabel_dev2`, `not-usedx`) se detecta
- **Verificado por**: `backend/tests/test_buscar_secretos.py::test_la_lista_de_permitidos_esta_explicada_y_sin_comodines`, `::test_lo_permitido_pasa_en_una_url` y `::test_lo_que_se_parece_a_lo_permitido_no_pasa`

#### Scenario: La lista no esconde una clave
- **WHEN** se consultan los formatos que admiten marcadores
- **THEN** son solo `url-con-clave` y `hexadecimal`
- **Verificado por**: `backend/tests/test_buscar_secretos.py::test_la_lista_de_permitidos_solo_se_consulta_en_las_urls_y_los_hexadecimales`

#### Scenario: Guarda invertida
- **WHEN** se añade a la lista un prefijo vacío, la comparación pasa a ser por subcadena, una clave de proveedor consulta la lista o los marcadores por forma dejan de reconocerse
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones MS18 a MS20 y MS44 del diseño

### Requirement: La comprobación de secretos nunca imprime lo que encuentra
Su salida SHALL ser, por hallazgo, el archivo, la línea y el tipo; del valor, su longitud y, como mucho, sus primeros caracteres: `min(4, longitud // 5)`. SHALL NOT imprimir el valor ni la línea donde estaba. Las líneas SHALL contarse solo por `\n`, como un editor.

#### Scenario: El valor no sale
- **GIVEN** un archivo por cada uno de los 24 valores inventados, con un texto de contexto reconocible
- **WHEN** corre `--arbol` y `--preparado`
- **THEN** cada hallazgo aparece con su archivo y su línea, ninguna secuencia de 5 caracteres de ningún valor aparece en la salida y el texto de contexto tampoco
- **Verificado por**: `backend/tests/test_buscar_secretos.py::test_la_salida_no_imprime_el_valor_ni_la_linea` y `::test_un_hallazgo_no_contiene_el_valor`

#### Scenario: El enmascarado
- **WHEN** se enmascara un valor de 39, 4, 10 o 0 caracteres
- **THEN** salen `AIza… 39 car.`, `… 4 car.`, `ab… 10 car.` y `… 0 car.`; nunca más de 4 caracteres ni más de la quinta parte
- **Verificado por**: `backend/tests/test_buscar_secretos.py::test_enmascarar_no_muestra_mas_de_la_quinta_parte`

#### Scenario: Las líneas
- **WHEN** el archivo trae `\r\n`, un avance de página y un separador de línea de Unicode antes del valor
- **THEN** el hallazgo dice la línea que cuenta un editor
- **Verificado por**: `backend/tests/test_buscar_secretos.py::test_las_lineas_se_cuentan_como_las_cuenta_un_editor`

#### Scenario: Guarda invertida
- **WHEN** la salida imprime el valor, o las líneas se cuentan con `splitlines()`
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones MS21 y MS47 del diseño

### Requirement: La comprobación de secretos mira el índice o el árbol, salta los binarios y dice cuándo no pudo comprobar
`--preparado` SHALL leer los archivos añadidos o modificados que hay en el índice, con su contenido del índice y no el del disco, y no los borrados. `--arbol` SHALL leer todos los archivos rastreados en HEAD, con su contenido en HEAD y no lo suelto ni lo preparado. SHALL saltar los binarios: por extensión (los PNG, entre otros) y por un byte nulo en los primeros 8 KiB. Sin uno de los dos modos, o con los dos, SHALL fallar al analizar los argumentos. Sale con 0 sin hallazgos, con 1 si hay alguno y con 2 si no pudo comprobar (fuera de un repositorio, sin commits, `git` que falla).

#### Scenario: El índice y no el disco
- **GIVEN** un archivo limpio en el índice y con un secreto en el disco, y otro al revés
- **WHEN** corre `--preparado`
- **THEN** avisa del que tiene el secreto en el índice y calla el del disco
- **Verificado por**: `backend/tests/test_buscar_secretos.py::test_preparado_lee_el_indice_y_no_el_disco`

#### Scenario: Solo lo preparado
- **GIVEN** un secreto que ya estaba en HEAD y que ahora se borra, y un archivo limpio preparado
- **WHEN** corre `--preparado`
- **THEN** sale con 0
- **Verificado por**: `backend/tests/test_buscar_secretos.py::test_preparado_no_mira_lo_que_no_se_prepara_ni_lo_borrado`

#### Scenario: HEAD y no lo suelto
- **GIVEN** un secreto en el índice sin confirmar y otro en un archivo sin rastrear
- **WHEN** corre `--arbol`
- **THEN** sale con 0; y con un secreto confirmado sale con 1 y dice archivo y línea
- **Verificado por**: `backend/tests/test_buscar_secretos.py::test_arbol_mira_head_y_no_lo_que_no_esta_en_head` y `::test_arbol_mira_todo_lo_rastreado_en_head`

#### Scenario: Binarios
- **GIVEN** un `.png` y un archivo con un byte nulo, ambos con texto con forma de clave, y un `.txt` con la misma
- **WHEN** corre `--arbol`
- **THEN** solo avisa del `.txt`
- **Verificado por**: `backend/tests/test_buscar_secretos.py::test_arbol_salta_los_binarios_pero_no_el_texto`

#### Scenario: No pudo comprobar
- **WHEN** se ejecuta fuera de un repositorio, o `--arbol` en uno sin commits
- **THEN** sale con 2 y dice «no se pudo comprobar»
- **WHEN** se ejecuta sin modo o con los dos
- **THEN** sale con 2 y dice qué modos hay
- **Verificado por**: `backend/tests/test_buscar_secretos.py::test_fuera_de_un_repositorio_sale_con_2`, `::test_el_arbol_de_un_repositorio_sin_commits_sale_con_2`, `::test_sin_un_modo_no_hace_nada_y_falla` y `::test_los_dos_modos_a_la_vez_son_un_error`

#### Scenario: Guarda invertida
- **WHEN** `--preparado` lee el disco, el guion sale siempre con 0, deja de saltar los PNG o los archivos con byte nulo, o un fallo de git sale con 0
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones MS22 a MS25 y MS48 del diseño

### Requirement: El CI falla si el árbol tiene un secreto
`.github/workflows/ci.yml` SHALL tener, en el job `documentacion`, un paso que corra `python scripts/buscar_secretos.py --arbol`, una sola vez, sin `continue-on-error` ni una salida que lo apague, y antes de instalar las dependencias para no depender de `pip`. SHALL mirar el árbol de HEAD y no el rango de commits del push, porque un push de una rama nueva no trae `before`.

#### Scenario: El paso
- **WHEN** se lee el job `documentacion`
- **THEN** tiene exactamente un paso con `scripts/buscar_secretos.py`, con `--arbol` y sin `--preparado`, sin `||`, `;`, `&&`, `--help` ni `true`, y sin `continue-on-error`
- **Verificado por**: `backend/tests/test_integracion_continua.py::test_el_ci_busca_secretos_en_el_arbol`

#### Scenario: Guarda invertida
- **WHEN** el paso cambia a `--preparado`, lleva `continue-on-error: true` o se sustituye por otra orden
- **THEN** falla la prueba, que dice qué encontró
- **Verificado por**: mutaciones MS40 a MS42 del diseño

### Requirement: El gancho de pre-commit bloquea los secretos preparados
`scripts/install_pre_commit_hook.sh` SHALL instalar un gancho que ejecute `scripts/buscar_secretos.py --preparado` siempre, toque o no documentos, y detenga el commit con cualquier salida distinta de 0 (un hallazgo, 1; no haber podido comprobar, 2). SHALL conservar la verificación de documentos en modo informe (`verify_docs.py --staged --report-only`), que avisa y no bloquea. SHALL instalarse en el directorio de ganchos que git indica, también desde un worktree. El aviso del gancho SHALL NOT imprimir el valor.

#### Scenario: Un secreto preparado
- **GIVEN** el gancho instalado y un archivo con un secreto preparado
- **WHEN** se hace `git commit`
- **THEN** el commit falla, el aviso dice «COMMIT BLOQUEADO», el archivo y la línea, no repite el valor, y no se crea ningún commit
- **Verificado por**: `backend/tests/test_proteccion_de_secretos.py::test_el_gancho_bloquea_un_secreto_preparado`

#### Scenario: Lo limpio pasa, y se mira lo que se va a confirmar
- **WHEN** se confirma un archivo sin secretos; o uno limpio en el índice con un secreto en el disco; o ese mismo con `git commit -a`
- **THEN** los dos primeros pasan y el tercero se bloquea
- **Verificado por**: `backend/tests/test_proteccion_de_secretos.py::test_el_gancho_deja_pasar_lo_limpio` y `::test_el_gancho_mira_lo_que_se_va_a_confirmar_y_no_el_disco`

#### Scenario: No pudo comprobar
- **GIVEN** el guion saliendo con 0, 1, 2 y 3
- **WHEN** se hace `git commit`
- **THEN** solo el 0 deja pasar
- **Verificado por**: `backend/tests/test_proteccion_de_secretos.py::test_el_gancho_bloquea_si_la_busqueda_no_sale_limpia`

#### Scenario: La verificación de documentos sigue como estaba
- **WHEN** el commit no toca documentos
- **THEN** no se llama a `verify_docs.py`
- **WHEN** toca `docs/*.md` y `verify_docs.py` sale con 1
- **THEN** se llamó con `--staged --report-only`, el commit pasa y el gancho avisa
- **Verificado por**: `backend/tests/test_proteccion_de_secretos.py::test_el_gancho_sigue_verificando_la_documentacion_sin_bloquear`

#### Scenario: Instalación
- **WHEN** se instala dos veces, y desde un worktree
- **THEN** no falla, el gancho queda ejecutable en el directorio común y bloquea también en el worktree
- **Verificado por**: `backend/tests/test_proteccion_de_secretos.py::test_el_gancho_se_reinstala_y_queda_ejecutable` y `::test_el_gancho_se_instala_desde_un_worktree`

#### Scenario: Guarda invertida
- **WHEN** el gancho sale con 0 tras un hallazgo, mira el árbol en vez de lo preparado, no llama al guion o solo bloquea con la salida 1
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones MS26 a MS29 del diseño

