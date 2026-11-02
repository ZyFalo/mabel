"""Lo que anuncia `consent-status` es lo que hace `toggle-off`, con filas de verdad.

La prueba sin base (`tests/test_lo_que_anuncia_apagar_el_historial.py`) evalúa las
consultas con un doble. Aquí las decide PostgreSQL, en cada estado de consentimiento:
las sesiones se borran con sus mensajes, o se ocultan y se conservan, según lo que el
campo `al_apagar_historial` anunció antes. Se aísla del resto de la base con el texto
del correo, y se borra todo al terminar.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from sqlalchemy import delete, func, select

from app.models.audit_log import AuditLog
from app.models.consent import Consent
from app.models.consent_version import ConsentVersion
from app.models.message import Message
from app.models.preference import Preference
from app.models.session import Session
from app.models.user import User
from app.repositories.consent_repository import ConsentRepository
from app.repositories.consent_version_repository import ConsentVersionRepository
from app.routers.consent_router import get_consent_status
from app.routers.data_control_router import history_toggle_off
from app.services.consent_service import ConsentService

pytestmark = pytest.mark.postgres

ACEPTADO = datetime(2001, 3, 4, 12, 0, tzinfo=UTC)

# Cada estado: los consentimientos (versión, alcance, revocado), del más viejo al más
# nuevo, y lo que el servidor tiene que hacer. Los mismos que la prueba sin base, salvo
# `uso_investigacion`: `chk_consents_scope` solo admite `solo_uso` y `uso_mejora_anon`,
# así que esa fila no puede existir.
ESTADOS = [
    ("ninguno", [], "hard_delete"),
    ("solo_uso", [("activa", "solo_uso", False)], "hard_delete"),
    ("uso_mejora_anon", [("activa", "uso_mejora_anon", False)], "soft_hide"),
    ("revocado", [("activa", "uso_mejora_anon", True)], "hard_delete"),
    ("version_nueva_con_estudio", [("vieja", "uso_mejora_anon", False)], "soft_hide"),
    ("version_nueva_solo_uso", [("vieja", "solo_uso", False)], "hard_delete"),
    (
        "v2_revocada_con_v1_estudio",
        [("vieja", "uso_mejora_anon", False), ("activa", "uso_mejora_anon", True)],
        "soft_hide",
    ),
    (
        "v2_revocada_con_v1_solo_uso",
        [("vieja", "solo_uso", False), ("activa", "uso_mejora_anon", True)],
        "hard_delete",
    ),
]


@pytest.fixture
async def versiones(fabrica):
    etiqueta = f"prueba{uuid.uuid4().hex[:10]}"
    async with fabrica() as db:
        hay_activa = await db.execute(select(ConsentVersion).where(ConsentVersion.status == "active"))
        activa = hay_activa.scalar_one_or_none()
        creada_activa = activa is None
        if activa is None:
            activa = ConsentVersion(id=uuid.uuid4(), version=f"{etiqueta}-activa", title="t", body="b", status="active")
            db.add(activa)
        vieja = ConsentVersion(id=uuid.uuid4(), version=f"{etiqueta}-vieja", title="t", body="b", status="archived")
        db.add(vieja)
        await db.commit()
    yield etiqueta, activa, vieja
    async with fabrica() as db:
        # Arrastra consentimientos, sesiones, mensajes y preferencias de los estudiantes de la prueba.
        cuentas = select(User.id).where(User.email.like(f"{etiqueta}-%"))
        await db.execute(delete(AuditLog).where(AuditLog.actor_id.in_(cuentas)))
        await db.execute(delete(User).where(User.email.like(f"{etiqueta}-%")))
        await db.execute(delete(ConsentVersion).where(ConsentVersion.id == vieja.id))
        if creada_activa:
            await db.execute(delete(ConsentVersion).where(ConsentVersion.id == activa.id))
        await db.commit()


@pytest.mark.parametrize(
    ("consentimientos", "comportamiento"),
    [fila[1:] for fila in ESTADOS],
    ids=[fila[0] for fila in ESTADOS],
)
async def test_lo_que_anuncia_es_lo_que_hace(fabrica, versiones, consentimientos, comportamiento):
    etiqueta, activa, vieja = versiones
    por_version = {"activa": activa, "vieja": vieja}
    alumno = User(
        id=uuid.uuid4(),
        email=f"{etiqueta}-{uuid.uuid4().hex[:8]}@academia.umb.edu.co",
        hashed_password="no-es-un-hash",
        role="student",
    )
    id_sesion = uuid.uuid4()
    async with fabrica() as db:
        db.add(alumno)
        await db.flush()
        db.add(Preference(user_id=alumno.id, save_history=True, accessibility={}))
        db.add(Session(id=id_sesion, user_id=alumno.id))
        await db.flush()
        db.add(Message(session_id=id_sesion, role="user", content="Hola"))
        for indice, (version, alcance, revocado) in enumerate(consentimientos):
            db.add(
                Consent(
                    user_id=alumno.id,
                    scope=alcance,
                    accepted_at=ACEPTADO + timedelta(days=indice),
                    revoked_at=ACEPTADO + timedelta(days=30) if revocado else None,
                    consent_version_id=por_version[version].id,
                )
            )
        await db.commit()

    async with fabrica() as db:
        servicio = ConsentService(ConsentRepository(db), ConsentVersionRepository(db), db=db)
        anuncio = await get_consent_status(current_user=alumno, service=servicio, db=db)
    assert anuncio.al_apagar_historial == comportamiento

    async with fabrica() as db:
        resultado = await history_toggle_off(request=SimpleNamespace(client=None), current_user=alumno, db=db)
    assert resultado["behavior"] == anuncio.al_apagar_historial

    async with fabrica() as db:
        sesion = (await db.execute(select(Session).where(Session.id == id_sesion))).scalar_one_or_none()
        mensajes = (await db.execute(select(func.count(Message.id)).where(Message.session_id == id_sesion))).scalar()
    if comportamiento == "hard_delete":
        assert sesion is None, "anunció un borrado y la conversación sigue ahí"
        assert mensajes == 0, "se borró la conversación y quedaron sus mensajes"
    else:
        assert sesion is not None, "anunció que se conservan y la conversación se borró"
        assert sesion.hidden_at is not None, "anunció que se ocultan y la conversación sigue a la vista"
        assert mensajes == 1, "anunció que se conservan y los mensajes se borraron"
