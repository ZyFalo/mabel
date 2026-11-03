## ADDED Requirements

### Requirement: Ningún archivo de la aplicación crece sin que se vea
El código de la aplicación SHALL respetar un trinquete de tamaño, medido en líneas como `wc -l`. Cuenta el código de `backend/app` (`.py`) y de `frontend/src` (`.ts` y `.tsx`), sin pruebas ni hojas de estilo.
- Cada suite (pytest para el backend y vitest para el frontend) SHALL guardar una tabla con los archivos de su lado que pasan de 600 líneas, cada uno con su techo y su motivo.
- Un archivo de la tabla NO SHALL superar su techo.
- Un archivo que no esté en la tabla NO SHALL pasar de 600 líneas.
- La entrada de un archivo que ya no exista, o que haya bajado de 600 líneas, SHALL retirarse de la tabla.
- Subir un techo SHALL hacerse en el mismo commit que hace crecer el archivo, con su motivo.
- Mientras `contratos-en-las-fronteras` (⑨) no termine, la tabla del cliente SHALL dejar fuera `frontend/src/stores/` y `frontend/src/api/`, que ese cambio reescribe.

#### Scenario: Un archivo supera su techo
- **GIVEN** un archivo de la tabla con un techo de N líneas
- **WHEN** crece hasta N + 1
- **THEN** falla la prueba de su suite, y el mensaje nombra el archivo, su tamaño y su techo
- **Verificado por**: `backend/tests/test_tamano_de_los_archivos.py::test_ningun_archivo_supera_su_techo` y `frontend/src/test/tamano-de-los-archivos.test.ts`, caso «ningún archivo supera su techo»

#### Scenario: Un archivo sin entrada pasa del umbral
- **GIVEN** un archivo que no está en la tabla
- **WHEN** llega a 601 líneas
- **THEN** la prueba falla nombrándolo
- **Verificado por**: `backend/tests/test_tamano_de_los_archivos.py::test_ningun_archivo_sin_techo_pasa_del_umbral` y `frontend/src/test/tamano-de-los-archivos.test.ts`, caso «ningún archivo sin techo pasa de 600 líneas»

#### Scenario: La tabla no guarda techos de más
- **GIVEN** un archivo de la tabla
- **WHEN** se borra o baja de 600 líneas
- **THEN** la prueba falla y pide retirar su entrada
- **Verificado por**: `backend/tests/test_tamano_de_los_archivos.py::test_la_tabla_no_guarda_techos_de_mas` y `frontend/src/test/tamano-de-los-archivos.test.ts`, caso «la tabla no guarda techos de más»

#### Scenario: Cada techo dice por qué
- **WHEN** una entrada de la tabla llega sin motivo
- **THEN** la prueba falla
- **Verificado por**: `backend/tests/test_tamano_de_los_archivos.py::test_cada_techo_dice_por_que` y `frontend/src/test/tamano-de-los-archivos.test.ts`, caso «cada techo dice por qué y no está por encima de lo que el archivo mide»

#### Scenario: Guarda invertida
- **WHEN** se añade una línea a un archivo con techo, se crea un archivo de 601 líneas sin entrada o se deja la entrada de un archivo que bajó del umbral
- **THEN** falla la prueba de ese caso en su suite
- **Verificado por**: mutaciones M1, M2 y M3 del diseño, en las dos suites

### Requirement: `pages/` solo contiene rutas
Todo archivo `.tsx` bajo `frontend/src/pages/`, sin contar `__pruebas__`, SHALL ser el componente de una ruta: `App.tsx` SHALL importarlo, de forma directa o con `lazy`, y usarlo en un `<Route>`.
- Ningún módulo fuera de `pages/`, salvo `App.tsx` y las pruebas, SHALL importar de `pages/`, ni siquiera un tipo.
- El diálogo de Ajustes no es una ruta, así que SHALL vivir en `components/settings/`.

#### Scenario: Cada página es una ruta
- **WHEN** se recorren los `.tsx` de `pages/`
- **THEN** cada uno está importado en `App.tsx` y se usa en un `<Route>`
- **Verificado por**: `frontend/src/test/paginas-son-rutas.test.ts`, caso «cada archivo de pages/ es una ruta de App.tsx»

#### Scenario: Nada importa de una página
- **WHEN** se recorren los módulos fuera de `pages/`, salvo `App.tsx` y las pruebas
- **THEN** ninguno importa de `pages/`
- **Verificado por**: `frontend/src/test/paginas-son-rutas.test.ts`, caso «nada fuera de pages/ y App.tsx importa de pages/»

#### Scenario: Ajustes vive fuera de pages
- **WHEN** `StudentLayout` monta el diálogo de Ajustes y los componentes del estudiante tipan la pestaña con `TabId`
- **THEN** el diálogo se importa de `components/settings/Settings.tsx` y `TabId` de `types/studentOutlet.ts`
- **Verificado por**: los dos casos anteriores, y `frontend/src/pages/__pruebas__/vistas-de-sesion.test.tsx`, que monta Ajustes desde su ruta nueva

#### Scenario: Guarda invertida
- **WHEN** un componente vuelve a importar un tipo de `pages/`, o queda en `pages/` un `.tsx` que no es ruta
- **THEN** falla el caso correspondiente nombrando el archivo
- **Verificado por**: mutaciones M4 y M5 del diseño. Antes de mover `Settings`, la prueba ya falla con `pages/Settings.tsx` y sus cuatro importadores (tarea 3.1).

### Requirement: El servidor declara una sola vez qué cuentas son de personal
Las cuentas de personal (`admin` y `clinical_reviewer`) SHALL declararse una sola vez en el servidor, como `RolDelPersonal` y `ROLES_DEL_PERSONAL` en `app/schemas/vocabularios.py`, junto a `Rol`.
- El middleware (`require_admin_or_reviewer` y la puerta del consentimiento), las acciones del servicio de usuarios y `scripts/token_de_prueba.py` SHALL importarlo, sin escribir su propia lista.
- El cliente lo repite en `STAFF_ROLES` (`frontend/src/constants/roles.ts`), y su prueba SHALL leerlo de su sitio en el servidor.

#### Scenario: Ninguna copia de la lista
- **WHEN** se recorre el código de `backend/app` y de `backend/scripts`
- **THEN** ninguna tupla, lista, conjunto o llamada, ninguna unión de conjuntos (`{"admin"} | {"clinical_reviewer"}`) y ningún `or`/`and` que los compare uno por uno (`role == "admin" or role == "clinical_reviewer"`) escribe a la vez `"admin"` y `"clinical_reviewer"` fuera de `vocabularios.py`; los CHECK de los modelos, que son la copia de la base, quedan fuera
- **Verificado por**: `backend/tests/test_vocabulario_de_roles.py::test_nadie_escribe_su_propia_lista_de_personal`

#### Scenario: La guarda de las rutas compartidas admite a todo el personal y a nadie más
- **WHEN** se le añade un rol a `require_admin_or_reviewer` (uno de `Rol` o uno que aún no existe), o se le quita uno, o `RolDelPersonal` gana un rol sin que se decida su acceso a la cola de crisis
- **THEN** falla la prueba, que mira los roles que la guarda lleva dentro y a quién deja pasar cuando se la llama, no dos constantes
- **Verificado por**: `backend/tests/test_vocabulario_de_roles.py::test_las_rutas_compartidas_nombran_a_todo_el_personal` (revisión de código, 2026-11-03); mutaciones H2a-H2d

#### Scenario: El cliente y el servidor dicen lo mismo
- **WHEN** corre la prueba de roles del cliente
- **THEN** compara `STAFF_ROLES` con `RolDelPersonal`, leído de `vocabularios.py`
- **Verificado por**: `frontend/src/constants/__pruebas__/roles.test.ts`, caso «coincide con el vocabulario del backend»

#### Scenario: Guarda invertida
- **WHEN** se quita `clinical_reviewer` de `RolDelPersonal`, o el middleware vuelve a escribir su lista
- **THEN** fallan la batería de protección de cuentas de personal y la prueba del cliente, o la prueba de las copias
- **Verificado por**: mutaciones M40 y M41 del diseño
