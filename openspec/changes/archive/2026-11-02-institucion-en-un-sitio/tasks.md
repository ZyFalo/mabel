> **Archivado el 2026-11-02**, desplegado en producción ese día. Lo que sigue sin marcar es del PO o quedó a propósito para después; la lista viva está en `docs/PLAN_DE_CIERRE_2026-10-13.md` §7.

## 0. Medir antes

- [x] 0.1 Recuento de apariciones antes del cambio (2026-10-18): términos «UMB», «Manuela», «Beltrán», `umb.edu.co`, `academia.umb`, «Bienestar UMB», el escudo, `#A51916` y `--mabel-600`, por ámbito y separando el código de las pruebas. **Antes**: `backend/app`, 15 cadenas de código en 6 archivos; `frontend/src`, 33 líneas en 12 archivos; `index.html`, 2 líneas (y 1 de color); `vite.config.js`, 4 líneas (y 2 de color); el rojo, en 8 sitios. Está en `design.md` (Context)
- [x] 0.2 Línea base: pytest 3936 pasan, 79 saltadas, 28 xfail; vitest 925 en 103 archivos

## 1. Reproducir (pruebas primero)

- [x] 1.1 `test_institucion_en_un_sitio.py::TestElGuardian`: falló con 15 cadenas del servidor y 33 líneas del cliente (más 2 de `index.html` y 4 de `vite.config.js`)
- [x] 1.2 `test_la_institucion_del_servidor.py::TestLosTextosNoCambian`: los textos de hoy, capturados del código anterior al cambio en `backend/tests/datos/` (los dos prompts, la frase de identidad, el sufijo del modo voz y los siete correos). Pasaron antes y pasan después del cambio de código
- [x] 1.3 `TestUnaInstitucionDistinta`: falló (los textos seguían nombrando a la UMB)
- [x] 1.4 `test_dominios_de_la_institucion.py::TestLosDominios` y `test_semilla_de_las_lineas.py::TestLaSemilla`: fallaron (no existía el endpoint; la semilla llevaba «Linea 106 ICBF»)

## 2. El archivo del servidor y sus usos (D1, D6, D7, D9, D11)

- [x] 2.1 `app/core/institucion.py`: `Institucion`, `LineaDeCrisis`, `INSTITUCION`, la validación de `__post_init__` y las formas con artículo
- [x] 2.2 `core/config.py`: el valor por defecto de `INSTITUTIONAL_EMAIL_DOMAINS` sale del archivo
- [x] 2.3 `services/llm/prompts.py`: los dos prompts componen la institución, idénticos byte a byte
- [x] 2.4 `services/llm/vigilancia.py`: la frase de identidad y el patrón de «adaptada por el equipo de …»
- [x] 2.5 `services/chat_service.py`: el sufijo del modo voz y `_LINEAS_DE_CRISIS_POR_DEFECTO`
- [x] 2.6 `services/derivacion.py`: el patrón con la sigla
- [x] 2.7 `services/email_templates.py`: el pie, la cabecera, los dos cambios de correo y el color
- [x] 2.8 Mutaciones C2-M1, C2-M2, C2-M8 a C2-M13, C2-M26 y C2-M27: todas caen (2026-10-18)

## 3. DEF-25: la semilla de las líneas (D10)

- [x] 3.1 Skill `database-schema-designer` (es una migración de datos); `alembic/versions/018_lineas_de_la_semilla.py`
- [x] 3.2 `tests/postgres/test_semilla_de_lineas_en_postgres.py` (6 pruebas contra PostgreSQL) y `TestLaSemilla` (5)
- [x] 3.3 Subir, bajar, volver a subir, `downgrade base`, `upgrade head` y `alembic check` contra una base desechable de PostgreSQL (con el cerrojo, creada y borrada por el guion); sin tocar la base local `mabel_ia`
- [x] 3.4 Mutaciones C2-M24, C2-M25, C2-M25b y C2-M28: todas caen (2026-10-18)

## 4. Los dominios (D4)

- [x] 4.1 `GET /api/v1/system-config/institution`, esquema (`InstitucionPublicaResponse`) y pruebas (`TestLosDominios`)
- [x] 4.2 Cliente: `utils/correoInstitucional.ts`, `stores/institucionStore.ts` y `hooks/useCorreoInstitucional.ts`, con sus pruebas
- [x] 4.3 `ChangeEmailModal` con el hook, y su prueba con dos dominios (`cambio-de-correo-con-varios-dominios.test.tsx`); la de un dominio, sin cambios
- [x] 4.4 Mutaciones C2-M14, C2-M14b, C2-M15, C2-M16, C2-M22 y C2-M23: todas caen (2026-10-18)

## 5. El archivo del cliente, el build y el panel (D1, D3, D5)

- [x] 5.1 `constants/institucion.ts` y `constants/__pruebas__/institucion.test.ts` (atado al servidor y al CSS)
- [x] 5.2 `vite/institucion.js`, `index.html`, `vite.config.js` y `constants/__pruebas__/institucion-en-el-build.test.ts`
- [x] 5.3 Panel: `AuditLogs.tsx` (el marcador), `chartTheme.ts` (el color)
- [x] 5.4 Mutaciones C2-M3 a C2-M5 y C2-M17 a C2-M21: todas caen (2026-10-18)

## 6. La prueba que vigila (D6)

- [x] 6.1 `TestElGuardian` en verde, con los pendientes de la fase 2 declarados con su razón (`vigilante_de_la_institucion.py`), y `TestElGuardian::test_el_guardian_*` (la contraprueba)
- [x] 6.2 Mutaciones C2-M6, C2-M7 y C2-M29: todas caen (2026-10-18)

## 7. Documentación

- [x] 7.1 `docs/COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md`, en `docs/README.md`; `backend/scripts/regenerar_textos_de_la_institucion.py` para regenerar los datos de prueba
- [x] 7.2 `docs/BACKEND_SERVICES.md`, `docs/FRONTEND_COMPONENTS.md`, `docs/TECH_STACK.md`, `docs/API_REFERENCE.md`, `docs/DB_SCHEMA.md`, `docs/DEPLOY_RUNBOOK.md`, `docs/DECISIONES.md` (D-24) y `CLAUDE.md` (dónde vive la institución y la regla de la prueba)
- [x] 7.3 `python3 scripts/verify_docs.py`: 0 violaciones

## 8. Validación de la fase 1

- [x] 8.1 pytest, ruff, vitest, tsc, eslint (sin subir de 18 avisos) y build. Recuentos en el informe de la fase 1
- [x] 8.2 Todas las mutaciones de la fase 1 caen, cada archivo restaurado idéntico
- [x] 8.3 `openspec validate institucion-en-un-sitio --strict`
- [x] 8.4 Recuento de apariciones después. **Después** (fase 1): `backend/app`, 4 cadenas de código en 1 archivo (el de la institución); `frontend/src`, 38 líneas en 12 archivos, de las cuales 6 son el archivo de la institución y 32 los once archivos del estudiante pendientes (antes 33: la del panel salió); `index.html` y `vite.config.js`, 0 (antes 2 y 4); el rojo, en 5 sitios (los dos archivos de la institución y las 3 líneas de `index.css`, atadas por una prueba; antes 8)

## 9. Segunda fase: el cliente del estudiante (tras D1-estudiante)

- [x] 9.1 Rebasado (2026-11-02) sobre `feat/cierre-d1` (`8551363`) con el rediseño del estudiante, el retiro del estudio y las guardas de números y del saludo dentro. Un solo choque, en la documentación (`CLAUDE.md` y `docs/DB_SCHEMA.md`), resuelto conservando ambos lados; y la migración pasó de `017_lineas_de_la_semilla` a `018_lineas_de_la_semilla`, porque la 017 ya era `017_preferencias_retiradas`
- [x] 9.2 (2026-11-02) Pasado al archivo: `AuthShell`, `SessionHeader`, `StudentSidebarV3`, `Chat`, `CheckIn`, `SessionDetail`, `Landing`, `Home`, `ConsentRejected`, el escudo (`UmbAvatar` pasa a llamarse `EscudoDeLaInstitucion`, con `variant: 'color' | 'blanco'`, y se actualizan sus nueve usos), `constants/auth.ts` (borrado: el registro, el inicio de sesión, la recuperación y la portada usan `useCorreoInstitucional`) y `lineasDeRespaldo.ts` (`FALLBACK_NUMBERS` se deriva de `INSTITUCION.lineasDeRespaldo`). Nuevas pruebas: `institucion-en-las-pantallas.test.tsx` (13), `dominios-en-las-pantallas.test.tsx` (10) y `escudo-de-la-institucion.test.tsx` (4). HTML de 14 estados idéntico antes y después
- [x] 9.3 `PENDIENTES_DE_LA_FASE_2` vacía, y `TestElGuardian::test_no_quedan_excepciones_en_el_cliente` lo exige (C2-M31 cae)
- [x] 9.4 (2026-11-02) pytest 6655 pasan, 97 saltadas (entre ellas las de `tests/postgres/`, que se saltan sin `PRUEBAS_POSTGRES_URL`), 29 xfail; ruff limpio; vitest 1182 en 134 archivos (con los trinquetes de ortografía, `tokens-de-color` y las capturas en verde); tsc limpio; eslint 18 avisos (los de la base); build verde; `verify_docs` 0; `openspec validate --strict` válido; `buscar_secretos --arbol` sin hallazgos. PostgreSQL (con el cerrojo): las 6 pruebas de la semilla, y subir, bajar, volver a subir, `downgrade base`, `upgrade head` y `alembic check` de toda la cadena en una base desechable. **e2e: no se corrieron** (las corre el orquestador al integrar); no se tocó ni se añadió ninguna spec, y no cambió ningún `data-testid` ni `alt`
- [x] 9.5 Recuento de apariciones después (fase 2): `backend/app`, 4 cadenas en 1 archivo; `frontend/src`, **6 líneas en 1 archivo** (el de la institución; antes del cambio, 33 líneas en 12); `index.html` y `vite.config.js`, 0. Cuatro mutaciones de la fase 2 (C2-M30, C2-M30b, C2-M31, C2-M32): todas caen. Informe en `design.md` (Segunda fase)
