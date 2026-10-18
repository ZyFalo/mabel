## ADDED Requirements

### Requirement: El diálogo de cambio de correo conoce todos los dominios que acepta el servidor
El diálogo «Cambiar correo» del panel SHALL comprobar el correo nuevo contra los dominios que la API de la institución devuelve (o, mientras no la tenga, contra los del archivo de la institución del cliente), y NO SHALL escribirlos. El texto del error SHALL nombrar todos ellos; con un solo dominio, SHALL seguir siendo «Tiene que ser un correo @academia.umb.edu.co.». El marcador del filtro «Actor» de la bitácora NO SHALL escribir el nombre de la universidad.

#### Scenario: Con dos dominios, el segundo vale
- **GIVEN** la API responde `email_domains: ["academia.umb.edu.co", "otra.edu.co"]`
- **WHEN** el administrador escribe `ana@otra.edu.co` y un motivo válido
- **THEN** el botón «Cambiar correo» se habilita y no aparece el error de dominio
- **Verificado por**: `frontend/src/components/admin/__pruebas__/cambio-de-correo-con-varios-dominios.test.tsx`

#### Scenario: Con un dominio, el texto es el de siempre
- **WHEN** el administrador escribe un correo de otro dominio
- **THEN** el error dice «Tiene que ser un correo @academia.umb.edu.co.»
- **Verificado por**: `frontend/src/components/admin/__pruebas__/cambio-de-correo-institucional.test.tsx` (sin cambios)

#### Scenario: El marcador del filtro de la bitácora
- **WHEN** se abre la bitácora
- **THEN** el campo «Actor» muestra «admin@umb o uuid», compuesto con el nombre corto de la institución
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/` (las pruebas existentes de la bitácora, sin cambios) y `backend/tests/test_institucion_en_un_sitio.py::TestElGuardian::test_ninguna_institucion_fuera_del_archivo_en_el_cliente`
