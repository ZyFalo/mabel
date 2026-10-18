## ADDED Requirements

### Requirement: El evento de la segunda capa no lleva texto y se lee en palabras
El evento que deja la segunda capa SHALL ser un `risk_detected` con `payload = {"filter": "derivacion", "severity": 5, "senales": [...], "lineas_nombradas": [...], "message_id": null}`: las señales del protocolo de crisis que dio Mabel (`linea`, `intencion`, `lugar`, `compania`) y los números de las líneas que nombró. NO SHALL llevar ninguna palabra del mensaje del estudiante ni de la respuesta de Mabel. El administrador SHALL recibir `filter`, `severity`, `senales` y `lineas_nombradas`, y nada más del `payload`. La cola SHALL nombrar en palabras el valor `derivacion`, cada señal y las líneas, sin enseñar los identificadores en crudo.

#### Scenario: Lo que guarda
- **WHEN** la segunda capa registra un turno
- **THEN** el `payload` tiene exactamente esas cinco claves, y ni el mensaje ni la respuesta aparecen en él
- **Verificado por**: `backend/tests/test_deteccion_en_dos_capas.py::TestElTurno::test_una_derivacion_sin_claves_deja_un_evento_y_abre_el_panel` y `::test_el_evento_no_lleva_texto_del_estudiante_ni_de_mabel`

#### Scenario: Lo que ve el administrador
- **WHEN** el administrador recibe un evento de la segunda capa
- **THEN** su `payload` trae `severity`, `filter`, `senales` y `lineas_nombradas`, sin `message_id`, sin estudiante y sin conversación
- **Verificado por**: `backend/tests/test_deteccion_en_dos_capas.py::test_el_administrador_ve_la_derivacion_sin_llaves`

#### Scenario: Lo que lee revisión clínica
- **WHEN** revisión clínica abre la conversación de un evento de la segunda capa
- **THEN** lee «en la respuesta de Mabel, que pasó a su protocolo de crisis», qué hizo Mabel en palabras y las líneas que nombró
- **Verificado por**: vitest `frontend/src/pages/admin/__pruebas__/derivacion-en-la-cola.test.tsx`

#### Scenario: Gravedad
- **WHEN** el umbral del panel SOS está en 5
- **THEN** la segunda capa abre el panel igual: su gravedad es 5, la de una clave crítica
- **Verificado por**: `backend/tests/test_deteccion_en_dos_capas.py::TestElTurno::test_con_el_umbral_mas_alto_el_panel_se_abre_igual`

#### Scenario: Guarda invertida
- **WHEN** el evento guarda la respuesta, baja de gravedad, el administrador deja de recibir `senales` o la cola pierde el nombre de la derivación
- **THEN** falla la prueba del caso afectado
- **Verificado por**: mutaciones B1-M14, B1-M15, B1-M16 y B1-M20 del diseño
