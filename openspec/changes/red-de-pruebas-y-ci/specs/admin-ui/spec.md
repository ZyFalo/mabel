## ADDED Requirements

### Requirement: Los listados del panel descartan respuestas que llegan fuera de orden
`useListadoAdmin` SHALL mostrar siempre la respuesta de la petición más reciente. Una respuesta de una petición anterior que llegue después NO SHALL reemplazar lo que se muestra.

#### Scenario: Dos peticiones que se cruzan
- **GIVEN** un filtro cambiado dos veces seguidas
- **WHEN** la respuesta de la primera petición llega después que la de la segunda
- **THEN** el listado muestra los datos de la segunda
- **Verificado por**: `frontend/src/hooks/__pruebas__/listado-admin.test.tsx`, caso «descarta una respuesta que llega después de otra más nueva»

#### Scenario: Guarda invertida
- **WHEN** se quita la comprobación de la petición vigente
- **THEN** el caso anterior falla
- **Verificado por**: mutación M13 del diseño
