> **Archivado el 2026-11-02**, desplegado en producción ese día. Lo que sigue sin marcar es del PO o quedó a propósito para después; la lista viva está en `docs/PLAN_DE_CIERRE_2026-10-13.md` §7.

## 1. Verificar los hallazgos contra el código actual

- [x] 1.1 Confirmar sobre el código del día:
  - `.gitignore` (qué ignora de `.env*`), `.dockerignore` (la lista de permitidos de `backend/scripts/` y nada sobre `.env*`), `docker-compose.yml` (`ports`);
  - `scripts/install_pre_commit_hook.sh` (a dónde escribe y qué ejecuta), `.github/workflows/ci.yml` (jobs y pasos);
  - H1: `openspec/specs/database-migrations/spec.md:19` y su copia archivada; H5: `.env.example`; H9: la captura, con `git grep` de su nombre (sin abrirla).
  - **Hecho el 2026-10-18.** Todo confirmado sobre `618a71d`. `.gitignore` ignoraba solo `.env`, `.env.local` y `.env.*.local`; el `.dockerignore` no decía nada de `.env*`; la compose publicaba `5433:5432`; el gancho escribía en `$REPO_ROOT/.git/hooks` y solo corría `verify_docs.py --staged --report-only` con documentos preparados; el CI no tenía ninguna comprobación de secretos. H1 estaba en `openspec/specs/database-migrations/spec.md:19` y en la copia archivada (`:14`); H5 en `.env.example:88` (no en `:67`: el archivo creció desde la revisión); H9 existía y `git grep pasted-` no daba nada.
- [x] 1.2 Comprobar con `git ls-files -ci --exclude-standard` que ninguna regla nueva de `.gitignore` deja ignorado un archivo rastreado, y que `.env.example` se conserva por la negación.
  - **Hecho el 2026-10-18.** Con la lista aplicada, `git ls-files -ci --exclude-standard` no lista nada y `git check-ignore .env.example` sale con 1 (no ignorado). Las 15 rutas probadas a mano (`.env.production`, `foo.pem`, `id_rsa`, `x.rar`, `.mabel/prod-readonly.env`…) sí quedan ignoradas.
- [x] 1.3 Correr el guion sobre el árbol de HEAD antes de tocar nada (solo `scripts/buscar_secretos.py` sin commitear): anotar archivos, binarios saltados, tiempo y hallazgos. Debe ver H1 y nada más.
  - **Hecho el 2026-10-18.** 1077 archivos rastreados en HEAD, 14 saltados (todos PNG), 2 hallazgos (H1, uno por archivo) y ninguno más, en 2 s. Sin ajustar ninguna expresión: los formatos del informe no daban falsos positivos en el árbol.

## 2. Las protecciones del repositorio

- [x] 2.1 Escribir las pruebas y comprobar que hoy caen: `test_proteccion_de_secretos.py` (`.gitignore`, compose, plantilla, captura) y las nuevas de `test_despliegue.py`.
  - **Hecho el 2026-10-18.** Contra el repositorio tal como estaba (`7d150cc`, con el guion y las pruebas copiados), caen 23 de las 26 rutas de `test_gitignore_cubre_los_secretos` (las 3 que ya ignoraba son `.env`, `.env.local` y `*.env.*.local`), las 15 de `test_ningun_secreto_viaja_en_la_imagen` y `test_la_base_de_desarrollo_solo_escucha_en_localhost`. La plantilla y la captura pasan porque el commit anterior ya las había limpiado (tarea 5).
- [x] 2.2 `.gitignore`: la lista del informe (§5.2.1), con la negación de `.env.example`. `.dockerignore`: `**/.env`, `**/.env.*`, `!**/.env.example`, `**/*.pem`, `**/*.key`. `docker-compose.yml`: `127.0.0.1:5433:5432`.
  - **Hecho el 2026-10-18.** `git ls-files -ci --exclude-standard` sigue vacío y `.env.example` no está ignorado.
- [x] 2.3 Mutaciones MS30 a MS39: restaurar y comprobar con `cmp`.
  - **Hecho el 2026-10-18.** MS30 a MS39 caen cada una en su prueba, con su mensaje, y restauran idénticas (`cmp`, que hace la herramienta de mutaciones).

## 3. La comprobación de secretos

- [x] 3.1 Escribir `backend/tests/test_buscar_secretos.py` (positivos inventados por formato, negativos del árbol, la lista de permitidos, la salida, los dos modos sobre repositorios temporales, `--arbol` sobre el repositorio) y comprobar que hoy caen todas: el guion no existe.
  - **Hecho el 2026-10-18**, con una desviación: el archivo de pruebas y el guion se escribieron juntos, no la prueba primero. Lo que sustituye al «hoy cae» es la guarda invertida: las mutaciones de 3.3 rompen cada formato, cada rama y cada garantía del guion, y cada una hace caer su prueba. `test_el_arbol_del_repositorio_no_tiene_secretos` sí se vio caer sobre el árbol con H1 (antes del commit de limpieza), con el mensaje que enseña el aviso enmascarado.
- [x] 3.2 Escribir `scripts/buscar_secretos.py`: los 17 formatos, la lista de permitidos explicada, los marcadores por forma, `--preparado` y `--arbol`, la salida enmascarada y los códigos 0, 1 y 2. Ajustar cada expresión para que el árbol actual dé 0 salvo H1.
  - **Hecho el 2026-10-18.** 17 formatos, 12 valores y 2 prefijos permitidos con su porqué, 5 formas de marcador. Sobre el árbol, 0 falsos positivos desde la primera versión; lo único que se ajustó fue la forma de enmascarar (la quinta parte y no los 4 primeros) y la lectura de `git archive` (se lee hasta el final para que `git` no reciba SIGPIPE).
- [x] 3.3 Mutaciones MS1 a MS25, MS44 a MS48: restaurar y comprobar con `cmp`.
  - **Hecho el 2026-10-18.** MS1 a MS25 y MS44 a MS48 caen cada una en su prueba, con su mensaje, y restauran idénticas.

## 4. El gancho y el CI

- [x] 4.1 Reescribir `scripts/install_pre_commit_hook.sh`: la comprobación bloqueante de lo preparado, siempre, antes de la verificación de documentos (que se conserva en modo informe); la instalación con `git rev-parse --git-path` para que valga desde un worktree.
  - **Hecho el 2026-10-18.** Contra el instalador de antes caen `test_el_gancho_bloquea_un_secreto_preparado`, `test_el_gancho_mira_lo_que_se_va_a_confirmar_y_no_el_disco`, tres de las cuatro salidas de `test_el_gancho_bloquea_si_la_busqueda_no_sale_limpia` (1, 2 y 3; la 0 es el control) y `test_el_gancho_se_instala_desde_un_worktree`. Pasan los controles: lo limpio pasa y la verificación de documentos sigue en modo informe.
- [x] 4.2 El paso «Buscar secretos en el árbol» en el job `documentacion` de `ci.yml`, antes de instalar las dependencias, con el comentario del porqué del árbol y no del rango de commits. `test_integracion_continua.py::test_el_ci_busca_secretos_en_el_arbol`.
  - **Hecho el 2026-10-18.** La prueba cae sin el paso. No se puede ver el job en GitHub desde aquí: lo confirma el PO al integrar.
- [x] 4.3 Mutaciones MS26 a MS29 y MS40 a MS42: restaurar y comprobar con `cmp`.
  - **Hecho el 2026-10-18.** Las siete caen en su prueba, con su mensaje, y restauran idénticas.

## 5. Los tres restos del árbol

- [x] 5.1 **H1**: sustituir la URL de la base local de los dos `spec.md` de `openspec/` por `postgresql+asyncpg://<usuario>:<contraseña>@localhost:5432/mabel_ia`.
  - **Hecho el 2026-10-18.** Los dos `spec.md` dicen ahora `postgresql+asyncpg://<usuario>:<contraseña>@localhost:5432/mabel_ia`.
- [x] 5.2 **H5**: `.env.example` → `ADMIN_PASSWORD='<contraseña-fuerte>'`. `backend/tests/test_configuracion.py` sigue pasando. Mutación MS43.
  - **Hecho el 2026-10-18.** `.env.example:88` dice `ADMIN_PASSWORD='<contraseña-fuerte>'` y `test_configuracion.py` pasa. MS43 cae en `test_la_plantilla_solo_lleva_marcadores` y restaura idéntico (`cmp`).
- [x] 5.3 **H9**: retirar `docs/design-references/mabel-brand-skin/pasted-1779299679717-0.png` sin abrirla; `git grep` de su nombre sin resultados.
  - **Hecho el 2026-10-18.** `git rm` de la captura sin abrirla ni mirarla. `git grep pasted-` no da nada; `git grep design-references/mabel-brand-skin` solo cita `prototype-tokens.css` y `01-chat-empty-wide.png` (del cambio archivado `mabel-brand-skin`, que siguen en el árbol). Nada que quitar.

## 6. Documentación (en el mismo commit que el código)

- [x] 6.1 `docs/LOCAL_DEV_SETUP.md`: el gancho (qué hace, qué hacer si encuentra algo, cómo instalarlo), y la base de desarrollo publicada solo en localhost.
  - **Hecho el 2026-10-18.** §3 (la base solo en `127.0.0.1`) y §8.bis nuevo (el gancho). También `docs/README.md` y `README.md`, que describían el gancho como informativo.
- [x] 6.2 `docs/DEPLOY_RUNBOOK.md`: entregar con `git clone` o `git archive` y no copiando la carpeta, y por qué; el `.env` local con permisos 600; correr `python3 scripts/buscar_secretos.py --arbol` antes de entregar.
  - **Hecho el 2026-10-18.** §8.bis nuevo: cómo se entrega, por qué no se copia la carpeta, qué correr antes, qué queda en el historial y qué rota el PO.
- [x] 6.3 `docs/TESTING_STRATEGY.md`: el paso nuevo del CI.
  - **Hecho el 2026-10-18.** §5: la fila del job `documentacion`, el `.dockerignore` sin secretos y «La comprobación de secretos». Sin tocar los recuentos de pruebas.
- [x] 6.4 `CLAUDE.md`: una frase en la fila 10 de Development State, donde describe el CI. Sin tocar los recuentos de pruebas (los pone el orquestador al integrar).
  - **Hecho el 2026-10-18.**
- [x] 6.5 `python3 scripts/verify_docs.py` → 0 violaciones.
  - **Hecho el 2026-10-18.** 0 violaciones. Una cita con backticks a `.claude/settings.local.json` (que no está en el repositorio) se reescribió sin ruta.

## 7. Validación y cierre

- [x] 7.1 pytest completo (línea base al empezar: 3721 pasan, 78 saltadas, 27 xfail), `ruff check --no-cache app tests scripts`, `python3 scripts/verify_docs.py`, `openspec validate proteccion-de-secretos --strict`, y `python3 scripts/buscar_secretos.py --arbol` sobre el árbol final.
  - **Hecho el 2026-10-18.** pytest: 3947 pasan, 78 saltadas, 27 xfail. ruff sin avisos, `verify_docs` con 0 violaciones, `openspec validate --strict` válido y `--arbol` sin hallazgos (resultados en `design.md`).
- [ ] 7.2 **Acción del PO**: rotar lo que traía la copia filtrada del `.env` del `.rar` (H0) y la clave de Google (informe §3.1 y §3.2); comprobar que producción no usa los valores de ejemplo (§3.3); mirar en GitHub, Settings → Code security, si el plan incluye el escaneo de secretos y la protección de subida; instalar el gancho en cada clon (`bash scripts/install_pre_commit_hook.sh`); `chmod 600 .env`.
- [x] 7.3 (2026-11-02) Revisión de código de alto esfuerzo sobre lo preparado, commit en `release/testing`, paso a `master` con el CI en verde (el paso «Buscar secretos en el árbol» incluido) y archivado del cambio.
