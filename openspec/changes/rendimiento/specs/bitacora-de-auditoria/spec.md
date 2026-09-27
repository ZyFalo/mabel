## MODIFIED Requirements

### Requirement: El listado y el CSV de la bitácora tienen un orden total
`AuditLogRepository.list_with_filters` SHALL ordenar por `created_at` descendente y desempatar por `id` descendente. Así, recorrer sus páginas entrega cada fila exactamente una vez aunque muchas compartan la misma marca de tiempo, algo que pasa siempre en las acciones en bloque porque `now()` devuelve en PostgreSQL la hora de inicio de la transacción. La exportación CSV SHALL recorrer la bitácora en ese mismo orden, pero por clave: lotes de 500 filas, cada uno a partir de la clave (`created_at`, `id`) de la última fila del anterior, desde un corte fijo tomado al empezar. No SHALL usar OFFSET ni contar filas por lote. SHALL entregar exactamente una vez cada fila anterior al corte que cumpla los filtros, y nada de lo escrito después del corte.

#### Scenario: La sentencia del listado desempata
- **WHEN** se construye la consulta del listado con cualquier combinación de filtros
- **THEN** su `ORDER BY` es `created_at DESC, id DESC`
- **Verificado por**: `backend/tests/test_orden_de_la_bitacora.py::test_el_listado_desempata_por_id`

#### Scenario: Las páginas del listado con la misma marca de tiempo
- **GIVEN** 250 filas con la misma `created_at` en una base PostgreSQL local
- **WHEN** se recorren las páginas del listado de 100 en 100
- **THEN** se obtienen 250 ids distintos, sin repetidos ni ausentes
- **Verificado por**: `backend/tests/postgres/test_exportaciones_por_clave.py::test_el_listado_por_paginas_da_cada_fila_una_vez` (marca `postgres`). Convierte en prueba la reproducción manual de la tarea 5.3 de `privacidad-y-auditoria`.

#### Scenario: La exportación recorre por clave
- **WHEN** se exporta la bitácora con cualquier combinación de filtros
- **THEN** ninguna sentencia lleva `OFFSET` ni `count(*)`; la primera pide 500 filas en el orden del listado, y cada una de las siguientes parte de la clave (`created_at`, `id`) de la última fila del lote anterior
- **Verificado por**: `backend/tests/test_exportaciones_sin_offset.py::test_la_bitacora_se_exporta_por_clave`

#### Scenario: La exportación con marcas de tiempo repetidas
- **GIVEN** 1 250 filas en PostgreSQL, 250 de ellas con la misma `created_at` y repartidas entre dos lotes
- **WHEN** se exporta la bitácora sin filtros
- **THEN** el CSV trae 1 250 ids distintos, en el orden del listado
- **Verificado por**: `backend/tests/postgres/test_exportaciones_por_clave.py::test_la_bitacora_se_exporta_entera_con_marcas_iguales` (marca `postgres`)

#### Scenario: Lo escrito durante la exportación
- **WHEN** se escriben filas en la bitácora mientras se exporta, o se pide un «hasta» anterior a hoy
- **THEN** todos los lotes usan el mismo corte, lo escrito después de empezar no entra y el corte no amplía el rango pedido
- **Verificado por**: `backend/tests/test_orden_de_la_bitacora.py::test_la_exportacion_no_ve_lo_que_se_escribe_mientras_tanto` y `::test_el_corte_no_amplia_un_rango_pedido`, adaptadas al método de la exportación por clave

#### Scenario: Guarda invertida
- **WHEN** se quita el desempate por `id` del listado, la exportación vuelve a OFFSET o su clave pierde el `id`
- **THEN** falla `test_el_listado_desempata_por_id`, `test_la_bitacora_se_exporta_por_clave` o `test_la_bitacora_se_exporta_entera_con_marcas_iguales`, según el caso
- **Verificado por**: mutación M8 de `privacidad-y-auditoria` y mutaciones M14 y M15 de este diseño
