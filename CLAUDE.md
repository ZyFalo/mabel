# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) and any other AI consuming this repository's documentation. It is the canonical entry point.

> **Estado**: alineado al 2026-09-14 · rama `release/testing` (rol de revisión clínica D-29, fase 3 de la reforma del panel admin; voz en navegador D-23; avatar por capas `LayeredMabelAvatar`; rediseño del chat «cuaderno de bienestar» D-25; dominio `@academia.umb.edu.co` D-24)
> **Para navegación de la documentación**: ver `docs/README.md`.

## Project Overview

**Mabel-IA** is an AI-powered virtual assistant for mental health psychoeducational support for students at Universidad Manuela Beltrán (UMB), Bogotá, Colombia. Thesis project (Ingeniería de Software, 2026). Quasi-experimental study (pretest-posttest, 30 students).

**Current phase**: Fases 1-8 implemented and merged to `master` (pilotable + admin panel + retention cron). Fases 9 (avatar 3D) and 10 (testing/deployment polish) pending. See `docs/FASES_IMPLEMENTACION.md`.

**Branches** (renamed 2026-09-08): `master` is the default branch — it replaced `main`, which was deleted from the remote. `release/testing` for validation, `feat/*` for development. Any Railway service or clone still pointing at `main` must be repointed.

**Hosting**: hybrid Railway + Modal.com (NOT 100% local as earlier drafts said).
- Backend (FastAPI), Frontend (built SPA), Postgres → Railway (container PaaS).
- LLM Mabel-Gemma4-E4B (fine-tuned Gemma 4 E4B, Q4_K_M GGUF ~3.5GB) → Modal.com (serverless GPU T4).
- Cron L2 retention service → Railway (separate service, daily 03:00 UTC).
- Cron resumen diario → Railway (a second cron service, `cron-resumen`, `railway.resumen-diario.toml`, daily 12:00 UTC = 07:00 Bogotá; change `resumen-diario-al-revisor`, 2026-10-17). One email to each active `clinical_reviewer` account saying how many safety events are unreviewed — only on days with some, and with no student data. The PO creates the service (`docs/DEPLOY_RUNBOOK.md` §5.bis); it needs `DATABASE_URL`, `RESEND_API_KEY` and `CANONICAL_HOST`, and it does not migrate.
- **Public domain: `soymabel.com`** (2026-09-10). Railway's `*.up.railway.app` subdomain is retired once the custom domain resolves. `VITE_API_URL=/api/v1` is relative and FastAPI serves both SPA and API from the same origin, so a domain change needs no rebuild. It does need more than `CORS_ORIGINS` and the DNS records, though:
  - `CANONICAL_HOST`, which also builds the password-reset link sent by email;
  - `REDIRECT_HOSTS`, with the old host, so it redirects;
  - `EMAIL_FROM`, whose default is the only place the code writes the domain (`no-reply@soymabel.com`), with the new domain verified in Resend.
  Procedure: `docs/DEPLOY_RUNBOOK.md` §3.4 and §3.8.

## Development Commands

```bash
# Backend — dependencies: exact versions with hashes from the lock (same as CI and the image).
# requirements.txt only states ranges; to change a version, regenerate both locks: docs/LOCAL_DEV_SETUP.md §4.1.bis
cd backend && source .venv/bin/activate && pip install --require-hashes -r requirements-dev.lock

# Backend — start dev server
cd backend && source .venv/bin/activate
uvicorn app.main:app --reload --port 8000

# Frontend — start dev server
cd frontend && npm run dev   # http://localhost:5173

# Database — PostgreSQL via Docker (local dev only)
docker compose up -d          # starts postgres:16 on port 5433

# Migrations
cd backend && alembic upgrade head
cd backend && alembic revision --autogenerate -m "description"

# Linting
cd backend && ruff check app tests scripts          # como el CI; alembic/ queda fuera hasta C-5
cd backend && ruff format <archivos que tocaste>     # nunca sobre carpetas: ~50 archivos siguen sin formato (C-5)
cd frontend && npx eslint . --max-warnings=20              # como el CI: cubre .ts/.tsx desde 2026-09-14, techo de 20 avisos
cd frontend && npx prettier --check <archivos que tocaste>  # nunca sobre todo: 24 archivos siguen sin formato y el CI no lo corre (C-5)

# Frontend build (production)
cd frontend && npm run build

# TypeScript check
cd frontend && npx tsc --noEmit

# Cron L2 retention — run manually
cd backend && source .venv/bin/activate && python -m scripts.redact_old_message_ids

```

## Architecture

**Monorepo**: `backend/` (FastAPI) + `frontend/` (React SPA) + `db/` (DDL declarative, see drift note in `docs/DB_SCHEMA.md`).

### Backend Layers (backend/app/)
- **routers/** — FastAPI endpoints organized by feature. Admin routers under `routers/admin/` (users, reports, safety-events, metrics, config, audit-logs).
- **services/** — Business logic (chat_service, auth_service, guardrails_service, consent_service, account_service, and admin services).
- **services/llm/** — LLM abstraction: `LLMProvider(Protocol)` + adapters. **Default**: `OpenAICompatAdapter` (works with Modal-hosted Mabel-Gemma4, Gemini OpenAI-compat, vLLM, Ollama). **Legacy fallback**: `GeminiAdapter` (google-generativeai SDK). **What picks the engine**: `system_config.llm_provider_active` (`mabel_gemma4` | `gemini`, editable from the admin panel), read per request by `async get_llm_provider(db)`, which returns `(adapter, provider_name)`; the `LLM_PROVIDER` env var is only the fallback. Every adapter declares `model_name` (no default). `vigilancia.ProveedorVigilado` wraps whatever `ChatService` receives (see Key Patterns).
- **repositories/** — Data access layer.
- **models/** — SQLAlchemy ORM models (15 tables — see `docs/DB_SCHEMA.md`).
- **schemas/** — Pydantic DTOs.
- **middleware/auth.py** — JWT auth + consent + disabled-user check. Guards: `require_admin` (default for `/admin/*`) and `require_admin_or_reviewer` (**four routes**: `GET /admin/users/{id}`, `GET /admin/safety-events`, `GET /admin/safety-events/pending-count`, `PATCH /admin/safety-events/{id}` — see Roles below).
- **core/config.py** — Pydantic Settings. `JWT_SECRET` is optional (default `""`) so cron service can import settings without crashing; web service validates it in its lifespan.
- **core/database.py** — async SQLAlchemy engine + session factory.

### Frontend Structure (frontend/src/)
- **pages/** — Route components, plus `Settings`. Student (16 routes): Landing, Register, Login, ForgotPassword, ResetPassword, Consent, ConsentRejected, ConsentRequired, AccessDenied, Onboarding, Home, CheckIn, Chat, **Voice** (modo voz 2D), SessionEnd, SessionDetail. **Settings** lives here but is not a route: it is the global modal that `StudentLayout` opens (`openSettings(tab?)` in the Outlet context), and `/settings` redirects to `/home`. Moving it out of `pages/` is A-10. Admin (8): Dashboard, Users, Reports, SafetyEvents, Metrics, **StudyImports** (`/admin/study-imports`, CSV upload of the study instruments — see `docs/ADMIN_PANEL.md` §8.bis), Config, AuditLogs — all admin-only except **SafetyEvents**, shared with `clinical_reviewer` (see Roles below). (Retired 2026-09-13: EmpathyRatings — UI and endpoints removed, table and model kept, see `docs/ADMIN_PANEL.md` §7; UserDetail — merged into the side panel of `/admin/users`, deep-linkable as `/admin/users?user=<uuid>`.)
- **stores/** — Zustand (authStore, chatStore, preferencesStore, toastStore, adminStore).
- **guards/** — Route protection (ProtectedRoute, ConsentGuard, OnboardingGuard, PublicRoute, RoleGuard). `RoleGuard` takes a list of roles (`roles={['admin','clinical_reviewer']}`) and owns `ROLE_HOME`/`homeForRole`, the single map `PublicRoute` and `Login` also use.
- **components/** — `layout/`, `sos/`, `chat/` (incl. `LlmStatusChip`, `StreamingIndicator`), `settings/`, `voice/` (`LayeredMabelAvatar`, `MabelPortrait`, `ReactiveRings`), `admin/`, `ui/`.
- **hooks/** — `useSpeechRecognition` (Web Speech API ASR), `useTts` (`speechSynthesis`), `useSubtitles`, `useLlmPrewarm`, `useElapsedSeconds`, `useEsperaDelModelo` (the wait for Mabel's reply: profile, stage, face), `useKeyboardShortcuts`, `useIsPWA`, `useMediaQuery`.
- **utils/** — `streamingStatus.ts` (wait text per stage, warm and cold-start profiles), `greetings.ts`.
- **constants/llmWait.ts** — single source of the wait numbers (both profiles), with their measurement in the header.
- **constants/roles.ts** — single source of the role vocabulary (`ROLE_LABEL`, `STAFF_ROLES`, `isStaffRole`, `formatRole`). `isStaffRole` reads `STAFF_ROLES` since 2026-09-26; before, it repeated the list. Must stay in sync with `_STAFF_ROLES` in `backend/app/services/admin/users_service.py`: `constants/__pruebas__/roles.test.ts` reads that file and fails if they diverge.
- **api/client.ts** — Axios with JWT interceptor.

### Key Patterns
- **SSE streaming**: Chat messages stream via Server-Sent Events. The closing `done` event may carry `topic_hint` — the conversation name Mabel generates after the first exchange (`_maybe_title_session`), which the client applies to the header and sidebar without a reload. Never generated when `save_history=false`: a title is a summary of content the student asked not to keep.
- **The greeting has a heartbeat too** (2026-10-17, change `saludo-con-latido`, PO decision 8; ARQ3-04, PER3-02): `POST /sessions/{id}/greeting` answers `text/event-stream` — `: keepalive` every `SSE_KEEPALIVE_SECONDS` (15 s) while the model is silent, then one `data:` event with the same `GreetingResponse` (declared in OpenAPI as an `itemSchema`). Until then it was a JSON that sent nothing until done, and Cloudflare cut every cold greeting (139-201 s) at 125 s. Messages and greeting share `session_router._con_latido`. 404/403/429 are decided before the stream opens (`ChatService.preparar_saludo`; the model call is `generar_saludo`, inside it; `generate_greeting` composes both for the prompt bench). **If the client leaves, generation stops**: uvicorn announces ASGI 2.3, so Starlette cancels the stream at once; with any other server each heartbeat asks `request.is_disconnected()`. An abandoned greeting is neither saved nor marked. The client reads the whole stream with axios (`chatStore.pedirSaludo`); a stream that ends without the greeting ends the wait with the usual notice. **No latency figure counts a greeting**: the dashboard, the Técnica tab, its CSV and `scripts/medir_latencias_del_estudio.py` drop rows with `meta.greeting = true` using `IS DISTINCT FROM` (replies never carry the key, so `meta->>'greeting'` is NULL in all of them and `!=` would drop every reply); token consumption still counts it, and the script still counts it as model activity.
- **Guardrails pipeline**: pre-filter (user input) → LLM → post-filter (assistant output). Keywords + severity threshold from `system_config`. **Two layers since 2026-10-17** (change `deteccion-en-dos-capas`, PO decision 21):
  - *Layer 1, the keywords*: production has 17. The proposal (160 + a B1 round of 73 typos and word families, 233 in all, `backend/tests/datos/vocabulario_aprobado.py`) detects 8 of 24 sentences of a blind bank — the same 8 without the round: what escapes is risk only by context. It reaches production with one SQL at the end, run by the PO (`backend/scripts/vocabulario_de_riesgo_definitivo.sql`, decision 20).
  - *Layer 2, Mabel's reply* (`services/derivacion.py`, `GuardrailsService.filtro_de_derivacion`): measured on 420 Mabel v1 replies, in the first turn v1 almost never names a crisis line (1 of 72 on the clean bank); it asks whether the person is safe or where, whether alone, or whether they think of ending their life. Any of those four signals (`linea`, `intencion`, `lugar`, `compania`) makes the turn a `risk_detected` event with `filter="derivacion"`, severity 5, no student or Mabel text, and opens the SOS panel through `done.risk_detected` — in the chat and in voice mode — even when no keyword matched. Not when the student's message is an informational question about the lines (asks for a resource and says no distress): v1 names lines in 4 of 10 such replies. One turn, one event. Whether to keep the four signals or only the line is open to the PO. Both layers on the clean bank: 32 of 72 replies (today, 10). Numbers: `docs/MEDICION_DOS_CAPAS_2026-10-17.md`.
  - *Every turn closed without a reply* (provider failure, degeneration or token cap without text, empty reply) ends with the SOS reminder of the rate-limit notice (`RECORDATORIO_DEL_SOS`, B4).
- **Output guards on every model call (2026-09-26, change `costura-del-proveedor`)**: `ChatService` wraps its provider in `ProveedorVigilado` (`services/llm/vigilancia.py`), so the message, the greeting and the title all go through it.
  - It holds back the last 140 folded characters before releasing them, in the model's own chunks (at least the longest identity match, 138). That delays the first visible text by about that much generation: an estimated 0.9–1.8 s warm at 20–40 tokens/s (measured with a fake model; the fine-tune's real rate on Modal wasn't measured).
  - It applies the **loop brake** (moved there from `send_message`, same thresholds; a looping greeting is now dropped, ARQ2-03a), and since 2026-09-26 a **second brake** for output that stops being language without repeating itself: from 240 characters on, it cuts when the last 300 hold 15 or more «?¿!¡», fewer than 70 % letters among what isn't space or a formatting mark (`*`, `_`, `'`, `"`, `` ` ``, `~`), or nothing visible. On the day's bench output it cut all 7 degenerations by character 704 (the first brake caught 2, past character 1000) and none of the 81 normal replies — including a real crisis message with every word in asterisks, which is why the marks don't count as non-letters. The margin is thin: 15 signs is 3 above the busiest normal reply.
  - When the fine-tune's reply hits its token cap (`finish_reason = length`), it records a `largo` cut without removing anything: the chat keeps what was written and closes with a notice; with nothing written, it closes with an `error` and records the turn in `turnos_sin_respuesta`, like a degeneration. Since 2026-10-13 the same happens when the model simply ends with nothing to read — empty, whitespace, zero-width characters or bare formatting marks like «**», with no error and no cut (ARQ3-03): `ChatService` closes the turn with an `error`, saves no assistant message and records it as `vacia`; before, the chat painted an empty bubble and left no trace. «No text» has one definition (`_sin_texto`, over `vigilancia.hay_algo_que_leer`) for the three no-reply paths and for the greeting.
  - It applies an **identity filter** (R2-6): self-referential phrases naming a model, a model family or who built Mabel («soy un modelo de Google», «familia Gemma», «Google DeepMind») are cut before they reach the screen and replaced by `FRASE_DE_IDENTIDAD`. The fine-tune's fixed prompt can't carry that rule. None of these triggers it: a bare «Google», a product («Google Meet»), Mabel quoting the student («me hicieron una entrevista por Google Meet»), or saying what she is not («no soy un buscador de Google»). The patterns are anchored to Mabel's self-reference for that reason, and were designed against a labeled corpus, `backend/tests/corpus_identidad.py` (241 leaks — the 8 real ones, their variants and those two validations found — and 68 legitimate mentions), which the tests run whole in three chunkings. It is a second net, not a guarantee: on 150 leak phrasings written independently of the patterns it cut 80 (54 of the 94 naming Gemma, Gemini, Google or DeepMind) and kept 147 of 150 legitimate mentions intact; what escapes are constructions without the patterns' anchors («mi base es Gemma», «vengo de Google»), a PO decision (`openspec/changes/archive/2026-09-27-costura-del-proveedor/design.md`, D8).
  - A cut reports through the `corte` sink. What is saved is exactly what was shown.
  - `messages.meta` records `model` (the answering adapter's `model_name`, not `settings.LLM_MODEL` — T-1), `provider`, and `corte` (`identidad` | `degeneracion` | `largo`) when cut.
  - **Two engine periods in the pilot data**: production ran Gemini until 2026-09-20 and Mabel-Gemma4 since 2026-09-21, on purpose (PO, 2026-09-24). Rows written before this change record `LLM_MODEL` whatever answered, so for the Gemini period `meta.model` is wrong. They were not relabeled: the PO dropped T-1b on 2026-09-26, because production data are test data.
  - Measured against Mabel-Gemma4 with the prompt bench: 3 of 5 adversarial conversations leaked the model without the filter, 0 with it.
- **How the fine-tune is called** (2026-09-26, PO decisions, group 9 of `seguridad-del-estudiante`; `services/llm/fine_tune.py`): when `LLM_MODEL` starts with `mabel-gemma4`, the OpenAI-compat adapter sends `chat_template_kwargs.enable_thinking = false` (in the A/B, with the server's default 10 of 36 replies reasoned in hidden English and one waited 62 s for its first word; off, none did and the slowest took 3.5 s) and `max_tokens` 1000 (64 for the title; normal replies measured 18–158). `ChatService` trims the oldest turns until the system prompt, messages and injected block fit in 8192 − 1000 − 256 estimated tokens, never the student's message: a saved degeneration of 7740 tokens was leaving the rest of its conversation unanswered. The signal is the model id, not the provider, because the local `.env` points provider `mabel_gemma4` at Gemini with a Gemini model — **no new env var**, but a production `LLM_MODEL` without that prefix would silently switch all of this off.
- **Sessions close on a password change (SEG-07, 2026-10-17, migration 015)**: each account has a session version (`users.token_version`), the JWT signs it as `ver`, and `get_current_user` answers 401 to a token whose `ver` isn't the account's (a token without `ver`, from before the deploy, counts as 0; only an integer is a version). Every password write goes through `UserRepository.update_password`, one `UPDATE … token_version = token_version + 1 … RETURNING` with the hash, so changing, resetting or the `seed_admin` reset close every open session and void pending recovery links in the same transaction; `PUT /auth/change-password` returns a new token for the device that changed it, with the old token's `exp` (`get_current_session`), and `ChangePasswordModal` stores it with `authStore.setToken`. `AuthService.create_jwt` requires `version`. An AST test fails if the hash is written anywhere else (`tests/test_sesiones_revocables.py`).
- **Two-layer config**: `.env` for infrastructure (DATABASE_URL, JWT_SECRET, LLM_*) + `system_config` table for runtime params (sos_hotline_numbers, safety_keywords, sos_severity_threshold, guardrails_enabled, and llm_provider_active — which engine answers; `LLM_PROVIDER` is only its fallback).
- **Rate limits (R-4, 2026-09-23)**: per account, in process memory (`app/core/limites.py`): 10 failed logins per 15 min, 5 password-recovery requests per hour, 20 model calls per minute and 300 per day per student (messages and greetings). 429 with `Retry-After` and a Spanish message; the chat one reminds of the SOS button. Messages with risk keywords always pass and don't count (PO decision: a blocked message never reached the risk filter). `change-password` shares the login limit, and a password reset clears it. A login or recovery email longer than 254 characters is rejected with a 422, measured as it arrives, before it reaches the limiter or the audit log (PER3-01, 2026-10-13): the limiter keys on that email, so anyone without an account could grow the process's memory. Not per IP: the backend only sees the proxy's (Cloudflare → Railway, 100.64.0.0/10) — so `audit_logs.ip_address` is not the student's IP either. In memory means one process: the `lifespan` warns at startup if `WEB_CONCURRENCY` asks for more (ARQ2-04a, 2026-09-26), and neither it nor replicas may be set (`docs/DEPLOY_RUNBOOK.md` §3.4).
- **DB connections while waiting (R2-5, 2026-09-26)**: the request's session holds a pool connection from its first read until the next `commit()`, and `get_db` lives until a `StreamingResponse` ends. So the chat (with and without history), the greeting (in `preparar_saludo`, before its stream opens) and `/llm/health` commit right before waiting on the model or the provider; bcrypt runs in a thread (`asyncio.to_thread`, E-2). Pool: SQLAlchemy's 5 + 10 with `pool_pre_ping` and a 30-min recycle; don't raise `pool_size` or add processes. Guarded by `tests/test_conexion_libre_durante_el_modelo.py`; measured with `backend/scripts/medir_pool_bajo_carga.py` (`docs/BACKEND_SERVICES.md` §7).
- **Conversations without history** (2026-09-26, change `flujo-del-estudiante`, PO-approved flow): the server stores no messages, yet the open conversation remembers — the client keeps each turn in memory with an HMAC signature the server issued (`firma` in the greeting, `firma_usuario`/`firma_respuesta` in `done`, and `firma_usuario` in the `error` of an unanswered turn — provider failure, degeneration or token cap) and sends them back as `contexto`; the server drops any turn whose signature doesn't verify (`app/core/firma_de_turnos.py`, key derived from `JWT_SECRET`, no new env var). Mabel greets once per conversation: the server writes only the greeting's time in `sessions.meta.saludo_generado_at`, after the model and only if the client is still connected, so a reload gets `{"greeting": null}` (the stream's only event) without a model call; a greeting that never reached the student doesn't count and is generated again. The signature proves each turn is what the server produced or received, in that conversation and with that role — not their order, repetition or omission, and the greeting never passed the risk filter (residual risk accepted in the 2026-09-26 validation). `AvisoSinHistorial` tells the student, in Chat (above the composer) and Voice (at the foot of the conversation band, so it doesn't take Mabel's height), that the conversation isn't saved. `docs/DATA_RETENTION_POLICY.md` §6.5.
- **No `@app.middleware("http")`** (2026-09-26): in Starlette it's a `BaseHTTPMiddleware`, which wraps `receive` and makes `request.is_disconnected()` always `False` — the greeting then marked as given one the proxy had cut. The app has four, all pure ASGI, registered from the inside out: `TopeDelCuerpoMiddleware` (body cap, 2026-10-17: 413 above 128 KiB, 1 MiB for the chat message, the CSV plus 64 KiB for the study import; it counts chunked bodies too; before the cut it leaves `http.disconnect` alone, and at the cut it throws nothing: it tells the app the client is gone and answers itself — a clean 413 if the response hasn't started, or, for a stream already started like the greeting, it closes the stream well formed), CORS, `CanonicalHostMiddleware`, and `CabecerasDeSeguridadMiddleware` (the outermost: `nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options: DENY`, the CSP, and HSTS only when `CANONICAL_HOST` is set). A new one is registered before the headers one, and it stays pure ASGI. `tests/test_saludo_con_la_pila_real.py`, `tests/test_cabeceras_de_seguridad.py` and `tests/test_tope_del_cuerpo.py` catch a regression. Details: `docs/BACKEND_SERVICES.md` §6, `docs/DEPLOY_RUNBOOK.md` §3.9.
- **Privacy by design**: Optional history (save_history toggle); soft hide (`sessions.hidden_at`) for non `solo_uso` scopes; hard DELETE with CASCADE; `safety_events.user_id` SET NULL on user delete (D-14); cron L2 redacts `message_id` from old `safety_events.payload` (Ley 1581/2012 art. 4 minimización).
- **UX wait layers** (Mabel-Gemma4 cold start; two wait profiles since 2026-09-26, change `espera-en-frio`): `useLlmPrewarm` polls `/api/v1/llm/health` (Page Visibility guarded) on the student screens — the admin Dashboard checks once on entry and on «Actualizar» and does not poll, because the health route asks the model server and that wakes Modal (PER3-03, 2026-10-13); only while the answer is `cold` does it ask again, every 30 s and eight times at most, so the chip doesn't stay on «waking» forever; `useEsperaDelModelo` counts the wait (`useElapsedSeconds`), picks the warm or cold-start profile from `llm.status`, keeps the stage from going back and calls `recheck()` once at the warm anomaly cut; `streamingStatusText` gives the text per stage — in a cold start nothing invites a retry before the cap and there is no per-second countdown: the typical duration is said once in words and then shown, labelled «suele tardar…» and outside the live region, only while it holds; a warm-profile failure that turns out to be a cold start yields to the cold stage; `LlmStatusChip` in chat header shows warm/cold/down/unknown. The greeting counts too, in Chat and in Voice, where the mic waits for it from the moment the screen opens (PO decision). Numbers in `constants/llmWait.ts`, measured against Modal on 2026-09-26 (warm first word p90 13 s; cold 139-201 s). The adapter retries the 503 «Loading model» up to a total deadline of 225 s (it used to give up after 8 × 10 s, at 86 s once), and the cold profile's cap (240 s) stays above it so the student gets the server's notice first — `test_la_interfaz_espera_mas_que_el_servidor` reads `llmWait.ts` and fails otherwise.
- **Voice in the browser** (since 2026-09-06, D-23): ASR = `SpeechRecognition`/`webkitSpeechRecognition` via `useSpeechRecognition` (`es-CO`, interim results); TTS = `speechSynthesis` via `useTts` (Spanish voice auto-selected, override from `preferences.tts_voice`). **No server-side audio**: no `/asr` or `/tts` endpoints, no Whisper/Piper, no audio uploads. Availability depends on the browser (Chrome/Edge/Safari; Firefox lacks `SpeechRecognition`); on Chrome the recognition engine is server-based (audio goes to Google). `LayeredMabelAvatar` renders in Voice, Chat (toggleable side panel, `mabel_avatar_visible`) and Home.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Backend | FastAPI, Python 3.11+, Pydantic, SQLAlchemy 2.0 (async), Alembic, Uvicorn, openai>=1.50 (OpenAI-compat client) |
| Frontend | React 19, TypeScript, Vite 7, TailwindCSS v4, Zustand, React Router 7, Axios, Recharts, lucide-react |
| Database | PostgreSQL — **18.6 in production** (Railway), `postgres:16` via Docker Compose in dev. Verified 2026-09-13; the version gap has caused no issues so far but matters before using version-specific syntax. |
| LLM (primary) | Mabel-Gemma4-E4B fine-tune (Q4_K_M GGUF ~3.5GB) hosted on Modal.com (NVIDIA T4) via OpenAI-compat |
| LLM (fallback) | Google Gemini 2.5 Flash via google-generativeai SDK (legacy) |
| Voice | Web Speech API in the browser — `SpeechRecognition` (ASR, `es-CO`) + `speechSynthesis` (TTS). No server component; Whisper/Piper retired 2026-09-06 |
| Auth | PyJWT + bcrypt (stateless JWT) |
| Deploy | Railway (container PaaS), Modal.com (LLM serverless GPU), Docker multi-stage build |

Full detail: `docs/TECH_STACK.md`.

## Database

**15 model tables** (+ `alembic_version`), **124 columns, 20 FK, 18 CHECK, 7 UNIQUE, 51 indexes** — measured against **production** on 2026-09-13, at migration `013_seed_llm_provider` (123 columns and 17 CHECK then), plus what migration `015_users_token_version` (2026-10-17) adds: `users.token_version` and its CHECK `chk_users_token_version` (+1 column, +1 CHECK, nothing else). Migration `014_clinical_reviewer_role` (2026-09-14) changes no counts — it widens two existing CHECKs (`chk_users_role`, `chk_audit_logs_actor_role`). 015 is additive and doesn't rewrite the table; don't downgrade it before 7 days after deploying it, since that revives revoked tokens (`docs/DEPLOY_RUNBOOK.md` §7.2). DDL declarative file `db/schema_postgresql.sql` has partial drift — **`backend/alembic/versions/*.py` is the operational truth**. Full catalog and the 2026-09-13 consistency audit: `docs/DB_SCHEMA.md` (§9). When inspecting the schema use `pg_catalog`, not `information_schema`: the latter filters by privilege and reports 0 foreign keys from a read-only role.

UUIDs for all PKs (`gen_random_uuid()`), except `system_config` (TEXT PK). All temporal columns are `TIMESTAMPTZ` (Evo 007 conversion).

## Environment Variables

Required in `.env` (root) for the web service:
- `DATABASE_URL` — PostgreSQL async connection string
- `JWT_SECRET` — secret for JWT signing (web service requires; cron service does not — validates in lifespan)

LLM (defaults work but should be overridden in production). **The active engine is not chosen here**: `system_config.llm_provider_active` decides it per request, and these variables configure each adapter.
- `LLM_PROVIDER` (default `openai_compat`; alt: `gemini_native`) — **fallback only**, used when there is no database or the stored value is unknown.
- `LLM_FLAVOR` — **removed** on 2026-09-26 (change `limpieza-previa`): nothing read it, the prompt follows `provider_name`. A local `.env` that still sets it doesn't start (`extra_forbidden` naming `llm_flavor`): delete the line. In Railway it is ignored, because undeclared process variables don't reach `Settings`. `tests/test_configuracion.py` fails if `Settings` declares a field nothing reads, or if `.env.example` sets one it doesn't declare.
- `LLM_BASE_URL` (default Gemini OpenAI-compat URL; **prod points to `https://<modal-app>.modal.run/v1`**)
- `LLM_API_KEY` (preferred; falls back to `GEMINI_API_KEY`). **The Modal server asks for no key** (accepted risk, PO decision 9 of the closing plan, 2026-10-13): put any non-empty, non-secret text (`sin-clave`) — never empty while `GEMINI_API_KEY` is set, because the fallback would send that Google key to Modal on every request (`docs/DEPLOY_RUNBOOK.md` §4.3). `.env.example` carries placeholders, not the real address
- `LLM_MODEL` (default `gemini-2.5-flash`; prod `mabel-gemma4-e4b-Q4_K_M`) — the `OpenAICompatAdapter` model, recorded in `messages.meta.model` while `mabel_gemma4` is active. Keep the `mabel-gemma4` prefix: it switches on the fine-tune's request settings (no hidden reasoning, token cap, context trimming — Key Patterns).
- `LLM_TIMEOUT_MS` (default `30000`; prod `180000` for cold start). Per request, and it is also the read timeout of the stream, so it is never trimmed: a cold start measured on 2026-09-26 took 201 s. The cold-start retry has its own total deadline, 225 s, which also bounds the retries on 429/502/504: each request waits for its response at most what's left of it (`asyncio.wait_for`), and none is sent once it has run out

Optional with defaults in `config.py`: `GEMINI_MODEL` (default `gemini-2.5-flash`; the `GeminiAdapter` model, recorded in `messages.meta.model` while `gemini` is active), `GEMINI_TIMEOUT_MS`, `CORS_ORIGINS`, `CONTEXT_WINDOW_SIZE`, `INSTITUTIONAL_EMAIL_DOMAINS` (default `academia.umb.edu.co`; only students self-register, D-24, and since 2026-10-17 the admin can only change a student's email within it).

CSV export pseudonyms (2026-09-21): `EXPORT_PSEUDONYM_KEY` — HMAC key for the id-like columns of every CSV export (D-08). Empty falls back to `JWT_SECRET`, which works but ties pseudonyms to an auth secret: rotating it silently changes every pseudonym and breaks joins with earlier exports. **Production should set its own value, distinct from `JWT_SECRET`, before the study's definitive exports are downloaded.** See `backend/app/core/anonimizacion.py`. Since 2026-09-22 (R-1) every call names its pseudonym space, `seudonimo(v, ambito=...)`, because the admin could build pseudonym ↔ identity tables from what they already hold (the audit log and reports by joining on `id` with their listings, the Study tab with the CSV the admin imports, the Usage tab with `last_session_at`), and with a single space any of them re-identified the safety events. The audit log and reports have their own spaces, the metrics tabs join each other in `INVESTIGACION`, and safety events (crisis-queue CSV and Metrics → Safety) sign in `EVENTOS`, which no other export shares. The thesis gives up joining a participant's events with their scores (PO decision). `tests/test_espacios_de_seudonimos.py` fails if an export doesn't declare its space.

Outgoing email (2026-09-19): `RESEND_API_KEY` (empty = nothing is sent and the flow still works), `EMAIL_FROM`, `EMAIL_REPLY_TO`, `EMAIL_TIMEOUT_MS`. Links in emails are built from `CANONICAL_HOST` via `settings.public_base_url` — **if that is missing in production the reset link points at `localhost`**. Domain `soymabel.com` verified in Resend (DKIM + two return-path CNAMEs, region sa-east-1).

## API Endpoints

All prefixed with `/api/v1/`. Auth via `Authorization: Bearer <JWT>`. Full inventory in OpenAPI at `/docs` (uvicorn) and summarized in `docs/TECH_STACK.md`.

Categories: auth, consent, users, preferences, sessions, messages (SSE), reports, safety-events, llm (health), admin/* (users, reports, safety-events, metrics, config, audit-logs), system-config, health.

### Roles

Three values in `users.role` (D-29, migration 014):

- **`student`** — the study participant. Only role that can self-register, and only from `INSTITUTIONAL_EMAIL_DOMAINS` (D-24).
- **`admin`** — technical operator. Full panel, but **never sees the student's identity behind a safety event** (`student` and `email` arrive as `null` by design) — **nor through the audit log**: `GET /admin/logs` and its CSV hide the reviewer's file targets and the sessions students rate, hide or delete (the crisis queue used to show the admin each event's session prefix; it no longer does, and the target stays hidden in case another output ever gives the conversation back); the listing strips `student_ids`/`event_ids` and masks every email; and safety events sign in a pseudonym space no other export shares (R-1, 2026-09-22, `docs/ADMIN_PANEL.md` §10.4.bis). Nothing is written to `audit_logs` with an email in clear, and both deletion paths (the student's and the panel's) scrub the student's own rows; rows an admin wrote about the account (`delete_user`, an email rectification) keep a masked email on purpose. **Nor through what an event carries** (2026-10-13, change `eventos-sin-llaves`): the admin gets a different view of each safety event than the reviewer, built field by field (`services/admin/safety_events_service.py`) — the day (`created_on`) and not the time, in an order that doesn't follow the time within a day; a `payload` reduced to an allow-list (`severity`, `keywords`, `filter`, `trigger`, `lines_shown`); the reviewer's notes without their text (`note_hidden`), in the queue and in the audit log; and, for the event every message report creates (`user_report`), no report code and no conversation, since Reports shows the admin who reported. Neither CSV that carries events has a per-person pseudonym any more, and no admin output counts people with events: with a free date range, subtracting such a count between ranges says which events share a person (`TestNadaCuentaPersonas`). The time doesn't leak through how the panel answers either: the queue's date filter cuts the day in Bogotá, like `created_on`, and the dashboard counts today's events (`safety_events_today`) instead of a rolling 24 h window, which emptied one event at a time. Before, one report led the admin to that student's whole crisis history (R3-1). **Nor through what changes** (2026-10-13, change `eventos-sueltos`, PO decisions 32 and 33): the admin gets no event's conversation (it emptied when the student deleted it, and the audit log said who had deleted something), and Metrics → Safety and its CSV count every event instead of the research-eligible ones (whoever entered or left that set made their events appear or vanish at once). `test_eventos_sueltos.py` tests the property itself: every admin output is identical before and after a deletion, and the Safety tab sends the same queries whatever the eligible set; the thesis' safety figures come once, at the close, from `backend/scripts/cifras_de_seguridad_de_la_tesis.py`. What remains: an event with its day and severity against each named student's session times, which the admin still sees, and whoever watches live sees an event arrive within the minute (the sidebar counter polls) — both accepted by the PO. **Nor through a group**: Metrics → Safety and its CSV reject `cohort` with a 400, and `/admin/dashboard?cohort=` returns its five safety figures as `null` with `safety_hidden_for_cohort` (R2-1, 2026-09-26) — a group is free text the admin assigns one account at a time, so a one-person group named the student behind each event. **Nor the check-in** (2026-10-17, change `alcances-del-admin`, PO decision 35): no admin output reads `sessions.checkin_payload`. Metrics → Bienestar is only the session ratings, the dashboard lost «Cómo se sienten», and there is no wellbeing CSV (`tab=wellbeing` → 422). A one-person group, the wellbeing CSV joined with Usage (same pseudonym space, and Usage's exact times match Users' last session), or a day with a single check-in gave a named student's answers. It couldn't become operational like Safety, because `solo_uso` students enter no figure. `tests/test_checkin_fuera_del_panel.py` checks the queries themselves; the thesis' check-ins come once, at the close, from `backend/scripts/checkins_de_la_tesis.py` (per participant, a label drawn on each run, in order, no dates). **Nor a student's account through an outside inbox**: the admin can only change a student's email within `INSTITUTIONAL_EMAIL_DOMAINS` (PO decision 17b, 422 otherwise); before, any domain let them move an account to their own inbox and take it with «¿Olvidaste tu contraseña?». This narrows the path rather than closing it: an institutional inbox without an account still works, and the notice to the old address is what reveals it.
- **`clinical_reviewer`** — UMB wellbeing staff. The only role that sees that identity — a **student's** identity only: a staff account's file doesn't reveal its email to the reviewer (2026-09-26) — and every read is audited as `view_student_identity`, the student file included (`{"source": "user_detail"}`, SEG-10, 2026-09-26; before, it was logged as `view_user`). Reaches `/admin/safety-events` and the student file (`GET /admin/users/{id}`) and **nothing else**; `export.csv` stays admin-only on purpose. Granted by an admin from the panel. On an account that already exists, via `PATCH /admin/users/{id}/role`. Since 2026-10-17 also by creating the account with the role (`POST /admin/users/clinical-reviewers`, «Dar de alta a revisión clínica», PO decision 36): any email domain, no usable password, and a 72-hour link to choose one. Every role change emails the affected account, and only it, without the reason (PO decision 17c). Full contract: `docs/ADMIN_PANEL.md` §4.bis.

`admin` and `clinical_reviewer` are *staff*: excluded from disable/delete/cohort and from the research-eligibility filter (`consent_eligibility` asserts `role == "student"`). Staff change their own password from the foot of the panel's menu (2026-10-13: `AdminLayout` mounts the student's `ChangePasswordModal`, same `PUT /auth/change-password`); before, the dialog only existed in the student's Settings, where staff can't go. Creating or retiring an admin stays out of the panel (PO decision 17d), through the seed's variables or SQL: `docs/DEPLOY_RUNBOOK.md` §6.4.bis. Since 2026-10-17 the seed writes `grant_admin` (as `system`) and emails the account when it creates or promotes one. The runbook's retirement SQL writes its own `disable_user` row, but it can't send the email.

## Design System

Concept (D-25, 2026-09-07): «cuaderno de bienestar» — warm paper, pencil-gray Mabel illustration (intentional), UMB red as the **only** accent (what the student does + the halo of Mabel's portrait while she speaks). Tokens live in `frontend/src/index.css`; the real system is the CSS variables. The Tailwind `@theme` holds 7 legacy colors, and an `@theme inline` block (2026-09-22) exposes four text tokens as utilities — `text-ink-500`, `text-danger-700`, `text-success-700`, `text-warn-700` — that resolve straight to those variables.

| Token | Value | Usage |
|-------|-------|-------|
| `--mabel-600` (`primary`) | `#A51916` | User bubbles, primary CTA, focus ring `--ring-mabel`, UMB red |
| `--ink-50 … --ink-900` | `#FAF8F7 … #1A1110` | Warm neutrals. `--ink-50` paper background; `--ink-200` hairline borders; text legible ≥ `--ink-500` (5.6:1); `--ink-400` only for placeholders, icons, separators and disabled controls — `tokens-de-color.test.ts` fails on any other `color` use below 4.5:1 in student code (Q-5, 2026-09-26) |
| `--danger-600` | `#DC2626` | SOS pill, crisis, recording border |
| `--success-*` / `--warn-*` | `#16A34A` / `#F59E0B` families | Status pills (bg 50 · text 700 · dot 600) |
| `--font-sans` / `--font-display` | Nunito / Fraunces (SOFT axis) | Body / greeting, session title, «Mabel». Loaded via `<link>` + preconnect in `index.html` |
| `--text-*`, `--r-*`, `--space-*` | 11–60 px · 4–999 px · 4–128 px | Use these; no ad-hoc fractional sizes (14.5, 12.5…) or radii |

There is no teal accent in the code (the `#0F303A` of early drafts was never implemented). SOS: red pill `SosButton` in every page header + sidebar, opening the single `SosPanel` at layout level (no floating FAB since 2026-05; PO-2 superseded). ASR recording: pulsing red border `#DC2626` (`.composer-pill--recording`). Sidebar 268 px expanded / 60 px collapsed. Mabel in the thread is the **UMB shield** (`UmbAvatar`, 32 px) — the `MabelPortrait` retrato shipped in P1 and the PO reverted it on 2026-09-07 after seeing it in use; the layered character stays in the chat side panel, `/voice` and Home. `MabelPortrait` remains in the repo, unused. Brand-skin applied to student (commit `ca845f4`) and admin (commit `543f4b9`); chat redesign in `feat/avatar` (D-25).

## Mandatory Conventions

- **Database changes**: Use the `database-schema-designer` skill before schema modifications.
- **Frontend creation**: Use the `frontend-design` skill before creating/modifying UI.
- **Documentation lookup**: Consult Context7 MCP before writing code for any library.
- **Mockups**: `Mockups/mockups.pen` (42 screens). Use Pencil MCP tools, NOT Read/Grep for `.pen` files.
- **Auth**: PyJWT (not python-jose). JWT stateless sessions with bcrypt. **A 401 means the session is gone, nothing else**: the client (`api/client.ts`) clears the token and opens «Sesión expirada» on any 401 outside its pre-auth routes, so with a valid session only the middleware answers 401. A route that rejects a request for a business reason uses 400, 403, 409 or 422 — a wrong current password in `PUT /auth/change-password` answered 401 until 2026-10-13 and logged out whoever mistyped it (now 403: decision D6 of the pending change `sesion-y-cabeceras`, brought forward). `tests/test_contrasena_del_personal.py` reads the code tokens of `app/` and fails if a 401 is named anywhere but the middleware and login.
- **LLM identity**: Never expose Google/Gemini identity. Mabel IA is the only identity (the Mabel-Gemma4 system prompt is fixed and lives in `backend/app/services/llm/prompts.py`). Since 2026-09-26 it is also enforced at runtime, with any engine, by the identity filter in `services/llm/vigilancia.py`. A new leak phrasing goes first into the labeled corpus `backend/tests/corpus_identidad.py`, as a positive, with its nearest legitimate mention as a negative; then the patterns are adjusted until the whole corpus passes.
- **Language**: All user-facing content in Spanish (es), with its accents, «ñ» and opening «¿» «¡»: a ratchet on each side (`backend/tests/test_ortografia_de_los_textos.py`, `frontend/src/test/ortografia-de-los-textos.test.ts`, sharing `frontend/src/test/ortografia-palabras.json`) fails on an unaccented user-facing text (2026-10-13). They skip what is sent to the model and the detection patterns, which look for unaccented forms on purpose; a word missing from the dictionary goes in the JSON, and both sides learn it. Code identifiers: the repo mixes both languages, and that is the convention (PO decision, 2026-09-22). Older modules and framework-facing names are in English (`mask_email`, `get_by_email`); domain code written since mid-2026 names its concepts in Spanish (`anonimizar_bitacora`, `seudonimo`, `useDialogoModal`). Follow the module you are in, don't mix languages inside one function, and don't rename existing names only to switch language.
- **Documentation updates**: Any PR affecting architecture, schema, deploy, or user flow MUST include the corresponding update in `docs/*.md`. Verified by code-review skill pre-commit.
- **Code review pre-commit**: Run `/review` (high-effort, 3 angles + verifiers) on staged changes before commit. Resolve all findings, then commit. See `MEMORY.md` workflow agreements.

## Development State

| Fase | Description | Status |
|------|-------------|--------|
| 1 | Infrastructure + DB | ✅ Done |
| 2 | Auth + Consent | ✅ Done |
| 3 | Chat Core + LLM | ✅ Done (migrated to Mabel-Gemma4) |
| 4 | Guardrails + SOS | ✅ Done |
| 5 | Preferences + Onboarding + Legal | ✅ Done |
| 6 | Check-in + Reports | ✅ Done |
| 7 | Voice ASR/TTS | ✅ Done (migrated to browser Web Speech API 2026-09-06; server Whisper/Piper retired) |
| 8 | Admin Panel | ✅ Done (commits `ffe1211`, `ca845f4`) |
| 9 | 3D Avatar + Lip Sync | ⏳ Pending (MVP uses 2D layered-SVG avatar `LayeredMabelAvatar` in `/voice`, Chat and Home) |
| 10 | Testing + CI + WCAG | 🟡 Partial — PWA ✅ and study-instrument import (D-13) ✅ (fase 5, `d58ad18`). Tests (2026-10-17): **2563 pytest** (927 of them the identity corpus in three chunkings; 126 the fine-tune's behavior against real bench replies; 11 against PostgreSQL, skipped without `PRUEBAS_POSTGRES_URL`; plus 15 expected failures of the risk vocabulary, documented: 13 phrases that still escape and the two thresholds the PO accepted), **671 vitest, 155 e2e** (68 of them on the admin panel). CI (`.github/workflows/ci.yml`) installs the backend from `requirements-dev.lock` (pinned with hashes since 2026-09-26, change `fijar-dependencias`; the image installs `requirements.lock`) and runs ruff (`app tests scripts`) + pytest and eslint (at most 20 warnings) + tsc + vitest + build; **its backend job could not pass from 2026-09-15 to 2026-09-25** (R2-2: the variables lived in one step; fixed by moving them to job level, green again on `master` since `f129867`). The dev machine's terminal can't see its status (private repo, no `gh`): it is read in GitHub Actions from a browser session. **e2e are local-only** (they need backend and DB). WCAG: **admin panel verified WCAG 2.2 AA with axe in a real browser** (22 screens + 24 states, `docs/ADMIN_PANEL.md` §13), with two known violations still open in states that depend on the data in the database (CAL2-03, pending change `coherencia-del-panel`); student side checked with axe in jsdom (no contrast there), plus `color-contrast` with axe in Chromium on check-in, register, consent-rejected and the faded previous turn of Voice mode, and a vitest that measures every `color` use of a token below 4.5:1 in student code (2026-09-26, change `flujo-del-estudiante`). See `docs/TESTING_STRATEGY.md` §4.4–4.5 |

Additionally completed but not in original 10-phase plan:
- LLM swap to OpenAI-compat + Mabel-Gemma4 (commit `768b17d`, 2026-05-23)
- Cron L2 retention service (commit `8adbb54`, 2026-05-24)
- 3-layer UX wait communication for LLM cold start (commits `ee2d3ca` + `fd089b3`, 2026-05-24)
- Manual audit + addenda for thesis manuals (commit `4d124e2`, 2026-05-24)
- Voice moved to browser Web Speech API + `LayeredMabelAvatar` unified in Voice/Chat/Home (team contribution integrated, 2026-09-06)
- Chat redesign «cuaderno de bienestar» (D-25, `feat/avatar`, 2026-09-07)
- **Admin panel reform — six phases, 2026-09-13/14** (`364fb0d`, `b22be49`, `40e7fce`, `4ab2259`, `0c06600`, `d58ad18`): data defects fixed, dead surface removed, user file unified, `clinical_reviewer` role (D-29), non-technical polish, and study-instrument import. Closed the panel's core gap — crisis events recorded risk without ever revealing which student. Full account: `docs/REVISION_PANEL_ADMIN.md`
- ESLint extended to the 128 `.ts`/`.tsx` files it had never linted (`4f57935`, 2026-09-14)

Full historical detail: `docs/FASES_IMPLEMENTACION.md`.

## Legal Context

Colombian law: Ley 1581/2012 (data protection) + Decreto 1377/2013, Ley 1616/2013 (mental health), Resolución 8430/1993 (research risk classification), Ley 1419/2010 (telehealth). UNESCO 2021 AI ethics + EU AI Act (transparency principles). Full compliance design: `docs/DATA_RETENTION_POLICY.md`.

## Success Criteria

- SUS usability >= 70
- Well-being effect size >= 0.3
- Median latency <= 20s (Mabel-Gemma4 warm; cold start of 2-3 min —five measured on 2026-09-26, 139-201 s— only on the first call after >5min idle)
- 0 critical guardrail violations
- Empathetic tone >= 4/5 in >= 80% of cases

## Where to find more

`docs/README.md` is the master index. Start there if you're not sure where to look.

For details on **how the LLM Mabel-Gemma4 was trained, evaluated, and deployed to Modal.com** (dataset, hyperparameters, scorecard pre/post fine-tuning, 8 Modal bugs resolved, etc.): `docs/MODEL_TRAINING.md` is the navigable index to the external repo [`github.com/ZyFalo/Gemma4-Mabel`](https://github.com/ZyFalo/Gemma4-Mabel) (23 docs, ~580 KB). That content is NOT duplicated here to avoid drift.

Notion pages are obsolete (>2 months stale) — do not consult them.
