# bitacora-de-auditoria Specification

## Purpose
Que la bitácora de auditoría se pueda leer y exportar entera y sin ambigüedad: su listado y su CSV tienen un orden total, por fecha e id. Nació en el cambio `privacidad-y-auditoria` (PER2-03).
## Requirements
### Requirement: El listado y el CSV de la bitácora tienen un orden total
`AuditLogRepository.list_with_filters` SHALL ordenar por `created_at` descendente y desempatar por `id` descendente. Así, recorrer todas las páginas, como hace la exportación CSV, SHALL entregar cada fila exactamente una vez aunque muchas compartan la misma marca de tiempo. Pasa siempre en las acciones en bloque, porque `now()` devuelve en PostgreSQL la hora de inicio de la transacción.

#### Scenario: La sentencia desempata
- **WHEN** se construye la consulta del listado con cualquier combinación de filtros
- **THEN** su `ORDER BY` es `created_at DESC, id DESC`
- **Verificado por**: `backend/tests/test_orden_de_la_bitacora.py::test_el_listado_desempata_por_id`

#### Scenario: Filas con la misma marca de tiempo
- **GIVEN** 250 filas con la misma `created_at` en una base PostgreSQL local
- **WHEN** se recorren las páginas de 100 en 100, como la exportación
- **THEN** se obtienen 250 ids distintos, sin repetidos ni ausentes
- **Verificado por**: reproducción contra Postgres local (tarea 5.3), porque los dobles de prueba no ejecutan `ORDER BY` ni `OFFSET`

#### Scenario: Guarda invertida
- **WHEN** se quita el desempate por `id`
- **THEN** falla `test_el_listado_desempata_por_id`, y la reproducción vuelve a dar repetidos o ausentes
- **Verificado por**: mutación M8 del diseño

