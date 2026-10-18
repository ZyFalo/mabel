## 0. Medir antes

- [ ] 0.1 Recuento de apariciones antes del cambio (2026-10-18), con `scratchpad/c2/contar.py`: términos «UMB», «Manuela», «Beltrán», `umb.edu.co`, `academia.umb`, «Bienestar UMB», el escudo, `#A51916` y `--mabel-600`, por ámbito y separando el código de las pruebas. Está en `design.md` (Context) y en el informe de la fase 1
- [ ] 0.2 Línea base: pytest 3936 pasan, 79 saltadas, 28 xfail; vitest 925 en 103 archivos

## 1. Reproducir (pruebas primero)

- [ ] 1.1 `test_institucion_en_un_sitio.py::TestElGuardian`: hoy FALLA, con 15 cadenas del servidor y 33 líneas del cliente (más 2 de `index.html` y 4 de `vite.config.js`)
- [ ] 1.2 `TestLosTextosNoCambian`: los textos de hoy, capturados del código anterior al cambio en `backend/tests/datos/` (los dos prompts, la frase de identidad, el sufijo del modo voz y los seis correos). Pasan antes y después del cambio de código
- [ ] 1.3 `TestUnaInstitucionDistinta`: hoy FALLA (los textos siguen nombrando a la UMB)
- [ ] 1.4 `TestLosDominios` y `TestLaSemilla`: hoy FALLAN (no existe el endpoint; la semilla lleva «Linea 106 ICBF»)

## 2. El archivo del servidor y sus usos (D1, D6, D7, D9, D11)

- [ ] 2.1 `app/core/institucion.py`: `Institucion`, `LineaDeCrisis`, `INSTITUCION`, `comprobar_la_institucion` y las formas con artículo
- [ ] 2.2 `core/config.py`: el valor por defecto de `INSTITUTIONAL_EMAIL_DOMAINS` sale del archivo
- [ ] 2.3 `services/llm/prompts.py`: los dos prompts componen la institución, idénticos byte a byte
- [ ] 2.4 `services/llm/vigilancia.py`: la frase de identidad y el patrón de «adaptada por el equipo de …»
- [ ] 2.5 `services/chat_service.py`: el sufijo del modo voz y `_LINEAS_DE_CRISIS_POR_DEFECTO`
- [ ] 2.6 `services/derivacion.py`: el patrón con la sigla
- [ ] 2.7 `services/email_templates.py`: el pie, la cabecera, los dos cambios de correo y el color
- [ ] 2.8 Mutaciones C2-M1, C2-M2, C2-M8 a C2-M13, C2-M26 y C2-M27

## 3. DEF-25: la semilla de las líneas (D10)

- [ ] 3.1 Skill `database-schema-designer` (es una migración de datos); `alembic/versions/017_lineas_de_la_semilla.py`
- [ ] 3.2 `tests/postgres/test_semilla_de_lineas_en_postgres.py` y `TestLaSemilla`
- [ ] 3.3 Subir, bajar, volver a subir y `alembic check` contra una base desechable de PostgreSQL (con el cerrojo); sin tocar la base local `mabel_ia`
- [ ] 3.4 Mutaciones C2-M24 y C2-M25

## 4. Los dominios (D4)

- [ ] 4.1 `GET /api/v1/system-config/institution`, esquema y pruebas (`TestLosDominios`)
- [ ] 4.2 Cliente: `utils/correoInstitucional.ts`, `stores/institucionStore.ts` y `hooks/useCorreoInstitucional.ts`, con sus pruebas
- [ ] 4.3 `ChangeEmailModal` con el hook, y su prueba con dos dominios
- [ ] 4.4 Mutaciones C2-M14 a C2-M16, C2-M22 y C2-M23

## 5. El archivo del cliente, el build y el panel (D1, D3, D5)

- [ ] 5.1 `constants/institucion.ts` y `constants/__pruebas__/institucion.test.ts` (atado al servidor y al CSS)
- [ ] 5.2 `vite/institucion.js`, `index.html`, `vite.config.js` y `constants/__pruebas__/institucion-en-el-build.test.ts`
- [ ] 5.3 Panel: `AuditLogs.tsx` (el marcador), `chartTheme.ts` (el color)
- [ ] 5.4 Mutaciones C2-M3 a C2-M5 y C2-M17 a C2-M21

## 6. La prueba que vigila (D6)

- [ ] 6.1 `TestElGuardian` en verde, con los pendientes de la fase 2 declarados con su razón, y `TestElGuardian::test_el_guardian_*` (la contraprueba)
- [ ] 6.2 Mutaciones C2-M6 y C2-M7

## 7. Documentación

- [ ] 7.1 `docs/COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md`, en `docs/README.md`
- [ ] 7.2 `docs/BACKEND_SERVICES.md`, `docs/FRONTEND_COMPONENTS.md`, `docs/TECH_STACK.md`, `docs/API_REFERENCE.md`, `docs/DB_SCHEMA.md` y `CLAUDE.md` (dónde vive la institución y la regla de la prueba)
- [ ] 7.3 `python3 scripts/verify_docs.py`: 0 violaciones

## 8. Validación de la fase 1

- [ ] 8.1 pytest, ruff, vitest, tsc, eslint (sin subir de 18 avisos) y build
- [ ] 8.2 Todas las mutaciones de la fase 1 caen, cada archivo restaurado idéntico
- [ ] 8.3 `openspec validate institucion-en-un-sitio --strict`
- [ ] 8.4 Recuento de apariciones después

## 9. Segunda fase: el cliente del estudiante (tras D1-estudiante)

- [ ] 9.1 Rebasar sobre `feat/cierre-d1` con D1-estudiante dentro
- [ ] 9.2 Pasar al archivo: `AuthShell`, `StudentSidebarV3`, `Landing`, `Home`, `ConsentRejected`, el escudo (`UmbAvatar` y quienes lo importan), `constants/auth.ts` y las pantallas que lo usan (registro, inicio de sesión, recuperación, portada) con el hook de los dominios, y `lineasDeRespaldo.ts`
- [ ] 9.3 Vaciar `PENDIENTES_DE_LA_FASE_2` y comprobar que la prueba que vigila lo exige
- [ ] 9.4 vitest, tsc, eslint, build; el trinquete de ortografía; e2e con el cerrojo (los textos de la interfaz no cambian)
- [ ] 9.5 Recuento de apariciones después, y el informe de la fase 2
