## Why

Los contratos que cruzan el proceso siguen sin declararse en ningún sitio ejecutable. Añadir, renombrar o cambiar de tipo un campo no rompe nada en compilación en ninguno de los dos lados, y la deriva ya costó al menos seis defectos, que el propio código cuenta en sus comentarios:

- un `aviso` que viajaba como `error` hacía que el cliente borrara una respuesta que el estudiante estaba leyendo (`chatStore.ts:470-475`, medido en producción el 2026-09-15);
- `sessions_per_user_distribution.map is not a function` (`metrics_service.py:604-610`);
- la tasa de infracciones, 100 veces más pequeña (`metrics_service.py:1066-1074`);
- la leyenda del donut con `g.type`, que no existe (`Metrics.tsx:977-979`);
- `score` frente a `bucket` en la empatía (`Metrics.tsx:1191-1194`);
- series con `value` que pintaban gráficas vacías (`Dashboard.tsx:40-45`).

Medido el 2026-09-27 sobre `ef68825`:

| Qué | Hoy |
|---|---|
| Rutas de la API | 73 |
| Con un modelo de respuesta | 44 |
| JSON sin contrato real | 22: las 6 de métricas, `/llm/health`, `pending-count` y 14 rutas pequeñas (2 de ellas sin cuerpo) |
| Streams o archivos | 6: el chat, los 4 CSV y la exportación ARCO (`/users/me/export`, JSON o CSV) |
| Llamadas HTTP del frontend | 86, en 40 archivos: 85 de axios y 1 `fetch` (71 salen de `pages/` y `components/`) |

Las declaraciones de tipo escritas a mano en páginas, componentes, stores y hooks son 225; sin contar las `Props`, 147.

Hallazgos: ARQ2-05, T-2, A-1 y A-5 de [`docs/AUDITORIA_CODIGO_2026-09-24.md`](../../../docs/AUDITORIA_CODIGO_2026-09-24.md) (§4 y §5), con el detalle de la ronda 1 en [`docs/AUDITORIA_CODIGO_2026-09-20.md`](../../../docs/AUDITORIA_CODIGO_2026-09-20.md) (§3 y §5). Horas, riesgo y validación en [`docs/PLAN_DE_MITIGACION_2026-09-24.md`](../../../docs/PLAN_DE_MITIGACION_2026-09-24.md) (§6 y §10).

## Estado de los hallazgos (verificado el 2026-09-27 sobre `ef68825`)

| ID | Estado | Dónde está hoy |
|---|---|---|
| **ARQ2-05** | **Vigente, y más amplio** | 23 campos de respuesta con vocabulario cerrado siguen como `str`: `schemas/admin.py:27, :30, :79, :86, :93, :145, :147, :211, :235, :402, :463, :492`; `auth.py:197, :204`; `chat.py:163, :212, :215`; `consent.py:30, :33, :41, :51`; `guardrails.py:54`; `preferences.py:24`. Las peticiones los tipan con `Literal` en 19 sitios, y cuatro listas están copiadas: el motivo del reporte ×3 (`chat.py:204`, `admin/reports_router.py:41, :72`), su estado ×2 (`reports_router.py:43, :74`), el estado del evento ×2 (`admin/safety_events_router.py:64, :117`) y los focos del check-in ×2 (`chat.py:90, :93`). El `ActorRole` de la bitácora vive en un router (`audit_logs_router.py:66`). Seis campos más tienen un vocabulario que la base no cierra (`event_type` en `admin.py:208` y `guardrails.py:52`; `action` en `:237`; el estado y el rol de las notas en `:128`, `:188` y `:190`) y deben seguir como texto (design, D2). |
| **T-2** | **Vigente** | Las seis rutas siguen anotadas `-> dict[str, Any]` (`admin/metrics_router.py:81-153`). FastAPI 0.141 infiere de esa anotación un modelo genérico, así que publica `additionalProperties: true` (ningún contrato) y serializa con Pydantic: hoy un `NaN` ya sale como `null`. Desde ② el Resumen tiene una clave que aparece o no aparece: `safety_hidden_for_cohort` (R2-1, `metrics_service.py:471-473`). El contrato debe respetarlo. |
| **T-2b** (nuevo) | **Encontrado al verificar** | Aparte de las seis de métricas quedan 14 rutas JSON con cuerpo y sin contrato. Son `/llm/health`, `/admin/safety-events/pending-count`, `/api/v1/health` y 11 rutas de acción que devuelven diccionarios de dos o tres claves (auth, cuenta, control de datos y ciclo de vida de usuarios). Hay 2 rutas más sin modelo, pero responden 204 y no tienen cuerpo. Sin contrato, la capa `api/` de A-5 tendría que tiparlas a mano, que es la «tercera copia» que la auditoría desaconseja. Las pruebas de `/llm/health` solo llaman a `_visible_para` como función (`test_llm_provider_hidden.py:34-98`), no la respuesta HTTP. |
| **A-1** | **Cambiado** | El sobre sigue armándose con f-strings y hoy tiene 11 claves; la ronda 1 contaba 8. Entre las nuevas están `firma_usuario` y `firma_respuesta`, de ⑥, y la firma también viaja en el error desde las validaciones de ⑥ y ⑦. Productores: `chat_service.py:752` (riesgo), `:883` (token), `:346-358` y `:983`, `:1020` (error), `:1098-1113` (cierre) y `_json_str` (`:1494`). El segundo productor está ahora en `session_router.py:44-60` (`_evento_error`), que serializa distinto: `ensure_ascii=False`. El router ya pone el prefijo `data: ` (`:313`) y el latido (`:295`). OpenAPI describe la ruta como `application/json` con un esquema vacío. Nueve archivos de prueba consumen el generador del servicio, y siete lo leen con `json.loads`. |
| **A-5** | **Cambiado: vigente y más grande** | `api/client.ts` sigue exportando solo la instancia de axios (`:158`) y `atenderErrorDeSesion` (`:84`, de ⑥). `types/admin.ts` cubre solo el listado de usuarios, y su cabecera explica por qué no se completó: el backend emite `str`. La ficha llama al mismo endpoint con dos tipos escritos a mano (`StudentFilePanel.tsx:29-48`, con 11 campos, y `UserDetailDrawer.tsx:36-65`, con 23). Ninguno trae `notifications_email`, y discrepan en `email` y en si `display_name` puede ser nulo. `Dashboard.tsx` declara cuatro formas que el backend nunca envía: `:67-75`, `:78-82`, `:95` y `:162`/`:181`/`:184`. El estado del evento está dos veces en el frontend (`SafetyEvents.tsx:23` y `constants/estadosDeEventos.ts:14`), y el rol en `authStore.ts:21`. |

## Estado al 2026-11-03 (verificado sobre `ca89dc8`, decisión 88)

El cambio se hace ahora, con producción congelada en la 1.0.0 (decisión 88 del PO, 2026-11-03): se integra en `release/testing` y sale después del piloto. Desde septiembre cambió esto:

| ID | Estado | Qué cambió |
|---|---|---|
| **ARQ2-05** | **Vigente** | 22 campos de respuesta cerrados siguen como `str` (en `schemas/admin.py` 11, `auth.py` 2, `chat.py` 3, `consent.py` 4, `guardrails.py` 1, `preferences.py` 1). Las listas copiadas siguen: el motivo y el estado del reporte ×2 (`reports_router.py:41, :43, :72, :74`), el estado del evento ×2 (`safety_events_router.py:64, :117`), el estado del consentimiento (`users_router.py:88`), `ActorRole` (`audit_logs_router.py:70`) y los focos del check-in ×2 (`chat.py:90, :93`). **El id del motor ya no se cierra**: desde `motores-declarados` (2026-10-17) solo `services/llm/motores.py` puede escribirlo, y `test_motores_declarados.py` falla si aparece en otro sitio; añadir un motor no puede obligar a tocar un `Literal`. Se añaden dos vocabularios que ya estaban copiados: `AlApagarElHistorial` (el `behavior` de apagar el historial) y `AccionMasiva`. |
| **T-2** | **Vigente, más pequeño** | Cinco rutas y no seis: la pestaña Estudio se retiró (decisión 63, `retiro-del-estudio`). Bienestar es solo `session_rating_summary` (decisión 35) y el Resumen perdió `mood_distribution_30d` y cambió `safety_events_24h` por `safety_events_today`. La clave opcional sigue siendo `safety_hidden_for_cohort` (`metrics_service.py:322-324`). |
| **T-2b** | **Vigente: 13 rutas** | `/llm/health`, `pending-count`, `/api/v1/health` y 10 rutas de acción. `change-password` ya tiene modelo desde SEG-07, y el saludo es un stream con el contrato de su evento (`itemSchema`, cambio `saludo-con-latido`). Inventario: 73 rutas, 46 con contrato, el saludo con el de su evento, 18 JSON sin contrato y 8 que no devuelven JSON. |
| **A-1** | **Cambiado: cinco formas** | Además de riesgo, token, error y cierre, desde el 2026-11-01 el primer evento sin historial es `{"firma_usuario": …}` solo. La respuesta ya guardada que se entrega al reintentar emite su token y un cierre con `latency_ms: 0`. Productores: `chat_service.py:464-467` (`_cierre_sin_respuesta`), `:932-938` (la respuesta guardada), `:1020` (la firma), `:1023` (riesgo), `:1175` (token), `:1449-1463` (cierre) y `_json_str` (`:1920`); en el router, `_evento_error` (`session_router.py:147-164`), compartido con el saludo a través de `_con_latido`. |
| **A-5** | **Vigente; alcance acotado hoy** | 73 llamadas de axios en 37 archivos más el `fetch` del chat. **Otro cambio parte hoy mismo `pages/` y `components/` (⑪)**, donde están 66 de ellas: migrar las llamadas a la vez chocaría archivo por archivo. Este cambio hace las herramientas, los tipos generados y verificados, el sobre del chat y los mapas de vocabularios; la capa por dominio, la migración de las llamadas y la regla de ESLint quedan para después de ⑪ (tasks, grupos 8 a 10). |

## What Changes

El orden es fijo: cada paso necesita el anterior.

1. **El contrato publicado, como línea base.** `backend/scripts/exportar_openapi.py` escribe `frontend/src/api/generado/openapi.json`, y una prueba falla si la aplicación y el archivo divergen. A partir de aquí, cada commit que cambie la API enseña su diff del contrato. No se generan tipos todavía. Medido: el documento es idéntico byte a byte con Python 3.11.15 y 3.14.0 y las versiones fijadas (199 219 bytes).
2. **ARQ2-05.**
   - Alias `Literal` compartidos en `backend/app/schemas/vocabularios.py` para los vocabularios que cierra la base (un CHECK) o que produce solo el código. Una prueba los compara con los CHECK de los modelos.
   - Las respuestas y las peticiones usan los mismos alias, y los routers dejan de copiar listas.
   - Los modelos de respuesta declaran como requerido lo que llega siempre.
3. **T-2.** `response_model` en las seis rutas de métricas, con modelos anidados en un módulo propio, `schemas/metricas.py`: `admin.py` ya tiene 548 líneas. El servicio no se toca: sigue devolviendo diccionarios. Pruebas de caracterización exigen que el JSON de cada ruta sea el mismo antes y después, también el del Resumen con y sin grupo por HTTP.
4. **T-2b.** Contrato en las 14 rutas JSON restantes, y un trinquete para que ninguna ruta JSON nueva nazca sin él. `/llm/health` sigue sin darle la clave `provider` a quien no es administrador, y ahora se comprueba por HTTP.
5. **A-1.**
   - `TokenEvent`, `RiskEvent`, `DoneEvent` y `ErrorEvent` en `schemas/chat.py`, con su unión `ChatEvent`.
   - El servicio emite objetos, y el router es el único que serializa, también el error que hoy arma `_evento_error`.
   - El sobre conserva las mismas claves, presentes en los mismos casos y con los mismos valores, y en los caminos del servicio los mismos bytes. Lo fijan casetes grabados antes de tocar nada.
   - El cliente no cambia en este paso.
   - OpenAPI describe la ruta como `text/event-stream` con la unión.
6. **A-5.**
   - `openapi-typescript`, como dependencia de desarrollo, genera `src/api/generado/esquema.ts`, que solo contiene tipos; el CI comprueba que está al día.
   - Una capa `src/api/` por dominio sobre el `apiClient` de siempre, y las 86 llamadas pasan por ella.
   - Se retiran los tipos escritos a mano: `types/admin.ts` y los de `Dashboard`, `Metrics`, la ficha y las uniones locales. Los mapas de etiquetas se indexan con los alias generados.
   - `chatStore` interpreta el sobre con los tipos generados, sin cambiar de sitio.
   - Una regla de ESLint impide importar `apiClient` fuera de `src/api/`.

Ningún comportamiento visible cambia para el estudiante ni para el panel, y nada es **BREAKING**. Las respuestas JSON son las mismas en contenido. El sobre SSE conserva sus bytes en todos los caminos del servicio. Solo cambia el error que hoy emite el router ante un `ValueError` a mitad del stream: pasa a escapar las tildes como los demás eventos, y sigue siendo el mismo JSON.

## Capabilities

### New Capabilities
- `contratos-api`: los contratos de las fronteras entre procesos declarados, validados en la salida y generados en el cliente. Cubre los vocabularios cerrados, las métricas de la tesis, toda ruta JSON, el sobre SSE del chat y la capa `api/` del frontend.

### Modified Capabilities
- `integracion-continua`: se **añade** un requisito. El CI falla si el contrato publicado o los tipos generados quedan desfasados. Ningún requisito existente cambia.

## Impact

- **Backend**:
  - `app/schemas/` (los módulos nuevos `vocabularios.py` y `metricas.py`, más `admin.py`, `auth.py`, `chat.py`, `consent.py`, `guardrails.py` y `preferences.py`);
  - los routers de métricas, sesiones, `llm_health`, auth, usuarios, control de datos y `admin/*`;
  - las emisiones de `chat_service.py`;
  - los scripts nuevos `scripts/exportar_openapi.py` y `scripts/capturar_metricas.py`, este último solo contra una base local;
  - `scripts/smoke_tokens_capture.py` y `scripts/medir_primer_texto.py`, que consumen el generador del servicio.
- **Pruebas del backend**: nuevas, y los ayudantes de siete archivos que leen el sobre, que pasan por un ayudante común en `tests/support.py` sin cambiar ninguna aserción.
- **Frontend**:
  - `src/api/`, con `generado/` y los módulos por dominio;
  - las 40 páginas, componentes, stores y hooks que hoy importan `apiClient`;
  - `stores/chatStore.ts`, `constants/` y `types/admin.ts`, que se retira;
  - `eslint.config.js`, un `.prettierignore` nuevo y `package.json`, con `openapi-typescript` y los scripts `api:tipos` y `api:comprobar`.
- **CI**: un paso en el job `frontend` de `.github/workflows/ci.yml`.
- **Documentación**: `API_REFERENCE.md` (sus secciones SSE, de las que `:992` y `:1115` ya están desfasadas), `BACKEND_SERVICES.md`, `FRONTEND_COMPONENTS.md`, `ADMIN_PANEL.md`, `TESTING_STRATEGY.md`, `LOCAL_DEV_SETUP.md`, `TECH_STACK.md` y `CLAUDE.md`.
- **Sin cambios**: ni migraciones ni datos. No se escribe nada en producción, y las exportaciones CSV no se tocan.

## Ventana y orden

**Ventana C**, después de la recogida de datos. El cambio toca el protocolo del chat que usan los 30 estudiantes y las rutas de las que salen los números de la tesis. Una validación de salida mal ajustada convertiría un valor inesperado en un 500 en Métricas o en la cola de crisis. El plan (§10) no marca nada de este cambio como adelantable. Sí propongo al PO adelantar a la ventana B tres piezas que son solo pruebas: la línea base del contrato, los casetes del sobre SSE y el trinquete de rutas sin contrato. Protegerían la congelación contra cambios de API sin querer. **(PO)**, sin bloquear.

**Orden interno**: línea base → ARQ2-05 → T-2 → T-2b → A-1 → A-5.

**Frente a los demás cambios de arquitectura.** Es una recomendación para conciliar con los otros siete autores:
- **Va después de ⑧ `limpieza-previa` entero, grupo 7 incluido**, que se hace en otra rama. Ese grupo toca `AuditLogs.tsx`, `audit_service.py:34` (el vocabulario de acciones), `MetricCard.tsx`, `ConfirmModal`, `Composer`, `Settings.tsx`, `Config.tsx` y los formateadores que se retiran, archivos que A-5 migra.
- **Conviene que vaya antes de ⑩ `capas-y-transacciones` y de ⑪ `archivos-grandes`**. Los casetes del sobre y la caracterización de las métricas son la red de A-2b y A-3 (que mueven `metrics_service` y `session_router`), de ARQ2-03b (que parte `chat_service`) y de A-7 (que parte `Config.tsx` y `metrics_service`).
- **También antes de ⑬ `coherencia-del-panel`**, que unifica variantes que en parte nacen de tipos inexactos.
- **Con ⑫ `ci-completo` y ⑯ `convenciones-y-herramientas`**, en serie sobre `ci.yml`. ⑯ cambia a propósito los textos de error del sobre (C-2) y el casado por subcadena de `_evento_error` (A-8), y actualizará el casete en el mismo commit.
- **Con ⑭ `sesion-y-cabeceras` y ⑮ `rendimiento`**, en serie: comparten `main.py`, `chatStore.ts` y `users_service.py`.
- **Depende de ① `red-de-pruebas-y-ci`**, archivado, y **de ③ `capacidad-bajo-carga`**, cuyas pruebas de conexión libre deben seguir en verde con el serializador nuevo.

**Entregas.** 70-95 h en tres hitos, frente a las 27-45 del plan:

| Hito | Qué | Horas |
|---|---|---|
| 1 | Contratos del backend: verificación, línea base, ARQ2-05, T-2 y T-2b | 28-39 |
| 2 | El sobre SSE (A-1), solo en el backend | 11-14 |
| 3 | La capa `api/` (A-5) | 26-34 |
| — | Cierre | 5-7 |

La diferencia con el plan sale de tres sitios:
- T-2b, que el plan no tenía;
- la migración completa de las 86 llamadas. El plan contaba las 67 que salían de páginas y componentes; hoy son 71, y hay otras 15 en stores, hooks y guards;
- el protocolo de cada tarea, con prueba previa, mutación y documentación.

Si se despliegan juntos o por hitos lo decide el PO **(PO)**. Recomiendo por hitos, cada uno con su comprobación en producción.

## Decisiones del PO que aplica

- **2026-09-25**: formalizar la mitigación en OpenSpec, con el calendario de ventanas del `config.yaml`. Este cambio es de la ventana C (plan, §10). Cada cambio se despliega por separado, y `master` solo recibe los merges que pide el PO.
- **2026-09-24**: el estudio corre con Mabel-Gemma4. El camino del chat que toca A-1 es el de los 30 estudiantes: por eso va después de la recogida.
- **2026-09-25 (R2-1)**: las salidas de seguridad no se filtran por grupo. El contrato del Resumen conserva las cinco cifras nulas y `safety_hidden_for_cohort` con grupo, y ninguna de las dos cosas sin él (spec `privacidad-d29`).
- **2026-09-13 (D-29) y 2026-09-26 (A-9, «usar las guardas igualmente»)**: el contrato de `/llm/health` no devuelve el motor a quien no pasa `is_admin`.
- **2026-09-26 (⑥, flujo aprobado)**: sin historial, los turnos llegan firmados. El sobre conserva `firma_usuario` y `firma_respuesta` con sus mismas reglas de presencia.
- **2026-09-25 (vocabulario de estados)**: «Sin revisar / Revisado / Resuelto». El mapa pasa a indexarse con el alias generado, sin cambiar las etiquetas.
- **2026-09-22 (regla de idioma)**: los identificadores siguen el idioma de su módulo. Los módulos nuevos de dominio van en español (`vocabularios.py`, `api/eventosDelChat.ts`), las clases DTO de `schemas/chat.py` en inglés, como las de ese archivo, y no se renombra nada solo por idioma.

## Qué NO se hace

- **No generar los tipos TypeScript antes de poner `Literal` en las respuestas** (ARQ2-05). La línea base exporta el JSON, pero los tipos se generan en A-5.
- **No completar `types/admin.ts` copiando a mano**: serían terceras copias sin verificación. Se retira.
- **No cambiar el protocolo SSE durante la recogida de datos, ni tampoco después**: ninguna clave nueva, ningún discriminador `tipo`, ningún campo `event:`, y las mismas reglas de presencia. Lo impiden la caché de la PWA, las dos e2e que fabrican el sobre y la marcha atrás.
- **No adoptar en este cambio el `EventSourceResponse` nativo de FastAPI.** Obligaría a mover la validación previa al stream a una dependencia y a cambiar el latido y la cancelación, en la ruta más usada (design, D8).
- **No cerrar como `Literal` los vocabularios que la base no cierra**: `safety_events.event_type`, `audit_logs.action`, y los estados y roles leídos de texto libre o de JSONB histórico. Una fila antigua daría 500 en la cola de crisis o en la bitácora.
- **No tocar las exportaciones**: los cuatro CSV y la exportación ARCO (`/users/me/export`, también en su variante JSON) son archivos que se descargan, no respuestas que el cliente lea campo a campo, y la tesis usa los CSV tal cual.
- **No reescribir ni mover consultas de `metrics_service.py`** (A-2b en ⑩, A-7 en ⑪). T-2 declara el contrato en la ruta.
- **No partir `chat_service.py`** (ARQ2-03b en ⑪). **No corregir los textos sin tildes del sobre** (C-2 en ⑯) **ni el casado por subcadena** (A-8 en ⑯).
- **No sustituir axios ni el interceptor** (`atenderErrorDeSesion`, de ⑥) por un cliente generado, **ni validar en el cliente en tiempo de ejecución**.
- **No sacar el `fetch` del chat de `chatStore`**: los specs `cliente-del-chat` e `historial-opcional` lo describen ahí.
- **No mover `Settings.tsx`** (A-10 en ⑪).
- **No tipar las e2e**: `tsconfig.json` solo incluye `src/`.
- **No desactivar `/docs` ni `/openapi.json` en producción**: no es de este cambio.
