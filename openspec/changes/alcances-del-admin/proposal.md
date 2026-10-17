## Why

La pregunta 17 del cuestionario del 2026-10-13 nombró tres cosas que el administrador puede hacer y no debería. El PO decidió cerrar las tres, más allá de la recomendación, que era cerrar solo la del correo. Y cerrar el cambio de correo deja sin camino el alta del revisor clínico (10b) si su correo no es institucional. Es la segunda mitad de A3; la primera, `eventos-sueltos`, cerró lo que salió de A2.

- **El check-in con nombre (17a).** El administrador llega hoy a lo que un estudiante con nombre respondió antes de conversar (ánimo, energía, agobio, compañía, sueño y preocupaciones) por tres caminos, estudiados el 2026-10-17:
  - pone a esa persona sola en un grupo y filtra por él la pestaña Bienestar o su CSV;
  - el CSV de Bienestar firma a la persona y a la conversación en el espacio de seudónimos `INVESTIGACION`. Es el mismo del CSV de Uso, cuyas horas exactas casan con la «última sesión» de Usuarios, y del de Estudio, que el administrador importa con los correos;
  - si un día hubo un solo check-in, la media de ese día es el valor de esa persona, y quién conversó ese día lo dice Uso.

  No se puede convertir en una pestaña operativa, como Seguridad en A3a: quien eligió «solo uso» no entra en ninguna cifra (`consent_eligibility`). Y toda cifra filtrada por la investigación cambia cuando alguien entra o sale de ella. El criterio de bienestar de la tesis no depende del check-in: sale de los cuestionarios pre y post que se importan.
- **El cambio de correo a cualquier dominio (17b).** `PATCH /admin/users/{id}/email` admite cualquier dominio desde el 2026-09-19, con un aviso en pantalla. El administrador puede mover la cuenta de un estudiante a un buzón suyo y entrar con «¿Olvidaste tu contraseña?»: a su historial, si guarda conversaciones. El correo anterior ya recibe un aviso.
- **Los cambios de rol, sin aviso (17c).** Conceder o retirar el rol clínico deja fila en la bitácora, pero no avisa a nadie. El seed crea o asciende administradores sin dejar ni eso.
- **El alta del revisor (10b).** El rol clínico solo se da a una cuenta que ya existe, y solo se registran correos `@academia.umb.edu.co`. Si el correo de la persona de Bienestar es de otro dominio, hoy hay que abrir el registro a ese dominio, y con él a cualquiera que tenga un correo de ese dominio.

Decisiones del PO (`docs/PLAN_DE_CIERRE_2026-10-13.md`, §2): 17a, 17b y 17c del 2026-10-13; y 35 y 36 del 2026-10-17, las dos con la recomendación.

## What Changes

- **El check-in sale del panel (decisión 35).** La pestaña Bienestar de Métricas se queda con la Satisfacción (los corazones) y dice por qué. El Resumen pierde «Cómo se sienten». El CSV de Bienestar desaparece: `tab=wellbeing` responde 422. Ninguna consulta de una salida del administrador lee `checkin_payload` ni `checkin_completed_at`, y una prueba lo fija.
- **Los check-ins de la tesis salen al cierre.** Un script de solo lectura, `backend/scripts/checkins_de_la_tesis.py`, saca una vez los check-ins de quienes entren entonces en la investigación: por participante, con una etiqueta que se sortea en cada ejecución, en orden y sin fechas.
- **El correo, solo institucional (17b).** El cambio de correo exige `INSTITUTIONAL_EMAIL_DOMAINS`, con el mismo validador que el registro, y la pantalla no deja enviar otro dominio. Los dos avisos siguen.
- **Cada cambio de rol se le avisa por correo a la persona afectada, y solo a ella (17c).**
  - Conceder o retirar el rol clínico desde el panel le manda un correo.
  - El seed deja una fila nueva, `grant_admin`, cuando crea o asciende a un administrador, y le avisa por correo.
  - Retirar a un administrador sigue siendo un SQL (17d). El SQL del runbook deja ahora su fila.
- **El alta del revisor, desde el panel (decisión 36).**
  - `POST /admin/users/clinical-reviewers` crea la cuenta con el rol y sin contraseña utilizable.
  - Deja `grant_clinical_reviewer` en la bitácora, con `new_account`.
  - Le manda a la persona un enlace de 72 horas para elegir su contraseña.
  - Admite cualquier dominio de correo. En Usuarios, el botón es «Dar de alta a revisión clínica».
- **Las plantillas de correo escapan lo que interpolan.** Hoy meten el nombre en el HTML tal cual, y con el alta ese nombre lo escribe el administrador.

## Capabilities

### New Capabilities

Ninguna.

### Modified Capabilities

- `privacidad-d29`: el administrador no recibe datos del check-in; el correo solo cambia dentro del dominio institucional; cada cambio de rol se avisa; el alta del revisor desde el panel.
- `exportaciones-csv`: ningún CSV lleva datos del check-in.
- `admin-ui`: el Resumen y Métricas sin check-in.
- `bitacora-de-auditoria`: el seed escribe cuando crea o asciende a un administrador.

## Impact

- **Backend**:
  - servicios y rutas: `services/admin/metrics_service.py` (Bienestar, el Resumen y el CSV), `routers/admin/metrics_router.py`, `services/admin/users_service.py` y `routers/admin/users_router.py` (correo, rol y alta);
  - esquemas y plantillas: `schemas/admin.py`, `schemas/auth.py`, `services/email_templates.py`;
  - bitácora y elegibilidad: `services/audit_service.py` (`grant_admin`) y `services/consent_eligibility.py` (la tabla de qué se filtra);
  - scripts: `scripts/seed_admin.py` y uno nuevo, `scripts/checkins_de_la_tesis.py`.
- **Frontend**:
  - páginas: `pages/admin/Metrics.tsx` (Bienestar), `pages/admin/Dashboard.tsx` (sin «Cómo se sienten»), `pages/admin/Users.tsx` (el botón del alta) y `pages/admin/AuditLogs.tsx` (`grant_admin`);
  - componentes: `components/admin/ChangeEmailModal.tsx` (solo institucional), `components/admin/ChangeRoleModal.tsx` (su aviso remite al alta) y un modal nuevo para el alta;
  - tipos: `types/admin.ts`.
- **API**:
  - `GET /admin/dashboard` pierde `mood_distribution_30d`;
  - `GET /admin/metrics/wellbeing` devuelve solo `session_rating_summary`;
  - `export.csv` deja de admitir `tab=wellbeing`;
  - `PATCH /admin/users/{id}/email` responde 422 a un dominio no institucional;
  - nueva `POST /admin/users/clinical-reviewers`.
- **Base de datos**: nada. El enlace del alta usa la tabla `password_reset_tokens`, con su propia caducidad.
- **Documentación**: `docs/ADMIN_PANEL.md`, `docs/API_REFERENCE.md`, `docs/BACKEND_SERVICES.md`, `docs/DEPLOY_RUNBOOK.md` (§3.6 y §6.4.bis), `docs/DATA_RETENTION_POLICY.md`, `CLAUDE.md` (Roles) y el plan de cierre.
- **La tesis**: pierde el cruce entre uso y ánimo por participante, que el PO aceptó al decidir 17a, y el seguimiento del ánimo durante el estudio. Conserva los check-ins por participante, que salen del script al cierre.

## Qué NO se hace

- **No se toca la Satisfacción.** Los corazones no son check-in: siguen en la pestaña, con su filtro de grupo.
- **No se hace operativo el check-in**, como Seguridad en A3a. Contaría a quien eligió «solo uso».
- **No se toca el lado identificado** de Uso ni de Usuarios: horas de sesión y `last_session_at` siguen como decidió el PO en R3-3.
- **No se crean administradores ni se retiran desde el panel** (17d).
- **No se cambia el registro**: los estudiantes se siguen registrando solo con el dominio institucional (D-24).
