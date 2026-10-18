"""El listado y la ficha eligen el mismo consentimiento cuando hay dos empatados, contra PostgreSQL.

Qué protege. «El último consentimiento» de un estudiante lo calculaban dos consultas
distintas: el listado de `/admin/users` por lotes (`DISTINCT ON (user_id) … ORDER BY
user_id, accepted_at DESC`) y la ficha (`ORDER BY accepted_at DESC LIMIT 1`). Ninguna
desempataba dos consentimientos con la misma `accepted_at` —`CURRENT_TIMESTAMP` es la hora
de inicio de la transacción, así que dos aceptaciones escritas en la misma transacción
empatan al microsegundo—, y con un empate cada una podía escoger una fila distinta: el
listado decía «ok» y la ficha, «nueva versión requerida», del mismo estudiante. El orden
entre filas empatadas lo decide el plan de la base, y ningún doble lo imita.

La regla es una sola (`AdminUsersService._get_latest_consents`, que la ficha llama con un
solo id): `accepted_at` descendente y después `id` descendente. Se prueba con las dos
formas del empate, la aceptación de la versión vigente con el `id` mayor y con el menor, y
se exige lo mismo de las dos pantallas y lo que dice la regla: sin esa pareja, un
desempate arbitrario podría coincidir con la regla por casualidad.

Se aíslan del resto de la base con el texto del correo, y se borra todo al terminar.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy import delete, select

from app.models.audit_log import AuditLog
from app.models.consent import Consent
from app.models.consent_version import ConsentVersion
from app.models.user import User
from app.services.admin.users_service import AdminUsersService

pytestmark = pytest.mark.postgres

ACEPTADO = datetime(2001, 3, 4, 12, 0, tzinfo=UTC)
# Dos identificadores fijos, uno claramente mayor que el otro.
ID_MENOR = uuid.UUID("00000000-0000-4000-8000-000000000001")
ID_MAYOR = uuid.UUID("ffffffff-ffff-4fff-bfff-ffffffffffff")


@pytest.fixture
async def escenario(fabrica):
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
        admin = User(
            id=uuid.uuid4(),
            email=f"{etiqueta}-admin@academia.umb.edu.co",
            hashed_password="no-es-un-hash",
            role="admin",
        )
        db.add(admin)
        await db.commit()
    yield etiqueta, activa, vieja, admin
    async with fabrica() as db:
        await db.execute(delete(AuditLog).where(AuditLog.actor_id == admin.id))
        # Arrastra los consentimientos de los estudiantes de la prueba.
        await db.execute(delete(User).where(User.email.like(f"{etiqueta}-%")))
        await db.execute(delete(ConsentVersion).where(ConsentVersion.id == vieja.id))
        if creada_activa:
            await db.execute(delete(ConsentVersion).where(ConsentVersion.id == activa.id))
        await db.commit()


@pytest.mark.parametrize(
    ("id_de_la_vigente", "id_de_la_vieja", "esperado"),
    [
        (ID_MAYOR, ID_MENOR, "ok"),
        (ID_MENOR, ID_MAYOR, "new_version_required"),
    ],
    ids=["la vigente tiene el id mayor", "la vieja tiene el id mayor"],
)
async def test_el_listado_y_la_ficha_ven_el_mismo_consentimiento_con_dos_empatados(
    fabrica, escenario, id_de_la_vigente, id_de_la_vieja, esperado
):
    etiqueta, activa, vieja, admin = escenario
    estudiante = User(
        id=uuid.uuid4(),
        email=f"{etiqueta}-est@academia.umb.edu.co",
        hashed_password="no-es-un-hash",
        role="student",
        created_at=ACEPTADO,
    )
    async with fabrica() as db:
        db.add(estudiante)
        await db.flush()
        # Primero la vigente y después la vieja, con la misma `accepted_at` exacta.
        for consent_id, version in ((id_de_la_vigente, activa), (id_de_la_vieja, vieja)):
            db.add(
                Consent(
                    id=consent_id,
                    user_id=estudiante.id,
                    scope="solo_uso",
                    accepted_at=ACEPTADO,
                    consent_version_id=version.id,
                )
            )
        await db.commit()

    async with fabrica() as db:
        items, _ = await AdminUsersService(db).list_users(q=etiqueta, page=1, page_size=100)
    (en_el_listado,) = [i for i in items if i.id == estudiante.id]
    async with fabrica() as db:
        ficha = await AdminUsersService(db).get_user_detail(estudiante.id, admin.id, "admin")

    assert ficha is not None
    assert en_el_listado.consent_status == ficha.consent_status, (
        f"el listado dice «{en_el_listado.consent_status}» y la ficha «{ficha.consent_status}» "
        "del mismo estudiante: dos reglas distintas para «el último consentimiento»"
    )
    assert ficha.consent_status == esperado, (
        f"con dos consentimientos empatados manda el de `id` mayor: se esperaba «{esperado}» "
        f"y las dos pantallas dicen «{ficha.consent_status}»"
    )
