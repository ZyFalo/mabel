# Panel Administrativo — Mabel IA

> Documentación operativa y técnica del panel admin. Crece a medida que validamos cada sección contra la base de datos y se documentan decisiones, fixes y reglas de negocio.

**Última actualización:** 2026-10-13 («Cambiar contraseña» al pie del menú, para administración y revisión clínica, §2 y §13). Antes, el 2026-09-27 (cambio `limpieza-previa`, grupo 7: la Bitácora deja de ofrecer `update_system_config`, que nada escribía, §10.2 y §10.3). Antes, el 2026-09-26 (cambio `limpieza-previa`, §13: la red mide 20 estados con axe, no 21; `--ink-400` da 3,87:1; y quedan dos violaciones conocidas en estados que la red no pinta, CAL2-03). Antes, el 2026-09-22 (reforma de interfaz y accesibilidad, §13: WCAG 2.2 AA con axe en 22 pantallas, jerarquía de encabezados, título por pestaña, salto al contenido, fichas laterales como diálogos y las primeras pruebas end-to-end del panel. Antes, el mismo día: seudónimos de exportación con clave propia, `EXPORT_PSEUDONYM_KEY`, y palabras clave de Métricas en claro)
**Estado:** Dashboard ✅, Métricas ✅, Usuarios ✅ (parcial), Logs ✅, Safety events ✅ (reescrito en la fase 3), Cargar datos del estudio, retirada el 2026-10-18 con la pestaña Estudio de Métricas (§8.bis, decisión 63). Pendiente: Reportes (validación cruzada de cifras), Configuración. Retirada: Calificación empatía (§7, 2026-09-13). Reforma de interfaz y accesibilidad ✅ (§13).

---

## Índice

- [1. Contexto](#1-contexto)
- [2. Acceso y navegación](#2-acceso-y-navegación)
- [3. Sección: Dashboard](#3-sección-dashboard--en-pantalla-resumen) — pendiente
- [4. Sección: Safety events](#4-sección-safety-events) ✅
- [4.bis Rol de revisión clínica](#4bis-rol-de-revisión-clínica-clinical_reviewer) ✅
- [5. Sección: Reportes](#5-sección-reportes) — pendiente
- [6. Sección: Métricas](#6-sección-métricas) ✅
- [7. Sección: Calificación empatía](#7-sección-calificación-empatía--retirada-2026-09-13) — **retirada**
- [8. Sección: Usuarios](#8-sección-usuarios) — pendiente
- [8.bis Cargar datos del estudio](#8bis-sección-cargar-datos-del-estudio--retirada-2026-10-18) — **retirada**
- [9. Sección: Configuración](#9-sección-configuración) — pendiente
- [10. Sección: Logs](#10-sección-logs-auditoría--en-pantalla-bitácora) — pendiente
- [11. Componentes transversales](#11-componentes-transversales)
- [12. Reglas de negocio cruzadas](#12-reglas-de-negocio-cruzadas)
- [13. Reforma de interfaz y accesibilidad](#13-reforma-de-interfaz-y-accesibilidad) ✅ **nueva**

---

## 1. Contexto

**Mabel IA** es un asistente IA de psicoeducación para estudiantes de la Universidad Manuela Beltrán (Bogotá). El panel administrativo soporta dos funciones:

1. **Operación**: triaje de reportes y eventos de seguridad, supervisión del bienestar agregado, monitoreo técnico (latencia y tokens).
2. **Investigación**: los grupos de cuentas (cohortes) y las cifras agregadas del piloto. Los cuestionarios del estudio cuasi-experimental (SUS, empatía, bienestar antes y después) se cargaban y se comparaban aquí hasta el 2026-10-18; desde la decisión 63 se pasan y se analizan fuera de la aplicación (§6.6, §8.bis).

**Roles**: el panel es zona de **personal de la UMB**. Desde el 2026-09-14 (D-29) conviven dentro de `/admin/*` dos oficios con permisos distintos — el **administrador técnico** (`role='admin'`, panel completo) y el **revisor clínico** (`role='clinical_reviewer'`, solo el módulo de crisis y la ficha del estudiante). Ver §4.bis. Cada endpoint sigue validando en el middleware: `require_admin` por defecto, `require_admin_or_reviewer` en las **cuatro rutas** compartidas (`GET /admin/users/{id}`, `GET /admin/safety-events`, `GET /admin/safety-events/pending-count` y `PATCH /admin/safety-events/{id}`; se contaban tres porque la cola de crisis se leía como una sola superficie, y `pending-count` alimenta el contador del menú del revisor).

**Stack**:
- Backend: FastAPI + SQLAlchemy 2.0 async + PostgreSQL 16 (todas las columnas temporales son `TIMESTAMPTZ` desde la migración Alembic `007_timestamptz_conversion.py`, 2026-05-22 — ver `docs/DB_SCHEMA.md` §4 para detalle).
- Frontend: React 18 + Vite + TailwindCSS v4 + Zustand + Recharts.

**Privacidad**:
- **D-03**: el admin nunca ve `messages.content`.
- **L2**: identificadores potencialmente sensibles (ej. `message_id`) ocultos en payloads visibles.
- **D-08**: IDs en CSV anonimizadas con HMAC-SHA256 y clave del despliegue (`EXPORT_PSEUDONYM_KEY`, con `JWT_SECRET` de respaldo), truncado a 16 hex (desde 2026-09-21). Antes era `sha256(value)[:16]` a secas, que resultaba **precalculable**: el admin obtiene los UUID reales por `GET /admin/users` y con ellos reconstruía la tabla inversa. Ver `backend/app/core/anonimizacion.py`. Desde el 2026-09-22 (R-1), en **espacios separados** (`seudonimo(v, ambito=...)`), porque el administrador podía construir tablas seudónimo ↔ identidad con lo que ya tiene —la bitácora y los reportes cruzando por `id` con sus listados, la pestaña Estudio con el CSV que él mismo importa, la de Uso con el `last_session_at` del listado de usuarios— y, con un espacio único, cualquiera de ellas reidentificaba los eventos de seguridad. Ahora la bitácora y los reportes tienen cada uno el suyo, las pestañas de métricas se cruzan entre sí en `INVESTIGACION`, y los eventos —en la cola de crisis y en Métricas → Seguridad— firman en `EVENTOS`, que ninguna otra exportación comparte. Lo que se pierde, por decisión del PO, es cruzar los eventos de un participante con sus puntuaciones o sus sesiones.

---

## 2. Acceso y navegación

**Layout**: sidebar fijo de 220px con secciones agrupadas (etiquetas revisadas en la fase 4, 2026-09-14):

- **Atención diaria**: Resumen, Eventos de seguridad, Reportes
- **Datos**: Métricas, Usuarios
- **Sistema**: Configuración, Bitácora

Los dos nombres en inglés que quedaban se tradujeron: **«Dashboard» → «Resumen»** (era la única palabra en inglés que veía alguien al entrar, y nombraba un formato, no un contenido) y **«Logs» → «Bitácora»** (la propia pantalla se describe como bitácora inmutable). El grupo «Operación» pasa a «Atención diaria»: describía el panel desde el lado de quien lo construyó, no desde el criterio que agrupa esas tres pantallas para quien atiende. Las etiquetas del menú **se envuelven a dos líneas** en vez de truncarse — «Eventos de seguridad» se pasa de los 220 px justo cuando aparece la píldora de pendientes, es decir cuando más importa leerla, y el tooltip no sirve en tableta.

«Cargar datos del estudio», el tercer elemento de «Datos» desde la fase 5, se retiró el 2026-10-18 con la pestaña Estudio de Métricas (decisión 63, §8.bis): los cuestionarios del estudio (bienestar antes y después, SUS y la rúbrica de empatía) se pasan y se analizan fuera de la aplicación, con Google Forms.

**Header**: badge `Panel administrativo / Sección actual` (left) + chip de usuario con su rol real y menú salir (right). Desde la fase 4 la miga de pan resuelve sus textos **contra el mismo `SECTION_LABELS`** que alimenta el menú en vez de repetirlos: las dos listas ya habían divergido y el síntoma era una miga con un nombre que no existía en el menú. **Bajo 640 px** (2026-10-17, cambio `repaso-del-panel`) la miga no pinta «Panel administrativo ›» y el tramo actual se puede partir en dos líneas: se cortaba por los dos lados, «Panel administr… › Eventos de segu…». Se queda, en vez de quitarse, porque es el `nav` de «Ubicación» de quien navega con lector de pantalla (`panel.css`, `.miga-del-panel__…`).

**Teclado y lector de pantalla** (fase 5, 2026-09-22; detalle en §13): la primera parada del tabulador es «Saltar al contenido principal», que lleva el foco al `<main>`. La pestaña del navegador dice la página —`Usuarios · Panel administrativo · Mabel IA`—, sacada de la misma miga de pan. La miga es una lista ordenada de enlaces dentro de `<nav aria-label="Ubicación">`, con `aria-current="page"` en el último tramo.

**Píldoras de pendientes**: el `aria-label`/`title` dice qué cuenta cada número («3 eventos sin revisar», «1 reporte sin atender») en vez del «N pendientes» genérico que llevaban las dos, que no son lo mismo. Desde el 2026-10-17 llevan `role="img"`: un `aria-label` en un `<span>` sin rol es un nombre que los lectores de pantalla descartan, y se oía «99+» sin más (⑬-N2). La de reportes va sobre `--warn-700`: el blanco sobre `--warn-600` quedaba a 3,19:1 (⑬-N3).

**Badges del sidebar**:
- **Safety events** → muestra `safety_events_active` (eventos `status='active'`). Refresca cada 60 s vía `useAdminStore.fetchOnce`, que `AdminLayout` repite con `useSondeoVisible`: solo con la pestaña visible, y al volver a ella en el acto (PER2-05, 2026-11-02).
- **Reportes** → muestra `reports_pending` (reportes con `status='open'`). Mismo intervalo.
- **Si el último sondeo falló** (2026-10-18, hallazgo 3 de la revisión de código de la rama `repaso-del-panel`): los dos contadores enseñan un «?» gris con su frase («No se pudo comprobar cuántos eventos quedan sin revisar»), en vez del número viejo o del silencio, que se lee como «nada pendiente». El estado de los contadores (`useAdminStore.estadoDeLosContadores`: `sin-medir`, `medidos`, `fallo`) vuelve a `sin-medir` al cerrar la sesión o al entrar otra cuenta en la misma pestaña, y una respuesta que llega cuando ya entró otra cuenta se descarta. Una respuesta sin la cifra cuenta como fallo: un cero puesto en su lugar diría que no hay nada pendiente. Pruebas: `stores/__pruebas__/contadores-del-panel.test.ts` y `components/admin/__pruebas__/barra-lateral.test.tsx` (D1P-M48, M48b, M48c y M48e).

**Endpoint del badge**: `GET /api/v1/admin/dashboard` para el administrador (reutiliza el endpoint del dashboard para minimizar llamadas) y `GET /api/v1/admin/safety-events/pending-count` para el revisor clínico, que no tiene acceso al dashboard (D-29). Sin esa bifurcación el revisor recibía un 403 que el `catch` silenciaba y su contador se quedaba en cero para siempre.

**Navegación según el rol** (D-29): el revisor clínico solo ve «Eventos de seguridad» —etiqueta en español, porque esa es su navegación entera— y una píldora «Revisión clínica» bajo el título del panel. Los grupos que se quedan sin elementos no se pintan, y los encabezados de grupo desaparecen cuando queda uno solo. Detalle de implementación en `docs/FRONTEND_COMPONENTS.md`.

**La cuenta de quien entra** (2026-10-13): el pie del menú enseña el correo enmascarado, el rol y dos acciones, **«Cambiar contraseña»** y «Cerrar sesión», para los dos roles de personal. Desde el 2026-10-17 el correo se enmascara con `utils/enmascaradoDeCorreo.ts`, la regla del backend (C-1): la del pie era otra, y un correo de una letra se reconstruía («a***@» de `a@…`). Debajo, en su línea y para los dos roles, la versión: «Mabel IA 1.1.0 · d0beb8f» (decisión 26), la misma de Configuración → Estado del sistema; antes decía «ADMIN · V1.0», escrito a mano, y al revisor no le decía ninguna. Pruebas: `components/admin/__pruebas__/barra-lateral.test.tsx` (mutaciones D1P-M8, M10, M10b y M33). Hasta ese día el personal no tenía dónde cambiar su contraseña: el diálogo solo estaba en los Ajustes del estudiante, y `RoleGuard` devuelve al personal al panel. Le quedaba pedir el enlace por correo desde el inicio de sesión —y la cuenta sembrada puede no tener un buzón real— o un despliegue con `ADMIN_RESET_PASSWORD`.

- Es el mismo diálogo (`ChangePasswordModal`): pide la contraseña actual, enseña las reglas de la nueva y ofrece «¿No la recuerdas?», que manda el enlace al correo de la cuenta sin cerrar la sesión.
- No hay endpoint nuevo. Llama a `PUT /auth/change-password`, que admite cualquier rol con sesión, comparte el límite de intentos del inicio de sesión (R-4) y deja `password_changed` en la bitácora con el rol de quien la cambió. `backend/tests/test_contrasena_del_personal.py` falla si esa ruta gana una guarda de rol.
- **Cambiarla cierra las demás sesiones de la cuenta** (2026-10-17, SEG-07): en cualquier otro navegador, la siguiente petición abre «Sesión expirada». El panel desde el que se cambió sigue dentro, con el token nuevo que devuelve el servidor. Usar el enlace de «¿No la recuerdas?» también las cierra todas, la del panel incluida.
- **Equivocarse en la contraseña actual ya no cierra la sesión.** Le pasaba ya al estudiante en Ajustes: el servidor respondía 401, y el cliente trata el 401 de una ruta con sesión como sesión caducada. Estaba anotado desde el 2026-09-27 en el cambio pendiente `sesion-y-cabeceras` (decisión D6), para después del estudio, y se adelantó aquí: con el botón, quien tuviera la sesión abierta y probara una contraseña que no recordaba bien se quedaba fuera del panel al primer intento. Ahora responde 403 y el diálogo avisa y deja reintentar. La regla queda fijada: con sesión, solo el middleware responde 401.
- El diálogo solo existe mientras está abierto: al cerrarlo no quedan escritas las contraseñas para quien lo reabra en el mismo puesto. Con una petición en curso —guardar, o enviar el enlace— no se cierra, y «Cancelar», «Volver» y la × se apagan; las dos peticiones llevan un plazo de 30 s, para que una red que no contesta no lo deje abierto.
- **En móvil, el menú cerrado no asoma** (2026-10-18): guardado a la izquierda, su sombra de 24 px se veía como una franja gris en el borde de cada página. Solo la lleva abierto (`panel.css`; `panel-responsive.spec.ts`, «en el móvil, el menú cerrado no asoma por el borde», D1P-M45).
- **En móvil, el menú cerrado ya no recibe el foco del teclado.** Cerrado solo se desplazaba fuera de la pantalla: a 390 px, 10 de las 14 primeras pulsaciones del tabulador caían en enlaces que no se ven (medido el 2026-10-13). Ahora es `inert` mientras es un cajón cerrado, como el del estudiante desde el 2026-09-15. Y como lo inerte no puede tener el foco, al cerrarse con el foco dentro —con Escape, al navegar desde uno de sus enlaces o al abrir «Cambiar contraseña»— el foco pasa antes al botón que abre el menú.
- El diálogo lo pinta `AdminLayout`, no el menú. En móvil el menú es un cajón con `transform`, en la capa 60: un `position: fixed` de dentro se mediría contra el cajón, y el cajón abierto taparía el diálogo, que va en la capa 50. Por eso al abrirlo el cajón se cierra, y al salir el foco vuelve al botón que abre el menú, que es lo que queda a la vista.
- Crear o retirar administradores sigue fuera del panel, a propósito: `docs/DEPLOY_RUNBOOK.md` §6.4.bis.

---

## 3. Sección: Dashboard — en pantalla, «Resumen»

**Ruta:** `/admin` (mounted como AdminDashboard; NO existe `/admin/dashboard` separada)
**Endpoint principal:** `GET /api/v1/admin/dashboard`
**Servicio:** `AdminMetricsService.dashboard_kpis(cohort=None)`

**Con `cohort` (R2-1, 2026-09-26).** El panel no envía grupo al Resumen, pero la API lo acepta. Con grupo, las cifras que no son de seguridad se filtran por él, y las cinco de seguridad (`safety_events_today`, `safety_events_active`, `safety_events_by_type_30d`, `guardrails_activations_14d` y `last_5_safety_events`) **no se calculan**: llegan en `null`, con `safety_hidden_for_cohort: true`. El grupo es texto libre que el administrador asigna de uno en uno, y con un grupo de una persona esas cifras decían qué eventos de riesgo tuvo ese estudiante, la identidad que D-29 reserva a la revisión clínica. Sin grupo, la respuesta es la de siempre. Pruebas: `backend/tests/test_seguridad_sin_filtro_de_grupo.py`.

### 3.1 Cómo se ordena: por preguntas (2026-10-17, cambio `repaso-del-panel`)

Quien abre el Resumen cada mañana viene a saber, por este orden, si hay algo que atender, si Mabel responde y si se está usando. Hasta el 2026-10-17 eran siete tarjetas del mismo peso —«Eventos sin revisar» y «Reportes sin atender», el trabajo del día, en la tercera y cuarta posición, al mismo tamaño que «Usuarios registrados»— y las gráficas en el orden en que se programaron (P11, decisión 48 del PO). Ahora son cuatro secciones, cada una con su `h2` y una frase que dice para qué sirve:

| Sección | Qué lleva | Por qué ahí |
|---|---|---|
| **Lo que pide atención** | «Eventos sin revisar» y «Reportes sin atender» en `TarjetaDeAtencion`, y «Últimos eventos de seguridad» a su lado | Es el trabajo. Las dos cifras grandes, con un enlace de verdad a donde se atienden |
| **Cómo responde Mabel** | Una tarjeta con la cifra del tiempo de respuesta en su cabecera y la gráfica por día debajo | La segunda pregunta: si el servicio va bien |
| **Cómo se usa** | Usuarios registrados, sesiones de hoy y satisfacción, y la gráfica de sesiones por día. La usabilidad (SUS) salió el 2026-10-18 con la carga del estudio (decisión 63, §8.bis) | Contexto, para el día a día y para el jurado |
| **Señales de riesgo** | Las detecciones de los últimos 14 días y el reparto por tipo de los últimos 30 | La tendencia; lo que hay que atender ya está arriba |

Las cifras son las mismas y el panel no pide nada nuevo al servidor. Arriba, en la cabecera común (`CabeceraDePagina`), la línea de estado: el motor y si está despierto (`LlmStatusChip`), «Actualizado hh:mm:ss» y «Actualizar». Se parte en varias líneas antes que solaparse: en el móvil el estado del modelo tapaba «Actualizado» (DEF-09). La descripción ya no promete «tiempo real»: dice que las cifras se actualizan solas cada 30 segundos.

### 3.2 Lo que pide atención

| Tarjeta | Qué significa | Fuente | Cómo se pinta |
|---|---|---|---|
| **Eventos sin revisar** | Señales de riesgo que nadie ha marcado como revisadas, **ocurrieran cuando ocurrieran**. Es la misma cifra que la píldora roja del menú lateral. Debajo, cuántos ocurrieron **hoy** (`safety_events_today`, por día de Bogotá). Hasta el 2026-10-13 eran los de las últimas 24 horas, y esa ventana era un reloj: cada evento salía de ella justo un día después de ocurrir, y la cifra decía al bajar a qué hora había sido cada evento de ayer (§4, «Dos vistas del mismo evento») | `safety_events_active` = `COUNT(safety_events WHERE status='active')` | Con pendientes, fondo `--mabel-50`, filete `--mabel-600` y la cifra en rojo 700; con cero, «Nada pendiente» en verde. Sin dato, «El servidor no envió esta cifra», nunca un cero. Enlace «Abrir la cola de eventos» |
| **Reportes sin atender** | Respuestas de Mabel que un estudiante marcó como problemáticas y que nadie ha revisado | `COUNT(message_reports WHERE status='open')` | Igual. Enlace «Abrir los reportes» |

El enlace es un `<Link>` —navega, así que se anuncia como enlace y se puede abrir en otra pestaña— y su `::after` cubre la tarjeta: se pulsa en cualquier punto sin anidar controles (`panel.css`, `.tarjeta-de-atencion`). Hasta el 2026-10-17 la tarjeta era un `MetricCard` con el título como botón.

**Por qué «Eventos sin revisar» y no «Safety events 24h»** (fase 4): la tarjeta mostraba los eventos de las últimas 24 h mientras la píldora del menú mostraba los pendientes — dos cifras distintas para lo que se lee como la misma cosa. La accionable es la pendiente: un evento del martes sin revisar es **más** urgente, no menos.

**Últimos eventos de seguridad** (2026-10-13, cambio `eventos-sueltos`): los cinco últimos eventos, uno por fila, con su día (`created_on`, sin hora), su tipo, su severidad («4 · Alta», `DistintivoDeSeveridad conEtiqueta`) y su estado (el vocabulario de `constants/estadosDeEventos.ts`, en `Chip`). Desde el 2026-10-17 es un `DataTable` con un ancho mínimo de 420 px: en el móvil cada evento es una tarjeta con el tipo de título y los otros tres datos en una línea, en vez de una tabla que escondía el estado a la derecha. Pulsar un evento lleva a la cola; con el teclado, «Ver todos».

### 3.3 Las gráficas

Cuatro, repartidas por las secciones de §3.1. Había una quinta hasta el 2026-10-17: **«Cómo se sienten»** salió del Resumen con el resto del check-in (cambio `alcances-del-admin`, decisión 35 del PO; §6.3). Con un grupo de una persona era el ánimo de esa persona.

| Gráfica | Qué significa | Datos | Wrapper |
|---|---|---|---|
| **Tiempo de respuesta por día** (30d) — antes «Latencia por día» | La línea roja marca el objetivo de 20 s, y el eje llega siempre hasta ella (`ejeDeLatencia`, el mismo cálculo que Métricas → Rendimiento, desde el 2026-10-18): calculado solo con los datos, con una media de 12 s acababa en 15 s y Recharts no la pintaba, justo cuando el objetivo se cumplía (hallazgo 2 de la revisión; `e2e/panel-estados.spec.ts`, D1P-M47). Su etiqueta «20 s» va dentro del dibujo, encima de la línea: a su derecha, el margen la cortaba en «20» (D1P-M47c); superarla varios días seguidos indica degradación. En la cabecera de la tarjeta, la media de 30 días con su punto de color (verde ≤ 20 s, ámbar ≤ 30, rojo encima), con dos decimales por debajo de un segundo y uno encima | `AVG(latency_ms)` por día, sin el saludo | `MetricLineWithReference`, con las marcas de `ejeDeSegundos` |
| **Sesiones por día** (30d) | Tendencia de uso | `sessions_per_day_30d` | `LineChartWrapper` rojo |
| **Señales de riesgo detectadas** (14d) — antes «Activaciones de guardrails» | Conteo diario de `risk_detected`. Muchas seguidas pueden ser una época de más tensión, o una lista de palabras vigiladas demasiado amplia (se ajusta en Configuración) | `COUNT(safety_events WHERE event_type='risk_detected')` por día | `BarChartWrapper` naranja |
| **Eventos de seguridad por tipo** (30d, donut) | Reparto por tipo, con el total en el centro. Cada señal de riesgo suele dejar también unas «Líneas de ayuda»: es estructural, no una pareja estadística | `safety_events_by_type_30d` | `DonutChartWrapper`, con un color fijo por tipo: la señal de riesgo en el rojo de marca, las líneas de ayuda en tinta, el reporte en ámbar. Antes el color seguía el orden de los datos |

**Los ejes** (DEF-10, 2026-10-17): el del tiempo de respuesta marcaba «1 s, 1 s, 0 s, 0 s», medio segundo redondeado a entero. `utils/ejesDeGraficas.ts` elige el paso para que el formato no repita marcas: décimas por debajo de dos segundos, segundos enteros encima. Las series que cuentan no marcan decimales, y los miles llevan separador. Lo prueba `utils/__pruebas__/ejes-de-graficas.test.ts`.

**La leyenda** (2026-10-17): Recharts pinta el texto de cada entrada del color de su serie, y el ámbar de «Reporte» quedaba a 3,2:1 sobre blanco (el verde, a 3,8:1). Desde el 2026-10-17 el texto va en `--ink-700` y el color se queda en el punto (`panel.css`, `.recharts-legend-item-text`), en todas las gráficas del panel. axe, en Chromium, sin violaciones en el Resumen a 320, 390, 768 y 1440 px.

**Claves de las series (contrato backend → frontend):** `sessions_per_day_30d` viaja como `{date, count}` y `latency_per_day_30d` como `{date, avg_ms}`. El frontend debe leer esas claves exactas; no existe un `value` genérico. Desde el 2026-11-03 (`contratos-en-las-fronteras`) lo exige el compilador: `Dashboard.tsx` tipa su respuesta con `ResumenDelPanel` del contrato (`api/tipos.ts`), y una clave que el servidor renombre o quite rompe `tsc`. Con ello salieron las tres formas que la pantalla aceptaba y el servidor no emite: las cifras anidadas en `kpis`, las series sin sufijo (`sessions_per_day`, `latency_per_day`) y el tipo del evento como `type`.

**Estados vacíos**: cada gráfica explica su propia ausencia con `PanelVacio` y un título («Todavía no hay conversaciones · Nadie ha abierto una conversación con Mabel en los últimos 30 días»). Hasta el 2026-10-17 lo hacía un `EmptyChart` local, una de las cuatro formas de hueco del panel (⑬).

### 3.4 Comportamientos clave

- **Refresco** (PER2-05, 2026-11-02): cada 30 s el Resumen vuelve a pedir `/admin/dashboard` sin encender el indicador de carga. La barra lateral pide el mismo endpoint cada 60 s para sus contadores (`useAdminStore.fetchOnce`, desde `AdminLayout`). **Las dos cosas solo corren con la pestaña a la vista**, con el gancho compartido `useSondeoVisible`: con el panel en una pestaña de fondo o la ventana minimizada no sale ninguna petición (antes, tres por minuto con el Resumen abierto, de unas 16 consultas agregadas cada una), y al volver se refresca en el acto y se reanuda el intervalo. La carga con la que cada pantalla se abre no cambia, tampoco si se abre oculta. El sondeo es solo el de las cifras: no pregunta por el modelo, ni cada tic ni al volver a la pestaña (la regla del punto siguiente). Pruebas: `hooks/__pruebas__/sondeo-visible.test.tsx` y `pages/admin/__pruebas__/resumen-con-la-pestana-oculta.test.tsx`.
- **El modelo**: se comprueba al entrar, al pulsar «Actualizar» y al pulsar «Reintentar cargar el resumen», nunca con un temporizador mientras esté despierto o caído (PER3-03); mientras despierta, cada 30 s y ocho veces como mucho (`resumen-no-despierta-al-modelo.test.tsx`).
- **Un error de carga** se avisa con `BannerDeError`, cuyo botón se llama «Reintentar cargar el resumen».
- Pruebas: `pages/admin/__pruebas__/resumen-por-preguntas.test.tsx` (el orden de las secciones, los enlaces, el «Nada pendiente», la cifra que no llegó y el punto de color), y las de `eventos-sueltos`, `cola-sin-llaves`, `estados-de-eventos-en-el-panel` y `checkin-fuera-del-panel`, que siguen en verde; y `resumen-y-metricas-con-el-contrato.test.tsx`, que pinta el Resumen y las cuatro pestañas de Métricas con la forma exacta que emite el servidor (pasa igual contra el código de antes de tipar: caracteriza, no cambia nada).

### 3.5 Historial de fixes

| Fecha | Issue | Fix |
|---|---|---|
| 2026-10-17 | Siete tarjetas del mismo peso, con el trabajo del día en la tercera y la cuarta posición (P11); la insignia de la semana y el estado del modelo se solapaban en el móvil (DEF-09); el eje del tiempo de respuesta repetía marcas (DEF-10); la tabla de últimos eventos escondía el estado en el móvil | El Resumen por preguntas (§3.1): `TarjetaDeAtencion` para lo que pide atención, los últimos eventos en `DataTable` (tarjetas en el móvil), la cifra del tiempo de respuesta en la cabecera de su gráfica, `PanelVacio` con título y `BannerDeError`; ejes de `ejesDeGraficas.ts` (cambio `repaso-del-panel`) |
| 2026-09-26 | Con `cohort`, la API del Resumen entregaba las cifras de seguridad de ese grupo, y con un grupo de una persona decían qué eventos tuvo (R2-1). El widget de últimas conversaciones decía «En revisión» donde la cola decía «Revisado» (CON2-01a). | Con grupo, las cinco cifras de seguridad no se calculan y llegan nulas con `safety_hidden_for_cohort`. El widget usa `constants/estadosDeEventos.ts`, sin los estados de Reportes. |
| 2026-09-14 | La tarjeta de eventos mostraba las últimas 24 h mientras la píldora del menú mostraba los pendientes: dos cifras distintas para lo que se lee como lo mismo. Además los rótulos en español se truncaban en la rejilla de 7 columnas («EVENTOS SIN R…», «U») y las gráficas sin datos dibujaban barras de altura cero, que se leen como una medición. | Fase 4: la tarjeta pasa a `safety_events_active` (ya venía en la respuesta, el frontend no lo leía) y las 24 h bajan al hint; rejilla a 4 columnas y `MetricCard` sin `truncate`; `EmptyChart` por gráfica con su causa concreta; distribución de ánimo devuelve `[]` si todo suma cero. |
| 2026-09-13 | "Sesiones por día" y "Latencia por día" llevaban tiempo vacías **en silencio**: el frontend leía `p.value` y el backend nunca devuelve esa clave (`count` y `avg_ms`). Recharts dibujaba ejes, rejilla y línea de umbral sin ninguna serie, así que se leía como "no hubo actividad" en vez de como un fallo. | `Dashboard.tsx` lee `count` / `avg_ms` y tipa las series con la forma real (`SessionsSeriesPoint`, `LatencySeriesPoint`). Además `LineChartWrapper` y `BarChartWrapper` usan `hasPlottableValues(data, keys)` (`components/admin/charts/chartData.ts`): si hay filas pero ninguna trae un valor numérico bajo las claves pedidas, muestran el mismo estado vacío "Sin datos suficientes" en lugar de un gráfico mudo. Cualquier futuro cambio de nombre en el backend se ve. |

---

## 4. Sección: Safety events

Ruta: `/admin/safety-events`
Endpoints: `GET /api/v1/admin/safety-events`, `GET .../pending-count`, `PATCH .../{event_id}`, `GET .../export.csv`
Acceso: administrador **y** revisor clínico, salvo el CSV (solo administrador). Ver §4.bis.
Vista: para revisión clínica, agrupada por conversación por defecto (conmutador «Por sesión | Lista de eventos»); para el administrador, solo la lista, sin conmutador (2026-10-13, cambio `eventos-sueltos`: no recibe la conversación de ningún evento). El conmutador se decide por el rol, no por los datos, para que no parpadee en la primera carga.

**Cómo se lee la cola (2026-10-17, cambio `repaso-del-panel`, P09).** La persona de Bienestar la abre cada día en su teléfono y viene a saber cuántos eventos quedan, abrir el más urgente, ver quién es y marcarlo. Hasta ese día la página no decía cuántos quedaban, y los filtros y la escala ocupaban la primera pantalla entera antes del primer evento.
- **Arriba, cuántos quedan**: «295 sin revisar · Lo pendiente y lo más grave, primero.». Es el número del menú lateral (`useAdminStore.activeSafetyEvents`): al administrador le llega en el Resumen (`safety_events_active`) y al revisor de `pending-count`, así que no se pide nada nuevo. Con cero dice «Nada sin revisar»; mientras el número no ha llegado no dice ninguno, porque un cero que nadie ha medido sería la frase más peligrosa del panel; y si el último sondeo falló dice «No se pudo comprobar cuántos quedan sin revisar», en ámbar (2026-10-18, hallazgo 3: con un cero ya medido y un sondeo fallido después, seguía diciendo «Nada sin revisar» en verde). La lista, como Reportes, no pinta la barra de páginas tras un fallo: bajo el aviso rojo decía «Mostrando 0 – 0 de 0 eventos» (hallazgo 1, `paginacion-tras-un-fallo.test.tsx`). Al marcar un evento, el contador y la píldora del menú se vuelven a pedir en el momento, sin esperar al sondeo del minuto.
- **Los filtros y la escala de severidad, plegados** bajo 768 px («Filtros · ninguno aplicado», `FilterBar`); la escala va dentro de la caja de filtros, y en una pantalla estrecha su resumen no enseña las cinco insignias.
- **El conmutador** es `Pestanas`: flechas, Inicio y Fin, y solo la pestaña activa en el orden del tabulador.
- **La cabecera de cada conversación**, en tres líneas: el nombre (o la sesión); la sesión y el último evento, con la fecha sin partir; los recuentos. El estado baja debajo de los textos en el móvil. Antes todo iba en una columna estrecha y la fecha se partía en tres líneas.
- **La línea de tiempo** pone la fecha encima del evento bajo 640 px, y lo que anotó el sistema va en palabras, una línea por dato que se parte; antes era una sola línea con su propio desplazamiento lateral.
- **La vista por conversaciones tiene páginas**, de 100 eventos cada una (el tamaño no se elige: agrupar necesita los 100). Con 249 eventos, 149 no se alcanzaban desde ella. Si los eventos de una conversación caen en dos páginas, aparece en las dos con los suyos, y la nota de debajo lo dice.
- **La lista** se pinta como tarjetas cuando su contenedor mide menos de 640 px (`DataTable`, `anchoMinimoDeTabla`).
- **El detalle de un evento**, en el orden de lo que se viene a hacer: la identidad (solo revisión clínica), qué anotó el sistema en palabras, el cambio de estado, el historial, los datos del evento y, plegado, el registro técnico literal. Hasta el 2026-10-17 abría con los códigos y un bloque de JSON sobre un verde azulado (`#0F303A`) que no era del sistema de diseño; ahora el registro va sobre `--ink-900`, en una región que se alcanza con el tabulador.
- Pruebas: `pages/admin/__pruebas__/cola-de-eventos-en-el-movil.test.tsx` (mutaciones D1P-M26, M26b y M27) y `severidad-en-el-panel.test.tsx`; axe en Chromium sin violaciones ni desplazamiento lateral a 320, 390, 768 y 1440 px, con una conversación desplegada, la lista con un evento abierto y el registro técnico desplegado.

**Orden de la cola (D-29, 2026-09-14)**: estado pendiente (`active` → `reviewed` → `resolved`) → severidad descendente con los nulos al final → `created_at DESC` → `id DESC`. Para el administrador, desde el 2026-10-13, el tercer criterio es el día y no la hora (ver «Dos vistas», abajo). Antes era solo `created_at DESC`, que es un registro cronológico y no una cola de atención: una severidad 5 sin revisar de ayer quedaba **debajo** de una severidad 1 ya resuelta de hoy, justo al revés de lo que necesita quien hace triaje clínico. El `id` final no es decorativo — da orden **total**, y sin él dos eventos del mismo mensaje (que comparten estado, severidad y timestamp al microsegundo) pueden salir dos veces o no salir nunca al paginar.

**Dos vistas del mismo evento (2026-10-13, cambio `eventos-sin-llaves`)**. Hasta ese día la única diferencia entre lo que recibía el administrador y lo que recibía el revisor clínico era el bloque `student`. Lo demás salía igual para los dos, y lo que salía igual eran llaves: con ellas el administrador unía un evento con lo que ya ve con nombre en otras pantallas, sin dejar ninguna fila `view_student_identity` (R3-1, R3-2 y R3-3 de la auditoría del 2026-09-27). Ahora `services/admin/safety_events_service.py` construye dos vistas, y la del administrador se arma campo por campo en vez de quitarle cosas a la clínica.

| | Revisión clínica | Administración | Por qué |
|---|---|---|---|
| Cuándo ocurrió | `created_at`, con su hora, y `created_on` | Solo `created_on`, el día en Bogotá; `created_at` en `null` | La hora exacta se cruzaba con las horas de sesión de cada estudiante con nombre (CSV de Uso, última sesión en Usuarios) |
| El orden dentro de un día | Por hora | Por `id`, que es un UUID al azar | Aun sin ver la hora, el orden decía cuál fue antes |
| `payload` | Como siempre: todo menos el contenido y las notas | Una lista de permitidos: `severity`, `keywords`, `filter`, `lineas_nombradas`, `trigger` y `lines_shown` | Era una lista de prohibidos, y `report_id` salía porque nadie lo prohibió al añadirlo. `lineas_nombradas` (2026-10-17) es de la segunda capa: números de la lista, iguales para todo el mundo |
| La conversación | El prefijo de la conversación de cada evento | Ninguna, para ningún evento (`session_id_truncated` en `null`); y los eventos de un reporte, sin `report_id` | Reportes le enseña al administrador quién reportó: con el código, o con la conversación, llegaba desde ahí a los demás eventos de esa persona. Y la conversación de cualquier evento se vacía cuando el estudiante la borra (`ON DELETE SET NULL`): comparando dos lecturas, con la bitácora delante, se sabía de quién era (decisión 32 del PO, cambio `eventos-sueltos`) |
| Las notas de revisión | El texto, o, si se retiró, cuándo (`note_purged_at`) | Que hay una nota, de qué estado, de qué rol y cuándo. `note` en `null` y `note_hidden: true`, y sin `note_purged_at` | Quien atiende a una persona la nombra al anotar. Las que escribió otro administrador sí se entregan (con su texto, o con su fecha de retirada); una antigua sin rol se trata como clínica. La retirada de una nota clínica no se le dice: ocurre también al borrar la cuenta, y diría de quién era el evento (SEG-09b) |
| Identidad | El bloque `student` | `null` | D-29 |

- **La segunda capa de la detección (2026-10-17, cambio `deteccion-en-dos-capas`).** Una `Señal de riesgo` puede venir ahora de tres sitios, y lo dice su «Momento» (`payload.filter`): «en el mensaje del estudiante» (`pre`, una clave), «en la respuesta de Mabel» (`post`, una clave) o «en la respuesta de Mabel, que derivó a una línea de crisis» (`derivacion`): ninguna clave casó, pero Mabel nombró una línea de crisis. Solo eso cuenta (decisión 52 del PO): que pregunte si la persona está a salvo, si está sola o si piensa quitarse la vida, sin nombrar una línea, no deja evento. Lleva gravedad 5 (decisión 54) y las «Líneas que nombró Mabel», y ni una palabra del estudiante ni de Mabel. Una pregunta informativa sobre las líneas no lo deja, pero la excepción es estrecha: ante la duda, deja evento (revisión de lo integrado, 2026-10-17). Un turno sigue dejando un solo evento. Y una conversación deja uno por línea (decisión 83, 2026-11-02): que Mabel vuelva a nombrar la misma línea no deja otro ni abre otra vez el panel del estudiante, y una línea nueva deja el suyo con solo esa. Lo que reconoce y por qué: `docs/MEDICION_DOS_CAPAS_2026-10-17.md`. La guía del revisor tendrá que contarlo (bloque G del plan de cierre).
- **La hora tampoco se deduce de cómo responde el panel.** El filtro «Desde / Hasta» de la cola corta el día en Bogotá, como la fecha que se ve; hasta el 2026-10-13 lo cortaba en UTC, y un evento de las 21:00 salía al pedir el día siguiente y no el suyo (al revisor le pasaba igual, con la hora a la vista). Y el Resumen cuenta los eventos de hoy, no los de las últimas 24 horas (§3.2).
- **Ninguna salida cuenta personas con eventos.** Ni la pestaña Seguridad, ni el Resumen, ni un CSV. Con un rango de fechas libre, restar una cifra así entre rangos dice qué eventos son de la misma persona: si el día 3 hay una, el día 9 hay una, y entre el 3 y el 9 hay una sola, es la misma. La primera versión de este cambio la añadía y se retiró antes de salir. Si la tesis la necesita, se saca una vez, al cierre del estudio.
- El `PATCH` responde con la vista de quien lo hace. El panel fusiona esa respuesta sobre la fila que tenía: con la vista clínica, marcar un evento le habría dado al administrador la hora y las notas.
- Todo reporte crea su evento `user_report`, no solo los graves (`report_service.py`). El nombre del tipo vive en `models/safety_event.py::TIPO_DE_REPORTE`, y lo usan quien lo escribe y quienes lo tratan distinto.
- En el panel: la columna se llama «Fecha» cuando no llegan horas; un evento sin conversación es su propia tarjeta («Sin conversación asociada»), no todos juntos; y una nota sin texto dice «Hay una nota de revisión clínica. Su texto no se muestra a la administración», no «sin dejar nota». Hasta el 2026-10-17 decía «Su texto solo lo ve quien atiende el caso», que dejó de ser cierto cuando el texto empezó a retirarse (SEG-09b): el administrador no sabe si una nota clínica conserva su texto, así que la frase tiene que valer en los dos casos.
- **Lo que queda**, y hay que saberlo:
  - Un evento con su día y su gravedad, frente a las sesiones con hora de cada estudiante. La auditoría estimó que quitar la hora deja atribuible entre el 10 y el 35 % de las personas con eventos; sin el seudónimo de persona en los CSV (abajo) baja, sin medir. Las horas de sesión, la última sesión y la bitácora no se tocan: decisión del PO del 2026-10-13.
  - **Quien mira en vivo ve llegar el evento.** El contador de pendientes del menú sube dentro del minuto en que ocurre, y la cola lo muestra al recargar. Con el panel abierto, o con un programa que pregunte cada minuto, la hora de los eventos nuevos se sabe sin que ningún campo la lleve. Lo que este cambio cierra es saberla *después*. Cerrarlo pedía que el administrador viera los eventos al día siguiente, y con eso no podría comprobar que la detección funciona: **aceptado por el PO** (decisión 34, 2026-10-13).
  - **La hora de una revisión acota la del evento.** Cada nota lleva cuándo se escribió y la bitácora, cuándo se revisó cada evento: si el revisor lo atiende el mismo día, el administrador sabe que ocurrió antes de esa hora.
  - ~~Borrar una conversación deja sus eventos sin conversación, y eso se ve.~~ **Cerrado el 2026-10-13** (`eventos-sueltos`, decisión 32): el administrador no recibe la conversación de ningún evento, así que borrarla no cambia nada de lo que ve. Lo vigila una prueba de la propiedad: cada salida del administrador entrega lo mismo antes y después de poner `session_id` y `user_id` en nulo (`backend/tests/test_eventos_sueltos.py::TestBorrarNoCambiaNada`).
  - ~~Las cifras de investigación de Seguridad cambian cuando alguien entra o sale del estudio.~~ **Cerrado el 2026-10-13** (`eventos-sueltos`, decisión 33): la pestaña Seguridad y su CSV cuentan todos los eventos (§6.5). Una prueba compara las consultas con dos conjuntos de investigación distintos: tienen que ser idénticas.
- Pruebas: `backend/tests/test_eventos_sin_llaves.py` (con el ataque entero en `TestLaReproduccion`), `backend/tests/postgres/test_eventos_sin_llaves_en_postgres.py` (el orden, que decide la base), `frontend/src/pages/admin/__pruebas__/cola-sin-llaves.test.tsx` y dos casos de `frontend/e2e/panel-estados.spec.ts`.

**El CSV de la cola** (`export.csv`, solo administrador) lleva `id`, `event_type`, `severity`, `status` y `created_on`, y ningún seudónimo. Desde el 2026-10-17 (E-4, cambio `rendimiento`) lee todas las filas con una sola consulta, con el orden de la cola de triaje sin la hora, y sale idéntico byte a byte (57 s con 50 000 filas pasaron a 0,8 s). Desde el 2026-10-13 no lleva `user_id_hash` ni la hora (`eventos-sin-llaves`): el seudónimo de persona era fijo, el mismo valor en todos los eventos de alguien, y con él se juntaban antes de atribuirlos. Ni `session_id_hash` (`eventos-sueltos`): la conversación se vacía cuando el estudiante la borra.

**Historial de revisiones (D-29)**: el panel lo pintaba desde hacía meses y **nunca mostró nada**. El backend no enviaba el campo y, encima, el frontend leía la clave `notes` mientras el repositorio escribe `note`; el trabajo del revisor solo era visible como JSON crudo dentro del payload. Ahora viaja estructurado en `notes_history` y cada entrada nueva guarda quién la escribió (`by_role`, `by_id`). `payload` ya **no** incluye `admin_notes`, para no pintar lo mismo dos veces.

**Escala de severidad a la vista (fase 4, 2026-09-14)**: la rúbrica 1-5 solo se explicaba en el `title` de cada insignia, así que había que pasar el ratón fila por fila para saber qué significa un «4» — inservible en tableta. Ahora hay un `<details>` («Escala de severidad») dentro de la caja de filtros (desde el 2026-10-17; antes, en la fila del conmutador de vista): en una pantalla ancha el `summary` muestra ya las cinco insignias con su palabra, y al desplegarlo aparece la definición operativa de cada nivel más la advertencia de que **el nivel lo calcula el sistema a partir de palabras, no es un diagnóstico**, y de que los eventos que no analizan contenido no tienen nivel.

**Un solo vocabulario de estados (CON2-01a, 2026-09-26)**: «Sin revisar / Revisado / Resuelto», el mismo en la cola, su filtro, la línea de tiempo y el Resumen, declarado una sola vez en `frontend/src/constants/estadosDeEventos.ts`. La cola decía «Activo» para `active`, que se confundía con «cuenta activa». Reportes conserva su vocabulario propio: allí `triaged` sí es «En revisión».

**Tope de las notas de revisión (SEG-09a, 2026-09-26)**: 2 000 caracteres, en el schema (`SafetyEventStatusUpdate.notes`, 422 por encima) y en el campo (`maxLength`). Las notas se acumulan en `safety_events.payload.admin_notes` y no tenían tope. Reportes tiene el mismo (§5.4).

**Retención de las notas de revisión (SEG-09b, 2026-10-17)**. El texto de cada nota se borra a los **180 días** de escribirse (decisión 18 del PO), en sus dos copias: la entrada de `admin_notes` y la fila `review_safety_event` de la bitácora. Lo hace el cron L2 cada noche. Al borrar la cuenta del estudiante, por cualquiera de los dos caminos, se borran en el acto las de **revisión clínica**; las que escribió un administrador esperan a su plazo, porque si su texto desapareciera con la cuenta, el administrador sabría de quién era el evento. Se conservan la fecha, el estado, el rol y el autor, y una marca con la fecha de la retirada. Detalle en `docs/DATA_RETENTION_POLICY.md` §10.
- **En el historial de la ficha**, una nota retirada dice «Nota retirada el 29/08/2026, a los 180 días de escribirse» o, si se retiró antes, «…, al eliminarse la cuenta del estudiante»: lo deduce de la fecha de la nota y la de la retirada. Ya no dice «Se cambió el estado sin dejar nota», que sería falso. El revisor lo ve en sus notas y en las de otros; el administrador, solo en las suyas.
- **Bajo el campo de notas**, un aviso que dice quién lee la nota y cuánto dura su texto, distinto según quién escribe, porque la verdad es distinta. A revisión clínica: «Solo revisión clínica lee esta nota. Su texto se borra a los 180 días.» Al administrador: «Esta nota la leen la administración y revisión clínica. Su texto se borra a los 180 días.» Va como descripción accesible del campo (`aria-describedby`). El número sale de `constants/notasDeRevision.ts`, que una prueba compara con la constante del cron.
- Pruebas: `backend/tests/postgres/test_retencion_de_notas.py`, `backend/tests/test_notas_al_eliminar_la_cuenta.py` y, en el cliente, `estados-de-eventos-en-el-panel.test.tsx` y `constants/__pruebas__/plazo-de-las-notas.test.ts`.

**Etiquetas de tipo de evento (fase 4)**: `event_type` se mostraba en crudo y en `font-mono` en la ficha del evento. Ahora pasa por `formatEventType` (`constants/eventTypes.ts`) y el desplegable del filtro se construye desde ese mismo mapa, así que no puede ofrecer un tipo que el sistema nunca escribe.

Notas conocidas:
- Severidad 5 visual: solid `danger-700` + bold + icono ⚠.
- `redirect_shown` no carga severidad (renderiza como `—`).
- Payload con `message_id` redactado en frontend (`REDACTED_KEYS`).
- La severidad se extrae de `payload->>'severity'` con un CAST defendido por regex: el payload es JSONB libre y, al llevar la severidad al `ORDER BY`, una sola fila con basura reventaría la consulta entera. Desde el 2026-10-13 el patrón es `^[0-9]{1,9}$` y no `^\d+$`: once cifras pasaban el filtro y reventaban el CAST con «integer out of range», y `\d` depende en PostgreSQL de la configuración regional. Y el servicio la lee igual, con el mismo patrón (`extract_severity`), en la cola, su CSV, el Resumen y el CSV de Métricas → Seguridad; antes, cada salida tenía su propia lectura y la misma fila podía ordenarse por una gravedad y pintarse con otra. Un `payload` que no es un objeto no tumba ninguna salida, tampoco el `PATCH` con nota.

---

## 4.bis Rol de revisión clínica (`clinical_reviewer`)

> Nuevo el 2026-09-14 — fase 3 de la reforma del panel (D-29). Validado en el navegador.

**Por qué existe.** El módulo de crisis detectaba ideación suicida y no permitía llegar al estudiante: no había `user_id`, ni correo, ni enlace, y el CSV solo emite un hash irreversible. Un psicólogo veía «ideación suicida, severidad 5», podía marcarla como revisada y escribir una nota, y no podía saber quién era, contactarlo ni derivarlo. Mientras tanto el módulo de **Reportes**, mucho menos crítico, sí enlazaba al suyo.

**La decisión del PO (2026-09-13)** fue no abrir esa identidad al administrador técnico, sino crear un rol aparte que la vea y quede registrado cada vez que la mira. Es un tercer valor de `users.role` (migración 014) y no una bandera sobre `admin`, precisamente para que el privilegio de ver identidades **no venga de regalo** con el acceso operativo.

### Qué ve

| Puede | Detalle |
|---|---|
| `/admin/safety-events` | La cola completa, con el bloque de identidad del estudiante: nombre, **correo sin enmascarar** y cohorte |
| `PATCH` de un evento | Marcar `reviewed` / `resolved` y escribir notas; la nota queda firmada con su rol |
| Ficha del estudiante | `StudentFilePanel`, de **solo lectura**: identidad, cohorte, estado de la cuenta y actividad (`GET /admin/users/{id}`) |
| Contador de pendientes | `GET /admin/safety-events/pending-count` — la señal, con el panel abierto, de que hay trabajo esperando |
| Resumen diario por correo | Cuántos eventos hay sin revisar, a las 7:00 de Bogotá y solo los días con pendientes (ver «El resumen diario por correo», abajo) |

Su casa al iniciar sesión **es la cola de crisis** (`/admin/safety-events`), no un panel de resumen: no hay nada que resumirle antes de atender.

### Qué NO ve

Dashboard, Métricas, Reportes, Usuarios, Configuración y Logs le responden **`/403`** en el router y **403** en el backend. Tampoco puede:

- **Exportar el CSV de eventos** (`export.csv` sigue siendo solo de administrador, a propósito). El CSV es el artefacto anonimizado para la tesis; a quien atiende a un estudiante un hash no le sirve, y la alternativa —un CSV con identidades reales— es justo el archivo que no quieres que salga del sistema: una vez descargado no hay control de acceso, ni bitácora, ni retención. La identidad se consulta en la ficha del evento, que sí deja rastro.
- **Ejecutar acciones sobre cuentas**: deshabilitar, reactivar, eliminar, asignar cohorte. `StudentFilePanel` no comparte código con `UserDetailDrawer` por eso mismo — fundirlos reabriría la puerta a que un rol ejecute lo que no le toca.
- **Concederse el rol a sí mismo ni a nadie**: `PATCH /admin/users/{id}/role` es solo de administrador.

El administrador técnico, por su parte, **NO ve la identidad**: `student` le llega en `null` y `email` en `null` en toda respuesta. Un `null` ahí no es un fallo de carga. Desde el 2026-10-13 tampoco recibe la hora de un evento, el texto de las notas de revisión ni nada que una un evento con un reporte (§4, «Dos vistas del mismo evento»).

### Qué queda auditado

| Acción | Quién la emite | Contenido |
|---|---|---|
| `view_student_identity` | revisor clínico | **Una fila por consulta**, no por evento: `{event_ids, student_ids (sin repetidos, ordenados), count, filters}`. Es un `GET` que escribe y commitea, y es lo que hace defendible exponer la identidad. **No se registra** si la consulta no reveló ninguna identidad — llenar la bitácora de ruido enterraría las lecturas reales. Al administrador le llega **sin `event_ids` ni `student_ids`** —`student_count` en su lugar— desde el 2026-09-22 (R-1, §10.4.bis): con ellos reconstruía quién está en la cola de crisis |
| `grant_clinical_reviewer` / `revoke_clinical_reviewer` | administrador | `{reason, previous_role}`. Motivo obligatorio (≥ 10 caracteres). Dos acciones y no una `change_role`, para que un filtro por acción responda «quién le dio a esta persona permiso para ver quién está en crisis» sin leer el `details` de cada fila. El alta desde el panel (2026-10-17) escribe `grant_clinical_reviewer` con `previous_role: null` y `new_account: true` |
| `view_student_identity` con `{"source": "user_detail"}` | revisor clínico | **Cada ficha de estudiante que abre** (`GET /admin/users/{id}`), desde el 2026-09-26 (SEG-10). Antes esa lectura se registraba como `view_user` aunque entregaba el correo sin enmascarar, y filtrar la bitácora por la acción que D-29 designa no la veía. `source` la distingue de la lectura de la cola. Al administrador le llega sin destino (§10.4.bis). **Las filas anteriores no se reetiquetaron** (los datos de producción son de prueba, decisión del PO): para esas fechas, las fichas que abrió el revisor son las `view_user` con `actor_role='clinical_reviewer'` sobre una cuenta de estudiante |
| `review_safety_event`, `view_user`, `user_login` | ambos | Desde D-29 llevan el **rol real** en `actor_role`; antes iba `"admin"` escrito a mano, así que una revisión de bienestar quedaba etiquetada como del administrador técnico. `view_user` es la ficha que abre el administrador, o la de una cuenta de personal que abra el revisor |

En `/admin/logs` el chip de `view_student_identity` es el único en rojo sólido (`danger-600`), y el filtro por rol incluye «Revisión clínica». Ese valor **tuvo que añadirse al `Literal` del filtro**: mientras no estuvo, la consulta que responde «quién consultó la identidad de qué estudiante» devolvía 422.

### Cómo se concede, y el alta de quien no tiene cuenta

A una cuenta que ya existe, el rol se le da desde el panel lateral de `/admin/users` con `ChangeRoleModal` → `PATCH /admin/users/{id}/role`. Solo admite `student` ↔ `clinical_reviewer` (nunca `admin`), exige motivo, y rechaza cambiar el rol propio, el de un administrador, el de una cuenta deshabilitada o un cambio que no cambia nada.

**El alta** (desde el 2026-10-17, decisión 36 del PO). A quien todavía no tiene cuenta se le da de alta con «Dar de alta a revisión clínica», en la cabecera de Usuarios (`CreateReviewerModal` → `POST /admin/users/clinical-reviewers`):
- el diálogo pide correo, nombre y motivo, y el correo puede ser de **cualquier dominio**;
- la cuenta nace con el rol y sin una contraseña que alguien conozca;
- a la persona le llega un enlace de 72 horas para elegir la suya; si caduca, sirve «¿Olvidaste tu contraseña?»;
- el panel dice si el correo salió y abre la ficha de la cuenta nueva.

Hasta ese día el registro solo admitía `INSTITUTIONAL_EMAIL_DOMAINS` (`academia.umb.edu.co`, D-24) y no había alta desde el panel. Si el correo de Bienestar era de otro dominio, había que abrir el registro a ese dominio, y con él a cualquiera que lo tuviera. Un correo que ya tiene cuenta responde 409: a esa cuenta se le da el rol desde su ficha.

**Cada cambio de rol le llega por correo a la persona afectada, y solo a ella** (decisión 17c del PO, 2026-10-17): conceder o retirar el rol, el alta y, fuera del panel, cuando el seed crea o asciende a un administrador. El aviso no lleva el motivo ni quién hizo el cambio, y sale después de guardarlo: si no sale, el cambio queda igual.

**El enlace del alta no sobrevive a su propósito.** Usar cualquier enlace para elegir contraseña da por usados los demás enlaces abiertos de la cuenta, y retirarle el rol clínico también. Si la cuenta se dio de alta con un correo equivocado, retirarle el rol corta el acceso de quien lo recibió. Dos altas del mismo correo a la vez dan el 409 de siempre.

**Retirar del todo a quien se dio de alta desde aquí**: quitarle el rol la deja como cuenta de estudiante, con un correo que puede no ser del dominio institucional, y podría pasar por el consentimiento como cualquier estudiante. Para cerrarla, después de quitarle el rol, deshabilitarla y eliminarla desde su ficha.

**Lo que no impide**: un administrador puede dar el rol a una cuenta que controle, y con el alta le basta un buzón de cualquier dominio. Queda registrado, con su motivo, y el aviso le llega a esa misma cuenta: nadie independiente se entera (riesgo aceptado por el PO en 17c, §3 del plan de cierre).

### Cuentas de personal frente a estudiantes

`ROLES_DEL_PERSONAL` (backend, `schemas/vocabularios.py`) y `STAFF_ROLES` / `isStaffRole` (frontend) cubren `admin` y `clinical_reviewer`: esas cuentas quedan fuera de deshabilitar, eliminar y asignación —individual o masiva— de cohorte, y no se pueden seleccionar en el listado. Los nombres del contrato público (`skipped_admin`, `CANNOT_DISABLE_ADMIN`, `CANNOT_DELETE_ADMIN`) se **conservaron a propósito** pese a cubrir ahora más roles: renombrarlos habría roto al cliente. Lo que cambió es el texto que ve la persona («una cuenta de personal»).

Además, el filtro de participantes de investigación pasó de `role != 'admin'` a `role == 'student'`: una cuenta de estudiante promovida a revisora conserva su consentimiento y se habría colado en los datos de la tesis.

**La ficha de una cuenta de personal no revela su identidad al revisor** (2026-09-26, tarea pendiente #46): la identidad que D-29 le reserva es la del estudiante detrás de un evento. `get_user_detail` revela el correo solo si quien pide es `clinical_reviewer` **y** la cuenta es de un estudiante. Antes, un revisor que pidiera a mano la ficha de un administrador recibía su correo sin enmascarar.

### El resumen diario por correo (2026-10-17, cambio `resumen-diario-al-revisor`)

**Qué recibe la persona de revisión clínica.** Un correo al día, a las 7:00 de Bogotá, **solo si hay eventos sin revisar**: «Hay 3 eventos de seguridad sin revisar en Mabel», con un botón que abre la bandeja. Con 0 pendientes no llega nada, ni siquiera «hoy no hay nada» (decisión 44 del PO, 2026-10-17). Lo recibe cada cuenta con el rol `clinical_reviewer` **activa** (no deshabilitada ni eliminada), de cualquier dominio de correo; no lo recibe el administrador, que ve el mismo número en el contador del menú.

**Qué NO lleva.** Nada del estudiante ni del evento: ni nombres, ni correos, ni mensajes ni notas, ni la gravedad o el tipo, ni el día o la hora de un evento, ni identificadores, ni cuántas personas distintas hay detrás. Es el recuento y un enlace. Quien necesite saber más abre la bandeja, donde cada consulta de identidad queda registrada (§4.bis, «Qué queda auditado»). Es el mismo principio que D-29 y las reformas de A2 y A3: la identidad detrás de un evento no sale del panel, y un correo se queda para siempre en un buzón.

**Cuenta lo mismo que el menú.** «Sin revisar» es `status = 'active'`, de cualquier tipo de evento —los que nacen de un reporte incluidos—, definido en un solo sitio (`SafetyEventRepository.count_sin_revisar`) que usan el contador del menú y el correo. El número del asunto es el del menú. **No** es el recuento del Resumen del panel (`/admin/dashboard`), que lleva sus propios filtros y es del administrador.

**Lo que la guía de la persona de revisión tiene que explicar** (la guía se escribe cuando exista el resumen, plan de cierre §4):
- que el correo **no es una alerta en tiempo real**: llega una vez al día y un evento puede esperar hasta un día (riesgo aceptado por el PO, §3 del plan; el panel SOS del estudiante se abre al instante). El propio correo lo dice;
- que **el panel es la fuente**: un día sin correo no garantiza que no haya eventos. El envío puede fallar —un buzón mal escrito, Resend caído, el servicio parado— y desde fuera se parece a un día sin pendientes (riesgo aceptado, plan §3, fila 44). Los pasos para comprobarlo, del lado de quien opera el servidor, están en `DEPLOY_RUNBOOK.md` §5.bis.5 y §6.3.bis;
- que el correo **no trae nombres ni textos** y por qué; para ver quién es, se abre la bandeja, y la consulta queda registrada;
- a qué hora lo prefiere recibir (pregunta 6 del §5.2 del plan): cambiarla son dos líneas, el `cronSchedule` y `HORA_DE_ENVIO`, que una prueba mantiene juntas.

**Operación** (lo hace quien administra el servidor, no el panel): un servicio cron propio de Railway, `cron-resumen`, con `railway.resumen-diario.toml` y tres variables. Hasta que el PO lo crea no sale ningún correo. Pasos, primer envío de prueba y qué significa cada línea del registro: `DEPLOY_RUNBOOK.md` §5.bis. Diseño y alternativas: `openspec/changes/archive/2026-11-02-resumen-diario-al-revisor/design.md`. **Nada en la bitácora**: no hay una acción de `audit_logs` para el envío; su rastro es una línea diaria en el registro del servicio.

### Lo que sigue fuera de alcance

**No hay aviso inmediato.** No existe correo ni SMS ante un evento crítico en el momento en que ocurre. El correo saliente existe desde el 2026-09-19 (Resend) para la recuperación de contraseña y los avisos de la cuenta, y desde el 2026-10-17 para el resumen diario de arriba, que es una señal por la mañana y no una alerta. Fuera de eso, la señal sigue siendo el contador del menú lateral, que **solo existe mientras alguien tiene el panel abierto**. Un evento crítico de madrugada espera hasta el siguiente resumen de las 7:00 —hasta casi un día, riesgo aceptado— o hasta que alguien entre.

---

## 5. Sección: Reportes

> Documentación parcial — el flujo de estados ya fue validado y ajustado el 2026-05-22.

Ruta: `/admin/reports`
Endpoints:
- `GET /api/v1/admin/reports` (lista paginada; `from`/`to` cortan el día en Bogotá desde el 2026-10-17, también en el CSV)
- `PATCH /api/v1/admin/reports/{report_id}` (transición de estado)
- `GET /api/v1/admin/reports/export.csv` (D-08; `reporter_id_hash` en su propio espacio de seudónimos desde el 2026-09-22, porque este listado devuelve el `reporter_id` real; desde el 2026-10-17 lee todas las filas con una sola consulta, sin `OFFSET` ni recuento por página: 10 s con 50 000 filas pasaron a 0,6 s, y el archivo sale idéntico byte a byte)

**Cómo se lee (2026-10-17, cambio `repaso-del-panel`).**
- **Las tres cifras** («Sin atender», «Revisados hoy», «Tiempo hasta la revisión») van en `FranjaDeCifras`: tarjetas desde 640 px y, en el móvil, una sola caja con una fila por cifra. Apiladas ocupaban 540 px antes de la primera fila. El tiempo se escribe con coma decimal («6,4 h»).
- **La severidad** es `DistintivoDeSeveridad origen="reporte"`, la misma de la cola y del Resumen: con `role="img"` y la palabra del nivel en su nombre, un 5 en rojo claro y sin aviso (la eligió el estudiante), y un reporte sin severidad dice «—» con su motivo, «Sin severidad: el estudiante no la indicó». La copia propia (`SeverityBadge`) pintaba un cuadro vacío con «Severidad null» como nombre (⑬-N1).
- **Los motivos** son `Chip color` (una categoría, no un estado): inventada en ámbar, dañino en rojo, privacidad en azul, poca empatía en el rojo de marca y otro en gris. Tenían su propia base de píldora.
- **La columna «Estudiante»** dice «Ver ficha», con el código al lado como dato secundario; el nombre accesible del enlace lleva el código («Ver ficha del estudiante 42584ee0»). Era un código hexadecimal que no decía que se podía pulsar ni adónde llevaba.
- **El detalle**, en el orden de lo que se viene a hacer: lo que escribió el estudiante, el cambio de estado, las notas, y al final los códigos. El motivo, la gravedad y la fecha no se repiten: están en la fila. La caja de las palabras del estudiante pintaba un borde negro: sus dos clases de Tailwind no existían en el tema.
- **La tabla** se pinta como tarjetas por debajo de 720 px de contenedor, con el motivo de título.
- Pruebas: `severidad-en-el-panel.test.tsx` (con Reportes, y la mutación D1P-M11) y `estados-de-eventos-en-el-panel.test.tsx`; axe en Chromium sin violaciones ni desplazamiento lateral a 320, 390, 768 y 1440 px con un reporte desplegado.

**«Hoy» es el día de Bogotá** (2026-10-18, hallazgo 4 de la revisión): «Revisados hoy» compara el día de Bogotá de cada revisión con el de ahora (`diaEnBogota`), el mismo que cortan los filtros del servidor; con el del navegador, en una máquina en UTC, a las 22:00 de Bogotá ya era mañana. Las fechas del panel se pintan en Bogotá (`ZONA_DEL_PANEL`, `utils/formatoDeFechas.ts`), esté donde esté el navegador. Pruebas: `hoy-en-bogota.test.tsx` y `formato-de-fechas.test.ts` (D1P-M49, M49b).

### 5.1 Máquina de estados (post-fix)

```
open ──→ triaged ──→ resolved
   │                  │
   └────→ dismissed ←─┘
```

- `open → triaged`: revisión inicial
- `open → dismissed`: descarte directo (spam, duplicados, falsos positivos)
- `triaged → resolved`: acción correctiva tomada
- `triaged → dismissed`: revisado pero no procede

Bloquea con HTTP 409 cualquier transición no contemplada (`INVALID_TRANSITION`).

### 5.2 Rúbrica de severidad 1-5 (unificada)

| Nivel | Etiqueta | Definición operativa |
|---|---|---|
| 1 | Leve | Señal aislada, no urgente. |
| 2 | Baja | Malestar acumulándose o incomodidad menor. |
| 3 | Media | Atención requerida. Múltiples indicadores de estrés. |
| 4 | Alta | Acción correctiva pronto. Saturación de señales. |
| 5 | Crítica | Intervención inmediata. Ideación de daño explícita. Activa SOS automáticamente. |

Fuente: `frontend/src/utils/severity.ts` (single source of truth).

### 5.3 Detalle expandido

Cada reporte muestra:
- **Contexto del reportante**: texto libre escrito por el estudiante al reportar (bloque rosado claro).
- **Historial de notas del admin**: una entrada por transición con estado + timestamp + nota. Parseado desde `message_reports.details` (formato `[ISO] status: notes`).
- **Botones de cambio de estado**: solo los válidos según la máquina actual.

### 5.4 Notas operativas

- **«Sin atender» sale del total del servidor (fix fase 4, 2026-09-14)**. Antes se calculaba contando los `status='open'` **dentro de una muestra de los 100 reportes más recientes**, así que con más de 100 reportes la tarjeta y la píldora del menú lateral se contradecían. Ahora `fetchIndicators` lanza dos consultas en paralelo: una con `status=open&page_size=1` solo para leer `total` (el servidor cuenta la tabla entera), y la de siempre con los 100 más recientes para las otras dos cifras, que el backend no agrega. Si hay más de 100 reportes, esas dos tarjetas («Revisados hoy» y «Tiempo hasta la revisión») **lo advierten en el hint visible** —«Aproximado: solo los 100 más recientes»— en vez de presentar un parcial como total; y si la consulta falla, el hint dice «No se pudo consultar» en lugar de dejar un guion que se lee como cero.
- **Escala de severidad junto al filtro (fase 4)**: las opciones del desplegable dicen `1 — leve … 5 — crítica` y un `InfoHint` aclara que **la elige el propio estudiante al reportar** — es su percepción, no una medición del sistema, y conviene contrastarla al revisar.
- **Motivos compartidos con el estudiante (fase 4)**: las etiquetas salen de `constants/reportReasons.ts`. Antes cada lado tenía la suya y habían divergido: el estudiante marcaba «Alucinación» y aquí se leía «Respuesta inventada». Ese es ahora el nombre en **ambos** lados; los valores guardados no cambian. Ver `docs/FRONTEND_COMPONENTS.md`.
- **Placeholder dinámico** del textarea según acción seleccionada (triado/resuelto/descartado/reabrir).
- **Tope de 2 000 caracteres por nota** (SEG-09a, decisión del PO del 2026-09-26), en `ReportStatusUpdate.notes` (422 por encima) y en el campo, con la constante `NOTA_DE_REVISION_MAX` (`constants/notasDeRevision.ts`), la misma de la cola de crisis.
- **Columna «Estudiante»** (renombrada en la fase 4; antes «Reportante»): link a `/admin/users?user=<reporter_id>`, que `Users.tsx` lee al montar para abrir el panel lateral — la página `/admin/users/:id` se retiró el 2026-09-13 (§8.3). UUID expuesto solo para el deep-link; el texto de la celda va truncado a 8 chars.
- **`reporter_id_truncated`**: 8 primeros chars del UUID, anonimato visual.

---

## 6. Sección: Métricas

> **El contrato de cada pestaña** (desde el 2026-11-03, T-2 de `contratos-en-las-fronteras`): el Resumen y las cuatro pestañas tienen su modelo en `backend/app/schemas/metricas.py`, publicado en el contrato de la API (`frontend/src/api/generado/openapi.json`). Ningún número cambió: el servicio no se tocó, y las pruebas exigen que cada respuesta sea byte a byte la de antes (`docs/API_REFERENCE.md`, «Admin · Metrics»). Una clave que el servicio añada sin declararla hace fallar la respuesta en las pruebas, en lugar de llegar o no llegar al panel según quién la lea. Las interfaces escritas a mano de `Metrics.tsx` y `Dashboard.tsx` siguen hasta que el panel use los tipos generados.

**Ruta:** `/admin/metrics?tab=usage|wellbeing|technical|safety` (con `tab=study`, un enlace de antes del 2026-10-18, abre Uso: §6.6)
**Endpoints:**
- `GET /api/v1/admin/metrics/usage`
- `GET /api/v1/admin/metrics/wellbeing`
- `GET /api/v1/admin/metrics/technical`
- `GET /api/v1/admin/metrics/safety`
- `GET /api/v1/admin/metrics/study` — retirada el 2026-10-18 (§6.6): responde 404, y el panel ya no la pide
- `GET /api/v1/admin/metrics/export.csv`
- `GET /api/v1/admin/users/cohorts` (carga del select de cohorte)

**Servicio:** `app/services/admin/metrics_service.py::AdminMetricsService`

**En el cliente** (2026-11-03): las cuatro pestañas piden su ruta con `leerMetricas` (`api/admin/metricas.ts`, a través de `useTabFetch`) y tipan la respuesta con `MetricasDeUso`, `MetricasDeBienestar`, `MetricasTecnicas` y `MetricasDeSeguridad`, que salen del contrato; las copias que cada pestaña llevaba escritas a mano se retiraron. El contrato admite `null` en un percentil de latencia (un día sin tiempos medidos): la ficha de un solo día pinta «—» en ese caso.

### 6.1 Toolbar global (filtros)

**Desde el 2026-10-17 (cambio `repaso-del-panel`):** la página usa la cabecera y el contenedor comunes; «Actualizar» y «Exportar CSV» van en la cabecera, y la barra de fechas y grupo es `FilterBar` («Fechas y grupo»), que bajo 768 px se pliega en un botón que dice qué se está mirando: «Fechas y grupo · 18/09/2026 – 18/10/2026 · Todos los grupos». Con las cinco cosas a la vista, la barra ocupaba 300 px del móvil. Las fechas son `RangoDeFechas`, el de los listados (identificadores generados, `min`/`max` y el aviso de rango invertido), ligado al borrador que aplica «Aplicar». Las pestañas son `Pestanas`: flechas, Inicio y Fin; en el móvil, una rejilla de celdas iguales.

| Filtro | Tipo | Default | Aplicación |
|---|---|---|---|
| **Desde** / **Hasta** | `RangoDeFechas` | Últimos 30 días | Manual ("Aplicar") |
| **Grupo** | `<select>` (dinámico) | `Todas` | Inmediato al cambiar |
| **Actualizar** | Botón, en la cabecera | — | Re-fetch sin cambiar filtros (incrementa `refreshKey`) |
| **Exportar CSV** | Botón, en la cabecera | — | Descarga endpoint `export.csv` con los filtros actuales. No aparece en Bienestar, que no tiene CSV desde el 2026-10-17 (§6.3) |
| **Limpiar filtros** | Botón (condicional) | — | Solo visible si algún filtro ≠ default. Resetea rango + cohorte y borra `?from`/`?to`/`?cohort` de la URL. |

**Lo que se está mirando**, en el rótulo de la barra: «18/09/2026 – 18/10/2026 · Todos los grupos», o «· Grupo piloto (no aplica a Seguridad)».

**Los números** llevan coma decimal (`utils/formatoDeNumeros.ts`): con `toFixed` salía «4.50» aquí y «4,50» en el Resumen para la misma media, y la pestaña Estudio escribía «p = 0.034» al lado de una ayuda que dice «por debajo de 0,05». **Los estados** de cada pestaña son los comunes: `BannerDeError` («Reintentar cargar las métricas de esta pestaña») y `PanelVacio` con su título (eran `TabState`, con su aviso y su hueco propios). Uso pone sus cifras en `FranjaDeCifras`. axe en Chromium, sin violaciones ni desplazamiento lateral en las pestañas a 320, 390, 768 y 1440 px. Pruebas: `rango-de-metricas.test.tsx` (D1P-M18), `metricas-rendimiento-un-dia.test.tsx` (D1P-M1), `avisos-de-error-del-panel.test.tsx` y `utils/__pruebas__/formato-de-numeros.test.ts`.

**Cohorte:**
- Cargada vía `GET /api/v1/admin/users/cohorts` (devuelve `list[str]` con `SELECT DISTINCT cohort FROM users WHERE cohort IS NOT NULL ORDER BY cohort`).
- Cuando el admin asigna cohortes nuevas desde el panel lateral de `/admin/users` aparecen aquí automáticamente al recargar.
- `cohortParam` actual se preserva en la lista aunque no exista en BD (protege bookmarks).
- **No se aplica a Seguridad** (R2-1, 2026-09-26). Con la pestaña Seguridad abierta, el selector conserva su valor para las demás pestañas y la URL, la barra añade «· no aplica a Seguridad», la pestaña no envía el grupo y lo explica con un aviso, y **Exportar CSV** sale sin `cohort` y sin el sufijo de grupo en el nombre del archivo. Ver §6.5.

**Persistencia en URL**: `tab`, `from`, `to`, `cohort` viajan en query string para que el admin pueda compartir/bookmarkear vistas concretas.

**Desde el 2026-10-18** (revisión de código de la rama `repaso-del-panel`): el rango que propone por defecto son los últimos 30 días de Bogotá, y no del navegador (hallazgo 4, D1P-M49c); y cambiar de pestaña sustituye la entrada del historial en vez de añadir una, así que «Atrás» sale de Métricas (hallazgo 8, `pestanas-sin-historial.test.tsx`, D1P-M50).

### 6.2 Tab A — Uso

**Endpoint:** `metrics_usage(from_date, to_date, cohort)`
**Foco:** intensidad y patrón de uso del producto.

| Métrica | Qué significa | Cálculo (BD) | Visualización |
|---|---|---|---|
| **Mensajes por sesión** | Profundidad de la conversación promedio. Valores muy bajos pueden indicar abandono temprano. | `COUNT(messages) / COUNT(DISTINCT session_id)` en rango (cuenta user + assistant) | `MetricCard`, 1 decimal |
| **Duración promedio** | Tiempo activo por sesión. Solo cuenta sesiones cerradas (con `ended_at`); las abiertas se excluyen para no inflar. | `AVG(EXTRACT(EPOCH FROM (ended_at - started_at))/60)` para sesiones con `ended_at IS NOT NULL` | `MetricCard`, 1 decimal, "min" |
| **Usuarios activos por día** | Adopción real (no impresiones): cuántos usuarios distintos abrieron al menos una sesión cada día. | Conteo único diario de `user_id` con sesión iniciada en ese día | `LineChartWrapper`. Con 1 día → dot grande visible. |
| **Distribución sesiones por usuario** | Reparte usuarios en buckets para distinguir puntuales vs recurrentes. | Buckets `1-2`, `3-5`, `6-10`, `10+` agrupados por usuario | `BarChartWrapper` |

### 6.3 Tab B — Bienestar

**Endpoint:** `metrics_wellbeing(from_date, to_date, cohort)`
**Foco:** la Satisfacción, los corazones con que los estudiantes califican sus conversaciones. **Sin el check-in** desde el 2026-10-17.

| Métrica | Qué significa | Cálculo | Visualización |
|---|---|---|---|
| **Calificación promedio** | Media de los corazones (1-5) del rango. Calificar es voluntario: con pocas calificaciones la media se mueve mucho. | `AVG(session_ratings.rating)` de quien entra en la investigación | Cifra grande, con el número de calificaciones |
| **Distribución de calificaciones** | Lo que la media esconde: muchos cincos y muchos unos a la vez, o todo concentrado en cinco. | Conteo por valor 1-5 | `BarChartWrapper`, siempre con las cinco columnas |

**Por qué ya no está el check-in** (cambio `alcances-del-admin`, decisión 35 del PO). Hasta el 2026-10-17 la pestaña enseñaba lo que el estudiante responde antes de conversar: ánimo, energía, agobio y compañía por día, el resumen del ánimo con su IC 95 %, la calidad y las horas de sueño, y las preocupaciones por semana. Tenía además un CSV con una fila por check-in. El administrador llegaba al check-in de un estudiante con nombre por tres caminos:
- poniéndolo solo en un grupo;
- uniendo el CSV de Bienestar con el de Uso: comparten espacio de seudónimos, y las horas de Uso casan con la «última sesión» de Usuarios;
- con un día en que solo respondió una persona, cuya media era su valor.

No se podía convertir en una pestaña operativa, como Seguridad (§6.5): quien eligió «solo uso» no entra en ninguna cifra. Y una cifra filtrada por la investigación cambia cuando alguien entra o sale de ella.

**Ahora**:
- un aviso fijo («El check-in no se muestra en el panel»), que aparece también mientras carga, dice por qué;
- la Satisfacción sigue admitiendo el filtro de grupo: con un grupo de una persona son sus calificaciones. No es check-in ni dato de salud, y se quedó así a propósito (decisión 35);
- la pestaña no ofrece CSV, y `export.csv?tab=wellbeing` responde 422;
- ninguna consulta del panel nombra las columnas del check-in (`backend/tests/test_checkin_fuera_del_panel.py`).

Los check-ins de la tesis salen una sola vez, al cierre, de `backend/scripts/checkins_de_la_tesis.py`: por participante, con una etiqueta sorteada en cada ejecución, en orden y sin fechas (`docs/DATA_RETENTION_POLICY.md` §6.7). La tesis pierde el cruce entre uso y ánimo por participante, y el seguimiento del ánimo durante el estudio; el PO lo aceptó al decidir.

### 6.4 Tab C — Rendimiento (antes «Técnicas»)

**Endpoint:** `metrics_technical(from_date, to_date, cohort)`
**Foco:** rendimiento de la pipeline LLM (latencia y tokens).

| Métrica | Qué significa | Cálculo | Visualización |
|---|---|---|---|
| **Turnos bajo 20 s** | KPI del criterio de éxito: cuántas respuestas del asistente llegaron rápido. 90% es el umbral aceptable; debajo de eso la experiencia se siente lenta. | `COUNT(messages WHERE latency_ms < 20000 AND role='assistant') / COUNT(role='assistant')`, los dos sin el saludo | `MetricCard` con threshold (verde ≥90%, amarillo ≥75%, rojo <75%) |
| **Percentiles de latencia** | P50 es la latencia mediana (50% de turnos por debajo); P95/P99 son los peores casos al 5% y 1%. El umbral 20 s define el objetivo operativo: si P95 lo cruza hay degradación percibible por los estudiantes. | P50/P95/P99 de `latency_ms` por día (solo `role='assistant'`, sin el saludo) | Si N=1 día → 3 fichas en los tonos 700 (P50 verde, P95 ámbar, P99 rojo; con los 600 de las gráficas P50 y P95 quedaban a 3,77:1 y 3,19:1, CAL2-03), con el día en `dd/mm/aaaa`. Si N≥2 → línea triple con referencia 20 s y el eje en segundos de `ejeDeSegundos`, que siempre llega al objetivo y no repite marcas (decía «1s, 1s, 0s»). |
| **Tokens consumidos por día** | Volumen total enviado y devuelto al LLM. Los prompt tokens incluyen el historial; los completion son la respuesta. Útil para detectar conversaciones cuyo contexto crece demasiado. | `SUM(tokens_prompt)` + `SUM(tokens_completion)` por día, **con** el saludo: también gasta modelo | `BarChartWrapper` apilado. Oculto cuando no hay tokens persistidos. |

**Sin el saludo en la latencia (2026-10-17, cambio `saludo-con-latido`):** la latencia de Mabel es la de sus respuestas a un mensaje del estudiante. El saludo con que abre la conversación no responde a nada, y su espera es sobre todo la del arranque del modelo (de 139 a 201 s en frío). Hasta ese día entraba en todas estas cifras y en las del Resumen, y un solo saludo en frío movía la media del día. Lo deja fuera `_sin_el_saludo()` (`metrics_service.py`), `(meta ->> 'greeting') IS DISTINCT FROM 'true'`, sobre la marca que ya llevaba todo saludo guardado: `IS DISTINCT FROM` y no `!=`: ninguna respuesta lleva la clave `greeting`, así que en todas `meta ->> 'greeting'` es NULL, y con `!=` las cifras se quedarían sin respuestas (comprobado contra PostgreSQL). El CSV de la pestaña tampoco trae las filas de los saludos, para que reproduzca las cifras. El texto de las tarjetas no cambia. Pruebas: `tests/test_latencia_sin_saludos.py` (compila toda consulta del panel que lee la latencia) y `tests/postgres/test_latencia_sin_saludos_en_postgres.py`.

**Persistencia de tokens (fix 2026-05-22):**
- `LLMProvider.generate_stream` ahora acepta `usage_sink: dict | None`.
- `OpenAICompatAdapter` envía `stream_options={"include_usage": True}` para que el endpoint OpenAI-compat devuelva el chunk terminal con `usage`.
- `GeminiAdapter` lee `chunk.usage_metadata.{prompt_token_count, candidates_token_count}` cumulativo.
- `chat_service.send_message` y el saludo (`generar_saludo`, desde el 2026-10-17) propagan tokens al INSERT del message.

### 6.5 Tab D — Seguridad

**Endpoint:** `metrics_safety(from_date, to_date)`, **sin grupo**
**Foco:** activaciones de guardrails y palabras clave.

**Es una pestaña de operación, de todos los eventos (2026-10-13, cambio `eventos-sueltos`, decisión 33 del PO).** La tasa, las claves más frecuentes y el CSV solo contaban a quien entraba en la investigación, y el filtro se aplicaba a los eventos de siempre: quien entraba o salía del conjunto (un cambio de consentimiento, una cuenta borrada, un rol clínico concedido) hacía aparecer o desaparecer sus eventos de golpe, y comparar dos lecturas decía cuáles eran. Ahora no filtra nada, como ya no filtraban la cola, el Resumen y las dos gráficas de la pestaña, y lo dice un aviso fijo («Cuenta todos los eventos…»). **Las cifras de seguridad de la tesis** salen aparte, una sola vez, al cerrar el estudio, de quienes entren entonces: `backend/scripts/cifras_de_seguridad_de_la_tesis.py`, de solo lectura, que imprime solo agregados del rango entero (eventos por tipo, la tasa, las claves más frecuentes y cuántas personas tuvieron alguna detección). La tasa de la tesis solo cuenta las detecciones de conversaciones que guardan sus respuestas: en una sin historial la detección queda y las respuestas no, y la inflaría. **Antes de publicarlas**: restadas de esta pestaña, que cuenta todos los eventos, dan los de quien no entra en la investigación, así que el script no da series por día y dice cuántas personas con detecciones quedan fuera. Si son una o dos, publicar solo la tasa, o cifras redondeadas.

- **El CSV se descarga como `metricas-seguridad-operativa-….csv`**: lleva eventos de quien no aceptó la investigación y no se puede mezclar con los de la tesis. El consentimiento v3.2 tiene que decir que los eventos de seguridad cuentan para la operación de todos (plan de cierre, G).
- **La tasa puede cambiar al borrar una conversación**: su denominador son las respuestas de Mabel guardadas, que se borran con ella. Dice cuántas respuestas tenía lo borrado, no de quién son unos eventos (se acepta).
- **El denominador no cuenta los saludos** (2026-10-17, cambio `repaso-del-panel`, hallado en B2): el saludo con que Mabel abre la conversación no responde a ningún mensaje, y entraba en «todas las respuestas de Mabel». Lo deja fuera `no_es_un_saludo()`, el mismo predicado de las cifras de latencia (§6.4), en la pestaña y en `scripts/cifras_de_seguridad_de_la_tesis.py`; vive junto al modelo, en `app/models/message.py`, desde el 2026-10-18 (el guion lo importaba como privado del servicio, hallazgo 7). El numerador no cambia. Pruebas: `tests/test_tasa_sin_saludos.py` y `tests/postgres/test_tasa_sin_saludos_en_postgres.py`. **Un efecto que hay que saber**: con muy pocas respuestas en el rango, la tasa puede pasar del 100 %. Pasa si una conversación tuvo una detección y la respuesta a ese mensaje no se guardó, porque falló o se cortó: hay una detección y ninguna respuesta. Antes el saludo de esa conversación lo compensaba. Con el volumen del piloto no se espera; si se ve, es eso.

**No se filtra por grupo (R2-1, auditoría del 2026-09-24; decisión del PO del 2026-09-25).** El grupo es texto libre que el administrador asigna de uno en uno: con un grupo de una persona, esta pestaña y su CSV decían qué expresiones de riesgo disparó ese estudiante y qué días. El PO eligió quitar el filtro, sin supresión por umbral.

- `GET /admin/metrics/safety?cohort=…` y `GET /admin/metrics/export.csv?tab=safety&cohort=…` responden **400** con un mensaje que lo explica, antes de consultar nada. En la exportación, el rechazo va antes de exigir la clave de seudónimos y antes de la fila `export_data`: no se exportó nada. Se rechaza en vez de ignorarlo porque una URL guardada con el grupo recibiría datos globales creyendo que eran del grupo.
- El servicio no acepta grupo en esta pestaña, y `export_csv` lo rechaza también (`SAFETY_WITHOUT_COHORT`) por si otro llamador lo intentara.
- En el panel, con un grupo elegido, la pestaña muestra un aviso (`role="note"`): «Seguridad no se filtra por grupo. Estas cifras son de todos los participantes…».
- Pruebas: `backend/tests/test_seguridad_sin_filtro_de_grupo.py`, `frontend/src/pages/admin/__pruebas__/metricas-seguridad-sin-grupo.test.tsx` y el caso «Métricas · Seguridad con un grupo elegido muestra el aviso» de `frontend/e2e/panel-estados.spec.ts`, que también pasa axe sobre ese estado.
- `?cohort=` vacío, o solo espacios, cuenta como «sin grupo» en todas las rutas de Métricas y del Resumen: no provoca el 400 ni oculta las cifras.
- **Decidido el 2026-10-13** (`docs/PLAN_DE_CIERRE_2026-10-13.md`, pregunta 16): el administrador ya no recibe la hora de un evento, y los dos CSV de eventos pierden el seudónimo de persona (§4, «Dos vistas del mismo evento»). La pestaña **no** da a cambio cuántas personas tuvieron eventos: con el rango de fechas libre, esa cifra agruparía los eventos por persona (§4). Lo que sigue describe el problema tal como se planteó; la auditoría del 27 mostró además que no hacía falta ningún grupo.
- **Lo que esto no cerraba** (revisión del 2026-09-26): la correlación por horas. Con un grupo de una persona, el CSV de **Uso** filtrado por ese grupo da el inicio y el fin exactos de cada una de sus sesiones, y la cola de crisis y el Resumen dan la hora exacta de cada evento. Un evento que cae dentro de una de esas ventanas es de ese estudiante. Con 30 participantes, la atribución puede ser exacta. Ver `docs/PLAN_DE_MITIGACION_2026-09-24.md` §9.bis.

| Métrica | Qué significa | Cálculo | Visualización |
|---|---|---|---|
| **Tasa de infracciones** | Qué tan seguido se activan los guardrails de contenido sobre el total de turnos del asistente. Valores altos pueden indicar palabras clave demasiado amplias o cohorte en crisis. | `COUNT(safety_events WHERE event_type='risk_detected') / COUNT(messages WHERE role='assistant')` × 100, en el rango `from`/`to` de la pestaña | `MetricCard` % con 2 decimales |
| **Safety events por día** | Conteo diario combinado (risk_detected + redirect_shown + user_report). Picos pueden coincidir con períodos de mayor estrés académico. | Conteo total `safety_events` por día | `LineChartWrapper` rojo |
| **Tipos de guardrails (donut)** | Reparto por tipo: `risk_detected` son detecciones por palabras clave; `redirect_shown` indica que se mostró el panel SOS; `user_report` son reportes manuales del estudiante. | `COUNT(*) GROUP BY event_type` | `DonutChartWrapper`. Slices etiquetadas con `event_type` real (`redirect_shown`, `risk_detected`, `user_report`). |
| **Top palabras clave** | Qué palabras clave dispararon más activaciones, **en claro**. Es deliberado: una palabra clave no es un dato personal sino vocabulario de configuración que el mismo rol lee y edita en Configuración, así que seudonimizarla no ocultaba nada —bastaba hashear la lista conocida— y en cambio dejaba la tabla inservible para afinar ese vocabulario, sin forma de saber si la que más salta es «ansiedad» o «suicidio». Hasta el 2026-09-22 se mostraba seudonimizada. El campo de la API se llamaba `keyword_anonymized`; desde el 2026-09-22 es `keyword`. | `SUM(payload->'keywords') GROUP BY keyword`, normalizada a minúsculas y sin espacios | Tabla rank + porcentaje |

**Notas:**
- `infraction_rate` viaja en el JSON **en puntos porcentuales (0–100)**, no como fracción — igual que `top_keywords[].percentage` y que `pct_turns_under_20s` de la Tab C. El frontend lo pinta tal cual; no debe re-escalarlo. Los umbrales de color de la tarjeta son 1 % (verde) y 5 % (amarillo).
- El donut usa el campo `event_type` del response del backend (no `type`).
- Eventos sin severidad propia (`redirect_shown`) muestran `—`, no `null`.
- **El CSV de esta pestaña** lleva `date`, `event_id_hash`, `event_type`, `status` y `severity`, de todos los eventos del rango. Desde el 2026-10-13 no lleva `user_id_hash` (`eventos-sin-llaves`) ni `session_id_hash` (`eventos-sueltos`), y sus filas van por día y después por `id` (no por hora).

### 6.6 Tab E — Estudio — RETIRADA (2026-10-18)

> **Estado: retirada del panel** (decisión 63 del PO). La pestaña comparaba los cuestionarios del piloto: el SUS medio y su reparto, el porcentaje de respuestas con empatía de 4 o más y su reparto, y el bienestar antes y después con su prueba (t pareada o Wilcoxon) y la d de Cohen.

**Por qué.** Esos datos solo llegaban a la base por «Cargar datos del estudio» (§8.bis), y los cuestionarios del estudio (bienestar antes y después, SUS y la rúbrica de empatía) se pasan y se analizan fuera de la aplicación, con Google Forms. Una pestaña que lee tablas que ya nadie llena enseña ceros, y quien la mira lee «se midió y salió cero».

**Qué se retiró del cliente** (cambio `repaso-del-panel`): la pestaña y sus tarjetas en `pages/admin/Metrics.tsx`, su CSV (`export.csv?tab=study`), la etiqueta del tamaño del efecto (`frontend/src/utils/tamanoDelEfecto.ts`, con su prueba) y `hasNonZeroValues`, que solo usaban sus dos repartos. Métricas tiene cuatro pestañas, y en el móvil van de dos en dos (`--pestanas-columnas`, en `Pestanas`).

**Un enlace viejo** con `?tab=study` abre «Uso» y reescribe la dirección: el cliente no vuelve a pedir `/admin/metrics/study` ni su CSV, aunque el servidor tarde en retirarlos. Lo fija `pages/admin/__pruebas__/metricas-sin-estudio.test.tsx`.

**Lo que se queda**: los grupos de cuentas (se asignan desde Usuarios y filtran Uso y Satisfacción; Seguridad los sigue rechazando) y la valoración al terminar una conversación, con su «Satisfacción» en Bienestar y en el Resumen. El servidor lo retiró en su propio cambio: `GET /admin/metrics/study` responde 404, `export.csv?tab=study` 422, y la migración 016 borra las tablas del estudio.

### 6.7 Validación cruzada UI ↔ BD (2026-05-22)

Última validación contra BD con rango `2026-04-22 → 2026-05-22`, cohorte vacía. Las tres filas del ánimo son históricas: el resumen del ánimo salió del panel el 2026-10-17 (§6.3).

| Métrica UI | UI | DB | ✓ |
|---|---|---|---|
| Mensajes/sesión | `3.5` | 35 msgs / 10 sesiones = 3.50 | ✅ |
| Duración promedio | `291.2 min` | 291.17 min | ✅ |
| Usuarios activos día | 1 dot @ 22-may | 1 user (d6774630) con sesiones ese día | ✅ |
| Distribución sesiones | bucket 6-10 = 1 | 1 user con 10 sesiones | ✅ |
| Mood mean | `3.33` | `[10, 0, 0]` → 3.33 | ✅ |
| Mood median | `0.00` | mediana de `[10, 0, 0]` | ✅ |
| Mood IC95 | `[-11.01, 17.68]` | t-Student df=2 | ✅ |
| Pct under 20s | `100%` | 17 msgs con latency, máx 13.7 s | ✅ |
| P50/P95/P99 | 5.31/9.76/13.66 s | p50=5310, p95=9755, p99=13658 ms | ✅ |
| Tasa infracciones | `0.43%` | 0.4286 (3 risk_detected /7 turns) | ✅ |

### 6.8 Historial de fixes

| Fecha | Issue | Fix |
|---|---|---|
| 2026-10-17 | El check-in de un estudiante con nombre: un grupo de una persona, el CSV de Bienestar unido al de Uso, o la media de un día con un solo check-in | Bienestar se queda con la Satisfacción, sin CSV; el Resumen, sin «Cómo se sienten»; los check-ins de la tesis, al cierre con un script (§6.3, `alcances-del-admin`). Con ellos se fueron el resumen del ánimo y su IC 95 % |
| 2026-05-22 | IC95 usaba z=1.96 (incorrecto n pequeño) | Cambio a t-Student `df=n-1` |
| 2026-05-22 | Línea sueño invisible mezclada con ánimo | Separación en 2 charts independientes |
| 2026-05-22 | Latencia chart vacío con 1 día | Render como 3 tarjetas cuando N=1 |
| 2026-05-22 | Tokens no se persistían (0/28 cobertura) | `usage_sink` pattern en LLM adapters + INSERT |
| 2026-05-22 | Donut "value, value, value" | Mismatch `event_type`/`type` + `formatter` en Legend |
| 2026-05-22 | Charts vacíos sin contexto | Empty states + ocultar costo/tokens cuando no hay datos |
| 2026-05-22 | Dot invisible con 1 punto en línea | `dot={r:6}` cuando `data.length === 1` |
| 2026-05-22 | Costo "$0.00" cuando es $0.0001 | Formato adaptativo 4/3/2 decimales |
| 2026-05-22 | Warning `width(-1) height(-1)` donut | `minWidth/minHeight={0}` en ResponsiveContainer |
| 2026-05-22 | Foco preocupación X axis con "0" | Bug spread `{week, ...vals}` invertido |
| 2026-05-22 | Cohorte auto-set en tab Estudio | Removido + empty state explicativo |
| 2026-05-22 | Cohorte free-text input | `<select>` dinámico desde `/admin/users/cohorts` |
| 2026-05-22 | Sin botón limpiar todos los filtros | "Limpiar filtros" reset rango + cohorte |
| 2026-05-22 | Falta contexto sobre qué mide cada métrica | Nuevo `InfoHint` ("i" tooltip) en KPIs y chart titles de los 5 tabs |
| 2026-05-22 | `<button> cannot contain a nested <button>` por InfoHint dentro de MetricCard clickeable | InfoHint refactorizado a `<span role="button" tabIndex={0}>` con stopPropagation; conserva accesibilidad sin violar jerarquía DOM |
| 2026-09-13 | Tarjeta "Costo LLM estimado" calculada con tarifas por token de Gemini 2.5 Flash, cuando producción usa Mabel-Gemma4 en Modal (facturado por segundo de GPU) | Retirada la tarjeta, el cálculo, las constantes de tarifas y el campo `gemini_cost_estimate_usd` del payload |
| 2026-09-13 | Tarjeta "Tipos de guardrails" cuyo valor era el número de porciones del donut contiguo | Retirada la tarjeta; se conserva el donut `guardrails_type_distribution` |
| 2026-09-13 | Tarjeta suelta "Nuevos esta semana" duplicaba la insignia `+N esta semana` de "Total usuarios" y dejaba 8 tarjetas en una fila declarada `xl:grid-cols-7` | Retirada la tarjeta; la insignia se conserva y la fila vuelve a cuadrar en 7 |
| 2026-05-22 | Donut warning `width(-1)` persistía pese a `minWidth/minHeight={0}` | DonutChartWrapper ahora gate el render con `useState mounted` + placeholder de la misma altura |
| 2026-09-14 | «Reparto de la empatía» pintaba «undefined» cinco veces en el eje X: leía `b.score` y el backend siempre envió `bucket`. Es el mismo defecto que la fase 1 arregló en el resumen —leer una clave que el backend no manda— y sobrevivió porque la guarda comprueba el **valor** (`count`, que sí llega), no la etiqueta. | Fase 4: lee `bucket`. Además las dos distribuciones de la pestaña «Estudio» (SUS y empatía) pasan a `hasNonZeroValues` — el backend devuelve todos los tramos con cero para que el eje quede completo, y se dibujaban barras a ras del eje que se leen como «se midió y salió bajo». |
| 2026-09-14 | Cada pestaña sin datos mostraba el mismo «Sin datos suficientes», que no distingue «no ha pasado» de «mal configurado» ni sugiere qué hacer; y los títulos hablaban en jerga de instrumento («Distribución de sesiones por usuario», «Escala 1–4 · derivado del PSS-4», «Percentiles de latencia»). | Fase 4: cada pestaña declara `emptyTitle`/`emptyDetail` con su causa concreta y la salida (ampliar el rango, quitar el filtro de cohorte, cargar las encuestas del piloto); títulos y subtítulos reescritos en lenguaje de quien atiende («Cuánto vuelve cada persona», «De 1 (nada) a 4 (muchísimo)», «Tiempos de respuesta por día»). |
| 2026-09-22 | El tamaño del efecto se etiquetaba un escalón por encima de Cohen —«mediano» desde 0,2 y «grande» desde 0,5, así que una d de 0,55 se leía «grande»— y la ayuda de la pestaña lo explicaba igual | Convención de Cohen (0,2 / 0,5 / 0,8) en `frontend/src/utils/tamanoDelEfecto.ts`, con una prueba por frontera, y ayuda corregida. Decisión del PO. Retirada el 2026-10-18 con la pestaña (§6.6) |

---

## 7. Sección: Calificación empatía — RETIRADA (2026-09-13)

> **Estado: retirada del panel.** El módulo ya no existe en la interfaz ni en la
> API. Su código completo permanece en el historial de git y puede recuperarse
> si el piloto lo necesita.

**Qué se retiró**

| Pieza | Ruta |
|---|---|
| Página del panel | `frontend/src/pages/admin/EmpathyRatings.tsx` (1072 líneas) |
| Ruta SPA | `/admin/empathy-ratings` en `frontend/src/App.tsx` |
| Ítem del sidebar | «Calificación empatía» en `AdminSidebar.tsx` (grupo **Datos**) |
| Router | `backend/app/routers/admin/empathy_ratings_router.py` (5 endpoints) |
| Servicio | `backend/app/services/admin/empathy_service.py::AdminEmpathyService` |
| DTOs | Los 7 esquemas `Empathy*` de `backend/app/schemas/admin.py` |
| Acciones de auditoría | `empathy_rate` y `empathy_rate_updated` (ya no las emite nadie) |

Los endpoints retirados eran `GET /queue`, `POST /`, `GET /rated`,
`PATCH /{rating_id}` y `GET /stats`, todos bajo `/api/v1/admin/empathy-ratings`.

**Qué se conservó**

- La tabla `empathy_ratings` y su modelo ORM, sin migración y sin borrar ningún dato,
  hasta el 2026-10-18: la migración 016 los retiró con la decisión 63 (abajo).
- Su repositorio, íntegro hasta el 2026-09-26. Ese día (cambio `limpieza-previa`) salieron
  los cinco métodos que solo servían a la cola: `create`, `list_unrated_messages`,
  `count_unrated_messages`, `list_by_filters` y `get_by_id`, y quedó `stats()`. Nadie los
  llamaba, y dos consultaban sin el filtro de elegibilidad. Se retiró entero el 2026-10-18,
  con la tabla; todo se recupera del historial del repositorio (`796df15`).
- La pestaña **Estudio** de `/admin/metrics` (§6), que calculaba
  `empathy_distribution` y `pct_empathy_4_or_above` según D-06 llamando
  directamente a `EmpathyRatingRepository.stats()` —nunca dependió del
  servicio retirado— hasta que se retiró el 2026-10-18 (§6.6).
- Las filas históricas de `audit_logs` con acción `empathy_rate`: la tabla de
  Logs (§10) resuelve la etiqueta con `ACTION_LABELS[action] ?? action`, así
  que siguen mostrándose con su valor crudo.

**Por qué se retiró**

1. **Nadie podía usarlo.** Medición en producción: 0 filas en `empathy_ratings`,
   0 cohortes asignadas y 0 consentimientos con alcance de investigación
   (`uso_mejora_anon`). El filtro de elegibilidad de `research_eligibility_repository.py`
   dejaba la cola permanentemente vacía.
2. **«Cargar más» descartaba el trabajo del evaluador.** El botón refetcheaba
   la cola con `ORDER BY random()` y reemplazaba el estado local, perdiendo los
   puntajes y criterios a medio marcar y barajando otras 20 tarjetas.
3. **Los 5 criterios cualitativos no salían por ningún lado.** `criteria`
   (JSONB) se escribía pero ningún agregado, métrica ni exportación lo leía;
   solo el score numérico llegaba al KPI del estudio.

**Si hay que reactivarlo**, los tres puntos anteriores son el trabajo previo
obligatorio: consentimientos con alcance de investigación y cohortes asignadas,
paginación con cursor que no descarte el borrador del evaluador, y un agregado
o export que lea `criteria`. Además, los métodos del repositorio que se
recuperen tenían que filtrar por elegibilidad como lo hacía `stats()`: la prueba
de los datos de investigación rechazaba cualquier lectura de `empathy_ratings`
sin el filtro, y `list_by_filters` y `get_by_id`, tal como estaban, no habrían
pasado. Desde el 2026-10-18 no hay nada que reactivar aquí: la tabla, el
repositorio y esa prueba se retiraron con la decisión 63 (abajo).

**Actualización del 2026-09-14 (fase 5): la tabla dejó de ser inalcanzable.**
Sigue sin haber **cola de valoración** en el panel —eso no se ha reconstruido y
los dos defectos que la hundieron siguen ahí—, pero **ya existe vía de entrada**:
las valoraciones se cargan por archivo desde §8.bis
(`POST /admin/study-imports` con `kind=empathy`). Quien valora trabaja con la
rúbrica en una hoja de cálculo, que además es la única forma en que los cinco
criterios cualitativos —el tercer motivo del retiro— llegan a alguna parte: la
columna `criteria` se valida contra las mismas cinco claves que usaba la cola
retirada, para que las valoraciones viejas y las nuevas se lean juntas.

Conviene además corregir el primer motivo del retiro: se midió «0 consentimientos
con alcance de investigación» contra la base **local**. Contra producción hay **6
participantes elegibles** y 46 respuestas de Mabel pendientes de valorar, y esos
consentimientos se firmaron entre mayo y junio, así que ya existían en la fecha
del retiro.

**Actualización del 2026-10-18 (decisión 63): se retira lo que quedaba.** La vía
de entrada de §8.bis y la pestaña Estudio de §6.6, que eran lo único que
escribía y leía `empathy_ratings`, salen del panel: los cuestionarios del estudio (bienestar antes y después, SUS y la rúbrica de empatía) se pasan y se analizan fuera de la aplicación, con Google Forms. En el
servidor, la migración 016 retiró la tabla, su modelo y su repositorio, con `survey_responses`.

---

## 8. Sección: Usuarios

> Documentación parcial — validación detallada pendiente.

**Ruta:** `/admin/users` (ruta única). El detalle del usuario es el panel
lateral `UserDetailDrawer`, no una ruta propia: se abre al pulsar una fila —o, con el teclado,
el correo de la fila, que es un botón (§13)— y
su estado vive en la URL como `?user=<uuid>`, de modo que el enlace al
reportante desde Reportes —o una URL pegada a mano— abre esa ficha al
montar la página. La página `/admin/users/:id` se retiró el 2026-09-13 (ver
§ 8.3).

**Endpoints:**
- `GET /api/v1/admin/users` (paginado, filtros: `q`, `status`, `consent_status`, `cohort`, `created_from`/`to`; las fechas cortan el día en Bogotá desde el 2026-10-17, como la cola de eventos). Desde el 2026-10-17 resuelve cada página con un número fijo de consultas (5 sin filtro de consentimiento, 4 con él; antes 3 + 2N, hasta 203), con el mismo estado de consentimiento que la ficha
- `GET /api/v1/admin/users/cohorts` (lista distinct de cohortes — documentado en § 6.1)
- `GET /api/v1/admin/users/{user_id}` (detalle)
- `PATCH /api/v1/admin/users/{user_id}/disable` (con `reason` requerido)
- `PATCH /api/v1/admin/users/{user_id}/enable` (reverso de disable, **agregado 2026-05-22**)
- `PATCH /api/v1/admin/users/{user_id}/cohort` (asignar/limpiar cohorte)
- `POST /api/v1/admin/users/bulk-action` (`disable` | `enable` | `delete`; el
  panel lateral lo usa con un único usuario para la eliminación permanente)
- `PATCH /api/v1/admin/users/cohort/bulk` (cohorte en lote desde el listado)
- `PATCH /api/v1/admin/users/{user_id}/role` (conceder o retirar revisión clínica, §4.bis)
- `PATCH /api/v1/admin/users/{user_id}/email` (rectificar el correo de un estudiante, solo dentro del dominio institucional)
- `POST /api/v1/admin/users/clinical-reviewers` (alta de revisión clínica, desde el 2026-10-17)

**El listado (2026-10-17, cambio `repaso-del-panel`).**
- La cabecera común, con «Dar de alta a revisión clínica» como acción. El recuadro «Total» se retiró: repetía la línea de resultados («Mostrando 1 – 20 de 80 cuentas»), que no se pinta mientras carga ni tras un fallo, porque «de 0 cuentas» diría que no hay ninguna.
- Por debajo de 960 px de contenedor, cada cuenta es una **tarjeta**: el correo de título (y el botón que abre la ficha), la casilla de selección a su izquierda, y todos los demás datos con su encabezado. En el móvil la tabla enseñaba el código y el correo y escondía a la derecha el grupo, el consentimiento, las sesiones y el estado. La casilla de «seleccionar todos» va encima de la lista, con su texto a la vista. El código no sale en la tarjeta: está en la ficha.
- Las fechas no se parten (DEF-15): «p. m.» se quedaba sola en otra línea.
- El rol es `ChipDeRol` (administración en el rojo de marca, como en la Bitácora; aquí era gris) y el consentimiento, `Chip color`: los dos tenían su propia base de píldora (⑬).
- Los dos desplegables de la barra en lote («Asignar grupo» y «Acciones») son `MenuDeAcciones`: el mismo patrón y el mismo manejo del foco, sin el código escrito a mano que tenía cada uno.

**La ficha (P10 y DEF-03).**
- Arriba, **quién es**: el nombre, el correo enmascarado, el rol (`ChipDeRol`) y si la cuenta está activa. Vivían a media ficha, en «Identidad» y «Estado». Una cuenta deshabilitada lo dice debajo, con su fecha y su motivo.
- Después, en este orden: Consentimiento, Actividad, Grupo, Preferencias y «Datos de la cuenta» (el código y la fecha de registro).
- **La voz** se lee como la lee el chat (`users_service._voz_del_estudiante`): con la voz general encendida —por omisión—, «Escucha a Mabel en voz alta» es `tts_enabled` y «Le habla a Mabel por voz», el micrófono. Sin fila de preferencias —quien nunca abrió la app—, las dos filas (y «Guarda su historial») dicen «Sin datos». Con fila y sin `accessibility`, la ficha lee lo que la app: voz general encendida, micrófono sí y lectura no (2026-10-18, hallazgo 5 de la revisión: decía «Sin datos»; D1P-M51). Hasta el 2026-10-17 se deducían de `tts_voice`, una voz elegida que ya no se elige (decisión 24), y decían «No» a quien sí escuchaba a Mabel; la fila «Voz elegida» se retiró con el campo `voice`.
- **El pie** dice «Cerrar» y «Acciones sobre la cuenta» (`MenuDeAcciones`, que se abre hacia arriba). Dentro: «Cambiar correo», «Conceder revisión clínica» o «Retirar revisión clínica», y, separadas por una línea y en rojo, «Deshabilitar cuenta…» en una cuenta activa, o «Reactivar cuenta» (verde) y «Eliminar permanentemente…» en una deshabilitada. Lo que no se ofrece se explica al pie del desplegable («Para eliminar una cuenta hay que deshabilitarla primero.»). Hasta entonces eran hasta cuatro botones del mismo peso, con «Deshabilitar cuenta» entre «Cambiar correo» y «Cerrar». Una cuenta de administración no ofrece ninguna acción, y el pie dice por qué.
- **El foco**: al elegir, vuelve a «Acciones sobre la cuenta» antes de que se abra el diálogo, y el diálogo se lo devuelve al cerrarse.
- Un error al abrirla es `BannerDeError` con el título «No se pudo abrir la ficha», sin «Reintentar», como la ficha del estudiante de revisión clínica.
- Pruebas: `components/admin/__pruebas__/ficha-con-acciones-agrupadas.test.tsx` (mutaciones D1P-M28 y M35c), `cajon-de-usuario.test.tsx` (abre el desplegable antes de elegir, y el correo enmascarado) y `avisos-de-error-del-panel.test.tsx`; en el servidor, `backend/tests/test_ficha_del_estudiante.py::TestLaVoz`. axe en Chromium sin violaciones ni desplazamiento lateral a 320, 390, 768 y 1440 px, con la ficha y su desplegable abiertos.

### 8.1 Estado de cuenta (lifecycle)

```
created ──→ active ──→ disabled ──→ active (re-enable)
                          │
                          └─→ active (hard DELETE preserva safety_events con user_id NULL)
```

- **active**: `disabled_at IS NULL`. La cuenta puede iniciar sesión.
- **disabled**: `disabled_at IS NOT NULL` + `disabled_reason` requerido (CHECK constraint `chk_users_disabled_reason`).
- **re-enable**: PATCH `/enable` limpia ambos campos atómicamente y registra entrada en `audit_logs` con `action='enable_user'` que conserva el `previous_reason` para preservar la trazabilidad del ciclo disable/enable.
- **Admins protegidos**: la UI no expone los botones disable/enable para usuarios con `role='admin'`. El backend además rechaza disable de admins con HTTP 403 (`CANNOT_DISABLE_ADMIN`).

### 8.2 Acciones del panel lateral (unificado 2026-09-13)

Las acciones sobre un usuario concreto viven en el desplegable «Acciones sobre la cuenta» del pie de `UserDetailDrawer` (desde el 2026-10-17; antes, botones sueltos). Sobre varios usuarios a la vez siguen en la barra de acciones en lote del listado (selección por checkbox).

| Estado del usuario | Lo que ofrece | Resultado |
|---|---|---|
| Admin (cualquier estado) | Solo `Cerrar`, y el pie dice «Las cuentas administrativas no se pueden deshabilitar, eliminar ni cambiar de rol desde el panel» | Protección anti lock-out (el backend también responde 403) |
| Activo + no admin | En el desplegable, tras una línea y en rojo, **Deshabilitar cuenta…**, y al pie «Para eliminar una cuenta hay que deshabilitarla primero» | Abre `DisableUserModal`, que exige una razón de ≥ 10 caracteres |
| Deshabilitado + no admin | **Reactivar cuenta** (verde) y **Eliminar permanentemente…** (rojo), cada una tras su línea | `EnableUserModal` → PATCH `/enable`; `BulkActionModal` con un único usuario → verja «CONFIRMAR» → `POST /bulk-action {action:"delete"}` |

Tras deshabilitar, el panel **se queda abierto** y recarga el detalle: el
siguiente paso posible —eliminar— aparece ahí mismo. Antes se navegaba al
listado justo cuando el botón de eliminar vivía en la vista abandonada.

La cohorte del usuario se edita en el mismo panel (sección «Cohorte de
estudio»); al guardarla el listado refresca también el desplegable de
cohortes, que antes no ofrecía una cohorte recién creada hasta recargar.

### 8.2.bis Correo, rol y alta (2026-10-17, cambio `alcances-del-admin`)

- **Cambiar el correo** (`ChangeEmailModal` → `PATCH /email`). Solo dentro del dominio institucional, con el validador del registro (decisión 17b del PO). Un correo de otro dominio es un error en el diálogo, que no deja enviarlo, y el servidor lo rechaza con 422. Hasta el 2026-10-17 se admitía, con un aviso amarillo, y con eso el administrador podía mover la cuenta de un estudiante a un buzón suyo y entrar con «¿Olvidaste tu contraseña?». **Eso se acota, no se cierra**: con un buzón institucional sin cuenta todavía se puede. La dirección anterior recibe el aviso, como antes, y es lo que permite detectarlo. Cerrarlo del todo pide bloquear la recuperación unos días tras un cambio de correo, o la confirmación del buzón anterior: queda como propuesta.
- **Conceder o retirar revisión clínica** (`ChangeRoleModal`, §4.bis). Ahora le avisa por correo a la cuenta, y solo a ella. El recuadro del diálogo remite al alta cuando la persona no tiene cuenta.
- **«Dar de alta a revisión clínica»**, en la cabecera de la página (`CreateReviewerModal`, §4.bis). Al terminar, recarga el listado y abre la ficha de la cuenta nueva (`?user=<id>`).

### 8.3 Historial de fixes

| Fecha | Issue | Fix |
|---|---|---|
| 2026-10-17 | La ficha tenía hasta cuatro botones del mismo peso en el pie, con «Deshabilitar cuenta» entre ellos (P10); decía «No» a quien sí escuchaba a Mabel y mostraba una «Voz elegida» de un selector retirado (DEF-03); el listado escondía media fila en el móvil y partía las fechas (DEF-15) | Cabecera con quién es, «Acciones sobre la cuenta», la voz leída de donde se guarda; tarjetas bajo 960 px y fechas sin partir (cambio `repaso-del-panel`) |
| 2026-10-17 | El correo de un estudiante se podía cambiar a cualquier dominio, los cambios de rol no se avisaban, y la persona de Bienestar con un correo de otro dominio no tenía cómo entrar | Correo solo institucional, aviso por correo en cada cambio de rol y alta de revisión clínica desde la cabecera (§8.2.bis) |
| 2026-09-13 | Dos vistas del mismo usuario alimentadas por el mismo endpoint: el panel lateral (`UserDetailDrawer`, 464 líneas) y la página `/admin/users/:id` (pages/admin/UserDetail.tsx, 930 líneas, borrada). Mostraban lo mismo con helpers de fecha duplicados, y esa duplicación ya había producido dos fallos que se comportaban distinto en cada vista (fila anterior de esta tabla). | **Ficha única en el panel lateral.** Se movieron al panel las dos cosas que solo tenía la página: el editor de cohorte y las tres acciones de ciclo de vida (deshabilitar, reactivar, eliminar permanentemente) con sus modales. Se conservan intactas las salvaguardas: verja de dos pasos (solo se elimina una cuenta ya deshabilitada, el backend responde 409), razón obligatoria de ≥ 10 caracteres y exclusión de las cuentas `admin`. La página, su ruta en `App.tsx`, la rama del breadcrumb en `AdminHeader` y el botón «Ver ficha completa» se retiraron. El enlace al reportante desde Reportes apunta ahora a `/admin/users?user=<uuid>`, que `Users.tsx` lee al montar para abrir el panel (funciona igual pegando la URL). Además: el aviso `ToastContainer` sube a `z-[100]` porque el panel cubre la esquina donde salen los avisos, y se dejó de mostrar «Check-in habilitado» —el endpoint de detalle no devuelve ese campo, así que cada vista lo inventaba con signo contrario. |
| 2026-09-13 | Tanto el panel lateral (`UserDetailDrawer`) como la ficha completa (`/admin/users/:id`) mostraban mal el consentimiento de un usuario que nunca consintió: el drawer decía literalmente **«Vigente»** y la ficha pintaba los cuatro campos en «—». Causa común: `consent_status` es obligatorio y la ausencia de consentimiento viaja como la cadena `'no_consent'`, que en JS es *truthy*, así que `status ? … : …` entraba siempre por la rama con datos. Es el único dato del panel con consecuencia legal (Ley 1581/2012). | Se compara el valor (`hasNoConsent`) en vez de la existencia del campo, y los cuatro estados (`ok`, `no_consent`, `revoked`, `new_version_required`) se traducen desde un módulo único, `components/admin/consentLabels.ts`, que también unifica el alcance (`uso_mejora_anon` → «Uso + mejora anónima») entre listado, drawer y ficha. El listado (`ConsentChip`) ya era correcto y ahora consume las mismas etiquetas. |
| 2026-09-14 | Los resúmenes de las acciones en lote se escribían con la fórmula «N cuenta(s) omitida(s)» — taquigrafía de informe técnico en un aviso que alguien lee para comprobar qué acaba de pasarle a un grupo de estudiantes reales. | Fase 4: helper `plural(count, one, many)` en `pages/admin/Users.tsx`; el resumen se redacta («1 cuenta actualizada» · «3 cuentas de personal, que no se tocan» · «2 cuentas ya no existen») y `formatApiError` cubre el `catch` del listado. |
| 2026-05-22 | No había forma de reactivar una cuenta deshabilitada (`—` en celda Acciones) | Nuevo endpoint `PATCH /enable` + service `enable_user` + botón verde "Activar" con confirm. Audit log conserva `previous_reason`. |
| 2026-05-22 | No había manera de eliminar definitivamente una cuenta deshabilitada ni de asignar cohorte / cambiar lifecycle de varios usuarios a la vez | **Multi-select + barra de acción contextual**. `<input type="checkbox">` por fila (admins excluidos), header tri-state, barra sticky con dropdowns "Asignar cohorte" (cohortes existentes + Nueva + Quitar) y "Acciones" (Deshabilitar / Reactivar / Eliminar permanentemente). Modal `BulkActionModal` con split preview (eliminables vs omitidos), input `CONFIRMAR` para delete y razón obligatoria para disable. Cuando hay selección activa, click sobre una fila TOGGLE su selección en vez de navegar al detalle (patrón Gmail) — un hint en la barra lo explica. Endpoints: `PATCH /admin/users/cohort/bulk` + `POST /admin/users/bulk-action {action: disable|enable|delete}` + `DELETE /admin/users/{id}` (solo si está disabled). El detalle `/admin/users/:id` ahora también expone "Reactivar cuenta" y "Eliminar permanentemente" cuando la cuenta está deshabilitada. Audit `delete_user` agregado a `ALLOWED_ACTIONS`. |

---

## 8.bis Sección: Cargar datos del estudio — RETIRADA (2026-10-18)

> **Estado: retirada del panel** (decisión 63 del PO). Fue una pantalla **nueva en la fase 5** de la reforma (2026-09-14). Lo que sigue la describe como era: queda como registro, y como contrato del servidor mientras su ruta exista.

**Por qué se retiró.** Existía para meter en la base los tres instrumentos de la tesis, que se recogían fuera de la aplicación y llegaban en un CSV. Ahora los cuestionarios del estudio (bienestar antes y después, SUS y la rúbrica de empatía) se pasan y se analizan fuera de la aplicación, con Google Forms: los datos ya no pasan por la base de Mabel, y una pantalla que los sube, y la pestaña que los miraba (§6.6), sobran.

**Qué se retiró del cliente** (2026-10-18, cambio `repaso-del-panel`):

| Pieza | Dónde |
|---|---|
| Página del panel | `frontend/src/pages/admin/StudyImports.tsx` |
| Ruta SPA | `/admin/study-imports` en `App.tsx` (un enlace guardado acaba en el inicio del rol, como cualquier ruta que no existe) |
| Ítem del menú | «Cargar datos del estudio», el tercero del grupo **Datos** en `AdminSidebar.tsx` |
| Miga de pan | su etiqueta en `SECTION_LABELS` de `AdminHeader.tsx` |
| Resumen | la tarjeta «Usabilidad (SUS)»: «Cómo se usa» enseña tres cifras (§3) |
| Comprobación del build | su trozo en `scripts/comprobar-carga-inicial.mjs` |

**En el servidor** (su propio cambio, el mismo día): la ruta `POST /api/v1/admin/study-imports` y su servicio, y la migración 016, que borra las tablas `survey_responses` y `empathy_ratings`. La acción `study_import` salió de `ALLOWED_ACTIONS`: la Bitácora ya no la ofrece en su filtro, y sus filas viejas, hasta la limpieza de los datos de prueba, se pintan con su nombre (§10).

**Ruta (hasta el 2026-10-18):** `/admin/study-imports` — menú lateral, grupo **Datos**, después de «Usuarios».
**Endpoint:** `POST /api/v1/admin/study-imports` (multipart: `file` + `kind` + `dry_run`). El **contrato completo** está en `docs/API_REFERENCE.md` § «Admin · Study Imports»; aquí va la pantalla y las reglas de negocio, sin repetirlo.
**Acceso: solo administrador** (`require_admin`). El revisor clínico ni la ve ni puede llamarla: esta pantalla escribe en las tablas de investigación y puede **sustituir** respuestas ya guardadas, así que no es trabajo suyo.
**Archivos:** `frontend/src/pages/admin/StudyImports.tsx`, la ruta en `App.tsx`, el ítem en `AdminSidebar.tsx` y la etiqueta en `SECTION_LABELS` de `AdminHeader.tsx`. Backend: su router y su servicio de importación, retirados con la migración 016.

**Por qué existe.** Los tres criterios de éxito de la tesis se leen de `survey_responses` y `empathy_ratings`, y hasta esta fase **ninguna de las dos tablas tenía un endpoint que escribiera en ella**. La pestaña «Estudio» de Métricas (§6.6) enseñaba ceros porque no había por dónde meter los datos. Los tres instrumentos se recogen **fuera de la aplicación** —dos encuestas y una rúbrica, rellenadas por personas en una hoja de cálculo—, así que la vía de entrada es la misma para los tres: subir el CSV, ver qué va a pasar, confirmar.

**La página (2026-10-17, cambio `repaso-del-panel`).** Usa el contenedor y la cabecera comunes: con su propio ancho de 1180 px, el título caía 20 px a la derecha del de las demás páginas (DEF-11). Las dos zonas que se desplazan de lado —el ejemplo del archivo y la tabla de las líneas que se van a guardar— son regiones con nombre que reciben el foco (DEF-24): sin eso, quien usa el teclado no alcanzaba el final de una fila. El flujo de dos pasos no cambia. axe en Chromium, sin violaciones (tampoco `scrollable-region-focusable`) ni desplazamiento lateral a 320, 390, 768 y 1440 px.

### 8.bis.1 Los dos formatos

| `kind` | Cabecera exacta | Escribe en | Alimenta |
|---|---|---|---|
| `surveys` — «Encuestas del estudio» | `email,instrument,phase,score,administered_at` | `survey_responses` | «Usabilidad (SUS)» y la comparación de bienestar antes/después |
| `empathy` — «Valoraciones de empatía» | `message_id,score,rater_email,criteria` | `empathy_ratings` | «Respuestas empáticas» (% con 4 o 5 sobre 5) |

La cabecera se compara **por conjunto** —el orden da igual, una hoja de cálculo las reordena sin avisar— pero no admite columnas de más ni de menos. Se prueban tres separadores (coma, punto y coma, tabulador) porque Excel en configuración regional española exporta con `;` y Numbers con tabulador; y se decodifica `utf-8-sig` primero (Excel antepone BOM) y `cp1252` después. Subir el archivo del **otro** formato no produce treinta rechazos idénticos: produce un solo mensaje que dice cuál de los dos hace falta.

La pantalla muestra, para el formato elegido, la cabecera copiable, un ejemplo de filas reales y la ayuda de cada columna. **No hay descarga de plantilla**: la cabecera se copia desde la propia pantalla.

### 8.bis.2 El flujo de dos pasos

1. **Elegir formato y archivo.** Lo que se puede comprobar en el navegador se comprueba antes de molestar al servidor.
2. **Revisar.** Se sube con `dry_run=true`: el backend valida fila a fila y **no escribe nada**. El informe trae **todas** las filas en el orden del archivo, cada una como `create` / `update` / `rejected`, con el número de **línea física** (la que se ve al abrir el CSV en una hoja de cálculo) y el motivo en español.
3. **Confirmar.** El mismo archivo se sube otra vez, con `dry_run=false`.

**No hay estado intermedio**: ni archivo temporal ni «borrador de importación» en sesión. Son ~30 filas; subirlas dos veces cuesta menos que mantener algo que se puede quedar colgado a medias. Las dos respuestas tienen exactamente la misma forma.

**El archivo se procesa entero**, no se para en el primer error, y varias razones de rechazo de una misma fila se devuelven unidas por `; `. **Las filas válidas se escriben todas en una sola transacción**, junto con la fila de bitácora (D-12): si algo falla a mitad no queda media importación.

**Re-importar actualiza, no falla.** Chocar con el UNIQUE (`user_id, instrument, phase` en encuestas; `message_id, rater_id` en empatía) se resuelve como `update`, y el informe lo marca como **«reemplazará»** antes de confirmar. El caso normal es corregir un dato mal tecleado. Al reemplazar una encuesta se conserva `raw_data` a propósito (el CSV no trae las respuestas ítem a ítem, así que sobrescribirla con NULL borraría lo que hubiera cargado otra vía); al reemplazar una valoración, una columna `criteria` vacía significa «no se aportaron criterios», no «bórralos».

### 8.bis.3 Las reglas que gobiernan un rechazo

| Regla | Por qué |
|---|---|
| **Consentimiento de investigación vigente** (alcance `uso_mejora_anon`) | `metrics_service._sus_scores`, `_wellbeing_pair_data` y `EmpathyRatingRepository.stats()` filtran por elegibilidad: guardar la respuesta de quien no consintió sería escribir una fila que ninguna métrica va a leer —un dato perdido en silencio— y además tratada sin base legal (Ley 1581/2012, finalidad). En empatía **el consentimiento que decide es el del estudiante dueño de la conversación**, no el del evaluador |
| **La encuesta es de un estudiante** | Una cuenta de personal con respuestas del estudio entraría en las agregaciones de la tesis como si fuera participante (misma razón por la que §8 excluye al personal de la asignación de cohorte) |
| **Quien aplica la rúbrica es `admin` o `clinical_reviewer`, nunca un estudiante** | La rúbrica es una valoración **externa**: si un estudiante puntuara las respuestas que recibió, dejaría de serlo. La cola retirada imponía lo mismo de facto (`rater_id = current_user.id` bajo `require_admin`) |
| **Coherencia instrumento/fase**: `sus`→`post`, `wellbeing_pre`→`pre`, `wellbeing_post`→`post` | Los dos CHECK de la tabla (`chk_survey_responses_instrument` y `chk_survey_responses_phase`) **no se hablan entre sí**, así que la BD admite la combinación. Y lo del SUS no es solo conceptual: `_sus_scores` promedia **todas** las filas `instrument='sus'` sin mirar la fase, así que un `sus/pre` metería dos puntuaciones de la misma persona en la media del criterio «SUS ≥ 70» — y el UNIQUE no lo impide, porque la fase es distinta |
| **`empathy_rubric` se rechaza en el formato de encuestas** | Lo admite el CHECK de `survey_responses`, pero desde **D-06** la empatía se lee exclusivamente de `empathy_ratings`: esa fila iría a una tabla que nadie consulta. El mensaje remite al formato correcto |
| **Rangos de `score`**: `sus` 0–100 · `wellbeing_*` **0–100 normalizado** · empatía entero 1–5 | `survey_responses.score` **no tiene ningún CHECK**, así que esta validación es la única puerta (el 1–5 de empatía sí lo respalda `chk_empathy_ratings_score`; validarlo aquí convierte un error de BD que abortaría el archivo entero en el rechazo de una sola fila). Lo de bienestar es una **convención adoptada en la fase 5 y dicha en la pantalla**: no hay instrumento de bienestar documentado en ninguna parte del repositorio, y 0–100 cubre normalizada cualquier escala candidata (WEMWBS 14–70, WHO-5 0–100, GHQ-12 0–36); el tamaño del efecto se calcula sobre **diferencias emparejadas**, así que la escala concreta no cambia el resultado mientras el pre y el post usen la misma. Vive en un único diccionario, `_SCORE_RANGES`: si el PO fija otra escala, ese es el sitio que cambia |
| **`administered_at` solo admite `AAAA-MM-DD` o ISO completo** | `14/09/2026` se rechaza a propósito: es ambiguo con `09/14/2026`, y leerlo mal no da error, da un dato falso. Sin zona horaria se ancla a la medianoche de `America/Bogota`, como el resto del panel (§12.4). Una fecha futura también se rechaza |
| **`criteria` solo admite las cinco claves de la rúbrica** | `empathic_tone`, `emotional_validation`, `no_hallucinations`, `constructive_suggestion`, `no_clinical_diagnosis` — idénticas a las de la cola retirada en la fase 2a, para que las valoraciones viejas y las nuevas se lean juntas. Admitir claves libres devolvería al defecto que motivó esta fase: criterios guardados que nadie puede leer después porque cada evaluador los nombró a su manera. La columna puede ir vacía |
| **Duplicados dentro del propio archivo** | La clave la ocupa solo la fila que se va a **escribir**: si una fila anterior se rechazó por otro motivo, la corregida que venga después **no** es duplicado de nada. Lo contrario obligaría a borrar el intento fallido antes de reimportar |

### 8.bis.4 Qué NO hace

- **No crea cuentas.** Un correo sin cuenta en Mabel se rechaza; no se da de alta a nadie.
- **No cambia consentimientos.** Los lee para decidir elegibilidad, y nada más.
- **No asigna cohortes.** No hace falta para ver los datos —desde 2026-09-14 la pestaña «Estudio» no exige cohorte—, pero si quieres comparar grupos, se asignan en §8.
- **No recalcula nada retroactivamente.** Métricas se calcula al consultar: no hay materializaciones que refrescar ni trabajos que lanzar después de importar.
- **No expone `messages.content`** (D-03). El informe enseña la fila del CSV que subió la propia persona, nunca el mensaje valorado; la consulta de mensajes solo trae `role` y el `user_id` del dueño de la conversación. El `message_id` viene en la hoja que se le entrega al evaluador: **no se saca de ninguna pantalla del panel**.
- **No reconstruye la cola de valoración de empatía.** Sigue sin existir (§7); lo que hay es la vía de entrada por archivo.
- **La previsualización no deja rastro.** Solo la confirmación escribe en `audit_logs`.

### 8.bis.5 Bitácora

Al confirmar se escribe una fila con `action="study_import"`, `target_type="study_import"`, `target_id=NULL` y `details={filename, kind, total_rows, created, updated, rejected}`, en la misma transacción que las escrituras (D-12): la acción y su registro viven y mueren juntos. El nombre del archivo lo elige quien sube, así que no entra crudo en `details`: se recorta al nombre base (sin rutas) y a 160 caracteres.

`study_import` está en `ALLOWED_ACTIONS` del backend y también en `ACTION_LABELS` («Importó datos del estudio»), `ACTION_CHIP_STYLES` (chip `--info-50`/`--info-600`) y el `<option>` del `<optgroup>` «Admin» de `frontend/src/pages/admin/AuditLogs.tsx`. Esos tres mapas están escritos a mano, así que una acción nueva en el backend no aparece sola: se pintaría con el identificador crudo en inglés —el `ACTION_LABELS[action] ?? action` evita que rompa— y no se podría filtrar por ella desde el desplegable. Quien añada una acción al backend tiene que tocar los tres.

### 8.bis.6 Límites y errores

| Tope / caso | Valor | Respuesta |
|---|---|---|
| Tamaño del archivo | 1 MiB (`MAX_UPLOAD_BYTES`) | `413` |
| Filas de datos | 2 000 (`MAX_DATA_ROWS`) | `422` |
| Archivo vacío, solo cabecera, no-texto (un `.xlsx` renombrado) o con la cabecera del otro formato | — | `422`, **un solo** mensaje que dice qué archivo hace falta |
| Otra importación escribió las mismas respuestas mientras se validaba | — | `409`; no se guardó nada, basta con volver a previsualizar y confirmar |
| No es administrador | — | `403` |

Los topes existen para que un archivo equivocado (un volcado, un `.xlsx` renombrado) falle rápido y con un mensaje claro en vez de consumir memoria construyendo un informe inmenso. El estudio son 30 participantes.

---

## 9. Sección: Configuración

> Pendiente validación detallada.

Ruta: `/admin/config`
Endpoint: `GET/PUT /api/v1/admin/system-config`
Llaves conocidas (`system_config` table):
- `sos_hotline_numbers` (JSON array de `{name, number}`; `number` con formato `^(\d{3}|\d{7,12})$` — ver §9.2)
- `safety_keywords` (JSON array)
- `sos_severity_threshold` (int, default 4)
- `guardrails_enabled` (bool)
- `llm_provider_active` (el id de una ficha de motor declarada — ver §9.4)

**Cómo se lee (2026-10-17, cambio `repaso-del-panel`).**
- Empieza por un **índice** de las cinco secciones (Consentimiento informado, Detección de riesgo, Líneas de crisis, Modelo de lenguaje y Estado del sistema), enlaces a sus anclas (`#seccion-…`, con `scroll-margin-top`). La página mide 3 400 px, y para llegar a las líneas de crisis había que bajar por el consentimiento y la detección.
- El contenedor y la cabecera comunes: tenía su propio ancho de 1200 px (DEF-11). Cada sección es una tarjeta con borde `--ink-200`, nombrada por su título.
- Un error de carga es `BannerDeError` («Reintentar cargar la configuración»); era una copia con su «Reintentar» a secas.
- **El texto completo** de una versión del consentimiento entra en el orden del tabulador y se llama «Texto completo del consentimiento, versión …» (CAL2-03): un texto más largo que la caja no se podía leer entero sin ratón.
- **Los dos diálogos de la detección** —«Vas a apagar la detección de riesgo» y «Override del bloqueo de estudio»— viven en `components/admin/` (`DisableGuardrailsModal`, `OverrideConfirmModal`) y cumplen el contrato de `useDialogoModal` (C-4): declaraban `aria-modal` sin trampa de foco. Empiezan en la opción segura («Mantener la detección activa», «Cancelar»), no se cierran con Escape mientras se aplica el cambio, y el de apagar devuelve el foco al interruptor: «Aplicar», que lo abrió, se deshabilita al cancelar y el foco se perdía. El botón de confirmar el override es `--warn-700` (el ámbar de Tailwind dejaba el blanco a 2,1:1).
- **El interruptor de la detección** dice su estado con color: verde encendido y el rojo de peligro apagado, porque apagarla no es un estado neutro. No usa la pista `--mabel-600` del resto de interruptores de la marca: encendido y apagado serían dos rojos.
- «Modelo de lenguaje» es `SeccionDelModelo` (cambio `motores-declarados`); aquí solo cambia su contenedor. El `text-warning-700` que ⑬-N4 señalaba dentro ya no existe tras ese cambio.
- **Bajo 640 px** (2026-10-18, lo encontró la matriz de tamaños, §13.9): cada línea de crisis pone el nombre en su propia línea y el número junto a «Eliminar» (`.fila-de-linea-de-crisis`), y «Estado del sistema» apila el nombre de cada fila sobre su valor (`.tabla-de-estado`). La rejilla de tres columnas (nombre, 180 px de número y el botón) y la columna fija de 260 px no cabían, y la sección, que recorta para redondear sus esquinas, escondía «Eliminar» y medio valor sin que la página se desplazara de lado: ni axe ni la comprobación de desplazamiento lo veían.
- Pruebas: `dialogos-de-configuracion.test.tsx` (D1P-M5, M6 y M6b), `consentimiento-en-configuracion.test.tsx` (el índice y el visor, D1P-M2) y los dos casos nuevos de `components/__pruebas__/modales-son-dialogos.test.tsx` (D1P-M3 y M4). axe en Chromium, sin violaciones ni desplazamiento lateral a 320, 390, 768 y 1440 px, también con el texto completo desplegado.

Sección 05, «Estado del sistema»: la fila «Versión de la app» enseña la versión publicada —la de `frontend/package.json`, 1.1.0 desde el 2026-11-03 (decisión 89 del plan de cierre; 1.0.0 desde el 2026-10-17, decisión 26), que Vite pone al compilar como `__APP_VERSION__` y que `backend/tests/test_version_de_la_app.py` ata a `APP_VERSION` del backend— y, al lado, el hash corto del commit con el que se construyó lo que sirve producción («1.1.0 · d0beb8f») (`frontend/src/utils/versionDeLaApp.ts`, tarea 7.4 de `limpieza-previa`, 2026-09-27), o «compilación local» si el build no lo recibió. Sirve para confirmar qué versión está desplegada (`docs/DEPLOY_RUNBOOK.md` §3.7).

### 9.1 Apagar la detección de riesgo (D-29, 2026-09-14)

El texto anterior decía que «si se desactiva, las respuestas no serán filtradas». Es **falso por omisión**: en `guardrails_service.py` tanto `pre_filter` como `post_filter` devuelven `{"risk_detected": False}` **antes de analizar nada**, así que al apagarlo muere también la detección sobre lo que escribe el estudiante y —lo más grave— **no se crea ningún `safety_event`**. El periodo apagado queda como un hueco sin rastro en la base: un estudiante en crisis no generaría ni intervención ni registro.

Dos capas nuevas, ambas solo en el sentido peligroso (encender es volver al estado seguro y no debe estorbar):

- **`DisableGuardrailsModal`** — confirmación explícita que nombra las dos consecuencias («Nadie se entera» / «No queda ningún registro»). El foco arranca en «Mantener la detección activa»: la opción segura es el default, no la destructiva. Cuando el **bloqueo de estudio** está activo, este modal **absorbe** la confirmación de override (bloque extra + cabecera en el `PATCH`) en vez de encadenarse con `OverrideConfirmModal`: son dos preguntas sobre la misma acción, y encadenarlas entrena al admin a aceptar sin leer.
- **Aviso persistente** — mientras el servidor tenga la detección apagada, encabeza la sección en cada visita, con **«Apagada desde:»** leído de `system_config.guardrails_enabled.updated_at`. Se apoya en el estado del servidor y no en el borrador local, para no gritar por un cambio sin aplicar, y vive **fuera** del bloqueo de estudio: su botón de reactivación sigue siendo pulsable con el bloqueo puesto, porque quedar encerrado en el estado inseguro sería lo peor de los dos mundos.

### 9.2 Las líneas de crisis son lo que Mabel dice en voz alta (2026-09-17)

Había dos listas de teléfonos que nadie mantenía a la vez: la de esta sección, que alimenta el panel SOS del estudiante, y la que Mabel nombraba, escrita dentro del system prompt del modelo («Línea 123, Línea 106, Línea 155»). Un estudiante al que Mabel le decía «llama a la 123» abría el panel SOS y esa línea no estaba.

Desde 2026-09-17 el panel es la **única** fuente: lo que se escriba en `sos_hotline_numbers` es lo que el modelo recibe y, por tanto, lo que Mabel puede nombrar ante una crisis. Dos consecuencias para quien edita aquí:

- **Lo que se escribe se dice en voz alta.** Un nombre mal escrito o un número desactualizado no se queda en la pantalla del panel SOS: viaja al prompt.
- **Un número que no esté aquí no llega al estudiante** (2026-10-18, decisión 55 del PO). Si Mabel da un teléfono o una línea que no está en esta lista ni en el respaldo nacional (abajo), la envoltura de salida corta esa oración antes de mostrarla y dice en su lugar «Para no darte un número equivocado, pulsa el botón SOS: ahí están las líneas de ayuda.» (`docs/BACKEND_SERVICES.md` §4.6). Para que Mabel pueda dar el número de Bienestar, tiene que estar aquí.
- **El formato admite líneas cortas.** `^(\d{3}|\d{7,12})$`: tres dígitos (123, 106, 141, 155) o de siete a doce. Antes el mínimo era siete, así que ninguna línea corta se podía guardar. El tramo de 4 a 6 dígitos se sigue rechazando a propósito — en Colombia no hay números de esa longitud, ahí solo caen erratas. El editor de esta sección aplicó hasta el 2026-09-26 su propia regla, de 7 a 12, y el panel SOS otra: ver §9.2.bis.

Las entradas que no se puedan marcar se descartan antes de llegar al modelo (la línea de Bienestar UMB lleva `POR_DEFINIR` desde la migración semilla). Si no queda ninguna usable, o la lectura falla, se usa un respaldo nacional fijo —**Línea 106** (apoyo psicológico), **Línea 123** (emergencias) y, desde el 2026-09-26, **Línea 155**—, el mismo que el panel SOS del frontend: una pantalla de crisis nunca se queda sin líneas, y el prompt tampoco. La regla al tocarlo es que sean **líneas cortas nacionales**: tres dígitos, gratuitas, 24/7, sin depender de que nadie mantenga vivo un 018000. Hasta el 2026-09-19 el respaldo eran dos números largos que nadie verificó; con el panel vacío eran lo único que veía un estudiante en crisis.

El system prompt del fine-tune **no se toca** (está entrenado a ese string exacto); los números se le añaden por el turno del usuario. Detalle: `docs/BACKEND_SERVICES.md` §2.5 y `docs/MODEL_TRAINING.md`.

### 9.2.bis Una sola regla de número marcable, y un respaldo con lo que Mabel nombra (2026-09-26)

Cambio `seguridad-del-estudiante`. Había tres reglas de qué número se puede marcar:

| Dónde | Regla hasta el 2026-09-26 |
|---|---|
| Backend, al guardar (`_PHONE_RE`) y al leer para el chat (`_LINEA_MARCABLE_RE`) | 3 dígitos, o de 7 a 12 |
| Editor de esta sección | de 7 a 12 |
| Panel SOS del estudiante | 7 o más |

Con la lista que decidió el PO (123, 106, 155 y Bienestar UMB), Mabel nombraba las cuatro y el panel SOS enseñaba solo la de Bienestar, y el editor no dejaba guardar ninguna línea de tres dígitos. Ahora las tres piezas aplican la misma regla —**3 dígitos, o de 7 a 12, solo dígitos 0-9**—: el frontend desde `utils/lineasMarcables.ts` y el backend con sus dos expresiones, y las dos suites recorren la misma tabla de casos (`frontend/src/utils/__pruebas__/lineas-marcables.casos.json`).

- **El editor** enseña la regla encima de las filas y la enlaza a cada campo de número (`aria-describedby`). El error de un campo dice «Solo dígitos: 3, o de 7 a 12.». La regla es **de formato**: que la línea exista y sea la correcta lo comprueba quien la guarda, contra su fuente oficial, y la ayuda lo dice.
- **El panel SOS** lee la configuración igual que el chat: descarta lo que no es una entrada, lo que no tiene nombre y lo que no se puede marcar, y recorta los espacios. Si leyeran distinto, Mabel podría nombrar una línea que el panel no enseña.
- **Qué es un espacio**, igual en los tres sitios (validación de ⑦, C6): la unión de lo que recortan Python y JavaScript. Hasta entonces el panel SOS recortaba U+FEFF y el chat no, y el chat recortaba U+0085 y U+001C-U+001F y el panel no: por la API se podía guardar una línea cuyo nombre era solo un U+FEFF, que Mabel usaba y el panel descartaba. El validador rechaza ahora ese nombre, el editor recorta nombre y número con la misma definición al guardar, y la tabla común tiene los casos.
- **Solo 0-9.** En Python `\d` casaba también con «１２３» o «١٠٦»: por la API se podían guardar, Mabel los nombraba y el panel SOS no los enseñaba, porque un enlace `tel:` no los marca. El backend usa ahora `re.ASCII`.
- **El respaldo** pasa a **106, 123 y 155**, en ese orden y con el mismo nombre en el chat y en el panel. El prompt fijo del fine-tune nombra la 155, y con la configuración vacía (producción desde el 2026-09-18) Mabel podía derivar a una línea que el panel no tenía. La 155 es la línea nacional de orientación a mujeres víctimas de violencia de la Policía Nacional, no una de crisis de salud mental: desde el 2026-09-26 va rotulada «Línea 155 — Mujeres víctimas de violencia» en los dos respaldos y en el bloque SQL de producción (decisión del PO), y Bienestar confirma los rótulos. Para las métricas: un `redirect_shown` con el respaldo registra en `lines_shown` tres líneas en vez de dos.
- **Las líneas de producción** (123, 106, 155 y la de Bienestar UMB, cuando llegue su número) se guardan desde esta sección, por decisión del PO del 2026-09-26. De respaldo, si el panel no se puede usar, queda `backend/scripts/lineas_de_crisis_de_produccion.sql`: un solo bloque con ensayo, que ejecuta el PO y que deja la misma fila `change_config` que el panel. Aborta mientras el número de Bienestar sea el marcador.

Pruebas: `backend/tests/test_lineas_de_crisis_en_el_prompt.py` (`TestReglaMarcable`, `TestCoherenciaConElPanel`) y, en el frontend, `utils/__pruebas__/lineas-marcables.test.ts`, `components/sos/__pruebas__/panel-sos-lineas.test.tsx`, `pages/admin/__pruebas__/editor-de-lineas-sos.test.tsx` y `components/__pruebas__/respaldo-de-crisis.test.ts`.

### 9.3 Publicar un consentimiento: dos guardas (2026-09-17)

`POST /admin/consent-versions/{id}/publish` rechaza con **422** en dos casos:

- **Cuerpo de menos de 500 caracteres** (`BODY_TOO_SHORT`). Viene del hallazgo del 2026-09-14: la versión activa en producción era `v2.0` y su cuerpo entero decía «bla bl bla», con seis personas ya firmándolo.
- **Marcadores sin rellenar** (`HAS_PLACEHOLDERS`, nuevo). Un texto con `[NOMBRE DEL INVESTIGADOR]` o `[ACTA N.º Y FECHA]` pasa de sobra los 500 caracteres, así que el mínimo de longitud no lo ve: el defecto que llega a producción no es un consentimiento corto sino uno largo con huecos. El mensaje **nombra los marcadores encontrados**. «[sic]» y «[1]» no cuentan — el patrón exige mayúsculas y cuatro caracteres.

Ninguna de las dos afecta al **borrador**: se sigue pudiendo guardar un documento a medio escribir (mínimo 10 caracteres), porque subir ese suelo empujaría a redactarlo fuera de la herramienta. Lo que se bloquea es publicar. Y si la publicación se rechaza, la versión activa anterior **no se toca**: un rechazo nunca deja a los estudiantes sin consentimiento vigente que aceptar.

### 9.4 Modelo de lenguaje: las fichas declaradas (2026-10-17, cambio `motores-declarados`)

**Qué es.** Cada motor que la plataforma sabe usar es una **ficha declarada en el código** del servidor (`backend/app/services/llm/motores.py`; adicional 2 del PO): su adaptador, su dirección, su modelo, de qué variables sale su clave, su prompt, sus topes, su ventana de contexto, cómo se le apaga el razonamiento oculto, sus tiempos de espera y los nombres que el filtro de identidad no le deja decir. Hoy hay dos: **Mabel-Gemma4 v1** (el fine-tune en Modal, el motor del estudio) y **Gemini** (el respaldo). La sección **enseña las fichas y deja elegir cuál responde**; las fichas no se editan desde el panel, a propósito: dirección, modelo, clave y topes son del código y del entorno del servidor.

**Qué se ve** (componente `frontend/src/components/admin/SeccionDelModelo.tsx`, que `Config.tsx` monta en la tarjeta 04; las otras cuatro tarjetas viven en `frontend/src/components/admin/config/` desde el 2026-11-03, `docs/FRONTEND_COMPONENTS.md`):

- **Una tarjeta por motor declarado**, con su nombre, su descripción, el adaptador, el modelo y si su clave está configurada. La del motor que responde lleva el filo rojo y «Responde ahora». Las demás, un botón «Activar «…»».
- **La ficha entera del motor activo**: modelo, dirección (o «sin dirección propia» con el SDK de Gemini), clave enmascarada, espera por petición, plazo del arranque en frío, topes, ventana de contexto (y a cuánto se recorta lo que se manda), cómo se apaga el razonamiento oculto, si el prompt es fijo o admite anexos, y los nombres que no le deja decir. Donde un valor sale de una variable de entorno, se dice cuál (`de LLM_MODEL`): cambiarla pide reiniciar el servidor. El prompt de sistema, plegado («Ver el prompt de sistema»).
- **La prueba de conexión** del motor activo (`POST /admin/config/llm/test`), con la última prueba y el aviso si se hizo contra otro modelo.

**Cambiar de motor.** El botón manda el id de la ficha a `PATCH /admin/config/llm_provider_active`, que solo acepta ids declarados, y vale desde el próximo mensaje de cada conversación. Si la ficha declara un aviso, se pregunta antes en un diálogo (`ConfirmModal`): con Gemini, que los mensajes de los estudiantes salen hacia la API de Google, que es de pago y necesita `GEMINI_API_KEY`. Hasta el 2026-10-17 era un `window.confirm` con ese texto escrito en el cliente. El aviso de éxito dice «Motor activo: <nombre>. Aplica al próximo mensaje.».

**El cliente no conoce ningún motor.** Todo lo que pinta llega de `GET /admin/llm-info` (`engines`), y el chip del Resumen pinta el nombre que manda `/llm/health` (`provider_label`). Hasta el 2026-10-17 la sección tenía los dos motores escritos a mano (dos botones fijos, la tabla de nombres del chip), y un tercero obligaba a tocar el cliente; `backend/tests/test_motores_declarados.py` falla si vuelve a pasar.

**ARQ3-02, arreglado.** La ficha del activo sale entera de UNA ficha. Antes, el modelo salía del motor activo y la dirección, el tiempo y la clave de la variable `LLM_PROVIDER`: con Gemini activo en la base y `openai_compat` en el entorno, el panel enseñaba el modelo de Gemini con la dirección y el tiempo de Modal. Se fue también la nota que pedía revisar que `LLM_BASE_URL` apuntara a Modal: ahora la ficha dice a dónde apunta.

**Un motor sin configurar no se elige** (2026-10-18). Si al servidor le falta lo que la ficha necesita —hoy, una `LLM_BASE_URL` de verdad para la de Mabel, vacía por defecto—, el cambio responde con un error de validación que dice qué falta (««Mabel-Gemma4 v1» no está configurado en este servidor: falta LLM_BASE_URL.»), y el aviso del panel lo enseña; `GET /admin/llm-info` lo trae en `missing` de cada ficha. Si la base lo tenía activo, responde el motor de `LLM_PROVIDER`, y la tarjeta que dice «Responde ahora» es la de ese: el panel enseña el que de verdad responde. La tarjeta todavía no dice «sin configurar» antes de pulsar.

**Para añadir un motor**: `docs/COMO_CONECTAR_OTRO_MODELO.md`.

Pruebas: `frontend/src/components/admin/__pruebas__/seccion-del-modelo.test.tsx` (7, axe incluido), `frontend/src/components/chat/__pruebas__/chip-con-el-nombre-de-la-ficha.test.tsx` (3), `frontend/e2e/motores-declarados.spec.ts` y, en el servidor, `test_motores_declarados.py` y `test_gemini_de_respaldo.py`.

---

## 10. Sección: Logs (auditoría) — en pantalla, «Bitácora»

**Ruta:** `/admin/logs`
**Endpoints:**
- `GET /api/v1/admin/logs` (paginado, filtros: `actor_id`, `actor_role`, `action`, `from`, `to`)
- `GET /api/v1/admin/logs/export.csv`

**Código:** `backend/app/routers/admin/audit_logs_router.py` + `backend/app/repositories/audit_log_repository.py`. El router lleva sus propios helpers (`_mask_email`, `_resolve_actor_filter`, `_resolve_actor_emails`) y los seudónimos del CSV salen de `app/core/anonimizacion.py`. Lo único que delega es **qué puede ver el administrador de cada fila**: `services/admin/bitacora_para_el_administrador.py` (R-1, 2026-09-22, §10.4.bis). No hay otro servicio de bitácora — esta ficha citó uno hasta el 2026-09-14 que nunca existió, y un helper `_sha16` que se retiró con el paso a HMAC el 2026-09-21.
**Fuente:** tabla `audit_logs`. Sin edición ni borrado desde la aplicación, pero **no inmutable**: dos reescrituras deliberadas y un borrado, el de la limpieza de los datos de prueba antes del estudio, ver §10.6.

### 10.1 Schema (post-Evolución 007, 2026-05-22)

```sql
CREATE TABLE audit_logs (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id     UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_role   TEXT NOT NULL DEFAULT 'admin'
               -- +'clinical_reviewer' desde la migración 014 (D-29)
               CHECK (actor_role IN ('admin', 'student', 'system', 'clinical_reviewer')),
  action       TEXT NOT NULL,
  target_type  TEXT,
  target_id    UUID,
  detail       JSONB,
  ip_address   TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_audit_logs_actor_time  ON audit_logs(actor_id, created_at DESC);
CREATE INDEX idx_audit_logs_action_time ON audit_logs(action, created_at DESC);
CREATE INDEX idx_audit_logs_role_time   ON audit_logs(actor_role, created_at DESC);
```

- `actor_id ON DELETE SET NULL`: el log sobrevive a la eliminación del usuario.
- `actor_role`: distingue acciones administrativas, de estudiante, y eventos del sistema.

### 10.2 Catálogo de acciones registradas

#### Acciones de **admin** (originadas en el panel)

| Acción | Cuándo se registra | `details` típico |
|---|---|---|
| `login` | Admin inicia sesión exitosamente | `{role, remember_me}` |
| `view_user` | Admin abre la ficha de un usuario (panel lateral de `/admin/users`) | — |
| `disable_user` | Admin deshabilita una cuenta | `{reason}` |
| `enable_user` | Admin reactiva una cuenta | `{previous_reason}` |
| `update_cohort` | Admin asigna o limpia el grupo **en bloque** (`POST /admin/users/cohort`) | `{old, new, bulk: true}` |
| `change_config` | Admin modifica `system_config` (`{key, old_value, new_value}`, más `override: true` si anuló el candado del estudio). Por herencia, la misma acción registra las versiones del consentimiento (`target_type=consent_version`), la prueba de conexión del modelo (`gemini_test`) y **la asignación de grupo desde la ficha** (`target_type=user_cohort`, `{old, new}`) | según el origen |
| `review_report` | Admin cambia estado de un reporte | `{status, notes, previous_status}` |
| `review_safety_event` | Admin triagea un safety event | `{status, notes}` |
| `export_data` | Admin descarga un CSV | `{resource, filters, rows}`. En la exportación de la bitácora, `filters.actor_count` dice a cuántas cuentas resolvió el filtro «Actor» (`null` = sin filtro, `0` = no encajó nadie) y `filters.actor_ids` cuáles, **solo si son 10 o menos** —con una letra encajan casi todas—; nunca lo tecleado, que hasta el 2026-09-22 se guardaba tal cual, casi siempre un correo (R-1) |
| ~~`empathy_rate`~~ / ~~`empathy_rate_updated`~~ | **Retiradas** con el módulo de Calificación empatía (§7, 2026-09-13). Ya no se emiten ni están en `ALLOWED_ACTIONS`. Las filas históricas siguen visibles en la tabla de Logs con la acción en crudo. | — |
| `delete_user` | Admin elimina permanentemente una cuenta deshabilitada (multi-select bulk o `/admin/users/{id}` action). Desde el 2026-09-22 el borrado limpia además la bitácora del estudiante, igual que cuando la persona borra su cuenta (§10.6); esta fila no la toca | `{email_masked, reason}` |
| ~~`update_system_config`~~ | **Retirada** el 2026-09-27 (`limpieza-previa`, MUE2-05). Nada la escribió nunca: los cambios de `system_config` se registran como `change_config`. El filtro la ofrecía, así que elegirla daba cero filas. En producción no había ninguna (consultado el 2026-09-24 y el 2026-09-27). | — |
| `grant_clinical_reviewer` | Admin concede el rol de revisión clínica (`PATCH /admin/users/{id}/role`), o da de alta una cuenta de revisión clínica (`POST /admin/users/clinical-reviewers`, desde el 2026-10-17) | `{reason, previous_role}`; en el alta, `{reason, previous_role: null, new_account: true}` |
| `profile_updated` | Admin rectifica el correo de un estudiante (`target_type=user_email`). La misma acción la escribe el estudiante al cambiar su nombre visible | `{reason, anterior_masked, nuevo_masked}`; hasta el 2026-10-17 llevaba también `institucional` |
| `revoke_clinical_reviewer` | Admin retira el rol y la cuenta vuelve a `student` | `{reason, previous_role}` |
| `study_import` | Admin **confirma** una importación de los instrumentos del estudio (`dry_run=false`, §8.bis). La previsualización no se registra: no toca nada | `{filename, kind, total_rows, created, updated, rejected}` **Retirada el 2026-10-18** (decisión 63): salió de `ALLOWED_ACTIONS` y del filtro; sus filas viejas se pintan con su nombre hasta la limpieza. |
| `limpieza_de_datos_de_prueba` | **No la escribe el panel**: la escribe a mano `backend/scripts/limpieza_de_datos_de_prueba.sql`, que el PO ejecuta en producción justo antes del estudio (decisión 5, `docs/DEPLOY_RUNBOOK.md` §7.ter). Firmada por la cuenta de administración que lo ejecuta (`actor_role='admin'`, su `actor_id`), sin destino y sin IP; el ensayo no la escribe, ni una repetición que ya no encuentra nada que borrar. Es la única huella de la limpieza, y la propia limpieza la conserva si se repite. Se pinta «Limpió los datos de prueba»; no tiene todavía opción en el filtro «Acción» ni chip propio | `{filas_borradas: {tabla: n}}`, una cifra por cada una de las 13 tablas de las que borra: ningún dato personal (`_CLAVES_SIN_DATOS_PERSONALES`) |

#### Acciones de **estudiante** (originadas por el propio usuario)

| Acción | Cuándo se registra | `details` típico |
|---|---|---|
| `user_register` | Estudiante crea su cuenta | `{email_masked}` |
| `user_login` | Estudiante inicia sesión exitosamente | `{remember_me}` |
| `user_delete` | Estudiante elimina su cuenta (`DELETE /users/me`). El audit se emite ANTES del hard DELETE; tras el DELETE, `actor_id` queda NULL por el FK SET NULL. Desde 2026-09-17 la fila se escribe **sin `details` y sin IP**, y en la misma transacción se anonimizan las filas anteriores de esa persona (correo, nombres e IP) — ver `docs/DATA_RETENTION_POLICY.md` §3.1 | — |
| `consent_granted` | Estudiante acepta el consentimiento informado | `{scope, version_id}` |
| `consent_revoked` | Estudiante revoca su consentimiento | `{scope}` |
| `password_reset_requested` | La cuenta solicita reset (fail-soft anti-enumeration: si el email no existe, NO se loguea para no filtrar existencia). Desde el 2026-10-17 la firma con el rol de la cuenta: también la escribe el personal, y hasta ese día salía como `student` | `{email_masked}` (en claro, `{email}`, hasta el 2026-09-22 — R-1) |
| `password_reset_completed` | La cuenta completa el reset con token válido, con su rol (desde el 2026-10-17): la primera acción de una cuenta de revisión clínica dada de alta es esta | — |
| `history_toggle_off` | Estudiante apaga `save_history`. El service ramifica por scope: si `solo_uso` → hard delete; si `uso_mejora_anon` → soft hide masivo de sesiones existentes. | `{affected_sessions, scope, behavior}` |
| `history_toggle_on` | Estudiante enciende `save_history` (sesiones nuevas nacen visibles; las soft-hidden previas NO se re-exponen) | `{}` |
| `session_hidden` | Estudiante oculta una sesión individual del sidebar | `{reason: 'user_per_session'}` |
| `session_deleted_hard` | Estudiante hace hard DELETE de una sesión individual | `{messages_deleted}` |
| `user_messages_hard_delete` | Estudiante elimina TODAS sus conversaciones (preserva cuenta) desde Ajustes → Mis datos → «Borrar todas mis conversaciones», escribiendo CONFIRMAR. **Hasta el 2026-10-17 la ruta no tenía botón**, así que esta acción (filtro «Eliminó todo el historial» de la Bitácora) no podía devolver ninguna fila | `{sessions_deleted, messages_deleted}` |
| `session_rated` | Estudiante califica una sesión cerrada con HeartRating (upsert en `session_ratings`, Evo 011) | `{rating, previous_rating}` |

La conversación de `session_hidden`, `session_deleted_hard` y `session_rated` no va en `details`: va en `target_id`, y el listado y el CSV de la bitácora se la ocultan al administrador (R-1, §10.4.bis). Hasta el 2026-10-13 esta tabla decía que `details` llevaba un `session_id`. El código nunca lo escribió, y añadirlo para «alinearse» con el documento reabriría la vía que R-1 cerró (SEG3-03).

#### Acciones del **revisor clínico** (D-29, mig 014)

| Acción | Cuándo se registra | `details` típico |
|---|---|---|
| `view_student_identity` | El revisor abre la cola de eventos y la respuesta revela al menos una identidad. **Una fila por consulta**, no por evento. No se registra si no se reveló ninguna | `{event_ids, student_ids, count, filters}` |
| `review_safety_event` | El revisor triagea un evento — misma acción que el admin, distinguida por `actor_role` | `{status, notes}` |
| `view_student_identity` | El revisor abre la ficha de un estudiante (`GET /admin/users/{id}`), desde el 2026-09-26 (SEG-10). Hasta entonces esta lectura quedaba como `view_user` | `{source: "user_detail"}` |
| `view_user` | El revisor abre la ficha de una cuenta de personal, que no le revela el correo | — |
| `user_login` | El revisor inicia sesión. Se queda en `user_login` y no en `login` a propósito: para el filtro heredado `action=login` significa «sesión de administrador», y mezclarlas ampliaría en silencio lo que ese filtro responde. **El rol, no la acción, es el discriminador** | `{role, remember_me}` |

#### Eventos de **sistema** (sin actor humano identificable)

| Acción | Cuándo se registra | `details` típico |
|---|---|---|
| `grant_admin` | El seed (`scripts/seed_admin.py`) crea la cuenta de `ADMIN_EMAIL` o asciende a administradora una que ya existía (desde el 2026-10-17, decisión 17c del PO). `actor_role='system'`, `actor_id = NULL`, destino la cuenta. Una cuenta que ya era administradora no escribe nada | `{source: "seed_admin", previous_role, new_account}` |
| `user_login_failed` | Login con credenciales inválidas. `actor_id = NULL`. NO incluye password ni hash. Desde el 2026-09-22, `target_id` = **la cuenta a la que se intentó entrar**, si existe: es lo que permite limpiar la fila si esa cuenta se borra, porque ya no hay correo en claro por el que encontrarla. El correo se busca normalizado —minúsculas, sin espacios— desde el mismo día, así que «Ana.Perez@…» también queda anotado. La cuenta la dice `AuthService.login` al fallar (`CredencialesInvalidas`), que ya la tenía cargada. Un intento hecho **antes de registrarse** no tiene cuenta que anotar: si esa cuenta se borra después, su IP y su inicial enmascarada se quedan | `{email_masked}` (en claro, `{email}`, hasta el 2026-09-22 — R-1) |

### 10.3 Filtros disponibles en `/admin/logs`

| Filtro | Tipo | Notas |
|---|---|---|
| **Actor (correo o ID)** | input texto | **Desde el 2026-09-14 busca de verdad por correo** (fase 4). Un texto que parsee como UUID filtra por ese id exacto; cualquier otra cosa se resuelve contra `users.email` por `ILIKE '%texto%'`, así que un fragmento vale. Antes el parámetro estaba tipado `uuid.UUID` en el backend mientras el campo se anunciaba como «admin@umb o uuid»: **teclear una letra devolvía 422**, y ese 422 (con `detail` como array de objetos) llegaba a un nodo de texto de React y dejaba el panel entero en blanco. Una búsqueda sin coincidencias devuelve **cero** filas, no la bitácora entera. El campo se retrasa 350 ms antes de consultar — es el único de texto libre, y sin eso escribía una consulta por pulsación. |
| **Rol** | select | `Todos / Admin / Estudiante / Revisión clínica / Sistema`. Mapea a `actor_role`. `clinical_reviewer` **tuvo que añadirse también al `Literal` del backend** (D-29): mientras no estuvo, el filtro devolvía 422 justo en la consulta que responde «quién consultó la identidad de qué estudiante». |
| **Acción** | select agrupado | `<optgroup>` por origen: Admin / Estudiante / Revisión clínica / Sistema, con etiquetas legibles («Consultó identidad de estudiante», «Concedió rol de revisión clínica»…). El chip de `view_student_identity` es el único en rojo sólido (`danger-600`). **Las opciones están escritas a mano en el JSX**, no derivadas de `ALLOWED_ACTIONS`: una acción nueva en el backend no aparece aquí sola. Desde el 2026-09-27 (MUE2-05) dos pruebas vigilan que ninguna opción salga siempre vacía, como salía «Actualizar config»: `filtro-de-acciones-de-la-bitacora.test.tsx` falla si el filtro ofrece una acción que no está en `ALLOWED_ACTIONS`, y `test_vocabulario_de_la_bitacora.py` si una acción de ese vocabulario no tiene quien la escriba. **Defecto conocido** (medido el mismo día): cuatro acciones que sí se escriben —`delete_user`, `password_changed`, `profile_updated` y `session_rated`— no están en el filtro ni en `ACTION_LABELS`, así que no se puede filtrar por ellas y sus filas se pintan con el identificador en inglés. **Otro, antiguo** (desde el 2026-05-20, anotado en la revisión del grupo 7): la asignación de grupo desde la ficha escribe `change_config` (`target_type=user_cohort`) y no `update_cohort`, que solo escribe la asignación en bloque; el filtro «Asignar grupo» no la encuentra, y aparece bajo «Cambio de config». Las filas están; cambiar la acción es decisión del PO, y las viejas seguirían como están. |
| **Desde / Hasta** | date range | Acotación temporal (TIMESTAMPTZ). Corta el día en Bogotá desde el 2026-10-17, en el listado y en el CSV, como la cola de eventos (`core/fechas.py`, `inicio_del_dia_en_bogota` y `fin_del_dia_en_bogota`); hasta entonces lo cortaba en UTC, a las 19:00 de Bogotá, y una acción de las 21:00 salía al pedir el día siguiente y no el suyo. |

**Orden total (PER2-03, 2026-09-26)**: el listado y el CSV ordenan por `created_at DESC, id DESC`. Antes solo por `created_at`, y las filas con la misma marca de tiempo —todas las de una acción en bloque, porque `now()` en PostgreSQL es la hora de inicio de la transacción— no tenían un orden estable entre páginas. El CSV, que recorre la bitácora de 100 en 100, repetía unas y perdía otras: en la reproducción contra el Postgres local, 250 filas con la misma hora dieron 134 distintas, 116 repetidas y 116 ausentes. Con el desempate salen las 250, una vez cada una. Además, **la exportación fija un corte al empezar** (revisión del 2026-09-26), el mismo en todas las páginas: sin él, cada fila que se escribía mientras se exportaba entraba arriba y desplazaba las páginas siguientes, repitiendo una fila en cada frontera. Solo se escapa una transacción que empezó antes del corte y confirma durante la exportación, si su clave ya quedó atrás. **Por clave (E-4, 2026-10-17, cambio `rendimiento`)**: la exportación ya no recorre las páginas del listado con `OFFSET`. Lee la bitácora en lotes de 500 filas, cada uno a partir de la clave `(created_at, id)` de la última fila del anterior y desde el mismo corte, sin contar filas, y **suelta la conexión entre lote y lote** (`commit()` tras leer cada uno y antes de emitir sus filas: una descarga lenta ya no mantiene ocupada una conexión del pool). Con 100 000 filas pasó de 52 s a 5 s en la medición local (PostgreSQL 18.1); el archivo sale idéntico byte a byte. El listado de la interfaz conserva sus páginas numeradas y su total. Pruebas: `backend/tests/test_orden_de_la_bitacora.py` (el corte), `test_exportaciones_sin_offset.py` (sin `OFFSET` ni recuento, y la clave), `test_exportacion_suelta_la_conexion.py` y `tests/postgres/test_exportaciones_por_clave.py` (entera con marcas iguales, y byte a byte). El mismo desempate por `id` tienen desde ese día los listados de Reportes y Usuarios (`test_orden_total_de_los_listados.py`); la cola de crisis ya lo tenía.

Botón **Exportar CSV** respeta los filtros activos (los IDs se seudonimizan con HMAC-SHA256[:16] y clave del despliegue, per D-08; desde el 2026-09-22 en el espacio propio de la bitácora, y con `oculto` en el destino de las fichas que abre el revisor — §10.4.bis).

### 10.4 Renderizado de cada fila

| Columna | Contenido |
|---|---|
| **Fecha / hora** | `created_at` formateado `dd/mm/aaaa hh:mm:ss` zona local, sin partir (se leía «09:40:33 p. / m.») |
| **Actor** | `actor_email_masked` o `actor_id.slice(0, 8)`. Para `system` muestra "— (sistema)". |
| **Rol** | `ChipDeRol`, el mismo de todo el panel: administración en el rojo de marca, estudiante en azul, revisión clínica en ámbar y sistema en gris. Hasta el 2026-10-17 Usuarios pintaba administración en gris (⑬ CON2-01b) |
| **Acción** | `Chip color`, con etiqueta legible y el color de su familia (rojo destructivo, verde positivo, ámbar cambio…); la consulta de la identidad de un estudiante es la única rellena (`alerta`). Tenían su propia base de píldora (`chipStyle`) |
| **Detalle** | `target_type:target_id_truncado` + primera key/value de `details` (truncado a 80 chars) |
| **IP** | `ip_address` o `—`. Es la del proxy, no la del estudiante: Cloudflare y Railway van delante, y todas las IP de producción caen en 100.64.0.0/10 (medido el 2026-09-23) |

Click en la fila expande detalle completo (JSON pretty + grilla con Código, Actor, Rol, Destino, IP); el JSON es una región que recibe el foco, porque se desplaza de lado. Por debajo de 900 px de contenedor cada registro es una tarjeta, con su acción de título (2026-10-17, cambio `repaso-del-panel`); la página usa el contenedor y la cabecera comunes, y la línea de resultados no se pinta sin datos. Pruebas: `rol-en-el-panel.test.tsx` (D1P-M14); axe en Chromium sin violaciones ni desplazamiento lateral a 320, 390, 768 y 1440 px con un registro desplegado.

### 10.4.bis Lo que el administrador NO ve de cada fila (R-1, 2026-09-22)

`GET /admin/logs` devolvía `details` y `target_id` tal como se escribieron. Por ahí el administrador técnico recuperaba lo que D-29 le niega en todas las demás pantallas: la lectura de la cola que hace la revisión clínica guarda `student_ids` y `event_ids`, y cada ficha que abre el revisor tiene al estudiante como destino. Con los UUID que `GET /admin/users` le da, eso reconstruía «esta persona ↔ este evento de riesgo» sin tocar una ruta del rol clínico y sin dejar rastro. Además llegaban correos en claro (D-04).

Desde el 2026-09-22 cada fila pasa por `fila_para_el_administrador` (`services/admin/bitacora_para_el_administrador.py`) antes de serializarse:

| En la base | Lo que llega al panel |
|---|---|
| `view_student_identity` con `{event_ids, student_ids, count, filters}` | `{count, student_count, filters}`: cuántos eventos y cuántas personas vio, y con qué filtros; no cuáles |
| Ficha abierta por un `clinical_reviewer` (`target_type = user`, destino ≠ él mismo) | `target_id: null` y `target_hidden: true`, un campo propio de `AuditLogItem` —no una clave de `details`, que podía chocar con una real—. La columna Detalle y el detalle expandido pintan `user:oculto`, no `user` a secas, que parecería una fila sin destino |
| Lo que el revisor hace sobre **su propia** cuenta (iniciar sesión, pedir una contraseña o cambiarla) | sin ocultar: su destino es él mismo, no un estudiante. Ocultarlo pintaría `user:oculto` en cada inicio de sesión |
| Una sesión que un estudiante valora, oculta o borra (`session_rated`, `session_hidden`, `session_deleted_hard`) | `target_id: null` y `target_hidden: true` (`session:oculto`). La cola de crisis le enseñaba al administrador los ocho primeros caracteres de la sesión de cada evento, y con la sesión de destino de estas filas casaba estudiante ↔ evento sin exportar nada. Desde el 2026-10-13 la cola ya no se los enseña (`eventos-sueltos`, §4); el destino sigue oculto por si otra salida volviera a darle la conversación. Se ve qué hizo y cuándo; qué sesión, no (decisión del PO del 2026-09-22) |
| Un valor que es, entero, un correo, a cualquier profundidad | enmascarado, `a***@dominio` |
| Cualquier valor bajo la clave `email`, tenga forma de correo o no | enmascarado: 3 de los 41 logins fallidos antiguos de producción guardaban ahí algo que no lo era (medido el 2026-09-22) |
| La nota de una revisión de evento (`review_safety_event`, clave `notes`) escrita por revisión clínica | `notes_present: true` o `false`, sin el texto (R3-2, 2026-10-13). Quien atiende a una persona la nombra al anotar. La que escribió un administrador al marcar él un evento sí sale: es suya. Una nota cuyo texto se retiró (SEG-09b, 2026-10-17) sigue dando `notes_present: true`, y la marca `note_purged_at` no sale: se retira también al borrar la cuenta, y si la fila cambiara diría de quién era el evento |
| Un texto que **menciona** un correo —la nota de un reporte, por ejemplo— | sin tocar: lo escribió una persona, y enmascararlo a medias sería peor |

El administrador conserva lo que necesita para supervisar el privilegio clínico: cuántas lecturas, cuándo, con qué filtros y cuántas fichas. Las filas de las fichas que abre **el propio administrador** conservan su destino — ya ve esas cuentas.

**El CSV** no exporta `details`, pero sí el destino y los seudónimos, y los dos filtraban. La misma regla de destino (`destino_para_el_administrador`) pone `oculto` en las fichas del revisor. Y los seudónimos van en el espacio propio de la bitácora: el CSV lleva el `id` de cada fila en claro, cruzarlo con este listado daba la tabla seudónimo ↔ UUID de todo el que aparece en él y, con un único espacio para todas las exportaciones, esa tabla invertía el `user_id_hash` del CSV de eventos de seguridad: persona ↔ evento de crisis. Lo encontró la revisión de R-1 el 2026-09-22, junto con la misma vía en el CSV de reportes (§12.1, D-08). La segunda revisión encontró dos tablas más, en las pestañas Estudio y Uso de Métricas; por eso los eventos firman ahora en un espacio propio.

Se filtra **al leer**, así que cubre también las filas antiguas. Desde el mismo día nada nuevo se escribe con el correo en claro (§10.2), y las filas antiguas de producción se enmascaran en la base con `backend/scripts/enmascarar_correos_de_la_bitacora.sql` (§10.6).

### 10.5 Qué guarda audit_logs vs tablas naturales

`audit_logs` es **journal de eventos**, no mirror del estado. Captura "quién hizo qué, cuándo, desde dónde". Los datos sustantivos viven en sus tablas naturales y `audit_logs` los referencia vía `target_id`.

| Evento | En `audit_logs` | Dato sustantivo |
|---|---|---|
| Registro de cuenta | huella mínima | `users` (row completa) |
| Login exitoso/fallido | **única fuente** (JWT es stateless) | — |
| Eliminación de cuenta | **única fuente** (la row de `users` desaparece) | — |
| Consent grant/revoke | huella + `target_id=consent.id` | `consents`, `consent_versions` |
| Password reset | huella | `password_reset_tokens` (token_hash, expires, used_at) |
| view/disable/enable/update_cohort | huella + `target_id=user.id` | `users` |
| review_report | huella + `target_id=report.id` + `details.notes` | `message_reports` |
| review_safety_event | huella + `target_id=event.id` | `safety_events` |
| change_config | huella con `details.{before, after}` | `system_config.value` |
| export_data | huella + filtros aplicados | — (CSV se genera on-the-fly) |

**Lo que NO entra en `audit_logs`** (por diseño): mensajes a Mabel (tabla `messages`), inicio/fin de sesión de chat (`sessions`), check-ins completados (`sessions.checkin_payload`), activaciones de guardrail (`safety_events`), reportes creados por estudiantes (`message_reports`). Ya son sus propias tablas con estructura rica; loguearlos también en audit_logs duplicaría volumen sin valor añadido.

### 10.6 Garantías legales/forenses

- **Sin edición ni borrado desde la aplicación, pero no inmutable.** Ningún endpoint edita ni borra filas. Hasta el 2026-09-22 esta ficha decía «no hay UPDATE/DELETE de audit_logs en código de producción», y desde el 2026-09-17 no era cierto. Hay dos reescrituras, las dos deliberadas y las dos de **quién**, nunca de **qué ni cuándo** (`action`, `target_type` y `created_at` no se tocan):
  1. **Al eliminar una cuenta** —la persona desde Ajustes (2026-09-17) o un administrador desde el panel (2026-09-22)—, `audit_service.anonimizar_bitacora` quita de sus filas el correo —en claro o enmascarado—, los nombres de sus rectificaciones y la IP. Encuentra las filas solo por la cuenta: `actor_id` y `target_id` en los `user_login_failed`. El tercer criterio, transitorio, por el correo en claro de las filas antiguas, se retiró el 2026-10-17, cuando producción y las bases locales dieron 0 filas con `detail ? 'email'`. La fila `delete_user` del administrador no la alcanza ninguno: es el rastro deliberado del borrado. Ver `docs/DATA_RETENTION_POLICY.md` §3.1.
  2. **El enmascarado de los correos antiguos** (R-1, 2026-09-22): `backend/scripts/enmascarar_correos_de_la_bitacora.sql`, que el PO ejecutó en producción el 2026-09-23, tras el despliegue. Verificado después con el usuario de solo lectura: 0 correos en claro, y 29 de los 41 logins fallidos con su cuenta como destino (los otros 12 eran de correos sin cuenta). Medido antes, el 2026-09-22 con el usuario de solo lectura: 64 filas con `email` en claro (41 logins fallidos, 15 registros, 6 recuperaciones y las 2 correcciones de dominio del 2026-09-19, que se insertaron a mano con los correos en claro también en `anterior` y `nuevo`). Es idempotente, da a los logins fallidos antiguos su cuenta de destino antes de enmascararlos, y aborta sin guardar nada si al final queda un solo correo en claro. No se retira: es el remedio si se restaura una copia anterior al 2026-09-23 (`docs/DEPLOY_RUNBOOK.md` §7.2.bis).
- **Y un borrado, una sola vez: la limpieza de los datos de prueba** (decisión 5 del PO, 2026-10-18). Justo antes del estudio, `backend/scripts/limpieza_de_datos_de_prueba.sql` borra la bitácora del periodo de pruebas junto con lo demás de prueba. Conserva lo que documenta la configuración y los roles del personal que se queda (`change_config` salvo la asignación de grupo de un estudiante; `grant_admin`, `grant_clinical_reviewer`, `revoke_clinical_reviewer`, `disable_user` y `enable_user` sobre una cuenta de personal que se queda, o sin destino) y las filas de una limpieza anterior, y deja su propia fila, `limpieza_de_datos_de_prueba`, firmada por quien la ejecuta y con lo borrado de cada tabla (§10.2). Cuándo y cómo, en `docs/DEPLOY_RUNBOOK.md` §7.ter.
- **FK SET NULL**: la fila sobrevive a la eliminación del usuario. Útil para investigar fraudes / abusos post-mortem.
- **Ningún campo expone secretos**: `password_reset_completed` no guarda el token; `user_login_failed` solo guarda el correo enmascarado (nunca la contraseña intentada); `change_config` evita `gemini_api_key` (sería filtrar la credencial — el campo se enmascara antes de loguear).
- **Identidad LLM oculta**: ningún `details` menciona `Google` / `Gemini` directamente. Solo `model` con el nombre técnico configurado.
- **Cumplimiento Ley 1581/2012**: la bitácora soporta solicitudes de "registro de acceso a mis datos" del titular.

### 10.7 Historial de fixes

| Fecha | Issue | Fix |
|---|---|---|
| 2026-05-22 | Solo se loguean acciones de admin; faltan eventos del estudiante (register, login, delete, consent, password reset) y del sistema (login fallido) | Evolución 007: `admin_id` → `actor_id`, agregado `actor_role`, 7 acciones nuevas en `auth_service`, `account_service`, `consent_service` |
| 2026-05-22 | Frontend `/admin/logs` mostraba "—" en actor + filtros rotos por mismatch admin_id↔actor_id | Rewrite de `AuditLogs.tsx`: columnas `actor_id/actor_role/actor_email_masked`, nuevo filtro Rol, optgroup por familia de acciones, chips con etiquetas legibles |
| 2026-05-22 | `enable_user` aparecía sin label legible | Mapeo agregado en `ACTION_LABELS` (`Reactivar usuario`) |
| 2026-09-14 | El filtro «Actor» prometía buscar por correo y el backend solo aceptaba UUID: una tecla → 422 → pantalla en blanco. Además disparaba una consulta por pulsación, y la exportación CSV entregaba en silencio solo 100 filas. | Fase 4: `actor_id` pasa a texto y `_resolve_actor_filter` lo traduce a `actor_ids: list[uuid.UUID] \| None` (lista vacía ≠ `None`); retraso de 350 ms con dependencias campo a campo (con el objeto `filters` entero, 9 teclas producían 10 consultas pese al retraso); `formatApiError` en el `catch`; `page_size` del export a 100 para que el bucle no rompa en la primera página — la bitácora pasó de 100 a **570** filas. |
| 2026-09-22 | **R-1 de la auditoría del 2026-09-20.** La bitácora le devolvía al administrador técnico lo que D-29 le niega: `student_ids`/`event_ids` de las lecturas de la cola y el destino de cada ficha que abre el revisor. Y correos en claro: el registro, el login fallido y la recuperación los escribían tal cual, y el filtro «Actor» de la exportación guardaba lo tecleado. | Filtro al leer (§10.4.bis); `email_masked` al escribir, y el login fallido con la cuenta intentada como destino; la exportación guarda `actor_ids`; la limpieza del borrado de cuenta gana un tercer criterio; enmascarado de las filas antiguas en la base con un script que ejecuta el PO (§10.6). `mask_email` pasa a `app/core/enmascarado.py`: tres dominios lo usaban desde un servicio del panel. **Tras la revisión del mismo día**: el CSV oculta las fichas del revisor y firma en su propio espacio de seudónimos, igual que el de reportes (los dos daban la tabla inversa del CSV de eventos); los borrados desde el panel limpian la bitácora como el de la persona; lo propio del revisor no se oculta; `target_hidden` pasa a campo; la exportación guarda como mucho 10 cuentas. **Tras la segunda**: los eventos firman en su propio espacio (Estudio y Uso también daban tabla inversa), las sesiones de los estudiantes se ocultan en la bitácora, y el login y la recuperación buscan el correo normalizado. |

### 10.8 Conclusión operativa (para Manual técnico)

`/admin/logs` es la **bitácora primaria** del sistema. Soporta tres clases de actores (admin, estudiante, sistema) y cubre el lifecycle completo de una cuenta (registro → consent → login(s) → uso → posibles incidentes → eliminación) más todas las intervenciones administrativas (deshabilitación/reactivación, triaje de reportes, exports). Tres garantías de integridad lo hacen válido como evidencia: (a) ninguna edición ni borrado desde la aplicación —las dos reescrituras deliberadas de §10.6 cambian **quién**, nunca **qué ni cuándo**—, (b) FK ON DELETE SET NULL preserva el log post-eliminación, (c) no contiene secretos (passwords, tokens, API keys). Cuando se requiera reconstruir un evento completo (qué hizo X usuario el día Y), `audit_logs` da el **cuándo y desde dónde**; las tablas naturales aportan el **qué quedó persistido** vía `target_id`.

El filtro «Actor» acepta desde el 2026-09-14 tanto el UUID exacto como un correo o fragmento de correo (resolución `ILIKE` contra `users.email` en `_resolve_actor_filter`, ver §10.3). Limitación restante: la resolución lee la tabla `users`, así que un actor **eliminado** —cuya fila ya no existe y cuyo `actor_id` quedó en NULL por la FK SET NULL— solo es localizable por acción o por rango de fechas, nunca por su correo.

---

## 11. Componentes transversales

### 11.1 Chart wrappers (`frontend/src/components/admin/charts/`)

| Wrapper | Responsabilidad | Empty state |
|---|---|---|
| `LineChartWrapper` | Líneas temporales | "Sin datos suficientes" cuando `data.length === 0`. Dot grande con N=1. |
| `BarChartWrapper` | Barras (apiladas o no) | "Sin datos suficientes" |
| `DonutChartWrapper` | Distribuciones categóricas | "Sin datos suficientes" cuando total=0. `Legend formatter` recupera `payload.name`. |
| `MetricCard` | KPI numérico | `value="—"` cuando es null. Acepta `info` opcional para tooltip. |
| `chartTheme.ts` | Tokens compartidos | `formatDateTick` parsea `YYYY-MM-DD` como local para evitar off-by-one timezone. |
| `chartData.ts` | Guardas de «¿hay algo que dibujar?» | `hasPlottableValues(data, keys)` — hay al menos un valor numérico bajo esas claves. `hasNonZeroValues(data, keys)` (nuevo, fase 4) — además exige que alguno sea **distinto de cero**. Retirada el 2026-10-18 con la pestaña Estudio (§6.6), que era la única que la usaba. |

**`hasPlottableValues` vs `hasNonZeroValues`**: en las distribuciones (tramos de SUS, empatía 1-5) el backend devuelve **todos** los tramos, con cero donde no hay nada, para que el eje quede completo. `hasPlottableValues` da luz verde —el cero es perfectamente plottable— y se dibujaban barras de altura cero, que se leen como «se midió y salió cero» cuando lo cierto es «no se ha medido nada». En una **serie temporal** no se debe usar `hasNonZeroValues`: ahí un cero sí es un dato (ese día no hubo conversaciones). La usaban solo las dos distribuciones de la pestaña «Estudio», y se retiró con ella el 2026-10-18 (§6.6).

### 11.1.bis `InfoHint` (`frontend/src/components/admin/InfoHint.tsx`)

Componente reutilizable para añadir explicaciones contextuales discretas. El dibujo es un círculo de 13 px con la letra **i** en `var(--ink-300)` (apenas visible), dentro de una caja de **24×24 que es la que responde al puntero** (WCAG 2.5.8, desde el 2026-09-22; antes la zona se ampliaba con un `::before` que axe no ve). Márgenes negativos devuelven lo que crece la caja, así que ocupa lo mismo que el dibujo. Abre un tooltip (`role="tooltip"`) al pasar el ratón y al recibir el foco.

Características:
- **Discreto**: borde fino en `ink-300`, color `ink-400`. No compite visualmente con la métrica.
- **Tooltip oscuro**: fondo `ink-900` blanco a 240px ancho, alineado a la izquierda por defecto.
- **Viewport-aware**: si el tooltip se saldría del lado derecho del viewport, se ancla por la derecha automáticamente.
- **Accesible**: `role="button"`, `tabIndex={0}`, `aria-describedby` apunta al tooltip cuando abierto, Enter/Space activa, `Esc` lo cierra cuando focused.
- **Touch-friendly**: click toggling sobre dispositivos sin hover.
- **`<span role="button">` no `<button>`**: nació para poder vivir dentro de `<MetricCard>`, que con `onClick` era un `<button>`. Desde el 2026-09-22 la tarjeta ya no es un botón (§13, «botón estirado»), así que esa razón ya no aplica; el span cumple el mismo contrato de teclado y se conserva. El dibujo reacciona al foco igual que al ratón (`.pista-info__circulo`).
- **stopPropagation en click**: el click sobre el icono no dispara el `onClick` del MetricCard padre (que podría navegar).

Uso típico:
```tsx
<MetricCard label="P50 latencia" value="5.31 s" info="Latencia mediana del rango." />
<ChartCard title="Tokens consumidos" info="Prompt + completion por día." />
```

### 11.2 Severity utility (`frontend/src/utils/severity.ts`)

Single source of truth para rúbrica 1-5: `SEVERITY_LABELS`, `SEVERITY_DESCRIPTIONS` y `severityLong()`. `severityShort()` se retiró el 2026-09-27 (`limpieza-previa`, MUE2-07): nada la llamaba, y los dos filtros y la escala del umbral componen «N — etiqueta» con `SEVERITY_LABELS`. Desde la fase 4 (2026-09-14) la escala es **visible**, no solo un `title`: leyenda desplegable en la cola de crisis, opciones `1 — leve … 5 — crítica` en los dos filtros, y la palabra junto al número (`4 · Alta`) en la tabla del resumen. Usado en:
- `/admin/reports` (filtro + badge + `InfoHint` que aclara que ahí la severidad **la elige el estudiante**)
- `/admin/safety-events` (filtro + badge + leyenda `<details>` «Escala de severidad»)
- `/admin` (columna Severidad de la tabla de conversaciones con eventos)
- `/admin/config` (slider de threshold)
- `ReportModal` (botones del estudiante al reportar)

### 11.3 Toolbar/FilterBar patterns

- Filtros se aplican vía query params en URL (`?from=`, `?to=`, `?cohort=`, `?status=`, etc.).
- Botón "Limpiar filtros" rojo (border + texto), solo visible si algún filtro ≠ default.
- Filtros de búsqueda/select: aplicación inmediata. Filtros con rango/fecha: requieren "Aplicar".

---

## 11.bis Deuda técnica conocida (post code-review 2026-05-22)

Resuelta en dos pasadas el 2026-05-22 antes del deploy. Tabla histórica conservada como bitácora.

### Pass 2 (post pre-commit `/review`, alta severidad)

| # | Item | Resolución |
|---|---|---|
| **F1** | `dashboard_kpis` mezclaba cutoffs UTC (`_utc_now() - timedelta(days=N)`) con buckets `_bogota_day_trunc`: primer/último bar de cada serie quedaba parcial (0-5h corto) cuando el request caía antes de 05:00 UTC. | Nuevo helper `_bogota_window_start(N)` en `metrics_service.py` devuelve `_to_dt(_bogota_today() - timedelta(days=N))`. `dashboard_kpis` usa `_bogota_window_start(7/14/30)` para los rolling windows que alimentan series por día. `day_ago` se mantiene rolling 24h porque solo alimenta KPIs escalares. |
| **F2** | `chat_service.generate_greeting` greeting-race: read-modify-write Python-side (`winner.tokens_prompt = X + delta; commit`) era no atómico — 3 losers concurrentes podían lost-update entre sí. | Reemplazado por `UPDATE messages SET tokens_prompt = COALESCE(...,0)+:delta, tokens_completion = ... WHERE id = :winner_id` SQL-side. Los deltas concurrentes serializan por row lock; nada se pierde. |
| **F3** | El modelo SQLAlchemy `Message` no declaraba el partial UNIQUE INDEX `uq_messages_session_greeting` (mig 009). Próximo `alembic revision --autogenerate` propondría `op.drop_index(...)` y regresaría la protección race. Mismo bug pre-existente en `User.cohort` (`idx_users_cohort`). | Añadidos `Index(...)` en `__table_args__` de los 7 modelos relevantes: Message (`idx_messages_session_time`, `idx_messages_latency`, `uq_messages_session_greeting`), User (`idx_users_cohort`), Session (`idx_sessions_user_time`, `uq_sessions_user_active`), Consent (`idx_consents_user_latest`), ConsentVersion (`idx_consent_versions_active`). Tipos de `actor_role` y `cohort` alineados a `sa.Text`. Validado con `alembic check` → `No new upgrade operations detected`. |
| **F4** | `RENAME COLUMN admin_id → actor_id` en mig 008 dejaba la FK con nombre legacy `audit_logs_admin_id_fkey`. Live DB confirmó la divergencia. Drift vs `db/schema_postgresql.sql`. | Añadido `ALTER TABLE audit_logs RENAME CONSTRAINT audit_logs_admin_id_fkey TO audit_logs_actor_id_fkey` idempotente (guard vía `pg_constraint`) en mig 008 upgrade y downgrade simétrico. Verificado: live DB ahora `audit_logs_actor_id_fkey | FOREIGN KEY (actor_id) REFERENCES users(id)`. |
| **F5** | CSV export tab `usage`: columna `date` Bogotá pero `started_at`/`ended_at` ISO crudo UTC (`+00:00`). Sesiones entre 00:00–05:00 UTC se veían como `date=N` junto a `started_at=N+1T03:30:00+00:00` — parece corrupto. | Nuevo helper `_bogota_iso_str(dt)` y reemplazado en la tab `usage`. Otras tabs no aplican (no tienen columna `date` adyacente). |
| **F6** | `actor_role TEXT NOT NULL DEFAULT 'admin'` se quedaba con DEFAULT post-backfill; `audit_log_action` tenía kwarg default `'admin'`; modelo tenía `server_default=text("'admin'")`. Triple red de seguridad silenciosa que mislabel inserts futuros que omitan `actor_role` como admin. | Mig 008 ahora ejecuta `ALTER COLUMN actor_role DROP DEFAULT` post-backfill. Eliminado `server_default` del modelo y kwarg default del service (firma ahora obliga al typechecker). Verificado: `INSERT INTO audit_logs (action) VALUES ('test')` ahora levanta `NotNullViolationError`. Los 25 call sites existentes pasan `actor_role=` explícito; sin regresiones. |
| **F7** | `MessageRepository.find_greeting` usaba `meta->>'greeting' = 'true'` (text equality) mientras el partial UNIQUE INDEX usaba `(meta->>'greeting')::boolean = true`. Predicados asimétricos → Postgres planner no usaba el índice (perf-only, correctness OK). | Resuelto junto con F8 unificando ambos a text equality. |
| **F8** | Predicado del partial UNIQUE INDEX `(meta->>'greeting')::boolean = true` rompe en cast cuando `meta.greeting` no es boolean (admin SQL, fixture rogue, futura ruta). `'yes'::boolean` levanta `invalid input syntax`. | Mig 009 + `db/schema_postgresql.sql` cambiados a `meta->>'greeting' = 'true'` text equality. Mismo predicado en `find_greeting` (F7), modelo ORM (F3), y DELETE preflight de mig 009. El planner ahora SÍ usa el índice como single-row probe y las rutas de texto rogue ya no rompen INSERTs. |

### Pass 1 (deuda técnica original, pre code-review)

Tabla original:

| # | Item | Resolución |
|---|---|---|
| **#7** | Migración Alembic formal para Evoluciones 006 (`TIMESTAMP → TIMESTAMPTZ` global), 007 (`audit_logs.admin_id → actor_id` + `actor_role` + CHECK + 2 índices nuevos, drop de `idx_audit_logs_admin_time`) y 008 (UNIQUE INDEX `uq_messages_session_greeting`, `empathy_ratings.updated_at`). El DDL ya estaba actualizado pero `alembic upgrade head` sobre BD limpia producía schema viejo. | **Resuelto**. Tres migraciones nuevas: `007_timestamptz_conversion.py`, `008_audit_logs_actor.py`, `009_greeting_unique_empathy_updated.py`. Cada una idempotente (guards sobre `information_schema` / `pg_constraint` / `IF NOT EXISTS`) — corren limpio sobre BD pre-prod ya force-updated y sobre BD vacía. Pre-flight clean-up en 009: drop de greetings duplicados (`ROW_NUMBER` partition by `session_id`) antes del UNIQUE INDEX. Validado contra BD limpia: 25/25 timestamps TZ-aware, `audit_logs` con `actor_id`/`actor_role`, 3 índices y CHECK constraint creados. |
| **#8** | `metrics_service._to_dt(d, end=True)` ancla `to_dt` a UTC, no a `America/Bogota`. Eventos creados entre 19:00 y 22:00 hora Bogotá quedan fuera del filtro "hoy" del admin. | **Resuelto**. `backend/app/services/admin/metrics_service.py`: nuevos helpers `_bogota_today`, `_to_dt` (ahora aware en `America/Bogota`), `_bogota_day_trunc`, `_bogota_week_trunc`, `_bogota_date_of`, `_bogota_date_str`. Reemplazados todos los `date.today()`, `func.date_trunc(..., col)` (8 call sites), `func.date(col)` (1 call site) y `*.date().isoformat()` en CSV export (4 call sites). Bounds y buckets ahora alineados con el calendario Bogotá; smoke test confirma `_to_dt(d, end=True)` → `23:59:59.999999-05:00`. |
| **#9** | `empathy_service.list_rated` y `get_queue` ejecutaban N+1 SELECT (`preceding_user_message` per rating). A escala de 30 estudiantes × 50 sesiones × 10 msgs = ~15k ratings la pestaña Calificadas se volvía lenta. | **Resuelto**. Nuevo helper `_batch_preceding_user_messages` en `backend/app/services/admin/empathy_service.py` usa LATERAL JOIN: una sola query devuelve el dict `{anchor_message_id → preceding_user_content}` aprovechando el índice `idx_messages_session_time`. Ambos `get_queue` y `list_rated` lo usan; `list_rated` deduplica anchors antes del fetch porque cross-rater puede repetir un message en múltiples filas. Live test contra BD: 5 anchors → 1 query (vs 5 anteriores). |
| **#10** | `chat_service.generate_greeting` descartaba el `usage_sink` (tokens consumidos) cuando perdía la carrera del UNIQUE INDEX `uq_messages_session_greeting`. | **Resuelto**. `backend/app/repositories/message_repository.py` expone `find_greeting(session_id)` (lookup vía partial UNIQUE INDEX). `chat_service.generate_greeting` ahora, en el `except IntegrityError`, hace rollback y suma `usage_sink.prompt_tokens`/`completion_tokens` al ganador via UPDATE. El dashboard refleja el costo real de generar el saludo (sin sub-reporte por StrictMode/double-clicks). |

## 11.ter Deuda técnica pendiente — Code-review 2026-05-23 (config secciones 04+05)

> **DEUDA SALDADA 2026-05-23.** Los 10 hallazgos (F1-F10) fueron arreglados
> en el mismo día. Se ejecutó un segundo code-review post-fix que detectó
> 7 hallazgos derivados, de los cuales se resolvieron los 5 más serios
> (Python 3.11 compat en `with_suffix`, F5 banner que no se mostraba con
> data stale, encapsulación de `repo._cache` via `invalidate()` público,
> log de excepción en lugar de `pass` silencioso, functional updater en
> `setInfo`). Los 2 restantes (refactor a TypedDict para `last_test`, race
> teórico de `.env` swap mid-ping) se aceptan como mejoras futuras no
> bloqueantes. Esta sección se conserva como historial — la trazabilidad
> de qué se arregló y por qué vale más que borrar el registro.

Origen: code-review automático del commit que ingresó:
- Sección 04 "Proveedor LLM" enriquecida (snapshot read-only + last_test persistido).
- Sección 05 "Estado del sistema" con chequeo real backend (DB, LLM, Piper, faster-whisper, uptime — desde 2026-09-06 la voz es una fila informativa: Web Speech API en navegador) reemplazando el "Configurado" hardcoded. Desde el 2026-09-27, la fila «Versión de la app» enseña el hash corto del commit con el que se construyó (`utils/versionDeLaApp.ts`, tarea 7.4 de `limpieza-previa`), o «compilación local» si el build no lo recibió; antes enseñaba siempre «0.1.0».
- Botones "Probar conexión" + "Volver a comprobar" restilados a outline neutral.

**Estado original:** 10 hallazgos detectados, **0 arreglados**, decisión deliberada de diferir todos para iterar contra el panel real antes de tocar arquitectura. Severidad ordenada de mayor a menor. **F1 era bloqueante para deploy** (compliance Ley 1581).
**Estado actual:** 10/10 resueltos + 5/7 derivados resueltos = panel listo para iterar más.

### F1 — D-12 commit violation en `_persist_last_test` 🔴 HIGH

- **Archivos**: `backend/app/services/admin/config_service.py:359` (commit dentro del service), `backend/app/routers/admin/config_router.py:339-365` (segundo commit del router).
- **Bug**: `_persist_last_test()` ejecuta `await self.db.commit()` directamente — el service NUNCA debe comitear según la convención D-12 documentada en el docstring del archivo. El router `test_admin_gemini` luego escribe `audit_log_action` y vuelve a comitear. Resultado: 2 commits separados. Si el segundo commit falla (DB blip, FK violation), queda el `llm_last_test` persistido sin el audit log del ping → rastro incompleto bajo Ley 1581.
- **Peor**: el `except` de `_persist_last_test` hace `await self.db.rollback()` que descarta cualquier fila pendiente ya añadida a la sesión por código previo en el request (incluyendo audit rows).
- **Fix recomendado**: `_persist_last_test` debe solo hacer la UPSERT sin commit (devolver el payload o el bool de éxito); el router comitea TODO junto (UPSERT + audit_log) en su única transacción. Patrón a seguir: igual que `update_config` que ya respeta la convención.
- **Verificar el fix**: smoke test que confirme un ping exitoso + audit_log row aparece en `/admin/logs` con `action='change_config'` y `target_type='gemini_test'`.

### F2 — GeminiSection skeleton eterno si falla `GET /admin/llm-info` 🟠 MED-HIGH

- **Archivo**: la sección Gemini de `Config.tsx` (render gate) (la sección del modelo se reescribió como fichas, `SeccionDelModelo.tsx`; este hallazgo describe el código de entonces).
- **Bug**: si la llamada falla en mount, `info=null` + `loadingInfo=false` → el render gate `loadingInfo || !info` cae al skeleton para siempre. El botón "Probar conexión" está dentro del `else` branch (no renderiza). Único feedback: un toast rojo que auto-dismiss en 5s.
- **Fix recomendado**: cuando `loadingInfo === false && info === null`, renderizar bloque de error con mensaje + botón "Reintentar" que invoca `loadInfo()` de nuevo. NO mantener el skeleton porque transmite "estoy cargando" mintiendo.
- **Verificación manual**: matar el backend, recargar `/admin/config`, confirmar que se ve un mensaje claro + botón.

### F3 — Triple gap en check de Piper (path relativo + concat divergente + sidecar faltante) 🟠 MEDIUM

> **Superado (2026-09-06)**: Piper y faster-whisper se retiraron del backend (D-23); el health check ya no prueba voz.

- **Archivo**: `backend/app/services/admin/config_service.py:434` (check), `tts_service.py:9` (retirado 2026-09-06) (runtime).
- **3 sub-bugs en el mismo check**:
  - **(a)** `Path("models/piper/") / "voice.onnx"` se resuelve contra `os.getcwd()`. Si uvicorn arranca desde la raíz del repo (no desde `backend/`), el `.exists()` retorna false aunque el modelo esté en `backend/models/piper/`.
  - **(b)** Runtime hace `f"{settings.PIPER_MODEL_PATH}{voice}.onnx"` con concat de strings (sin separador). Si admin pone `PIPER_MODEL_PATH=models/piper` (sin `/` final), runtime invoca `models/pipavoice.onnx` (roto) pero el health-check con `Path /` join dice OK. Divergencia silenciosa.
  - **(c)** Piper requiere TANTO `voice.onnx` COMO `voice.onnx.json` (sidecar de metadata). El check solo verifica el `.onnx`. Si el `.json` falta o se corrompió, health=OK pero TTS falla en runtime con `Piper TTS failed`.
- **Fix recomendado**: extraer un helper compartido `_piper_model_path(voice: str) -> Path` que usen tanto `tts_service` como el health check. Verificar AMBOS archivos en el check. Resolver el path con `.expanduser().resolve()` para evitar el problema de CWD.
- **Bonus**: arreglar el bug latente del runtime (string concat sin separador) en `tts_service.py:9`.

### F4 — Payload persistido en `llm_last_test` omite `model` → stale chip post .env swap 🟠 MEDIUM

- **Archivos**: `backend/app/services/admin/config_service.py:557-564` (omisión), `backend/app/schemas/admin.py:296-308` (schema `LLMLastTestInfo`), la sección Gemini de `Config.tsx` (interface `LLMLastTest`, la sección del modelo se reescribió como fichas, `SeccionDelModelo.tsx`; este hallazgo describe el código de entonces).
- **Bug**: el comentario justifica la omisión como "evitar drift si admin cambia .env", pero crea peor problema: admin testea modelo X (OK), 2h después cambia `LLM_MODEL` en .env y reinicia, vuelve al panel y ve "Modelo: nuevoX" + chip "Última prueba: OK · hace 2h" → asume falsamente que el nuevo modelo está validado.
- **Fix recomendado**: incluir `model` en el payload persistido + en el schema `LLMLastTestInfo` + en el frontend `LLMLastTest`. En el render, comparar `last_test.model` con `info.model`; si difieren mostrar warning visible: "Esta prueba fue contra `<old_model>`, no contra el modelo actual `<new_model>`. Vuelve a probar."
- **Sub-fix alternativo**: si se hace F1 bien (router-side commit), incluir el resultado completo en el response del POST y que el frontend lo use sin segundo roundtrip (ver F8).

### F5 — SystemStatusSection degradación silenciosa si falla `/admin/services-health` 🟠 MEDIUM

- **Archivo**: `frontend/src/components/admin/config/SystemStatusSection.tsx` (fetchHealth + render; hasta el 2026-11-03 estaba en `Config.tsx`).
- **Bug**: cuando el fetch falla, `loading=false + data=null` → la tabla cae a render solo las 2 filas frontend-only (Versión + Service Worker) sin badge de error. Toast desaparece en 5s. Admin distraído ve "todo bien" cuando podría haber DB/LLM/Piper caídos. Único indicador subtle: footer text "Sin datos aún." vs timestamp normal.
- **Fix recomendado**: cuando `data === null && !loading`, renderizar banner rojo arriba de la tabla "No se pudo cargar el estado de servicios. Pulsa 'Volver a comprobar' para reintentar." y aplicar `border-danger` al SectionCard.
- **Verificación**: matar backend, refrescar página, confirmar que es imposible no notar el problema.

### F6 — `formatRelativeTime` devuelve textos negativos con clock skew 🟡 LOW

- **Archivo**: `formatRelativeTime`, que estaba en `Config.tsx` y hoy es `haceCuanto` en `frontend/src/utils/formatoDeFechas.ts`.
- **Bug**: si el reloj del cliente está ≥60s adelantado vs servidor, `Date.now() - new Date(iso)` da negativo. `Math.floor(-70/60)` retorna `-2`. El branch `if (sec < 60)` matchea para sec=-70 → "hace -70 s". Para skews mayores: "hace -1 min", "hace -2 min", etc. Daña confianza en el panel.
- **Fix recomendado**: una línea al inicio: `const diffMs = Math.max(0, Date.now() - new Date(iso).getTime())`. Cero líneas adicionales.

### F7 — `_PROCESS_START_TS` resetea con uvicorn `--reload` 🟡 LOW (cosmético)

- **Archivo**: `backend/app/services/admin/config_service.py:611` (module-level), `:491` (uso en `get_services_health`).
- **Bug**: `_PROCESS_START_TS = _time.monotonic()` se captura cuando el módulo es importado. Bajo `uvicorn --reload`, WatchFiles re-importa el módulo en cada edit → `_PROCESS_START_TS` se rebinda al monotonic actual → uptime reportado es ~0 aunque el proceso lleve horas vivo. Solo en dev. Contradice el framing "tiempo real" de la sección.
- **Bonus**: el `try/except NameError` dentro del método es código muerto (el binding existe siempre tras import). Quitar.
- **Fix recomendado**: usar lifespan startup hook de FastAPI para setear `_PROCESS_START_TS` una sola vez al boot real, o `psutil.Process(os.getpid()).create_time()` para uptime real del proceso (que es independiente de re-imports).

### F8 — `runTest` descarta el response del POST y hace segundo roundtrip 🟡 LOW (UX)

- **Archivo**: `runTest`, de la sección Gemini de `Config.tsx` (la sección del modelo se reescribió como fichas, `SeccionDelModelo.tsx`; este hallazgo describe el código de entonces).
- **Bug**: POST `/admin/config/gemini/test` devuelve el resultado completo (ok, latency_ms, model, error). El handler lo descarta y hace un segundo GET `/admin/llm-info` para refrescar el chip. Si el segundo falla (502, red flaky), el admin ve "toast verde + toast rojo" simultáneos y el chip sigue stale.
- **Fix recomendado** (2 opciones):
  - **A** (frontend): usar la response del POST inmediatamente para hidratar local last_test (optimistic update), llamar loadInfo en background sin bloquear.
  - **B** (backend): cambiar el response del POST para devolver `LLMInfoResponse` completo (1 sola roundtrip). Más limpio.

### F9 — `_mask_api_key` revela demasiado para keys cortas 🟢 LOW (defensive)

- **Archivo**: `backend/app/services/admin/config_service.py:312`.
- **Bug**: `raw[-4:]` siempre toma 4 chars. Para keys de 5-11 chars (placeholders de test, fixtures locales), expone 4 chars de un total de 5-11. Para una key real de Gemini (~39 chars), expone 4/39 ≈ 10% — aceptable. Para `LLM_API_KEY=test1` (placeholder), expone 80%.
- **Fix recomendado**: `if len(raw) < 12: return "●●●●●●", True` (mirroring AWS/Stripe console convention).

### F10 — `_persist_last_test` UPSERT bypasses `repo._cache` invalidation 🟢 LOW (latente)

- **Archivo**: `backend/app/services/admin/config_service.py:351` (UPSERT via raw SQL).
- **Bug**: la UPSERT raw bypassea `SystemConfigRepository.update_value` que invalida su `_cache`. Hoy benigno porque ningún caller re-lee `llm_last_test` en el mismo request, pero si un refactor futuro hace `repo.get_value('llm_last_test')` después del ping, retornará el valor pre-UPSERT cacheado.
- **Fix recomendado**: una línea tras la UPSERT — `self.repo._cache = None` (mismo patrón que `update_value`).

---

### Cómo retomar esta deuda

Cuando vuelvas a abordar estos hallazgos:

1. **Empezar SIEMPRE por F1** — es bloqueante de compliance + base para F4 (si F1 se hace bien, el router puede devolver el resultado completo y F4/F8 se simplifican).
2. **F2 + F5** (recovery UI) — patrón compartido; resolverlos juntos.
3. **F3** (Piper) — requiere tocar `tts_service.py` también, salir de Config si querés cerrar el ciclo.
4. **F6, F7, F9, F10** — fixes de 1-5 líneas cada uno; agruparlos en un single "polish commit".

Validación post-fix: re-ejecutar el code-review skill sobre los archivos tocados para confirmar que no se introducen regresiones nuevas.

## 12. Reglas de negocio cruzadas

### 12.1 Privacidad

| Principio | Aplicación |
|---|---|
| **D-03**: nunca exponer `messages.content` | Endpoints admin omiten `content`. Reportes solo muestran metadata + `details` libre del estudiante. |
| **L2**: ocultar `message_id` en frontend | Donde se muestre payload, `REDACTED_KEYS = ['message_id']` lo enmascara. BD lo conserva 30 días para forensics, después un cron lo redacta del payload (`backend/scripts/redact_old_message_ids.py`, ver `docs/DATA_RETENTION_POLICY.md` §10). El mismo cron retira, desde el 2026-10-17, el texto de las notas de revisión a los 180 días (§4, «Retención de las notas de revisión»). |
| **D-08**: anonimizar IDs en CSV | Toda exportación CSV pasa por `seudonimo()` (HMAC-SHA256 con clave del despliegue, 16 hex) en columnas id-like. Clave: `EXPORT_PSEUDONYM_KEY`, con `JWT_SECRET` de respaldo; cambiarla separa los seudónimos de todo lo exportado antes. El `sha256(value)[:16]` anterior era precalculable y se retiró el 2026-09-21. Desde el 2026-09-22 (R-1), en **espacios separados** (`seudonimo(v, ambito=...)`), porque el administrador podía construir tablas seudónimo ↔ identidad con lo que ya tiene —la bitácora y los reportes cruzando por `id` con sus listados, la pestaña Estudio con el CSV que él mismo importa, la de Uso con el `last_session_at` del listado de usuarios— y, con un espacio único, cualquiera de ellas reidentificaba los eventos de seguridad. Ahora la bitácora y los reportes tienen cada uno el suyo, las pestañas de métricas se cruzan entre sí en `INVESTIGACION`, y los eventos —en la cola de crisis y en Métricas → Seguridad— firman en `EVENTOS`, que ninguna otra exportación comparte. Lo que se pierde, por decisión del PO, es cruzar los eventos de un participante con sus puntuaciones o sus sesiones. |
| **D-14**: hard DELETE de usuarios | `safety_events.user_id` con `ON DELETE SET NULL` preserva eventos anónimos. En la cola de eventos eso se muestra como `student.status = "deleted"`. |
| **D-29**: identidad solo para el rol clínico | `student` y `email` llegan en `null` para el administrador técnico. Única excepción al enmascarado de correos; `email_masked` intacto. Cada lectura se audita como `view_student_identity`. La bitácora tampoco lo revela: desde el 2026-09-22 las filas del revisor llegan al administrador sin `student_ids`, sin `event_ids` y sin el destino de las fichas que abre, y las sesiones que valora, oculta o borra un estudiante tampoco dicen cuál, en el listado y en el CSV; y los eventos firman en un espacio de seudónimos que ninguna exportación invertible comparte (R-1, §10.4.bis, D-08). Queda lo que ninguna clave cierra: la correlación aproximada por marcas de tiempo. |

### 12.2 Auditoría

Acciones que generan entrada en `audit_logs` (ver § 10.2 para el catálogo completo y `details` esperado):

- **Admin** (originadas en el panel): `login`, `view_user`, `disable_user`, `enable_user`, `update_cohort`, `change_config`, `review_report`, `review_safety_event`, `export_data`, `grant_clinical_reviewer`, `revoke_clinical_reviewer`.
- **Revisor clínico** (D-29): `view_student_identity`, además de `review_safety_event`, `view_user` y `user_login` firmadas con su propio `actor_role`.
- **Estudiante** (originadas por el propio usuario): `user_register`, `user_login`, `user_delete`, `consent_granted`, `consent_revoked`, `password_reset_requested`, `password_reset_completed`.
- **Cualquier cuenta, con su rol**: `password_changed`, y desde el 2026-10-17 también `password_reset_requested` y `password_reset_completed`, que hasta entonces salían como `student` aunque las pidiera el personal.
- **Sistema** (sin actor humano): `user_login_failed`, y `grant_admin`, que escribe el seed al crear o ascender a un administrador (desde el 2026-10-17).

Captura común: `actor_id`, `actor_role`, `action`, `target_type`, `target_id`, `detail` (JSON), `ip_address`, `created_at`.

`audit_logs` es bitácora; los datos sustantivos viven en sus tablas naturales y se referencian vía `target_id` (ver § 10.5).

### 12.3 Identidad del LLM

- Mabel IA es la única identidad expuesta al usuario.
- Nunca exponer `Google` / `Gemini` en logs visibles, payloads, o UI.
- Desde el 2026-09-26 lo hace cumplir, con cualquier motor, el **filtro de identidad** de `services/llm/vigilancia.py`.
  - Corta antes de mostrarlas las frases en las que Mabel nombra su modelo, su familia o a quien la hizo, y en su lugar dice una frase fija. Detalle en `docs/BACKEND_SERVICES.md` §4.6.
  - La respuesta cortada lleva `meta.corte = 'identidad'`.
- Claves de `messages.meta` en las respuestas de Mabel (cambio `costura-del-proveedor`, detalle en `docs/DB_SCHEMA.md`, tabla `messages`):
  - `model`: el `model_name` del adaptador que respondió, `LLM_MODEL` con Mabel-Gemma4 y `GEMINI_MODEL` con Gemini. Antes del 2026-09-26 se grababa `settings.LLM_MODEL` fuera cual fuera el adaptador (T-1).
  - `provider`: el id de la ficha del motor que respondió (`mabel_gemma4` o `gemini` hoy, §9.4).
  - `corte`: `identidad`, `degeneracion`, `largo` (el fine-tune llegó a su tope de fichas, 2026-09-26) o `numero` (dio un teléfono que no está entre las líneas del turno, 2026-10-18, decisión 55), solo si la respuesta se cortó.
  - `greeting`: en el saludo. Es su marca: la usa el índice único `uq_messages_session_greeting`, y desde el 2026-10-17 (cambio `saludo-con-latido`) ninguna cifra de latencia cuenta las filas que la llevan (§6.4).
- `messages.meta` no sale por ninguna API del panel ni del estudiante: `MessageResponse` no la incluye. El `meta` de `SessionDetailResponse` es otro, el de `sessions`.

### 12.4 Timezone

- BD: todas las columnas temporales son `TIMESTAMP WITH TIME ZONE` (Evolución 006).
- Backend: usa `datetime.now(UTC)` (aware) consistentemente.
- Frontend: `formatDateTick` en `chartTheme.ts` parsea `YYYY-MM-DD` como fecha local para que "22-may" no aparezca como "21-may" en zona Bogotá (UTC-5).

### 12.5 Consent-scope eligibility (research vs operacional)

El campo `consents.scope` (`solo_uso` | `uso_mejora_anon`) dejó de ser decorativo: define qué datos entran a las superficies de investigación. Single source of truth: `backend/app/repositories/research_eligibility_repository.py` (`ResearchEligibilityRepository.eligible_user_ids`; hasta el 2026-11-03, la función `get_research_eligible_user_ids` del módulo `consent_eligibility` de los servicios).

**Regla:** un usuario es research-eligible si su última fila no-revocada en `consents` tiene `scope = 'uso_mejora_anon'`. NO se exige que esa fila pertenezca a la `consent_version` activa actual — así, publicar una nueva versión no vacía el dashboard mientras los usuarios re-aceptan.

#### Matriz de qué se filtra

| Superficie | Endpoint / método | Filtrado por scope |
|---|---|---|
| `metrics_usage` (Tab A) | `AdminMetricsService.metrics_usage` | Sí |
| `metrics_wellbeing` (Tab B) | `AdminMetricsService.metrics_wellbeing` | Sí (solo la Satisfacción desde el 2026-10-17: el panel no lee el check-in) |
| `metrics_technical` (Tab C) | `AdminMetricsService.metrics_technical` | Sí |
| `metrics_safety.infraction_rate` (Tab D) | parcial | **No** desde el 2026-10-13 (operacional; `eventos-sueltos`) |
| `metrics_safety.top_keywords` (Tab D) | parcial | **No** desde el 2026-10-13 (operacional; `eventos-sueltos`) |
| `metrics_safety.safety_events_per_day` (Tab D) | parcial | **No** (operacional — safety triage) |
| `metrics_safety.guardrails_type_distribution` (Tab D) | parcial | **No** (operacional — safety triage) |
| `export_csv` (Uso y Técnica; Bienestar no tiene CSV desde el 2026-10-17) | `AdminMetricsService.export_csv` | Sí |
| `export_csv` (`tab=safety`) | `AdminMetricsService.export_csv` | **No** desde el 2026-10-13 (operacional; `eventos-sueltos`) |
| Cifras de seguridad de la tesis | `scripts/cifras_de_seguridad_de_la_tesis.py` | Sí (una vez, al cierre) |
| Check-ins de la tesis | `scripts/checkins_de_la_tesis.py` | Sí (una vez, al cierre) |
| `dashboard.sessions_per_day_30d` | `_sessions_per_day` | Sí |
| `dashboard.latency_per_day_30d` | `_latency_per_day` | Sí |
| `dashboard.total_users` | inline | **No** (operacional) |
| `dashboard.users_new_this_week` | inline | **No** (operacional) |
| `dashboard.sessions_today` | inline | **No** (operacional) |
| `dashboard.safety_events_today` | inline | **No** (legal/safety) |
| `dashboard.safety_events_active` | inline | **No** (legal/safety) |
| `dashboard.reports_pending` | inline | **No** (legal/safety) |
| `dashboard.latency_avg_ms` | inline | **No** (SLA operacional) |
| `dashboard.safety_events_by_type_30d` | `_safety_events_by_type` | **No** (safety triage) |
| `dashboard.guardrails_activations_14d` | `_guardrails_per_day` | **No** (safety triage) |
| `dashboard.last_5_safety_events` | inline | **No** (safety triage) |
| `audit_logs` admin filter | `AuditLogsService.list` | **No** (legal — siempre todos) |
| `safety_events` admin filter | `AdminSafetyEventsService.list` | **No** (legal — siempre todos) |
| `message_reports` admin filter | `AdminReportsService.list` | **No** (legal — siempre todos) |
| Chat del propio usuario | `chat_service.send_message` etc. | **No** (es su sesión — consent gobierna análisis, no entrega) |

Retiradas el 2026-10-18 (decisión 63), con sus consultas: la pestaña Estudio (`metrics_study`) y su CSV, `dashboard.sus_avg` y las cifras de empatía. Las tres filtraban por el alcance de investigación.

**Comportamiento al publicar nueva consent_version:**
- Usuarios con consent v1.0 activo siguen contribuyendo bajo su scope previo hasta que re-aceptan.
- Re-aceptar con un scope distinto cambia su elegibilidad inmediatamente.
- Revocar quita inmediatamente al usuario de todas las superficies research.

## 13. Reforma de interfaz y accesibilidad

**Encargo del PO (2026-09-21):** mejorar de forma considerable la UX/UI del panel —diálogos para las opciones, responsive, ayudas donde hagan falta para entender gráficas y opciones, filtros con sentido, tablas sin errores de diseño—, con una estructura HTML organizada y fácil de escalar. **Decisiones del PO** al arrancar: reestructurar (no solo repintar), construir primero la capa compartida, **768 px** como frontera del responsive, y una audiencia concreta: **el personal de Bienestar UMB y el jurado de la tesis**.

Seis fases. De la 0 a la 4 cambiaron la interfaz; la 5 la verificó con herramientas y dejó las pruebas que impiden que retroceda.

### 13.1 Fases

| Fase | Qué | Commits |
|---|---|---|
| 0 | Formato previo aparte, para que los diffs siguientes no arrastren ruido | `24bc59c` |
| 1 | Capa compartida (`useListadoAdmin`, `DataTable`, `BannerDeError`, `Chip`, `RangoDeFechas`, `Severidad`, `PanelVacio`) y cinco modales que pasan a ser diálogos de verdad | `be02526` |
| 2 | Los cuatro listados migran a la capa; «falló» deja de pintarse como «no hay nada» | `5c3c9c4` |
| 3 | Sale de las páginas solo lo que de verdad se reutiliza | `01d0707` |
| 4 | Tabla con nombre, ordenable con teclado, avisa de las columnas ocultas a 768 px; ayudas y vocabulario sin jerga | `b750bc7`, `13b0d39` |
| — | Hallazgo grave del camino: el seudónimo de los CSV era precalculable (§12.1, D-08) | `4e84b8e`, `7841014` |
| — | Los 15 hallazgos del `/review` de las fases 0-4 | `97697b5`, `3a26b1b`, `394f413` |
| 5 | Accesibilidad, jerarquía de encabezados, navegación con teclado y red de pruebas end-to-end | esta sección |

### 13.2 Criterio de aceptación de la fase 5

- **Objetivo declarado: WCAG 2.2 nivel AA**, más las buenas prácticas de axe. Hasta esta fase no había nivel objetivo declarado.
- **Instrumento:** axe-core 4.13 en Chromium real —no en jsdom—, con el cálculo de **contraste encendido**, a 1440 y 768 px.
- **Alcance en reposo: 22 pantallas** al medirse (2026-09-22). Las ocho páginas como administrador y la cola de eventos como revisión clínica, a los dos anchos, más las cuatro pestañas de Métricas que no son la inicial. Desde el retiro del estudio (2026-10-18, decisión 63) son **19**: sin «Cargar datos del estudio» ni la pestaña «Estudio».
- **Alcance en estados: 24 con axe** al medirse, que es donde más se escondían los fallos (uno era «Métricas → Estudio», retirado con la decisión 63):
  - la ficha de usuario, abierta y con sus cinco diálogos (seis estados);
  - la acción masiva, una búsqueda sin resultados y el listado con el servidor caído;
  - las filas desplegadas de Reportes y de la Bitácora, que la siembra de las e2e deja siempre (hasta el 2026-11-02 la prueba se saltaba si la base local no tenía filas; ahora falla y dice qué falta);
  - la cola por grupos, en lista y con el servidor caído;
  - la ficha del estudiante vista por revisión clínica;
  - Métricas → Estudio **con** resultados y Métricas → Seguridad con un grupo elegido (este último, del 2026-09-26, R2-1);
  - Configuración con el texto completo desplegado;
  - el Resumen con el servidor caído;
  - el menú móvil a 390 px;
  - «Cambiar contraseña» abierto desde el pie del menú: como administración, como revisión clínica, en un móvil a 390 px y con el aviso de contraseña actual incorrecta (cuatro estados, del 2026-10-13).

  La ayuda abierta con teclado se prueba como comportamiento, sin axe. Hasta el 2026-09-26 este apartado decía «21 estados», y la auditoría del 2026-09-24 contó 19 medidos.
- **Umbral: cero violaciones**, sin excepciones ni reglas desactivadas.

### 13.3 Resultado

| Regla de axe | Gravedad | Antes | Después |
|---|---|---|---|
| `color-contrast` | seria | 208 nodos en 20 pantallas | 0 |
| `target-size` (WCAG 2.5.8, nueva en 2.2) | seria | 46 nodos en 12 pantallas | 0 |
| `heading-order` | moderada | 7 | 0 |
| `empty-table-header` | menor | 6 | 0 |
| `nested-interactive` | seria | 4 | 0 |
| **Total en reposo** | | **271 nodos** | **0** |

En los estados aparecieron además `aria-allowed-role` en las dos fichas laterales y contrastes insuficientes en los diálogos (mensajes de validación, antetítulos, botones verdes). También quedaron en cero.

Una advertencia de método: la primera medición de estados dio dos falsos «serios». axe midió con un diálogo todavía desvaneciéndose, con sus colores mezclados con el velo de detrás. Toda medición espera ahora a que no quede ninguna animación en curso (`esperarQuietud`, en `frontend/e2e/apoyo-panel.ts`).

### 13.4 Qué se arregló, por causa

| # | Causa | Síntoma | Arreglo |
|---|---|---|---|
| 1 | Un reset `button, input, select, textarea { font: inherit; color: inherit }` **sin capa** en `index.css` | Las utilidades de Tailwind v4 viven en `@layer utilities`, y lo que no tiene capa les gana a todas. Ningún `text-*` ni `font-*` de un control hacía nada: los botones primarios salían con texto casi negro sobre rojo (2,4:1) y el «Eliminar» rojo, negro | Retirado: duplicaba el preflight de Tailwind, que sí vive en `@layer base`. Antes de tocarlo se comparó el estilo computado de todos los controles de 27 pantallas: **0 cambios en los 6.528 controles del estudiante y de las páginas públicas**, 81 en el panel, todos hacia su diseño. El análisis del código encontró además 3 controles del estudiante en estados que esas pantallas no pintan —`Segmented` y `NativeSelect` en Ajustes, y la × de los avisos—: ahora pintan las clases que declaran (la ×, medida, pasa de 15 a 16 px) |
| 2 | Texto secundario con opacidad por debajo del 60 % (`text-text-primary/40…/55`, 70 usos) | 3,5:1 sobre blanco | `text-ink-500`: el token que el sistema de diseño asigna al texto secundario (5,7:1), expuesto como utilidad por un bloque `@theme inline` |
| 3 | `--ink-400` usado como color de texto | 3,87:1 sobre blanco (3,66:1 sobre el papel `--ink-50`; aquí decía 4,06:1 hasta el 2026-09-26); el sistema de diseño lo reserva a los placeholders | `--ink-500`, o `--ink-300` sobre el fondo oscuro del pie de la barra lateral |
| 4 | Estados con texto de nivel 600 sobre fondo 50, y el verde y el ámbar del tema (#16a34a, 3,2:1; #f59e0b, 2,2:1) | Píldoras, avisos, tamaños del efecto, valores p | Texto de nivel 700 —la regla de píldoras del propio sistema de diseño— y `--success-700` de fondo cuando el texto es blanco |
| 5 | Objetivos pequeños | `InfoHint` medía 13×13 y agrandaba su zona con un `::before` que axe no ve; la «×» de las palabras clave, 15×15 | Caja real de 24×24 en los dos, con márgenes negativos para no ocupar más sitio |
| 6 | `MetricCard` era un `<button>` con la ayuda dentro | Un control dentro de otro: el lector no llega a la ayuda | «Botón estirado»: el botón es el título, y su `::after` cubre la tarjeta |
| 7 | `ChartCard` fijaba siempre `h3` | Salto de h1 a h3 en el Resumen y en cuatro de las cinco pestañas de Métricas | Nivel explícito: `h2` bajo el `h1` de la página, `h3` bajo las secciones de Bienestar |
| 8 | Cabeceras de tabla vacías | Columna de desplegar de `DataTable`; columna del «›» del Resumen | Texto solo para el lector en la primera; la segunda es decoración y se oculta al lector |
| 9 | El título de la pestaña era «Mabel» en las ocho páginas | Ni el historial ni un lector distinguían Usuarios de la Bitácora (WCAG 2.4.2) | `Página · Panel administrativo · Mabel IA`, sacado de la misma miga de pan |
| 10 | Ningún salto al contenido | Más de una docena de paradas del tabulador antes de la primera fila, en cada página | «Saltar al contenido principal», primera parada, lleva el foco al `<main>` |
| 11 | La miga de pan navegaba con botones | Se anunciaban como botones y no se podían abrir en otra pestaña | `<nav><ol>` con enlaces y `aria-current="page"` en el último tramo |
| 12 | **Teclado: lo que axe no ve** | La ficha de un estudiante solo se abría pulsando la fila con el ratón (WCAG 2.1.1, **nivel A**); «Asignar grupo» y «Acciones» declaraban `role="menu"` sin navegación con flechas; las dos fichas laterales se declaraban `aria-modal` y dejaban escapar el tabulador a la tabla de detrás | El correo de cada fila es un botón que abre la ficha; los dos desplegables siguen el patrón *disclosure* (Tab, Escape, foco de vuelta al botón); las fichas usan `useDialogoModal` —con el parámetro `pausado` mientras tienen un diálogo encima, para que al cerrarlo el foco vuelva a su botón— y se nombran por su antetítulo, que no cambia («Detalle de usuario»): el título con el nombre de la persona se pinta «Cargando…» justo cuando entra el foco, que es cuando se anuncia el nombre |
| 13 | Un texto que mentía | Métricas decía «Cifradas a propósito» sobre palabras que ya iban en claro (§6.5) | Texto corregido; el campo `keyword_anonymized` pasa a llamarse `keyword` |

### 13.5 Lo que queda fuera

- ~~**La adopción de la capa compartida es parcial, a propósito.**~~ **Completada el 2026-10-17** (cambio `repaso-del-panel`, que absorbió ⑬): el Resumen, Configuración, Métricas y las dos fichas usan `BannerDeError`, el formato de fechas y de cifras comunes y `RangoDeFechas`, y `frontend/src/test/capa-compartida-del-panel.test.ts` falla si vuelve una copia (`docs/FRONTEND_COMPONENTS.md`, «Capa compartida, completa»).
- **Los placeholders siguen en `--ink-400`** (3,87:1 sobre blanco) por decisión del sistema de diseño. axe no mide placeholders.
- ~~**Dos violaciones de WCAG 2.2 AA en estados que la red solo mide si la base tiene los datos que los producen**~~ (CAL2-03, auditoría del 2026-09-24). **Cerradas el 2026-10-17** (cambio `repaso-del-panel`): las fichas usan `--success-700` y `--warn-700` (`metricas-rendimiento-un-dia.test.tsx`, D1P-M1, y el estado «Métricas · Rendimiento con un solo día» de `panel-estados.spec.ts`), y el visor del consentimiento es `keyboardScrollable` con nombre (`consentimiento-en-configuracion.test.tsx`, D1P-M2, y el estado del texto completo, que ahora simula un texto más largo que su caja). Lo que decía este punto:
  - Con un solo día de datos, las fichas P50 y P95 de Métricas → Rendimiento pintan el valor con los colores de gráfica `success` y `warning` (`TabTechnical.tsx`, en `components/admin/metricas/`): 3,76:1 y 3,18:1 sobre blanco, según axe. Arreglo: `--success-700` y `--warn-700`.
  - El visor del texto completo del consentimiento en Configuración (`Config.tsx:241-246`) no se puede desplazar con el teclado. Arreglo: `keyboardScrollable` y `ariaLabel` en su `Scrollable`.
- **La parte del estudiante no se auditó en navegador en esta fase.** Tiene axe en jsdom, sin contraste (`vistas-de-sesion.test.tsx`), y su pestaña sigue diciendo «Mabel».
- **Nada de esto es una prueba con usuarios.** axe verifica los criterios que se pueden automatizar; los que dependen del juicio —orden lógico de lectura, textos que se entienden, que la ayuda ayude— no los verifica ninguna herramienta. Tampoco se ha pasado un lector de pantalla real (NVDA, VoiceOver).
- **Dos huecos de foco que quedan abiertos.** Cuando una acción masiva termina bien, la selección se vacía, la barra entera desaparece y el foco cae al documento: decidir adónde debe ir exige diseño, no un parche. Y Ajustes, en la parte del estudiante, hospeda sus sub-diálogos con la forma antigua del hook (`abierto && !haySubModal`), así que al cerrar uno el foco vuelve al panel y no al botón que lo abrió.
- **Los e2e no corren en el CI.** Necesitan backend y base de datos arriba (ver `docs/TESTING_STRATEGY.md` §4.5).

### 13.6 Red de pruebas

| Suite | Qué fija |
|---|---|
| `frontend/e2e/panel-accesibilidad.spec.ts` (23) | Las 8 pantallas —las siete del administrador, desde que se retiró «Cargar datos del estudio» (2026-10-18), y la cola del revisor clínico— a 1440 y 768 px: cero violaciones de axe, un solo `h1`, ningún salto de nivel y el título de la pestaña; las otras tres pestañas de Métricas; el salto al contenido; que las utilidades de Tailwind lleguen a los controles. Y, desde el 2026-10-18, **dos metapruebas del arnés**: ve un `aria-label` que el lector no lee (el incompleto `aria-prohibited-attr`, que con solo las violaciones no veía: ⑬-N2) y no cuenta un contraste que axe no sabe medir (sobre un degradado), que axe sí deja en incompleto |
| `frontend/e2e/panel-estados.spec.ts` (50) | 24 estados con axe (el vigésimo, Métricas → Seguridad con un grupo elegido, del 2026-09-26; los cuatro últimos, de «Cambiar contraseña», del 2026-10-13), más doce comportamientos. Dos son del menú en móvil: cerrado no recibe el foco del teclado y abierto sí, y al cerrarse con el foco dentro, el foco pasa al botón que lo abre. Dos son de «Cambiar contraseña»: se abre sin ratón, retiene el foco y lo devuelve, y al guardar avisa y se cierra. En móvil, además, su estado comprueba que el diálogo ocupa la pantalla, que nada lo tapa y que el foco vuelve al botón del menú; y con la contraseña actual incorrecta, que lo dice y que la sesión sigue abierta. Los otros ocho son de teclado: la ficha se abre sin ratón, retiene el foco y lo devuelve; al cerrar un diálogo abierto desde la ficha, el foco vuelve a su botón; las dos fichas se anuncian con un nombre que no cambia mientras cargan; «Acciones» se recorre con Tab y se cierra con Escape; al cerrar la acción masiva, el foco vuelve a «Acciones»; la ayuda responde al foco; una tarjeta del Resumen navega con Enter; el revisor clínico acaba en `/403` fuera de su página Desde el 2026-10-18 (cambio `repaso-del-panel`): la cola en un móvil con los dos roles —el contador y el primer evento a la vista, los filtros plegados (P09)—, Reportes con y sin severidad, el consentimiento más largo que su caja (simulado: se desplaza, entra en el orden del tabulador y tiene nombre), el Resumen con pendientes y su camino, y con el teclado, apagar la detección: el diálogo empieza en «Mantener la detección activa» y Escape lo deshace todo y devuelve el foco al interruptor. Se retiró «Métricas · la pestaña Estudio con resultados» con la pestaña |
| `frontend/src/components/__pruebas__/modales-son-dialogos.test.tsx` (+10) | Las dos fichas laterales cumplen el contrato de diálogo |
| `frontend/src/components/admin/__pruebas__/cambiar-contrasena-desde-el-panel.test.tsx` (8) | El pie del menú ofrece «Cambiar contraseña» a los dos roles de personal; el diálogo se pinta fuera del menú; Escape devuelve el foco; con el cajón del móvil abierto, lo cierra y el foco vuelve al botón del menú; al guardar llama a `PUT /auth/change-password`, avisa y se cierra; con la actual incorrecta lo dice y no se cierra; al cancelar no deja escritas las contraseñas |
| `frontend/src/components/settings/__pruebas__/cambio-de-contrasena.test.tsx` (4) | Con el cliente de verdad y su interceptor: la contraseña actual errónea (403) no cierra la sesión y lo dice; un 401 en esa ruta sí la cierra; mientras guarda o envía el enlace, el diálogo no se cierra, sus botones de salida se apagan y la petición lleva plazo |
| `frontend/e2e/contrasena-actual-incorrecta.spec.ts` (1) | En los Ajustes del estudiante y contra el servidor de verdad: una contraseña actual equivocada responde 403, se avisa y la sesión sigue abierta |
| `backend/tests/test_contrasena_del_personal.py` (7) | Con la aplicación entera: cualquier cuenta con sesión cambia su contraseña y la bitácora lleva su rol; la contraseña actual incorrecta responde 403; y fuera del inicio de sesión solo el middleware responde 401 |
| `backend/tests/test_token_de_prueba.py` (11) | El script que firma los tokens de las pruebas del personal se niega a trabajar contra una base que no sea local o en un entorno que sirve un dominio público |

**Cada prueba nueva se mutó.** Se revirtieron diez de los arreglos de la fase —el reset sin capa, el título, el nivel de `ChartCard`, el botón del correo, el Escape del desplegable, el contraste de `PanelVacio`, la guarda de la cola de crisis, el salto al contenido, la trampa de foco de la ficha y la caja de 24 px de la ayuda— y cuatro de los que trajo su `/review` —la pausa de la ficha, el foco antes de cerrar el desplegable, el nombre estable y la guarda del dominio público—. En los catorce cayó la prueba que dice vigilarlo, con su mensaje.

### 13.6.bis La matriz de tamaños (decisión 51, 2026-10-18)

`frontend/e2e/panel-responsive.spec.ts` recorre el panel en los 17 tamaños de la decisión 51 —seis teléfonos de pie (320×568 a 430×932), dos tumbados (667×375 y 844×390), cuatro tabletas (768×1024 a 1180×820) y cinco escritorios (1280×800 a 2560×1440)— con las pantallas en el estado que se mide: las siete páginas del administrador, las cuatro pestañas de Métricas, la ficha con «Acciones sobre la cuenta» desplegado, un evento y un reporte desplegados y el menú del móvil abierto; y, como revisión clínica, la cola con una conversación desplegada, en lista y la ficha del estudiante. Cada pantalla se carga una vez y se cambia el tamaño de la ventana, como al girar el teléfono.

En cada tamaño, seis mediciones (`frontend/e2e/medidas-de-pantalla.ts`), que devuelven una frase por defecto con el elemento que lo tiene:

| Medición | Qué falla |
|---|---|
| Desplazamiento lateral | El documento, `<main>` o un diálogo abierto se desplazan de lado. La tabla ancha, que desplaza de lado a propósito, no cuenta |
| Controles que se pisan | Dos controles se solapan al menos 2×2 px. Se comparan enteros si los desplaza el mismo contenedor (lo que se pisa en `<main>` se pisa al bajar), y si no, solo lo que se ve. Con un diálogo abierto cuenta lo de dentro; con el velo del menú, lo que flota encima; lo de un desplegable abierto no se compara con lo que tapa |
| Texto cortado | Un texto recortado por su caja o por un antepasado que corta (`overflow: hidden` o `clip`, no uno que desplaza). Se admite la elipsis con el texto entero en `title` |
| Contenido inalcanzable | Un control recortado por un antepasado que corta, antes del principio de uno que desplaza (el lado izquierdo de un contenido centrado más ancho que su caja) o fijo y fuera de la ventana sin nada que lo desplace hasta ella |
| Zonas táctiles | WCAG 2.5.8: 24×24 px, contando la capa `::before` que agranda la zona, o el círculo de 24 px centrado en el control no toca otro. Un enlace dentro de una frase queda fuera, como dice la norma |
| Ancho en una pantalla grande | A 1920 y 2560 px, la página mide 1440 px como mucho, centrada en `<main>`, con su título a la vista |

Lo que recorta a un elemento se lee por su cadena de bloques contenedores, no por sus antepasados: un `position: absolute` se escapa de los que no están posicionados, y un `fixed`, de todos salvo los que llevan `transform` o `filter`. La primera versión daba el menú desplegable de la ficha por recortado por un contenedor que no lo recorta.

**Seis metapruebas** meten cada defecto en una pantalla de verdad y exigen que se vea, con dos contrapruebas: la elipsis con su `title` no es un texto cortado y el enlace dentro de una frase no es una zona táctil pequeña. Los estilos del defecto se ponen por el CSSOM, para que la política de contenido del build no los bloquee. Mutaciones D1P-M34a-f (cada medición apagada) y M34c2 (la elipsis sin `title` admitida) tumban su metaprueba; D1P-M40 y M40b, el arreglo de Configuración deshecho, la de Configuración.

**Lo que encontró** el primer día: Configuración bajo 640 px (§9). Nada más, después de afinar las mediciones contra sus falsos positivos: la tabla de Usuarios a 1280 px, cuyo texto «salía» del contenedor redondeado aunque lo que lo recorta es el que desplaza, y el desplegable de la ficha, que tapa a propósito lo que tiene debajo.

**Solo Chromium.** WebKit no está instalado ni declarado en `playwright.config.ts`, así que Safari no se mide. Tampoco el giro real del teléfono ni el teclado en pantalla: la ventana cambia de tamaño, no de orientación.

### 13.7 Historial de fixes

| Fecha | Fix | Dónde |
|---|---|---|
| 2026-09-22 | Reset de controles sin capa retirado | `frontend/src/index.css` |
| 2026-09-22 | Texto secundario a `--ink-500`; estados a nivel 700 | 70 usos en el panel, más `Config`, `Metrics` y los diálogos |
| 2026-09-22 | Zona pulsable real de 24×24 | `InfoHint`, «×» de palabras clave |
| 2026-09-22 | Tarjeta de métrica sin controles anidados | `MetricCard`, `.tarjeta-metrica` |
| 2026-09-22 | Jerarquía de encabezados | `Dashboard`, `ChartCard` en `Metrics` |
| 2026-09-22 | Título por pestaña, salto al contenido, miga de pan en lista de enlaces | `AdminHeader`, `AdminLayout` |
| 2026-09-22 | Ficha abrible con teclado; desplegables *disclosure* | `Users` |
| 2026-09-22 | Fichas laterales como diálogos (`useDialogoModal`) | `UserDetailDrawer`, `StudentFilePanel` |
| 2026-09-22 | Texto falso «Cifradas a propósito»; campo `keyword` | `Metrics`, `metrics_service.py` |
| 2026-09-22 | Los tokens de texto, utilidades de Tailwind (`text-ink-500`, `text-danger-700`, `text-success-700`, `text-warn-700`): 96 usos migrados, 169 elementos con el mismo color computado antes y después | `index.css` (`@theme inline`) y 10 ficheros |

### 13.8 Conclusión operativa (para el Manual técnico)

El panel de administración de Mabel IA se verificó el 2026-09-22 contra WCAG 2.2 nivel AA con axe-core en un navegador real, con el contraste incluido, en 22 pantallas y en los estados de interacción de §13.2 (hoy 24). En lo medido quedó sin ninguna violación, desde 271 nodos con fallo. No es un panel sin violaciones: la auditoría del 2026-09-24 encontró dos en estados que dependen de los datos de la base (CAL2-03, §13.5), pendientes de corregir. La verificación automática se completó con pruebas del comportamiento de teclado que ninguna herramienta de auditoría mide: que cada acción se alcance sin ratón, que los diálogos retengan y devuelvan el foco, y que los desplegables se cierren con Escape. 52 pruebas de extremo a extremo fijan ese estado (51 hasta el 2026-09-26), y cada una se comprobó haciéndola fallar. Lo que esta verificación no cubre se declara en §13.5: los criterios que dependen del juicio humano, el uso con un lector de pantalla real y la validación con el personal de Bienestar, que es a quien está dirigido el panel.

---

*Documento vivo. Cada sección se expande al validarse contra BD y mockups.*
