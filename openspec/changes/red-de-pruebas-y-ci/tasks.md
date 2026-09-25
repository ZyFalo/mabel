## 1. Verificar los hallazgos contra el código actual

- [ ] 1.1 Confirmar en `.github/workflows/ci.yml` que el `env:` solo está en el paso «La aplicación arranca», y en `backend/app/core/config.py` que `DATABASE_URL` no tiene valor por defecto (R2-2)
- [ ] 1.2 Reproducir el fallo: clonar `HEAD` en el scratchpad sin `.env`, instalar dependencias y ejecutar los pasos del job; anotar los errores de recolección y el código de salida
- [ ] 1.3 Confirmar las guardas y sus líneas: `_reveals_identity` (`safety_events_router.py:48`, usos en `:81` y `:178`), la fila `view_student_identity` (`safety_events_service.py:212`), `require_consent` (`middleware/auth.py:96`), la revocación (`consent_service.py:143`) y `_scope_allows_retention` (`history_service.py:56`)
- [ ] 1.4 Aplicar M1, M4 y M9 una vez cada una y confirmar que hoy la suite queda en verde (el hallazgo es real); restaurar y comprobar con `cmp`

## 2. CI de backend y lint (R2-2)

- [ ] 2.1 Mover `JWT_SECRET` y `DATABASE_URL` al nivel del job `backend`, con los mismos valores ficticios; cambiar el lint a `ruff check app tests scripts`; añadir `--max-warnings=20` al paso ESLint
- [ ] 2.2 Reproducir el job en la copia limpia: pytest recolecta todo y pasa; `ruff check app tests scripts` limpio
- [ ] 2.3 Mutación: devolver el `env:` al paso y comprobar que la copia limpia vuelve a fallar con código 2; restaurar
- [ ] 2.4 Comprobar localmente que un aviso de ESLint añadido a propósito y un error de ruff en `scripts/` hacen fallar sus pasos; retirar ambos
- [ ] 2.5 Corregir en `CLAUDE.md` y `docs/TESTING_STRATEGY.md` lo que digan del CI, en el mismo commit

## 3. Guardas de identidad (R2-3 / Q-1)

- [ ] 3.1 Escribir `backend/tests/test_identidad_en_la_cola_de_crisis.py` con los cuatro casos del spec `privacidad-d29`, atravesando la ruta real con los dobles de `tests/support.py`
- [ ] 3.2 Suites completas en verde
- [ ] 3.3 Mutaciones M1, M2 y M3: cada una hace fallar su prueba con el mensaje esperado; restaurar y `cmp`

## 4. Guardas de consentimiento (R2-3 / CAL2-02)

- [ ] 4.1 Escribir `backend/tests/test_puerta_de_consentimiento.py` con los cuatro casos del spec `consent-backend`, con `require_consent` parametrizado por cada estado distinto de `ok`
- [ ] 4.2 Suites completas en verde
- [ ] 4.3 Mutaciones M4 a M7; restaurar y `cmp`

## 5. Cableado de exportaciones, riesgo, título e imagen (CAL2-05, SEG2-03)

- [ ] 5.1 Escribir `backend/tests/test_exportaciones_sin_clave.py` (parametrizada por las cuatro rutas), `TestCableadoDelRiesgo` en `test_limites_de_intentos.py` con el `es_de_riesgo` real y el detector de pruebas, y `backend/tests/test_titulo_sin_historial.py`
- [ ] 5.2 Excluir `backend/scripts/token_de_prueba.py` en `.dockerignore`; escribir `backend/tests/test_despliegue.py` y los dos casos de `main()` en `test_token_de_prueba.py`; si hay Docker, construir la imagen y comprobar que el archivo no está; comprobar que ningún módulo de `app/` lo importa
- [ ] 5.3 Suites completas en verde
- [ ] 5.4 Mutaciones M8 (una por ruta), M9, M10, M11 y M12; restaurar y `cmp`

## 6. Listados del panel (PER2-06)

- [ ] 6.1 Añadir a `frontend/src/hooks/__pruebas__/listado-admin.test.tsx` el caso de dos peticiones que se cruzan
- [ ] 6.2 vitest, tsc y ESLint en verde; mutación M13; restaurar y `cmp`

## 7. Cierre

- [ ] 7.1 Suites completas: pytest, vitest, tsc, ESLint con techo y build (sin e2e: no se toca interfaz)
- [ ] 7.2 Actualizar `docs/TESTING_STRATEGY.md` con los recuentos nuevos y `docs/PLAN_DE_MITIGACION_2026-09-24.md` con el estado de los hallazgos
- [ ] 7.3 Revisión de código de alto esfuerzo sobre lo preparado y resolución de sus hallazgos
- [ ] 7.4 Commit en `release/testing` y push
- [ ] 7.5 **(PO)** Confirmar en GitHub Actions que los jobs `backend` (3.11 y 3.14) y `frontend` están en verde
- [ ] 7.6 **(PO)** Pedir el merge a `master` cuando quiera; tras el despliegue, comprobar que la aplicación arranca y responde en `/api/v1/health`
