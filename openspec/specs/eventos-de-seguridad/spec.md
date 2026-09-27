# eventos-de-seguridad Specification

## Purpose
Que la bandeja de eventos de seguridad hable un solo idioma y guarde solo lo necesario: un vocabulario único para los estados de un evento y un tope de longitud para las notas de revisión. Nació en el cambio `privacidad-y-auditoria`.
## Requirements
### Requirement: Un solo vocabulario para los estados de un evento de seguridad
Los estados `active`, `reviewed` y `resolved` de un evento de seguridad SHALL mostrarse como «Sin revisar», «Revisado» y «Resuelto» en toda pantalla del panel que muestre eventos: la cola de crisis y el Resumen. El mapa SHALL declararse en un único módulo del frontend. NO SHALL incluir estados de otros dominios, como los de Reportes (`open`, `triaged`, `dismissed`), que conservan su propio vocabulario.

#### Scenario: El mismo evento en las dos pantallas
- **GIVEN** un evento en estado `reviewed` y otro en estado `active`
- **WHEN** se muestran en la cola de crisis y en el widget de últimas conversaciones con eventos del Resumen
- **THEN** las dos pantallas dicen «Revisado» y «Sin revisar»
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/estados-de-eventos-en-el-panel.test.tsx`

#### Scenario: El mapa no mezcla dominios
- **WHEN** se lee el módulo del vocabulario de estados de eventos
- **THEN** solo contiene `active`, `reviewed` y `resolved`
- **Verificado por**: `frontend/src/constants/__pruebas__/estados-de-eventos.test.ts`

#### Scenario: Guarda invertida
- **WHEN** el Resumen vuelve a usar un mapa propio que dice «En revisión» para `reviewed`
- **THEN** falla la prueba de las dos pantallas
- **Verificado por**: mutación M9 del diseño

### Requirement: Las notas de revisión tienen un tope de longitud
`SafetyEventStatusUpdate.notes` y `ReportStatusUpdate.notes` SHALL aceptar como máximo 2 000 caracteres y responder 422 por encima, sin llegar al servicio (decisión del PO del 2026-09-26: el mismo tope para eventos y reportes). Los campos de notas de la cola de crisis y de Reportes SHALL impedir escribir más allá de ese tope. Las notas se acumulan en la fila del evento (`payload.admin_notes`) o del reporte y no tenían límite alguno.

#### Scenario: Nota en el límite
- **WHEN** el revisor o el administrador cambian el estado de un evento con una nota de 2 000 caracteres
- **THEN** el cambio se acepta
- **Verificado por**: `backend/tests/test_notas_de_revision.py::test_una_nota_de_2000_caracteres_se_acepta`

#### Scenario: Nota por encima del límite
- **WHEN** la nota de un evento o de un reporte tiene 2 001 caracteres
- **THEN** la petición recibe 422 y el servicio no llega a ejecutarse, así que el evento o el reporte no cambian
- **Verificado por**: `backend/tests/test_notas_de_revision.py::test_una_nota_de_mas_de_2000_caracteres_se_rechaza` y `::test_la_ruta_rechaza_la_nota_de_mas_sin_tocar_el_evento`, parametrizadas por evento y reporte

#### Scenario: El formulario respeta el tope
- **WHEN** se escribe en el campo de notas de la cola o de Reportes
- **THEN** el campo no admite más de 2 000 caracteres
- **Verificado por**: los casos «el campo de notas de la cola no admite más de 2 000 caracteres» y «el de Reportes, tampoco» en `frontend/src/pages/admin/__pruebas__/estados-de-eventos-en-el-panel.test.tsx`

#### Scenario: Guarda invertida
- **WHEN** se quita `max_length` de uno de los dos schemas, o `maxLength` de uno de los dos campos
- **THEN** falla la prueba de ese caso
- **Verificado por**: mutaciones M10 y M12 del diseño

