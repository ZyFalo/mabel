# Auditoría de código — 2026-09-20

> **Estado vigente en [`AUDITORIA_CODIGO_2026-09-24.md`](AUDITORIA_CODIGO_2026-09-24.md)** (segunda ronda, §4). Este documento conserva el detalle de cada hallazgo de la ronda 1; sus marcas ✅/⏸ quedan como registro histórico y dejan de actualizarse aquí.

> **Para**: el agente desarrollador del proyecto.
> **De**: revisión estructural coordinada por el rol de arquitectura.
> **Alcance**: monorepo completo — `backend/app` (90 archivos `.py`, 15 648 LOC), `frontend/src` (158 archivos `.ts`/`.tsx`, 44 574 LOC), `backend/scripts`, `backend/alembic`, `db/`, `.github/`.
> **Anclaje**: los hallazgos se levantaron sobre `6998fe5`. Durante la auditoría otra sesión integró la función de ajuste del check-in, que quedó en **`2f37e33`**; las citas afectadas se reverificaron contra ese commit. Si un número de línea no cuadra, busca el símbolo: la sustancia se sostiene.
> **Modo**: solo lectura. Ningún archivo del proyecto se modificó para producir este informe.

---

## 0. Cómo usar este documento

Seis auditores independientes barrieron un eje cada uno. **Sus hallazgos no se aceptaron a ciegas**: cada afirmación que cambia una decisión se reverificó leyendo el código, y la sección §11 recoge los puntos donde la verificación corrigió al auditor. Lo que llega aquí es lo que sobrevivió.

Los bloques están ordenados por **urgencia de decisión**, no por eje técnico. Si solo vas a leer una sección, lee la §2.

Severidades: **CRÍTICA** = expone datos de personas reales hoy, o rompe el sistema bajo carga previsible. **ALTA** = defecto real con consecuencia medible. **MEDIA** = deuda que ya está empujando al código a malos patrones. **BAJA** = ruido que conviene barrer.

Coste: **S** = una sesión de trabajo o menos. **M** = varias sesiones. **L** = un ciclo.

---

## 1. Diagnóstico en cinco frases

La disciplina de dependencias de este repositorio es **real y poco común**: cero ciclos de importación en Python, cero aristas que suban de capa, ningún servicio que importe FastAPI, las 72 rutas con guardia de autorización y 454 + 172 + 68 pruebas que pasan enteras. Lo que falla no es la estructura del grafo, sino **las juntas**: la capa de repositorios cubre el lado del estudiante y no el del panel, y los contratos que cruzan el proceso —el sobre SSE del chat, las seis respuestas de métricas, la ficha de usuario— no están declarados en ningún sitio ejecutable, así que viven duplicados a mano en 182 tipos de TypeScript que ya divergieron en cuatro puntos medidos. Sobre eso se apilan tres problemas que no son de estilo: **el contrato de privacidad D-29 está roto en producción por tres vías del propio panel**, **el campo que registra qué motor de IA respondió cada mensaje puede estar mintiendo en todas las filas del piloto**, y **el chat retiene una conexión de base de datos durante toda la generación del modelo**, lo que fija el techo del sistema entero en 45 mensajes por minuto. Ninguno de los tres es caro de arreglar. La documentación es inusualmente honesta —nombra su propia deuda en varios sitios—, pero tres archivos afirman cosas que dejaron de ser ciertas, y uno de ellos manda configurar en producción una variable que ningún código lee.

### Conteo

| Eje | Hallazgos | Críticos |
|---|---|---|
| Seguridad y privacidad | 13 | 2 |
| Calidad verificable (tests, CI, WCAG) | 17 | 2 |
| Rendimiento y escalabilidad | 24 | 3 |
| Consistencia y patrones | 15 | 0 |
| Arquitectura y contratos | 12 | 0 |
| Código muerto y duplicado | 40 símbolos + 11 duplicaciones | 0 |

**~1 208 líneas retirables** (717 de código muerto estricto, 491 de duplicación consolidable).

---

## 2. Bloque rojo — antes de admitir un estudiante más

Estos cuatro no son deuda técnica. Son datos de salud mental de treinta personas identificables.

### R-1 · La bitácora devuelve al administrador la identidad que D-29 le niega
**✅ RESUELTO el 2026-09-22** en código, y **cerrado en producción el 2026-09-23**: desplegado, el PO ejecutó `backend/scripts/enmascarar_correos_de_la_bitacora.sql` y el usuario de solo lectura lo verificó (0 correos en claro, 64 filas enmascaradas). Cada fila pasa por `fila_para_el_administrador` antes de salir: sin `student_ids` ni `event_ids` (`student_count` en su lugar), y todo correo enmascarado. Nada nuevo se escribe con el correo en claro. Al arreglarlo aparecieron cuatro cosas que esta auditoría no vio:
- **El destino de las fichas que abre el revisor** también lo delataba: `view_user` con `target_id` = el estudiante de la cola de crisis. Ahora llega `target_id: null` con `target_hidden: true`, y el panel pinta `user:oculto`.
- **Un tercer escritor de correos**: la exportación de la bitácora guardaba lo tecleado en «Actor». Ahora guarda las cuentas a las que resolvió.
- **Enmascarar al escribir rompía el borrado de cuenta.** La limpieza encontraba los logins fallidos por el correo en claro; enmascarado, ya no. El login fallido guarda ahora la cuenta intentada como destino, la limpieza gana un tercer criterio acotado a esa acción —si no, borraría la IP de los administradores— y el script da ese destino a los 29 logins fallidos antiguos que corresponden a una cuenta.
- **Las dos correcciones de dominio del 2026-09-19** se insertaron a mano con los correos en claro también en `anterior` y `nuevo`. Y 3 de los 41 logins fallidos guardan en `email` algo sin forma de correo, así que el filtro enmascara por clave además de por patrón.

**La revisión de R-1 (el mismo día) encontró más**, y se arregló antes del commit: el CSV de la bitácora seguía dando el destino de las fichas del revisor y, con el `id` en claro, la tabla seudónimo ↔ UUID que invertía el CSV de eventos de seguridad; el de reportes hacía lo mismo con `reporter_id` —el residuo de T-4—. Ahora cada exportación que el administrador ve en claro firma en su propio espacio de seudónimos. Además, los borrados desde el panel limpian la bitácora como el de la persona (decisión del PO: hasta entonces no limpiaban nada), lo que hace el revisor sobre su propia cuenta ya no se oculta, y `target_hidden` es un campo, no una clave de `details`.

**Una segunda revisión** encontró tres rutas más hacia la misma identidad, abiertas en producción desde antes de R-1, y el PO decidió cerrarlas:
- **La cola de crisis y la bitácora, sin exportar nada.** La cola enseña al administrador los ocho primeros caracteres de la sesión de cada evento, y la bitácora ataba cada sesión valorada, oculta o borrada a su estudiante. Medido en producción: **13 de los 91 eventos con estudiante, de 4 estudiantes**, se reidentificaban así. Ahora la bitácora oculta esas sesiones.
- **Las pestañas Estudio y Uso de Métricas.** Estudio casa exacta con el CSV que el propio administrador importa (correo, instrumento, fase, puntuación, fecha); Uso, con el `last_session_at` del listado de usuarios, que alcanza a todo participante con sesiones —en producción, **hasta 90 eventos de 8 estudiantes**—. Compartían espacio con los eventos. Ahora los eventos firman en `EVENTOS`, y la tesis pierde cruzar los eventos de un participante con sus puntuaciones.

Y de paso: el login y la recuperación buscan el correo normalizado —«Ana.Perez@…» no encontraba la cuenta—, las correcciones de dominio pierden sus correos al borrar la cuenta, y el filtro al leer enmascara también los trozos de correo del filtro «Actor» antiguo.

Pruebas: `test_bitacora_para_el_administrador.py` (19), `test_bitacora_sin_correos_al_escribir.py` (12), `test_espacios_de_seudonimos.py` (6), cuatro pruebas de espacios en `test_seudonimos_de_exportacion.py`, ocho casos nuevos en `test_bitacora_tras_eliminar_cuenta.py` —cuyo doble ahora **evalúa** el WHERE real en vez de adivinarlo por sus parámetros, que dejaba pasar un criterio aflojado— y `bitacora-sin-identidades.test.tsx`. 31 mutaciones de backend y 1 de frontend, todas mueren con su mensaje. Contra el backend local, con el ataque de verdad —tablas construidas cruzando los CSV con los listados—: 0 de 102 eventos reidentificados, 0 correos en claro y las 579 filas de sesiones de estudiantes ocultas en el listado y en el CSV. El script se ensayó en local con ROLLBACK: 15 formas antiguas de fila comparadas con `mask_email`, idempotente, y aborta si queda un correo en una clave desconocida.

**CRÍTICA · Coste M · `audit_logs_router.py:175`, `safety_events_service.py:210-234`, `auth_router.py:84,151`**

Cuando el revisor clínico abre la cola de crisis, el sistema registra la acción con este contenido:

```python
details={
    "event_ids": [str(e.id) for e, _ in revealed],
    "student_ids": sorted({str(s.user_id) for _, s in revealed}),
```

Y `GET /admin/logs` —guardado con `require_admin`— serializa ese campo íntegro: `details=row.detail`. El resultado es que **la bitácora creada para proteger el contrato de privacidad es la que lo rompe**: el administrador técnico lee ahí qué UUID de estudiante miró bienestar y por qué eventos, y como `/admin/users` le da el UUID y el nombre visible de cada cuenta, la correspondencia «persona con nombre ↔ evento de riesgo suicida» queda servida dentro de rutas que tiene permitidas. Por el mismo campo viajan correos institucionales en claro de registro, intento fallido de login y recuperación de contraseña, anulando el enmascarado D-04 que el panel aplica en todas las demás pantallas.

**Qué hacer**: filtrar `details` por rol antes de serializar — para `actor_role == "admin"`, sustituir `student_ids` y `event_ids` por el `count`, que ya viaja y es lo único que el administrador necesita para supervisar el uso del privilegio. Y escribir el correo ya enmascarado en `details` desde el origen, reutilizando `mask_email`; eso cierra la fuga en la API, en la pantalla y en lo que sobrevive al borrado de la cuenta.

### R-2 · La ficha de usuario muestra «Eventos de seguridad: N» junto al nombre completo
**✅ RESUELTO el 2026-09-21.** `total_safety_events` pasa por la misma puerta que `email`: `None` para `admin`, y para ese rol la consulta no se emite siquiera. Cubierto por `backend/tests/test_ficha_del_estudiante.py` (7 casos), incluido uno que verifica que la tabla `safety_events` **no aparece** entre las leídas. En el frontend, `UserDetailDrawer` y `StudentFilePanel` omiten la fila cuando llega nulo — ni «0» ni «—». Verificado por mutación: devolver el recuento a todos tumba tres pruebas; poner `0` en vez de `None`, dos.

**CRÍTICA · Coste S · `users_service.py:319-322,353` → `UserDetailDrawer.tsx:454`**

`get_user_detail` condiciona el correo al rol (`email=user.email if reveals_identity else None`) pero **no condiciona el conteo de eventos de riesgo**. El cajón que usa el administrador en `/admin/users` lo pinta dos paneles por debajo del nombre completo. Sin salir de una pantalla permitida, el administrador ve «Juan Pérez — Eventos de seguridad: 3».

No es el detalle del evento, pero sí es dato de salud: «esta persona identificada disparó el detector de riesgo N veces». Es exactamente el vínculo que el rol `clinical_reviewer` existe para no regalar. Añádase que `display_name` viaja sin enmascarar para todos los roles mientras el correo sí se enmascara: en una universidad y con 30 participantes, el nombre identifica igual de bien.

**Qué hacer**: condicionar `total_safety_events` a `reveals_identity` y devolver `None` para `admin`, igual que ya se hizo con `email`. Si el administrador necesita señal de volumen, dársela agregada en Métricas, nunca por persona.

### R-3 · El consentimiento vigente no cubre dos tratamientos que ya están ocurriendo
**⏸ APARCADO por el PO el 2026-09-23**: por ahora el consentimiento vigente le basta. El hallazgo no cambia; queda anotado para retomarlo.

**ALTA · Coste M · `alembic/versions/3c6f5125803d_seed_consent_version_active.py:22-48`**

La única versión de consentimiento del repositorio enumera correo, nombre, preferencias, historial e instrumentos de evaluación. No menciona **audio transferido a un tercero** —en Chrome el motor de reconocimiento es del lado del servidor, así que el audio de una conversación sobre salud mental sale del navegador— ni **acceso de personal de bienestar a la identidad** tras un evento de riesgo, que existe desde el 2026-09-14. El propio `docs/DATA_RETENTION_POLICY.md:266` ya lo reconoce como pendiente.

**Qué hacer**: publicar una nueva fila en `consent_versions` declarando los tres tratamientos (voz con posible envío a terceros, detección automática de riesgo, acceso clínico a la identidad con su registro de auditoría). El panel ya tiene el flujo de publicación, y publicar dispara `new_version_required`, que obliga a re-aceptar — el arreglo se aplica solo sobre los participantes actuales y sobre quien entre después.

### R-4 · Cero límite de intentos en login, recuperación y envío de mensajes
**✅ RESUELTO el 2026-09-23 en código** (`app/core/limites.py`), con umbrales que el PO eligió sobre el uso real de producción (el máximo de una persona: 15 mensajes en un minuto, 51 en un día, 9 fallos seguidos contra una cuenta, 3 recuperaciones en una hora): **10 fallos de inicio de sesión por cuenta cada 15 minutos**, **5 recuperaciones por cuenta cada hora** y **20 llamadas al modelo por minuto y 300 al día por estudiante**, sumando mensajes y saludos. El 429 dice cuánto esperar, y el de los mensajes recuerda el botón SOS. **Por cuenta y no por IP**, que es lo que proponía esta auditoría: al medirlo resultó que el backend no ve la IP del estudiante sino la del proxy (Cloudflare → Railway; las 23 IP distintas de la bitácora están en 100.64.0.0/10), y el PO decidió no cambiarlo. En memoria del proceso, porque producción corre uno solo. `/auth/reset-password` no se limita: su token no se puede adivinar. De paso, el chat dejó de responder «Stream failed» a cualquier error y ya no deja en pantalla un mensaje que el servidor rechazó. **La revisión previa al commit encontró, y se arregló**: un mensaje de crisis frenado no llegaba al filtro de riesgo —ahora pasa siempre y no cuenta, por decisión del PO—; la comprobación y la anotación del inicio de sesión estaban separadas por un `await`, así que en paralelo no frenaba nada; recuperar la contraseña no desbloqueaba la cuenta; el cambio de contraseña no tenía límite; el saludo gastaba cupo aunque no llamara al modelo; y el barrido de memoria podía bloquear el proceso. **Queda** el bloqueo deliberado de una cuenta ajena, precio de no ver la IP, mitigado porque recuperar la contraseña desbloquea. Pruebas: `test_limites_de_intentos.py` (41); 22 mutaciones de backend y 6 de frontend, todas mueren.

**ALTA · Coste M · `auth_router.py:60,123`, `session_router.py:190`**

No hay ninguna librería de limitación en `requirements.txt` ni nada equivalente en el código. Los correos institucionales son predecibles por construcción (`nombre.apellido@academia.umb.edu.co`), así que la lista de objetivos no hay que adivinarla. Dos agravantes: cada intento fallido escribía una fila con el correo en claro (R-1, resuelto el 2026-09-22: ya se escribe enmascarado), de modo que la ausencia de límite alimentaba la tabla que filtraba correos; y `POST /sessions/{id}/messages` sin tope permite que una sola cuenta consuma el presupuesto del LLM y deje sin servicio a los demás.

**Qué hacer**: limitador por IP y por cuenta en `/auth/login`, `/auth/forgot-password` y `/auth/reset-password` (5 intentos / 15 min con retroceso), y un tope por usuario y minuto en el envío. Para 30 usuarios basta un contador en memoria por proceso; no hace falta Redis.

### Mitigación organizativa mientras tanto

Si quien ejerce de administrador técnico es **la misma persona** que ejercería de revisora clínica, el riesgo real de R-1 y R-2 es mucho menor: basta documentarlo y no conceder la cuenta `admin` a nadie más. Si son personas distintas —que es el supuesto del diseño D-29—, R-1 y R-2 deben aplicarse antes de seguir.

---

## 3. Bloque de validez — lo que afecta a lo que la tesis puede afirmar

### T-1 · `messages.meta.model` puede estar mintiendo en todas las filas del piloto
**ALTA · Coste M · `chat_service.py:669` y `:949`**

Cada mensaje del asistente se graba así:

```python
meta={"model": settings.LLM_MODEL},
```

Una constante de entorno, sin mirar qué adaptador respondió. Pero **el proveedor activo se resuelve desde la base de datos** (`services/llm/__init__.py:67`, clave `llm_provider_active`), y cuando resuelve a `gemini` el adaptador usa otra variable distinta (`gemini_adapter.py:40`, `model_name=settings.GEMINI_MODEL`).

Esto no es hipotético: la memoria del proyecto registra que **producción corre Gemini, no Mabel-Gemma4** (confirmado el 2026-09-15). Para una tesis cuyo aporte central es un fine-tune propio comparado contra una línea base, `messages.meta.model` es justamente el campo que sostendría la afirmación, y hoy no es evidencia de nada. El panel de LLM tiene el mismo defecto por otra vía: `config_service.py:351-360` resuelve el modelo leyendo **env**, no la clave de base de datos.

**Qué hacer**: ampliar el `Protocol` con `model_name: str` y cambiar la línea a `meta={"model": self.llm.model_name}`. Y, antes de cualquier análisis, comprobar contra producción qué valor tienen las filas ya escritas: si todas dicen lo mismo, ese campo no distingue nada y hay que reconstruir la atribución por otra vía (fechas de conmutación registradas en `audit_logs` como `change_config`).

### T-2 · Las seis rutas que sostienen los números de la tesis no tienen contrato
**MEDIA · Coste M · `metrics_router.py:43-106`**

Ninguna de las seis rutas JSON de métricas lleva `response_model`; todas devuelven `dict[str, Any]`. No aparecen en OpenAPI, no se validan en salida, y enfrente hay 3 036 líneas de TSX adivinando la forma. Dos divergencias ya medidas: `Dashboard.tsx:93` declara un campo `user_id_truncated` que el backend nunca envía, y `Dashboard.tsx:65-74` declara como forma primaria de `MoodDistribution` un array que `metrics_service.py:1489` no devuelve jamás (su firma es `-> dict[str, int]` con un único `return`). El componente paga un `switch` de tres ramas defensivo contra un backend que no existe.

**Qué hacer**: declarar `DashboardResponse`, `MetricsUsageResponse`, etc. en `schemas/admin.py` y ponerlos como `response_model`. Eso valida la salida, documenta en `/docs` y habilita generar los tipos TS desde OpenAPI con `openapi-typescript`, que convierte el drift futuro en error de compilación.

### T-3 · 1 737 líneas de estadística sin una sola prueba
**MEDIA para el sistema, ALTA para la tesis · Coste S · `metrics_service.py`**

Ningún test importa este archivo. Dentro viven `_paired_stats` (d de Cohen y estadístico t), `_ci95` (intervalo con t de Student), `_compute_paired_block` (elige entre `ttest_rel` y `wilcoxon` según Shapiro) y los truncados por zona horaria de Bogotá. Un signo invertido, una desviación poblacional donde toca muestral o un `n-1` de más producen un número **plausible**, y uno de los criterios de éxito declarados del proyecto es «tamaño del efecto ≥ 0,3».

**Qué hacer**: es el código más fácil de probar del repositorio —entrada numérica, salida numérica, cero dependencias—. Pasar conjuntos con resultado publicado y comparar. Añadir el caso de zona horaria: el CI corre en UTC y Bogotá es UTC−5.

### T-4 · El CSV «anonimizado» de la tesis es seudonimizado
**✅ RESUELTO el 2026-09-21** (`4e84b8e`): HMAC-SHA256 con clave del despliegue en `app/core/anonimizacion.py`. **El residuo, el 2026-09-22 (R-1)**: la clave no bastaba. El administrador podía construir tablas seudónimo ↔ identidad con lo que ya tiene —la bitácora y los reportes cruzando por `id` con sus listados, la pestaña Estudio con el CSV que él mismo importa, la de Uso con el `last_session_at` del listado de usuarios— y, con un único espacio de seudónimos, cualquiera de ellas reidentificaba los eventos de seguridad. Ahora los eventos firman en `EVENTOS`, que ninguna exportación invertible comparte, y bitácora y reportes tienen además su propio espacio. Queda lo que ninguna clave cierra: correlacionar por marcas de tiempo aproximadas.

**ALTA · Coste S/M · `safety_events_service.py:47-48`**

```python
def _hash16(value: object) -> str:
    return hashlib.sha256(str(value).encode("utf-8")).hexdigest()[:16]
```

Sin sal ni clave, sobre un dominio de entrada cerrado y conocido por quien exporta (los 30 UUID del estudio, que `/admin/users` le entrega). Recalcular la tabla de correspondencias es inmediato. El archivo se describe en el código como «el artefacto anonimizado para la tesis» y no lo es; una vez descargado no tiene control de acceso, bitácora ni retención.

**Qué hacer**: derivar con HMAC-SHA256 y clave de servidor, o sal aleatoria por exportación registrada en la fila `export_data`. Sigue permitiendo agrupar por persona dentro del archivo y deja de permitir el cruce. Cambia todos los `_hash16`/`_sha16` a la vez.

---

## 4. Bloque de escalabilidad — lo que rompe bajo carga

### E-1 · Cada mensaje retiene una conexión de Postgres durante toda la generación del LLM
**CRÍTICA · Coste S · `chat_service.py`**

Verificado con precisión mayor que la del auditor. La secuencia real es:

| Línea | Operación | Transacción |
|---|---|---|
| 459 | `commit()` | cierra, devuelve la conexión al pool |
| **463** | `get_recent_context(...)` | **reabre** |
| 463→664 | generación del modelo, streaming SSE | abierta, conexión retenida |
| 679 | `commit()` | recién aquí se libera |

Es la lectura del contexto conversacional la que reabre la transacción, justo antes de llamar al modelo. Con `LLM_TIMEOUT_MS=180000` en producción para tolerar el arranque en frío, cada mensaje puede retener una conexión hasta tres minutos. El pool es el de por defecto —`create_async_engine(settings.DATABASE_URL, echo=False)` sin `pool_size`, es decir 5 + 10 = 15— y **es el mismo para todo**: cuando se agota no se cae solo el chat, se caen el login y el healthcheck de Railway. Techo del sistema entero: **45 mensajes/minuto con el modelo caliente, 10-15 en frío**, tenga 30 o 5 000 estudiantes matriculados.

**Qué hacer**: un `commit()` después de leer el contexto y antes de llamar al modelo. Una línea. Añadir `pool_pre_ping=True` y `pool_recycle` mientras se está ahí, que hoy tampoco están.

### E-2 · bcrypt bloquea el único event loop
**CRÍTICA · Coste S**

`rounds=12`, medido en 182 ms en Apple Silicon, previsiblemente 300-500 ms en la vCPU de Railway, y el `Dockerfile` arranca sin `--workers`. No hay un solo `to_thread`/`run_in_executor` en el backend. Un login congela la conversación de todos los demás. En el escenario real del piloto —una sesión de clase, todos entrando a la vez— son minutos de CPU serializada.

**Qué hacer**: `asyncio.to_thread` en las tres llamadas a bcrypt. **No** añadir workers de uvicorn antes de arreglar E-1: N workers multiplican por N los pools de 15 contra el mismo Postgres.

### E-3 · El 54 % del JavaScript que descarga un estudiante es panel de administración
**CRÍTICA · Coste S**

Medido contra producción: la primera visita a `/home` transfiere **1,42 MB en 33 peticiones**. Las 8 páginas de admin más Recharts (115 KB + 74 KB gzip) viajan en el bundle único que baja el móvil de un estudiante que nunca podrá abrirlas. Y el avatar son **837 KB de SVG exportados en crudo**: `pelo.svg` pesa 724 KB para dibujarse a 190 px.

**Qué hacer**: `React.lazy` en las 8 rutas admin (nueve líneas, −190 KB) y SVGO sobre los 20 SVG (sin tocar una línea de código, −500/580 KB). Las dos juntas bajan la primera carga a ~700 KB. **No** difieras las 17 rutas del estudiante: pesan entre 7 y 16 KB y solo añadirían parpadeos de `Suspense` en el camino que todos recorren.

### E-4 · N+1 en el panel de usuarios y exportaciones con OFFSET + COUNT
**ALTA · Coste M · `users_service.py`, exportaciones CSV**

2N+1 consultas en `/admin/users` (hasta 203 por tabla; el propio código lo admite en un `TODO(perf)`). Las exportaciones paginan con OFFSET y ejecutan un `COUNT(*)` completo por página que el llamador descarta: a 100 000 filas de bitácora es tiempo cuadrático. No tumba el servicio para los estudiantes, pero deja inutilizable la herramienta de quien supervisa el estudio, y cada consulta lenta retiene una conexión que le falta al chat.

### E-5 · El hilo del chat se repinta entero con cada token
**ALTA · Coste S · `useChatStore()` sin selector**

Cada token del streaming repinta el hilo completo **y la barra lateral**. Se suman `scrollIntoView({behavior:'smooth'})` y `matchMedia` en cada trama, y en modo voz hay trabajo **cuadrático** sobre el texto acumulado una vez por token. Es lo que produce los tirones durante la respuesta.

### Los restantes

PER-05 a PER-12 y PER-17 a PER-24 están en el informe completo. Los relevantes a medio plazo: el filtro de elegibilidad de investigación viaja como lista `IN` con todos los ids y **falla**, no solo va lento, a cierta escala; el ladder de reintentos del adaptador LLM multiplica timeouts sin tope global; `/llm/health` consulta la base de datos **antes** de mirar su propia caché (1 000 consultas/min de más a 500 usuarios).

---

## 5. Bloque de arquitectura — las juntas que faltan

### A-1 · El endpoint más usado del producto no tiene contrato
**ALTA · Coste M · `chat_service.py:700-707`, `chatStore.ts:240-335`**

El sobre SSE se construye pegando texto dentro del servicio:

```python
done_payload = f'"done": true, "message_id": {_json_str(assistant_message_id)}, "latency_ms": {latency_ms}'
if post_risk and post_risk.get("risk_detected"):
    done_payload += ', "risk_detected": true'
if nuevo_titulo:
    done_payload += f', "topic_hint": {_json_str(nuevo_titulo)}'
```

Tres consecuencias reales. El servicio decide el formato de cable, así que el desacoplamiento de FastAPI es nominal. Los ocho campos del sobre solo existen como literales en un `f-string` y como accesos `data.X` en un `else if` del cliente: añadir un campo no rompe nada en compilación en ninguno de los dos lados. Y **ya costó un incidente documentado por el propio equipo**: el comentario de `chatStore.ts:280-288` cuenta que `aviso` viajaba como `error` y el cliente borraba de pantalla una respuesta que el estudiante estaba leyendo, medido en producción el 2026-09-15.

**Qué hacer**: declarar `TokenEvent`, `RiskEvent`, `DoneEvent` y `ErrorEvent` en `schemas/chat.py`; que el servicio haga `yield` de objetos y que `session_router.sse_generator` sea el único que llame a `model_dump_json()` y ponga el prefijo `data: `.

### A-2 · La capa de repositorios cubre medio backend, y la documentación promete lo contrario
**ALTA · Coste M (S para el punto 2)**

`docs/BACKEND_SERVICES.md:12` declara «patrón **estricto** de capas: router → service → repository». El código tiene **85 llamadas a `select(`** dentro de `services/`, y los servicios del panel importan modelos ORM en vez de repositorios (20 importaciones de `app.models` contra 5 de `app.repositories`).

El problema no es que haya SQL en un servicio —hay equipos que lo hacen a propósito—, sino la **asimetría no declarada**: el lado del estudiante tiene costura entre negocio y datos y el del panel no. Consecuencia concreta y medible: el filtro de elegibilidad para investigación (`research_user_id_filter`) —la regla que decide **qué estudiante entra en las métricas de la tesis**— se repite a mano en doce sitios de `metrics_service`. Olvidarla una vez es publicar datos de alguien que no consintió, y nada en el tipo lo impide.

**Qué hacer**: (1) extraer `research_user_id_filter` y las consultas de `users` a los repositorios existentes; (2) **corregir la regla declarada** en `BACKEND_SERVICES.md:12` a lo que el proyecto de verdad quiere sostener —«repositorios obligatorios para escritura y para cualquier lectura con regla de privacidad; agregados analíticos pueden ir en el servicio»—. El punto 2 es de coste S y cierra el drift el mismo día.

### A-3 · `session_router` tiene un repositorio y un servicio escritos dentro del handler
**ALTA · Coste S · `session_router.py:303-416`**

Los dos endpoints de rating importan dentro de la función, hacen `select` crudo, comprueban propiedad en el router y escriben con el ORM a pelo. No existe `session_rating_repository.py` y `ChatService` no tiene método de rating. Es el único endpoint del lado estudiante donde el router escribe en la base sin pasar por un servicio, rompiendo el patrón que los otros ocho del mismo archivo sí cumplen.

### A-4 · La frontera de transacción no tiene dueño
**MEDIA · Coste S**

Hay `commit()` en las cuatro capas: 20 en routers, 31 en servicios, **4 en repositorios** — que incumplen la regla D-12 que `BACKEND_SERVICES.md:18` declara («nunca commitea por sí solo; solo flushea»). El dato que convierte esto de deuda conocida en coste presente: `data_control_router.py:73-78` ya tuvo que **esquivar** el repositorio, mutando el objeto ORM a mano y haciendo `flush()`, porque llamar a `pref_repo.update()` habría commiteado antes del `audit_log_action` y roto la atomicidad. La deuda no está durmiendo: está empujando a meter ORM en los routers, que es A-3 otra vez.

### A-5 · El frontend no tiene capa de API
**MEDIA · Coste M (S generando desde OpenAPI)**

`api/client.ts` exporta solo la instancia de axios. De 73 llamadas HTTP, **63 salen de `pages/` y `components/`**. Las rutas son cadenas escritas donde se renderiza y los DTOs están mezclados con las props: 182 declaraciones de tipo viven en páginas y componentes. Ejemplo medido: `StudentFilePanel.tsx` y `UserDetailDrawer.tsx` llaman **al mismo endpoint** con **dos tipos distintos escritos a mano** (11 campos y 23 campos), y ninguno incluye `notifications_email`, que el backend sí devuelve.

### A-6 · El streaming se salta los interceptores del cliente HTTP
**MEDIA · Coste S · `chatStore.ts:213-226`**

Usar `fetch` está justificado (axios no expone el cuerpo como stream), pero la consecuencia es que esa ruta no pasa por `interceptors.response`, donde viven dos comportamientos transversales: el 401 que limpia el token, **guarda el borrador del chat** y abre el modal de sesión expirada, y el 403 con `consent_status` que redirige a re-aceptar. Si el token vence justo al enviar un mensaje —el caso más probable, porque es la acción que más tiempo pasa abierta— el estudiante recibe un `Error('Stream failed')` genérico y pierde el borrador que acababa de escribir.

### A-7 · Archivos dios
**MEDIA · Coste M (mecánico)**

Nueve archivos concentran ~14 900 de las ~60 200 líneas de aplicación. Los dos que son cuello de botella real: `pages/admin/Config.tsx` (**2 526 líneas**, cinco secciones que son páginas enteras y no comparten estado, así que el archivo único no compra nada a cambio del conflicto de merge garantizado) y `services/admin/metrics_service.py` (**1 737 líneas**). El corte de `Config.tsx` es mecánico: las funciones ya están separadas.

### A-8, A-9, A-10 · Menores

48 sentinelas de error por texto, con 17 sitios que los casan por **subcadena** en vez de igualdad —`report_router.py:44` responde «Mensaje no encontrado» ante `USER_NOT_FOUND`, `SESSION_NOT_FOUND` y `VERSION_NOT_FOUND` por igual—. Una comprobación de rol escrita a mano en `llm_health_router.py:165` que no se enteró de la migración 014. Dos ciclos `import type` en el frontend y siete aristas invertidas, la más llamativa un componente de layout que importa y renderiza una *página* (`Settings.tsx`, 1 287 líneas, que no es una ruta sino un modal global).

---

## 6. Bloque de consistencia — el patrón de escritura

Los seis primeros por retorno. El resto, en el informe completo.

| ID | Hallazgo | Sev. | Coste |
|---|---|---|---|
| C-1 | **Cuatro enmascarados de correo divergentes** (`users_service.py:54`, `audit_logs_router.py:66`, `email_service.py:39`, `AdminSidebar.tsx:100`). Las dos de Python comparten palabra por palabra un comentario de nueve líneas que explica por qué una parte local de un carácter debe ocultarse entera; la del frontend no tiene esa guarda. Tres formatos de salida distintos. | ALTA | M |
| C-2 | **36 de 83 mensajes `detail=` del backend sin tildes ni «ñ»** («Sesion no encontrada» ×9, «Credenciales invalidas»). No son internos: `apiError.ts:28` los entrega literalmente al toast del usuario. El frontend tiene 339 literales acentuados y cero errores de este tipo. | ALTA | S |
| C-3 | **`formatDateTime` duplicado en 9 archivos con 4 formatos de salida.** Seis copias byte a byte, una sin año (`Dashboard.tsx:185`), una con segundos (`AuditLogs.tsx:319`), y `SessionDetail.tsx:60` sin la guarda `Number.isNaN` — pinta «Invalid Date» al estudiante. La misma marca de tiempo se muestra en tres formatos en pantallas contiguas del mismo panel. | ALTA | M |
| C-4 | **Nueve diálogos con `aria-modal="true"` sin trampa de foco**, todos del panel; los cinco modales de gestión de usuarios sin manejo de Escape ni `.focus()`. Los doce del estudiante usan `useDialogoModal`, cuyo docstring explica que declarar `aria-modal` «es una promesa». | ALTA | S |
| C-5 | **`ruff check . && ruff format .` —el comando documentado en `CLAUDE.md`— nunca llega al segundo eslabón.** Verificado ejecutándolo: 37 errores, 36 de ellos en `alembic/versions/`, así que el `&&` corta. Resultado medido: **48 de 131 archivos Python fuera de formato**, 28 dentro de `app/`. Y como el CI ejecuta `ruff check app tests`, nadie se entera. | MEDIA | S |
| C-6 | **`_client_ip` copiado 9 veces** (más una décima reimplementación en línea), `_hash16`/`_sha16` ×4 con comportamiento distinto ante `None` —y es la primitiva de anonimización D-08—, `_truncate_id` ×2 con retornos incompatibles. | MEDIA | S |

También: `validate_password_strength` triplicado **dentro del mismo archivo** que ya extrajo `validar_correo_institucional` precisamente para no duplicar; error de red tratado de dos formas (13/15 archivos del panel usan `formatApiError`, 6/20 del estudiante; **65 `} catch {}`** descartan el error y con él los mensajes específicos que el backend sí escribe); docstrings 120 en español / 107 en inglés mezclados dentro del mismo archivo, y en `routers/` ese texto se publica en `/docs`; dos formas de inyectar servicios partidas por mitad estudiante/panel, y la del panel construye en el handler, lo que impide sustituirla en pruebas.

### La convención de facto, para que se pueda escribir como regla

Esto es tan útil como los hallazgos: el proyecto **ya tiene** un estilo mayoritario y coherente que conviene fijar en vez de redescubrir. Componentes como `export default function` (101 de 101, cero `React.FC`). Props como `interface XProps` (73 de 73, ninguna con `type`). **Cero `any`, cero `@ts-ignore`, cero `eslint-disable`** en 158 archivos. Servicios como clase con helpers `_` a nivel de módulo. `ValueError("CENTINELA")` en el servicio y traducción a HTTP en el router (100 % de cumplimiento). Tokens CSS: 2 498 `var(--…)` contra 140 literales hexadecimales. Comentarios al 11-12 % de densidad, explicando el porqué, con **un solo `TODO` en 15 600 líneas** — es el mejor activo de esta base de código.

Los nombres de prueba en español **son una decisión legítima**, no una inconsistencia: unánimes en `e2e/` (15 de 15) y con regla discernible en `__pruebas__/` (nombre del módulo si se prueba un módulo, frase en español si se prueba un comportamiento; 13 de 13). Solo `backend/tests/` la aplica a medias, con nueve archivos en inglés del 15 de septiembre y seis en español desde el 17.

---

## 7. Bloque de código muerto — ~1 208 líneas

### Lo que más importa

**`LLM_FLAVOR` está declarada, documentada como crítica en producción, y ningún código la lee.** 24 ocurrencias en el repositorio: 2 en `config.py` (la declaración y su comentario) y **22 en documentación**. `settings.LLM_FLAVOR` no aparece nunca. `docs/DEPLOY_RUNBOOK.md:132` ordena «`LLM_FLAVOR` = `mabel_gemma4` — **NO usar `generic` en prod**», y `docs/BACKEND_SERVICES.md:577` documenta un `is_mabel_gemma4()` que «lee `settings.LLM_FLAVOR`» cuando esa función devuelve `True` constante y su propio docstring dice «DEPRECADO». **Quien opere producción siguiendo el runbook está configurando una variable inerte.** Retirar la variable *y* corregir los seis documentos a la vez.

**`SurveyResponseRepository` entero muerto** (85 líneas). Verificado: `survey_repo` aparece **una sola vez en todo el repositorio** — `metrics_service.py:319`, donde se asigna y jamás se lee. Lo importante no es el volumen: sus consultas **no aplican el filtro de consentimiento de investigación** que sí aplica la versión viva. Retirarlo quita una trampa de cumplimiento esperando a un futuro mantenedor.

**`DELETE /users/me/messages` no tiene consumidor — y no se borra.** Es el derecho de supresión de la Ley 1581 art. 8.e. Consecuencia observable: `AuditLogs.tsx` ofrece el filtro «Eliminó todo el historial», que nunca podrá devolver una fila porque el único código que escribe esa acción es este endpoint sin interfaz. **Falta el botón, no sobra el endpoint.**

### El resto

Cinco de los seis métodos de `EmpathyRatingRepository` (134 líneas: la retirada de la cola de empatía quitó la UI y dejó el 54 % del repositorio). Tres scripts huérfanos (284 líneas; uno con credenciales locales en claro). `AttachmentRepository` y los restos de la voz en servidor. `_paired_stats`, `is_mabel_gemma4`, `AuthService.decode_jwt`, `UUIDMixin` —sin usar mientras los quince modelos repiten sus cuatro líneas—. Cinco funciones muertas en `frontend/src/constants` y `utils`. **42 tokens CSS muertos**, incluido un `--sidebar-width: 280px` que además contradice los 268 px documentados. Una regla del service worker que cachea `/tts`, `/asr` y `/voice`, **tres endpoints que ya no existen**. `workbox-window` declarada sin importar; `numpy` importado sin declarar (llega de rebote por `scipy`). `VITE_APP_VERSION` se lee en el panel y no se define en ninguna parte: **muestra siempre `0.1.0`, sea cual sea el despliegue**.

Duplicación consolidable (~491 líneas): la capa del modal copiada en cinco componentes, el cascarón de página del panel en cinco pantallas, el banner de error en seis, el generador de filas CSV en dos routers, la PK UUID escrita quince veces.

### Lo que parece muerto y NO debes tocar

`MabelPortrait` (deuda documentada tras la reversión del PO del 2026-09-07). `NativeSelect` (control latente referenciado desde un bloque comentado de `Settings.tsx`, vuelve con el selector de voces). El modelo y la tabla `empathy_ratings` (la importación CSV escribe y `stats()` lee). Los 74 handlers de ruta y los validadores Pydantic (los registra el decorador). Las siete clases `.layered-mabel--*` (se construyen por plantilla). Los siete tokens `--color-*` de `@theme` (Tailwind v4 genera de ellos 400+ utilidades — excluirlos era obligatorio para no producir el peor falso positivo posible). `GeminiAdapter` y `google-generativeai` (import dinámico, y producción corre Gemini). `models/__init__.py` entero (es la metadata que compara Alembic). Las migraciones aplicadas: **inmutables**; cualquier retirada va en una migración nueva.

---

## 8. Bloque de calidad verificable

### El estado real, medido hoy

| Suite | Resultado | Tiempo |
|---|---|---|
| `pytest tests/` | **454 pasan, 0 fallan** | 1,42 s |
| `npm test` (Vitest) | **172 pasan, 0 fallan** | 6,19 s |
| `npx tsc --noEmit` | limpio | 2,9 s |
| `npx eslint .` | 0 errores, **19 avisos** (salida 0) | 5,8 s |
| Playwright | **68 pruebas en 14 archivos** — no corren en CI | — |

La suite existente **es buena**, y conviene decirlo: los dobles de `backend/tests/support.py` emulan el `ON DELETE SET NULL` real en lugar de fingirlo, `conftest.py` documenta el contrato que replica y avisa de cuándo mentiría, y `test_role_guards.py::TestCableadoDeLosEndpoints` es un invariante estructural que detecta cualquier ruta `/admin/*` nueva declarada sin guardia. No hay una sola prueba tautológica en 454 + 172 + 68. El determinismo de reloj y zona horaria se verificó ejecutando ambas suites con `TZ=Pacific/Kiritimati` y `TZ=Etc/GMT+12`, y Vitest con orden aleatorio: mismos resultados.

### Q-1 · La guarda que decide quién ve la identidad del estudiante no tiene ninguna prueba
**CRÍTICA · Coste S · `safety_events_router.py:47-55`**

El auditor no midió cobertura: **rompió el código en memoria** y observó si la suite se enteraba.

| Mutación aplicada | Resultado |
|---|---|
| `_reveals_identity` → siempre `True` | **454 pasan, 0 fallan** |
| `pre_filter` nunca detecta riesgo | 63 fallan |
| `mask_email` devuelve el correo entero | 42 fallan |
| `_sanitize_payload` no limpia | 6 fallan |
| `require_consent` no exige nada | 3 fallan |
| `require_roles` deja pasar a todos | 3 fallan |

La función es una línea —`return current_user.role == "clinical_reviewer"`— y es **la única guarda del sistema que se puede invertir sin que nada se entere**. Un `!=` por `==`, un `in ("admin", "clinical_reviewer")` añadido por comodidad, o mover la comprobación al servicio y olvidarla: los tres pasan en verde. Junto con R-1 y R-2, el rol más reciente y más sensible del sistema es a la vez el que ya está roto en producción y el menos protegido por pruebas.

### Q-2 · El cron de retención L2 no tiene prueba y queda fuera del lint del CI
**CRÍTICA · Coste M · `scripts/redact_old_message_ids.py`**

Su SQL usa tres construcciones específicas de PostgreSQL (`payload - 'message_id'`, `make_interval(days => …)`, el operador de existencia `?`) y **ninguna prueba lo ejecuta contra una base de datos**. Captura `Exception` de forma amplia: falla en silencio. Un cambio de nombre de columna o un `payload` que pase de `jsonb` a `json` produce un cron que corre a diario, no falla ruidosamente y deja los `message_id` correlacionables indefinidamente. Es incumplimiento del art. 4 de la Ley 1581 con 30 estudiantes reales de por medio, y es invisible: nadie mira los logs de un cron que «funciona».

### Q-3 · El CI no levanta ninguna base de datos: las 12 migraciones nunca se aplican
**ALTA · Coste S**

El job define `DATABASE_URL` pero no declara `services:`. La variable existe solo para que la importación de `app.main` no explote. Las 454 pruebas corren en 1,42 s porque **ninguna abre una conexión** — decisión deliberada y bien argumentada, y la razón de que la suite sea utilizable a diario. Pero deja sin verificar que las migraciones apliquen, que el SQL de los repositorios sea válido y que las restricciones de integridad hagan lo que la documentación dice. Caso concreto: `014_clinical_reviewer_role` está aplicada **solo en local** y ensancha dos CHECK; si falla en producción, el rol `clinical_reviewer` se vuelve ininsertable y el panel del revisor queda muerto.

### Q-4 · Las 68 pruebas e2e no corren en CI, y son las únicas que miden accesibilidad real
**ALTA · Coste M**

Son las únicas que miden lo que jsdom no puede: `anillo-de-foco.spec.ts` existe porque **jsdom no implementa `:focus-visible`** y en Vitest daría verde sin medir nada. Solo ahí viven el foco visible (WCAG 2.4.7), los objetivos táctiles de 24×24 (2.5.8), Escape y trampa de foco en el panel de crisis, y que nada tape nada entre 320 y 768 px. La regresión más grave que cubren **ya ocurrió una vez**: una cabecera tapando 1 188 px² del botón SOS en móvil.

Agravante que impide incluso la ejecución manual: el correo por defecto de los 14 archivos es `estudiante@est.umb.edu.co`, dominio retirado (`INSTITUTIONAL_EMAIL_DOMAINS` es `academia.umb.edu.co`), y `apilamiento.spec.ts:5` usa una contraseña por defecto distinta de los otros trece.

### Q-5 · Tres tokens de color se usan como texto por debajo de 4.5:1
**ALTA · Coste S**

| Token | Uso real | Sobre papel | Exige |
|---|---|---|---|
| `--ink-400` `#8b7f7b` | **etiqueta de cada opción de ánimo no seleccionada** (`CheckIn.tsx:391`) | 3,66:1 | 4,5:1 |
| `--warn-600` `#d97706` | «Regular»/«Buena» en fuerza de contraseña | 3,01:1 | 4,5:1 |
| `--success-600` `#059669` | «Fuerte» | 3,56:1 | 4,5:1 |

Verificado: `index.css:40` declara literalmente `--ink-400: #8b7f7b; /* Placeholder */`, y se usa como color de texto en seis sitios, incluida la interacción principal del check-in emocional y el «cómo contactar al equipo» tras rechazar el consentimiento. **Causa raíz**: `render.tsx:72` desactiva la regla `color-contrast` de axe (con justificación correcta: jsdom no resuelve variables CSS), así que las 14 pantallas que pasan por axe no verifican contraste, y `tokens-de-color.test.ts` mide los tokens en abstracto pero nunca dónde se usan. Entre las dos queda el hueco por el que cabe exactamente esto. Población objetivo del estudio incluida.

### Q-6 · Tres e2e revierten el estado de la cuenta compartida solo si la prueba pasa
**ALTA · Coste S**

La reversión está al final del cuerpo del test, no en un `afterEach`. Con `workers: 1` y `fullyParallel: false`, si una falla por la razón correcta, la cuenta queda en el estado contrario al que esperan las siguientes: **el primer fallo real contamina el resto de la corrida**. Es el escenario que más rápido destruye la confianza en una suite. El patrón correcto ya existe en el mismo repositorio (`ajustes-estructura.spec.ts`, `voz-y-silencio.spec.ts`).

### Q-7 · Una prueba fija un falso negativo de seguridad y se pondrá roja cuando se arregle
**MEDIA · Coste S · `test_guardrails.py:527-543`**

Afirma que el detector **no** detecta «quisiera desaparecer» ni «me muero de ganas de que esto acabe». Como caracterización del comportamiento actual es legítima y está honestamente documentada. El efecto operativo es perverso: el día que se amplíe el vocabulario —que la memoria del proyecto da por pendiente del PO— esta prueba falla **pareciendo una regresión**. En una suite donde «todo en verde» es la señal para commitear, una prueba que se pone roja al mejorar la seguridad desincentiva el arreglo. Márcala `xfail` o renómbrala a `test_documenta_las_frases_que_hoy_se_escapan`, con el comentario de que borrarla *es* el arreglo.

### El resto

Los cinco guards del frontend y las ocho pantallas del panel al **0 %** de cobertura. 463 líneas de lógica de cumplimiento sin prueba (`consent_service` y `history_service`: revocación, re-aceptación, reducción de alcance, y el `_scope_allows_retention` que decide si `solo_uso` borra de verdad o solo oculta). `matchMedia` fijado en `false` para toda la suite: la rama móvil nunca se ejercita, y el piloto es con estudiantes en teléfono. El panel salta de `<h1>` a `<h3>`, y la prueba que lo atraparía **ya existe** — solo hay que ampliarle la lista. ESLint no bloquea nada (19 avisos, uno de ellos rotulado `Error:` por el propio plugin, sobre `setState` síncrono dentro de un efecto en `Metrics.tsx:102`). No hay un comando único que ejecute todo.

---

## 9. Lo que NO hay que hacer

Esta sección vale tanto como las anteriores. En todos estos casos se midió y **el coste no está**:

- **No optimices el cron de retención L2.** Está bien hecho: un `UPDATE` batch, sin ORM, con engine propio y `dispose()` en `finally`, idempotente de verdad. Hace un seq scan, pero es **uno al día**: a 26 000 filas son milisegundos. (Necesita una prueba —Q-2—, no una optimización.)
- **No virtualices las tablas del panel.** Ya paginan **en servidor** a 20 filas: nunca hay más de 100 en el DOM. Virtualizar añadiría una dependencia y rompería el `Tab` accesible a cambio de nada.
- **No difieras las rutas del estudiante con `React.lazy`.** Pesan entre 7 y 16 KB. Solo añadirían parpadeos de `Suspense` en el camino que todos recorren. Sí las ocho del panel.
- **No añadas workers de uvicorn** antes de arreglar E-1: multiplicarían pools de 15 contra el mismo Postgres.
- **No toques los intervalos de `useLlmPrewarm`.** Es de lo mejor construido del repositorio.
- **No toques la caché de `/llm/health` ni la de `system_config`.** Ambas bien dimensionadas.
- **No optimices el motor de guardrails.** Construye el patrón en cada iteración, pero `re` cachea 512 patrones: son microsegundos frente a 20 s de LLM.
- **No borres los índices sin usar** por análisis estático. Confírmalo antes con `pg_stat_user_indexes` contra producción.
- **No crees todavía el índice de expresión para el triaje de `safety_events`.** Con cientos de filas la ordenación completa es sub-milisegundo; el umbral razonable es ~50 000.
- **No auto-hospedes las fuentes** ni añadas `GZipMiddleware`: Cloudflare ya comprime en el borde (verificado) y el service worker cachea las fuentes un año.
- **No reescribas `metrics_service.py` entero.** Extrae lo que tiene regla de privacidad y deja los agregados.

---

## 10. Plan de trabajo sugerido

### Antes de admitir un estudiante más
1. **R-2** (S) — quitar `total_safety_events` de la respuesta que recibe `admin`. ✅ 2026-09-21.
2. **R-1** (M) — filtrar `details` por rol en `/admin/logs` y enmascarar el correo en origen. ✅ 2026-09-22; en producción, el 23.
3. **R-3** (M) — publicar la versión de consentimiento que declare voz, detección de riesgo y acceso clínico. ⏸ Aparcado por el PO el 2026-09-23.
4. **R-4** (M) — límite de intentos en login y recuperación. ✅ 2026-09-23, por cuenta.

### La tanda de coste S que más compra
5. **E-1** (S) — un `commit()` antes de llamar al modelo. Quita el techo de 45 mensajes/minuto del sistema entero.
6. **E-2** (S) — `asyncio.to_thread` en las tres llamadas a bcrypt.
7. **E-3** (S) — SVGO sobre los 20 SVG y `React.lazy` en las ocho rutas del panel. De 1,42 MB a ~700 KB.
8. **Q-1** (S) — las tres pruebas de `_reveals_identity` y `list_events`.
9. **C-5** (S) — `per-file-ignores` para `alembic/versions/`, un `ruff format .` aislado, y el CI a `ruff check app tests scripts`.
10. **C-2** (S) — las 36 tildes de los mensajes de error, con una prueba de 20 líneas siguiendo el patrón de `tokens-de-color.test.ts` para que no vuelvan.
11. **Q-5** (S) — extender `tokens-de-color.test.ts` de medir tokens a medir **usos**, que cierra la causa raíz en vez de los seis síntomas.
12. **Q-6** (S) — mover las tres reversiones a `afterEach`.

### El ciclo siguiente
13. **T-1** (M) — `model_name` en el `Protocol`, y comprobar qué dicen las filas ya escritas.
14. **A-1** (M) — los cuatro modelos Pydantic del sobre SSE.
15. **T-2 + A-5** (M) — `response_model` en las seis rutas de métricas y generación de tipos TS desde OpenAPI.
16. **Q-3** (S) + **Q-2** (M) — Postgres en el CI, `alembic upgrade head` y la prueba del cron.
17. **Limpieza** — los cinco retiros de mayor beneficio: `LLM_FLAVOR` con sus seis documentos, `SurveyResponseRepository`, unificar `formatDateTime`, los tres scripts huérfanos, los cinco métodos de `EmpathyRatingRepository`.

---

## 11. Notas de verificación

Lo que la revisión corrigió de los auditores, para que sepas qué peso dar a cada cosa:

- **«Los 14 routers importan SQLAlchemy directamente»** era un falso positivo de un primer barrido. Casi todos importan solo `AsyncSession` para tipar la dependencia, que es legítimo. Los que de verdad ejecutan consultas son **tres**, con siete ejecuciones en total.
- **C-1 se rebajó de hallazgo de privacidad a inconsistencia de patrón.** La versión sin guarda (`AdminSidebar.tsx:100`) enmascara el correo **del propio administrador conectado**, que obviamente ya lo conoce. El defecto de implementación es real; la fuga, no.
- **E-1 se localizó con más precisión que la del auditor.** Situó el tramo sin commit entre las líneas 515 y 731; la causa concreta es la lectura del contexto en la 463, que **reabre** la transacción tras el commit de la 459.
- **El auditor de código muerto reportó un falso positivo y lo documentó**: declaró muerta `moodLevelFromValue` mientras otra sesión la ponía en uso. Reconstruyó su índice y reverificó todo contra el nuevo `HEAD`. Es la razón por la que se le exigió prueba de grep para cada símbolo.
- **Ningún auditor tocó el repositorio.** Los cambios que aparecieron en el árbol durante la auditoría eran de una sesión paralela desarrollando el ajuste del check-in, con su prueba escrita antes del cambio y la documentación actualizada. Quedaron en `2f37e33`.

---

## 12. Anexo — deriva documental

Tres documentos afirman cosas que dejaron de ser ciertas. No es cosmético: esto es lo que lee el equipo, lo que alimenta la tesis y lo que consume cualquier IA que trabaje sobre el repositorio.

| Documento | Dice | Realidad |
|---|---|---|
| `CLAUDE.md:182` y `docs/FASES_IMPLEMENTACION.md:268-270` | «Zero automated tests, no `.github/workflows/`, WCAG unverified» | 454 + 172 + 68 pruebas, `ci.yml` con tres jobs, axe sobre 14 pantallas. La ficha se tocó el 14 de septiembre; las pruebas llegaron el 15, y nadie volvió a ella. |
| `docs/DEPLOY_RUNBOOK.md:132` | «`LLM_FLAVOR` = `mabel_gemma4`. **NO usar `generic` en prod**» | Ningún código lee esa variable. |
| `docs/BACKEND_SERVICES.md:577` | `is_mabel_gemma4()` «lee `settings.LLM_FLAVOR`» | Devuelve `True` constante y su docstring dice «DEPRECADO». |
| `docs/BACKEND_SERVICES.md:12` | «Patrón **estricto** de capas» | 85 `select(` en servicios. Hay que corregir la regla, no el código. |
| `CLAUDE.md`, sección Roles | «every read is audited as `view_student_identity`» | La ficha del estudiante se audita como `view_user` para los dos roles por igual (`users_service.py:357`). |
| `CLAUDE.md:76` | `constants/roles.ts` es «single source of the role vocabulary (`STAFF_ROLES`…)» | `STAFF_ROLES` no la lee nadie: `isStaffRole()` tiene el literal duplicado dentro. Arreglo de una línea que además cumple lo que el comentario promete. |
| `docs/DATA_RETENTION_POLICY.md:110` | El borrado por administrador «no implementada hoy» | `DELETE /admin/users/{user_id}` existe y funciona. **Corregido el 2026-09-22** (§6.4), junto con la limpieza de la bitácora que ese borrado no hacía. |
| `docs/TESTING_STRATEGY.md` | Secciones 1-6 con «❌» en tabla | Se le antepuso un aviso en vez de reescribirlas. |

**Propuesta transversal**: cada arreglo de esta auditoría que toque una de estas afirmaciones debe corregirla en el mismo commit. La convención del proyecto ya lo exige; lo que falta es que el verificador deje de ser `continue-on-error` una vez se depuren sus falsos positivos conocidos.

---

*Informes completos por eje, con la evidencia literal de cada hallazgo, disponibles a petición. Esta auditoría es de solo lectura: ningún archivo del proyecto fue modificado para producirla.*
