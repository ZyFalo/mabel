> **BORRADOR INCOMPLETO (2026-09-27).** Un agente lo empezó y se detuvo a mitad, por decisión del PO (la organización de la arquitectura queda para después). Revisar y completar antes de usarlo.

Estimación: 47-65 h, repartidas en la cabecera de cada grupo. Un commit por grupo, en el orden de la decisión 1 del diseño, para poder revertir cada uno solo.

Protocolo de cada tarea de código (`openspec/config.yaml`):
1. La prueba se escribe antes del cambio. Una prueba estructural se ve caer sobre el código de hoy con el mensaje esperado. Una de caracterización se ve pasar y se ve caer bajo una mutación del comportamiento que fija, aplicada al código de hoy.
2. El cambio.
3. Suites completas: `PYTHONDONTWRITEBYTECODE=1 python -B -m pytest`, `ruff check app tests scripts`, vitest, `tsc --noEmit`, ESLint con techo de 20 avisos, `npm run build` (con `scripts/comprobar-carga-inicial.mjs`) y las e2e de la interfaz que toque el grupo.
4. Las mutaciones del grupo (tabla del diseño), sobre el código ya movido: se ve caer la prueba nombrada con el mensaje esperado, se restaura y se comprueba con `cmp` que el archivo es idéntico.
5. La documentación viva que cita lo que se mueve, en el mismo commit que el código, y `python scripts/verify_docs.py --report-only` sin pasar de 50 violaciones ni dar una nueva sobre un archivo movido.

## 1. Verificar los hallazgos contra el código actual

Unas 2-3 h.

- [ ] 1.1 **(PO)** Confirmar que las exportaciones definitivas del estudio están descargadas y guardadas. Bloquea el comienzo (diseño, Open Questions): son la referencia de la comparación byte a byte y la garantía de que ningún dato de la tesis depende de este cambio.
- [ ] 1.2 Confirmar la base antes de tocar nada:
  - ⑧ `limpieza-previa` tiene su grupo 7 en `master` y está archivado. Si no, parar: toca `pages/Settings.tsx` (import de `Card.tsx`), `ConfirmModal.tsx`, `Composer.tsx`, la fila «Versión de la app» de `Config.tsx` y `docs/FRONTEND_COMPONENTS.md`;
  - qué de ⑨, ⑩, ⑫, ⑬, ⑭, ⑮ y ⑯ ya entró, con `git log` sobre los archivos de la tabla del diseño. ⑪ no empieza con ⑩, ⑬ o ⑮ abiertos sobre los mismos archivos (diseño, «Conflictos»);
  - si ⑯ C-5 ya formateó los cuatro modelos (`ruff format --check` sobre `empathy_rating.py`, `message.py`, `session.py` y `session_rating.py`), si ⑫ dio Postgres al CI (Q-3) y si las e2e ya se siembran (CAL2-04);
  - si ⑭ P2 (el botón de supresión) ya está en `pages/Settings.tsx`;
  - que hay un Postgres local con todas las migraciones para `alembic check` y una base desechable para `PRUEBAS_POSTGRES_URL`.

  Si algo de esto movió las líneas o los tamaños, corregir aquí las tareas afectadas antes del grupo 2.
