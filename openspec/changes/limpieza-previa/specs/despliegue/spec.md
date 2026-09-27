## ADDED Requirements

### Requirement: El panel dice con qué commit se construyó la app
La fila «Versión de la app» de Configuración → Estado del sistema SHALL enseñar el hash corto (7 caracteres) del commit con el que se construyó el frontend desplegado, y «compilación local» cuando el build no lo recibió. NO SHALL enseñar un número de versión inventado. El `Dockerfile` SHALL declarar `ARG RAILWAY_GIT_COMMIT_SHA` en la etapa del frontend, antes del build, y SHALL pasarle `VITE_APP_VERSION` a `npm run build` en la misma orden. Railway solo entrega sus variables a un build con Dockerfile si la etapa las declara. Decisión 7.4 del PO, 2026-09-26; hasta el 2026-09-27 la fila decía siempre «0.1.0».

#### Scenario: El build recibe el hash del commit
- **GIVEN** la etapa `frontend-build` del `Dockerfile`
- **WHEN** se leen sus líneas
- **THEN** `ARG RAILWAY_GIT_COMMIT_SHA` va antes de la orden que ejecuta `npm run build`
- **AND** esa orden es `RUN VITE_APP_VERSION="…RAILWAY_GIT_COMMIT_SHA…" npm run build`, sin `;` ni `&&` entre la variable y npm
- **Verificado por**: `backend/tests/test_despliegue.py::test_el_build_del_frontend_recibe_el_hash_del_commit`

#### Scenario: Configuración pinta el hash corto
- **GIVEN** un build con `VITE_APP_VERSION=d0beb8f`
- **WHEN** se pinta Configuración
- **THEN** la fila «Versión de la app» dice `d0beb8f`, y en ningún sitio «0.1.0»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/version-en-configuracion.test.tsx` y `frontend/src/utils/__pruebas__/version-de-la-app.test.ts`

#### Scenario: Sin hash lo dice
- **GIVEN** un build sin `VITE_APP_VERSION`, como en local o en el CI
- **WHEN** se pinta Configuración
- **THEN** la fila dice «compilación local»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/version-en-configuracion.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** el `ARG` va después del build, o la variable se separa de npm con `;` o `&&`, o la fila pinta otra cosa, o vuelve el «0.1.0»
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones M-7.4a a M-7.4d y R-3a a R-4b (`tasks.md`, grupo 7)
