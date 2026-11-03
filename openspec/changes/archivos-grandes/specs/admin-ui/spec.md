## ADDED Requirements

### Requirement: Configuración conserva lo que hace cada bloque al partirse en secciones
La página `/admin/config` SHALL componer cinco secciones, cada una en su propio módulo de `components/admin/config/`: consentimiento, detección de riesgo, líneas de crisis, motor del modelo y estado del sistema.
- La página SHALL cargar `/admin/config` una vez, y volver a cargarlo cuando una sección guarde.
- Cada sección SHALL guardar solo sus claves.
- Con el bloqueo del estudio activo (`study_lock_enabled`), los controles de palabras de riesgo, umbral e interruptor de la detección SHALL quedar deshabilitados (`aria-disabled`).
- Reactivar la detección desde su aviso, que sigue disponible con el bloqueo, NO SHALL enviarse sin confirmar: el panel SHALL pedir confirmación y solo entonces SHALL enviar `guardrails_enabled` con `X-Study-Lock-Override: true`.
- Sin bloqueo, los cambios SHALL enviarse sin esa cabecera.

El bloqueo es una guarda de la integridad del estudio: impide cambiar la detección de riesgo mientras se recogen datos sin una decisión explícita.

#### Scenario: Cada sección guarda sus claves y la página relee
- **WHEN** el administrador guarda las palabras de riesgo, el umbral, las líneas de crisis o el motor del modelo
- **THEN** sale un `PATCH /admin/config/{clave}` solo con esa clave, y después la página vuelve a pedir `/admin/config`
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/configuracion-por-secciones.test.tsx`, casos «guardar las palabras de riesgo relee la configuración» y «guardar el umbral manda solo el umbral y relee la configuración»; las líneas de crisis, en `frontend/src/pages/admin/__pruebas__/editor-de-lineas-sos.test.tsx` (ya existente), y el motor del modelo, en `frontend/src/components/admin/__pruebas__/seccion-del-modelo.test.tsx` (ya existente)

#### Scenario: Versiones del consentimiento
- **WHEN** el administrador crea un borrador, lo publica o lo borra
- **THEN** se llama a `POST /admin/consent-versions`, a `POST /admin/consent-versions/{id}/publish` o a `DELETE /admin/consent-versions/{id}`, y la lista se recarga
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/configuracion-por-secciones.test.tsx`, caso «publicar una versión llama a su ruta y recarga la lista»

#### Scenario: Con el bloqueo del estudio
- **GIVEN** `study_lock_enabled` activo y la detección de riesgo apagada
- **WHEN** el administrador la reactiva desde su aviso
- **THEN** no sale ningún `PATCH` hasta que confirma en el diálogo; el que sale entonces lleva `X-Study-Lock-Override: true`; y los controles de palabras, umbral e interruptor están deshabilitados
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/configuracion-por-secciones.test.tsx`, casos «los controles de la detección quedan deshabilitados» y «reactivar desde el aviso no envía nada sin confirmar, y confirmado lleva la cabecera de anulación»

#### Scenario: Sin bloqueo
- **GIVEN** `study_lock_enabled` apagado
- **WHEN** el administrador guarda las palabras de riesgo
- **THEN** el `PATCH` sale sin confirmación y sin la cabecera de anulación
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/configuracion-por-secciones.test.tsx`, caso «sin bloqueo, guarda sin confirmar y sin la cabecera de anulación»

#### Scenario: El estado del sistema
- **WHEN** la consulta de `/admin/services-health` falla
- **THEN** la sección lo dice, en vez de pintar el estado como correcto
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/configuracion-por-secciones.test.tsx`, caso «avisa si no se pudo consultar, en vez de pintar el estado como correcto»

#### Scenario: Guarda invertida
- **WHEN** una sección deja de avisar a la página tras guardar, se invierte la condición del bloqueo, el reenvío confirmado pierde la cabecera o cambia la ruta de publicar una versión
- **THEN** falla el caso correspondiente
- **Verificado por**: mutaciones M6, M7, M8 y M9 del diseño
