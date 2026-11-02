"""El listado de usuarios da los mismos estados y totales que la ficha, contra PostgreSQL (E-4).

Qué protege. El listado calculaba el estado de consentimiento de cada usuario
con una consulta por usuario. Pedirlo por lotes (`DISTINCT ON (user_id) …
ORDER BY user_id, accepted_at DESC`) es lo que decide la base: si el orden
escogiera el consentimiento más antiguo en lugar del último, un estudiante que
aceptó la versión vieja y después la nueva saldría como «nueva versión
requerida», y uno que revocó después de aceptar saldría como «ok». Ningún doble
ejecuta ese `DISTINCT ON`.

La prueba se escribió **antes** del arreglo y pasa con el código de hoy, que pide
todo usuario por usuario: fija lo que el listado devuelve, para que la versión
por lotes tenga que devolver lo mismo.

Datos. Una versión de consentimiento activa y otra archivada (propia), y
estudiantes que cubren: los cuatro estados, uno que aceptó la vieja y después la
nueva, uno que aceptó la nueva y después… la vieja (el último manda), estudiantes
sin conversaciones, dos con la misma fecha de alta (para el desempate por `id`) y
dos cuentas de personal. Se aíslan del resto de la base con el texto de su correo
(`q`). Se borran al terminar.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from sqlalchemy import delete, select

from app.models.consent import Consent
from app.models.consent_version import ConsentVersion
from app.models.session import Session
from app.models.user import User
from app.services.admin.users_service import AdminUsersService

pytestmark = pytest.mark.postgres

ALTA = datetime(2001, 3, 4, 12, 0, tzinfo=UTC)
PEDIDOS = [1, 2, 3, 100]  # tamaños de página: incluye uno que parte la lista y uno que la abarca

ESTADOS = ("ok", "no_consent", "revoked", "new_version_required")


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
        await db.flush()

        def cuenta(nombre: str, *, rol: str = "student", dias: int = 0) -> User:
            return User(
                id=uuid.uuid4(),
                email=f"{etiqueta}-{nombre}@academia.umb.edu.co",
                hashed_password="no-es-un-hash",
                display_name=nombre,
                role=rol,
                created_at=ALTA + timedelta(days=dias),
            )

        # Cada cuenta, con lo que el listado tiene que decir de ella.
        # (consentimientos como (versión, aceptado hace N horas, revocado), conversaciones)
        casos = {
            "ok": (cuenta("ok", dias=1), [("activa", 5, False)], 3, "ok"),
            "sin": (cuenta("sin", dias=2), [], 0, "no_consent"),
            "revocado": (cuenta("revocado", dias=3), [("activa", 5, True)], 1, "revoked"),
            "vieja": (cuenta("vieja", dias=4), [("vieja", 5, False)], 2, "new_version_required"),
            # Aceptó la vieja y después la nueva: manda la nueva.
            "vieja-y-nueva": (cuenta("vieja-y-nueva", dias=5), [("vieja", 9, False), ("activa", 2, False)], 0, "ok"),
            # Aceptó la nueva y, MÁS TARDE, otro registro de la vieja: manda el último.
            "nueva-y-vieja": (
                cuenta("nueva-y-vieja", dias=6),
                [("activa", 9, False), ("vieja", 2, False)],
                4,
                "new_version_required",
            ),
            # Revocó el último; el anterior vigente no cuenta.
            "vigente-y-revocado": (
                cuenta("vigente-y-revocado", dias=7),
                [("vieja", 9, False), ("activa", 2, True)],
                0,
                "revoked",
            ),
            # Dos con la misma fecha de alta: el orden lo decide el `id`.
            "gemela-a": (cuenta("gemela-a", dias=8), [("activa", 5, False)], 1, "ok"),
            "gemela-b": (cuenta("gemela-b", dias=8), [("activa", 5, False)], 0, "ok"),
            "personal": (cuenta("personal", rol="admin", dias=9), [], 0, "no_consent"),
            "revision": (cuenta("revision", rol="clinical_reviewer", dias=10), [], 0, "no_consent"),
        }
        esperado: dict[uuid.UUID, dict] = {}
        for usuario, *_ in casos.values():
            db.add(usuario)
        await db.flush()
        for usuario, consentimientos, conversaciones, estado in casos.values():
            for version, horas, revocado in consentimientos:
                aceptado = ALTA + timedelta(hours=100 - horas)
                db.add(
                    Consent(
                        id=uuid.uuid4(),
                        user_id=usuario.id,
                        scope="solo_uso",
                        accepted_at=aceptado,
                        revoked_at=aceptado + timedelta(minutes=1) if revocado else None,
                        consent_version_id=(activa if version == "activa" else vieja).id,
                    )
                )
            ultima = None
            for k in range(conversaciones):
                inicio = ALTA + timedelta(days=30, hours=k)
                # Todas terminadas: el índice único de la conversación activa permite una sola abierta.
                fin = inicio + timedelta(minutes=5)
                db.add(Session(id=uuid.uuid4(), user_id=usuario.id, started_at=inicio, ended_at=fin))
                ultima = inicio
            esperado[usuario.id] = {
                "estado": estado,
                "conversaciones": conversaciones,
                "ultima": ultima,
                "rol": usuario.role,
                "nombre": usuario.display_name,
                "alta": usuario.created_at,
            }
        await db.commit()
    yield SimpleNamespace(etiqueta=etiqueta, esperado=esperado)
    async with fabrica() as db:
        # Arrastra sus consentimientos y sus conversaciones.
        await db.execute(delete(User).where(User.email.like(f"{etiqueta}-%")))
        await db.execute(delete(ConsentVersion).where(ConsentVersion.id == vieja.id))
        if creada_activa:
            await db.execute(delete(ConsentVersion).where(ConsentVersion.id == activa.id))
        await db.commit()


def _orden_esperado(esperado: dict[uuid.UUID, dict], ids: list[uuid.UUID] | None = None) -> list[uuid.UUID]:
    """Fecha de alta descendente y, a igual fecha, `id` descendente."""
    return sorted(
        ids if ids is not None else list(esperado),
        key=lambda i: (esperado[i]["alta"], i),
        reverse=True,
    )


async def _recorrer(fabrica, etiqueta: str, *, tamano: int, consent_status: str | None = None):
    """Todas las páginas del listado, y el total que declara cada una."""
    items, totales, pagina = [], set(), 1
    while True:
        async with fabrica() as db:
            trozo, total = await AdminUsersService(db).list_users(
                q=etiqueta, consent_status=consent_status, page=pagina, page_size=tamano
            )
        totales.add(total)
        items.extend(trozo)
        if len(trozo) < tamano or len(items) >= total:
            return items, totales
        pagina += 1


@pytest.mark.parametrize("tamano", PEDIDOS)
async def test_el_listado_da_los_mismos_estados_y_totales(fabrica, escenario, tamano):
    items, totales = await _recorrer(fabrica, escenario.etiqueta, tamano=tamano)

    esperado = escenario.esperado
    assert totales == {len(esperado)}, f"el total declarado es {totales} y hay {len(esperado)} cuentas"
    assert [i.id for i in items] == _orden_esperado(esperado), "las páginas no recorren las cuentas en su orden"
    for item in items:
        quiere = esperado[item.id]
        assert item.consent_status == quiere["estado"], (
            f"{item.display_name}: el listado dice «{item.consent_status}» y debería decir «{quiere['estado']}»"
        )
        assert item.total_sessions == quiere["conversaciones"], item.display_name
        assert item.last_session_at == quiere["ultima"], item.display_name
        assert (item.role, item.display_name, item.created_at) == (quiere["rol"], quiere["nombre"], quiere["alta"])
        assert item.email_masked.startswith(escenario.etiqueta[0]) and "***@" in item.email_masked
        assert escenario.etiqueta not in item.email_masked, "el correo sale sin enmascarar"


@pytest.mark.parametrize("estado", ESTADOS)
@pytest.mark.parametrize("tamano", [2, 100])
async def test_el_filtro_de_consentimiento_da_las_mismas_cuentas(fabrica, escenario, tamano, estado):
    items, totales = await _recorrer(fabrica, escenario.etiqueta, tamano=tamano, consent_status=estado)

    esperado = escenario.esperado
    de_ese_estado = [i for i, quiere in esperado.items() if quiere["estado"] == estado]
    assert totales == {len(de_ese_estado)}, f"con «{estado}» el total declarado es {totales}"
    assert [i.id for i in items] == _orden_esperado(esperado, de_ese_estado)
    assert {i.consent_status for i in items} <= {estado}
    for item in items:
        quiere = esperado[item.id]
        assert (item.total_sessions, item.last_session_at) == (quiere["conversaciones"], quiere["ultima"])


async def test_una_pagina_mas_alla_del_final_viene_vacia_y_con_el_total(fabrica, escenario):
    for consent_status in (None, "ok"):
        async with fabrica() as db:
            items, total = await AdminUsersService(db).list_users(
                q=escenario.etiqueta, consent_status=consent_status, page=50, page_size=100
            )
        assert items == []
        esperado = [q for q in escenario.esperado.values() if consent_status is None or q["estado"] == consent_status]
        assert total == len(esperado)
