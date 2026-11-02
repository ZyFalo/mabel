"""Borrar la cuenta del estudiante retira el texto de sus notas de revisión clínica (SEG-09b).

Qué protege. Una nota de revisión clínica nombra a la persona: quien la
escribe la atiende. Vive en dos copias, `safety_events.payload.admin_notes` y
la fila `review_safety_event` de la bitácora, y hasta el 2026-10-17 borrar la
cuenta no tocaba ninguna: el evento se quedaba sin estudiante (`ON DELETE SET
NULL`) pero con su nota, entera. El PO decidió que las notas se retiren al
borrar la cuenta, por los dos caminos de borrado (decisión 18, 2026-10-13).

Las tres pruebas de cada camino —el de la persona y los dos del panel— miran
que ninguna copia conserve el texto y que el evento siga, con la fecha, el
estado, el rol y el autor de cada nota.

**Solo las de revisión clínica**, con la misma regla para las dos copias
(`test_las_dos_copias_de_una_nota_corren_la_misma_suerte`). Una nota que
escribió un administrador espera a su plazo de 180 días, y también las
anteriores a la migración 014, que son suyas: antes no existía otro rol. No es un descuido: el administrador lee el
texto de las suyas, y si desapareciera al borrar una cuenta, comparar dos
lecturas de la cola le diría de quién era el evento (`eventos-sueltos`,
decisiones 32 y 33). La última clase lo comprueba: retirar las notas no
cambia nada de lo que el administrador recibe, ni en la cola ni en la
bitácora. Y esa nota no puede nombrar a nadie: el administrador no ve la
identidad del estudiante (D-29).

Sin base de datos: `FakeAsyncSession` sirve los eventos y la bitácora
evaluando el WHERE real, y borrar la cuenta pone a NULL el `user_id` de sus
eventos, como la base. Una retirada escrita después del DELETE no encontraría
nada.
"""

from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime

import pytest

from app.core.config import settings
from app.core.notas_de_revision import MARCA_DE_RETIRADA
from app.models.audit_log import AuditLog
from app.models.safety_event import SafetyEvent
from app.services.account_service import AccountService
from app.services.admin.bitacora_para_el_administrador import fila_para_el_administrador
from app.services.admin.users_service import AdminUsersService
from app.services.notas_de_revision import retirar_notas_clinicas
from tests.support import FakeAsyncSession, make_user
from tests.test_bitacora_tras_eliminar_cuenta import RepoDeUsuarios
from tests.test_eventos_sin_llaves import (
    ADMIN,
    REVISOR,
    csv_de_la_cola,
    csv_de_seguridad,
    listar,
    marcar,
    metricas_con,
    montar_datos,
)

NOMBRE = "Ana Pérez"
CORREO = "ana.perez@academia.umb.edu.co"
NOTA_CLINICA = f"Hablé con {NOMBRE} ({CORREO}). Queda citada el jueves."
NOTA_DEL_ADMINISTRADOR = "Duplicado del anterior: el filtro saltó dos veces con el mismo mensaje."
ADMIN_ID = uuid.uuid4()
REVISOR_ID = uuid.uuid4()
DESHABILITADA = datetime(2026, 10, 1, 12, 0, tzinfo=UTC)


def entrada(texto: str, *, rol: str | None = "clinical_reviewer", autor: uuid.UUID = REVISOR_ID) -> dict:
    nota = {"at": "2026-10-14T15:00:00Z", "status": "reviewed", "note": texto, "by_id": str(autor)}
    if rol is not None:
        nota["by_role"] = rol
    return nota


def evento_con(persona, *notas: dict) -> SafetyEvent:
    return SafetyEvent(
        id=uuid.uuid4(),
        user_id=persona.id,
        session_id=None,
        event_type="risk_detected",
        payload={"severity": 4, "keywords": ["no puedo más"], "filter": "pre", "admin_notes": list(notas)},
        status="reviewed",
        created_at=datetime(2026, 10, 14, 14, 0, tzinfo=UTC),
    )


def copia_en_la_bitacora(evento: SafetyEvent, texto: str | None, *, rol: str = "clinical_reviewer") -> AuditLog:
    return AuditLog(
        id=uuid.uuid4(),
        actor_id=REVISOR_ID if rol == "clinical_reviewer" else ADMIN_ID,
        actor_role=rol,
        action="review_safety_event",
        target_type="safety_event",
        target_id=evento.id,
        detail={"status": "reviewed", "notes": texto, "previous_status": "active"},
        ip_address="100.64.0.9",
        created_at=datetime(2026, 10, 14, 15, 0, tzinfo=UTC),
    )


class Escenario:
    """Un estudiante con dos eventos revisados con nota clínica, y otra persona con uno."""

    def __init__(self) -> None:
        self.estudiante = make_user(email=CORREO, display_name=NOMBRE)
        self.otra = make_user()
        self.eventos = [
            evento_con(self.estudiante, entrada(NOTA_CLINICA)),
            evento_con(self.estudiante, entrada("Segunda revisión: sin cambios."), entrada("Sigue igual.")),
        ]
        self.ajeno = evento_con(self.otra, entrada("Nota sobre otra persona."))
        self.filas = [
            copia_en_la_bitacora(self.eventos[0], NOTA_CLINICA),
            copia_en_la_bitacora(self.eventos[1], "Segunda revisión: sin cambios."),
            copia_en_la_bitacora(self.ajeno, "Nota sobre otra persona."),
        ]

    def base(self) -> FakeAsyncSession:
        return FakeAsyncSession([self.estudiante, self.otra], self.filas, eventos=[*self.eventos, self.ajeno])


async def borrar(camino: str, escenario: Escenario) -> FakeAsyncSession:
    db = escenario.base()
    estudiante = escenario.estudiante
    if camino == "propia":
        await AccountService(RepoDeUsuarios(db, [estudiante]), db).delete_account(estudiante.id, "ELIMINAR")
        return db
    # El panel solo borra cuentas ya deshabilitadas (dos pasos).
    estudiante.disabled_at = DESHABILITADA
    estudiante.disabled_reason = "Fin del estudio"
    if camino == "panel":
        await AdminUsersService(db).delete_user(estudiante.id, ADMIN_ID)
    else:
        await AdminUsersService(db).bulk_action([estudiante.id], "delete", None, ADMIN_ID)
    return db


CAMINOS = ["propia", "panel", "masivo"]


@pytest.mark.parametrize("camino", CAMINOS)
async def test_los_caminos_de_borrado_retiran_las_notas(camino):
    escenario = Escenario()

    await borrar(camino, escenario)

    # `ensure_ascii=False`: con el valor por defecto, la «é» de «Hablé» sale
    # escrita como una secuencia de escape, y buscar el texto con tildes no lo
    # encontraría nunca.
    rastro = json.dumps(
        [e.payload for e in escenario.eventos] + [f.detail for f in escenario.filas[:2]], ensure_ascii=False
    )
    for texto in (NOTA_CLINICA, "Segunda revisión", "Sigue igual"):
        assert texto not in rastro, f"el camino «{camino}» dejó el texto de una nota clínica: {texto!r}"
    for evento in escenario.eventos:
        assert evento.user_id is None, "la premisa falló: el doble no emuló el SET NULL del borrado"
        for nota in evento.payload["admin_notes"]:
            assert MARCA_DE_RETIRADA in nota, "una nota retirada sin la marca: el panel diría «sin dejar nota»"
    for fila in escenario.filas[:2]:
        assert fila.detail["notes"] is None and MARCA_DE_RETIRADA in fila.detail


@pytest.mark.parametrize("camino", CAMINOS)
async def test_la_nota_conserva_cuando_estado_rol_y_autor(camino):
    escenario = Escenario()
    antes = [dict(nota) for nota in escenario.eventos[1].payload["admin_notes"]]

    await borrar(camino, escenario)

    despues = escenario.eventos[1].payload["admin_notes"]
    assert len(despues) == len(antes), "se borraron entradas enteras: se pierde quién revisó y cuándo"
    for original, retirada in zip(antes, despues, strict=True):
        assert {k: v for k, v in retirada.items() if k != MARCA_DE_RETIRADA} == {
            k: v for k, v in original.items() if k not in ("note", "notes")
        }, "se perdió quién revisó o cuándo: es el rastro de la revisión"
    fila = escenario.filas[0]
    assert (fila.detail["status"], fila.detail["previous_status"], fila.actor_role) == (
        "reviewed",
        "active",
        "clinical_reviewer",
    )


@pytest.mark.parametrize("camino", CAMINOS)
async def test_las_notas_de_otra_persona_no_se_tocan(camino):
    escenario = Escenario()

    await borrar(camino, escenario)

    assert escenario.ajeno.payload["admin_notes"][0]["note"] == "Nota sobre otra persona."
    assert escenario.filas[2].detail["notes"] == "Nota sobre otra persona."


@pytest.mark.parametrize("camino", CAMINOS)
async def test_la_nota_de_un_administrador_espera_a_su_plazo(camino):
    escenario = Escenario()
    evento = escenario.eventos[0]
    evento.payload["admin_notes"].append(entrada(NOTA_DEL_ADMINISTRADOR, rol="admin", autor=ADMIN_ID))
    suya = copia_en_la_bitacora(evento, NOTA_DEL_ADMINISTRADOR, rol="admin")
    escenario.filas.append(suya)

    await borrar(camino, escenario)

    assert evento.payload["admin_notes"][-1]["note"] == NOTA_DEL_ADMINISTRADOR
    assert suya.detail["notes"] == NOTA_DEL_ADMINISTRADOR


# Quién escribió la nota, como lo guarda cada copia: `by_role` en la entrada
# del evento y `actor_role` en la fila de la bitácora. Antes de la migración 014
# (2026-09-14) no existía otro rol que el administrador: la entrada se escribía
# sin `by_role` y la fila, con `actor_role='admin'`.
AUTORES = {
    "revision_clinica": ("clinical_reviewer", "clinical_reviewer"),
    "administrador": ("admin", "admin"),
    "anterior_a_la_014": (None, "admin"),
}


@pytest.mark.parametrize("camino", CAMINOS)
@pytest.mark.parametrize("autor", list(AUTORES))
async def test_las_dos_copias_de_una_nota_corren_la_misma_suerte(autor, camino):
    """Una sola regla para las dos copias: la nota se retira con la cuenta si la escribió revisión clínica.

    Hasta la revisión del 2026-10-17 eran dos reglas: la entrada sin `by_role`
    contaba como clínica y se retiraba, y su fila en la bitácora, con
    `actor_role='admin'`, se quedaba. Una nota anterior a la 014 perdía el
    texto en una copia y lo conservaba en la otra. Es del administrador —no
    había otro rol— y espera a su plazo en las dos.
    """
    by_role, actor_role = AUTORES[autor]
    escenario = Escenario()
    evento = escenario.eventos[0]
    evento.payload["admin_notes"] = [entrada(NOTA_CLINICA, rol=by_role)]
    escenario.filas[0] = copia_en_la_bitacora(evento, NOTA_CLINICA, rol=actor_role)

    await borrar(camino, escenario)

    en_el_evento = "note" in evento.payload["admin_notes"][0]
    en_la_bitacora = escenario.filas[0].detail["notes"] is not None
    assert en_el_evento == en_la_bitacora, (
        f"las dos copias de la nota corren suertes distintas: en el evento "
        f"{'conserva' if en_el_evento else 'pierde'} el texto y en la bitácora "
        f"{'lo conserva' if en_la_bitacora else 'lo pierde'}"
    )
    assert en_el_evento == (autor != "revision_clinica"), (
        "al borrar la cuenta se retiran las notas de revisión clínica, y solo ellas"
    )


async def test_la_retirada_viaja_en_la_transaccion_del_borrado():
    # Un solo commit, el del borrado: no puede quedar una cuenta borrada con
    # sus notas enteras, ni las notas retiradas con la cuenta viva.
    escenario = Escenario()

    db = await borrar("propia", escenario)

    assert db.commit_count == 1


# ---------------------------------------------------------------------
# Lo que ve el administrador no cambia (eventos-sueltos, decisiones 32 y 33)
# ---------------------------------------------------------------------


@pytest.fixture(autouse=True)
def _con_clave(monkeypatch):
    monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "clave-de-pruebas-no-real")


async def test_retirar_las_notas_no_cambia_lo_que_ve_el_administrador(monkeypatch):
    escenario = Escenario()
    evento = escenario.eventos[0]
    evento.payload["admin_notes"].append(entrada(NOTA_DEL_ADMINISTRADOR, rol="admin", autor=ADMIN_ID))
    escenario.filas.append(copia_en_la_bitacora(evento, NOTA_DEL_ADMINISTRADOR, rol="admin"))
    datos = montar_datos(monkeypatch)
    datos.eventos = [evento]

    async def lo_que_ve() -> dict[str, object]:
        # El PATCH cambia el estado: cada lectura empieza en el mismo, y el
        # PATCH va el último.
        evento.status = "active"
        return {
            "la cola": await listar(ADMIN),
            "el CSV de la cola": await csv_de_la_cola(monkeypatch, [evento]),
            "el Resumen": await metricas_con([evento])._last_safety_events(),
            "el CSV de Seguridad": await csv_de_seguridad([evento]),
            "la bitácora": [
                fila_para_el_administrador(
                    actor_role=f.actor_role,
                    actor_id=f.actor_id,
                    target_type=f.target_type,
                    target_id=f.target_id,
                    detail=f.detail,
                )
                for f in escenario.filas
            ],
            "el PATCH": await marcar(ADMIN, evento.id),
        }

    antes = await lo_que_ve()
    assert antes["la cola"][0]["notes_history"], "la premisa falló: la cola no trae las notas"
    # Lo que hace el borrado: las notas clínicas, retiradas; la cuenta, fuera.
    await retirar_notas_clinicas(escenario.base(), user_id=escenario.estudiante.id)
    evento.user_id = None
    assert "note" not in evento.payload["admin_notes"][0], "la premisa falló: no se retiró la nota clínica"
    despues = await lo_que_ve()

    for salida in antes:
        assert antes[salida] == despues[salida], (
            f"{salida} cambia al borrar la cuenta: comparando dos lecturas se sabe de quién era el evento"
        )


# ---------------------------------------------------------------------
# Lo que ve cada rol de una nota retirada
# ---------------------------------------------------------------------

RETIRADA = {"at": "2026-04-01T15:00:00Z", "status": "reviewed", MARCA_DE_RETIRADA: "2026-09-28T03:00:05Z"}


async def test_el_revisor_ve_que_la_nota_se_retiro_y_cuando(monkeypatch):
    datos = montar_datos(monkeypatch)
    datos.eventos = [evento_con(make_user(), {**RETIRADA, "by_role": "clinical_reviewer"})]

    (fila,) = await listar(REVISOR)

    (nota,) = fila["notes_history"]
    assert nota["note"] is None and nota["note_hidden"] is False
    assert nota["note_purged_at"] == "2026-09-28T03:00:05Z", "el revisor no sabe que la nota se retiró ni cuándo"


async def test_el_administrador_ve_la_retirada_de_una_nota_suya(monkeypatch):
    # Una nota del administrador solo la retira el plazo, que depende de su
    # fecha y no de lo que haga nadie: verla no dice nada de ningún estudiante.
    datos = montar_datos(monkeypatch)
    datos.eventos = [evento_con(make_user(), {**RETIRADA, "by_role": "admin"})]

    (fila,) = await listar(ADMIN)

    assert fila["notes_history"][0]["note_purged_at"] == "2026-09-28T03:00:05Z"
