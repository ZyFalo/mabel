## Context

Verificado el 2026-09-27 sobre `eb92db2` (el código es el de `ef68825`: el commit nuevo solo añade un guion de medición y una fila del plan). Versiones fijadas por `fijar-dependencias`: SQLAlchemy 2.1.1, Alembic 1.20.0, ruff 0.16.9.

**Tamaños**, en líneas como `wc -l`, sin pruebas:

| Archivo | `ce56fbc` (24-sep) | Hoy |
|---|---|---|
| `frontend/src/pages/admin/Config.tsx` | 2 553 | 2 564 |
| `backend/app/services/chat_service.py` | 1 242 | 1 499 |
| `backend/app/services/admin/metrics_service.py` | 1 748 | 1 719 |
| `frontend/src/pages/Settings.tsx` | 1 287 | 1 287 |
| `frontend/src/pages/Chat.tsx` / `Voice.tsx` | 1 286 / 1 242 | 1 322 / 1 351 |
| `frontend/src/pages/admin/Reports.tsx` / `SafetyEvents.tsx` | 1 011 / 1 767 | 1 013 / 1 764 |

- Pasan de 1 000 líneas 13 archivos de código, el mismo conjunto que el 24. `index.css` (1 322) no cuenta: es la hoja de tokens.
- Pasan de 600 líneas 20 archivos `.ts`/`.tsx` del frontend (19 el 24; entró `chatStore.ts`, de 425 a 609, con ⑥) y 6 del backend (`metrics_service`, `chat_service`, `users_service` 956, `study_import_service` 930, `config_service` 702 y `vigilancia` 651).
- De `chat_service.py`, entre `ce56fbc` y hoy, entraron 407 líneas y salieron 150, en siete commits de ③, ④, ⑥, ⑦ y ⑧.

**`Config.tsx`**:
- Cinco secciones: `ConsentSection` (`:276`), `GuardrailsSection` (`:897`, con sus diálogos `OverrideConfirmModal` `:639` y `DisableGuardrailsModal` `:731`), `HotlinesSection` (`:1594`), `GeminiSection` (`:1806`) y `SystemStatusSection` (`:2236`).
- La página (`:2414`) carga `/admin/config` una vez y pasa a cada sección sus valores iniciales y `onChanged={loadConfig}`. Las secciones no comparten estado entre sí.
- Piezas comunes: `SectionCard` (las cinco secciones), `SaveButton` (tres), `formatDateTime` (Consentimiento y Guardrails), e `InfoTile` y `formatRelativeTime` (Motor y Estado). Los tipos y los lectores `as*` los usa la página.
- Llamadas: consentimiento (`GET /admin/consent-versions`, `GET /consent-versions/active`, `POST /admin/consent-versions`, `POST …/{id}/publish`, `DELETE …/{id}`); guardrails (`PATCH /admin/config/{safety_keywords|sos_severity_threshold|guardrails_enabled|study_lock_enabled}`); líneas (`PATCH /admin/config/sos_hotline_numbers`); motor (`GET /admin/llm-info`, `PATCH /admin/config/llm_provider_active`, `POST /admin/config/gemini/test`); estado (`GET /admin/services-health`).
- **El bloqueo del estudio** (`guardedSave`, `:989`) es una guarda de integridad del estudio. Con `study_lock_enabled` activo, guardar una clave bloqueada abre `OverrideConfirmModal`, y solo al confirmar reenvía el `PATCH` con `X-Study-Lock-Override: true`. Sin bloqueo, el `PATCH` sale sin esa cabecera, y un 423 muestra el aviso. El servidor responde 423 sin la cabecera (`config_router.py:83-94`).
- Red actual: solo `editor-de-lineas-sos.test.tsx` (sección de líneas) y, en las e2e, `panel-accesibilidad` y `panel-estados`. Nada fija las otras cuatro secciones ni el bloqueo.

**`chat_service.py`**:
- A nivel de módulo, `:29-296` son funciones puras que arman la entrada del modelo (≈ 268 líneas): el sufijo de voz, las líneas de crisis y su respaldo, el bloque del check-in, el corchete de contexto, la inyección en el primer turno y la limpieza de markdown. `:297-360` son las constantes y los cierres del turno.
- `ChatService` tiene:
  - el ciclo de vida (≈ 187 líneas): `create_session`, `list_sessions`, `get_session`, `update_checkin`, `rename_session`, `end_session` y `list_messages`;
  - el turno: `validate_send`, `send_message` (`:730`, 385 líneas), `_maybe_title_session`, `es_de_riesgo` y `generate_greeting` (`:1216`, 273 líneas);
  - las anotaciones del turno: `_anotar_turno_fallido`, `_anotar_saludo` y `_contexto_firmado`;
  - y `_lineas_de_crisis`, que lee `system_config`.
- La comprobación de propiedad vive en `get_session` (`:490`). La usan las siete rutas con `{session_id}`: `validate_send`, `send_message`, `generate_greeting` y `list_messages` pasan por ella antes de leer nada más.
- `session_router._get_chat_service` (`:64`) resuelve el proveedor con `get_llm_provider(db)` (`:72`), que lee todas las filas de `system_config` en un SELECT (`SystemConfigRepository._ensure_cache`) y construye un cliente del adaptador. Lo hace también para crear (`:89`), listar (`:122`), leer (`:130`), cambiar (`:145`) y listar mensajes (`:323`), que nunca llaman al modelo.
- Red actual:
  - de la propiedad: `update_checkin` (`test_ajuste_del_checkin.py:223`), `rename_session` (`test_renombrar_conversacion.py:126`) y el envío por HTTP (`test_send_message_status.py:287`). Nada prueba leer, finalizar ni listar mensajes de una conversación ajena;
  - del ciclo de vida: ninguna prueba de `create_session` (salvo el doble de `test_topes_del_checkin.py`), `list_sessions`, `get_session`, `end_session` ni `list_messages`.
- Construyen `ChatService` para llamar al ciclo de vida: `test_ajuste_del_checkin.py:129`, `test_renombrar_conversacion.py:80` y `test_escrituras_de_la_sesion.py:261`. `test_topes_del_checkin.py:66` sustituye `session_router._get_chat_service` por identidad.
- Importan ayudantes del prompt desde `chat_service`: `test_lineas_de_crisis_en_el_prompt.py:48-53` y `scripts/banco_de_prompts.py:61-68`. Los comentarios de `config_service.py:54`, `lineasDeRespaldo.ts:20`, `lineasMarcables.ts:18` y `respaldo-de-crisis.test.ts:36` nombran `chat_service.py`.

**`Settings.tsx`**:
- Lo importan `StudentLayout.tsx:7` (el componente) y, por el tipo `TabId` (`Settings.tsx:34`), `StudentSidebarV3.tsx:26`, `UserMenu.tsx:13` y `types/studentOutlet.ts:1`.
- `tokens-de-color.test.ts:387` guarda una excepción con la ruta `pages/Settings.tsx`. Cada excepción exige encontrar sus usos exactos, así que mover el archivo sin moverla hace caer la prueba.
- `vistas-de-sesion.test.tsx:146` lo importa como `../Settings`.
- `App.tsx` importa las 16 páginas del estudiante de forma directa y las 8 del panel con `lazy` (`:57-74`).

**Formularios**:
- Los dos `ActionsForm` (`Reports.tsx:293-415`, 123 líneas; `SafetyEvents.tsx:436-562`, 127) difieren en 24 y 28 líneas. Cambian los textos del dominio: el aviso de éxito (la cola usa `nombreDelEstado`, de `constants/estadosDeEventos.ts`), los de 409 y de error, el estado cerrado (estilo propio en cada una), la etiqueta, el marcador y la ayuda de la nota (Reportes tiene uno por destino), y «Guardando…» frente a «Guardando...».
- Los dos usan `NOTA_DE_REVISION_MAX` (`constants/notasDeRevision.ts`). La única prueba es la del tope (`estados-de-eventos-en-el-panel.test.tsx`); ninguna fija el envío.
- Chat y Voz repiten `handleEndSession`, el diálogo de finalizar (su texto depende de `save_history`) y el manejador de renombrar. Voz, además, llama a `stopTts()` y `abortListening()` antes de terminar.
- `saludo-sin-historial.test.tsx` y `vistas-de-sesion.test.tsx` ya montan Chat y Voz en vitest.

**Exportaciones**:
- Métricas y bitácora comprueban la clave, escriben su fila `export_data` y confirman antes de abrir el flujo.
- Reportes y la cola de crisis escriben la fila dentro del generador del servicio, que sin clave no llega a existir.
- `test_exportaciones_sin_clave.py` (①) recorre las rutas `.csv` y afirma que sin clave no sale nada ni se registra nada.
- `test_bitacora_sin_correos_al_escribir.py:193` parchea `audit_logs_router.exigir_clave` por nombre.
- `test_espacios_de_seudonimos.py` ata las llamadas a `seudonimo()` a sus archivos (`ESPACIOS_DE_CADA_ARCHIVO`).
- Ninguna e2e descarga un CSV.

**Clave primaria**:
- Trece modelos declaran `id` igual que `UUIDMixin`: `UUID(as_uuid=True)`, `primary_key=True`, `server_default=text("gen_random_uuid()")`.
- En SQLAlchemy las columnas de un mixin se colocan detrás de las de la clase, salvo que se ordenen con `mapped_column(sort_order=…)`, cuyo valor por defecto es 0 (Context7, `mapping_api`).
- Solo leen `__table__.columns` tres pruebas, y por nombre.
- Cuatro de los trece archivos siguen sin formato de ruff (`empathy_rating.py`, `message.py`, `session.py` y `session_rating.py`). Los routers y servicios que se tocan están formateados, y los archivos del frontend pasan Prettier.

**Documentación**:
- `scripts/verify_docs.py --report-only` da 50 violaciones hoy. Comprueba rutas citadas y rangos `archivo:línea`.
- `docs/ADMIN_PANEL.md:1061`, `:1080`, `:1087`, `:1094` y `:1107` citan líneas de `Config.tsx` que quedarán fuera de rango.

**Red de pruebas**:
- pytest: 2 295 recogidas hoy.
- vitest: 534 y e2e: 138, de ellas 52 del panel (`CLAUDE.md`, 2026-09-26).
- Las e2e solo corren en esta máquina hasta ⑫ (CAL2-04).

## Goals / Non-Goals

**Goals:**
- `Config.tsx` pasa a ser una página que compone cinco secciones, cada una en su módulo, con el mismo comportamiento, bloqueo del estudio incluido.
- `chat_service.py` deja el ciclo de vida de la conversación en `SessionService` y el armado puro de la entrada del modelo en su propio módulo. Las rutas que no llaman al modelo dejan de construir el proveedor.
- `pages/` contiene solo rutas, y una prueba lo vigila.
- Un solo formulario de cambio de estado para Reportes y la cola de crisis, cada una con su vocabulario, y un solo flujo de finalizar y renombrar para Chat y Voz.
- Una sola `respuesta_csv()` para las cuatro exportaciones, con la clave dentro y los bytes fijados.
- `UUIDMixin` en los trece modelos, sin cambio de esquema.
- Ningún archivo crece sin que se vea (trinquete).
- Ningún archivo del cliente de más de 900 líneas, salvo los que figuren en la tabla con su motivo (parte del cliente, 2026-11-03).
- Cubrir, de paso, lo que el ciclo de vida no tenía probado, empezando por la propiedad de la conversación.

**Non-Goals:**
- `metrics_service.py` (A-2b, ⑩), el banner y el cascarón de página (⑬) y la capa de los diálogos (decisión escrita). `StudyImports.tsx` se retiró el 2026-10-18; `Metrics.tsx` entró el 2026-11-03 (decisión 14).
- Cualquier cambio de texto, protocolo, transacción o paginación: C-2 y A-8 (⑯), A-1 (⑨), A-4 (⑩) y E-4 (⑮).
- Cambios de esquema, de API o de variables de entorno.

## Decisions

1. **Orden dentro del cambio: de lo pequeño a lo arriesgado, un commit por grupo.** Primero la red estructural, después A-10, Configuración, los dos formularios, las exportaciones y la clave UUID, y al final `SessionService` y la entrada del modelo.
   - Cada grupo empieza por la prueba que fija el comportamiento, y termina con las suites y la mutación del arreglo sobre el código ya movido. La mutación es lo que demuestra que la prueba ejercita el sitio nuevo y no una copia vieja.
   - *Descartado*: un solo commit con todo. Impide revertir un grupo sin los demás, y un diff así no se revisa bien.
   - *Descartado*: empezar por `SessionService`. Es el grupo de más riesgo, y conviene llegar a él con la red estructural y el procedimiento ya probados.

2. **El trinquete: una tabla de techos por archivo en cada suite, con un umbral de 600 líneas.** Afecta a `backend/tests/test_tamano_de_los_archivos.py` y `frontend/src/test/tamano-de-los-archivos.test.ts`.
   - Un archivo por encima del umbral figura con su techo y su motivo, y no puede superarlo. Uno que no figura no puede pasar del umbral. Una entrada cuyo archivo desapareció o bajó del umbral hace fallar la prueba hasta retirarla.
   - Subir un techo se hace en el mismo commit que hace crecer el archivo, con su motivo: queda a la vista en la revisión. Es el patrón de `EXCEPCIONES` de `tokens-de-color.test.ts`.
   - Se miden `.py` de `backend/app` y `.ts`/`.tsx` de `frontend/src`, sin pruebas ni hojas de estilo.
   - Umbral de 600: es el que usó la auditoría para el frontend, y en el backend recoge los seis archivos grandes.
   - *Descartado*: un presupuesto global de líneas. Esconde el crecimiento de un archivo detrás de lo que baja otro.
   - *Descartado*: `max-lines` de ESLint. Solo cubre el frontend, ruff no tiene equivalente, y serían dos mecanismos con sus excepciones en la configuración.
   - *Descartado*: un techo único por encima de 1 000. Dejaría crecer sin aviso los veinte archivos de entre 600 y 1 000.

3. **`pages/` solo rutas, comprobado leyendo `App.tsx`** (`frontend/src/test/paginas-son-rutas.test.ts`).
   - Todo `.tsx` de `pages/` (sin `__pruebas__`) tiene que importarse en `App.tsx`, directo o con `lazy`, y usarse en un `<Route>`.
   - Ningún módulo fuera de `pages/`, salvo `App.tsx` y las pruebas, puede importar de `pages/`.
   - *Descartado*: `no-restricted-imports` de ESLint. Solo cubre la segunda mitad, y `eslint.config.js` lo toca ⑯ (MUE2-04).

4. **`Settings` a `components/settings/Settings.tsx`, y `TabId` a `types/studentOutlet.ts`**, que es donde ya se tipa `openSettings(tab?: TabId)`.
   - Se mueve con `git mv` para conservar el historial, y el nombre no cambia (regla de idioma).
   - *Descartado*: `components/layout/`. Ajustes es un diálogo con su contenido, no una pieza del marco.
   - *Descartado*: dejarlo en `pages/` con una excepción en la prueba. Anula la invariante.

5. **Configuración: un módulo por sección en `components/admin/config/`.** *(Implementado el 2026-11-03 con otros nombres: ver la decisión 14.)*
   - Los archivos son `ConsentSection.tsx`, `GuardrailsSection.tsx`, `OverrideConfirmModal.tsx`, `DisableGuardrailsModal.tsx`, `HotlinesSection.tsx`, `GeminiSection.tsx` y `SystemStatusSection.tsx`, más `piezasComunes.tsx` (`SectionCard`, `SaveButton`, `InfoTile`, `formatDateTime` y `formatRelativeTime`) y `valoresDeConfiguracion.ts` (tipos y lectores `as*`).
   - La página conserva la carga, el banner, el esqueleto y la composición.
   - Los nombres existentes se conservan. La copia de `formatDateTime` se mueve tal cual: sustituirla por `utils/formatoDeFechas.ts` es C-3b de ⑬.
   - Los dos diálogos salen a sus archivos para que C-4 (⑬) les ponga `useDialogoModal` sin abrir la sección.
   - `GuardrailsSection` queda cerca de 720 líneas y entra en la tabla del trinquete con su motivo: su siguiente corte no es mecánico, porque el bloqueo del estudio y la confirmación son estado compartido de toda la sección.
   - *Descartado*: `pages/admin/config/`. Rompe la invariante de la decisión 3.
   - *Descartado*: un contexto o un store para la configuración. Las secciones no comparten estado, y sería maquinaria sin nada que coordinar.

6. **Pruebas de caracterización que sobreviven al corte.**
   - **Configuración**: se prueba montando la página `Config` con `apiClient` sustituido, no las secciones sueltas. Así las pruebas no dependen de dónde vive cada una y pasan igual antes y después.
   - **Ciclo de vida**: entra por HTTP con `get_db` y `require_consent` sustituidos, nunca sustituyendo el servicio. Las dependencias del router son justo lo que la separación cambia, y una prueba que sustituyera `_get_chat_service` moriría con ella.
     - Para eso, la base falsa de `test_escrituras_de_la_sesion.py` pasa a `tests/support.py` y aprende a servir mensajes y preferencias, a no devolver nada de `system_config` y a responder a un segundo alta activa del mismo estudiante con `IntegrityError`, como `uq_sessions_user_active`.
   - *Descartado*: probar cada servicio por separado. No cubre el cableado, que es lo que se mueve.

7. **`FormularioDeEstado`: un componente genérico con el vocabulario y el guardado inyectados.** *(Implementado el 2026-11-03: ver la decisión 14.)*
   - Cada pantalla le pasa sus transiciones, sus etiquetas de acción, sus textos (éxito, 409, error, estado cerrado como elemento propio, y etiqueta, marcador y ayuda de la nota por destino) y la función que hace el `PATCH`.
   - El tope `NOTA_DE_REVISION_MAX`, el recorte de la nota y el `aria-pressed` viven dentro. El estado cerrado lo pinta cada pantalla, para que su estilo no cambie.
   - Nombre en español, como el resto de la capa compartida del panel (`BannerDeError`, `PanelVacio`, `RangoDeFechas`).
   - *Descartado*: un solo vocabulario. Lo prohíben la auditoría y `eventos-de-seguridad` («NO SHALL incluir estados de otros dominios»).
   - *Descartado*: mantener las dos copias. Ya divergieron en una de cada cinco líneas.
   - *Descartado*: un hook sin marcado. Lo duplicado es sobre todo el marcado.

8. **`useFinalizarYRenombrar(id, { guardaHistorial, antesDeFinalizar })`**, en `hooks/`. *(Implementado el 2026-11-03 con otra firma: ver la decisión 14.)* Devuelve `abrirFinalizar`, `renombrar` (indefinido sin `id`) y el elemento del diálogo. Voz le pasa `antesDeFinalizar` con `stopTts` y `abortListening`.
   - Encaja con el contrato de `SessionHeader` (`onFinalizar`, `onRenombrar`) sin tocarlo.
   - *Descartado*: meter la lógica en `SessionHeader`. Es presentacional y compartida, y pasaría a depender del store y de la navegación.
   - *Descartado*: un componente con render prop. Más ceremonia para lo mismo.

9. **`respuesta_csv(nombre, filas, *, antes_de_abrir=None)` en `app/routers/admin/exportacion_csv.py`.**
   - Primero `exigir_clave()`, después `await antes_de_abrir()` (métricas y bitácora pasan su fila `export_data` y su `commit`), y después el `StreamingResponse` de `text/csv` que escribe cada fila con `csv.writer`, con `Content-Disposition` y el nombre de siempre.
   - Reportes y la cola no pasan `antes_de_abrir`: su fila se sigue escribiendo dentro del generador, como hoy.
   - *Descartado*: `core/`. Construye una respuesta HTTP, y la lección de ARQ2-04 es que `core/` no importe FastAPI.
   - *Descartado*: dejar `exigir_clave()` en cada ruta. No quita la duplicación que señaló la auditoría.
   - *Descartado*: un decorador. Escondería el orden clave → registro → flujo, que es justo lo que protege la prueba de ①.

10. **`UUIDMixin` con `sort_order=-1` en su columna.** Así `id` sigue siendo la primera en `__table__.columns`, y el orden de cada tabla no cambia.
    - *Descartado*: retirar `UUIDMixin` y dejar las trece copias. El siguiente modelo copiaría otra vez, quizá con un `default` en Python en vez del `gen_random_uuid()` del servidor.
    - *Descartado*: una clase base con UUID. `preferences` y `system_config` necesitarían otra base; el mixin es el patrón documentado de SQLAlchemy.

11. **El criterio de la separación es «¿llama al modelo?».**
    - `SessionService` (`services/session_service.py`, en inglés como sus hermanos y como los métodos que recibe) se queda con lo que el estudiante hace con su conversación sin el modelo: crear, listar, leer, ajustar el check-in, renombrar, finalizar y listar mensajes, con `MAX_EDICIONES_DE_CHECKIN`.
    - `ChatService` conserva el turno y sus anotaciones, y compone un `SessionService` propio para `get_session`, sin cambiar su constructor. Así las pruebas y los guiones que lo construyen no cambian.
    - El router gana `_get_session_service(db)`, sin proveedor, para las cinco rutas del ciclo de vida.
    - *Descartado*: «¿escribe en `sessions`?». Movería las anotaciones que el turno hace tras el stream y tocaría la disciplina de R2-5 sin ganar nada: la atomicidad de `meta` ya la da `fusionar_meta` desde ARQ2-02.
    - *Descartado*: métodos puente en `ChatService` que deleguen. Serían dos entradas para lo mismo.
    - *Descartado*: cortar por rangos de líneas. Lo desaconseja la auditoría.

12. **La entrada del modelo, en `services/entrada_del_modelo.py`.** Se mueven solo las funciones puras de `:29-296`, con sus nombres, y se actualizan los imports.
    - `_lineas_de_crisis`, que lee `system_config` y nunca levanta, se queda en `ChatService`.
    - Con este corte y el de la decisión 11, `chat_service.py` pasa de 1 499 a unas 1 040 líneas (estimado por rangos; se mide al implementarlo). Solo con `SessionService` se quedaría en unas 1 320.
    - El grupo es independiente de los demás y se puede posponer o revertir solo.
    - *Descartado*: `services/llm/prompts.py`. Guarda el prompt fijo del fine-tune, pasaría de 600 líneas, y la capa LLM no debe saber del respaldo de líneas de crisis que se compara con el panel SOS.
    - *Descartado*: dejarlas. Son otra responsabilidad (qué ve el modelo, frente a cómo se orquesta el turno), y la que tocan los cambios de seguridad del estudiante.

13. **Reparto del alcance con los otros cambios.**
    - El banner y el cascarón pasan a ⑬: unificarlos cambia lo que se ve, y ⑬ tiene la validación visual.
    - La parte de `metrics_service.py` es A-2b de ⑩.
    - La capa de los diálogos no se toca, por la decisión escrita en `useDialogoModal.ts:20-28`: los diálogos difieren en ancho, capa y portal. Solo cuatro capas son idénticas, y unirlas ahorraría unas 60 líneas contra esa decisión.
    - *Descartado*: hacer aquí el banner y el cascarón con propiedades por variante. Se hace dos veces: ⑬ quitaría después esas variantes.

14. **Lo que la implementación del cliente decidió distinto (2026-11-03).** Se hizo sobre `6d96d36`, con el protocolo de siempre: la prueba primero, las suites completas en cada commit y las mutaciones sobre el código ya movido.
    - **Un archivo por responsabilidad, con el código copiado tal cual.** Se movieron bloques de líneas, no se reescribieron: las importaciones se calcularon sobre el código y el resto es el diff mínimo. Los textos, las clases, el orden del DOM, los roles y los `data-testid` no cambian.
    - **Configuración** (`components/admin/config/`): `ConsentSection`, `GuardrailsSection`, `HotlinesSection`, `SystemStatusSection`, `SectionCard`, `SaveButton`, `tipos.ts` y `lectores.ts`. El motor del modelo ya era `SeccionDelModelo` (⑧), y los dos diálogos, `DisableGuardrailsModal` y `OverrideConfirmModal` (⑬). `GuardrailsSection` no necesita entrar en la tabla del trinquete, contra lo que preveía la decisión 5: conserva el estado y los guardados, y compone cinco piezas que solo pintan y reciben sus manejadores por props (`AvisoDeteccionApagada`, `BloqueoDeEstudio`, `InterruptorDeDeteccion`, `UmbralDeSeveridad` y `PalabrasClave`). El estado del bloqueo y de la confirmación sigue compartido y por eso no se mueve.
    - **`FormularioDeEstado`** recibe por props `permitidos`, `etiquetaDeAccion`, `cerrado` (el estado cerrado como elemento, para que su estilo no cambie), `rotuloDeLasNotas`, `marcaDeLaNota`, `ayuda` (un elemento, porque la cola la ata al campo con `aria-describedby` y Reportes no: `describirConLaAyuda`), `textoDeGuardando` y `guardar`. Esta última es de la pantalla y hace la petición y los avisos; el formulario solo evita el doble envío. Cada pantalla conserva un `ActionsForm` delgado que le pasa su vocabulario.
    - **`useFinalizarYRenombrar({ id, antesDeFinalizar })`** devuelve `abrirFinalizar`, `onRenombrar` (indefinido sin `id`) y `dialogoDeFinalizar`, las props del `ConfirmModal`. Lee `save_history` por sí mismo del almacén de preferencias en vez de recibirlo. Voz le pasa `antesDeFinalizar` con `stopTts` y `abortListening`.
    - **Métricas entra**, partida por pestañas en `components/admin/metricas/`, aunque la propuesta decía que no. El corte es mecánico y no adelanta T-2: ⑨ tipará las respuestas en los archivos de cada pestaña.
    - **Chat y Voz** se parten por bloques de JSX con el estado en la página (`HiloDelChat`, `PieDelChat`, `PanelDeMabel`, `ZonaDeMabel`, `ZonaDeLaConversacion`, `ZonaDeControles`) y por hooks con frontera propia (`useSeguimientoDelHilo`, `useCopiarMensaje`). Lo que queda —abrir la conversación, enviar, reintentar, la voz y los subtítulos— es una máquina de estados entrelazada, y partirla exige pruebas de caracterización que no existen: queda fuera, con su techo en la tabla.
    - **Las pruebas que leen código** siguen al código: `tokens-de-color.test.ts` (las excepciones por archivo y la lectura de `ATENUADO`), `capa-compartida-del-panel.test.ts` (que Métricas y las listas usen las piezas comunes, leyendo la página junto con su carpeta), `checkin-barra-fija.test.tsx` y `ocultar-historial.test.tsx` (el texto de Ajustes, que ahora está en cinco archivos). Solo cambia dónde miran, no lo que exigen.
    - **El trinquete del cliente deja fuera `stores/` y `api/`**, que reescribe ⑨. Entrarán cuando termine.
    - **Avisos de `react-hooks` que el compilador de React no veía.** Al partir `Settings.tsx` la regla `set-state-in-effect` empezó a ver tres efectos que antes ignoraba porque el componente no se compilaba; se marcaron como deuda conocida con `eslint-disable-next-line` y su motivo, para no subir el techo de 17 avisos. Otro aviso (`exhaustive-deps` sobre una referencia que pasó a ser prop) se resolvió añadiéndola a las dependencias, sin cambio de comportamiento, porque su identidad es estable.

15. **Lo que la implementación del servidor decide (2026-11-03).** Sobre `7c4dbf9`, con los mismos criterios que la decisión 14: el código se mueve tal cual (texto, SQL, comentarios y nombres) y solo cambian las importaciones y dónde vive cada cosa.
    - **`ChatService` hereda de `SessionService`** en vez de componerlo. El orquestador pidió que `ChatService` conserve su interfaz pública, y las pruebas y los guiones lo construyen para llamar al ciclo de vida (`test_ajuste_del_checkin.py`, `test_renombrar_conversacion.py`, `test_escrituras_de_la_sesion.py`). Con la herencia, `get_session` y los demás métodos existen una sola vez y `ChatService` los ofrece sin un solo método puente; el router construye un `SessionService` para las rutas que no llaman al modelo. El constructor de `ChatService` no cambia.
      - *Descartado*: componer y añadir métodos que deleguen. Son la «dos entradas para lo mismo» que ya descartaba la decisión 11.
      - *Descartado*: componer sin delegar, cambiando las pruebas para que construyan `SessionService`. Rompe la interfaz pública que el orquestador pidió conservar.
    - **Las funciones puras, a `services/chat/`, en tres módulos** y no en un solo `services/entrada_del_modelo.py`: hay más que mover que lo que medía la decisión 12 (1 918 líneas, no 1 499), y en un solo archivo pasaría de 600.
      - `lineas_de_crisis.py`: cuáles valen (`_lineas_usables`, el respaldo), cuáles reconoce la segunda capa y la guarda de números (`_lineas_reconocidas`), y cómo se le dan al modelo (`_bloque_lineas_de_crisis`, `_crisis_lines_system_suffix`). Las usa la entrada, pero también la detección: por eso no van dentro de la entrada.
      - `entrada_del_modelo.py`: el sufijo de voz, la limpieza de markdown, el check-in, el corchete y su inyección, y dos funciones nuevas que son el mismo código que estaba en línea: `entrada_del_turno` (el prompt y los mensajes de un mensaje, con el recorte de la ventana) y `entrada_del_saludo` (los del saludo, con su instrucción, `instruccion_del_saludo`).
      - `avisos_del_turno.py`: lo que lee el estudiante cuando un turno o un saludo no llega (los textos, `con_recordatorio_del_sos`, `_cierre_sin_respuesta`, `_sin_texto`, `SaludoFallido`), y `aviso_del_fallo_del_proveedor`, la cadena de `if` que traducía el `ValueError` del proveedor dentro de `send_message`.
      - `chat_service.py` no reexporta nada de `services/chat/` (revisión de código, 2026-11-03; la primera versión sí, con `X as X`): con dos puertas al mismo nombre, parchear una (`monkeypatch.setattr(chat_service, …)`) cambia solo los sitios que la usan, y la prueba verifica algo distinto de lo que cree. Las pruebas, los guiones y el router importan cada nombre del módulo donde vive, y `tests/test_nombres_del_chat.py` falla si algo se lo pide a `chat_service`. Los registros siguen saliendo con el nombre de `app.services.chat_service`, porque ningún `logging` se mueve: las pruebas que los capturan por ese nombre no cambian.
      - *Descartado*: partir `send_message` en fases (preparar, llamar, cerrar). Comparten el estado del turno (`pre_risk`, `corte`, `full_response`, el reintento) y cada fase recibiría media docena de argumentos: es el mismo caso que la orquestación de `Chat.tsx` en la decisión 14. `chat_service.py` entra en la tabla del trinquete con ese motivo.
    - **`metrics_service.py`, una superficie por módulo** en `services/admin/metricas/` (Resumen, Uso, Bienestar, Rendimiento, Seguridad y la exportación, y las fechas de Bogotá en el suyo). `AdminMetricsService` sigue siendo una clase con los mismos métodos, que reúne las superficies como mezclas (*mixins*) sobre una base común con `db`, `eligibility` y los ayudantes. Los nombres de módulo que las pruebas sustituyen (`metrics_service._bogota_today`, `_utc_now`, `datetime`, `date`) siguen funcionando porque las superficies los leen a través del módulo de fechas, y `metrics_service` los reexporta; las pruebas que los sustituyen apuntan al sitio nuevo sin cambiar lo que afirman.
      - *Descartado*: funciones sueltas con la clase delegando en ellas. Duplica cada firma.
      - *Descartado*: dejarlo entero, como decía la propuesta. Su motivo (A-2b) ya no existe.
    - **`users_service.py`, por listado, ficha, acciones y roles** en `services/admin/usuarios/`, con el mismo patrón de mezclas que Métricas: `AdminUsersService` conserva su interfaz, y `users_service` reexporta `mask_email`, `_voz_del_estudiante` y `HORAS_DEL_ENLACE_DE_ALTA` (no `_STAFF_ROLES`: `acciones.py` lee `ROLES_DEL_PERSONAL` tal cual, sin alias, desde la revisión de código del 2026-11-03).
    - **El vocabulario de roles, junto a `Rol`**: `RolDelPersonal = Literal["admin", "clinical_reviewer"]` y `ROLES_DEL_PERSONAL = frozenset(get_args(RolDelPersonal))` en `schemas/vocabularios.py`, que ya declara `Rol` y `RolAsignable`. El middleware, el servicio de usuarios y el guion del token lo importan; `audit_log_action` anota con `RolDeActor`. Los CHECK de los modelos se quedan como están: son la copia de la base, y `test_vocabularios.py` ya los ata a su alias.
      - *Descartado*: `core/roles.py`. Sería un segundo sitio para el vocabulario que ⑨ acaba de reunir en `vocabularios.py`.
      - *Descartado*: derivar `RolDeActor` de `Rol`. Cambiaría el orden de su `enum` en OpenAPI, y la foto lo vería como un cambio de contrato.

## Risks / Trade-offs

- **[Un corte cambia el comportamiento en silencio]** → Pruebas de caracterización escritas antes y verdes antes y después, y en cada grupo una mutación sobre el código ya movido que las hace caer.
- **[Una prueba sustituye una dependencia o un nombre que deja de existir]** →
  - `test_topes_del_checkin.py` sustituye `_get_chat_service` para crear y ajustar; sin cambiarla, la ruta usaría la base real y fallaría al conectar.
  - `test_bitacora_sin_correos_al_escribir.py` parchea `audit_logs_router.exigir_clave`, y `monkeypatch` levanta si el nombre ya no existe.
  - Las dos fallan de forma ruidosa y se ajustan en el commit de su grupo. Se revisa con el diff que ninguna aserción cambia.
- **[`UUIDMixin` cambia el orden de las columnas]** → `sort_order=-1`, una prueba que fija el orden de las quince tablas y `alembic check` contra el Postgres local sin diferencias. Si apareciera alguna, se para y se consulta el skill `database-schema-designer` (`CLAUDE.md`).
- **[El formato de ruff se mezcla con el cambio en cuatro modelos]** → Si ⑯ no llegó antes, esos cuatro se formatean en un commit aislado y se comprueba que el AST no cambia (`ast.dump` antes y después).
- **[La documentación apunta a archivos movidos o a líneas fuera de rango]** → Cada grupo corrige la documentación viva que cita lo que mueve, y `verify_docs.py` no puede subir de 50 ni dar una violación nueva sobre un archivo movido.
- **[Una excepción o un mapa atados a una ruta]** → La excepción de `tokens-de-color.test.ts` se mueve con `Settings`: la prueba falla si no. Ninguna llamada a `seudonimo()` cambia de archivo, y si alguna lo hiciera, `ESPACIOS_DE_CADA_ARCHIVO` falla hasta actualizarlo.
- **[Código del panel acaba en el paquete del estudiante]** → Las secciones van en `components/admin/config/`, que solo importa la página diferida. `scripts/comprobar-carga-inicial.mjs` (⑥) falla si un trozo del panel entra en la carga inicial. `Settings` ya estaba en ella.
- **[El formulario compartido mezcla dominios]** → Cada pantalla le pasa su vocabulario, y las pruebas afirman los textos de cada una. Una mutación que le pasa el de Reportes a la cola debe caer.
- **[La cola y Reportes dicen «Guardando» de dos maneras]** → En el cliente no se unificó: cada pantalla conserva su texto (la cola «Guardando...», Reportes «Guardando…»), porque el cambio se hizo sin tocar nada de lo que se ve. La prop `textoDeGuardando` lo permite, y unificarlo es una línea cuando ⑬ lo decida.
- **[El ciclo de vida deja de construir el proveedor]** → Es un cambio a favor: una consulta y un cliente menos por petición, y una rareza del proveedor ya no tumba la lista de conversaciones. Lo fija su prueba.
- **[Conflictos con otros cambios de la ventana C]** → Van en secuencia, en el orden de la propuesta. ⑪ no se empieza con ⑩, ⑬ o ⑮ abiertos sobre los mismos archivos.
- **[Las e2e no se reproducen desde cero hasta ⑫]** → Se corren en local, como en ① a ⑧. Con ⑫ hecho, además en el flujo del CI.
- **[Tamaño del cambio]** → Unas 45-65 h (desglose en las tareas), frente a las 34-54 del plan. Salen el banner, el cascarón, la capa y `metrics_service`. Entran las pruebas de caracterización que el plan no contaba, el trinquete y la entrada del modelo.

## Plan de validación

**Protocolo**, en cada grupo:
1. La prueba se escribe antes de tocar el código. Una prueba estructural se ve fallar sobre el código de hoy con el mensaje esperado. Una de caracterización se ve pasar, y se ve fallar bajo una mutación del comportamiento que fija.
2. Se aplica el cambio.
3. Suites completas: `PYTHONDONTWRITEBYTECODE=1 python -B -m pytest`, `ruff check app tests scripts`, vitest, `tsc --noEmit`, ESLint con techo de 20, `npm run build` (con `comprobar-carga-inicial.mjs`) y las e2e que toquen la interfaz del grupo.
4. Cada mutación de la tabla se aplica sobre el código ya movido: se ve caer la prueba nombrada, se restaura y se comprueba con `cmp` que el archivo es idéntico.

| # | Mutación | Debe fallar |
|---|---|---|
| M1 | Añadir una línea a un archivo con techo (`chat_service.py`; `Chat.tsx`) | `test_ningun_archivo_supera_su_techo`; caso «ningún archivo supera su techo» |
| M2 | Crear un archivo de 601 líneas sin entrada | `test_ningun_archivo_sin_techo_pasa_del_umbral`; caso «ningún archivo sin techo pasa de 600 líneas» |
| M3 | Dejar la entrada de un archivo que bajó de 600 líneas | `test_la_tabla_no_guarda_techos_de_mas`; caso «la tabla no guarda techos de más» |
| M4 | Volver a importar un tipo de `pages/` desde `components/` | caso «nada fuera de pages/ y App.tsx importa de pages/» |
| M5 | Dejar en `pages/` un `.tsx` que no es ruta | caso «cada archivo de pages/ es una ruta de App.tsx» |
| M6 | Una sección deja de llamar a `onChanged` tras guardar | el caso de esa sección en `configuracion-por-secciones.test.tsx` |
| M7 | Invertir `if (!studyLock)` en `guardedSave` | «con el bloqueo del estudio, guardar pide confirmación y solo entonces envía la anulación» |
| M8 | Quitar `X-Study-Lock-Override` del reenvío confirmado | el mismo caso |
| M9 | Cambiar la ruta de publicar una versión del consentimiento | «publicar una versión llama a su ruta y recarga la lista» |
| M10 | Quitar el `.trim()` de la nota | los dos casos de guardar de `cambio-de-estado.test.tsx` |
| M11 | Pasar a la cola el aviso de éxito de Reportes | «la cola de crisis guarda el estado y la nota recortada» |
| M12 | Quitar `maxLength` del campo compartido | los dos casos del tope de `estados-de-eventos-en-el-panel.test.tsx` (la M12 de ②, que ahora cae en los dos a la vez) |
| M13 | Cambiar el texto del 409 de un dominio | su caso de conflicto |
| M14 | Voz deja de pasar `antesDeFinalizar` | «el modo voz calla a Mabel y suelta el micrófono antes de finalizar» |
| M15 | El diálogo ignora `save_history` | «el aviso de finalizar dice si la conversación se guardará» |
| M16 | Tragarse el error de `endSession` sin aviso | «si finalizar falla, avisa y no navega» |
| M17 | Ofrecer renombrar sin `id` | «sin conversación no se ofrece renombrar» |
| M18 | Quitar `exigir_clave()` de `respuesta_csv()` | los ocho casos de `test_ninguna_exportacion_empieza_sin_clave` |
| M19 | Ejecutar `antes_de_abrir` antes de `exigir_clave()` | los casos de métricas y bitácora de la misma prueba (fila de auditoría sin exportación) |
| M20 | Una ruta arma su propio `StreamingResponse` de `text/csv` | `test_ninguna_ruta_arma_su_propia_respuesta_csv` |
| M21 | Cambiar el fin de línea, las comillas o el nombre del archivo en `respuesta_csv()` | `test_cada_exportacion_produce_los_mismos_bytes` |
| M22 | Firmar la cola de crisis en `INVESTIGACION` en vez de `EVENTOS` | `test_cada_exportacion_produce_los_mismos_bytes[cola]` y `test_espacios_de_seudonimos.py` |
| M23 | Quitar `sort_order=-1` | `test_el_orden_de_las_columnas_no_cambia` |
| M24 | `default=uuid.uuid4` en vez de `server_default` | `test_la_clave_del_mixin_es_la_de_siempre` |
| M25 | Un modelo vuelve a declarar su `id` | `test_los_modelos_con_clave_uuid_la_heredan` |
| M26 | Quitar la comprobación de propiedad de `SessionService.get_session` | los casos 403 de `test_una_conversacion_ajena_responde_403` (siete rutas) |
| M27 | Colgar otra vez `list_sessions` de `_get_chat_service` | `test_las_rutas_sin_modelo_no_construyen_el_proveedor[listar]` |
| M28 | `update_checkin` deja de guardar `checkin_original` | `test_ajuste_del_checkin.py` (prueba que el ajuste corre en `SessionService`) |
| M29 | Finalizar dos veces se acepta | `test_finalizar_dos_veces_responde_409` |
| M30 | `create_session` deja de reintentar tras `IntegrityError` | `test_crear_cierra_la_conversacion_activa_anterior` |
| M31 | Quitar el sufijo de voz | `test_la_entrada_del_modelo_no_cambia` (casos con voz) |
| M32 | Invertir el orden de las líneas de respaldo | `test_la_entrada_del_modelo_no_cambia` y `TestCoherenciaConElPanel` |
| M33 | No limpiar el markdown de los turnos de Mabel | `test_la_entrada_del_modelo_no_cambia` (casos con historial) |
| M34 | Quitar el filtro de elegibilidad de una superficie de Métricas ya movida (Uso) | `test_superficies_de_investigacion.py` |
| M35 | Firmar la exportación de Uso en `EVENTOS` | `test_espacios_de_seudonimos.py` |
| M36 | Contar los eventos de hoy por UTC en el Resumen movido | `test_eventos_sin_llaves.py` (el recuento de hoy) |
| M37 | `create_clinical_reviewer` vuelve a escribir el enlace con `self.db.add` | `test_capas.py::test_el_sql_fuera_de_los_repositorios_no_crece` |
| M38 | Quitar la guarda de personal de `disable_user` ya movido | `test_staff_account_protection.py` |
| M39 | La ficha deja de ocultar los eventos al administrador | `test_ficha_del_estudiante.py::…::test_no_recibe_el_recuento_de_eventos_de_riesgo` |
| M40 | Quitar `clinical_reviewer` de `RolDelPersonal` | `test_staff_account_protection.py` y `roles.test.ts` |
| M41 | El middleware vuelve a escribir su propia lista de personal | `test_vocabulario_de_roles.py` |

**Mediciones**, antes y después:
- La tabla de tamaños (`wc -l`) de los 26 archivos de la tabla del trinquete y de los nuevos.
- `verify_docs.py --report-only`: no más de 50 violaciones, y ninguna nueva sobre un archivo movido.
- La carga inicial del estudiante (`comprobar-carga-inicial.mjs`): igual, salvo el redondeo.
- Las consultas de una petición del ciclo de vida, contadas con la base falsa: una menos, la de `system_config`.
- `alembic check` contra el Postgres local sin diferencias, y la suite `tests/postgres/` con `PRUEBAS_POSTGRES_URL`.

**En producción**, tras el merge que pida el PO:
- El PO descarga las cuatro exportaciones y las cinco pestañas de Métricas con un rango de fechas cerrado en el pasado, antes y después del despliegue. Con `cmp`, son idénticas byte a byte: la fila `export_data` de cada descarga queda fuera del rango, y la clave de seudónimos no cambia.
- El PO abre las cinco secciones de Configuración, y abre y cancela, sin guardar, el formulario de cambio de estado en un evento y en un reporte.
- Con una cuenta de estudiante de prueba, renombra y finaliza una conversación en el chat y otra en el modo voz.
- Con el usuario de solo lectura, el orquestador comprueba que esas conversaciones tienen su `topic_hint` y su `ended_at`, que su `meta` no perdió nada y que no hay errores nuevos en el registro del servicio.

## Migration Plan

- Sin migraciones, sin cambios de API y sin variables de entorno nuevas.
- Rama propia, un commit por grupo, revisión de alto esfuerzo de un equipo aparte e integración en `release/testing`.
- El merge a `master` lo pide el PO, y se despliega solo. Tras el despliegue, la comprobación en producción de arriba.
- **Marcha atrás**: revertir el merge. Como cada grupo es un commit, se puede revertir uno solo, aunque el de la red estructural no se revierte sin los que ajustan sus techos. Nada se escribe distinto en la base, así que revertir no deja datos que corregir.

## Open Questions

**Para el PO**, y bloquea el comienzo: confirmar que las exportaciones definitivas del estudio están descargadas y guardadas. Son la referencia de la comparación byte a byte y la garantía de que ningún dato de la tesis depende de este cambio. Recomendación: no empezar hasta entonces.

**Para el orquestador**, sin bloquear:
- Añadir a la propuesta de ⑬ el banner (cuatro copias) y el cascarón de página (ocho).
- Confirmar con ⑩ que la mitad de A-7 que toca `metrics_service.py` es su A-2b, y que ⑪ va antes de A-3 y A-4.
- Actualizar la fila ⑪ del índice del plan (§10).
