## MODIFIED Requirements

### Requirement: La imagen de producción solo lleva los guiones que producción ejecuta
El `.dockerignore` SHALL tratar `backend/scripts/` como lista de permitidos: a la imagen solo van `__init__.py`, `seed_admin.py` (CMD del `Dockerfile`), `redact_old_message_ids.py` (cron de `railway.cron.toml`) y `resumen_diario_al_revisor.py` (cron de `railway.resumen-diario.toml`). Las herramientas de desarrollo —el emisor de tokens sin contraseña, los smoke tests que crean y borran cuentas, el banco de prompts y sus salidas— NO SHALL viajar en la imagen, y un guion nuevo SHALL quedar fuera por defecto. Los archivos siguen en el repositorio.

#### Scenario: Qué viaja
- **WHEN** se evalúa cada archivo real de `backend/scripts/` con la semántica de Docker (la última regla que casa gana, `*` no cruza directorios, `**` sí, un directorio excluido excluye su contenido)
- **THEN** solo quedan dentro los cuatro permitidos
- **Verificado por**: `backend/tests/test_despliegue.py::test_solo_viajan_los_guiones_que_ejecuta_produccion` y `::test_el_emisor_de_tokens_no_viaja`; el comparador se contrastó con `docker.utils.build.exclude_paths` sobre los 52 937 archivos del repositorio, sin discrepancias

#### Scenario: Lo que ejecuta producción está permitido
- **WHEN** el CMD del `Dockerfile` o cualquier `railway*.toml` usan un guion
- **THEN** ese guion no queda fuera de la imagen; si quedara, el contenedor no arrancaría
- **Verificado por**: `backend/tests/test_despliegue.py::test_lo_que_ejecuta_produccion_esta_permitido`, que lee todos los `railway*.toml` de la raíz y exige encontrar, entre los guiones que usan, el del resumen diario

#### Scenario: Guarda invertida
- **WHEN** se quita la lista de permitidos (D1), se añade al final una negación amplia como `!backend/scripts/*.py` (D2), se quita el permiso del cron de retención (D3), se añade `backend/scripts/**` (D4) o se quita el permiso del resumen diario (B3-M27)
- **THEN** falla al menos una de las tres pruebas, con el motivo
- **Verificado por**: mutaciones D1 a D4 del diseño de `red-de-pruebas-y-ci` y B3-M27 del diseño de `resumen-diario-al-revisor`
