## Why

Las herramientas todavía no hacen cumplir las convenciones que el proyecto declara. El comando de formato de `CLAUDE.md` se corta en su primer paso y hay 50 archivos de Python sin formato. Treinta y seis mensajes de error del backend llegan sin tildes al estudiante, que los lee literalmente («Sesion no encontrada», «Credenciales invalidas»). `_client_ip` tiene nueve definiciones. Dos exclusiones de lint se justifican con un estado que ya no existe, y un patrón de ESLint silencia imports sin uso que empiezan por mayúscula, que es como sobrevivió un componente muerto entero. Los centinelas de error se casan por subcadena. Y la regla de idioma tiene dos cláusulas que chocan: las funciones que mezclan idiomas pasaron de 29 a 39 en Python y de 35 a 58 en TypeScript.

Hallazgos: C-2 con CON-05, C-5, C-6, CON2-02, CON2-03 (la parte de `scripts/` va en `red-de-pruebas-y-ci`), MUE2-04, A-8 y el código muerto restante de la ronda 1 (42 tokens CSS, `AttachmentRepository` y restos de la voz en servidor). Esfuerzo estimado: 15-23 h (`docs/PLAN_DE_MITIGACION_2026-09-24.md`).

## What Changes

- **C-2 + CON-05 (P2)**: las tildes en los `detail=`, `validar_contrasena` extraído, y una prueba que recorra todos los `detail=` para que no vuelvan.
- **C-5 (P2)**: `per-file-ignores` para `alembic/versions/`, el formato de los 50 archivos en un commit aislado, `ruff format --check` en el CI, y el comando corregido en `CLAUDE.md` y `LOCAL_DEV_SETUP.md`.
- **C-6**: un solo `_client_ip`.
- **CON2-02 (P2)**: la precedencia de la regla de idioma, que decide el PO, y un trinquete con el clasificador AST para que el número de funciones mezcladas solo pueda bajar.
- **CON2-03 (P2)**: quitar la exclusión de Prettier sobre ocho archivos del panel ya formateados y formatear los tres del estudiante que sí fallan.
- **MUE2-04 (P2)**: `varsIgnorePattern: '^_'` y retirar lo que aflore.
- **A-8 (P2)**: centinelas comparados por igualdad, con un mensaje por centinela.
- **Código muerto restante**: los 42 tokens CSS (con cuidado con las clases que se construyen por plantilla), `AttachmentRepository` y los restos de la voz en servidor.

## Capabilities

### New Capabilities
- `convenciones-de-codigo`: las convenciones que las herramientas hacen cumplir y los trinquetes que impiden que retrocedan.

### Modified Capabilities
- `integracion-continua`: el CI comprueba el formato de Python.

## Impact

Unos 50 archivos de `backend/` solo por formato (en un commit aislado), los routers con `detail=`, `schemas/auth.py`, `frontend/eslint.config.js`, `frontend/src/index.css`, `.github/workflows/ci.yml`, `CLAUDE.md` y `docs/LOCAL_DEV_SETUP.md`.

## Ventana y orden

Ventana C. Casi todo es P2 y no cambia comportamiento, así que C-5, CON2-03 y MUE2-04 pueden adelantarse a la ventana B como commits aislados. C-2 cambia textos que ve el estudiante: ventana A o C, no la B.

**Solo propuesta.** El diseño, los specs y las tareas se escriben cuando llegue su turno.

## Decisiones del PO que aplica

- Pendiente: la precedencia de la regla de idioma (CON2-02). La regla vigente es la de `CLAUDE.md` del 2026-09-22.

## Qué NO se hace

- No renombrar identificadores ni pruebas solo por idioma (regla del PO).
- No reformatear `alembic/versions/`: va con `per-file-ignores`.
