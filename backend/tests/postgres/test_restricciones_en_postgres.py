"""Lo que los dobles emulan y `alembic check` no ve: el borrado de una cuenta y los tres roles, contra PostgreSQL (Q-3).

Qué protege, y por qué no lo ve nada más.

`alembic check` compara tablas, columnas e índices con los modelos, pero **no
las restricciones CHECK** ni la acción de borrado de una clave ajena que ya
existe con otra. Y los dobles de `tests/support.py` simulan la base en memoria:
si PostgreSQL se comportara distinto, las pruebas de privacidad seguirían en
verde afirmando un comportamiento que la base no tiene.

Dos garantías cuelgan de esto:

1. **Borrar una cuenta** (`ON DELETE CASCADE` y `ON DELETE SET NULL`). D-14: los
   eventos de seguridad sobreviven a la cuenta, con `user_id` a NULL, para que
   las cifras de seguridad sigan contando. Y la limpieza de la bitácora de R-1
   (`anonimizar_bitacora`) cuenta con que `audit_logs.actor_id` pasa a NULL al
   borrar al usuario, así que su orden (limpiar antes o después del DELETE)
   depende de eso. `support.py` lo emula en `FakeAsyncSession.delete`; esta
   prueba es la que mantiene honesta esa emulación.
2. **Los tres roles** (D-29, migración 014). `users.role` y
   `audit_logs.actor_role` admiten `student`, `admin` y `clinical_reviewer`, y
   nada más. La 014 ensanchó las dos CHECK; sin ellas, una cuenta de revisión
   clínica no se podría ni crear, o cualquier texto sería un rol.

Cada prueba crea lo suyo y lo borra, y no mira filas ajenas: la base de pruebas
es compartida.

Cambio `ci-completo` (decisión 4 de su diseño).
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy import delete, func, select, text
from sqlalchemy.exc import IntegrityError

from app.models.audit_log import AuditLog
from app.models.consent import Consent
from app.models.consent_version import ConsentVersion
from app.models.message import Message
from app.models.preference import Preference
from app.models.safety_event import SafetyEvent
from app.models.session import Session
from app.models.user import User

pytestmark = pytest.mark.postgres

ROLES = ["student", "admin", "clinical_reviewer"]


def correo() -> str:
    return f"restricciones.{uuid.uuid4().hex[:10]}@academia.umb.edu.co"


async def contar(db, modelo, *condiciones) -> int:
    return (await db.execute(select(func.count()).select_from(modelo).where(*condiciones))).scalar_one()


async def test_borrar_un_estudiante_hace_lo_que_emulan_los_dobles(fabrica):
    usuario_id, sesion_id, evento_id, bitacora_id, version_id = (uuid.uuid4() for _ in range(5))
    tipo = f"prueba-restricciones-{uuid.uuid4().hex[:8]}"
    try:
        async with fabrica() as db:
            db.add(
                ConsentVersion(
                    id=version_id, version=f"prueba-{uuid.uuid4().hex[:8]}", title="t", body="b", status="archived"
                )
            )
            db.add(User(id=usuario_id, email=correo(), hashed_password="x", role="student"))
            await db.flush()
            db.add(Session(id=sesion_id, user_id=usuario_id, started_at=datetime.now(UTC)))
            await db.flush()
            db.add(Message(session_id=sesion_id, role="user", content="un mensaje"))
            db.add(Consent(user_id=usuario_id, scope="uso_mejora_anon", consent_version_id=version_id))
            db.add(Preference(user_id=usuario_id))
            db.add(
                SafetyEvent(
                    id=evento_id, user_id=usuario_id, session_id=sesion_id, event_type=tipo, payload={"severity": 4}
                )
            )
            db.add(AuditLog(id=bitacora_id, actor_id=usuario_id, actor_role="student", action=tipo))
            await db.commit()

        async with fabrica() as db:
            assert await contar(db, Message, Message.session_id == sesion_id) == 1, "el escenario no dejó su mensaje"

        async with fabrica() as db:
            await db.execute(delete(User).where(User.id == usuario_id))
            await db.commit()

        async with fabrica() as db:
            # En cascada: todo lo que es de la cuenta se va con ella.
            assert await contar(db, Session, Session.id == sesion_id) == 0, "la sesión sobrevivió a la cuenta"
            assert await contar(db, Message, Message.session_id == sesion_id) == 0, "el mensaje sobrevivió a la cuenta"
            assert await contar(db, Consent, Consent.user_id == usuario_id) == 0, "el consentimiento sobrevivió"
            assert await contar(db, Preference, Preference.user_id == usuario_id) == 0, "las preferencias sobrevivieron"

            # Con el usuario a NULL: los eventos de seguridad (D-14) y la bitácora (R-1).
            evento = (await db.execute(select(SafetyEvent).where(SafetyEvent.id == evento_id))).scalar_one_or_none()
            assert evento is not None, "el evento de seguridad desapareció con la cuenta (D-14: tiene que sobrevivir)"
            assert evento.user_id is None, "el evento conserva el usuario de una cuenta que ya no existe"
            assert evento.session_id is None, "el evento conserva la sesión, que se borró en cascada"
            assert evento.payload == {"severity": 4}, "el evento perdió su contenido"

            fila = (await db.execute(select(AuditLog).where(AuditLog.id == bitacora_id))).scalar_one_or_none()
            assert fila is not None, "la fila de bitácora desapareció con la cuenta"
            assert fila.actor_id is None, "la bitácora conserva al actor de una cuenta que ya no existe"
    finally:
        async with fabrica() as db:
            await db.execute(delete(SafetyEvent).where(SafetyEvent.event_type == tipo))
            await db.execute(delete(AuditLog).where(AuditLog.action == tipo))
            await db.execute(delete(User).where(User.id == usuario_id))
            await db.execute(delete(ConsentVersion).where(ConsentVersion.id == version_id))
            await db.commit()


async def test_la_base_admite_los_tres_roles_y_ninguno_mas(fabrica):
    """Seis inserciones válidas (tres roles en `users`, tres como `actor_role`) y dos rechazadas.

    Con SQL a pelo, sin pasar por los modelos: lo que se prueba es la
    restricción de la base, no un validador de Python.
    """
    marca = f"prueba-roles-{uuid.uuid4().hex[:8]}"
    usuarios: list[uuid.UUID] = []
    try:
        for rol in ROLES:
            usuario_id = uuid.uuid4()
            usuarios.append(usuario_id)
            async with fabrica() as db:
                await db.execute(
                    text("INSERT INTO users (id, email, hashed_password, role) VALUES (:id, :email, 'x', :rol)"),
                    {"id": usuario_id, "email": correo(), "rol": rol},
                )
                await db.execute(
                    text("INSERT INTO audit_logs (actor_role, action) VALUES (:rol, :accion)"),
                    {"rol": rol, "accion": marca},
                )
                await db.commit()
        async with fabrica() as db:
            assert await contar(db, AuditLog, AuditLog.action == marca) == 3, "no entraron las tres filas de bitácora"

        # Un rol que no existe: la base lo rechaza, y lo dice la restricción.
        async with fabrica() as db:
            with pytest.raises(IntegrityError, match="chk_users_role"):
                await db.execute(
                    text(
                        "INSERT INTO users (id, email, hashed_password, role) VALUES (:id, :email, 'x', 'superadmin')"
                    ),
                    {"id": uuid.uuid4(), "email": correo()},
                )
        async with fabrica() as db:
            with pytest.raises(IntegrityError, match="chk_audit_logs_actor_role"):
                await db.execute(
                    text("INSERT INTO audit_logs (actor_role, action) VALUES ('superadmin', :accion)"),
                    {"accion": marca},
                )
    finally:
        async with fabrica() as db:
            await db.execute(delete(AuditLog).where(AuditLog.action == marca))
            await db.execute(delete(User).where(User.id.in_(usuarios)))
            await db.commit()
