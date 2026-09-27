## ADDED Requirements

### Requirement: El CI falla si el contrato publicado o los tipos generados quedan desfasados
El job `backend` SHALL fallar, en Python 3.11 y en 3.14, cuando el documento que genera la aplicación difiere de `frontend/src/api/generado/openapi.json`. Lo hace porque `test_el_contrato_publicado_coincide_con_la_aplicacion` es parte de la suite que ya corre.

El job `frontend` SHALL ejecutar `npm run api:comprobar` después de `npm ci` y antes de `npx tsc --noEmit`. Ese paso SHALL fallar cuando `frontend/src/api/generado/esquema.ts` no corresponde al contrato publicado. En el mismo job, un consumidor de un campo retirado SHALL hacer fallar `tsc`. Ningún requisito existente de esta capacidad cambia.

#### Scenario: Un cambio de la API sin exportar el contrato
- **GIVEN** un modelo de respuesta cambiado sin volver a exportar `openapi.json`
- **WHEN** corren los pasos del job `backend` en una copia limpia, con Python 3.11 y con 3.14
- **THEN** el paso de pruebas falla en la prueba del contrato
- **Verificado por**: `backend/tests/test_contrato_publicado.py::test_el_contrato_publicado_coincide_con_la_aplicacion`, y la reproducción del job de la tarea 7.2

#### Scenario: El contrato exportado y los tipos sin regenerar
- **GIVEN** `openapi.json` regenerado y `esquema.ts` sin regenerar
- **WHEN** corren los pasos del job `frontend` en una copia limpia
- **THEN** falla el paso `npm run api:comprobar`, antes de llegar a `tsc`
- **Verificado por**: la reproducción del job de la tarea 7.2 y la mutación M22 del diseño

#### Scenario: El paso está en el job
- **WHEN** se lee `.github/workflows/ci.yml`
- **THEN** el job `frontend` tiene un paso que ejecuta `npm run api:comprobar` después de `npm ci` y antes de `npx tsc --noEmit`
- **Verificado por**: `backend/tests/test_contrato_publicado.py::test_el_ci_comprueba_el_contrato_y_los_tipos`, que lee el flujo como ya hace `test_dependencias_fijadas.py`

#### Scenario: Guarda invertida
- **WHEN** alguien quita el paso del job `frontend` o lo mueve detrás de `tsc`
- **THEN** falla la prueba que lee el flujo
- **Verificado por**: mutación M25 del diseño
