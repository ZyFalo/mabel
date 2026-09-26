# despliegue Specification

## Purpose
Qué lleva la imagen de producción y cómo se construye: solo lo que producción ejecuta, instalado desde versiones fijadas. Creada al archivar `red-de-pruebas-y-ci` (2026-09-26).

## Requirements
### Requirement: La imagen de producción solo lleva los guiones que producción ejecuta
El `.dockerignore` SHALL tratar `backend/scripts/` como lista de permitidos: a la imagen solo van `__init__.py`, `seed_admin.py` (CMD del `Dockerfile`) y `redact_old_message_ids.py` (cron de `railway.cron.toml`). Las herramientas de desarrollo —el emisor de tokens sin contraseña, los smoke tests que crean y borran cuentas, el banco de prompts y sus salidas— NO SHALL viajar en la imagen, y un guion nuevo SHALL quedar fuera por defecto. Los archivos siguen en el repositorio.

#### Scenario: Qué viaja
- **WHEN** se evalúa cada archivo real de `backend/scripts/` con la semántica de Docker (la última regla que casa gana, `*` no cruza directorios, `**` sí, un directorio excluido excluye su contenido)
- **THEN** solo quedan dentro los tres permitidos
- **Verificado por**: `backend/tests/test_despliegue.py::test_solo_viajan_los_guiones_que_ejecuta_produccion` y `::test_el_emisor_de_tokens_no_viaja`; el comparador se contrastó con `docker.utils.build.exclude_paths` sobre los 52 937 archivos del repositorio, sin discrepancias

#### Scenario: Lo que ejecuta producción está permitido
- **WHEN** el CMD del `Dockerfile` o `railway.cron.toml` usan un guion
- **THEN** ese guion no queda fuera de la imagen; si quedara, el contenedor no arrancaría
- **Verificado por**: `backend/tests/test_despliegue.py::test_lo_que_ejecuta_produccion_esta_permitido`

#### Scenario: Guarda invertida
- **WHEN** se quita la lista de permitidos (D1), se añade al final una negación amplia como `!backend/scripts/*.py` (D2), se quita el permiso del cron (D3) o se añade `backend/scripts/**` (D4)
- **THEN** falla al menos una de las tres pruebas, con el motivo
- **Verificado por**: mutaciones D1 a D4 del diseño

### Requirement: El emisor de tokens de prueba se niega fuera de una máquina local
Las dos guardas de `main()` en `backend/scripts/token_de_prueba.py` (dominio público configurado y base de datos remota) SHALL tener prueba en su cableado, no solo como funciones sueltas.

#### Scenario: main() con un dominio público configurado
- **GIVEN** `CANONICAL_HOST` con un dominio
- **WHEN** se ejecuta `main()`
- **THEN** termina sin emitir ningún token
- **Verificado por**: `backend/tests/test_token_de_prueba.py::test_main_se_niega_con_dominio_publico`

#### Scenario: main() con una base remota
- **GIVEN** `DATABASE_URL` apuntando a un host que no es local
- **WHEN** se ejecuta `main()`
- **THEN** termina sin emitir ningún token
- **Verificado por**: `backend/tests/test_token_de_prueba.py::test_main_se_niega_con_base_remota`

#### Scenario: Guarda invertida
- **WHEN** se quita cualquiera de las dos comprobaciones de `main()`
- **THEN** falla su prueba con «se llegó a emitir un token»
- **Verificado por**: mutaciones M11 y M12 del diseño

