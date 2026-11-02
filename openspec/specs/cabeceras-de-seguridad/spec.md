# cabeceras-de-seguridad Specification

## Purpose
TBD - created by archiving change sesion-y-cabeceras. Update Purpose after archive.
## Requirements
### Requirement: Toda respuesta lleva las cabeceras de seguridad básicas
Toda respuesta HTTP de la aplicación (el documento de la SPA, sus archivos, `sw.js`, la API, los errores que responde una ruta y las redirecciones) SHALL llevar:
- `X-Content-Type-Options: nosniff`;
- `Referrer-Policy: same-origin`;
- `X-Frame-Options: DENY`;
- una `Content-Security-Policy` que incluya `frame-ancestors 'none'`.

Con `CANONICAL_HOST` configurado, SHALL llevar además `Strict-Transport-Security` con un `max-age` sin `includeSubDomains` ni `preload`: un día en el primer despliegue y un año después. Sin `CANONICAL_HOST` no SHALL llevarla.

Las añade un middleware ASGI puro, registrado para ser el más externo de los propios. Solo envuelve `send`, así que `request.is_disconnected()` sigue viendo las desconexiones. Queda fuera, y se documenta, el 500 de una excepción no controlada: Starlette lo genera en `ServerErrorMiddleware`, por fuera de la pila de middlewares propios.

#### Scenario: Cada clase de respuesta
- **WHEN** se piden `/api/v1/health`, una ruta de la API que responde 404, una respuesta SSE del chat y el documento de la SPA
- **THEN** las cuatro llevan las cuatro cabeceras
- **Verificado por**: `backend/tests/test_cabeceras_de_seguridad.py::test_toda_respuesta_lleva_las_cabeceras_basicas` (parametrizada por clase de respuesta)

#### Scenario: La redirección canónica
- **GIVEN** `CANONICAL_HOST` y `REDIRECT_HOSTS` configurados
- **WHEN** llega una petición por un host antiguo
- **THEN** la redirección 301 o 308 también lleva las cabeceras, HSTS incluida
- **Verificado por**: `backend/tests/test_cabeceras_de_seguridad.py::test_la_redireccion_tambien_las_lleva`

#### Scenario: HSTS solo con dominio canónico
- **WHEN** se pide cualquier ruta con `CANONICAL_HOST` vacío, y otra vez con `CANONICAL_HOST=soymabel.com`
- **THEN** la primera respuesta no lleva `Strict-Transport-Security` y la segunda sí, sin `includeSubDomains` ni `preload`
- **Verificado por**: `backend/tests/test_cabeceras_de_seguridad.py::test_sin_dominio_canonico_no_hay_hsts` y `::test_con_dominio_canonico_hay_hsts`

#### Scenario: Las desconexiones se siguen viendo
- **WHEN** un cliente corta el saludo sin historial antes de que termine
- **THEN** el saludo no queda marcado como dado, igual que antes del middleware
- **Verificado por**: `backend/tests/test_saludo_con_la_pila_real.py` y `backend/tests/test_cabeceras_de_seguridad.py::test_el_middleware_es_asgi_puro`

#### Scenario: En producción
- **WHEN** tras el despliegue se piden `https://soymabel.com/`, `/api/v1/health` y `/sw.js`
- **THEN** las tres respuestas llevan las cinco cabeceras
- **Verificado por**: comprobación con `curl -sD -` en producción (tarea 12.7), contra la medición del 2026-09-27, en la que no había ninguna

#### Scenario: Guarda invertida
- **WHEN** se quita el registro del middleware, HSTS se envía sin dominio canónico, el middleware se registra por dentro de la redirección canónica o se reescribe como `@app.middleware("http")`
- **THEN** falla la prueba del caso afectado
- **Verificado por**: mutaciones M10 a M13 del diseño

### Requirement: La aplicación declara una política de contenido que la SPA cumple
La `Content-Security-Policy` SHALL limitar los scripts al propio origen, sin `'unsafe-inline'`, `'unsafe-eval'` ni `blob:`. Los estilos SHALL venir del propio origen y de `https://fonts.googleapis.com`, con `'unsafe-inline'`, y las fuentes del propio origen y de `https://fonts.gstatic.com`. Las imágenes, el manifiesto, los workers y los medios SHALL venir solo del propio origen, y `connect-src` SHALL admitir el propio origen y los dos de las fuentes, porque el service worker las descarga. Además SHALL declarar `object-src 'none'`, `base-uri 'self'`, `form-action 'self'` y `frame-ancestors 'none'`.

El worklet del medidor de voz SHALL cargarse desde un archivo estático del propio origen. Recorrer la aplicación servida como en producción no SHALL producir ninguna violación de la política.

La documentación de la API (`/docs`, `/redoc` y `/docs/oauth2-redirect`) SHALL conservar solo `frame-ancestors 'none'`: Swagger UI y ReDoc cargan scripts de un CDN y llevan uno en línea, y con la política completa no abrirían.

#### Scenario: Sin scripts en línea
- **WHEN** se lee la política que envía el middleware
- **THEN** `script-src` es exactamente `'self'` y ninguna directiva admite `'unsafe-eval'`
- **Verificado por**: `backend/tests/test_cabeceras_de_seguridad.py::test_la_politica_no_admite_scripts_en_linea`

#### Scenario: El service worker puede descargar las fuentes
- **WHEN** se lee la política que recibe `sw.js`
- **THEN** su `connect-src` incluye `https://fonts.googleapis.com` y `https://fonts.gstatic.com`
- **Verificado por**: `backend/tests/test_cabeceras_de_seguridad.py::test_el_service_worker_puede_descargar_las_fuentes`

#### Scenario: La política completa es la de D9
- **WHEN** se piden la API, el documento de la SPA, `sw.js` y una ruta que no existe
- **THEN** todas llevan la misma política, directiva por directiva como en D9, sin `*`, `data:`, `blob:` ni `http:` en ninguna
- **Verificado por**: `backend/tests/test_cabeceras_de_seguridad.py::test_la_politica_es_la_de_d9` y `::test_el_resto_de_los_estados_lleva_la_politica_completa`

#### Scenario: La documentación de la API sigue abriendo
- **WHEN** se piden `/docs` y `/redoc`
- **THEN** su política es solo `frame-ancestors 'none'`
- **Verificado por**: `backend/tests/test_cabeceras_de_seguridad.py::test_la_documentacion_de_la_api_conserva_su_politica_minima`

#### Scenario: El medidor de voz
- **WHEN** el modo voz arranca el medidor de actividad
- **THEN** `audioWorklet.addModule` recibe una ruta del propio origen, no una URL `blob:`
- **Verificado por**: `frontend/src/hooks/__pruebas__/medidor-de-voz.test.ts` › «el worklet se carga desde el propio origen»

#### Scenario: La aplicación construida no viola la política
- **GIVEN** el build de producción servido por FastAPI desde `backend/static`, con la política puesta
- **WHEN** se corre la serie e2e completa en el proyecto `build` de Playwright, que recoge los eventos `securitypolicyviolation` de cada página
- **THEN** ninguna prueba registra una violación: ni el estudiante (chat, voz, SOS, Ajustes) ni el panel (con los modales que llevan `<style>`)
- **Verificado por**: `frontend/e2e/politica-de-contenido.spec.ts` y el detector (`frontend/e2e/fixtures.ts`, una fixture automática que toda e2e usa) del proyecto `build` en `frontend/playwright.config.ts`. El detector recoge el evento `securitypolicyviolation` de cada documento y los avisos de la consola de Chromium que nombran la política, y la prueba comprueba que detecta una violación provocada a propósito (un script en línea, un worklet `blob:` y una imagen de otro origen)

#### Scenario: El service worker puede pedir las fuentes
- **WHEN** el service worker, activo bajo la política, hace un `fetch` a `fonts.googleapis.com` y a `fonts.gstatic.com`
- **THEN** no se dispara ningún `securitypolicyviolation` en el worker; y con un origen que la política no admite, sí
- **Verificado por**: `frontend/e2e/politica-de-contenido.spec.ts` › «se activa bajo la política y puede pedir las fuentes de Google»

#### Scenario: En un teléfono
- **WHEN** tras el despliegue el PO abre la aplicación instalada en un iPhone y en un Android
- **THEN** se ven las fuentes y el avatar, la voz escucha, el panel SOS abre y el panel de administración funciona
- **Verificado por**: comprobación manual del PO (tarea 12.8)

#### Scenario: Guarda invertida
- **WHEN** `script-src` admite `'unsafe-inline'`, `'unsafe-eval'` o `blob:`, se quitan las fuentes de `connect-src`, el worklet vuelve a `blob:`, o se quitan `'unsafe-inline'` o `https://fonts.googleapis.com` de los estilos
- **THEN** falla la prueba estática, la vitest del medidor o la e2e del proyecto `build`
- **Verificado por**: mutaciones M43 a M47 del diseño

