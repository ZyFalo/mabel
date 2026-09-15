"""Batería de protección de cuentas de personal — `_STAFF_ROLES`.

Qué protege. `admin` y `clinical_reviewer` son personal de la UMB, no
participantes del estudio. El ciclo de vida del panel (deshabilitar,
eliminar, etiquetar con cohorte) está pensado para estudiantes, y aplicarlo
a una cuenta de personal tiene dos consecuencias distintas y ambas malas:

- Deshabilitar o eliminar al revisor clínico deja a bienestar sin acceso a
  la cola de crisis — y el borrado es duro, con CASCADE (D-14).
- Etiquetar a un miembro del personal con una cohorte lo mete en las
  agregaciones de la tesis como si fuera un participante.

Hasta la fase 3 la comprobación estaba escrita a mano en cinco sitios y solo
cubría `admin`; al nacer `clinical_reviewer` quedó una cuenta de bienestar
expuesta. Hoy es `_STAFF_ROLES` y estas pruebas la sujetan en los cuatro
caminos que la usan más el que NO la usa.

Sin base de datos: `FakeAsyncSession` (ver `tests/support.py`) sustituye a
`AsyncSession` y además registra el rastro, así que no se afirma solo que
salte la excepción sino que la cuenta quedó intacta y que no se escribió
ninguna fila de auditoría.
"""

from __future__ import annotations

import re
import uuid
from datetime import UTC, datetime

import pytest
from fastapi import HTTPException

from app.models.user import User
from app.routers.admin.users_router import delete_admin_user, disable_admin_user
from app.schemas.admin import DisableUserRequest
from app.services.admin.users_service import _STAFF_ROLES, AdminUsersService
from tests.support import FakeAsyncSession, make_user

ROLES_DE_PERSONAL = ["admin", "clinical_reviewer"]
ID_DEL_ADMIN_QUE_ACTUA = uuid.uuid4()
MOTIVO = "incumplimiento reiterado de las normas de uso"


def _servicio(usuarios: list[User]) -> tuple[AdminUsersService, FakeAsyncSession]:
    db = FakeAsyncSession(usuarios)
    return AdminUsersService(db), db


class _PeticionSinCliente:
    """Doble mínimo de `Request`: el router solo le pide `.client`."""

    client = None


# ---------------------------------------------------------------------------
# 1. La lista de roles protegidos no puede quedarse corta
# ---------------------------------------------------------------------------


class TestListaDeRolesProtegidos:
    def test_contiene_los_dos_oficios_de_personal(self):
        assert _STAFF_ROLES == frozenset({"admin", "clinical_reviewer"})

    def test_todo_rol_que_no_sea_estudiante_esta_protegido(self):
        """Guarda contra la repetición exacta del fallo de la fase 3: se
        añadió `clinical_reviewer` a la tabla y `_STAFF_ROLES` se quedó con
        `admin`. Aquí la fuente es el CHECK de la propia tabla, así que un
        rol nuevo rompe esta prueba el día que se declare.
        """
        check = next(
            c for c in User.__table__.constraints if getattr(c, "name", None) == "chk_users_role"
        )
        roles_en_bd = set(re.findall(r"'([a-z_]+)'", str(check.sqltext)))

        assert roles_en_bd == {"student"} | set(_STAFF_ROLES)

    def test_el_estudiante_no_esta_protegido(self):
        """Obvio, pero es la premisa de toda la batería: si `student` entrara
        en la lista, el panel no podría gestionar a nadie."""
        assert "student" not in _STAFF_ROLES


# ---------------------------------------------------------------------------
# 2. Deshabilitar
# ---------------------------------------------------------------------------


class TestDeshabilitar:
    @pytest.mark.parametrize("rol", ROLES_DE_PERSONAL)
    async def test_una_cuenta_de_personal_no_se_deshabilita(self, rol):
        personal = make_user(role=rol)
        servicio, db = _servicio([personal])

        with pytest.raises(ValueError, match="CANNOT_DISABLE_ADMIN"):
            await servicio.disable_user(personal.id, MOTIVO, ID_DEL_ADMIN_QUE_ACTUA)

        assert personal.disabled_at is None
        assert personal.disabled_reason is None
        assert db.commit_count == 0
        assert db.audit_rows == [], "no debe quedar rastro de una acción que no ocurrió"

    async def test_el_codigo_de_error_conserva_el_nombre_historico(self):
        """`CANNOT_DISABLE_ADMIN` cubre hoy también al revisor clínico. El
        nombre se mantiene porque lo lee el panel y está documentado en
        `docs/API_REFERENCE.md`; lo que cambia es el texto para la persona.
        """
        revisor = make_user(role="clinical_reviewer")
        servicio, _ = _servicio([revisor])

        with pytest.raises(ValueError) as excinfo:
            await servicio.disable_user(revisor.id, MOTIVO, ID_DEL_ADMIN_QUE_ACTUA)

        assert str(excinfo.value) == "CANNOT_DISABLE_ADMIN"

    async def test_un_estudiante_si_se_deshabilita(self):
        """Contraprueba: sin ella, una guarda que rechazara a todo el mundo
        pasaría igual de verde."""
        estudiante = make_user(role="student")
        servicio, db = _servicio([estudiante])

        await servicio.disable_user(estudiante.id, MOTIVO, ID_DEL_ADMIN_QUE_ACTUA)

        assert estudiante.disabled_at is not None
        assert estudiante.disabled_reason == MOTIVO
        assert db.commit_count == 1
        assert db.audit_actions == ["disable_user"]

    async def test_el_motivo_queda_en_la_bitacora(self):
        estudiante = make_user(role="student")
        servicio, db = _servicio([estudiante])

        await servicio.disable_user(estudiante.id, MOTIVO, ID_DEL_ADMIN_QUE_ACTUA, ip="10.0.0.9")

        fila = db.audit_rows[0]
        assert fila.detail == {"reason": MOTIVO}
        assert fila.target_id == estudiante.id
        assert fila.actor_id == ID_DEL_ADMIN_QUE_ACTUA
        assert fila.ip_address == "10.0.0.9"

    @pytest.mark.parametrize("rol", ROLES_DE_PERSONAL)
    async def test_el_router_responde_403_y_no_habla_de_administradores(self, rol):
        """El texto dice «cuenta de personal»: decir «administrador» al
        intentar deshabilitar a bienestar haría pensar que el sistema se
        equivocó de cuenta."""
        personal = make_user(role=rol)

        with pytest.raises(HTTPException) as excinfo:
            await disable_admin_user(
                user_id=personal.id,
                body=DisableUserRequest(reason=MOTIVO),
                request=_PeticionSinCliente(),
                current_user=make_user(role="admin"),
                db=FakeAsyncSession([personal]),
            )

        assert excinfo.value.status_code == 403
        assert excinfo.value.detail == "No se puede deshabilitar una cuenta de personal"


# ---------------------------------------------------------------------------
# 3. Eliminar
# ---------------------------------------------------------------------------


class TestEliminar:
    @pytest.mark.parametrize("rol", ROLES_DE_PERSONAL)
    async def test_una_cuenta_de_personal_no_se_elimina(self, rol):
        personal = make_user(role=rol)
        servicio, db = _servicio([personal])

        with pytest.raises(ValueError, match="CANNOT_DELETE_ADMIN"):
            await servicio.delete_user(personal.id, ID_DEL_ADMIN_QUE_ACTUA)

        assert db.deleted == []
        assert db.commit_count == 0
        assert db.audit_rows == []

    @pytest.mark.parametrize("rol", ROLES_DE_PERSONAL)
    async def test_tampoco_si_alguien_logro_deshabilitarla_antes(self, rol):
        """El orden de las guardas importa: la de personal va ANTES que la de
        «tiene que estar deshabilitado». Si fuera al revés, una cuenta de
        personal deshabilitada por cualquier vía (una edición en BD, una
        migración) sería eliminable."""
        personal = make_user(role=rol, disabled_at=datetime.now(UTC), disabled_reason="lo que sea")
        servicio, db = _servicio([personal])

        with pytest.raises(ValueError, match="CANNOT_DELETE_ADMIN"):
            await servicio.delete_user(personal.id, ID_DEL_ADMIN_QUE_ACTUA)

        assert db.deleted == []

    async def test_un_estudiante_activo_no_se_elimina_de_un_clic(self):
        """Dos pasos obligatorios: deshabilitar y luego eliminar."""
        estudiante = make_user(role="student")
        servicio, db = _servicio([estudiante])

        with pytest.raises(ValueError, match="USER_NOT_DISABLED"):
            await servicio.delete_user(estudiante.id, ID_DEL_ADMIN_QUE_ACTUA)

        assert db.deleted == []

    async def test_un_estudiante_deshabilitado_si_se_elimina_y_deja_rastro(self):
        estudiante = make_user(
            role="student",
            email="laura.gomez@academia.umb.edu.co",
            disabled_at=datetime.now(UTC),
            disabled_reason="solicitud de la propia estudiante",
        )
        servicio, db = _servicio([estudiante])

        await servicio.delete_user(estudiante.id, ID_DEL_ADMIN_QUE_ACTUA)

        assert db.deleted_ids == [estudiante.id]
        assert db.audit_actions == ["delete_user"]
        # El rastro guarda el correo ENMASCARADO (D-04): la bitácora
        # sobrevive a la cuenta y no puede convertirse en un archivo de
        # correos de gente que pidió que la borraran.
        assert db.audit_rows[0].detail["email_masked"] == "l***@academia.umb.edu.co"
        assert "laura.gomez" not in str(db.audit_rows[0].detail)

    async def test_el_router_responde_403_al_eliminar_personal(self):
        revisor = make_user(role="clinical_reviewer")

        with pytest.raises(HTTPException) as excinfo:
            await delete_admin_user(
                user_id=revisor.id,
                request=_PeticionSinCliente(),
                current_user=make_user(role="admin"),
                db=FakeAsyncSession([revisor]),
            )

        assert excinfo.value.status_code == 403
        assert excinfo.value.detail == "No se puede eliminar una cuenta de personal"


# ---------------------------------------------------------------------------
# 4. Acciones masivas: el camino por el que una cuenta se cuela sin mirarla
# ---------------------------------------------------------------------------


class TestAccionesMasivas:
    @pytest.mark.parametrize("accion", ["disable", "enable", "delete"])
    async def test_el_personal_se_salta_en_las_tres_acciones(self, accion):
        estudiante = make_user(role="student", disabled_at=datetime.now(UTC), disabled_reason="x")
        admin = make_user(role="admin")
        revisor = make_user(role="clinical_reviewer")
        servicio, db = _servicio([estudiante, admin, revisor])

        resultado = await servicio.bulk_action(
            user_ids=[estudiante.id, admin.id, revisor.id],
            action=accion,
            reason=MOTIVO,
            admin_id=ID_DEL_ADMIN_QUE_ACTUA,
        )

        assert set(resultado["skipped_admin"]) == {admin.id, revisor.id}
        assert admin.disabled_at is None
        assert revisor.disabled_at is None
        assert admin not in db.deleted
        assert revisor not in db.deleted

    async def test_el_personal_deshabilitado_se_reporta_como_personal_no_como_pendiente(self):
        """Si la guarda de personal fuera después de la de «hay que
        deshabilitar primero», una cuenta de personal deshabilitada
        aparecería en `skipped_must_disable_first` y el panel invitaría a
        deshabilitarla para poder borrarla."""
        admin = make_user(role="admin", disabled_at=datetime.now(UTC), disabled_reason="x")
        servicio, db = _servicio([admin])

        resultado = await servicio.bulk_action(
            user_ids=[admin.id],
            action="delete",
            reason=None,
            admin_id=ID_DEL_ADMIN_QUE_ACTUA,
        )

        assert resultado["skipped_admin"] == [admin.id]
        assert resultado["skipped_must_disable_first"] == []
        assert resultado["applied"] == 0
        assert db.deleted == []

    async def test_los_estudiantes_del_mismo_lote_si_se_aplican(self):
        """La guarda salta al personal sin abortar el lote entero."""
        a = make_user(role="student")
        b = make_user(role="student")
        admin = make_user(role="admin")
        servicio, db = _servicio([a, b, admin])

        resultado = await servicio.bulk_action(
            user_ids=[a.id, admin.id, b.id],
            action="disable",
            reason=MOTIVO,
            admin_id=ID_DEL_ADMIN_QUE_ACTUA,
        )

        assert resultado["applied"] == 2
        assert a.disabled_at is not None and b.disabled_at is not None
        assert db.audit_actions == ["disable_user", "disable_user"]

    async def test_un_id_inexistente_no_se_confunde_con_personal(self):
        fantasma = uuid.uuid4()
        admin = make_user(role="admin")
        servicio, _ = _servicio([admin])

        resultado = await servicio.bulk_action(
            user_ids=[fantasma, admin.id],
            action="enable",
            reason=None,
            admin_id=ID_DEL_ADMIN_QUE_ACTUA,
        )

        assert resultado["not_found"] == [fantasma]
        assert resultado["skipped_admin"] == [admin.id]


# ---------------------------------------------------------------------------
# 5. Cohorte: aquí la protección está en un camino y falta en el otro
# ---------------------------------------------------------------------------


class TestCohorte:
    async def test_la_asignacion_masiva_salta_al_personal(self):
        estudiante = make_user(role="student")
        admin = make_user(role="admin")
        revisor = make_user(role="clinical_reviewer")
        servicio, _ = _servicio([estudiante, admin, revisor])

        resultado = await servicio.set_cohort_bulk(
            user_ids=[estudiante.id, admin.id, revisor.id],
            cohort="experimental",
            admin_id=ID_DEL_ADMIN_QUE_ACTUA,
        )

        assert set(resultado["skipped_admin"]) == {admin.id, revisor.id}
        assert resultado["updated"] == 1
        assert estudiante.cohort == "experimental"
        assert admin.cohort is None
        assert revisor.cohort is None

    @pytest.mark.parametrize("rol", ROLES_DE_PERSONAL)
    async def test_la_asignacion_individual_tampoco_alcanza_al_personal(self, rol):
        """La regla vale igual de una en una que en lote.

        Hasta el 2026-09-15 no era así: `set_cohort_bulk` comprobaba
        `_STAFF_ROLES` y devolvía la cuenta en `skipped_admin`, mientras que
        `set_cohort` respondía 200 y la etiquetaba como participante. La
        misma regla se aplicaba al hacerlo en lote y se saltaba al hacerlo
        individualmente — que es justo el camino que usa la interfaz.

        Por qué importaba aunque no contaminara la tesis:
        `get_research_eligible_user_ids` filtra además por `role ==
        'student'`, así que la cuenta nunca entraba en las agregaciones del
        estudio. Pero `dashboard_kpis(cohort=…)` cuenta por `User.cohort`
        sin mirar el rol, así que un miembro del personal etiquetado inflaba
        el total de esa cohorte en el panel.

        Lo encontró la prueba, no una revisión: al escribir la batería de
        protección de cuentas de personal quedó a la vista que las dos vías
        no coincidían.
        """
        personal = make_user(role=rol)
        servicio, db = _servicio([personal])

        with pytest.raises(ValueError, match="CANNOT_SET_COHORT_ON_STAFF"):
            await servicio.set_cohort(personal.id, "experimental", ID_DEL_ADMIN_QUE_ACTUA)

        # No basta con que lance: la cuenta debe quedar intacta y no puede
        # haberse escrito nada, ni el cambio ni su fila de auditoría.
        assert personal.cohort is None
        assert db.commit_count == 0
        assert db.audit_rows == [], "no debe quedar rastro de una acción que no ocurrió"

    async def test_la_asignacion_individual_a_un_estudiante_funciona_y_se_audita(self):
        estudiante = make_user(role="student", cohort="control")
        servicio, db = _servicio([estudiante])

        await servicio.set_cohort(estudiante.id, "experimental", ID_DEL_ADMIN_QUE_ACTUA)

        assert estudiante.cohort == "experimental"
        assert db.audit_rows[0].detail == {"old": "control", "new": "experimental"}


# ---------------------------------------------------------------------------
# 6. Cambio de rol: el privilegio que reparte el acceso a identidades
# ---------------------------------------------------------------------------


class TestCambioDeRol:
    async def test_una_cuenta_de_administrador_no_se_toca(self):
        """Degradar al último admin dejaría el panel sin dueño."""
        otro_admin = make_user(role="admin")
        servicio, db = _servicio([otro_admin])

        with pytest.raises(ValueError, match="CANNOT_CHANGE_ADMIN_ROLE"):
            await servicio.change_user_role(
                otro_admin.id, "student", MOTIVO, ID_DEL_ADMIN_QUE_ACTUA
            )

        assert otro_admin.role == "admin"
        assert db.commit_count == 0

    async def test_nadie_se_concede_el_rol_a_si_mismo(self):
        """La guarda de auto-concesión va ANTES que la de administrador. Si
        fuera al revés, un admin intentando dárselo a sí mismo recibiría el
        mensaje de «cuenta de administrador» y la regla que impide
        auto-concederse acceso clínico sería inalcanzable."""
        yo_mismo = make_user(role="admin")
        servicio, _ = _servicio([yo_mismo])

        with pytest.raises(ValueError, match="CANNOT_CHANGE_OWN_ROLE"):
            await servicio.change_user_role(
                yo_mismo.id, "clinical_reviewer", MOTIVO, admin_id=yo_mismo.id
            )

    async def test_una_cuenta_deshabilitada_no_se_promueve(self):
        estudiante = make_user(
            role="student", disabled_at=datetime.now(UTC), disabled_reason="pendiente de revisión"
        )
        servicio, _ = _servicio([estudiante])

        with pytest.raises(ValueError, match="USER_DISABLED"):
            await servicio.change_user_role(
                estudiante.id, "clinical_reviewer", MOTIVO, ID_DEL_ADMIN_QUE_ACTUA
            )

        assert estudiante.role == "student"

    async def test_repetir_la_concesion_no_ensucia_la_bitacora(self):
        revisor = make_user(role="clinical_reviewer")
        servicio, db = _servicio([revisor])

        with pytest.raises(ValueError, match="ROLE_UNCHANGED"):
            await servicio.change_user_role(
                revisor.id, "clinical_reviewer", MOTIVO, ID_DEL_ADMIN_QUE_ACTUA
            )

        assert db.audit_rows == []

    async def test_conceder_y_retirar_quedan_como_acciones_distintas(self):
        """En la bitácora hay que poder preguntar «quién recibió acceso a
        identidades» filtrando por acción, sin leer el `details` de cada
        fila."""
        estudiante = make_user(role="student")
        servicio, db = _servicio([estudiante])

        await servicio.change_user_role(
            estudiante.id, "clinical_reviewer", MOTIVO, ID_DEL_ADMIN_QUE_ACTUA
        )
        assert db.audit_actions == ["grant_clinical_reviewer"]
        assert estudiante.role == "clinical_reviewer"

        servicio2, db2 = _servicio([estudiante])
        await servicio2.change_user_role(estudiante.id, "student", MOTIVO, ID_DEL_ADMIN_QUE_ACTUA)
        assert db2.audit_actions == ["revoke_clinical_reviewer"]
        assert estudiante.role == "student"
