# Decisiones del Proyecto — Mabel IA

> **Estado**: alineado al 2026-05-24 · commit `4d124e2`
> **Fuente de verdad**: este archivo + `MEMORY.md` (auto-memoria del proyecto)
> **Reemplaza**: la sección "Parte G — Decisiones" de Notion "Interfaces MVP" (congelada en D-15) y el bloque de discrepancias del PO disperso en memorias.

Este documento consolida **todas las decisiones técnicas, de producto y de proceso** que rigen al proyecto Mabel IA. Está organizado en cuatro bloques cronológicos:

1. **Decisiones canónicas D-01 a D-15** — Decisiones de producto / legal / UX. Esta es la numeración **oficial actual**; no confundir con la "D-XX del snapshot Notion 2026-03" que aparece en `docs/AGENTES.md` §9.1 como **DT-XX** ("Decisiones Técnicas") y cubre infraestructura (stack, motor BD, constraints internos). Ambas listas son válidas y complementarias; el mapeo histórico está en `docs/AGENTES.md` §9.3.
2. **Decisiones del Product Owner 2026-02-23 (PO-1 a PO-25)** — Discrepancias resueltas en sesión PO entre mockups y especificación. Ejemplos como "SOS solo FAB" (PO-2) y "Sidebar 220px" (PO-6) son decisiones PO; en docs antiguos a veces aparecían numeradas como D-07 / D-09 — usar `PO-N` para evitar colisión.
3. **Decisiones post-MVP (D-16 a D-22)** — Decisiones tomadas durante la implementación (mayo 2026). Esta numeración es **canónica y formal**, no "propuesta".
4. **Workflow agreements** — Acuerdos de proceso que no son decisiones técnicas pero rigen cómo el equipo trabaja.

Cada decisión incluye: **fecha**, **propuestos por**, **decisión**, **motivación** y **impacto** (archivos / artefactos afectados).

---

## 1. Decisiones canónicas D-01 a D-15

### D-01 — Login unificado (estudiante + admin en mismo formulario)
- **Fecha**: 2026-02
- **Propuesto por**: Ag.02 (Software Architect), Ag.05 (Frontend), Ag.09 (UX/UI)
- **Decisión**: Una sola pantalla `/login`. El backend devuelve el `role` en el JWT; el frontend redirige post-login al área correspondiente (estudiante → `/home`, admin → `/admin`).
- **Motivación**: simplificar el surface área de autenticación; evitar mantener dos páginas casi idénticas; reducir superficie de ataque.
- **Impacto**: `frontend/src/pages/Login.tsx` único; `frontend/src/guards/RoleGuard.tsx` se encarga del routing post-login.
- **Estado**: ✅ implementado.

### D-02 — Panel SOS como componente flotante (no página separada)
- **Fecha**: 2026-02
- **Propuesto por**: Ag.08 (Safety), Ag.09 (UX/UI)
- **Decisión**: El panel SOS es un modal/overlay activable desde cualquier pantalla autenticada vía un FAB (Floating Action Button) en la esquina inferior derecha. NO es una ruta dedicada.
- **Motivación**: el SOS debe ser accesible en cualquier momento durante una conversación de crisis sin perder el contexto del chat. Una página separada interrumpiría el flujo.
- **Impacto**: `frontend/src/components/sos/SosPanel.tsx` + `SosFab`. Cero rutas SOS en `App.tsx`.
- **Estado**: ✅ implementado.

### D-03 — Recuperación de contraseña simplificada para MVP
- **Fecha**: 2026-02
- **Propuesto por**: Ag.04 (Backend), Ag.11 (DevOps)
- **Decisión**: Para el MVP, el endpoint `POST /api/v1/auth/forgot-password` registra la solicitud y genera el token, pero el envío automático por correo NO está habilitado. El estudiante debe contactar al admin manualmente para que le entregue el enlace.
- **Motivación**: integrar un servicio SMTP/SendGrid añade complejidad operativa y costo recurrente. Para 30 estudiantes piloto, el flujo manual es suficiente.
- **Impacto**: backend implementa el flujo completo; frontend muestra un mensaje "Función en habilitación — contacta al administrador". `password_reset_tokens` table opera normal.
- **Estado**: ✅ implementado parcial (token generado, email manual).

### D-04 — Recharts para gráficas del admin
- **Fecha**: 2026-02
- **Propuesto por**: Ag.05 (Frontend), Ag.13 (Research & Analytics)
- **Decisión**: Usar `recharts` como librería de gráficas en el panel admin. NO usar Chart.js, D3, Plotly u otras alternativas.
- **Motivación**: Recharts tiene buena integración con React (declarativo), bundle pequeño (~50KB), curva de aprendizaje baja, suficiente para las gráficas requeridas (línea, barra, dona). Las alternativas eran más pesadas o requerían más código boilerplate.
- **Impacto**: `frontend/package.json` incluye `recharts ^3.8.1`. Componentes en `frontend/src/components/admin/charts/`.
- **Estado**: ✅ implementado.

### D-05 — Derechos ARCO como sección en Preferencias
- **Fecha**: 2026-02
- **Propuesto por**: Ag.09 (UX/UI), Ag.12 (Ethics, Privacy & Compliance)
- **Decisión**: Los derechos ARCO (Acceso, Rectificación, Cancelación, Oposición) se acceden desde la sección "Preferencias" (Settings), NO desde una ruta separada `/derechos-arco` o un menú diferente.
- **Motivación**: el estudiante busca controles de privacidad junto a sus otras preferencias. Una página separada los esconde y baja la tasa de ejercicio efectivo del derecho.
- **Impacto**: pestaña "Mis datos (ARCO)" dentro del modal `Settings.tsx`. Refactor 2026-05-23 fusiona ARCO con la pestaña "Consentimiento" en una sola tab (commit `543f4b9`).
- **Estado**: ✅ implementado.

### D-06 — Logs de auditoría en tabla separada (`audit_logs`)
- **Fecha**: 2026-02
- **Propuesto por**: Ag.03 (Database), Ag.04 (Backend), Ag.12 (Ethics)
- **Decisión**: Las acciones administrativas y eventos relevantes para auditoría se registran en una tabla dedicada `audit_logs`, no en logs textuales del sistema ni mezclados en `messages`/`sessions`.
- **Motivación**: trazabilidad legal, búsqueda por usuario/acción/fecha, integridad referencial con `users`, posibilidad de exportar como evidencia para Defensoría del Pueblo o auditoría interna.
- **Impacto**: tabla `audit_logs` (Evo 004, extendida en Evo 008 con `actor_role`). Servicio `backend/app/services/audit_service.py`.
- **Estado**: ✅ implementado.

### D-07 — No se implementa chat en tiempo real multi-usuario
- **Fecha**: 2026-02
- **Propuesto por**: Ag.02 (Software Architect), Ag.04 (Backend)
- **Decisión**: El sistema NO incluye chat entre usuarios humanos (estudiante↔estudiante o estudiante↔profesional). Solo conversación 1:1 con Mabel.
- **Motivación**: el alcance del MVP es psicoeducación asistida por IA. Chat humano introduce complejidad de moderación, latencia real-time, presencia, y obligaciones legales (telesalud, supervisión profesional) que escapan al estudio cuasiexperimental.
- **Impacto**: no se implementan WebSockets para mensajes inter-usuario; SSE es solo para streaming de respuestas de Mabel.
- **Estado**: ✅ enforced.

### D-08 — Empty states con acción sugerida
- **Fecha**: 2026-02
- **Propuesto por**: Ag.09 (UX/UI), Ag.08 (Safety)
- **Decisión**: Cuando una vista no tiene datos (sin sesiones, sin reportes, sin safety_events, etc.), mostrar un estado vacío que incluya: ilustración o icono, explicación de por qué está vacío, y un botón de acción sugerida ("Iniciar primera conversación", "Configurar alertas", etc.).
- **Motivación**: empty states "frío" (solo "No hay datos") generan abandono. Una acción sugerida convierte el vacío en una invitación.
- **Impacto**: componente `EmptyState` reutilizable (retirado el 2026-09-07 por falta de uso, ver D-25). Aplicado en sidebar de sesiones, lista de reportes admin, etc.
- **Estado**: ✅ implementado.

### D-09 — Consentimiento con scroll obligatorio
- **Fecha**: 2026-02
- **Propuesto por**: Ag.12 (Ethics), Ag.09 (UX/UI)
- **Decisión**: La pantalla de consentimiento (`/consent`) deshabilita el botón "Acepto" hasta que el usuario haga scroll hasta el final del documento legal. Esto fuerza una lectura mínima.
- **Motivación**: cumplimiento de la Ley 1581/2012 (consentimiento informado **previo** y **explícito**). Un "Acepto" sin scroll es vulnerable a impugnación legal.
- **Impacto**: `frontend/src/pages/Consent.tsx` implementa el guard de scroll. Persiste el evento en `consents` con `accepted_at`.
- **Estado**: ✅ implementado.

### D-10 — Tabla `password_reset_tokens` separada de `users`
- **Fecha**: 2026-02
- **Propuesto por**: Ag.03 (Database), Ag.04 (Backend)
- **Decisión**: Los tokens de reset de contraseña viven en su propia tabla con FK a `users`, NO como columnas adicionales en `users` (`reset_token`, `reset_expires_at`).
- **Motivación**: un usuario puede tener múltiples solicitudes simultáneas (raro pero posible); separar permite invalidar batch (`DELETE WHERE user_id=X`); auditoría más limpia (cuántas veces pidió reset un usuario); evita inflar `users` con campos transitorios.
- **Impacto**: tabla `password_reset_tokens` (PK uuid, `user_id` FK CASCADE, `token` hash, `expires_at`, `used_at`).
- **Estado**: ✅ implementado.

### D-11 — Instrumentos SUS / Empatía administrados externamente
- **Fecha**: 2026-02
- **Propuesto por**: Ag.13 (Research), Ag.04 (Backend)
- **Decisión**: El SUS (System Usability Scale) y la rúbrica de empatía/alianza NO se administran dentro de la app Mabel. Se hacen con Google Forms / formulario externo y se importan los resultados via API admin (D-13).
- **Motivación**: poner un cuestionario clínico dentro del flujo de chat distorsiona el estudio (efecto observador). Externalizar separa "uso de Mabel" de "evaluación del uso".
- **Impacto**: tabla `survey_responses` recibe imports; tabla `empathy_ratings` recibe ratings inter-rater hechos por el equipo de investigación.
- **Estado**: ✅ implementado.

### D-12 — 3 interfaces adicionales (42 total)
- **Fecha**: 2026-02
- **Propuesto por**: Ag.12 (Ethics), Ag.08 (Safety), Ag.09 (UX/UI)
- **Decisión**: Añadir 3 interfaces al catálogo MVP que originalmente era 39: #40 (ARCO modal), #41 (Consentimiento rechazado), #42 (Cambio de contraseña modal). Total: 42.
- **Motivación**: la versión inicial olvidaba flujos legales completos.
- **Impacto**: catalog `docs/INTERFACES_MVP.md` ahora documenta 42 (44+ post-implementación con `#43 Voice` y `#44 Empathy Ratings`).
- **Estado**: ✅ implementado.

### D-13 — Importación de resultados de investigación vía API
- **Fecha**: 2026-02
- **Propuesto por**: Ag.04 (Backend), Ag.13 (Research)
- **Decisión**: Los resultados externos (SUS, empatía, encuestas pre/post) se importan al sistema vía endpoints admin (POST `/admin/survey-responses/import`, similar para empathy), NO por carga manual en BD.
- **Motivación**: trazabilidad (audit_log), validación de schema, idempotencia, evitar errores manuales en SQL.
- **Impacto**: rutas admin para import. Las tablas reciben datos solo vía API.
- **Estado**: ✅ implementado.

### D-14 — Hard DELETE de usuarios + `safety_events.user_id` SET NULL
- **Fecha**: 2026-02-26 (decisión); consolidado en el initial migration Alembic (no existe migración `005c` como archivo; las "Evo 002…005c" eran labels narrativos de marzo 2026, ver `docs/AGENTES.md` §9.4)
- **Propuesto por**: Ag.02, Ag.03, Ag.04, Ag.12 (unánime)
- **Decisión**: Cuando un estudiante elimina su cuenta (`DELETE /users/me`), se hace **hard DELETE** inmediato + CASCADE sobre todas sus tablas relacionadas, EXCEPTO `safety_events.user_id` que cambia a `ON DELETE SET NULL` para preservar el evento como anónimo (cuenta para métricas de safety, NO se borra el evento como tal).
- **Motivación**: Ley 1581/2012 derecho de supresión (Art. 8 lit. e). Hard DELETE evita riesgos de "datos remanentes" que el titular cree haber borrado. La excepción de safety_events.user_id preserva la línea base epidemiológica (Defensoría del Pueblo puede solicitar agregados históricos sin reconstruir identidades).
- **Impacto**: `safety_events.user_id` NULLABLE con `ON DELETE SET NULL` (vigente desde el initial migration `08b6189ffc35` — el SET NULL ya estaba allí). `account_service.delete_account()` ejecuta CASCADE limpio + emite `audit_log` con `actor_id=NULL` y `details={email_snapshot}` antes del DELETE. Efecto colateral en `safety_events.session_id`: también queda NULL (CASCADE indirecto vía borrado de `sessions`).
- **Estado**: ✅ implementado.

### D-15 — Mabel IA se distribuye como PWA
- **Fecha**: 2026-03-01
- **Propuesto por**: Ag.02 (Architect), Ag.05 (Frontend), Ag.09 (UX/UI)
- **Decisión**: La SPA React se empaqueta como Progressive Web App (PWA) usando `vite-plugin-pwa`. Instalable desde el navegador, cache-first para assets, network-first para API, modo standalone.
- **Motivación**: estudiantes acceden mayoritariamente desde móvil. PWA elimina la necesidad de publicar en App Store / Play Store (caro y burocrático), pero permite "instalar" como app desde Chrome/Safari móvil.
- **Impacto**: documentado en Notion. **Estado real al 2026-05-24**: `vite-plugin-pwa` NO está instalado en `frontend/package.json`. Decisión registrada pero implementación pendiente.
- **Estado**: 🟠 decidido, **NO implementado** (pendiente Fase 10).

---

## 2. Decisiones del Product Owner — 2026-02-23

Sesión de PO que resolvió **25 discrepancias** entre mockups y especificación de interfaces. Detalle completo en `MEMORY.md` (sección "Decisiones PO — Discrepancias Mockups vs Notion"). Resumen ejecutivo:

| # | Decisión | Resultado |
|---|---|---|
| PO-1 | Layout — todas las páginas autenticadas tienen sidebar (incluida #15 Settings) | Sidebar 220px ambos roles |
| PO-2 | SOS — solo FAB flotante, NO en header | 🟠 **Superseded por D-25** (2026-09-07): desde mayo 2026 el SOS es una píldora `SosButton` en el header de cada página + sidebar; el FAB flotante se retiró del código |
| PO-3 | TTS Chat — auto-play + mute global (sin controles por burbuja) | `useTts` hook implementado |
| PO-4 | TTS Avatar — solo mute (consistente con chat) | Confirmado |
| PO-5 | Subtítulos — resaltado en burbuja + mic pulsante rojo | `useSubtitles` + bg `primary/20` |
| PO-6 | Sidebar — 220px ambos roles, 4 grupos temporales, variante "desactivado" | Implementado con **268 px expandido / 60 px colapsado** (`StudentSidebarV3`); el ancho 220 nunca se aplicó. Los 4 grupos temporales sí (D-25 lo documenta) |
| PO-7 | Onboarding — 3 pasos con mockup cada uno | Implementación parcial (paso 2 fusionado con paso 3) |
| PO-8 | Métricas — crear tabs B-E completos | `frontend/src/pages/admin/Metrics.tsx` con 5 tabs |
| PO-9 | Filtros #28 — combinar: buscador + estado + consentimiento + rango registro | Admin Users con filtros |
| PO-10 | #32 — sin header (como #20/#22) | `AccessDenied.tsx` |
| PO-11 | Empty states — sin mockup, implementar desde Notion | D-08 |
| PO-12 | Componentes transversales (#36/#37/#38) — sin mockup, implementar desde Notion | Toast, ConfirmModal, Skeleton |

Páginas nuevas a crear (decisión PO): #41 Rechazo Consentimiento, #42 Modal Cambio Contraseña, #07B Onboarding Accesibilidad, #07C Onboarding Voz, #27B-E Métricas tabs.

**Estado**: 16 cambios a mockups + 3 a Notion + 6 sin cambios. Mayormente implementado.

---

## 3. Decisiones post-MVP (D-16 en adelante — no canónicas aún)

Estas decisiones se tomaron durante implementación (2026-05) pero la página Notion "Sistema de Agentes" / "Interfaces MVP" no se ha actualizado para incluirlas en su numeración formal. **Esta sección las propone como D-16 a D-22**; cuando se sincronice con Notion (si se sincroniza), se asignan números canónicos.

### D-16 (propuesta) — Brand-skin aplicado a UI student + admin
- **Fecha**: 2026-05-20 (student) + 2026-05-22 (admin)
- **Commits**: `ca845f4` (student redesign) + `543f4b9` (admin brand-skin)
- **Propuesto por**: Ag.09 (UX/UI), Ag.05 (Frontend)
- **Decisión**: Aplicar la paleta UMB (`primary: #A51916`, `accent: #0F303A`, etc.) a TODAS las pantallas. Antes Notion declaraba explícitamente "el catálogo NO define estilo visual"; esa cláusula queda revocada.
- **Motivación**: identidad visual consistente con la marca UMB. Empatía visual para el contexto de salud mental (rojos cálidos + teal calmante).
- **Impacto**: ~16 archivos de componentes y páginas modificados sin cambio funcional. Spec en `openspec/specs/admin-ui/spec.md`.
- **Estado**: ✅ implementado.

### D-17 (propuesta) — Swap del adaptador LLM a OpenAI-compat
- **Fecha**: 2026-05-21
- **Commits**: `768b17d` (Mabel-Gemma4) + memoria `llm-openai-compat-migration.md`
- **Propuesto por**: Ag.02 (Architect), Ag.04 (Backend), Ag.06 (ML/LLM, reactivado)
- **Decisión**: El `LLMProvider(Protocol)` ahora tiene dos adaptadores: `OpenAICompatAdapter` (default) y `GeminiAdapter` (fallback legacy). La env var `LLM_PROVIDER` decide cuál. Por defecto `openai_compat`, lo que permite apuntar a Modal-hosted Mabel-Gemma4, Gemini OpenAI-compat, vLLM, Ollama o cualquier `/v1/chat/completions`.
- **Motivación**: portabilidad. Cuando se entrene Mabel-Gemma4-E4B y se despliegue en Modal, el cambio es solo de env vars (no requiere redeploy de código).
- **Impacto**: `backend/app/services/llm/openai_adapter.py` (nuevo), `factory.py` (selector), `prompts.py` (sistema prompt fijo `MABEL_GEMMA4_SYSTEM_PROMPT` para flavor `mabel_gemma4`).
- **Estado**: ✅ implementado.

### D-18 (propuesta) — Mabel-Gemma4 hospedada en Modal.com
- **Fecha**: 2026-05-23
- **Commit**: `768b17d`
- **Propuesto por**: Ag.06 (ML/LLM), Ag.11 (DevOps), Ag.04 (Backend)
- **Decisión**: El modelo fine-tuneado Mabel-Gemma4-E4B (Q4_K_M GGUF ~5,0 GB; en esa fecha se creía ~3,5 GB) se hospeda en Modal.com como endpoint serverless (NVIDIA T4 16GB) con scale-to-zero tras 5min de inactividad. El backend de Mabel-IA en Railway consume vía OpenAI-compat (HTTPS).
- **Motivación**: Modal ofrece GPU bajo demanda sin costo fijo. El proyecto no puede mantener una GPU 24/7. Scale-to-zero introduce cold start de 60-90s que se cubre con UX wait layers (D-20).
- **Impacto**: env var `LLM_BASE_URL` en producción apunta a Modal. Repo separado [`github.com/ZyFalo/Gemma4-Mabel`](https://github.com/ZyFalo/Gemma4-Mabel) para el modelo (ver `docs/MODEL_TRAINING.md` para índice de sus 23 docs). Check-in inyectado en user-turn (no system) cuando `LLM_FLAVOR=mabel_gemma4` porque el system prompt está fijo en el fine-tune.
  - *Nota del 2026-09-26*: desde el 2026-05-25 el motor lo decide `system_config.llm_provider_active` (`provider_name`), y `LLM_FLAVOR` dejó de leerse. Ese día el prompt base se unificó: los dos motores recibían el del fine-tune, y el motor decidía solo el camino del contexto y el sufijo del modo voz. Gemini tiene su propio prompt desde el 2026-09-19 (`5210d0e`), y desde el 2026-09-17 el check-in va al primer turno del usuario con los dos motores. `LLM_FLAVOR` se retiró en el cambio `limpieza-previa`.
- **Estado**: ✅ implementado.

### D-19 (propuesta) — Lazy session create
- **Fecha**: 2026-05-20
- **Commit**: `ca845f4`
- **Propuesto por**: Ag.05 (Frontend), Ag.04 (Backend)
- **Decisión**: La sesión de chat NO se crea cuando el estudiante navega a `/checkin/new` o a `/chat`. Se crea recién cuando se envía el **primer mensaje** (POST a `/sessions/{tempId}/messages` con `tempId='new'`). Esto elimina sesiones huérfanas creadas por curiosidad o por error.
- **Motivación**: limpieza de datos (no inflar `sessions` con filas sin mensajes); permite navegar el catálogo de check-in sin compromiso; evita el UNIQUE constraint `uq_sessions_user_active` colisionando innecesariamente.
- **Impacto**: backend `chat_service.send_message` crea sesión si `session_id='new'`. Frontend `Chat.tsx` maneja ID temporal.
- **Estado**: ✅ implementado.

### D-20 (propuesta) — 3 capas UX para LLM cold start
- **Fecha**: 2026-05-24
- **Commits**: `ee2d3ca` + `fd089b3` (10 hallazgos de review aplicados)
- **Propuesto por**: Ag.05 (Frontend), Ag.09 (UX/UI)
- **Decisión**: Implementar 3 capas de comunicación visual del estado del LLM durante cold start:
  - **Capa 1**: texto progresivo en burbuja (5 thresholds: 0/3/10/25/60s) → `streamingStatusText.ts`
  - **Capa 2**: toast cold start cuando `health === 'cold' || 'unknown'` en el primer envío
  - **Capa 3**: `LlmStatusChip` (píldora ARIA-accessible con popover) en header del chat, 4 estados (warm/cold/down/unknown), polling con Page Visibility guard
- **Motivación**: sin esto, el usuario percibe a Mabel como "rota" durante los 60-90s de cold start. Las 3 capas reducen percepción de latencia y dan agency al usuario para entender por qué espera.
- **Impacto**: nuevos hooks (`useLlmPrewarm`, `useElapsedSeconds`), util (`streamingStatusText`), componentes (`LlmStatusChip`, `StreamingIndicator`). Endpoint `GET /api/v1/llm/health`. Page Visibility guard preserva billing de Modal scale-to-zero.
- **Estado**: ✅ implementado.

### D-21 (propuesta) — Cron L2 de redacción de message_id
- **Fecha**: 2026-05-24
- **Commit**: `8adbb54`
- **Propuesto por**: Ag.03 (Database), Ag.11 (DevOps), Ag.12 (Ethics)
- **Decisión**: Implementar un servicio cron separado en Railway que ejecuta `UPDATE safety_events SET payload = payload - 'message_id' WHERE created_at < NOW() - INTERVAL '30 days' AND payload ? 'message_id'` diariamente a las 03:00 UTC.
- **Motivación**: Ley 1581/2012 Art. 4 (minimización). Después de 30 días, la correlación entre safety_event y mensaje específico deja de tener utilidad operativa. El evento se conserva (para métricas), pero el `message_id` se redacta. Antes esto era "post-MVP" en docs.
- **Impacto**: `backend/scripts/redact_old_message_ids.py` (script async idempotente), `railway.cron.toml` (config de servicio Railway separado), `docs/DATA_RETENTION_POLICY.md` §10 (documentación), `backend/scripts/__init__.py` (marca paquete), `config.py` (`JWT_SECRET` con default vacío para que cron pueda importar Settings sin crashear).
- **Estado**: ✅ implementado. Pasos UI Railway pendientes (crear segundo servicio apuntando a `railway.cron.toml`).

### D-22 (propuesta) — Documentación viva en repo, Notion como vitrina histórica
- **Fecha**: 2026-05-24
- **Commit**: en progreso (esta migración)
- **Propuesto por**: Ag.14 (Documentation), Ag.01 (PM)
- **Decisión**: A partir de 2026-05-24, la documentación técnica vive en `docs/*.md` del repositorio. Notion queda como snapshot histórico (no se elimina, no se actualiza). Cualquier PR que afecte arquitectura, schema, deploy o flujo de usuario DEBE incluir el update del `.md` correspondiente, verificado pre-commit por el code-review skill.
- **Motivación**: drift comprobado de 11 semanas en Notion vs código. La fricción de actualizar Notion (browser, navegación, IDs) hizo que dejara de actualizarse. Markdown en repo evoluciona junto al código en el mismo PR, sin fricción.
- **Impacto**: nuevos docs en `docs/` (este archivo entre ellos). Deprecación de `TECHSTACK.md`, `DB_SCHEMA_REVIEW.md`, `DB_SCHEMA_EVOLUTION_002/004.md`, `INTERFACES_MVP_CATALOGO.md`, `REPORTE_VALIDACION_BD_INTERFACES.md`, `FASE2_*.md`, `FASE3_*.md`. `.claude/agents/AGENT_*.md` trimmed a stubs.
- **Estado**: ✅ implementado (commit `4546308`, 2026-05-24).

---

### D-23 (propuesta) — Voz en el navegador (Web Speech API) y una sola implementación de avatar

- **Fecha**: 2026-09-06
- **Commit/PR**: rama `feat/avatar` (integración del paquete `mabel-main-F.rar` del equipo)
- **Propuesto por**: compañeros del equipo (implementación); ratificado por el PO ("nos quedamos solo con una versión")
- **Decisión**: ASR y TTS se ejecutan en el navegador con la Web Speech API (`useSpeechRecognition` → `SpeechRecognition`; `useTts` → `speechSynthesis`). Se retira toda la voz de servidor: `asr_service`, `tts_service`, endpoints `/asr` y `/tts`, settings `WHISPER_*`/`PIPER_*`/`UPLOAD_DIR`, descarga de Piper en el Dockerfile y `scripts/setup-piper.sh`. El avatar queda unificado en `LayeredMabelAvatar` (capas SVG), montado en Voice, Chat y Home; `MabelAvatar` y `avatarEmotion.ts` se eliminan.
- **Motivación**: una sola versión mantenible; cero CPU de voz en Railway (Whisper `base` en CPU era lento); sin cold start de voz; imagen Docker más liviana; voces del sistema operativo.
- **Costos aceptados**: compatibilidad limitada (Firefox no soporta `SpeechRecognition`; PWA iOS por verificar); voz distinta según dispositivo; en Chrome el audio del usuario se procesa en servidores de Google. Esto último exige reflejarlo en el consentimiento informado (nueva `consent_versions`) antes del piloto — ver `docs/DATA_RETENTION_POLICY.md` §Voz. El PO fue advertido de la reserva de privacidad y decidió proceder.
- **Impacto**: `backend/app/{main,core/config}.py`, `services/admin/config_service.py`, `frontend/src/hooks/{useSpeechRecognition,useTts}.ts`, `components/voice/LayeredMabelAvatar.*`, `pages/{Voice,Chat,Home,Settings}.tsx`, `components/chat/Composer.tsx`, `Dockerfile`, `requirements.txt`, docs.
- **Estado**: 🟢 implementada en `feat/avatar`; supersede ADR #5 y ADR #6 de `TECH_STACK.md`.

### D-24 (propuesta) — Dominio institucional de registro: `@academia.umb.edu.co`

- **Fecha**: 2026-09-07
- **Commit/PR**: rama `feat/avatar`
- **Propuesto por**: PO ("solo academia")
- **Decisión**: solo correos `@academia.umb.edu.co` pueden auto-registrarse (siempre `role=student`). El dominio deja de estar hardcodeado: setting `INSTITUTIONAL_EMAIL_DOMAINS` (CSV, default `academia.umb.edu.co`) en backend y constante `INSTITUTIONAL_EMAIL_DOMAIN` en el cliente (`frontend/src/constants/auth.ts`, retirado el 2026-11-02: ver la actualización de abajo). Login, recuperación de contraseña y el admin seed no validan dominio, así que las cuentas existentes siguen entrando.
- **Motivación**: el dominio real de estudiantes UMB es `academia.umb.edu.co`. Además, código (`@umb.edu.co`), specs (`@est.umb.edu.co`) y datos de prueba estaban desalineados; esta decisión fija una sola verdad.
- **Impacto**: `backend/app/{core/config,schemas/auth}.py`, `frontend/src/{pages/Register.tsx,pages/Login.tsx,pages/ForgotPassword.tsx}` y la constante del cliente, scripts smoke, `.env.example`, docs y specs.
- **Estado**: 🟢 implementada.
- **Actualización (2026-10-18, cambio `institucion-en-un-sitio`)**: el valor por defecto de `INSTITUTIONAL_EMAIL_DOMAINS` sale de `backend/app/core/institucion.py` (ya no está escrito en `config.py`) y el cliente aprende los dominios que el servidor acepta de `GET /api/v1/system-config/institution`, porque la variable cambia por despliegue. El diálogo de cambio de correo del panel dejó de usar la constante del cliente en esa fase. **Segunda fase (2026-11-02)**: se retiró `constants/auth.ts` y la portada, el inicio de sesión, la recuperación y el registro leen los dominios con `useCorreoInstitucional`, así que el registro admite todo dominio que el servidor acepte, no solo uno. `docs/COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md` §3.

### D-25 (propuesta) — Rediseño del chat «cuaderno de bienestar»

- **Fecha**: 2026-09-07
- **Commit/PR**: rama `feat/avatar`, commits P0–P5 (`a32da29` tokens · `6c124fb` hilo · `bb14ab7` header/composer · `34330a3` panel · `dfe1b4c` limpieza · P5 docs)
- **Propuesto por**: PO («diseño más profesional y amigable, minimalista pero elegante») tras auditoría UX/UI con 22 hallazgos
- **Decisión**: una sola dirección visual para el chat y sus piezas compartidas: papel cálido (`--ink-50`), ilustración a lápiz (el avatar gris es **intencional**), rojo UMB como único acento (lo que hace el estudiante + halo del retrato mientras Mabel habla). Tipografía Nunito + **Fraunces** (display, eje SOFT) cargadas por `<link>` con preconnect; Inter retirada. Escala tipográfica y radios desde los tokens `--text-*`/`--r-*` (antes 11 tamaños y 11 radios sueltos). Rampa `--ink-600/500/400` cálida y continua con regla de contraste (texto legible ≥ 500).
- **Decisiones del PO incluidas**: (1) avatar gris se queda; (2) alcance Chat + compartidos, Home y Voice heredan; (3) Mabel en el hilo iba a ser el **personaje** (`MabelPortrait`, retrato de 32 px recortado de las capas SVG) — **revertido el 2026-09-07 tras verlo en pantalla**: el PO prefiere el **escudo UMB** en las burbujas, el header y el estado vacío del chat; el personaje se queda en el panel lateral y en Home, donde tiene tamaño para leerse como ilustración. `MabelPortrait` permanece en el repo, sin uso, por si se retoma; (4) **SOS se mantiene en el header** → PO-2 superseded.
- **Cambios de UX**: agrupación de mensajes por emisor; acciones copiar/reportar visibles en táctil; streaming con Markdown progresivo; auto-scroll que respeta la lectura + «Ir al final»; estado «Finalizada» con tarjeta de solo lectura; una sola píldora de estado (sesión + LLM) en el header; «Modo voz» solo icono en móvil; composer con `flex-wrap`, solo iconos < 640 px, dictado en vivo y aviso si el navegador no soporta `SpeechRecognition`; cold start comunicado por un solo canal («hasta 90 s»); panel del avatar desmontado en móvil; etiquetas en tercera persona; copy con tildes; `prefers-reduced-motion` respetado por CSS y timers JS; `role="log"` en el hilo; `:focus-visible` en controles.
- **Limpieza**: `SosPanel` único (trigger `manual`/`auto` desde el layout); fin del N+1 de `reports/check`; mapas del check-in derivados de `constants/checkin.ts`; borrados `chat/TopBar`, `ui/SosFab`, `ui/Field`, `ui/Slider`, `ui/EmptyState`, `ui/MabelLogo`, `ui/ConnectionError`, `layout/Header`, `App.css`.
- **Impacto**: `frontend/index.html`, `frontend/src/index.css`, `frontend/src/pages/Chat.tsx` (+ `Chat.css`), `frontend/src/components/chat/{Composer,LlmStatusChip,HeartRating,CheckinContextPopover}.tsx` (+ `Composer.css`), `frontend/src/components/voice/{MabelPortrait,LayeredMabelAvatar}.tsx`, `frontend/src/components/layout/{StudentLayout,OfflineBanner}.tsx`, `frontend/src/hooks/useMediaQuery.ts`, `frontend/src/types/studentOutlet.ts`, copy en 14 archivos, docs.
- **Fuera de alcance (seguimiento)**: unificar radio/sombra de las burbujas de Voice; endpoint batch para `reports/check`; consentimiento por Web Speech (D-23); `noUnusedLocals` global (Settings conserva `AccesibilidadSection` latente a propósito).
- **Review posterior** (2026-09-07, commit `9c968a9`): el `code-review` multiagente sobre `a32da29..9c4c46a` devolvió 7 hallazgos, todos verificados y corregidos. Dos eran regresiones de la unificación del `SosPanel` y afectaban al registro de `safety_events`: (1) `useParams()` en `StudentLayout` devuelve `{}` porque el layout cuelga de una ruta sin `path`, así que los eventos salían con `session_id: null` — ahora el id se deriva del pathname; (2) el latch `registered` del panel no se reseteaba al cerrar, y con una única instancia viva toda la sesión solo se registraba la primera apertura, incluida la crisis automática. Los otros cinco: auto-scroll que se soltaba solo durante el streaming, banner offline tapando el disclaimer legal (ahora publica `--offline-banner-h` y el `<main>` lo reserva), reintento de `reports/check` tras fallo de red, `font-display` anulado por un `fontFamily` inline en el título, y el halo de «hablando» colgado del mensaje equivocado dentro de un grupo.
- **Copy y contraste** (commits `3a5a2d9`, `51b75c3`): la verificación visual de la landing destapó texto sin tildes que P0 no había cubierto (landing, panel de crisis, modales de cuenta, Settings, sidebar y tres pantallas de admin — 32 correcciones) y dos textos a 11 px en `--ink-400`, contra la propia regla de contraste de esta decisión.
- **Estado**: 🟢 implementada en `feat/avatar`. Verificación estática completa (tsc, eslint, build) y `code-review` high aprobado con hallazgos resueltos. Pendiente: recorrido visual en Chrome de las pantallas autenticadas (requiere sesión iniciada) y prueba responsive a 390 px con el device toolbar.

### D-26 — El avatar sigue a la voz y al momento de la conversación

- **Fecha**: 2026-09-08
- **Commit/PR**: rama `release/testing` (`b7da3aa` capa 1, capa 2 a continuación)
- **Propuesto por**: PO («la integración del modelo de Mabel con el chat podría ser más dinámica, integrada y elegante, no tan simple»)
- **Diagnóstico**: el avatar reaccionaba al *canal* (si hay audio sonando), no al *contenido*. Tres expresiones —`calm`, `worried` y una tercera de sorpresa, `surprised`, que el PO retiró por completo el 2026-10-18— estaban dibujadas y con CSS propio, y **ninguna vista las disparaba**. La boca ciclaba a intervalo fijo de 130 ms sin relación con la voz. Y `Chat.tsx` llamaba a `startSubtitles` dentro del `.then()` de `playTts`, que resuelve *cuando la voz termina*: los subtítulos se reproducían enteros en silencio, después de que Mabel se hubiera callado.
- **Decisión**: la fuente de verdad del ritmo pasa a ser `SpeechSynthesisUtterance.onboundary`, que avisa de cada palabra en el instante en que se pronuncia.
  - **Capa 1**: `playTts` acepta `onWord` y propaga índices globales entre frases; `useSubtitles` se reescribe a modo push (la estimación por longitud queda como red para motores que no emiten `onboundary`) y alinea el texto pronunciado —saneado— contra el visible; la boca avanza por palabra real y vuelve al reposo tras 360 ms sin señal, respetando las pausas; micro-mirada que sigue al puntero vía variables CSS escritas desde `requestAnimationFrame`, sin re-render; parpadeo doble ocasional.
  - **Ajuste de la mirada** (2026-09-08, revisión del PO): la lleva el **interior del ojo** —pupila, iris y brillos extraídos a su propia capa (`irisIzq/Der.svg`)— y no el ojo completo, que al desplazarse arrastraba la cuenca y deformaba la cara; mover solo la pupila dentro de un iris quieto también se descartó, por antinatural. Boca y cejas dejan de seguir al puntero. El criterio de extracción es el **tamaño**, no la posición: los trazos del párpado son enormes (77×29, 89×42) pero su centro cae pegado a la pupila porque envuelven el ojo.
  - **Separar el globo ocular entero: evaluado y descartado.** El SVG es una ilustración de 165 trazos de sombreado, no un ojo modelado por partes anatómicas; no hay criterio de color ni de distancia que separe globo de párpado, y exigiría clasificar los trazos casi uno a uno más una máscara con la apertura del ojo (un globo desplazado sin recorte asoma por fuera). Con el desplazamiento actual de 1,6 px el iris no llega a asomar, así que la máscara no hace falta.
  - **Al hablar, mira al frente.** Seguir el cursor se lee como atención cuando escucha o espera; mientras habla parecía que se distraía de la persona a la que le habla.
  - **Capa 2**: la espera del arranque en frío se cuenta por etapas con los mismos cortes que `streamingStatusText` (3 s, 10 s, 25 s) — la mirada sube hasta −4 px, las cejas pasan de 4° a 8° y el parpadeo se acelera, de modo que cara y texto cuentan lo mismo durante los hasta 90 s. Se conectan dos de las tres expresiones muertas: `worried` cuando los guardrails detectan riesgo (sostenida 12 s tras cerrarse el panel, porque volver de golpe a la cara neutra sugiere que no pasó nada) y `calm` cuando el check-in reporta ánimo ≤ 2 o estrés ≥ 3 — la única expresión que depende de lo que el estudiante contó de sí mismo. Sus etiquetas hablan al estudiante («Mabel está aquí contigo») en vez de describir al avatar.
- **`BocaU.svg` retirada del ciclo**: el export la dejó como un único path de 1,8 MB con un solo relleno plano (`#E7E7E7`), sin las sombras que dan volumen a las demás, así que se veía lavada. La precarga baja de 2,4 MB a 614 KB. Vuelve cuando el equipo la re-exporte (solicitado el 2026-09-08).
  - **Actualización (`9a4f875`, mismo día)**: en lugar de esperar al re-export, la forma se **reconstruyó por transformación afín** desde `BocaO.svg` (escalado no uniforme 0,80 × 1,12 centrado en la boca), así que conserva el sombreado del resto. Pesa 24 313 B frente a los 1 832 745 B del export original y **vuelve a estar en el ciclo**: las cinco aperturas son de nuevo A/E/I/O/U. La precarga del conjunto de bocas queda en 653 KB. La sustitución está marcada como provisional en el propio SVG y en `LayeredMabelAvatar.tsx`; el re-export sigue solicitado.
- **Pendiente** (cerrado): la tercera expresión, la de sorpresa (`surprised`), quedó sin disparador. La decisión 60 del PO (2026-10-18) la conectó al saludo, y el mismo día el PO la retiró por completo («no me gustó la cara sorprendida»): el estado, su boca `Sorpresa.svg` y la conexión al saludo ya no existen.
- **Fuera de alcance**: Fase 9 (avatar 3D + visemas). Se descartó para antes del piloto: semanas de trabajo, modelo y pipeline nuevos y más peso de descarga, frente a un 2D por capas que da más presencia por hora invertida.
- **Verificación**: medido en Chrome con voces locales de macOS — 24 eventos `boundary` por respuesta, 13 palabras distintas resaltadas mientras la voz suena (antes 0) y cero resaltado después de callarse (antes, todo).
- **Estado**: 🟢 implementada en `release/testing`.

### D-27 — Conversación por voz: hablar antes, interrumpir y ver por dónde va

- **Fecha**: 2026-09-08
- **Commit/PR**: rama `release/testing` (`9a4f875`, `1ed6e5e`, y el barge-in a continuación)
- **Propuesto por**: PO («dar naturalidad a la conversación: que el micrófono se mantenga activo e interrumpa a Mabel cuando llegan señales claras de que el usuario quiere interrumpirla», y «frescura visual» del modo voz)
- **Decisiones**:
  - **Hablar mientras el modelo escribe.** `Voice.tsx` esperaba a que el SSE terminara para emitir la primera palabra, así que el estudiante escuchaba silencio durante toda la generación. `useTts` gana `beginStream`/`pushStream`/`endStream`, que encolan **frases cerradas** a medida que llegan. En local el adelanto es de ~150 ms porque responde `gemini-2.5-flash-lite` en 1,4 s; el margen real aparece con Mabel-Gemma4 en Modal.
  - **Subtítulos por palabra en modo voz**, que no tenía ninguno, reutilizando `useSubtitles` con `extendSubtitles` para realinear mientras el texto crece sin mover la palabra activa.
  - **Barge-in con dos micrófonos de papeles distintos.** `SpeechRecognition` abre su propio micrófono y no expone el `MediaStream`, así que no se le puede pedir cancelación de eco: con los altavoces sonando transcribiría a la propia Mabel y la conversación se interrumpiría sola. Se abre un stream propio con `echoCancellation` del que **solo se mide energía** (nunca sale audio del navegador) y el reconocedor —que en Chrome sí envía audio a Google— se enciende solo cuando ese detector confirma voz sostenida. Resuelve el eco y además reduce lo que se manda a terceros.
  - **La medición vive en un `AudioWorklet`, no en `requestAnimationFrame`.** Se comprobó en pruebas que rAF queda **pausado en cuanto la pestaña deja de estar visible**, de modo que el detector se quedaba sordo con solo cambiar de pestaña. El worklet corre en el hilo de audio, a ritmo constante. Medido: corta 319 ms después de que el estudiante empiece a hablar (umbral de voz sostenida: 280 ms), con la pestaña oculta. Desde el 2026-10-17 el procesador es un archivo propio, `frontend/public/rms-meter-worklet.js`, y no un `Blob`: la política de contenido (`script-src 'self'`, sin `blob:`) solo deja cargar scripts del propio origen (SEG-08b, D9 de `sesion-y-cabeceras`).
  - **Umbral relativo al ruido de fondo**, calibrado en los primeros 500 ms, con suelo mínimo: uno absoluto funcionaría en una habitación silenciosa y fallaría en una cafetería. Y se exige voz sostenida para que una tos no corte a Mabel a media frase.
  - **Control visible y desactivable** («Habla cuando quieras» / «Habla al tocar»), **apagado por defecto en iOS**: allí abrir el micrófono mientras suena audio puede cambiar la ruta de salida y bajar el volumen.
  - **Rediseño visual**: fuera el marco de gradiente casi negro que era la única superficie oscura de la app; Mabel sobre el papel con halo, `drop-shadow` que sigue su silueta y fundido inferior; altura acotada por viewport en lugar de fija; burbujas, tipografía y superficies unificadas con el chat; chip del LLM en versión compacta.
- **Fuera de alcance**: Whisper y Piper en WASM harían el reconocimiento y la voz locales —lo que eliminaría el envío de audio a Google y con él el problema de consentimiento— pero son 40–75 MB y 20–60 MB de descarga. Para 30 estudiantes con datos limitados es una barrera; se descarta para el piloto, no por coste económico (todo lo usado es gratuito) sino por megabytes.
  - **Transcripción legible** (2026-09-08): la zona tenía 200 px con `overflow: hidden`, así que una respuesta larga se cortaba por arriba sin salida. Pasa a tener scroll propio conducido por la lectura —la palabra que suena se lleva a un tercio de la altura— y **jerarquía de teleprompter**: lo ya dicho se apaga a `--ink-500`, lo que viene espera en `--ink-700` y la palabra actual va en `--ink-900` sobre `--mabel-100`. Los tres tonos quedan por encima del umbral de contraste: se marca el foco, no se esconde el texto. Los cortes duros se sustituyen por una máscara que funde el texto con el papel, el mismo recurso con el que la figura de Mabel se integra en el fondo.
  - **Dos trampas del scroll**, ambas medidas: `scrollIntoView` desplaza TODOS los contenedores con scroll de la cadena y, como el `<main>` del layout tiene `overflow-y: auto`, arrastraba la página entera —la burbuja del estudiante acababa dibujada sobre el chip de estado—; y llamarlo en cada palabra (una cada ~300 ms) hacía que cada desplazamiento suave cancelara al anterior, avanzando 39 px de 227. La solución es calcular el destino y aplicarlo solo al contenedor de la transcripción, y actuar únicamente cuando la palabra sale de la zona cómoda. Verificado: recorre el 100 % del scroll disponible siguiendo la voz, con el `<main>` inmóvil.
  - **Dos columnas desde 900 px** (2026-09-08): apilado, la conversación disponía de una franja de ~240 px —una respuesta de quince líneas había que cortarla por ambos lados— mientras a los lados sobraba pantalla vacía. En ancho, Mabel y sus controles ocupan una columna y la conversación la otra, con **todo el alto** (medido: 240 → 685 px) y **el historial completo** en lugar de los dos últimos turnos. La recolocación va por áreas de CSS Grid y no reordenando el DOM, así que el orden de lectura para un lector de pantalla se mantiene idéntico en ambas disposiciones. En móvil sigue apilado.
  - Las burbujas de voz **no pueden usar `<Markdown>`** —el resaltado palabra a palabra necesita partir el texto en `<span>`, incompatible con renderizar el árbol de Markdown—, así que mostraban los asteriscos del énfasis en crudo. Se retiran las marcas para mostrar, lo que además hace coincidir el texto con lo que la voz pronuncia; a diferencia de `sanitizeForTts`, se conservan los saltos de línea.
- **Pendiente**: probar el barge-in en un iPhone real, e interrumpir a Mabel solo cuando se reconozca algo con sentido (hoy basta con voz sostenida). La escucha continua quedó hecha el 2026-09-15; ver la actualización siguiente.
- **Actualización (2026-09-15) — escucha continua y voz silenciada**:
  - **El micrófono se reabre solo tras cada respuesta** cuando «Escucha continua» está activa: al terminar de hablar Mabel, o en cuanto llega la respuesta si la voz está silenciada. El PO lo describió así: «la escucha continua no es tan continua». Si el estudiante no habla, el reconocedor termina con `no-speech` y se cierra **sin aviso** (`startListening({ silenciosoSiNoHayVoz: true })`): no tener nada que decir no es un error. No se reabre si otra acción ya tomó el micrófono (la interrupción por voz o el botón «Hablar»), si la pestaña no está visible —en Chrome el audio del micrófono abierto viaja a Google— ni después de salir de la pantalla.
  - **Evaluación que fijó el alcance**: reabrir el micrófono, complejidad baja-media; interrumpir solo ante palabras con sentido, media-alta y no garantizable con altavoces, porque el reconocedor oye la voz de la propia Mabel. El PO eligió lo primero y medir antes de lo segundo.
  - **Con la voz silenciada, la pantalla ya no se queda «pensando».** El único código que devolvía el estado a `idle` tras `thinking` era el de terminar de leer en voz alta, y con la voz silenciada se saltaba entero: la respuesta llegaba a la conversación, Mabel seguía «tomándose su tiempo» y «Hablar» no volvía. Reportado por el PO: «lo que debería ocurrir es todo normal, solo que sin reproducir la voz».
  - **El silencio del modo voz es propio** (`mabel_voice_muted`) y no apaga la lectura del chat, que es la preferencia `tts_enabled` (ver `useTts` en `FRONTEND_COMPONENTS.md`).
  - **Pruebas**: `e2e/voz-y-silencio.spec.ts`, con voz y micrófono simulados. Cada arreglo, mutado por separado, hace fallar su prueba.
- **Nota de tono** (2026-09-08): la etiqueta de ese control decía «Puedes cortarla». El PO la señaló y se cambió: «cortar» es lenguaje de confrontación y describe una acción brusca *contra* Mabel, cuando lo que hay que comunicar es una libertad del estudiante. En una aplicación de acompañamiento, el copy de los controles habla de lo que él puede hacer, no de lo que le hace a ella.
- **Estado**: 🟢 implementada en `release/testing`.

### D-28 — Un solo estado de Mabel, junto a ella

- **Fecha**: 2026-09-08
- **Propuesto por**: PO («ubiquemos el chip de estado debajo de Mabel, en todas las interfaces»)
- **Problema**: había **dos indicadores diciendo cosas parecidas a la vez**: el chip del modelo en la cabecera («Activa · Mabel despertando») y la etiqueta conversacional bajo el avatar («Mabel está pensando…»). Moverlo tal cual habría dejado los dos apilados —la redundancia que D-25 ya había quitado del header— y, peor, el panel de Mabel **no existe en móvil** (se desmonta desde D-25) ni cuando el estudiante lo oculta: el estado del modelo habría desaparecido justo donde más falta hace, porque un arranque en frío de 90 s sin explicación se lee como una aplicación rota.
- **Decisión**: fusionar en vez de mover. `utils/mabelStatus.ts` produce **un único estado** que expresa lo técnico en lenguaje de Mabel («Mabel está despertando, puede tardar hasta 90 segundos» en vez de «Activa · Mabel despertando» + «Mabel está pensando…»), y `components/voice/MabelStatus.tsx` lo pinta junto al avatar en chat, modo voz y Home. El orden de las reglas es deliberado: lo que bloquea la conversación (sesión cerrada, modelo caído) pesa más que lo que la describe, y dentro de la espera el arranque en frío manda sobre «pensando».
- **Red de seguridad**: el chip de la cabecera **solo aparece cuando el avatar no está a la vista** (móvil o panel oculto). Verificado el ciclo: con panel visible el estado va debajo y la cabecera queda limpia; al ocultarlo, el chip vuelve arriba; al restaurarlo, desaparece de nuevo.
- **Accesibilidad**: `role="status"` + `aria-live="polite"` — el estado cambia solo (empieza a pensar, despierta, responde) y quien no ve la pantalla necesita enterarse sin que se le interrumpa la lectura.
- **Fuera de alcance**: `CheckIn` conserva el chip de cabecera; ahí no hay avatar con el que fusionarlo.
- **Estado**: 🟢 implementada en `release/testing`.

### D-29 — Rol de revisión clínica: quién puede ver a quién hay detrás de un evento de riesgo

- **Fecha**: 2026-09-14
- **Commit/PR**: rama `release/testing`, fase 3 de `docs/REVISION_PANEL_ADMIN.md`
- **Propuesto por**: PO (decisión tomada el 2026-09-13 al plantear la fase 3), sobre el diagnóstico de la auditoría del panel
- **Problema**: el módulo de eventos de seguridad detecta ideación suicida y otras señales de riesgo, y **no permite llegar al estudiante**. `SafetyEventAdminItem` no llevaba identidad de ningún tipo y la exportación CSV solo emite un hash irreversible: un psicólogo veía «ideación suicida, severidad 5», podía marcarla como revisada y escribir una nota, y no podía saber quién era, contactarlo ni derivarlo. La comparación que lo resume: el módulo de **Reportes**, mucho menos crítico, **sí** enlaza al estudiante; el de crisis, no.
- **Decisión**: no abrir la identidad al administrador técnico, sino crear un **rol aparte** —`clinical_reviewer`, personal de bienestar de la UMB— que la vea y quede registrado cada vez que la mira. Es un tercer valor de `users.role` y no una bandera sobre `admin`, precisamente para que el privilegio de ver identidades no venga de regalo con el acceso operativo.
  - **Alcance deliberadamente mínimo**: el revisor entra a `/admin/safety-events` y a la ficha del estudiante (`GET /admin/users/{id}`), y a nada más. Dashboard, métricas, configuración, bitácora y acciones sobre cuentas le responden `/403` en el router y 403 en el backend. Su casa al iniciar sesión **es la cola de crisis** (`ROLE_HOME` en `frontend/src/guards/RoleGuard.tsx`): no hay nada que resumirle antes de atender.
  - **Qué ve de más**: el bloque `student` de cada evento (nombre, correo sin enmascarar, cohorte) y el campo `email` de `UserAdminDetail`. Es la **única excepción** a la regla de enmascarado de correos; `email_masked` se conserva intacto y para cualquier otro rol `student` llega en `null` y `email` en `null` **por diseño** — no es un fallo de carga.
  - **Qué queda registrado** (al administrador le llega sin `event_ids` ni `student_ids` desde el 2026-09-22 — R-1, `docs/ADMIN_PANEL.md` §10.4.bis): acción nueva `view_student_identity`, **una fila por consulta** (no una por evento) con `event_ids`, `student_ids` sin repetidos, `count` y los `filters` aplicados. Sin ese registro, exponer la identidad sería una fuga de datos de salud mental; con él, es un acceso trazable. Conceder o retirar el rol también se audita (`grant_clinical_reviewer` / `revoke_clinical_reviewer`, con `reason` obligatorio de ≥ 10 caracteres y el rol anterior).
  - **`actor_role` deja de estar escrito a mano**: `review_safety_event`, `view_user` y el login registraban `"admin"` fijo. Una nota de bienestar y una nota del administrador técnico no se leen igual, y la bitácora que existe para vigilar quién consulta identidades no puede firmar al revisor como estudiante.
  - **La cola se ordena para triaje, no cronológicamente**: estado pendiente → severidad descendente (nulos al final) → fecha descendente → `id` descendente. Antes era solo `created_at DESC`, así que una severidad 5 sin revisar de ayer quedaba debajo de una severidad 1 ya resuelta de hoy. El `id` final da orden total y evita filas duplicadas o perdidas al paginar con `OFFSET/LIMIT`.
- **Migración `014_clinical_reviewer_role`**: amplía **dos** CHECK, `chk_users_role` y `chk_audit_logs_actor_role`. La segunda no es cosmética: el registro de auditoría vive dentro de la transacción del caller (D-12), así que un `actor_role` no permitido no se descarta — **aborta la operación entera** y el revisor no podría ni marcar un evento como revisado. La bajada es destructiva por necesidad (degrada los datos antes de poder restaurar el CHECK estrecho) y solo debe usarse en desarrollo. Detalle en `docs/DB_SCHEMA.md` §4.
- **Defectos antiguos corregidos de paso** (todos preexistentes, ninguno introducido por el rol):
  - El «historial de revisiones» del panel **nunca mostró nada**: el frontend lo pintaba, el backend no enviaba el campo y encima había un desajuste `note`/`notes`. Ahora viaja estructurado en `notes_history` y cada entrada nueva guarda quién la escribió (`by_role`, `by_id`).
  - Apagar los guardarraíles decía «las respuestas no serán filtradas». Lo que de verdad ocurre es que muere también la detección de entrada y **no se registra ningún evento de seguridad**: el periodo apagado queda como un hueco sin rastro. Ahora exige confirmación explícita que lo dice, y mientras esté apagado hay un aviso persistente con la fecha desde la que lo está.
  - `consent_eligibility` filtraba participantes con `User.role != "admin"`, correcto solo mientras `admin` fuera el único rol no estudiante. Una cuenta promovida a revisora conserva sus consentimientos y se habría colado en las agregaciones de la tesis. Ahora es `User.role == "student"` — lista de inclusión, que no se puede quedar obsoleta igual.
  - El filtro por rol de la bitácora era un `Literal` cerrado y devolvía **422** justo para el rol cuyo rastro más importa.
  - Las cuentas de personal (`_STAFF_ROLES`) quedan fuera de deshabilitar, eliminar y asignación masiva de cohorte. Los nombres del contrato público (`skipped_admin`, `CANNOT_DISABLE_ADMIN`, `CANNOT_DELETE_ADMIN`) se **conservaron a propósito** pese a cubrir ahora más roles: renombrarlos habría roto al cliente. Lo que cambió es el texto que ve la persona («una cuenta de personal»).
- **Impacto**: `backend/alembic/versions/014_clinical_reviewer_role.py`; `backend/app/models/{user,audit_log}.py`; `backend/app/middleware/auth.py` (`require_roles`, `require_admin_or_reviewer`); `backend/app/schemas/admin.py` (`SafetyEventStudent`, `SafetyEventNote`, `ChangeUserRoleRequest`, `UserAdminDetail.email`); `backend/app/routers/admin/{users_router,safety_events_router,audit_logs_router}.py`; `backend/app/routers/auth_router.py`; `backend/app/services/admin/{users_service,safety_events_service}.py`; `backend/app/services/{audit_service,consent_eligibility,consent_service}.py`; `backend/app/repositories/safety_event_repository.py`; `frontend/src/constants/roles.ts`, `frontend/src/components/admin/{ChangeRoleModal,StudentFilePanel,AdminSidebar,AdminHeader,UserDetailDrawer,BulkActionModal}.tsx`, `frontend/src/guards/{RoleGuard,PublicRoute}.tsx`, `frontend/src/pages/{Login.tsx,admin/SafetyEvents.tsx,admin/Users.tsx,admin/Config.tsx,admin/AuditLogs.tsx}`, `frontend/src/stores/{authStore,adminStore}.ts`, `frontend/src/App.tsx`.
- **Limitación operativa**: el rol se concede a una cuenta **que ya exista**, y hoy solo pueden auto-registrarse los correos del dominio de `INSTITUTIONAL_EMAIL_DOMAINS` (`academia.umb.edu.co` por omisión, D-24). Si el correo del profesional de bienestar es de otro dominio, hay que añadirlo a esa variable **antes** de que se registre.
- **Fuera de alcance**:
  - **No hay aviso fuera de banda** (correo o SMS) ante un evento crítico. El proyecto no tiene SMTP cableado en ninguna parte —ni siquiera para el envío del enlace de recuperación de contraseña—, así que la única señal sigue siendo el contador del menú lateral, que solo existe mientras alguien tiene el panel abierto. Un evento de madrugada espera en silencio.
  - La exportación `GET /admin/safety-events/export.csv` **sigue siendo solo de administrador**, a propósito: es el artefacto anonimizado para la tesis y a quien atiende a un estudiante un hash no le sirve; la alternativa (un CSV con identidades reales) es justo el archivo que no quieres que salga del sistema, porque una vez descargado no hay control de acceso, ni bitácora, ni retención. Desde el 2026-09-22 sus seudónimos van en un espacio propio (`EVENTOS`) que ninguna exportación que el administrador pueda invertir comparte (R-1).
  - Crear administradores desde el panel: `ChangeUserRoleRequest.role` excluye `'admin'` y las cuentas admin se siguen provisionando fuera de banda.
- **Estado**: 🟢 implementada en `release/testing` y validada en el navegador. Migración aplicada en local; **producción sigue en `013_seed_llm_provider`**.

## 4. Workflow agreements

Acuerdos de proceso del equipo. No son decisiones técnicas pero rigen cómo se trabaja. Detalle completo en `MEMORY.md`.

| Acuerdo | Fecha | Resumen |
|---|---|---|
| **Code-review pre-commit obligatorio** | 2026-05-22 | Antes de cualquier commit grande, ejecutar el skill `code-review` (high-effort, 3 ángulos + verifiers, ≤10 hallazgos). Resolver todos los hallazgos. Luego commit. |
| **Dev/prod status** | 2026-05 | Mabel IA está en pre-producción. Cambios de schema se aplican vía force-update local en lugar de migración Alembic formal hasta deploy productivo. |
| **Everything still adjustable** | 2026 | Ninguna decisión previa es inmutable. Si una necesidad lo justifica, proponer cambio. |
| **Admin panel doc viva** | 2026-05 | `docs/ADMIN_PANEL.md` se actualiza en cada fix del panel admin. Retirar este acuerdo cuando se cierre la revisión. |
| **Docs en repo, no en Notion** | 2026-05-24 | Ver D-22. |

---

## Cómo añadir una decisión nueva

1. Verifica que no esté ya documentada (busca palabras clave en este archivo).
2. Asigna el siguiente número D-XX (al 2026-09-14: D-30 es el siguiente disponible).
3. Crea la entrada con el formato: **Fecha**, **Commit/PR**, **Propuesto por**, **Decisión**, **Motivación**, **Impacto** (archivos), **Estado**.
4. Si la decisión deroga o modifica una previa, marca la previa como "🟠 superseded by D-XX".
5. Actualiza `MEMORY.md` si la decisión cambia un workflow.

## Referencias

- `MEMORY.md` — auto-memoria con D-XX, evos, workflows acumulados
- `docs/TECH_STACK.md` — ADRs técnicos vivos (paralelos a las D-XX)
- `docs/DB_SCHEMA.md` — evoluciones del esquema (refleja D-14 / DT-11+DT-12; las antiguas labels "Evo 005b/005c" no existen como archivos Alembic, ver `docs/AGENTES.md` §9.4)
- `docs/FASES_IMPLEMENTACION.md` — qué fase implementó cada decisión
- `docs/INTERFACES_MVP.md` — qué interfaces materializan cada decisión
- `docs/AGENTES.md` — quién propuso/votó cada decisión
