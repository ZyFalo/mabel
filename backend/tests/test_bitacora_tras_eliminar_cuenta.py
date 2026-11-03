"""Eliminar la cuenta borra también los datos personales de la bitácora.

La interfaz promete «se borran tu cuenta y tus datos personales». Hasta el
2026-09-17 no era cierto. `audit_logs.actor_id` es ON DELETE SET NULL, así
que las filas sobreviven al borrado de la cuenta — y sobrevivían con el
correo del estudiante en texto plano dentro de `details`, escrito por el
propio `delete_account` justo antes de borrar. Con él quedaban el nombre
anterior y el nuevo de cada rectificación, y la IP de cada acción.
`docs/DATA_RETENTION_POLICY.md` llamaba a ese correo «identificador
anónimo», que es precisamente lo que un correo institucional no es.

Lo que se fija aquí: la bitácora conserva **qué pasó y cuándo**, y deja de
conservar **quién**.

Sin base de datos, como el resto de la suite. `FakeAsyncSession` sirve las
filas de `audit_logs` y EVALÚA el WHERE real de la limpieza contra cada una
(`tests/support.py::cumple_el_where`). Se filtra en vez de devolver todas las
filas a propósito: sin filtrar, una limpieza que arrasara la bitácora de
otras personas pasaría estos tests en verde.

Desde el 2026-09-22 la limpieza vive en `audit_service.anonimizar_bitacora`
y la usan los dos caminos de borrado: el de la persona (`AccountService`) y
el del panel (`AdminUsersService`). Las dos clases del final lo prueban.
"""

from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy.dialects import postgresql

from app.models.audit_log import AuditLog
from app.services.account_service import AccountService
from app.services.admin.users_service import AdminUsersService, mask_email
from tests.support import FakeAsyncSession, _entidad, make_user

CUANDO = datetime(2026, 9, 1, 12, 30, tzinfo=UTC)


def fila_de_bitacora(
    action: str,
    *,
    actor_id: uuid.UUID | None = None,
    detail: dict | None = None,
    ip: str | None = "190.0.0.7",
    cuando: datetime = CUANDO,
) -> AuditLog:
    """Construye un `AuditLog` real (el modelo ORM) sin base de datos.

    Igual que `support.make_user`: se usa el modelo de verdad para que
    renombrar `audit_logs.detail` o `ip_address` rompa estos tests.
    """
    return AuditLog(
        id=uuid.uuid4(),
        actor_id=actor_id,
        actor_role="student",
        action=action,
        target_type="user",
        target_id=actor_id,
        detail=detail,
        ip_address=ip,
        created_at=cuando,
    )


class RepoDeUsuarios:
    """Doble de `UserRepository` con el `ON DELETE SET NULL` de verdad.

    `delete` no solo quita al usuario: pone a NULL el `actor_id` de sus
    filas de bitácora, que es lo que hace el FK en Postgres. Sin esa
    emulación el doble mentiría sobre el orden — una limpieza escrita
    DESPUÉS del DELETE pasaría el test aquí y en producción no encontraría
    ni una sola fila que limpiar.

    Y NO confirma, como el repositorio de verdad desde el 2026-11-03 (A-4 de
    `capas-y-transacciones`). Hasta entonces este doble confirmaba igual que
    `UserRepository.delete`, así que una prueba de atomicidad seguía en verde
    aunque nadie confirmara en el servicio. Anota cuántos commits había al
    borrar, para poder afirmar que el del servicio llega después.
    """

    def __init__(self, db: FakeAsyncSession, usuarios) -> None:
        self.db = db
        self._por_id = {u.id: u for u in usuarios}
        self.commits_al_borrar: int | None = None

    async def get_by_id(self, user_id):
        return self._por_id.get(user_id)

    async def delete(self, user_id) -> bool:
        usuario = self._por_id.pop(user_id, None)
        if usuario is None:
            return False
        await self.db.delete(usuario)  # emula el SET NULL de `actor_id`
        self.commits_al_borrar = self.db.commit_count
        return True


def montar(usuario, bitacora) -> tuple[AccountService, FakeAsyncSession]:
    db = FakeAsyncSession([usuario], bitacora)
    return AccountService(RepoDeUsuarios(db, [usuario]), db), db


def rastro(filas) -> str:
    """Todo lo que las filas siguen diciendo, como un solo texto.

    Permite preguntar «¿queda algún correo o algún nombre aquí dentro?» sin
    enumerar claves, que es justo la pregunta que importa: un dato personal
    en una clave que nadie previó sigue siendo un dato personal.
    """
    # `ensure_ascii=False`: con el valor por defecto, la «é» de «Pérez» sale
    # escrita como una secuencia de escape, y la pregunta «¿queda "Ana Pérez"?»
    # no podía fallar nunca (visto el 2026-10-17 en
    # `test_notas_al_eliminar_la_cuenta.py`).
    return json.dumps([{"d": f.detail, "ip": f.ip_address} for f in filas], default=str, ensure_ascii=False)


@pytest.fixture
def estudiante():
    return make_user(email="ana.perez@academia.umb.edu.co", display_name="Ana Pérez")


class TestLaBitacoraDejaDeDecirQuien:
    async def test_la_fila_del_borrado_no_lleva_el_correo(self, estudiante):
        servicio, db = montar(estudiante, [])

        await servicio.delete_account(estudiante.id, "ELIMINAR")

        filas = db.audit_rows
        assert len(filas) == 1
        assert filas[0].action == "user_delete"
        assert filas[0].detail is None, "el correo volvió a la fila de borrado"
        assert filas[0].ip_address is None

    async def test_no_queda_ni_un_correo_ni_un_nombre_en_toda_la_bitacora(self, estudiante):
        previas = [
            fila_de_bitacora("user_register", actor_id=estudiante.id, detail={"email": estudiante.email}),
            fila_de_bitacora(
                "profile_updated",
                actor_id=estudiante.id,
                detail={"field": "display_name", "from": "Ana Pérez", "to": "Ana P."},
            ),
            fila_de_bitacora("user_login", actor_id=estudiante.id, detail={"role": "student"}),
        ]
        servicio, db = montar(estudiante, previas)

        await servicio.delete_account(estudiante.id, "ELIMINAR")

        texto = rastro(previas + db.audit_rows)
        assert estudiante.email not in texto
        assert "Ana Pérez" not in texto
        assert "Ana P." not in texto

    async def test_las_filas_siguen_existiendo_con_su_accion_y_su_fecha(self, estudiante):
        previas = [
            fila_de_bitacora("user_register", actor_id=estudiante.id, detail={"email": estudiante.email}),
            fila_de_bitacora("consent_granted", actor_id=estudiante.id, detail={"scope": "solo_uso"}),
        ]
        servicio, _ = montar(estudiante, previas)

        await servicio.delete_account(estudiante.id, "ELIMINAR")

        # Lo que se borra es quién, no qué ni cuándo: sin esto la bitácora
        # dejaría de sostener la trazabilidad (Ley 1581 art. 25).
        assert [f.action for f in previas] == ["user_register", "consent_granted"]
        assert all(f.created_at == CUANDO for f in previas)
        assert all(f.target_type == "user" for f in previas)
        # Lo que no es personal se queda.
        assert previas[1].detail == {"scope": "solo_uso"}

    async def test_de_una_rectificacion_queda_que_hubo_una_pero_no_los_nombres(self, estudiante):
        rectificacion = fila_de_bitacora(
            "profile_updated",
            actor_id=estudiante.id,
            detail={"field": "display_name", "from": "Ana Pérez", "to": "Ana P."},
        )
        servicio, _ = montar(estudiante, [rectificacion])

        await servicio.delete_account(estudiante.id, "ELIMINAR")

        assert rectificacion.detail == {"field": "display_name"}

    async def test_la_ip_desaparece_de_todas_las_filas(self, estudiante):
        previas = [
            fila_de_bitacora("user_login", actor_id=estudiante.id, detail={"role": "student"}),
            fila_de_bitacora("session_rated", actor_id=estudiante.id, detail={"rating": 4}),
        ]
        servicio, _ = montar(estudiante, previas)

        await servicio.delete_account(estudiante.id, "ELIMINAR")

        assert [f.ip_address for f in previas] == [None, None]

    async def test_el_login_fallido_nuevo_tambien_se_limpia(self, estudiante):
        """Desde el 2026-09-22 el login fallido ya no guarda el correo en claro.

        Guarda el correo enmascarado y la cuenta intentada como destino, y el
        script de enmascarado dejó así los antiguos. Sin el criterio del
        destino, la IP de esos intentos sobreviviría al borrado: es la única
        forma de encontrarlos, porque se escriben sin actor. La prueba que fijaba
        el criterio del correo en claro se retiró con él el 2026-10-17
        (`TestSoloPorLaCuenta`).
        """
        fallido = fila_de_bitacora(
            "user_login_failed", actor_id=None, detail={"email_masked": "a***@academia.umb.edu.co"}
        )
        fallido.target_id = estudiante.id
        servicio, _ = montar(estudiante, [fallido])

        await servicio.delete_account(estudiante.id, "ELIMINAR")

        assert fallido.ip_address is None, "la IP del intento sobrevivió al borrado"
        assert fallido.detail is None
        assert fallido.action == "user_login_failed"

    @pytest.mark.parametrize("claves", [("anterior", "nuevo"), ("anterior_masked", "nuevo_masked")])
    async def test_las_correcciones_de_dominio_pierden_los_correos(self, estudiante, claves):
        """Las dos del 2026-09-19 (D-24) se insertaron a mano con la persona como actor.

        Llevan los correos en claro hasta que corre el script de enmascarado, y
        enmascarados después. En los dos casos son suyos y se van con la cuenta.
        """
        anterior, nuevo = claves
        correccion = fila_de_bitacora(
            "profile_updated",
            actor_id=estudiante.id,
            detail={
                "campo": "email",
                anterior: "ana.perez@umb.edu.co",
                nuevo: estudiante.email,
                "motivo": "Correccion al dominio institucional de estudiantes (D-24)",
                "via": "SQL directo sobre la base, fuera de la aplicacion",
            },
        )
        servicio, _ = montar(estudiante, [correccion])

        await servicio.delete_account(estudiante.id, "ELIMINAR")

        assert set(correccion.detail) == {"campo", "motivo", "via"}


class TestLoQueNoSeDebeTocar:
    async def test_las_acciones_del_administrador_sobre_la_cuenta_conservan_su_ip(self, estudiante):
        # También tienen la cuenta como destino, pero la IP es la del
        # administrador, no la de quien se va.
        admin = uuid.uuid4()
        vista = fila_de_bitacora("view_user", actor_id=admin, detail=None, ip="10.0.0.1")
        vista.target_id = estudiante.id
        servicio, _ = montar(estudiante, [vista])

        await servicio.delete_account(estudiante.id, "ELIMINAR")

        assert vista.ip_address == "10.0.0.1"
        assert vista.actor_id == admin

    async def test_la_bitacora_de_otra_persona_queda_intacta(self, estudiante):
        otra = make_user(email="luis.gomez@academia.umb.edu.co", display_name="Luis Gómez")
        suya = fila_de_bitacora("user_register", actor_id=otra.id, detail={"email": otra.email})
        servicio, _ = montar(estudiante, [suya])

        await servicio.delete_account(estudiante.id, "ELIMINAR")

        assert suya.detail == {"email": otra.email}
        assert suya.ip_address == "190.0.0.7"
        assert suya.actor_id == otra.id

    async def test_una_confirmacion_invalida_no_escribe_ni_borra_nada(self, estudiante):
        previa = fila_de_bitacora("user_register", actor_id=estudiante.id, detail={"email": estudiante.email})
        servicio, db = montar(estudiante, [previa])

        with pytest.raises(ValueError, match="INVALID_CONFIRMATION"):
            await servicio.delete_account(estudiante.id, "borrar")

        assert previa.detail == {"email": estudiante.email}
        assert db.audit_rows == []
        assert db.commit_count == 0

    async def test_usuario_inexistente(self):
        db = FakeAsyncSession([], [])
        servicio = AccountService(RepoDeUsuarios(db, []), db)

        with pytest.raises(ValueError, match="USER_NOT_FOUND"):
            await servicio.delete_account(uuid.uuid4(), "ELIMINAR")

        assert db.commit_count == 0


class TestAtomicidad:
    async def test_el_borrado_y_la_limpieza_viajan_en_la_misma_transaccion(self, estudiante):
        """Un solo commit, el del servicio, después del DELETE.

        No puede quedar una cuenta borrada con la bitácora a medio limpiar,
        ni una bitácora limpia con la cuenta todavía viva. Desde el 2026-11-03
        confirma `AccountService.delete_account`, no el repositorio (A-4).
        """
        previa = fila_de_bitacora("user_register", actor_id=estudiante.id, detail={"email": estudiante.email})
        servicio, db = montar(estudiante, [previa])

        await servicio.delete_account(estudiante.id, "ELIMINAR")

        assert db.commit_count == 1, f"el borrado de la cuenta se confirmó {db.commit_count} veces"
        assert servicio.user_repo.commits_al_borrar == 0, "se confirmó algo antes del DELETE"
        assert db.deleted_ids == [estudiante.id]

    async def test_la_limpieza_ocurre_antes_del_delete(self, estudiante):
        """Si se hiciera después, no encontraría nada que limpiar.

        El doble de repositorio emula el `ON DELETE SET NULL` del FK: en
        cuanto la cuenta se borra, `actor_id` queda a NULL. Una limpieza
        escrita después del DELETE dejaría esta fila con su correo intacto.
        """
        previa = fila_de_bitacora("user_register", actor_id=estudiante.id, detail={"email": estudiante.email})
        servicio, _ = montar(estudiante, [previa])

        await servicio.delete_account(estudiante.id, "ELIMINAR")

        assert previa.actor_id is None, "el doble no llegó a emular el SET NULL"
        assert previa.detail is None, "la limpieza corrió después del DELETE y no vio la fila"


class TestBorradoDesdeElPanel:
    """Borrar desde el panel limpia lo mismo que borrar la propia cuenta.

    Hasta el 2026-09-22 no lo hacía: `AdminUsersService.delete_user` y el
    borrado masivo escribían su `delete_user` y borraban la cuenta, y la IP,
    los nombres y el correo de quien se iba se quedaban en la bitácora. El PO
    decidió ese día que los dos caminos limpien igual.
    """

    ADMIN = uuid.uuid4()

    @staticmethod
    def previas(estudiante) -> list[AuditLog]:
        fallido = fila_de_bitacora(
            "user_login_failed", actor_id=None, detail={"email_masked": "a***@academia.umb.edu.co"}
        )
        fallido.target_id = estudiante.id
        return [
            fila_de_bitacora(
                "user_register", actor_id=estudiante.id, detail={"email_masked": "a***@academia.umb.edu.co"}
            ),
            fila_de_bitacora(
                "profile_updated",
                actor_id=estudiante.id,
                detail={"field": "display_name", "from": "Ana Pérez", "to": "Ana P."},
            ),
            fallido,
        ]

    @staticmethod
    def deshabilitada(estudiante):
        # El panel solo borra cuentas ya deshabilitadas (dos pasos).
        estudiante.disabled_at = CUANDO
        estudiante.disabled_reason = "Fin del estudio"
        return estudiante

    async def test_el_borrado_individual_limpia_la_bitacora_del_estudiante(self, estudiante):
        previas = self.previas(estudiante)
        db = FakeAsyncSession([self.deshabilitada(estudiante)], previas)

        await AdminUsersService(db).delete_user(estudiante.id, self.ADMIN, ip="10.0.0.1")

        texto = rastro(previas)
        assert "a***@" not in texto, "el correo enmascarado sobrevivió al borrado desde el panel"
        assert "Ana P" not in texto
        assert all(f.ip_address is None for f in previas), "la IP del estudiante sobrevivió al borrado desde el panel"
        assert [f.action for f in previas] == ["user_register", "profile_updated", "user_login_failed"]

    async def test_el_rastro_del_administrador_se_conserva(self, estudiante):
        # La fila `delete_user` es el rastro deliberado de que un
        # administrador borró una cuenta: su `email_masked` y su IP se quedan.
        db = FakeAsyncSession([self.deshabilitada(estudiante)], self.previas(estudiante))

        await AdminUsersService(db).delete_user(estudiante.id, self.ADMIN, ip="10.0.0.1")

        (borrado,) = [f for f in db.audit_rows if f.action == "delete_user"]
        assert borrado.detail["email_masked"] == mask_email(estudiante.email)
        assert borrado.ip_address == "10.0.0.1"
        assert borrado.actor_id == self.ADMIN

    async def test_el_borrado_masivo_limpia_igual(self, estudiante):
        previas = self.previas(estudiante)
        db = FakeAsyncSession([self.deshabilitada(estudiante)], previas)

        await AdminUsersService(db).bulk_action([estudiante.id], "delete", None, self.ADMIN, ip="10.0.0.1")

        assert "a***@" not in rastro(previas)
        assert all(f.ip_address is None for f in previas)

    async def test_la_limpieza_va_antes_del_delete(self, estudiante):
        # El doble emula el SET NULL: si la limpieza fuera después del
        # DELETE, `actor_id` ya sería NULL y el registro quedaría intacto.
        previas = self.previas(estudiante)
        db = FakeAsyncSession([self.deshabilitada(estudiante)], previas)

        await AdminUsersService(db).delete_user(estudiante.id, self.ADMIN)

        assert previas[0].actor_id is None, "el doble no llegó a emular el SET NULL"
        assert previas[0].detail is None, "la limpieza corrió después del DELETE y no vio la fila"


async def _borrar(camino: str, estudiante) -> FakeAsyncSession:
    """Borra la cuenta por uno de los tres caminos y devuelve la sesión doble."""
    if camino == "propia":
        servicio, db = montar(estudiante, [])
        await servicio.delete_account(estudiante.id, "ELIMINAR")
        return db
    db = FakeAsyncSession([TestBorradoDesdeElPanel.deshabilitada(estudiante)], [])
    if camino == "panel":
        await AdminUsersService(db).delete_user(estudiante.id, TestBorradoDesdeElPanel.ADMIN)
    else:
        await AdminUsersService(db).bulk_action([estudiante.id], "delete", None, TestBorradoDesdeElPanel.ADMIN)
    return db


class TestSoloPorLaCuenta:
    """La limpieza encuentra las filas por la cuenta, nunca por su correo (2026-10-17).

    Hasta esa fecha tenía un tercer criterio, transitorio: el correo en claro
    dentro de `detail`, para los `user_login_failed` antiguos, que se escribían
    sin actor y con lo tecleado. Desde R-1 (2026-09-22) nada se escribe así, y
    `enmascarar_correos_de_la_bitacora.sql` enmascaró las filas viejas y les
    dio la cuenta intentada como destino. El 2026-10-17 una lectura de
    producción dio 0 filas con `detail ? 'email'`, y lo mismo las bases
    locales: el criterio ya no encontraba nada y se retiró, con el parámetro
    `email`. Si se restaura una copia anterior al 2026-09-23, cuando se
    enmascararon en producción, el runbook manda correr ese script antes de
    reabrir el servicio (`docs/DEPLOY_RUNBOOK.md` §7.2.bis).
    """

    @pytest.mark.parametrize("camino", ["propia", "panel", "masivo"])
    async def test_la_limpieza_no_compara_correos(self, estudiante, camino):
        db = await _borrar(camino, estudiante)

        consultas = [s for s in db.statements if _entidad(s) is AuditLog]
        assert consultas, f"el camino «{camino}» ya no busca filas en la bitácora"
        for consulta in consultas:
            compilada = consulta.compile(dialect=postgresql.dialect())
            sql = str(compilada)
            assert "->>" not in sql, f"la limpieza vuelve a buscar dentro de `detail`:\n{sql}"
            assert estudiante.email not in compilada.params.values(), "la limpieza compara el correo de la cuenta"
            assert {"audit_logs.actor_id", "audit_logs.target_id", "audit_logs.action"} <= set(
                palabra.strip("(),") for palabra in sql.split()
            ), f"la limpieza dejó de buscar por el actor o por el destino de los inicios fallidos:\n{sql}"
