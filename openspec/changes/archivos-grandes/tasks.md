> **Parte del cliente hecha el 2026-11-03** (la sección 2 de abajo, sobre `6d96d36`, un commit por grupo). **La parte del servidor sigue sin redactar** (`SessionService`, `entrada_del_modelo`, `respuesta_csv`, `UUIDMixin`, el trinquete de Python): la hace otro agente. Lo demás del borrador del 2026-09-27 se verificó contra el código de hoy y se actualizó en la propuesta y en el diseño.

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

## 2. Parte del cliente (2026-11-03)

Hecha en una jornada. Cada grupo fue un commit, con las suites completas del cliente antes (`vitest`, `tsc`, `eslint --max-warnings=17`, `prettier --check`, `npm run build`, `verify_docs.py` en 0 y el `pytest` de las pruebas que leen el cliente). Las pruebas de caracterización se escribieron y se pasaron primero sobre el código sin tocar, en una copia de `6d96d36`.

- [x] 2.1 **Red estructural**: `paginas-son-rutas.test.ts` (cae sobre el código de hoy con `Settings.tsx` y sus cuatro importadores) y `tamano-de-los-archivos.test.ts` (la tabla de techos del cliente, con `stores/` y `api/` fuera hasta que ⑨ termine). Cinco mutaciones caen, cada una en su caso: un archivo con techo que crece, un archivo grande sin entrada, una entrada que sobra, un componente que importa de una página y una página sin ruta.
- [x] 2.2 **A-10**: `Settings.tsx` a `components/settings/`, `TabId` a `types/studentOutlet.ts`, las cuatro pestañas y tres hooks a archivos propios (1 174 a 586 líneas). Las pruebas que leían el texto de Ajustes leen sus archivos nuevos.
- [x] 2.3 **A-7 · Configuración** (1 836 a 134): `components/admin/config/`. Prueba de caracterización `configuracion-por-secciones.test.tsx`, 7 casos, verde sobre el código sin partir. Seis mutaciones sobre el código partido, todas caen en su caso (no avisar a la página, invertir el bloqueo, perder la cabecera de anulación, cambiar la ruta de publicar, no releer tras el umbral, callar el fallo del estado).
- [x] 2.4 **A-7 y MUE2-06 · cola de crisis y Reportes** (1 879 a 547): `components/admin/eventos/` y `FormularioDeEstado.tsx`. Prueba `cambio-de-estado.test.tsx`, 11 casos, verde sobre las dos copias. Seis mutaciones caen (sin recorte de la nota, el aviso de la otra pantalla, sin tope en el campo, el conflicto de la otra pantalla, la ayuda sin atar al campo, el cierre de la otra pantalla).
- [x] 2.5 **A-7 y MUE2-06 · Chat y Voz** (1 541 a 957 y 1 503 a 1 012): `useFinalizarYRenombrar`, los componentes de `components/chat/` y `components/voice/` y dos hooks. Prueba `finalizar-y-renombrar.test.tsx`, 11 casos, verde sobre las dos copias. Cuatro mutaciones caen (la voz no calla, el aviso ignora el historial, el fallo sin aviso, renombrar sin conversación).
- [x] 2.6 **A-7 · Métricas** (1 205 a 333): `components/admin/metricas/`.
- [x] 2.7 **A-7 · barra lateral del estudiante** (1 138 a 483): `components/layout/barraLateral/`. Los repintados siguen fijados por `barra-lateral-sin-repintados.test.tsx`.
- [x] 2.8 **A-7 · ficha de usuario del panel** (1 005 a 588): `components/admin/usuarios/` (`FichaDeLaCuenta` y los átomos).
- [x] 2.9 **A-7 · listado de cuentas** (1 017 a 543): `components/admin/usuarios/` (filtros, barra de acciones en lote, columnas y átomos).
- [x] 2.10 **A-7 · check-in** (991 a 587): `components/checkin/`.
- [ ] 2.11 Lo que no alcanzó: partir la orquestación de turno de `Chat.tsx` y `Voice.tsx` (necesita pruebas de caracterización nuevas del arranque, el saludo y el turno), y los nueve archivos de entre 600 y 900 líneas que no estaban en la lista. Todos tienen su techo en la tabla, con el motivo.
