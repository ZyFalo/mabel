# carga-inicial Specification

## Purpose
Que el estudiante descargue solo lo que usa: el panel de administración y las páginas pesadas se cargan diferidas y no viajan en el JS de entrada ni en el precacheo del service worker. Nació en el cambio `flujo-del-estudiante` (E-3a).
## Requirements
### Requirement: El estudiante no descarga el panel de administración
`AdminLayout` y las 8 páginas del panel SHALL cargarse con `React.lazy`. El trozo de entrada NO SHALL importar de forma estática ningún módulo de `src/pages/admin/`, ni `components/admin/AdminLayout`, ni `recharts`. El precache del service worker NO SHALL incluir los trozos del panel. Las rutas del estudiante SHALL seguir en el trozo de entrada, sin `React.lazy`.

#### Scenario: Construcción de producción
- **WHEN** se ejecuta `npm run build`
- **THEN** el manifiesto de Vite muestra las páginas del panel y `recharts` solo como importaciones dinámicas, y el precache del service worker no lista sus trozos
- **Verificado por**: `frontend/scripts/comprobar-carga-inicial.mjs`, ejecutado tras el build

#### Scenario: Un administrador abre el panel
- **WHEN** un administrador entra en `/admin` y en cada página del panel
- **THEN** cada página carga su trozo y funciona como antes
- **Verificado por**: las 52 pruebas e2e del panel (`e2e/panel-accesibilidad.spec.ts`, `e2e/panel-estados.spec.ts`)

#### Scenario: Una pestaña abierta desde antes de un despliegue
- **GIVEN** una pestaña del panel abierta con el build anterior
- **WHEN** abre una página cuyo trozo ya no existe en el servidor (404)
- **THEN** la pestaña pide al service worker la versión nueva (`registration.update()`), espera a que el nuevo tome el control (`controllerchange`, como mucho 4 s) y recarga; sin service worker, recarga directamente. Así la recarga ya no la atiende el service worker viejo con su `index.html`, que volvía a pedir el trozo viejo. Una vez por trozo y por minuto: si ESE trozo vuelve a fallar enseguida, el error llega a la barrera de errores en vez de recargar en bucle, aunque el marco del panel cargue bien antes. Solo recargan los fallos de carga del trozo; un error al ejecutarlo va directo a la barrera. Añadido en la validación (C8) y precisado en la segunda (C1, P1)
- **Verificado por**: `frontend/src/utils/__pruebas__/carga-diferida.test.ts`, con un service worker simulado —pide la versión nueva y recarga al tomar el control; al tope, si no lo toma; sin registro, directamente— y tres cargas seguidas de la pestaña con el marco cargando y la página fallando (una sola recarga); comprueba también que todas las páginas diferidas de `App.tsx` van envueltas, cada una con su nombre. Un despliegue real con dos builds no se ha reproducido en un navegador: queda para la comprobación en producción de 9.5

#### Scenario: Guarda invertida
- **WHEN** una página del panel vuelve a importarse de forma estática, o se quitan los trozos del panel de las exclusiones del precache
- **THEN** `comprobar-carga-inicial.mjs` falla
- **Verificado por**: mutaciones M12 y M13 del diseño

