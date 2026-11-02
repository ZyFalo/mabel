Protocolo de cada tarea de código, que no se repite en cada línea:
1. La prueba se escribe primero, y se comprueba que hoy cae con el mensaje esperado.
2. Después, el arreglo.
3. Las suites completas: pytest y ruff (grupos 4 y 5), vitest, tsc, ESLint con techo y build (grupos 2, 3 y 6), más las e2e si la tarea toca interfaz.
4. Las mutaciones del diseño que toca el grupo: aplicarlas, ver caer la prueba nombrada con el mensaje esperado, restaurar y comprobar con `cmp` (las capas SVG, con `git diff --quiet`) que el archivo es idéntico al original.
5. La documentación en el mismo commit que el código.

Antes de escribir código de una biblioteca se consulta Context7 (`CLAUDE.md`), y la interfaz se hace con el skill `frontend-design`. Las pruebas contra PostgreSQL corren con `PRUEBAS_POSTGRES_URL` apuntando a una base desechable (con «prueba» en el nombre), como todas las de `backend/tests/postgres/`.

El cambio se despliega en dos tandas, cada una con su merge (D12): la de frontend (grupos 2, 3 y 6) y la de backend (grupos 4 y 5). Los grupos 2 y 4-5 se hicieron el 2026-10-17 en una rama; los grupos 3 y 6 (E-5 y PER2-05) quedan para otro encargo, porque tocan `Chat.tsx`, `Dashboard.tsx` y `adminStore.ts`, que otros agentes estaban reescribiendo ese día.

## 1. Verificar los hallazgos contra el código actual

- [x] 1.1 (2026-10-17, sobre `545620e`; las diferencias, en `design.md`, «Comprobado el 2026-10-17») Releer el código de E-4 y E-3b y lo que hayan dejado los cambios anteriores: `capas-y-transacciones` (⑩) y `ci-completo` (⑫) siguen sin entrar, así que las consultas de `users` siguen en `users_service.py` y las pruebas de PostgreSQL siguen saltándose en el CI. **Queda abierta para E-5 y PER2-05** (grupos 3 y 6): hay que releer `StudentSidebarV3.tsx`, `Chat.tsx`, `SessionDetail.tsx`, `SessionEnd.tsx`, `Markdown.tsx`, `Dashboard.tsx`, `AdminLayout.tsx` y `adminStore.ts` cuando se retome, porque entonces ya estarán reescritos.
- [x] 1.2 **(orquestador, solo lectura; hecho el 2026-10-18: `audit_logs` tiene 573 filas en producción, así que el índice no se crea)** Con el usuario de solo lectura de producción, `SELECT count(*) FROM audit_logs`. Si pasa de 100 000, el índice `(created_at DESC, id DESC)` de la bitácora entra en el grupo 5 (D8), con su migración y el skill `database-schema-designer`. Si no, se anota la cifra y no se crea.
- [x] 1.3 (2026-10-17) Medir el estado de hoy, antes de tocar nada, con las herramientas del cambio (los números, en `design.md`, «Mediciones del 2026-10-17»):
  - E-4: `backend/scripts/medir_exportaciones.py` contra una base desechable local con 10 000, 50 000 y 100 000 filas. Hecho antes del arreglo (bitácora 52 s, reportes 51 s y cola 229 s con 100 000 filas; `/admin/users` 43 y 203 consultas sin filtro y 1 043 y 1 203 con él);
  - E-3b: peso de las 22 capas, de lo que pide Home y de las peticiones de la primera visita (grupo 2, tarea 2.6).

## 2. El avatar que pide Home (E-3b)

- [x] 2.1 (2026-10-17) Escribir `frontend/src/components/voice/__pruebas__/peso-del-avatar.test.tsx`: la suma con gzip de lo que pide Home (≤ 250 KiB), que Home pide exactamente las 11 capas que pinta, que donde Mabel habla precarga las diez bocas, que en Home la boca de escuchar se pide al usarla, que ninguna capa lleva coordenadas con más de dos decimales y que cada capa conserva su lienzo (tabla copiada de las exportaciones originales). Comprobar que hoy caen el peso, la precisión y la de Home, y que pasan la de las diez bocas y la del lienzo (son controles).

  Hecho: 7 casos. Antes del arreglo cayeron 4: «Home pide 20 archivos que suman 810,5 KiB con gzip» (la cifra del diseño), Home pidiendo 20 capas en vez de 11, la boca de escuchar ya precargada y 20 capas con coordenadas de más de dos decimales. Leen las capas con `import.meta.glob(…?raw)` y comprimen con `CompressionStream`, para no meter los tipos de Node en el `tsconfig` de la aplicación.
- [x] 2.2 (2026-10-17) SVGO como dependencia de desarrollo con versión exacta, `frontend/svgo.config.mjs` (`multipass`, `floatPrecision: 2`, `preset-default`) y el script `optimizar-avatar` en `package.json`. Pasar las 22 capas. Consultar Context7 (SVGO 4: `removeViewBox` ya no está en el preset, `floatPrecision`).

  Hecho con SVGO 4.1.0 exacto. Context7 pidió autenticación y no se pudo consultar: se leyó el SVGO instalado (`preset-default.js` no lleva `removeViewBox` ni `removeDimensions`; `lib/svgo.js` pasa el `floatPrecision` de la configuración a los plugins). 2 747,9 KiB pasan a 886,6 y lo que pide Home, a 232,9 KiB con gzip: las cifras del diseño. El script es idempotente.
- [x] 2.3 (2026-10-17) `LayeredMabelAvatar.tsx`: la precarga del efecto de bocas solo cuando `wordTick !== undefined` (la señal que ya calcula `hasWordSignal`), con el comentario del riesgo aceptado (D4).
- [x] 2.4 (2026-10-17) `frontend/scripts/comparar-capas-del-avatar.mjs`: compone en Chromium las capas de antes (sacadas de git) y de después, en los ocho estados de `AvatarState` y en `speaking` con cada una de sus cinco bocas, a 190 px ×2 y 327 px ×3, y cuenta los píxeles con una diferencia mayor que 16 sobre 255 en algún canal. Umbral: 0,01 %. Guarda las capturas de antes y después.

  Hecho: la peor composición es `listening` a 327 px, con el 0,0035 % (los doce estados, entre 0,0021 y 0,0035 %; las 22 capas, hasta 0,0021 %). El guion pinta sobre el papel de la aplicación y no sobre transparente (ver «Cómo quedó»). Las capturas, en el directorio que se pase a `--salida`.
- [ ] 2.5 **(PO)** Aprobar a ojo las capturas de antes y después. Recomendación: 2 decimales; si ve alguna diferencia, subir a 3 decimales (una línea en `svgo.config.mjs`, 77 KiB más en Home).
- [x] 2.6 (2026-10-17) Medir la primera visita a `/home` con la caché vacía en Chromium (Playwright): peticiones, `transferSize` del avatar y total, antes y después.

  Hecho con el build de producción servido sin compresión y la API simulada: el avatar pasa de 20 peticiones a 11 y de 810,5 a 232,9 KiB con gzip, y la visita entera, de 25 peticiones y 1 032,7 KiB a 16 y 455,0 KiB. Tablas en `design.md`.
- [x] 2.7 (2026-10-17) Suites (vitest, tsc, ESLint con techo, build) y mutaciones M1 a M5 (caen todas; M1 y M5 se hicieron con las originales de git y con SVGO a 3 decimales, y las capas se restauraron idénticas), más las propias M2b, M3b, M3c, M4b, M4c y M5b. En el mismo commit, `docs/FRONTEND_COMPONENTS.md` (el avatar: capas optimizadas, precarga solo donde habla, cómo volver a optimizar al exportar capas nuevas).

## 3. El chat mientras llega la respuesta (E-5)

- [x] 3.1 (2026-11-02) Escribir las pruebas y comprobar que hoy caen, con `Chat.tsx` tal como está en el rediseño (no se reescribió: ⑨ a ⑪ siguen pospuestos):
  - `components/layout/__pruebas__/barra-lateral-sin-repintados.test.tsx` (300 tokens no repintan la barra; un título nuevo sí llega);
  - `stores/__pruebas__/suscriptores-del-chat.test.ts` (el trinquete: ningún `useChatStore()` sin argumentos);
  - `pages/__pruebas__/hilo-durante-el-streaming.test.tsx` (los mensajes terminados no se vuelven a analizar; la burbuja en curso muestra cada token).

  Consultar Context7 (zustand 5, `useShallow`).

  Hecho: 6, 3 y 3 casos. Antes del arreglo cayeron: «302 repintados» en la barra, el trinquete con los cuatro archivos (`StudentSidebarV3.tsx:550`, `Chat.tsx:124`, `SessionDetail.tsx:117`, `SessionEnd.tsx:47`) y «1 020 análisis» de mensajes terminados; los demás (el título que llega, el control del instrumento de la burbuja en curso y que cada token se ve) son los controles y pasaron. Además, `pantallas-del-chat-siguen-al-almacen.test.tsx` (8), que el diseño no tenía: un caso por campo de `Chat`, el detalle y la despedida. Context7 pidió autenticación: se leyó el zustand instalado (5.0.11).
- [x] 3.2 (2026-11-02) `useShallow` en `StudentSidebarV3`, `Chat`, `SessionDetail` y `SessionEnd`, con los mismos campos que hoy desestructuran, y `memo` en `Markdown`.
- [x] 3.3 (2026-11-02) Suites, e2e del chat, el renombrado y la voz, y mutaciones M6 a M9. En el mismo commit, `docs/FRONTEND_COMPONENTS.md`.

  Hecho: M6, M7 (también `Chat`), M8 y M9 caen, y las propias: cada campo de los cuatro selectores congelado y cuatro acciones de `Chat` ausentes (25 casos, todos caen; los archivos, restaurados idénticos). **Las e2e no se corrieron** (otro árbol las tiene): las que importan son `saludo-sin-historial.spec.ts` (la burbuja en curso con el modelo falso), `turno-sin-respuesta.spec.ts`, `renombrar-y-checkin-tardio.spec.ts` (la barra lateral), `confirmacion-finalizar.spec.ts` (la despedida), `espera-en-frio.spec.ts` y `voz-y-silencio.spec.ts`.
- [x] 3.4 (2026-11-02) Medir antes y después: repintados de la barra por 300 tokens y análisis de Markdown por token en un hilo de 20 mensajes.
- [ ] 3.4.b Sin umbral, el tiempo de commit de `Chat` por token con la CPU ×4, que pide Chromium. Si pide más, anotar el siguiente paso (memoizar cada burbuja, un `Intl.DateTimeFormat` compartido; D6).

  Hecho: barra, de 302 a 0; análisis de los mensajes terminados, de 1 020 a 0 en 51 commits (de 21 a 1 por token). **El tiempo de commit con la CPU ×4 no se midió**: pide Chromium (`design.md`, «Mediciones del 2026-11-02»).

## 4. El listado de usuarios hace las mismas consultas sea cual sea la página (E-4)

- [x] 4.1 (2026-10-17) Escribir las pruebas y comprobar que hoy caen:
  - `backend/tests/test_consultas_del_listado_de_usuarios.py::test_el_listado_hace_las_mismas_consultas_con_3_que_con_30` (parametrizada: `sin-filtro` y `con-filtro`), con una sesión que cuenta las sentencias y responde con filas de verdad;
  - `backend/tests/postgres/test_listado_de_usuarios_en_postgres.py::test_el_listado_da_los_mismos_estados_y_totales`, escrita **antes** del arreglo y en verde con el código de hoy: los cuatro estados, un usuario con dos consentimientos, estudiantes sin conversaciones y personal, sin filtro y con cada filtro, en varias páginas.

  Hecho: `test_consultas_del_listado_de_usuarios.py` (3) cayó antes del arreglo con «9 consultas con 3 usuarios y 63 con 30» sin filtro y «11 y 92» con filtro; `test_listado_de_usuarios_en_postgres.py` (13: el listado en cuatro tamaños de página, el filtro de cada estado en dos, y una página más allá del final) pasó con el código de antes. Los dos consentimientos se prueban en los dos órdenes (la vieja y después la nueva, y al revés), y una revocación posterior a una aceptación vigente.
- [x] 4.2 (2026-10-17) El arreglo (D7) en `users_service.py`: el último consentimiento de los usuarios de la página en una sola consulta (`DISTINCT ON (user_id) … ORDER BY user_id, accepted_at DESC`) y sus conversaciones en otra (`GROUP BY user_id`); con filtro de consentimiento, los últimos consentimientos de todos los que pasan los demás filtros en una consulta con esos filtros como subconsulta. `_derive_consent_status` no cambia. Se retira el `TODO(perf)`. **Tras la revisión de código (2026-10-17)**: la ficha dejó su consulta propia (`_get_latest_consent`) y llama a la de lotes con un solo usuario; la regla desempata por `accepted_at` y después `id` (descendentes). Prueba contra PostgreSQL con dos consentimientos empatados, `test_consentimiento_empatado_en_postgres.py` (2: la vigente con el `id` mayor y con el menor), en rojo antes del arreglo; mutaciones en el commit.
- [x] 4.3 (2026-10-17) Suites y mutaciones M10, M11 y M12 (caen, y las propias M12b, M12c y M12d: la fecha de quien no tiene conversaciones, la consulta de consentimientos sin ids y la limitada a un usuario). En el mismo commit, `docs/BACKEND_SERVICES.md` y `docs/ADMIN_PANEL.md`.

## 5. Las exportaciones del panel (E-4)

- [x] 5.1 (2026-10-17) Escribir `backend/tests/postgres/test_exportaciones_por_clave.py` **antes** del arreglo, en verde con el código de hoy: el listado por páginas da cada fila una vez, la bitácora se exporta entera con marcas iguales, y los reportes, la cola de crisis y la bitácora salen idénticos byte a byte a lo que se espera de los datos sembrados, con empates de fecha, de estado y de severidad, incluida una ilegible.

  Hecho: 6 pruebas (el listado por páginas da cada fila una vez, la bitácora de 1 250 filas sale entera, el rango pedido se respeta, y los tres CSV byte a byte contra el archivo que se construye a mano de lo sembrado, con la fila `export_data` comprobada). Pasaron con el código de antes.
- [x] 5.2 (2026-10-17) Adaptar los dobles de las pruebas de privacidad (`test_espacios_de_seudonimos.py`, `test_bitacora_para_el_administrador.py`, `test_eventos_sin_llaves.py`, `test_orden_de_la_bitacora.py`) para que ofrezcan también el método nuevo, y comprobar que siguen en verde con el código de hoy. Los tres primeros ofrecen los dos caminos; `test_orden_de_la_bitacora.py` se pasó a los lotes con el arreglo, porque lo que prueba (el corte fijo) solo existe en un camino.
- [x] 5.3 (2026-10-17) Escribir `test_exportaciones_sin_offset.py` (`test_reportes_y_cola_leen_en_una_sola_consulta`, parametrizada, y `test_la_bitacora_se_exporta_por_clave`) y `test_exportacion_suelta_la_conexion.py` (`test_la_bitacora_suelta_la_conexion_entre_lotes`). Comprobar que hoy caen. Además `test_la_exportacion_filtra_como_el_listado` (tres casos), que el diseño no tenía: ver «Cómo quedó». Antes del arreglo caían 7 (OFFSET en reportes y cola, OFFSET en la bitácora, el método de lotes que no existía y la transacción abierta durante la emisión: 1 007 trozos con la conexión tomada); las demás son controles.
- [x] 5.4 (2026-10-17) El arreglo (D8 y D9): `list_for_export` en los repositorios de reportes y de eventos, con el filtro y el orden compartidos con `list_with_filters`; la bitácora por clave en lotes de 500 con el corte fijo y un `commit()` tras leer cada lote.
- [x] 5.5 (2026-10-17) Escribir `backend/scripts/medir_exportaciones.py` y medir el estado de después con 10 000, 50 000 y 100 000 filas, y los CSV por suma de verificación contra los de antes. Los datos del guion son deterministas hasta en los identificadores, y la suma de verificación de los tres CSV coincidió antes y después con 10 000 y con 50 000 filas. Los números, en `design.md`.
- [x] 5.6 (2026-10-17) Suites, las de `tests/postgres/` y mutaciones M13 a M18 (todas caen, más las propias M14b, M15b a M15g, M17b, M17c, M18a a M18c y F1 a F3: ver «Cómo quedó»). Correr las pruebas de privacidad: `test_eventos_sin_llaves.py`, `test_eventos_sueltos.py`, `test_bitacora_para_el_administrador.py`, `test_checkin_fuera_del_panel.py` y `test_espacios_de_seudonimos.py`. En el mismo commit, `docs/BACKEND_SERVICES.md`, `docs/ADMIN_PANEL.md` (las exportaciones) y `docs/TESTING_STRATEGY.md` (las pruebas nuevas contra PostgreSQL, sin tocar los recuentos globales).
- [ ] 5.7 Solo si 1.2 encuentra más de 100 000 filas: el índice `(created_at DESC, id DESC)` de `audit_logs`, con su migración reversible.

## 6. El panel solo consulta con la pestaña visible (PER2-05)

- [x] 6.1 (2026-11-02) Escribir `hooks/__pruebas__/sondeo-visible.test.tsx` y `pages/admin/__pruebas__/resumen-con-la-pestana-oculta.test.tsx` y comprobar que hoy caen (el Resumen y el contador del menú consultan con la pestaña oculta).

  Hecho: 10 y 12 casos, más la ayuda `src/test/pestana-visible.ts`. Antes del arreglo, el del gancho no compilaba (no existía) y caían 7 de los 12 del panel: «expected 11 to be 1» en el Resumen, «6 to be 1» en el menú y «15» en los dos juntos; los 5 restantes son los controles de «como hoy» y de PER3-03. Se añadieron los casos de «el sondeo no pregunta por el modelo» al ocultar y volver, que `resumen-no-despierta-al-modelo.test.tsx` no cubría.
- [x] 6.2 (2026-11-02) `hooks/useSondeoVisible.ts`; el Resumen y `AdminLayout` lo usan, y `startPolling`/`stopPolling` salen de `adminStore` (con `polling`, `intervalId` y `POLL_INTERVAL_MS`).
- [x] 6.3 (2026-11-02) Suites, e2e del panel y mutaciones M19 a M22. En el mismo commit, `docs/ADMIN_PANEL.md`, `docs/FRONTEND_COMPONENTS.md` y el hook nuevo en la sección «Frontend Structure» de `CLAUDE.md`.

  Hecho: M19, M20, M21 y M22 caen, y las propias M19b, M20b, M20c, M21b, M21c, M22b, M22c y tres del gancho (14 casos; los archivos, restaurados idénticos). **Las e2e no se corrieron** (otro árbol las tiene): las que importan son `panel-estados.spec.ts` (el Resumen y los contadores del menú) y `panel-responsive.spec.ts`; `panel-accesibilidad.spec.ts` monta las mismas pantallas.

## 7. Cierre

- [ ] 7.1 Suites completas sobre lo preparado: pytest (con `tests/postgres/` contra una base desechable) y ruff; vitest, tsc, ESLint con techo, build, y las e2e del chat, del panel y de la voz.
- [ ] 7.2 Documentación de cierre: `python scripts/verify_docs.py` sin subir sus avisos, los recuentos de `docs/TESTING_STRATEGY.md` y `CLAUDE.md`, y el estado de ⑮ en `docs/PLAN_DE_MITIGACION_2026-09-24.md` §10 y en `docs/DECISIONES.md`.
- [ ] 7.3 Revisión de código de alto esfuerzo por un equipo aparte. Cada hallazgo se resuelve en un commit nuevo de su grupo.
- [ ] 7.4 Un commit por grupo en `release/testing`, sin aplanar, y push.
- [ ] 7.5 **(PO)** Confirmar en GitHub Actions que los jobs están en verde, y pedir el merge a `master` por tandas: primero la de frontend (tras ver 2.5) y después la de backend.
- [ ] 7.6 **(PO)** Tras cada despliegue, lo que solo se ve con la aplicación en la mano (design, «En producción»): `/home` en incógnito con 11 peticiones del avatar, el avatar igual en Chrome y en el Safari de un teléfono, una conversación completa y el Resumen oculto sin peticiones; y, para la tanda de backend, los tres CSV con un «hasta» fijo en el pasado antes y después del merge, que deben ser idénticos (`cmp`), y `/admin/users` con y sin filtro de consentimiento.
- [ ] 7.7 Archivar el cambio tras la segunda tanda.
