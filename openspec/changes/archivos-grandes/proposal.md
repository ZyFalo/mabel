## Why

Los archivos grandes siguen siendo los mismos que midió la auditoría, y más grandes. Trece archivos de código pasan de 1 000 líneas, el mismo conjunto que en `ce56fbc`: `pages/admin/Config.tsx` tiene 2 564 (2 553 el 24) y `services/chat_service.py`, 1 499 (1 242 el 24 y 1 017 el 20). Este último creció al absorber el `commit` antes del modelo (③), la costura del proveedor (④), la memoria sin historial (⑥) y el recorte de la ventana del fine-tune (⑦). Veinte archivos del frontend pasan de 600 líneas; el 24 eran diecinueve, y entró `chatStore.ts` con ⑥.

`Config.tsx` junta cinco secciones que no comparten estado entre sí, lo que garantiza conflictos de merge sin comprar nada. `Settings.tsx` vive en `pages/` sin ser una ruta, y cuatro módulos importan de él. Y queda duplicación que ya divergió:
- las dos copias de `ActionsForm`, de 123 y 127 líneas, ya difieren en 24 y 28 de ellas;
- el renombrado y la confirmación de finalizar están copiados entre Chat y Voz;
- la llamada a `exigir_clave()` y el armado de la respuesta CSV se repiten en las cuatro exportaciones;
- la clave primaria UUID se declara trece veces mientras `UUIDMixin` sigue sin usarse.

Hallazgos: A-7, ARQ2-03b, A-10, MUE2-06, la duplicación de la ronda 1 y MUE2-02, de `docs/AUDITORIA_CODIGO_2026-09-24.md` (§4 y §5) y `docs/AUDITORIA_CODIGO_2026-09-20.md` (§5 y §7). Horas, riesgo y validación en `docs/PLAN_DE_MITIGACION_2026-09-24.md` (§6 y §10).

## Estado de los hallazgos

Verificado el 2026-09-27 sobre `eb92db2`, leyendo el código con `git grep` y midiendo con `wc -l`. Las rutas y líneas de la propuesta del 2026-09-25 eran de `ce56fbc`.

| Hallazgo | Estado | Dónde está hoy | Qué hace este cambio |
|---|---|---|---|
| **A-7** · archivos dios | Cambiado | 13 archivos > 1 000 líneas. `Config.tsx` (2 564): secciones en `:276`, `:897`, `:1594`, `:1806` y `:2236`, y la página en `:2414`. `metrics_service.py` baja de 1 748 a 1 719, porque ② y ⑧ retiraron código. | Parte `Config.tsx` por secciones y saca de `chat_service.py` las funciones puras que arman la entrada del modelo (`:29-296`). La mitad de `metrics_service.py` («lo que tiene regla de privacidad») es el filtro de elegibilidad, 15 llamadas a `research_user_id_filter`: es A-2b de ⑩ y aquí no se toca. Un trinquete impide que cualquier archivo crezca sin que se vea. |
| **ARQ2-03b** · `SessionService` | Cambiado | Sus dos requisitos ya están hechos: ARQ2-02 en ⑥ (`SessionRepository.fusionar_meta`, `:63`, y `titular_si_no_tiene_nombre`, `:97`) y el freno fuera del servicio en ④ (`ProveedorVigilado`). El ciclo de vida sigue en `ChatService`: `create_session` `:434`, `list_sessions` `:487`, `get_session` `:490`, `update_checkin` `:498`, `rename_session` `:648`, `end_session` `:673` y `list_messages` `:1489`. `session_router._get_chat_service` (`:64`) construye el proveedor del modelo (`:72`) también para las cinco rutas que nunca lo llaman. | `SessionService` con esos siete métodos y una dependencia del router sin proveedor. |
| **A-10** · `Settings` en `pages/` | Vigente | `pages/Settings.tsx` (1 287 líneas). Lo importan `StudentLayout.tsx:7` (el componente) y, por el tipo `TabId`, `StudentSidebarV3.tsx:26`, `UserMenu.tsx:13` y `types/studentOutlet.ts:1`. `/settings` redirige a `/home` (`App.tsx:205`). | Lo mueve a `components/settings/`, con `TabId` en `types/studentOutlet.ts`, y una prueba vigila que `pages/` solo tenga rutas. |
| **MUE2-06** · formularios duplicados | Cambiado | `ActionsForm` en `Reports.tsx:293-415` y `SafetyEvents.tsx:436-562` ya no son idénticos: difieren en 24 y 28 líneas por los textos de cada dominio, el estado cerrado y «Guardando…» frente a «Guardando...». El renombrado y la confirmación de finalizar siguen copiados en `Chat.tsx:620-629`, `:779-795` y `:1299-1310`, y en `Voice.tsx:621-632`, `:801-818` y `:820-831`. Voz, además, calla a Mabel y suelta el micrófono antes de finalizar. | Un `FormularioDeEstado` compartido que recibe el vocabulario de cada pantalla, y un hook `useFinalizarYRenombrar` para Chat y Voz. |
| **Duplicación** · capa del modal (×5) | Cambiado | El comportamiento (trampa de foco, Escape) está en `useDialogoModal` desde el 2026-09-17, en 19 de los 21 diálogos. Los otros dos son de `Config.tsx` y son C-4 de ⑬. El marcado se queda en cada modal por una decisión escrita en `useDialogoModal.ts:20-28`. Solo quedan cuatro capas idénticas, las de los modales de usuarios (`BulkActionModal.tsx:237`, `ChangeRoleModal.tsx:154`, `DisableUserModal.tsx:99` y `EnableUserModal.tsx:92`). | Nada (ver «Qué NO se hace»). |
| **Duplicación** · cascarón de página (×5) | Cambiado | Ahora en las ocho páginas del panel, y con variantes: título de 28 o 30 px, margen de 22, 24 o 28, ancho de 1 180, 1 200 o 1 440. | Pasa a ⑬: unificarlo cambia lo que se ve. |
| **Duplicación** · banner de error (×6) | Cambiado | `BannerDeError` existe desde `be02526` y lo usan los cuatro listados. Quedan cuatro copias en línea: `Dashboard.tsx:581`, `Config.tsx:1169` y `:2502`, y `Metrics.tsx:159`. | Pasa a ⑬, que ya lo nombra en CON2-01b. |
| **Duplicación** · filas CSV (×2) | Cambiado | Tres envoltorios idénticos (`reports_router.py:86`, `safety_events_router.py:139` y `metrics_router.py:200`), el de la bitácora (`audit_logs_router.py:257`) y cuatro `StreamingResponse` (`:100`, `:153`, `:206` y `:325`). | `respuesta_csv()`. |
| **Duplicación** · PK UUID (×15) | Cambiado | Son 13 modelos, no 15: `preferences` usa `user_id` y `system_config`, una clave de texto. `UUIDMixin` (`models/base.py:12`) sigue sin usarse. | Los trece heredan `UUIDMixin`, sin cambiar el esquema. |
| **MUE2-02** · `exigir_clave()` ×4 | Cambiado | La prueba de cableado existe desde ① (`test_exportaciones_sin_clave.py`, `1261273`). Las cuatro llamadas siguen: `audit_logs_router.py:213`, `metrics_router.py:180`, `reports_router.py:84` y `safety_events_router.py:137`. | La llamada pasa a `respuesta_csv()`. |

## Estado de la parte del cliente (2026-11-03)

Se verificó de nuevo sobre `6d96d36` (`release/testing`), leyendo el código y midiendo con `wc -l`, y se implementó en la misma jornada. Los hallazgos del cliente siguen vigentes; la tabla de arriba se queda como la dejó la verificación del 2026-09-27, y esto es lo que cambió desde entonces y lo que se hizo.

| Hallazgo | Hoy, antes de este cambio | Qué se hizo |
|---|---|---|
| **A-7** · `Config.tsx` | 1 836 líneas (`SeccionDelModelo` y los dos diálogos de la detección ya habían salido en ⑧ y ⑬) | 134 líneas: la página carga y compone. `components/admin/config/` guarda las cuatro secciones restantes (`GuardrailsSection` baja de 718 a 377 al sacar cinco piezas que solo pintan), las piezas comunes, los tipos y los lectores |
| **A-7** · `SafetyEvents.tsx` | 1 879 | 547: `components/admin/eventos/` |
| **A-7** · `Chat.tsx` y `Voice.tsx` | 1 541 y 1 503 | 957 y 1 012. Lo que queda es la orquestación del turno (abrir la conversación, enviar, reintentar, la voz), un estado entrelazado que no tiene frontera limpia sin pruebas nuevas; entran en la tabla del trinquete con su motivo |
| **A-7** · `Metrics.tsx` | 1 205 | 333: una pestaña por archivo en `components/admin/metricas/`. Entra aunque la propuesta decía que no, porque la frontera era limpia y la tarea lo pide; T-2 (⑨) tipará las respuestas en los archivos de las pestañas |
| **A-7** · `StudentSidebarV3.tsx`, `Users.tsx`, `UserDetailDrawer.tsx`, `CheckIn.tsx` | 1 138, 1 017, 1 005 y 991 | 483, 543, 588 y 587 |
| **A-10** · `Settings` en `pages/` | 1 174 líneas, con cuatro importadores | `components/settings/Settings.tsx` (586), con sus cuatro pestañas como archivos hermanos y tres hooks; `TabId` en `types/studentOutlet.ts` |
| **MUE2-06** · `ActionsForm` ×2 | seguían divergiendo | `components/admin/FormularioDeEstado.tsx`; cada pantalla conserva su vocabulario |
| **MUE2-06** · finalizar y renombrar ×2 | copiados entre `Chat.tsx` y `Voice.tsx` | `hooks/useFinalizarYRenombrar.ts` |

Sigue pasando de 600 líneas, y figura en la tabla del trinquete con su motivo, lo que no estaba en la lista: `SessionDetail`, `Reports`, `Dashboard`, `Consent`, `BulkActionModal`, `CheckinContextPopover`, `AuditLogs`, `Onboarding` y `Home`, más `Chat` y `Voice`. `stores/` y `api/` quedan fuera del trinquete hasta que ⑨ termine.

## Estado de la parte del servidor (2026-11-03)

Verificado sobre `7c4dbf9` (`release/testing`, con ⑨ y ⑩ integrados) leyendo el código y midiendo con `wc -l`; las rutas y líneas, en la tarea 3.1. El PO pidió el mismo día la arquitectura limpia sin ninguna regresión (decisión 88), y el orquestador repartió la zona: esta rama parte los tres servicios grandes, adopta `UUIDMixin` y deja el vocabulario de roles en un sitio; `respuesta_csv()` y lo demás de `routers/` son del agente de ⑯.

| Hallazgo | Hoy, antes de este cambio | Qué se hace |
|---|---|---|
| **A-7** · `chat_service.py` | 1 918 líneas (1 499 el 27 de septiembre): entraron el reintento (P01), la segunda capa, la guarda de números y el saludo con latido | `SessionService` (ARQ2-03b, abajo) y tres módulos de funciones puras en `services/chat/`: las líneas de crisis, la entrada del modelo (también la del turno, la del saludo y su instrucción) y los avisos del turno (con la traducción del fallo del proveedor) |
| **A-7** · `metrics_service.py` | 1 111 líneas (1 719 el 27): el retiro del estudio quitó la pestaña Estudio, y ⑩ sacó la regla de elegibilidad a `ResearchEligibilityRepository` | Una superficie por módulo (Resumen, Uso, Bienestar, Rendimiento, Seguridad y la exportación), con el SQL tal cual. La propuesta del 27 decía que no se tocaba porque su parte era A-2b de ⑩; ⑩ ya la hizo, y lo que queda es un corte mecánico |
| **A-7** · `users_service.py` | 1 107 líneas (956 el 27) | Listado, ficha, acciones sobre la cuenta y roles, cada uno en su módulo |
| **ARQ2-03b** · `SessionService` | El ciclo de vida sigue en `ChatService`, y el router construye el proveedor para las cinco rutas que no lo llaman | `services/session_service.py` con los siete métodos. `ChatService` hereda de él: conserva su interfaz pública (el orquestador lo pide) sin métodos puente. El router gana `_get_session_service` |
| **Clave UUID** | Once modelos, no trece (migración 016) | Los once heredan `UUIDMixin` con `sort_order=-1`; `alembic check` sin diferencias |
| **Vocabulario de roles** | `_STAFF_ROLES` en `users_service.py` y tres copias (`middleware/auth.py` dos veces y `scripts/token_de_prueba.py`), más la anotación de `audit_log_action` | `RolDelPersonal` y `ROLES_DEL_PERSONAL` junto a `Rol` en `schemas/vocabularios.py`, y todos los importan |
| **Hallazgo de ⑩** · el enlace de alta | `create_clinical_reviewer` escribe `PasswordResetToken` con `self.db.add` | `PasswordResetRepository.create`, una sola vía para esa tabla |

## What Changes

- **Red estructural primero.** Un trinquete de tamaño en cada suite: un archivo de más de 600 líneas figura en una tabla con su techo y su motivo, y no puede crecer. Y una prueba vigila que `pages/` solo contenga rutas.
- **A-10**: `pages/Settings.tsx` pasa a `components/settings/Settings.tsx`, y `TabId`, a `types/studentOutlet.ts`. La documentación que lo cita se corrige en el mismo commit.
- **A-7 en el frontend**: `Config.tsx` se parte en cinco secciones bajo `components/admin/config/`, con sus piezas comunes y sus lectores de valores aparte. La página conserva la carga de `/admin/config` y compone las secciones. Antes se fija su comportamiento con pruebas de caracterización, incluido el bloqueo del estudio.
- **ARQ2-03b**: `services/session_service.py` con los siete métodos del ciclo de vida.
  - `ChatService` conserva el turno (enviar, saludar, titular y sus anotaciones) y hereda de `SessionService` *(2026-11-03: hereda en vez de componer, para conservar su interfaz pública sin métodos puente; decisión 15 del diseño)*.
  - El router usa una dependencia sin proveedor para las cinco rutas que no llaman al modelo.
- **A-7 en el backend**: las funciones puras que arman la entrada del modelo (sufijo de voz, bloque de líneas de crisis, bloque del check-in, inyección en el primer turno y limpieza de markdown) pasan a `services/entrada_del_modelo.py`. Lo que lee la base se queda en el servicio. *(2026-11-03: a tres módulos de `services/chat/`, con la entrada del turno y la del saludo y los avisos del turno; y `metrics_service.py` y `users_service.py` se parten por superficies. Decisión 15.)*
- **MUE2-06**: `components/admin/FormularioDeEstado.tsx` para Reportes y la cola de crisis, con el vocabulario de cada pantalla, y `hooks/useFinalizarYRenombrar.ts` para Chat y Voz.
- **MUE2-02 y las filas CSV**: `respuesta_csv()` en `app/routers/admin/exportacion_csv.py`.
  - Comprueba la clave.
  - Ejecuta lo que la ruta registra antes de abrir el flujo.
  - Escribe las filas.
  - Los bytes de cada exportación quedan fijados por prueba.
- **Clave primaria UUID**: los trece modelos heredan `UUIDMixin`, con `sort_order=-1` para que `id` siga siendo la primera columna. No hay migración: `alembic check` sin diferencias. *(Once desde la migración 016.)*
- **Vocabulario de roles** *(2026-11-03)*: las cuentas de personal se declaran una vez, junto a `Rol`, y las copias del servidor lo importan.

Ningún comportamiento cambia para el estudiante ni para el panel, con dos excepciones:
- la cola de crisis dirá «Guardando…» donde hoy dice «Guardando...» *(no se aplicó en el cliente, 2026-11-03: se partió sin cambiar nada de lo que se ve, y cada pantalla conserva su texto; unificarlo es una decisión de coherencia del panel)*;
- crear, listar, leer, cambiar una conversación y listar sus mensajes dejan de construir el proveedor del modelo: una consulta a `system_config` y un cliente menos por petición.

## Capabilities

### New Capabilities
- `organizacion-del-codigo`: invariantes verificables de la estructura: el trinquete de tamaño por archivo y que `pages/` solo contenga rutas.

### Modified Capabilities
- `exportaciones-csv`:
  - se modifica «Ninguna exportación CSV empieza sin clave de seudónimos», porque la comprobación deja las rutas y pasa a `respuesta_csv()`; el requisito recoge además lo que su prueba ya afirmaba, que sin clave no se registra la exportación;
  - se añaden la función única y el formato fijado.
- `sesiones-de-chat`: se añaden tres requisitos:
  - solo el dueño de una conversación la lee o la cambia;
  - las rutas que no llaman al modelo no construyen el proveedor;
  - el contrato de errores del ciclo de vida.
- `database-models`: se añade que la clave UUID se declara una sola vez.
- `eventos-de-seguridad`: se añade el formulario compartido sin mezcla de vocabularios.
- `cliente-del-chat`: se añade que finalizar y renombrar se comportan igual en Chat y en Voz.
- `admin-ui`: se añade lo que Configuración conserva al partirse, con el bloqueo del estudio.

Ningún requisito existente cambia, salvo el de `exportaciones-csv`.

## Impact

- **Backend**:
  - `app/services/chat_service.py` y dos módulos nuevos, `app/services/session_service.py` y `app/services/entrada_del_modelo.py`;
  - `app/routers/session_router.py`;
  - un módulo nuevo, `app/routers/admin/exportacion_csv.py`, y los cuatro routers de exportación;
  - `app/models/base.py` y trece modelos;
  - un comentario de `app/services/admin/config_service.py`;
  - los imports de `scripts/banco_de_prompts.py`.
- **Frontend**:
  - `pages/Settings.tsx`, que se mueve, y sus cuatro importadores;
  - `pages/admin/Config.tsx` y `components/admin/config/`;
  - `pages/admin/Reports.tsx`, `pages/admin/SafetyEvents.tsx` y `components/admin/FormularioDeEstado.tsx`;
  - `pages/Chat.tsx`, `pages/Voice.tsx` y `hooks/useFinalizarYRenombrar.ts`;
  - comentarios de `hooks/useDialogoModal.ts`, `components/sos/lineasDeRespaldo.ts` y `utils/lineasMarcables.ts`.
- **Pruebas**:
  - nuevas: trinquetes, páginas, caracterización de Configuración, del formulario, de finalizar y renombrar, y del ciclo de vida; bytes de las exportaciones y entrada del modelo; clave UUID;
  - ajustadas, sin tocar sus aserciones: `test_ajuste_del_checkin.py`, `test_renombrar_conversacion.py`, `test_escrituras_de_la_sesion.py`, `test_topes_del_checkin.py`, `test_bitacora_sin_correos_al_escribir.py`, `test_lineas_de_crisis_en_el_prompt.py`, `tokens-de-color.test.ts` y `vistas-de-sesion.test.tsx`;
  - la base falsa de conversaciones pasa a `tests/support.py`.
- **Documentación**: `CLAUDE.md`, `docs/FRONTEND_COMPONENTS.md`, `docs/BACKEND_SERVICES.md`, `docs/ADMIN_PANEL.md`, `docs/INTERFACES_MVP.md`, `docs/FASE_9_AVATAR_3D_SPEC.md`, `docs/DB_SCHEMA.md`, `docs/TECH_STACK.md`, `docs/TESTING_STRATEGY.md` y `docs/PLAN_DE_MITIGACION_2026-09-24.md`.
- **Sin** migraciones, cambios de API ni variables de entorno.

## Ventana y orden

**Ventana C**, después de la recogida de datos y de que el PO descargue las exportaciones definitivas del estudio. Toca el código que escribe `sessions` (el check-in y su rastro son un instrumento de la tesis) y el que produce las exportaciones. El plan no marca nada de este cambio como adelantable. El trinquete, que es solo una prueba, cabría en la B, pero se desaconseja: añade fricción a los arreglos pequeños de la congelación y no protege nada que cambie durante el estudio.

**Tiene que ir después de:**
- **⑧ `limpieza-previa`, grupo 7** (en curso en otra rama). Toca los mismos archivos:
  - `pages/Settings.tsx`, por el import de `Card.tsx`;
  - `ConfirmModal.tsx`;
  - `Composer.tsx`;
  - la fila «Versión de la app» de la sección de estado de `Config.tsx`;
  - `docs/FRONTEND_COMPONENTS.md`.
- **⑯ `convenciones-y-herramientas`, la parte C-5**, para el grupo de la clave UUID. Cuatro de los trece modelos siguen sin formato (`empathy_rating.py`, `message.py`, `session.py` y `session_rating.py`). Si C-5 no llegó antes, esos cuatro se formatean aquí en un commit aislado, comprobando que el AST no cambia.
- **Preferiblemente, ⑫ `ci-completo`.** Las e2e sembradas son la red de un cambio sin comportamiento nuevo, y Postgres en el CI aplicaría `alembic check` al grupo de la clave UUID. Sin ⑫, las e2e se corren en local, como en ① a ⑧.

**Conviene que vaya antes de:**
- **⑩ `capas-y-transacciones`**: A-3 pone el método de las valoraciones directamente en `SessionService`, y A-4 reparte los `commit` entre servicios con una sola responsabilidad cada uno.
- **⑨ `contratos-en-las-fronteras`**: A-5 convierte una llamada del formulario compartido en vez de dos, y A-1 trabaja sobre un `chat_service.py` más pequeño. `Metrics.tsx` no se parte aquí: se hará después de T-2.
- **La parte P3 de ⑬ `coherencia-del-panel`**: C-4 y CAL2-03 caen en archivos pequeños (los diálogos de guardrails y la sección de consentimiento), y ⑬ recibe el banner y el cascarón.
- **E-4 de ⑮ `rendimiento`**: la paginación por clave de las exportaciones se escribe una vez detrás de `respuesta_csv()`.

**Sin orden entre los dos: ⑭ `sesion-y-cabeceras`.** Si su botón de supresión (P2) entra antes, A-10 lo mueve con el archivo; si entra después, lo escribe en la ruta nueva.

Se implementa en una rama propia, un commit por grupo para poder revertir cada uno, y se despliega solo, con un merge que pide el PO.

## Decisiones del PO que aplica

- **2026-09-25**: formalizar la mitigación en OpenSpec; este cambio es del ciclo posterior al estudio y se despliega por separado.
- **2026-09-24**: el estudio corre con Mabel-Gemma4. Por eso nada de esto toca el camino del chat durante la recogida.
- **2026-09-22**: regla de idioma de los identificadores. Los nombres existentes no se cambian (`ChatService`, `create_session`, `ConsentSection`, `UUIDMixin`), y los módulos nuevos de concepto nuevo van en español (`FormularioDeEstado`, `useFinalizarYRenombrar`, `respuesta_csv`, `entrada_del_modelo`).
- **2026-09-25** (plan §9, 3): los estados de un evento son «Sin revisar / Revisado / Resuelto». Lo aplicó ②, y el formulario compartido lo conserva.
- **2026-09-26** (②): un mismo tope de 2 000 caracteres para las notas de eventos y de reportes. El formulario compartido lo conserva.
- **2026-09-22** (R-1): cada exportación firma en su propio espacio de seudónimos. Este cambio no mueve ninguna llamada a `seudonimo()`.
- **2026-09-26** (⑥, flujo aprobado): sin historial, turnos firmados y un saludo por conversación. `_contexto_firmado` y `_anotar_saludo` se quedan en `ChatService`.
- **2026-09-26** (⑧ 7.4): la «Versión de la app» recibe el hash corto del commit en el build. Esa fila se mueve con la sección de estado cuando ⑧ la haya cambiado.
- **D-29** (2026-09-14): la identidad en la cola de crisis. El formulario compartido no muestra ni toca identidad, y el detalle del evento no se mueve.

## Qué NO se hace

- **No partir `chat_service.py` por rangos de líneas.** El corte es por responsabilidad: el ciclo de vida sale y el turno se queda. Tampoco se mueven al `SessionService` las anotaciones que el turno hace mientras llama al modelo (turno fallido, marca del saludo y título): la atomicidad la da `fusionar_meta` desde ARQ2-02, y moverlas tocaría la disciplina de R2-5 sin ganar nada.
- **No tocar `metrics_service.py`.** Su parte de A-7 es A-2b de ⑩, y reescribirlo entero lo desaconseja la auditoría. *(2026-11-03: ⑩ ya hizo A-2b, y el orquestador pidió partirlo. Se parte por superficies sin reescribir nada: cada consulta y cada llamada a `research_user_id_filter` se mueve tal cual.)*
- **No envolver los diálogos en un componente de capa.** La decisión escrita en `useDialogoModal.ts:20-28` dice que el marcado es de cada modal.
- **No adoptar `BannerDeError` ni unificar el cascarón de página.** Cambian lo que se ve y son de ⑬.
- **No partir `StudyImports.tsx`.** Se retiró el 2026-10-18 (decisión 63). `Metrics.tsx` sí se partió el 2026-11-03 (ver «Estado de la parte del cliente»): el corte es por pestañas, con el código tal cual, y no adelanta T-2 (⑨).
- **No migrar Dashboard, Métricas ni Configuración a `useListadoAdmin`**: no son listados.
- **No fundir los vocabularios de estado de Reportes y de la cola de crisis.**
- **No cambiar textos ni protocolos:**
  - ni las tildes de los `detail=` (C-2, ⑯);
  - ni los centinelas casados por subcadena (A-8, ⑯);
  - ni el sobre SSE (A-1, ⑨).

  La única excepción es «Guardando…».
- **No formatear archivos enteros** (C-5 es de ⑯), salvo el caso de los cuatro modelos.
- **No cambiar el esquema.** `UUIDMixin` no lleva migración, y si `alembic check` diera alguna diferencia, se para.
- **No tocar la exportación ARCO del estudiante** (`/users/me/export`): no firma seudónimos ni necesita clave.
- **No mover archivos sin corregir en el mismo commit la documentación viva que los cita.** Tampoco se reescriben documentos históricos: las auditorías, `DECISIONES.md`, `FASES_IMPLEMENTACION.md`, `AUDITORIA_MANUALES_2026-05-24.md` y los cambios archivados.
- **No renombrar identificadores ni pruebas solo por idioma** (regla del PO).
