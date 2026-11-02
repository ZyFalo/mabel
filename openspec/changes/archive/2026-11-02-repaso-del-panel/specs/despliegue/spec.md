## MODIFIED Requirements

### Requirement: El panel dice con qué commit se construyó la app
La versión de la app SHALL declararse una vez por lado: `version` en `frontend/package.json` y `APP_VERSION` en `backend/app/core/config.py`, iguales (1.0.0, decisión 26 del PO), y una prueba SHALL fallar si se separan. El backend SHALL decirla en `FastAPI(version=…)` y en `/api/v1/health`. El panel SHALL enseñarla junto al hash corto (7 caracteres) del commit con el que se construyó el frontend desplegado («1.0.0 · d0beb8f»), o junto a «compilación local» cuando el build no lo recibió, en dos sitios: la fila «Versión de la app» de Configuración → Estado del sistema y el pie del menú del panel. El `Dockerfile` SHALL declarar `ARG RAILWAY_GIT_COMMIT_SHA` en la etapa del frontend, antes del build, y SHALL pasarle `VITE_APP_VERSION` a `npm run build` en la misma orden.

#### Scenario: El build recibe el hash del commit
- **GIVEN** la etapa `frontend-build` del `Dockerfile`
- **WHEN** se leen sus líneas
- **THEN** `ARG RAILWAY_GIT_COMMIT_SHA` va antes de la orden que ejecuta `npm run build`, y esa orden es `RUN VITE_APP_VERSION="…RAILWAY_GIT_COMMIT_SHA…" npm run build`
- **Verificado por**: `backend/tests/test_despliegue.py::test_el_build_del_frontend_recibe_el_hash_del_commit`

#### Scenario: Los dos lados dicen la misma versión
- **WHEN** se comparan `frontend/package.json`, `APP_VERSION`, la app y `/api/v1/health`
- **THEN** los cuatro dicen `1.0.0`
- **Verificado por**: `backend/tests/test_version_de_la_app.py`

#### Scenario: Configuración pinta la versión y el hash
- **GIVEN** un build con `VITE_APP_VERSION=d0beb8f`
- **WHEN** se pinta Configuración
- **THEN** la fila «Versión de la app» dice `1.0.0 · d0beb8f`
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/version-en-configuracion.test.tsx` y `frontend/src/utils/__pruebas__/version-de-la-app.test.ts`

#### Scenario: Sin hash lo dice
- **GIVEN** un build sin `VITE_APP_VERSION`
- **WHEN** se pinta Configuración
- **THEN** la fila dice `1.0.0 · compilación local`
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/version-en-configuracion.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** el `ARG` va después del build, la variable se separa de npm, `APP_VERSION` deja de coincidir con `package.json`, o la fila pierde la versión
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones M-7.4a a M-7.4d de `limpieza-previa`, y D1P-M33 y D1P-M38 de `repaso-del-panel`
