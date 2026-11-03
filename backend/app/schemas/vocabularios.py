"""Los vocabularios cerrados de la API, declarados una sola vez (ARQ2-05, cambio `contratos-en-las-fronteras`).

Por qué existe. Las respuestas emitían como `str` campos que solo pueden tomar
unos pocos valores, y las peticiones los cerraban con `Literal` copiados a mano en
schemas y routers (el motivo del reporte, tres veces; el estado del evento, dos).
Nada detectaba que una copia divergiera, y el cliente tipaba esos campos con sus
propias uniones, una tercera copia. Cada vocabulario es ahora un alias de aquí, y
lo usan las peticiones, las respuestas y los filtros de los routers.

Qué se cierra (D2 del diseño): lo que cierra la base con un CHECK, y lo que
produce solo el código dentro de la misma petición. `tests/test_vocabularios.py`
compara cada alias con su CHECK.

Qué NO se cierra, y por qué:
- `safety_events.event_type` (sin CHECK, «free text») y `audit_logs.action`
  (cerrado en código solo para escribir): una fila antigua con un valor retirado
  daría 500 en la cola de crisis o en la bitácora, las dos pantallas que siempre
  tienen que abrir;
- los estados y roles de las notas, leídos de texto libre (`message_reports.details`)
  o de JSONB histórico (`payload.admin_notes`);
- el id del motor activo: lo declaran las fichas de `services/llm/motores.py`, y
  escribirlo en otro sitio es lo que prohíbe `tests/test_motores_declarados.py`;
  añadir un motor no puede obligar a tocar este archivo.

El alcance del consentimiento ya era un `Enum` (`ScopeEnum`, en `schemas/consent.py`)
y se reutiliza tal cual: no se renombra por estilo.
"""

from typing import Literal, get_args

# El rol de una cuenta (`chk_users_role`, migración 014).
Rol = Literal["student", "admin", "clinical_reviewer"]
# El que se puede dar desde el panel: sin `admin`, que se provisiona fuera de banda
# (decisión 17d del PO).
RolAsignable = Literal["student", "clinical_reviewer"]
# Las cuentas de personal (D-29): no pasan por el consentimiento del estudiante, no
# entran en la investigación y quedan fuera de deshabilitar, eliminar y la cohorte. Es
# la única declaración del servidor desde el 2026-11-03 (cambio `archivos-grandes`):
# la importan el servicio de usuarios (`_STAFF_ROLES`), la puerta del consentimiento y
# el guion del token de pruebas, y el cliente la repite en `STAFF_ROLES`
# (`frontend/src/constants/roles.ts`), que su prueba compara con esta.
RolDelPersonal = Literal["admin", "clinical_reviewer"]
ROLES_DEL_PERSONAL: frozenset[str] = frozenset(get_args(RolDelPersonal))
# Quién escribió una fila de la bitácora (`chk_audit_logs_actor_role`): los roles más
# `system`, las acciones que no origina una persona.
RolDeActor = Literal["admin", "student", "system", "clinical_reviewer"]

# El estado de un evento de seguridad (`chk_safety_events_status`), y a cuáles se
# pasa desde el panel.
EstadoDeEvento = Literal["active", "reviewed", "resolved"]
TransicionDeEvento = Literal["reviewed", "resolved"]

# El estado y el motivo de un reporte (`chk_message_reports_status` y `_reason`).
EstadoDeReporte = Literal["open", "triaged", "resolved", "dismissed"]
TransicionDeReporte = Literal["triaged", "resolved", "dismissed"]
MotivoDeReporte = Literal["hallucination", "harmful", "privacy", "low_empathy", "other"]

# El estado de una versión del consentimiento (`chk_consent_versions_status`).
EstadoDeVersion = Literal["draft", "active", "archived"]

# El rol de un mensaje guardado (`chk_messages_role`).
RolDeMensaje = Literal["system", "user", "assistant"]

# El modo de chat preferido (`chk_preferences_chat_mode`).
ModoDeChat = Literal["chat", "avatar"]

# El estado del consentimiento de una cuenta. Lo deriva el código
# (`consent_service.get_consent_status`, `users_service._derive_consent_status`).
EstadoDeConsentimiento = Literal["ok", "no_consent", "revoked", "new_version_required"]

# Qué hace apagar el historial según el alcance: ocultar o borrar
# (`history_service.apply_history_toggle_off`, `consent_service`).
AlApagarElHistorial = Literal["soft_hide", "hard_delete"]

# Por qué no vale un enlace de recuperación (`auth_service.validate_reset_token`).
MotivoDeEnlaceInvalido = Literal["invalid", "expired"]

# El estado de una fila de «Estado del sistema» (`config_service.get_services_health`).
EstadoDeServicio = Literal["ok", "fail", "warn", "na"]

# El estado del modelo según el sondeo de `/llm/health`.
EstadoDelModelo = Literal["warm", "cold", "down"]

# Las acciones masivas del listado de cuentas.
AccionMasiva = Literal["disable", "enable", "delete"]

# Los focos y la calidad del sueño del check-in (la petición; las respuestas
# devuelven el check-in como lo guardó la base).
FocoDelCheckin = Literal["Academico", "Social", "Familiar", "Pareja", "Salud", "Economico", "Futuro", "Otro"]
CalidadDeSueno = Literal["mal", "regular", "bien", "muy_bien"]
