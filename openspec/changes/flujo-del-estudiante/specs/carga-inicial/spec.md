## ADDED Requirements

### Requirement: El estudiante no descarga el panel de administración
`AdminLayout` y las 8 páginas del panel SHALL cargarse con `React.lazy`. El trozo de entrada NO SHALL importar de forma estática ningún módulo de `src/pages/admin/`, ni `components/admin/AdminLayout`, ni `recharts`. El precache del service worker NO SHALL incluir los trozos del panel. Las rutas del estudiante SHALL seguir en el trozo de entrada, sin `React.lazy`.

#### Scenario: Construcción de producción
- **WHEN** se ejecuta `npm run build`
- **THEN** el manifiesto de Vite muestra las páginas del panel y `recharts` solo como importaciones dinámicas, y el precache del service worker no lista sus trozos
- **Verificado por**: `frontend/scripts/comprobar-carga-inicial.mjs`, ejecutado tras el build

#### Scenario: Un administrador abre el panel
- **WHEN** un administrador entra en `/admin` y en cada página del panel
- **THEN** cada página carga su trozo y funciona como antes
- **Verificado por**: las 51 pruebas e2e del panel (`e2e/panel-accesibilidad.spec.ts`, `e2e/panel-estados.spec.ts`)

#### Scenario: Guarda invertida
- **WHEN** una página del panel vuelve a importarse de forma estática, o se quitan los trozos del panel de las exclusiones del precache
- **THEN** `comprobar-carga-inicial.mjs` falla
- **Verificado por**: mutaciones M12 y M13 del diseño
