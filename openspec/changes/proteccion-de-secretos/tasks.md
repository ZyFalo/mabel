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

- [ ] 2.1 Escribir las pruebas y comprobar que hoy caen: `test_proteccion_de_secretos.py` (`.gitignore`, compose, plantilla, captura) y las nuevas de `test_despliegue.py`.
- [ ] 2.2 `.gitignore`: la lista del informe (§5.2.1), con la negación de `.env.example`. `.dockerignore`: `**/.env`, `**/.env.*`, `!**/.env.example`, `**/*.pem`, `**/*.key`. `docker-compose.yml`: `127.0.0.1:5433:5432`.
- [ ] 2.3 Mutaciones MS30 a MS39: restaurar y comprobar con `cmp`.

## 3. La comprobación de secretos

- [ ] 3.1 Escribir `backend/tests/test_buscar_secretos.py` (positivos inventados por formato, negativos del árbol, la lista de permitidos, la salida, los dos modos sobre repositorios temporales, `--arbol` sobre el repositorio) y comprobar que hoy caen todas: el guion no existe.
- [ ] 3.2 Escribir `scripts/buscar_secretos.py`: los 17 formatos, la lista de permitidos explicada, los marcadores por forma, `--preparado` y `--arbol`, la salida enmascarada y los códigos 0, 1 y 2. Ajustar cada expresión para que el árbol actual dé 0 salvo H1.
- [ ] 3.3 Mutaciones MS1 a MS25, MS44 a MS48: restaurar y comprobar con `cmp`.

## 4. El gancho y el CI

- [ ] 4.1 Reescribir `scripts/install_pre_commit_hook.sh`: la comprobación bloqueante de lo preparado, siempre, antes de la verificación de documentos (que se conserva en modo informe); la instalación con `git rev-parse --git-path` para que valga desde un worktree.
- [ ] 4.2 El paso «Buscar secretos en el árbol» en el job `documentacion` de `ci.yml`, antes de instalar las dependencias, con el comentario del porqué del árbol y no del rango de commits. `test_integracion_continua.py::test_el_ci_busca_secretos_en_el_arbol`.
- [ ] 4.3 Mutaciones MS26 a MS29 y MS40 a MS42: restaurar y comprobar con `cmp`.

## 5. Los tres restos del árbol

- [x] 5.1 **H1**: sustituir la URL de la base local de los dos `spec.md` de `openspec/` por `postgresql+asyncpg://<usuario>:<contraseña>@localhost:5432/mabel_ia`.
  - **Hecho el 2026-10-18.** Los dos `spec.md` dicen ahora `postgresql+asyncpg://<usuario>:<contraseña>@localhost:5432/mabel_ia`.
- [x] 5.2 **H5**: `.env.example` → `ADMIN_PASSWORD='<contraseña-fuerte>'`. `backend/tests/test_configuracion.py` sigue pasando. Mutación MS43.
  - **Hecho el 2026-10-18.** `.env.example:88` dice `ADMIN_PASSWORD='<contraseña-fuerte>'` y `test_configuracion.py` pasa. MS43 cae en `test_la_plantilla_solo_lleva_marcadores` y restaura idéntico (`cmp`).
- [x] 5.3 **H9**: retirar `docs/design-references/mabel-brand-skin/pasted-1779299679717-0.png` sin abrirla; `git grep` de su nombre sin resultados.
  - **Hecho el 2026-10-18.** `git rm` de la captura sin abrirla ni mirarla. `git grep pasted-` no da nada; `git grep design-references/mabel-brand-skin` solo cita `prototype-tokens.css` y `01-chat-empty-wide.png` (del cambio archivado `mabel-brand-skin`, que siguen en el árbol). Nada que quitar.

## 6. Documentación (en el mismo commit que el código)

- [ ] 6.1 `docs/LOCAL_DEV_SETUP.md`: el gancho (qué hace, qué hacer si encuentra algo, cómo instalarlo), y la base de desarrollo publicada solo en localhost.
- [ ] 6.2 `docs/DEPLOY_RUNBOOK.md`: entregar con `git clone` o `git archive` y no copiando la carpeta, y por qué; el `.env` local con permisos 600; correr `python3 scripts/buscar_secretos.py --arbol` antes de entregar.
- [ ] 6.3 `docs/TESTING_STRATEGY.md`: el paso nuevo del CI.
- [ ] 6.4 `CLAUDE.md`: una frase en la fila 10 de Development State, donde describe el CI. Sin tocar los recuentos de pruebas (los pone el orquestador al integrar).
- [ ] 6.5 `python3 scripts/verify_docs.py` → 0 violaciones.

## 7. Validación y cierre

- [ ] 7.1 pytest completo (línea base al empezar: 3721 pasan, 78 saltadas, 27 xfail), `ruff check --no-cache app tests scripts`, `python3 scripts/verify_docs.py`, `openspec validate proteccion-de-secretos --strict`, y `python3 scripts/buscar_secretos.py --arbol` sobre el árbol final.
- [ ] 7.2 **Acción del PO**: rotar lo que traía la copia filtrada del `.env` del `.rar` (H0) y la clave de Google (informe §3.1 y §3.2); comprobar que producción no usa los valores de ejemplo (§3.3); mirar en GitHub, Settings → Code security, si el plan incluye el escaneo de secretos y la protección de subida; instalar el gancho en cada clon (`bash scripts/install_pre_commit_hook.sh`); `chmod 600 .env`.
- [ ] 7.3 Revisión de código de alto esfuerzo sobre lo preparado, commit en `release/testing`, paso a `master` con el CI en verde (el paso «Buscar secretos en el árbol» incluido) y archivado del cambio.
