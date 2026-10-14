## ADDED Requirements

### Requirement: La bitácora no le entrega al administrador el texto de una nota de revisión
En el listado de la bitácora, una fila de revisión de un evento escrita por revisión clínica SHALL llegar al administrador sin el texto de la nota: la clave `notes` de sus `details` se sustituye por `notes_present`, que dice si hubo nota. La que escribió un administrador SHALL entregarse. La fila guardada NO SHALL modificarse. El CSV de la bitácora no exporta `details`.

#### Scenario: El texto de la nota clínica no sale
- **GIVEN** una fila de revisión de un evento, de revisión clínica, cuya nota nombra a un estudiante
- **WHEN** el administrador lista la bitácora
- **THEN** la fila llega con `notes_present: true`, el nombre no aparece, y el estado y el estado anterior siguen ahí
- **Verificado por**: `backend/tests/test_bitacora_para_el_administrador.py::TestLasNotasDeLaRevision::test_el_texto_de_la_nota_clinica_no_sale`, `::test_dice_que_hubo_nota_y_conserva_lo_demas`

#### Scenario: Sin nota, lo dice
- **WHEN** la revisión se hizo sin nota, con una vacía o con una de solo espacios
- **THEN** la fila llega con `notes_present: false`
- **Verificado por**: `TestLasNotasDeLaRevision::test_sin_nota_lo_dice`

#### Scenario: Lo que no es una nota clínica no se toca
- **WHEN** la nota la escribió un administrador al marcar un evento, o es la de un reporte
- **THEN** llega con su texto
- **Verificado por**: `TestLasNotasDeLaRevision::test_la_nota_de_un_administrador_si_sale`, `::test_las_notas_de_un_reporte_no_se_tocan`

#### Scenario: Guardas invertidas
- **WHEN** el filtro deja pasar la nota clínica, u oculta también la del administrador
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones A2-M18 y A2-M19 (`tasks.md`, grupo 4)
