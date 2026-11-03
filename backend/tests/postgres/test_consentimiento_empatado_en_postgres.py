"""Todas las lecturas de «el último consentimiento» eligen el mismo cuando hay dos empatados, contra PostgreSQL.

Qué protege. «El último consentimiento» de un estudiante lo leen cinco consultas: el acceso
(`require_consent`, por `ConsentRepository.get_latest_by_user`), el listado y la ficha del
panel (`AdminUsersService._get_latest_consents`), la elegibilidad para la investigación
(`ResearchEligibilityRepository.eligible_user_ids`), la exportación de sus datos (`AccountService.export_data`)
y el borrado de su historial (`HistoryService._get_active_scope`). Dos consentimientos con la
misma `accepted_at` —`CURRENT_TIMESTAMP` es la hora de inicio de la transacción, así que dos
aceptaciones escritas en la misma transacción empatan al microsegundo— los desempata el plan de
la base si la consulta no lo hace, y ningún doble lo imita. El cambio `rendimiento` (⑮) desempató
el listado y la ficha (`id` descendente) y dejó a las otras tres ordenando solo por `accepted_at`:
el panel decía «ok» y la puerta podía cerrar el paso, o la tesis contar a quien el panel daba por
fuera (tercera revisión de código, 2026-10-18).

La regla es una sola (`consent_repository.LATEST_CONSENT_ORDER`): `accepted_at` descendente y
después `id` descendente. Se prueba con las dos formas del empate —la aceptación de la versión
vigente, con alcance de investigación, con el `id` mayor y con el menor— y se exige lo mismo de
las cinco lecturas y lo que dice la regla: sin esa pareja, un desempate arbitrario podría coincidir
con la regla por casualidad. Y sin empate, que manda la fecha aunque el `id` diga lo contrario: la
regla no cambia nada cuando no hay empate.

Se aíslan del resto de la base con el texto del correo, y se borra todo al terminar.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fastapi import HTTPException
from sqlalchemy import delete, select

from app.middleware.auth import require_consent
from app.models.audit_log import AuditLog
from app.models.consent import Consent
from app.models.consent_version import ConsentVersion
from app.models.user import User
from app.repositories.research_eligibility_repository import ResearchEligibilityRepository
from app.repositories.user_repository import UserRepository
from app.services.account_service import AccountService
from app.services.admin.users_service import AdminUsersService
from app.services.history_service import HistoryService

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


async def _en_la_puerta(fabrica, estudiante: User) -> str:
    """`ok` si `require_consent` deja pasar; si no, el estado con el que cierra el paso."""
    async with fabrica() as db:
        try:
            await require_consent(current_user=estudiante, db=db)
        except HTTPException as error:
            return error.detail["consent_status"]
    return "ok"


@pytest.mark.parametrize(
    ("id_de_la_vigente", "id_de_la_vieja", "vieja_despues", "gana_la_vigente"),
    [
        (ID_MAYOR, ID_MENOR, timedelta(0), True),
        (ID_MENOR, ID_MAYOR, timedelta(0), False),
        # Sin empate manda la fecha, aunque el `id` diga lo contrario.
        (ID_MENOR, ID_MAYOR, -timedelta(microseconds=1), True),
    ],
    ids=["la vigente tiene el id mayor", "la vieja tiene el id mayor", "sin empate, la vigente es la más reciente"],
)
async def test_todas_las_lecturas_ven_el_mismo_consentimiento(
    fabrica, escenario, id_de_la_vigente, id_de_la_vieja, vieja_despues, gana_la_vigente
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
        # Primero la vigente y después la vieja. La vigente, con alcance de investigación:
        # así la elegibilidad y el borrado del historial también dicen cuál eligieron.
        for consent_id, version, alcance, aceptado in (
            (id_de_la_vigente, activa, "uso_mejora_anon", ACEPTADO),
            (id_de_la_vieja, vieja, "solo_uso", ACEPTADO + vieja_despues),
        ):
            db.add(
                Consent(
                    id=consent_id,
                    user_id=estudiante.id,
                    scope=alcance,
                    accepted_at=aceptado,
                    consent_version_id=version.id,
                )
            )
        await db.commit()

    async with fabrica() as db:
        items, _ = await AdminUsersService(db).list_users(q=etiqueta, page=1, page_size=100)
    (en_el_listado,) = [i for i in items if i.id == estudiante.id]
    async with fabrica() as db:
        ficha = await AdminUsersService(db).get_user_detail(estudiante.id, admin.id, "admin")
    en_la_puerta = await _en_la_puerta(fabrica, estudiante)
    async with fabrica() as db:
        elegible = estudiante.id in await ResearchEligibilityRepository(db).eligible_user_ids()
    async with fabrica() as db:
        alcance_del_historial = await HistoryService(db)._get_active_scope(estudiante.id)
    async with fabrica() as db:
        exportado = await AccountService(UserRepository(db), db).export_data(estudiante.id, "json")

    esperado = "ok" if gana_la_vigente else "new_version_required"
    assert ficha is not None
    vistos = {
        "el listado": en_el_listado.consent_status,
        "la ficha": ficha.consent_status,
        "la puerta (require_consent)": en_la_puerta,
    }
    assert set(vistos.values()) == {esperado}, (
        f"con dos consentimientos así manda {'la vigente' if gana_la_vigente else 'la vieja'} y el estado es "
        f"«{esperado}»; cada lectura vio: {vistos}"
    )
    assert elegible is gana_la_vigente, (
        f"la elegibilidad para la investigación eligió otro consentimiento que el panel y la puerta "
        f"(elegible: {elegible})"
    )
    assert alcance_del_historial == ("uso_mejora_anon" if gana_la_vigente else "solo_uso"), (
        f"el borrado del historial leyó el alcance «{alcance_del_historial}» de otro consentimiento"
    )
    assert exportado["consent"]["version"] == (activa.version if gana_la_vigente else vieja.version), (
        f"la exportación de los datos entregó otro consentimiento: {exportado['consent']}"
    )
