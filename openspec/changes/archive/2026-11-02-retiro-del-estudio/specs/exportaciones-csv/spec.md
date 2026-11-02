## MODIFIED Requirements

### Requirement: Ningún CSV lleva datos del check-in
`GET /admin/metrics/export.csv` SHALL admitir solo las pestañas `usage`, `technical` y `safety`; con `tab=wellbeing` o con `tab=study` SHALL responder 422. Ninguna de esas exportaciones SHALL llevar el check-in. Los check-ins de la tesis salen de `backend/scripts/checkins_de_la_tesis.py`, al cierre.

#### Scenario: El CSV de Bienestar ya no existe
- **WHEN** el administrador pide el CSV con `tab=wellbeing`
- **THEN** recibe 422 y no se escribe ninguna fila `export_data`
- **Verificado por**: `backend/tests/test_checkin_fuera_del_panel.py::TestLoQueQueda::test_el_csv_de_bienestar_ya_no_existe`

#### Scenario: El CSV de Estudio ya no existe
- **WHEN** el administrador pide el CSV con `tab=study`
- **THEN** recibe 422 y no se escribe ninguna fila `export_data`
- **Verificado por**: `backend/tests/test_retiro_del_estudio.py::TestElCsvDeEstudio` (cambio `retiro-del-estudio`, decisión 63 del PO)

#### Scenario: Las demás pestañas siguen
- **WHEN** se piden los CSV de Uso, Rendimiento y Seguridad
- **THEN** cada uno tiene su cabecera de siempre
- **Verificado por**: `backend/tests/test_exportaciones_sin_clave.py`
