"""La clave primaria UUID se declara una sola vez, sin cambiar el esquema (cambio `archivos-grandes`, 2026-11-03).

Qué protege. Once modelos declaraban a mano la misma clave —`UUID(as_uuid=True)`,
clave primaria y `server_default=gen_random_uuid()`— mientras `UUIDMixin`
(`app/models/base.py`) existía sin usarse. El siguiente modelo copiaría otra vez, y
quizá con un `default=uuid.uuid4` de Python, que deja de ser lo que la base pone por
sí sola (un INSERT por SQL, como los de los guiones de producción, se quedaría sin
id). Ahora los once la heredan del mixin.

El cambio no puede tocar el esquema: `alembic check` contra PostgreSQL no ve
diferencias, y el orden de las columnas de cada tabla es el de antes. En SQLAlchemy
las columnas de un mixin van detrás de las de la clase salvo que se ordenen
(`sort_order`); el mixin declara `sort_order=-1` para que `id` siga siendo la
primera. El orden de abajo se capturó del código anterior al cambio.

Quedan fuera `preferences`, cuya clave es `user_id`, y `system_config`, con clave de
texto.
"""

from __future__ import annotations

import ast
from pathlib import Path

from sqlalchemy.dialects.postgresql import UUID

from app import models  # noqa: F401 — registra todas las tablas
from app.models.base import Base, UUIDMixin

MODELOS = Path(__file__).resolve().parents[1] / "app" / "models"
SIN_CLAVE_UUID = {"preferences", "system_config"}

# `[c.name for c in tabla.columns]` de cada tabla, antes de adoptar el mixin.
ORDEN_DE_LAS_COLUMNAS = {
    "attachments": ["id", "message_id", "kind", "path", "meta", "created_at"],
    "audit_logs": [
        "id",
        "actor_id",
        "actor_role",
        "action",
        "target_type",
        "target_id",
        "detail",
        "ip_address",
        "created_at",
    ],
    "consent_versions": ["id", "version", "title", "body", "status", "published_at", "created_by", "created_at"],
    "consents": ["id", "user_id", "scope", "accepted_at", "revoked_at", "consent_version_id"],
    "message_reports": [
        "id",
        "message_id",
        "reporter_id",
        "reason",
        "details",
        "status",
        "severity",
        "created_at",
        "updated_at",
    ],
    "messages": [
        "id",
        "session_id",
        "role",
        "content",
        "content_sha256",
        "meta",
        "safety_flags",
        "tokens_prompt",
        "tokens_completion",
        "latency_ms",
        "asr_latency_ms",
        "llm_latency_ms",
        "tts_latency_ms",
        "created_at",
    ],
    "password_reset_tokens": ["id", "user_id", "token_hash", "expires_at", "used_at", "created_at"],
    "preferences": [
        "user_id",
        "save_history",
        "ui_language",
        "tts_voice",
        "accessibility",
        "checkin_enabled",
        "preferred_chat_mode",
    ],
    "safety_events": ["id", "user_id", "session_id", "event_type", "payload", "status", "created_at"],
    "session_ratings": ["id", "session_id", "user_id", "rating", "created_at", "updated_at"],
    "sessions": [
        "id",
        "user_id",
        "started_at",
        "ended_at",
        "topic_hint",
        "meta",
        "checkin_opt_in",
        "checkin_payload",
        "checkin_completed_at",
        "avatar_used",
        "hidden_at",
        "hidden_reason",
    ],
    "system_config": ["key", "value", "description", "updated_by", "updated_at", "created_at"],
    "users": [
        "id",
        "email",
        "hashed_password",
        "display_name",
        "role",
        "disabled_at",
        "disabled_reason",
        "created_at",
        "deleted_at",
        "cohort",
        "token_version",
    ],
}


def _modelos() -> dict[str, type]:
    return {mapeo.class_.__tablename__: mapeo.class_ for mapeo in Base.registry.mappers}


def test_los_modelos_con_clave_uuid_la_heredan():
    modelos = _modelos()
    con_uuid = sorted(set(modelos) - SIN_CLAVE_UUID)
    assert len(con_uuid) == 11, f"se esperaban once modelos con clave UUID y hay {con_uuid}"
    sin_mixin = [tabla for tabla in con_uuid if not issubclass(modelos[tabla], UUIDMixin)]
    assert not sin_mixin, f"declaran su propia clave en vez de heredar UUIDMixin: {sin_mixin}"
    # En el código y no en la clase: al mapearla, SQLAlchemy pone su propio `id` instrumentado en cada una.
    redeclaran = [
        f"{ruta.name}:{nodo.lineno}"
        for ruta in sorted(MODELOS.glob("*.py"))
        if ruta.name != "base.py"
        for clase in ast.walk(ast.parse(ruta.read_text(encoding="utf-8")))
        if isinstance(clase, ast.ClassDef)
        for nodo in clase.body
        if (isinstance(nodo, ast.AnnAssign) and getattr(nodo.target, "id", None) == "id")
        or (isinstance(nodo, ast.Assign) and any(getattr(t, "id", None) == "id" for t in nodo.targets))
    ]
    assert not redeclaran, f"vuelven a declarar su `id` en vez de heredarlo de UUIDMixin: {redeclaran}"
    assert not [tabla for tabla in SIN_CLAVE_UUID if issubclass(modelos[tabla], UUIDMixin)]


def test_el_orden_de_las_columnas_no_cambia():
    actual = {nombre: [c.name for c in tabla.columns] for nombre, tabla in Base.metadata.tables.items()}
    assert actual == ORDEN_DE_LAS_COLUMNAS


def test_la_clave_del_mixin_es_la_de_siempre():
    for tabla, modelo in sorted(_modelos().items()):
        if tabla in SIN_CLAVE_UUID:
            continue
        columna = modelo.__table__.columns["id"]
        assert isinstance(columna.type, UUID) and columna.type.as_uuid, f"{tabla}.id no es UUID(as_uuid=True)"
        assert columna.primary_key and not columna.nullable, f"{tabla}.id no es la clave primaria"
        assert [c.name for c in modelo.__table__.primary_key.columns] == ["id"], tabla
        assert columna.default is None, f"{tabla}.id lleva un valor por defecto de Python: lo pone la base"
        assert columna.server_default is not None, f"{tabla}.id perdió su valor por defecto del servidor"
        assert str(columna.server_default.arg) == "gen_random_uuid()", tabla
