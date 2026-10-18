## Why

La revisión de secretos del historial (2026-10-17, informe del agente H-secretos; adicional 3 del plan de cierre, `docs/PLAN_DE_CIERRE_2026-10-13.md` §2 y bloque H) revisó 412 commits y 7369 objetos de las 24 referencias, más lo inalcanzable. Conclusión: **el historial no tiene ninguna clave de servicio real**, ni ningún `.env` versionado. Pero encontró dos cosas que sí importan para el día en que el repositorio se entregue o se abra:

- **Nada impedía que una clave entrara.** No lo impedía el repositorio ni lo vería nadie después:
  - `.gitignore` solo cubría `.env`, `.env.local` y `.env.*.local`: un `.env.production`, un `.env.staging`, una clave `.pem` o la copia de una base volcada se añadían con un `git add .`.
  - El `.dockerignore` no excluía `.env*`, y el `Dockerfile` hace `COPY backend/ ./`: un `backend/.env` entraba en la imagen que viaja a Railway.
  - El gancho de pre-commit (`scripts/install_pre_commit_hook.sh`) solo ejecutaba `verify_docs.py`, en modo informe, y únicamente si el commit tocaba documentos. No buscaba secretos, no bloqueaba y no se versiona: cada clon tiene que instalarlo.
  - El CI no tiene ninguna herramienta de secretos.
- **Quedan tres restos en el árbol actual**, de otro orden de gravedad que una clave:
  - **H1**: la contraseña de la base local de desarrollo (4 dígitos, con el usuario del sistema del PO) escrita como ejemplo en dos `spec.md` de `openspec/`. El PO la declaró «solo de la base local y no se reutiliza» (2026-09-26), pero un ejemplo con un valor vigente no es un ejemplo.
  - **H5**: el ejemplo de `ADMIN_PASSWORD` de un comentario de `.env.example` cumple la política de contraseñas, así que sirve como contraseña real si alguien lo copia a producción.
  - **H9**: una captura de pantalla (`docs/design-references/mabel-brand-skin/pasted-1779299679717-0.png`) con datos personales del PO. Ningún documento la cita.

### Hallazgos y su estado el 2026-10-18

Verificado sobre `618a71d` (`release/testing`).

| Hallazgo | Estado | Dónde está hoy |
|---|---|---|
| **Protecciones del repositorio** · `.gitignore` | vigente | Ignora `.env`, `.env.local` y `.env.*.local`. No ignora `.env.production`, `.env.staging`, `*.pem`, `*.key`, `id_rsa*`, `credentials*.json`, `*.rar`, `*.dump`, `.mabel/` ni `prod-readonly.env`. `.claude/settings.local.json` y `.claude/worktrees/` solo las ignora el archivo global del PO y `.git/info/exclude`: no viajan con un clon |
| **Protecciones** · `.dockerignore` | vigente | Lista de permitidos de `backend/scripts/` y nada sobre `.env*` ni claves. `Dockerfile` copia `backend/` y `frontend/` enteros |
| **Protecciones** · gancho | vigente | `scripts/install_pre_commit_hook.sh` instala un gancho que solo corre `verify_docs.py --staged --report-only`, si hay documentos preparados. Escribe en `$REPO_ROOT/.git/hooks`, que en un worktree no es un directorio |
| **Protecciones** · CI | vigente | `.github/workflows/ci.yml`: ni gitleaks ni trufflehog ni dependabot. No usa `secrets.*` |
| **H2** · contraseña de la compose | vigente, de desarrollo | `docker-compose.yml` publica `5433:5432` en todas las interfaces |
| **H1** · contraseña local en `openspec/` | vigente | `openspec/specs/database-migrations/spec.md:19` y su copia archivada (`openspec/changes/archive/2026-03-07-fase-1-infraestructura-bd/specs/database-migrations/spec.md:14`) |
| **H5** · ejemplo de `ADMIN_PASSWORD` | vigente | `.env.example:88` (la revisión lo situó en `:67` antes de que el archivo creciera) |
| **H9** · captura con datos personales | vigente | `docs/design-references/mabel-brand-skin/pasted-1779299679717-0.png`, 153 779 bytes. No se abrió |
| **H0, H3, H4, H6, H7, H8, H10-H14** | fuera de este cambio | Rotaciones y comprobaciones del PO (H0), valores de prueba evidentes (H3, H4, H6, H7), identificadores públicos por decisión del PO (H8) o metadatos de git que solo cambiaría reescribir el historial (H10-H14) |

Medido hoy con el guion de este cambio sobre el árbol de `618a71d`: 1077 archivos rastreados, 14 de ellos PNG que se saltan, 2 hallazgos (H1, uno por archivo) y ninguno más, en 2 s. Es decir, el guion no da falsos positivos sobre el árbol actual y sí ve el único valor vigente que hay.

Esfuerzo: **4-6 h**, con las pruebas, las mutaciones y la documentación.

## What Changes

- **`.gitignore` ignora los archivos de secretos y las copias de entorno**: `.env.*` (con la negación `!.env.example`), `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa*`, `id_ed25519*`, `credentials*.json`, `service-account*.json`, `*.rar`, `*.7z`, `*.dump`, `*.sql.gz`, `.mabel/`, `prod-readonly.env`, `.claude/settings.local.json` y `.claude/worktrees/`. Ninguna regla deja ignorado un archivo rastreado.
- **`.dockerignore` no deja entrar ningún secreto**: `**/.env`, `**/.env.*` (menos `.env.example`), `**/*.pem` y `**/*.key`. `test_despliegue.py` falla si un `.env` o un `.env.*` pudiera entrar, con el mismo comparador que ya usa para la lista de permitidos de `scripts/`.
- **La base de desarrollo solo escucha en localhost**: `docker-compose.yml` publica `127.0.0.1:5433:5432`.
- **Una comprobación de secretos que bloquea**: `scripts/buscar_secretos.py`, junto a `verify_docs.py`, solo con la biblioteca estándar.
  - Busca los formatos de proveedor de la revisión (Google, OpenAI, Anthropic, Resend, Modal, GitHub, Hugging Face, AWS, Slack, Stripe, SendGrid, Figma, Notion), los JWT, las claves privadas, las URL con `usuario:clave@` (cuando la clave no es un marcador) y un hexadecimal de 32 a 128 caracteres asignado a algo que se llama `*SECRET*` o `*KEY*`.
  - Tiene una lista corta de permitidos, exacta y explicada entrada por entrada, y reconoce los marcadores por su forma (`<…>`, `${…}`, `{…}`, `%s`).
  - `--preparado` mira el índice, para el gancho. `--arbol` mira todo lo rastreado en HEAD, para el CI. Salta los binarios.
  - Imprime archivo, línea y tipo; del valor, su longitud y, como mucho, los 4 primeros caracteres (nunca más de la quinta parte). Sale con 1 si encuentra algo, con 2 si no pudo comprobar y con 0 si no.
- **El gancho de pre-commit bloquea.** `install_pre_commit_hook.sh` instala una comprobación bloqueante de lo preparado, que corre siempre y no solo con documentos, y conserva la verificación de la documentación en modo informe. Funciona también desde un worktree.
- **Un paso del CI** (`.github/workflows/ci.yml`, job `documentacion`) corre `python scripts/buscar_secretos.py --arbol`, sin `continue-on-error`.
- **Los tres restos se limpian con commits normales**: H1 y H5 pasan a marcadores (`<usuario>:<contraseña>` y `<contraseña-fuerte>`) y H9 se retira del árbol.
- **La entrega se documenta**: con `git clone` o `git archive`, nunca copiando la carpeta; el `.env` local con permisos 600; y `buscar_secretos.py --arbol` antes de entregar.

## Capabilities

### Modified Capabilities
- `despliegue`: se añaden la imagen sin secretos, el `.gitignore` y la plantilla de entorno que protegen lo que se versiona, y la base de desarrollo publicada solo en localhost.
- `integracion-continua`: se añaden la comprobación de secretos (qué reconoce, qué calla, qué imprime), el paso del CI que la corre sobre el árbol y el gancho de pre-commit que la corre sobre lo preparado.

## Impact

- **Repositorio**: `.gitignore`, `.dockerignore`, `docker-compose.yml`, `.env.example`, los dos `openspec/**/database-migrations/spec.md` y la captura retirada.
- **Guiones**: `scripts/buscar_secretos.py` (nuevo) y `scripts/install_pre_commit_hook.sh`.
- **CI**: `.github/workflows/ci.yml` (un paso en `documentacion`).
- **Pruebas**: nuevas, `backend/tests/test_buscar_secretos.py` y `backend/tests/test_proteccion_de_secretos.py`; ampliadas, `test_despliegue.py` y `test_integracion_continua.py`.
- **Documentación**: `docs/LOCAL_DEV_SETUP.md` (el gancho y la base solo en localhost), `docs/DEPLOY_RUNBOOK.md` (cómo entregar y qué correr antes), `docs/TESTING_STRATEGY.md` (el paso nuevo del CI) y una frase de `CLAUDE.md` en el estado del CI.
- **Datos y API**: ninguno. No se toca el frontend ni el esquema.

## Orden

**Bloque H** del plan de cierre (`docs/PLAN_DE_CIERRE_2026-10-13.md`, §4), adicional 3 («Entrega»). No depende de ningún otro cambio ni los bloquea. Comparte archivos con:
- `ci-completo` (job `documentacion` y `test_integracion_continua.py`): este cambio solo añade un paso y una prueba; no toca los que ese cambio exige.
- Cualquier cambio que edite `docs/TESTING_STRATEGY.md`, `docs/DEPLOY_RUNBOOK.md` o `CLAUDE.md`: las tres ediciones son aditivas y de pocas líneas.

## Decisiones del PO que aplica

- **Adicional 3 (2026-10-13)**: el repositorio sigue privado, pero listo para entregar; se revisa el historial en busca de secretos **sin reescribirlo**. Todo aquí son commits normales: H1, H5 y H9 seguirán en el historial.
- **2026-09-26**: la contraseña de la base local de desarrollo es solo local y no se reutiliza. Por eso H1 no obliga a rotar nada y la compose la conserva (`mabel_dev`), pero publicada solo en `127.0.0.1`.
- **Decisión 9 (2026-10-13)**: el servidor del modelo en Modal responde sin clave. No hay clave que rotar ni que proteger, y su URL es pública (H8).
- **SEG-12 (2026-09-08)**: no se rota `JWT_SECRET`. Este cambio no lo toca; la revisión solo deja el hecho.
- **Decisión 27 (2026-10-13)**: durante el cierre, cada bloque validado se despliega y se avisa después.

## Qué NO se hace

- **No se reescribe el historial** ni se purga nada de él (decisión del PO). Los correos de autor, la URL de Modal, los `.docx` históricos y los tres restos seguirán en los commits antiguos.
- **No se rota ninguna clave.** Las rotaciones de la copia filtrada del `.env` del `.rar` (H0) y de la clave de Google son del PO: este cambio no las intenta ni las verifica.
- **No se instala una herramienta de terceros** (gitleaks, trufflehog, detect-secrets, el marco `pre-commit`): el proyecto fija sus dependencias con hashes (`fijar-dependencias`), y una herramienta que se descarga en cada corrida o que verifica claves contra un servicio es una dependencia más que vigilar. Se descarta con su porqué en `design.md`.
- **No se activa el escaneo de secretos de GitHub** ni su protección de subida: depende del plan de la cuenta y lo ve el PO en Settings, Code security.
- **No se busca por entropía.** En la revisión solo dio 16 nombres de archivo; el ruido le quitaría el crédito a la comprobación, que bloquea.
- **No se cubre toda contraseña asignada.** `*PASSWORD*=valor` queda fuera: el árbol tiene decenas de contraseñas de prueba legítimas. Solo se mira la contraseña de una URL y el hexadecimal asignado a un `*SECRET*` o una `*KEY*`.
- **No se escanean los binarios** (los PNG, por extensión): una captura con datos personales no tiene forma de clave. Se arregla retirándola (H9).
- **No se miran los commits del push.** El CI mira el árbol de HEAD; el porqué, en `design.md` (D2).
- **No se tocan H2 a H4, H6 a H8 ni H10 a H14** salvo el puerto de la compose: son valores de prueba evidentes, identificadores públicos o metadatos.
- **No se lee ningún `.env` real**, ni el del PO ni los de `~/.mabel/`.
