## Why

Todo lo que viene después de este cambio toca guardas de privacidad, el chat y los datos de la tesis, y hoy la red que debería avisar de una regresión tiene dos agujeros medidos. El job de backend del CI no puede pasar desde el 15 de septiembre (R2-2), así que ninguna de las 595 pruebas ha protegido un solo merge. Y las guardas que sostienen el contrato de privacidad D-29 y el consentimiento se pueden invertir sin que falle ninguna prueba (R2-3), igual que tres guardas nuevas en su cableado (CAL2-05). Este cambio va primero porque protege a los otros siete.

Hallazgos: R2-2, R2-3 (incluye Q-1 y CAL2-02), CAL2-05, SEG2-03 y PER2-06, de `docs/AUDITORIA_CODIGO_2026-09-24.md` (§3 y §5). Horas, riesgo y validación de cada uno en `docs/PLAN_DE_MITIGACION_2026-09-24.md`.

## What Changes

- **CI de backend que corre desde cero**: las dos variables que hoy solo tiene el paso «La aplicación arranca» pasan al nivel del job, para que las pruebas se recolecten sin `.env` (R2-2).
- **El lint del CI alcanza `scripts/`**, que ya pasa limpio, y ESLint pasa a tener un techo de 20 avisos para que el número deje de crecer (R2-2, CON2-03 en parte).
- **Pruebas que fallan si se invierte una guarda de identidad**: `_reveals_identity`, la revelación en `list_events`, la fila `view_student_identity` por cada revelación, y el PATCH por rol (R2-3 / Q-1).
- **Pruebas que fallan si se invierte una guarda de consentimiento**: `require_consent` rechaza todo estado distinto de `ok`; `get_consent_status` no da por vigente un consentimiento revocado; `revoke` escribe `revoked_at`; `_scope_allows_retention` no retiene con `solo_uso` (R2-3 / CAL2-02).
- **Pruebas del cableado de tres guardas**: `exigir_clave()` en las cuatro exportaciones, `es_de_riesgo` en el envío de mensajes, y que sin historial no se genere título (CAL2-05).
- **A la imagen Docker solo van los guiones que producción ejecuta** (`seed_admin.py` y el cron): `.dockerignore` pasa a lista de permitidos, de modo que el emisor de tokens sin contraseña, los smoke tests y el banco de prompts dejan de viajar, sin borrarlos del repositorio; las dos guardas de `main()` del emisor quedan vigiladas (SEG2-03, ampliado por la revisión del 2026-09-25).
- **Una prueba para la guarda contra respuestas cruzadas de `useListadoAdmin`** (PER2-06).

Ningún comportamiento del producto cambia: son pruebas, configuración del CI y un archivo excluido de la imagen.

## Capabilities

### New Capabilities
- `integracion-continua`: qué ejecuta el CI, desde qué estado parte y qué lo hace fallar.
- `privacidad-d29`: la separación entre administración y revisión clínica; quién ve la identidad del estudiante y cómo queda registrado.
- `exportaciones-csv`: las garantías comunes a toda exportación CSV del panel.
- `limites-de-intentos`: las garantías de los límites por cuenta de R-4.
- `historial-opcional`: lo que el sistema no genera ni guarda cuando el estudiante apaga el historial.
- `despliegue`: qué guiones viajan en la imagen que se despliega y cuáles no.

### Modified Capabilities
- `consent-backend`: se añade un requisito que fija, con pruebas, las garantías de la puerta de consentimiento y de la revocación. Ningún requisito existente cambia.
- `admin-ui`: se añade un requisito sobre los listados del panel (respuestas fuera de orden). Ningún requisito existente cambia.

## Impact

- `.github/workflows/ci.yml` y `.dockerignore`.
- Pruebas nuevas en `backend/tests/` y en `frontend/src/hooks/__pruebas__/`.
- Ningún cambio en `backend/app/` ni en `frontend/src/` fuera de pruebas; si una prueba nueva destapa un defecto real, se para y se decide con el PO antes de tocar el código.

## Ventana y orden

Ventana A. Es el primero de los ocho cambios previos al estudio: los demás se validan sobre esta red.

## Decisiones del PO que aplica

- 2026-09-25: formalizar la mitigación en OpenSpec con specs que crecen desde ahora, y desplegar cada cambio por separado.

## Qué NO se hace

- **No añadir Postgres al CI para arreglar R2-2**: son dos variables. La base de datos en el CI es Q-3, en el cambio `ci-completo`.
- **No meter los e2e en el CI** tal como están (sin siembra y dependientes del orden de las filas): es Q-4, después de CAL2-04.
- **No retirar `token_de_prueba.py` del repositorio**: lo usan los e2e.
- **No arreglar código** dentro de este cambio: si una prueba nueva encuentra un defecto, se registra y se decide aparte.
