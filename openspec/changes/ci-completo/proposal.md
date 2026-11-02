## Why

El CI no levanta ninguna base de datos. Las 12 migraciones solo se han comprobado a mano, y el cron de retención L2 (Ley 1581, art. 4) corre cada noche en producción sin ninguna prueba. Si el código que escribe los eventos cambiara el nombre de la clave `message_id`, el cron seguiría saliendo con 0 cada noche sin redactar nada. Medido hoy, ese fallo pasa en silencio; los errores de conexión y de SQL, en cambio, salen con 1.

Los 138 e2e son la única evidencia, medida en un navegador, de la accesibilidad del panel y del estudiante, y solo corren en esta máquina:
- Entran con una cuenta que el registro de hoy rechaza: dominio retirado y contraseña sin carácter especial.
- No hay siembra.
- El veredicto depende de los datos. Si la base no tiene reportes, filas de bitácora o eventos, cuatro pruebas se saltan sin medir nada; sin cuentas de personal, las del panel ni siquiera entran. `anillo-de-foco` pasa justo cuando hay tantas conversaciones que el tabulador nunca llega al campo del mensaje.
- Si fallan, tres archivos dejan la cuenta compartida en el estado contrario al que esperan las pruebas siguientes.

Y el verificador de la documentación es `continue-on-error`. Hoy da 50 violaciones, y 65 en el CI, que no instala PyYAML. De esas 50, 45 son falsos positivos. Entre los 5 verdaderos hay dos rutas que el archivado de ① a ⑦ rompió esta misma mañana sin que nada avisara.

Hallazgos:
- De `docs/AUDITORIA_CODIGO_2026-09-24.md` (§4, §5 y §10), con el detalle de la ronda 1 en `docs/AUDITORIA_CODIGO_2026-09-20.md` (§8): Q-3, Q-2, CAL2-04, Q-4, el verificador de documentación (`verify_docs`) y Q-6.
- Q-7 pasó a `seguridad-del-estudiante` y quedó resuelto allí.
- Se añade el compromiso que dejó `capacidad-bajo-carga` (decisión 9 de su diseño): convertir su medición del pool en prueba de integración «cuando llegue Q-3».

Horas, riesgo y validación en `docs/PLAN_DE_MITIGACION_2026-09-24.md` (§5 y §6); índice hallazgo → cambio en §10.

## Estado de los hallazgos (verificado el 2026-09-27 sobre `eb92db2`)

| Hallazgo | Estado | Dónde está hoy |
|---|---|---|
| **Q-3** · CI sin base de datos | Cambiado | El job `backend` (`.github/workflows/ci.yml:21-80`) no declara `services:`; su `DATABASE_URL` es ficticia (`:39-41`). Desde el 26 (`flujo-del-estudiante`) hay 3 pruebas marcadas `postgres` en `backend/tests/postgres/`, que en el CI se saltan (`conftest.py:28-50`). Medido hoy en una base desechable (PostgreSQL 18.1, SQLAlchemy 2.1.1, Alembic 1.20.0): las 12 migraciones aplican en 0,68 s, `alembic check` no da diferencias, la vuelta atrás completa y la reaplicación salen limpias, y las 3 pruebas `postgres` pasan sobre el esquema migrado |
| **Q-3** · ejemplo de la ronda 1 («la 014 solo está aplicada en local») | Sin comprobar | El `CMD` de la imagen aplica `alembic upgrade head` en cada despliegue (`Dockerfile:77`). No miré producción: este cambio no se conecta a ella |
| **Q-2** · cron L2 sin prueba | Vigente | `backend/scripts/redact_old_message_ids.py`, igual desde `8adbb54`; ninguna prueba lo ejecuta. Medido hoy: funciona (redacta 2 de 6 casos y la segunda pasada no toca nada). **Corrección a la auditoría**: ante un error de SQL o de conexión no calla, porque imprime el error y sale con 1 (`:115-117`). Lo silencioso es un `UPDATE` que no casa nada: con la clave renombrada en el escritor (`guardrails_service.py:148`), sale con 0 y no redacta |
| **CAL2-04** · e2e no reproducibles | Cambiado | Son 17 archivos con el dominio retirado, no 14. Los 17 declaran la cuenta `…@est.umb.edu.co` / `Estudiante2026`, que el registro rechaza por el dominio y porque la contraseña no tiene carácter especial (`backend/app/schemas/auth.py:51-55` y `:93-102`, comprobado). No hay siembra. Si faltan reportes, bitácora o eventos, se saltan 4 pruebas (`panel-estados.spec.ts:211`, `:225`, `:270`); sin cuentas de personal, las del panel no pueden entrar (`token_de_prueba.py:75`). `abrirFicha` abre la primera fila (`:28-35`). `anillo-de-foco` da 14 y 12 pasos fijos (`:50`, `:64`) |
| **CAL2-04** · `TESTING_STRATEGY.md:198` («los e2e no escriben en la base») | Obsoleto | Lo corrigió `limpieza-previa` (`6e89305`); hoy está en `:227` |
| **CAL2-04** · «cuatro fallos se debían solo al orden» | Sin comprobar | Hay que correr la suite. Lo probable: los casos de la ficha que suponen que la primera fila es de un estudiante (`panel-estados.spec.ts:150-174`) |
| **Q-4** · e2e fuera del CI | Vigente | Son 138 pruebas en 20 archivos (`npx playwright test --list`), no 121. No hay job e2e en `ci.yml`. Lo dicen `playwright.config.ts:12-15`, `docs/TESTING_STRATEGY.md:246`, `docs/DEPLOY_RUNBOOK.md:644` y `CLAUDE.md:209` |
| **verify_docs** | Cambiado | 50 violaciones con PyYAML y 65 sin él: así corre el CI (`ci.yml:123-137`), y cada agente suma un `yaml-skip` (`scripts/verify_docs.py:350-354`). Por tipo: 25 rutas relativas que existen, 6 ids de revisión de Alembic, 7 citas deliberadas de archivos retirados, 7 archivos planeados y **5 rutas muertas de verdad**: `CLAUDE.md:97` y `docs/BACKEND_SERVICES.md:649` (el archivado de hoy, `ef68825`), `docs/API_REFERENCE.md:1118` (`api/admin.ts`) y `docs/INTERFACES_MVP.md:332-335` (la página de empatía, retirada el 13). Sigue con `continue-on-error` (`ci.yml:136`) |
| **Q-6** · reversiones solo si la prueba pasa | Vigente | Cinco reversiones al final del cuerpo de la prueba, en tres archivos: `autoguardado.spec.ts:41`, `:100` y `:171`, `aviso-sobre-ajustes.spec.ts:92` y `objetivos-tactiles.spec.ts:135`. Los archivos no cambian desde `6998fe5` |
| **Q-7** · falso negativo fijado | Obsoleto | Pasó a `seguridad-del-estudiante` y quedó resuelto allí: `xfail` en `backend/tests/test_guardrails.py:529-533` |
| **③, decisión 9** · la medición del pool, a prueba de integración | Vigente | `backend/scripts/medir_pool_bajo_carga.py` sigue siendo manual. El requisito de `capacidad-del-backend` lo cita como verificación |

## What Changes

- **Q-3 · un job `postgres` en cada push.** Sobre PostgreSQL 18, la versión mayor de producción:
  - aplica las migraciones, comprueba que coinciden con los modelos, las revierte todas y las vuelve a aplicar;
  - después corre `pytest tests/postgres`, donde una prueba que se salta es un fallo.
- **Q-3 · lo que los dobles emulan y `alembic check` no ve.** Pruebas contra PostgreSQL de dos cosas:
  - al borrar un estudiante, la cascada y los `SET NULL` de los que dependen D-14 y la limpieza de la bitácora de R-1;
  - las dos restricciones CHECK de roles que ensanchó la migración 014.
- **Q-2 · el cron L2 contra PostgreSQL**, por su orden real (`python -m scripts.redact_old_message_ids`):
  - qué redacta y qué no, y que la segunda pasada no toca nada;
  - que el id del mensaje que escribe la detección real no queda en ninguna parte del `payload`, se llame como se llame la clave;
  - aparte, que un fallo sale con 1.
- **El compromiso de ③.** Una prueba corta y determinista en el job `postgres`: con el pool real, mientras cinco mensajes esperan al modelo, ninguna conexión queda en una transacción.
- **CAL2-04 · e2e reproducibles desde una base vacía:**
  - `backend/scripts/sembrar_e2e.py`, con guardas: solo contra una base local cuyo nombre diga que es desechable. Migra, recrea sus cuentas, borra lo que la suite deja y admite `--relleno` para validar;
  - una sola cuenta de pruebas, en `frontend/e2e/cuenta-de-pruebas.json`, que cumple la política vigente;
  - Playwright levanta la pila entera y prepara la base antes de la primera prueba;
  - ninguna prueba se salta por falta de datos, y ninguna elige una fila por su posición;
  - `anillo-de-foco` recorre el tabulador hasta el campo del mensaje.
- **Q-6 · las preferencias vuelven siempre.** Se leen en `beforeEach` y se devuelven en `afterEach`, pase o falle la prueba.
- **Q-4 · un job `e2e` a demanda.** Dentro de `ci.yml`, con `workflow_dispatch`, contra una base desechable sembrada y el modelo falso, sin ningún secreto. Un push no lo cancela.
- **El verificador de documentación bloquea:**
  - resuelve las rutas relativas por sufijo;
  - reconoce los ids de revisión de Alembic;
  - las citas deliberadas se declaran con su motivo en un archivo de excepciones que caducan solas;
  - sin PyYAML sale con un error del entorno;
  - se corrigen las 5 rutas muertas de verdad y se quita `continue-on-error`.
- **Pruebas estructurales del CI**, que leen `ci.yml`, para que nadie debilite estos jobs sin que algo falle.
- **Documentación en el mismo commit que su código.**

Ningún comportamiento del producto cambia: no se toca `backend/app/` ni `frontend/src/`. Si una prueba nueva destapa un defecto, se para y se decide con el PO.

## Capabilities

### New Capabilities
- `retencion-de-datos`: qué quita el cron L2 y cuándo, que su fallo no calla, y qué hace PostgreSQL al borrar una cuenta.
- `pruebas-de-extremo-a-extremo`: cómo se prepara la base de las e2e, con qué cuenta entran y qué hace que su veredicto no dependa de los datos ni de la prueba anterior.

### Modified Capabilities
- `integracion-continua`: se añaden requisitos. El job de PostgreSQL con las migraciones, las pruebas `postgres` que no pueden saltarse, el job e2e a demanda y el job de documentación bloqueante. Ningún requisito existente cambia.
- `capacidad-del-backend`: se añade un requisito, que la retención de conexiones se vigila contra PostgreSQL en cada push. Ningún requisito existente cambia.
- `privacidad-d29`: se añade un requisito, que la base solo admite los tres roles. Ningún requisito existente cambia.

## Impact

- `.github/workflows/ci.yml`: jobs `postgres` y `e2e`, `documentacion` bloqueante y el grupo de concurrencia.
- `backend/scripts/sembrar_e2e.py`, nuevo. Queda fuera de la imagen por la lista de permitidos del `.dockerignore`, sin tocarla.
- `backend/tests/postgres/conftest.py` y pruebas nuevas en `backend/tests/postgres/` y `backend/tests/`.
- `frontend/playwright.config.ts` y, en `frontend/e2e/`:
  - dos archivos nuevos, `cuenta-de-pruebas.json` y `preparar-la-base.ts`;
  - `apoyo.ts`;
  - los 17 archivos que declaran la cuenta vieja, entre ellos `panel-estados.spec.ts`, `anillo-de-foco.spec.ts` y los tres de Q-6.
- `scripts/verify_docs.py` y `scripts/verify_docs_excepciones.txt`, nuevo.
- Documentación:
  - `docs/TESTING_STRATEGY.md` (§4.4, §4.5, §5, §7.1 y §9), `docs/DATA_RETENTION_POLICY.md` §10 y `docs/DEPLOY_RUNBOOK.md` (pendiente 9);
  - `docs/LOCAL_DEV_SETUP.md`, `docs/DB_SCHEMA.md` §7, `docs/BACKEND_SERVICES.md` §7, `docs/README.md`, `README.md:28`, `docs/FASES_IMPLEMENTACION.md:269` y `CLAUDE.md`;
  - las 5 rutas muertas.
- Sin migraciones, sin cambios de API y sin ninguna escritura en producción.

## Ventana y orden

Ventana C. Este cambio es el primero de los ocho de arquitectura, porque es la red de los demás, igual que `red-de-pruebas-y-ci` lo fue de ② a ⑧:
- **Antes de** estos cuatro:
  - ⑩ `capas-y-transacciones`: sus pruebas de atomicidad (A-4) y del filtro de elegibilidad (A-2b) ganan una base real;
  - ⑭ `sesion-y-cabeceras`: SEG-07 trae una migración que el job `postgres` subirá, bajará y comparará, y SEG-09b toca el cron L2, que ya tendrá prueba;
  - ⑪ `archivos-grandes` y ⑬ `coherencia-del-panel`: validan con la suite e2e, y ⑬ toca `apoyo-panel.ts` y el arnés de axe, mejor sobre la suite ya sembrada;
  - ⑮ `rendimiento`: E-4 se mide con volumen contra PostgreSQL.
- **Con** ⑨ `contratos-en-las-fronteras` y ⑯ `convenciones-y-herramientas` comparte `ci.yml` y el spec `integracion-continua`. No pueden ir a la vez: el que llegue después rebasa sobre el otro. Si ⑯ adelanta C-5 a la ventana B, entra antes.
- **Después** del grupo 7 de ⑧ `limpieza-previa`, en curso en otra rama. Retira archivos que la documentación cita, así que mueve la línea base del verificador, y le da al build un hash de versión.

**Adelantable** a la ventana B, sin tocar el producto:
- el verificador (grupo 2 de las tareas) y Q-6 (grupo 9), que el plan marca P2;
- ya mismo, como documentación suelta, las dos rutas que rompió el archivado de hoy (`CLAUDE.md:97` y `docs/BACKEND_SERVICES.md:649`).

## Decisiones del PO que aplica

- **2026-09-25**:
  - formalizar la mitigación en OpenSpec, con este cambio en el ciclo posterior al estudio (ventana C);
  - desplegar cada cambio por separado;
  - hacer los commits en `release/testing`, y pasar a `master` solo con un merge que pida el PO.
- **2026-09-25** (reglas firmes del `config.yaml`): la base de producción es de solo lectura para el agente. Nada de este cambio se conecta a ella, y la siembra se niega fuera de una base local desechable.
- **2026-09-23**: los límites de R-4 van por cuenta y viven en la memoria del proceso. Las e2e no los desactivan. Si la suite los alcanza en el CI, la siembra reparte cuentas; nunca hay un interruptor en el código de producción.
- **2026-09-26** (`fijar-dependencias`): todo `pip install` del CI sale de `requirements-dev.lock` con `--require-hashes`, también en los jobs nuevos y en el de documentación.

## Qué NO se hace

- **No meter los e2e en el CI antes de la siembra**: darían fallos ajenos al código y enseñarían a ignorar el CI otra vez.
- **No correr los e2e en cada push ni reintentarlos**: son de 21 a 25 minutos por corrida completa en un repositorio privado (15 a 16 el proyecto `chromium`, unos 6 el `build`; medido el 2026-11-02, y no «unos 12»: ver la revisión de código en `design.md`). Un reintento escondería justo la dependencia del orden que este cambio quita.
- **No optimizar el cron L2**, ni darle un índice: necesita una prueba, no una optimización (auditoría §6).
- **No probar contra PostgreSQL cada repositorio.** Solo lo que sostiene una garantía de privacidad o un rol. Cada cambio que escriba SQL propio de PostgreSQL añade su prueba en `tests/postgres/`, como hizo `flujo-del-estudiante`.
- **No añadir un proveedor falso en `services/llm/` ni un modo de pruebas que apague los límites**: sería código de producción que se podría activar. Las e2e usan el modelo falso de Node.
- **No guardar contraseñas de personal en el repositorio**: el personal sembrado no tiene contraseña conocida y entra con `token_de_prueba.py`.
- **No «arreglar» `anillo-de-foco` poniéndole contorno al campo del mensaje** (auditoría §6), ni cambiar el anillo del compositor. Su contraste, 1,38:1, lo juzga el PO, y el diseño lo cambiaría otro cambio.
- **No llevar al CI la medición de 20 peticiones con un modelo de 30 s**: sigue siendo manual (`medir_pool_bajo_carga.py`). Al CI va una versión corta.
- ~~**No retirar la heurística de marcas del verificador.**~~ Se retiró el 2026-10-17 tras la segunda revisión de código (decisión 13 del diseño): ocultaba 14 citas, y con ella una ruta muerta en una línea que dijera «pendiente» o «eliminar» no fallaba nunca. Las que eran deliberadas se declaran ahora en `scripts/verify_docs_excepciones.txt`, con su motivo.
- **No hacer bloqueante el gancho de pre-commit local**: el CI es la puerta.
- **No tocar la compose de desarrollo** (`postgres:16`), no reformatear `alembic/versions/` y no llevar al CI el formato (⑯) ni `openapi.json` (⑨).
