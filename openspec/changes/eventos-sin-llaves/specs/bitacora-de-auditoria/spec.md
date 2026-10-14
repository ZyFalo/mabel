## ADDED Requirements

### Requirement: La bitácora no le entrega al administrador el texto de una nota de revisión
En el listado y en el CSV de la bitácora, una fila `review_safety_event` SHALL llegar al administrador sin el texto de la nota: la clave `notes` de sus `details` se sustituye por `notes_present`, que dice si hubo nota. La fila guardada NO SHALL modificarse.

#### Scenario: El listado y el CSV, sin el texto
- **GIVEN** una fila `review_safety_event` cuya nota nombra a un estudiante
- **WHEN** el administrador lista la bitácora, o la exporta
- **THEN** la fila llega con `notes_present: true`, el nombre no aparece, y el estado y el estado anterior siguen ahí
- **Verificado por**: `backend/tests/test_bitacora_para_el_administrador.py` (casos nuevos de la nota de revisión)

#### Scenario: Sin nota, lo dice
- **WHEN** la revisión se hizo sin nota
- **THEN** la fila llega con `notes_present: false`
- **Verificado por**: `backend/tests/test_bitacora_para_el_administrador.py`

#### Scenario: Guarda invertida
- **WHEN** el filtro de la bitácora deja pasar la clave `notes`
- **THEN** caen las dos pruebas
- **Verificado por**: mutación (`tasks.md`, grupo 4)
