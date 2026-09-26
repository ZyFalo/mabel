## 1. Verificar los hallazgos contra el código actual

- [x] 1.1 Confirmar en `.github/workflows/ci.yml` que el `env:` solo está en el paso «La aplicación arranca», y en `backend/app/core/config.py` que `DATABASE_URL` no tiene valor por defecto (R2-2)
- [x] 1.2 Reproducir el fallo: clonar `HEAD` en el scratchpad sin `.env`, instalar dependencias y ejecutar los pasos del job; anotar los errores de recolección y el código de salida. **2026-09-25**: 22 errores de recolección, código 2
- [x] 1.3 Confirmar las guardas y sus líneas: `_reveals_identity` (`safety_events_router.py:48`, usos en `:81` y `:178`), la fila `view_student_identity` (`safety_events_service.py:212`), `require_consent` (`middleware/auth.py:96`), la revocación (`consent_service.py:143`) y `_scope_allows_retention` (`history_service.py:56`)
- [x] 1.4 Aplicar M1, M4 y M9 una vez cada una y confirmar que hoy la suite queda en verde (el hallazgo es real); restaurar y comprobar con `cmp`. **2026-09-25**: las tres dejan 595 en verde; restauradas idénticas

## 2. CI de backend y lint (R2-2)

- [x] 2.1 Mover `JWT_SECRET` y `DATABASE_URL` al nivel del job `backend`, con los mismos valores ficticios; cambiar el lint a `ruff check app tests scripts`; añadir `--max-warnings=20` al paso ESLint
- [x] 2.2 Reproducir el job en la copia limpia: pytest recolecta todo y pasa; `ruff check app tests scripts` limpio. **2026-09-25**: en la copia limpia, `ruff` limpio, 595 pasan y la aplicación arranca, con Python 3.14 y 3.11 (entorno de `uv`)
- [x] 2.3 Mutación: devolver el `env:` al paso y comprobar que la copia limpia vuelve a fallar con código 2; restaurar. **2026-09-25**: sin las variables del job, la copia limpia vuelve a fallar con 22 errores y código 2 en 3.14 y en 3.11
- [x] 2.4 Comprobar localmente que un aviso de ESLint añadido a propósito y un error de ruff en `scripts/` hacen fallar sus pasos; retirar ambos. **2026-09-25**: ESLint sale con código 1 («too many warnings (maximum: 20)») con un efecto sin dependencia en un archivo temporal; ruff sale con código 1 con un import sin uso en `scripts/`; ambos retirados
- [x] 2.5 Corregir en `CLAUDE.md` y `docs/TESTING_STRATEGY.md` lo que digan del CI, en el mismo commit

## 3. Guardas de identidad (R2-3 / Q-1)

- [x] 3.1 Escribir `backend/tests/test_identidad_en_la_cola_de_crisis.py` con los cuatro casos del spec `privacidad-d29`, atravesando la ruta real con los dobles de `tests/support.py`. **2026-09-25**: 6 casos (añadidos el PATCH del revisor y la consulta sin nadie que revelar)
- [x] 3.2 Suites completas en verde
- [x] 3.3 Mutaciones M1, M2 y M3: cada una hace fallar su prueba con el mensaje esperado; restaurar y `cmp`. **2026-09-25**: M1 → 2 fallan («el administrador recibió la identidad…», «el PATCH le devolvió la identidad…»); M2 (listado y PATCH) → 1 cada una; M3 → 1 («…hubo 0»); restauradas idénticas

## 4. Guardas de consentimiento (R2-3 / CAL2-02)

- [x] 4.1 Escribir `backend/tests/test_puerta_de_consentimiento.py` con los cuatro casos del spec `consent-backend`, con `require_consent` parametrizado por cada estado distinto de `ok`. **2026-09-25**: 12 casos, con contrapruebas y el cableado de `solo_uso` en `apply_history_toggle_off`
- [x] 4.2 Suites completas en verde
- [x] 4.3 Mutaciones M4 a M7; restaurar y `cmp`. **2026-09-25**: M4 → 3 fallan («…pasó la puerta»); M5 → 1; M6 → 1; M7 → 2 (función y cableado); restauradas idénticas

## 5. Cableado de exportaciones, riesgo, título e imagen (CAL2-05, SEG2-03)

- [x] 5.1 Escribir `backend/tests/test_exportaciones_sin_clave.py` (parametrizada por las cuatro rutas), `TestCableadoDelRiesgo` en `test_limites_de_intentos.py` con el `es_de_riesgo` real y el detector de pruebas, y `backend/tests/test_titulo_sin_historial.py`. **2026-09-25**: 8 casos de exportación (sin clave y contraprueba con clave, en las cuatro rutas), 2 de cableado del riesgo (el `es_de_riesgo` real con el detector real, y su contraprueba de crisis) y 2 del título (sin historial y su contraprueba)
- [x] 5.2 Excluir `backend/scripts/token_de_prueba.py` en `.dockerignore`; escribir `backend/tests/test_despliegue.py` y los dos casos de `main()` en `test_token_de_prueba.py`; si hay Docker, construir la imagen y comprobar que el archivo no está; comprobar que ningún módulo de `app/` lo importa. **2026-09-25**: exclusión en `.dockerignore`; Docker está instalado pero su daemon apagado, así que se verificó con el comparador de patrones de la biblioteca oficial `docker` para Python: el emisor queda fuera, el cron dentro, y sin la regla nueva el emisor entraría; ningún módulo de `app/` lo importa **Ampliado el 2026-09-26** tras la revisión: `.dockerignore` como lista de permitidos (solo `__init__.py`, `seed_admin.py` y el cron).
- [x] 5.3 Suites completas en verde. **2026-09-25**: 629 pasan
- [x] 5.4 Mutaciones M8 (una por ruta), M9, M10, M11 y M12; restaurar y `cmp`. **2026-09-25**: M8 cae en cada una de las cuatro rutas («…empezó sin clave de seudónimos»); M9 («el router no consultó el detector real»); M10 cae en la prueba nueva y, de rebote, en una existente; M11 y M12 («se llegó a emitir un token»); restauradas idénticas

## 6. Listados del panel (PER2-06)

- [x] 6.1 Añadir a `frontend/src/hooks/__pruebas__/listado-admin.test.tsx` el caso de dos peticiones que se cruzan
- [x] 6.2 vitest, tsc y ESLint en verde; mutación M13; restaurar y `cmp`. **2026-09-25**: M13 hace caer justo el caso nuevo («la respuesta vieja pisó a la nueva»); restaurada idéntica

## 7. Cierre

- [x] 7.1 Suites completas: pytest, vitest, tsc, ESLint con techo y build (sin e2e: no se toca interfaz). **2026-09-25**: 629 pytest, 372 vitest, tsc, ESLint con techo (código 0), Prettier y build en verde; `ruff check app tests scripts` limpio
- [x] 7.2 Actualizar `docs/TESTING_STRATEGY.md` con los recuentos nuevos y `docs/PLAN_DE_MITIGACION_2026-09-24.md` con el estado de los hallazgos
- [x] 7.3 Revisión de código de alto esfuerzo sobre lo preparado y resolución de sus hallazgos
  - **La revisión del 2026-09-25 encontró 10 puntos; verificados y resueltos el 2026-09-26.** Validación: M14 y M15 (borrar frente a ocultar), M16 (exportación nueva sin cubrir) y D1-D4 (`.dockerignore`) caen con su motivo; el comparador coincide con `docker-py` en 52 937 archivos; 639 pytest y la copia limpia en 3.11 y 3.14. Los diez:
    1. El doble de `apply_history_toggle_off` no devuelve sesiones y sale antes del `DELETE`: la prueba de `solo_uso` no comprueba que se borre. Arreglo: un doble con una sesión que registre las sentencias; afirmar `Delete` sobre `sessions` con `solo_uso` y `Update` de `hidden_at` sin `Delete` con retención; mutación que cambie el `delete` por un `update`.
    2. Otros guiones sin guardas viajan en la imagen (`smoke_*`, `create_db.py`, `banco_de_prompts.py`, `_banco_salidas`). Arreglo: lista de permitidos en `.dockerignore` (`backend/scripts/*` y reincluir `__init__.py`, `seed_admin.py`, `redact_old_message_ids.py`, `*.md`); ampliar el requisito `despliegue`.
    3. y 4. `test_despliegue.py` compara cadenas: no ve otras formas de excluir el cron ni negaciones amplias. Arreglo: un comparador con la semántica de Docker (la última regla gana; `*`, `**`, directorios), contrastado con `docker.utils.build.exclude_paths`; recorrer los archivos reales de `scripts/`; comprobar que todo guion citado en el CMD del `Dockerfile` y en `railway.cron.toml` está permitido.
    5. Las rutas de exportación son una lista fija. Arreglo: una prueba que recorra los routers como `test_role_guards` y exija que toda ruta `…export.csv` esté cubierta.
    6. La aserción de la bitácora en la cola de crisis y reportes vigila solo que nadie adelante la escritura al cuerpo de la ruta: precisarlo en la docstring.
    7. `test_despliegue.py` debe omitirse (`pytest.skip`) si no existe `.dockerignore` (dentro de la imagen).
    8. `CLAUDE.md`: el comando de lint del backend a `ruff check app tests scripts`, y el formato solo sobre los archivos tocados.
    9. `--max-warnings=20` es un techo, no un trinquete: precisar el comentario del CI, `TESTING_STRATEGY.md` y el spec (quien arregle avisos baja el techo en el mismo commit).
    10. `peticion()` copiada cuatro veces y ya divergente: una sola en `tests/support.py`, usada por las cuatro baterías.
- [x] 7.4 Commit en `release/testing` y push. **2026-09-26**: `1261273`, empujado a las 06:08; `6943faa` (solo documentos) después
- [x] 7.5 **(PO)** Confirmar en GitHub Actions que los jobs `backend` (3.11 y 3.14) y `frontend` están en verde. **2026-09-26**: la ejecución #82 (`1261273`) y la de `6943faa`, en verde los cuatro jobs; leído en Actions desde el navegador del PO. El rojo que vio el PO era `master` (`cf1f612`, #81: «collected 94 items / 22 errors», el propio R2-2)
- [x] 7.6 **(PO)** Pedir el merge a `master` cuando quiera; tras el despliegue, comprobar que la aplicación arranca y responde en `/api/v1/health`. **2026-09-26**: merge `f129867` (acordado: «integrar ① cuando el CI esté en verde»); el CI de `master` vuelve a verde por primera vez desde el 15 de septiembre; Railway lo marca «Active» en `mabel-app / production`; `/api/v1/health` 200 `ok`, la SPA y su JS 200. Como el `CMD` encadena `alembic upgrade head` y `seed_admin.py` antes de uvicorn, que arranque confirma también que la lista de permitidos deja pasar lo que ejecuta
