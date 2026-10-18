"""Lo que el administrador técnico ve de la bitácora (R-1, D-29, D-04).

`GET /admin/logs` devolvía `details` íntegro. Por ahí viajaban a quién miró
la revisión clínica —los `student_ids` de su lectura de la cola y el destino
de cada ficha que abre— y correos en claro. Con los UUID que `GET
/admin/users` le da al mismo administrador, eso reconstruía «esta persona ↔
este evento de riesgo» sin tocar una sola ruta del rol clínico.

Y el CSV de la bitácora lo reconstruía por otro lado: lleva el `id` de cada
fila en claro junto al seudónimo del actor, así que cruzarlo con el listado
daba la tabla seudónimo ↔ UUID. Con un único espacio de seudónimos, esa
tabla invertía también el CSV de eventos de seguridad. `TestElCsv` reproduce
el ataque entero.
"""

from __future__ import annotations

import copy
import csv
import io
import uuid
from datetime import UTC, datetime
from types import SimpleNamespace

import pytest

from app.core.anonimizacion import EVENTOS, seudonimo
from app.core.config import settings
from app.routers.admin import audit_logs_router
from app.services.admin.bitacora_para_el_administrador import (
    FilaParaElAdministrador,
    fila_para_el_administrador,
)

ESTUDIANTE = uuid.uuid4()
OTRA_ESTUDIANTE = uuid.uuid4()
REVISOR = uuid.uuid4()
EVENTO = uuid.uuid4()
CUENTA_INTENTADA = uuid.uuid4()
FILTROS = {"event_type": None, "severity": 5, "status": "active", "from": None, "to": None}


def lectura_de_la_cola() -> dict:
    """Lo que escribe `safety_events_service` cuando el revisor abre la cola."""
    return {
        "event_ids": [str(EVENTO), str(uuid.uuid4())],
        "student_ids": sorted([str(ESTUDIANTE), str(OTRA_ESTUDIANTE)]),
        "count": 2,
        "filters": dict(FILTROS),
    }


def ver(**campos) -> FilaParaElAdministrador:
    """`fila_para_el_administrador` con un actor cualquiera si no se dice."""
    campos.setdefault("actor_id", uuid.uuid4())
    return fila_para_el_administrador(**campos)


def fila(action: str, *, actor_role: str, actor_id, target_type="user", target_id=None, detail=None):
    return SimpleNamespace(
        id=uuid.uuid4(),
        actor_id=actor_id,
        actor_role=actor_role,
        action=action,
        target_type=target_type,
        target_id=target_id,
        detail=detail,
        ip_address=None,
        created_at=datetime.now(UTC),
    )


class TestLaLecturaDeLaRevisionClinica:
    def test_no_viajan_ni_los_estudiantes_ni_los_eventos(self):
        visible = ver(
            actor_role="clinical_reviewer", target_type="safety_event", target_id=None, detail=lectura_de_la_cola()
        )
        texto = repr(visible)
        for identificador in (ESTUDIANTE, OTRA_ESTUDIANTE, EVENTO):
            assert str(identificador) not in texto

    def test_conserva_cuantos_vio_y_con_que_filtros(self):
        # Es lo que el administrador necesita para supervisar el privilegio.
        visible = ver(
            actor_role="clinical_reviewer", target_type="safety_event", target_id=None, detail=lectura_de_la_cola()
        )
        assert visible.details == {"count": 2, "student_count": 2, "filters": FILTROS}

    def test_la_ficha_que_abre_no_dice_de_quien_es(self):
        visible = ver(
            actor_role="clinical_reviewer", actor_id=REVISOR, target_type="user", target_id=ESTUDIANTE, detail=None
        )
        assert visible == FilaParaElAdministrador(target_id=None, details=None, target_hidden=True)

    def test_la_ficha_que_abre_el_revisor_no_revela_su_destino(self):
        # SEG-10 (2026-09-26): esa lectura se registra ahora como
        # `view_student_identity`, con `{"source": "user_detail"}`. El destino
        # sigue sin viajar al administrador; el origen, sí, porque no dice de
        # quién es.
        visible = ver(
            actor_role="clinical_reviewer",
            actor_id=REVISOR,
            target_type="user",
            target_id=ESTUDIANTE,
            detail={"source": "user_detail"},
        )
        assert visible.target_id is None
        assert visible.target_hidden is True
        assert str(ESTUDIANTE) not in repr(visible)
        assert visible.details == {"source": "user_detail"}

    def test_lo_que_hace_sobre_su_propia_cuenta_no_se_oculta(self):
        # Su inicio de sesión tiene de destino su propia cuenta, que no es un
        # estudiante. Ocultarlo pintaría «user:oculto» en cada login, como si
        # hubiera mirado a alguien.
        visible = ver(
            actor_role="clinical_reviewer",
            actor_id=REVISOR,
            target_type="user",
            target_id=REVISOR,
            detail={"role": "clinical_reviewer", "remember_me": False},
        )
        assert visible.target_id == REVISOR
        assert visible.target_hidden is False

    def test_las_sesiones_de_los_estudiantes_no_dicen_cual(self):
        # La cola de crisis enseña al administrador los ocho primeros
        # caracteres de la sesión de cada evento; con la sesión de destino de
        # una valoración, casaba estudiante ↔ evento sin exportar nada.
        sesion = uuid.uuid4()
        visible = ver(
            actor_role="student",
            actor_id=ESTUDIANTE,
            target_type="session",
            target_id=sesion,
            detail={"rating": 4, "previous_rating": None},
        )
        assert str(sesion)[:8] not in repr(visible)
        assert visible.target_hidden is True
        # Lo que hizo y con qué valor se queda: no dice quién.
        assert visible.details == {"rating": 4, "previous_rating": None}

    def test_las_fichas_que_abre_el_administrador_conservan_su_destino(self):
        # El administrador ya ve las cuentas: no hay nada que ocultarle aquí.
        visible = ver(actor_role="admin", target_type="user", target_id=ESTUDIANTE, detail=None)
        assert visible.target_id == ESTUDIANTE
        assert visible.target_hidden is False


class TestLosCorreos:
    def test_un_correo_en_claro_sale_enmascarado(self):
        visible = ver(
            actor_role="system", target_type="user", target_id=None, detail={"email": "ana.perez@academia.umb.edu.co"}
        )
        assert visible.details == {"email": "a***@academia.umb.edu.co"}

    def test_a_cualquier_profundidad(self):
        visible = ver(
            actor_role="admin",
            target_type="config",
            target_id=None,
            detail={"after": {"contactos": ["luis.gomez@academia.umb.edu.co"]}},
        )
        assert visible.details == {"after": {"contactos": ["l***@academia.umb.edu.co"]}}

    def test_lo_tecleado_en_el_campo_del_correo_se_enmascara_aunque_no_lo_parezca(self):
        # En producción, 3 de los 41 logins fallidos antiguos guardan en
        # `email` algo sin forma de correo (2026-09-22). Por el patrón solo,
        # llegarían tal cual.
        visible = ver(actor_role="system", target_type="user", target_id=None, detail={"email": "solo-texto"})
        assert visible.details == {"email": "***@***"}

    def test_el_filtro_actor_antiguo_se_enmascara_aunque_sea_un_trozo(self):
        # Las exportaciones anteriores al 2026-09-22 guardaban lo tecleado en
        # «Actor». «ana.perez» no tiene forma de correo y dice lo mismo.
        visible = ver(
            actor_role="admin",
            target_type="audit_logs",
            target_id=None,
            detail={"resource": "logs", "filters": {"actor_id": "ana.perez"}},
        )
        assert visible.details["filters"]["actor_id"] == "***@***"

    def test_un_uuid_en_el_filtro_actor_se_queda(self):
        u = str(uuid.uuid4())
        visible = ver(actor_role="admin", target_type="audit_logs", target_id=None, detail={"filters": {"actor_id": u}})
        assert visible.details["filters"]["actor_id"] == u

    def test_lo_ya_enmascarado_se_queda_como_esta(self):
        ya = {"email_masked": "***@academia.umb.edu.co", "otro": "a***@academia.umb.edu.co"}
        visible = ver(actor_role="student", target_type="user", target_id=None, detail=dict(ya))
        assert visible.details == ya

    def test_un_texto_que_menciona_un_correo_no_se_toca(self):
        # Lo escribió una persona: enmascararlo a medias sería peor.
        nota = {"notes": "Le escribí a bienestar@umb.edu.co para derivar el caso"}
        visible = ver(actor_role="admin", target_type="report", target_id=None, detail=dict(nota))
        assert visible.details == nota


class TestLasNotasDeLaRevision:
    """R3-2 (auditoría del 2026-09-27). Cada revisión de un evento deja una fila
    `review_safety_event` con la nota en `details.notes`. Quien atiende a una
    persona la nombra al anotar, y por aquí el administrador leía ese nombre
    junto al evento."""

    NOTA = "Hablé con Ana Pérez (ana.perez@academia.umb.edu.co). Queda citada el jueves."

    def revision(self, rol: str, nota: str | None) -> FilaParaElAdministrador:
        return ver(
            actor_role=rol,
            target_type="safety_event",
            target_id=EVENTO,
            detail={"status": "reviewed", "notes": nota, "previous_status": "active"},
        )

    def test_el_texto_de_la_nota_clinica_no_sale(self):
        visible = self.revision("clinical_reviewer", self.NOTA)

        assert "notes" not in visible.details, "la bitácora le entrega al administrador la nota del revisor"
        assert "Ana" not in str(visible.details) and "@" not in str(visible.details)

    def test_dice_que_hubo_nota_y_conserva_lo_demas(self):
        visible = self.revision("clinical_reviewer", self.NOTA)

        assert visible.details == {"status": "reviewed", "previous_status": "active", "notes_present": True}
        assert visible.target_id == EVENTO, "el evento revisado no es ningún estudiante: no se oculta"

    @pytest.mark.parametrize("nota", [None, "", "   "], ids=["sin nota", "vacia", "espacios"])
    def test_sin_nota_lo_dice(self, nota):
        assert self.revision("clinical_reviewer", nota).details["notes_present"] is False

    def test_la_nota_de_un_administrador_si_sale(self):
        # La escribió alguien de su mismo rol al marcar él un evento: es suya.
        visible = self.revision("admin", "Duplicado del anterior.")

        assert visible.details["notes"] == "Duplicado del anterior."
        assert "notes_present" not in visible.details

    def test_las_notas_de_un_reporte_no_se_tocan(self):
        # Las escribe el administrador al moderar: no son de la revisión clínica.
        nota = {"notes": "Revisado: no incumple."}
        visible = ver(actor_role="admin", target_type="report", target_id=None, detail=dict(nota))

        assert visible.details == nota


class TestNoTocaLaFila:
    def test_no_muta_el_detail_original(self):
        # Es el JSONB de un objeto del ORM: mutarlo lo marcaría como sucio.
        original = lectura_de_la_cola()
        copia = copy.deepcopy(original)
        ver(actor_role="clinical_reviewer", target_type="safety_event", target_id=None, detail=original)
        assert original == copia

    def test_sin_details(self):
        visible = ver(actor_role="admin", target_type="user", target_id=ESTUDIANTE, detail=None)
        assert visible == FilaParaElAdministrador(target_id=ESTUDIANTE, details=None, target_hidden=False)


@pytest.fixture
def bitacora_falsa(monkeypatch):
    """Sustituye el repositorio y los resolutores del router por filas dadas."""

    def montar(filas):
        class RepoFalso:
            def __init__(self, db):
                pass

            async def list_with_filters(self, *, page=1, **_):
                return (filas, len(filas)) if page == 1 else ([], len(filas))

            async def list_for_export_batch(self, *, after=None, batch_size=500, **_):
                # La exportación recorre la bitácora por clave (cambio `rendimiento`);
                # el doble ofrece los dos caminos. Con una sola tanda, la segunda viene vacía.
                return list(filas[:batch_size]) if after is None else []

        async def sin_filtro_de_actor(db, raw):
            return None

        async def sin_correos_de_actor(db, ids):
            return {}

        async def sin_auditoria(db, **_):
            return None

        monkeypatch.setattr(audit_logs_router, "AuditLogRepository", RepoFalso)
        monkeypatch.setattr(audit_logs_router, "_resolve_actor_filter", sin_filtro_de_actor)
        monkeypatch.setattr(audit_logs_router, "_resolve_actor_emails", sin_correos_de_actor)
        monkeypatch.setattr(audit_logs_router, "audit_log_action", sin_auditoria)
        monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "clave-de-pruebas-no-real")

    return montar


async def listar():
    return await audit_logs_router.list_admin_logs(
        actor_id=None,
        actor_role=None,
        action=None,
        from_=None,
        to=None,
        page=1,
        page_size=100,
        current_user=None,
        db=None,
    )


class BaseFalsa:
    async def commit(self) -> None:
        pass


async def exportar() -> list[dict]:
    respuesta = await audit_logs_router.export_admin_logs_csv(
        request=SimpleNamespace(client=None),
        actor_id=None,
        actor_role=None,
        action=None,
        from_=None,
        to=None,
        current_user=SimpleNamespace(id=uuid.uuid4()),
        db=BaseFalsa(),
    )
    texto = "".join([trozo async for trozo in respuesta.body_iterator])
    return list(csv.DictReader(io.StringIO(texto)))


class TestElListado:
    async def test_el_listado_devuelve_las_filas_filtradas(self, bitacora_falsa):
        bitacora_falsa(
            [
                fila(
                    "view_student_identity",
                    actor_role="clinical_reviewer",
                    actor_id=REVISOR,
                    target_type="safety_event",
                    detail=lectura_de_la_cola(),
                ),
                fila("view_user", actor_role="clinical_reviewer", actor_id=REVISOR, target_id=ESTUDIANTE),
                fila(
                    "user_login_failed",
                    actor_role="system",
                    actor_id=None,
                    target_id=CUENTA_INTENTADA,
                    detail={"email": "ana.perez@academia.umb.edu.co"},
                ),
            ]
        )
        respuesta = await listar()
        texto = respuesta.model_dump_json()

        assert str(ESTUDIANTE) not in texto, "el listado dice a quién miró la revisión clínica"
        assert str(OTRA_ESTUDIANTE) not in texto
        assert "ana.perez@" not in texto, "el listado devuelve un correo en claro"
        # Lo que sí debe ver: el login fallido conserva su cuenta de destino,
        # y la ficha del revisor dice que tiene destino aunque no lo enseñe.
        assert str(CUENTA_INTENTADA) in texto
        ficha = respuesta.items[1]
        assert (ficha.target_id, ficha.target_hidden, ficha.details) == (None, True, None)


class TestElCsv:
    async def test_la_ficha_que_abre_el_revisor_sale_oculta(self, bitacora_falsa):
        bitacora_falsa([fila("view_user", actor_role="clinical_reviewer", actor_id=REVISOR, target_id=ESTUDIANTE)])

        (linea,) = await exportar()

        assert linea["target_id_hash"] == "oculto"

    async def test_la_sesion_que_valora_un_estudiante_sale_oculta(self, bitacora_falsa):
        bitacora_falsa(
            [
                fila(
                    "session_rated",
                    actor_role="student",
                    actor_id=ESTUDIANTE,
                    target_type="session",
                    target_id=uuid.uuid4(),
                    detail={"rating": 4},
                )
            ]
        )

        (linea,) = await exportar()

        assert linea["target_id_hash"] == "oculto"

    async def test_cruzar_el_csv_con_el_listado_no_reidentifica_los_eventos(self, bitacora_falsa):
        """El ataque entero, con lo que el administrador tiene a mano.

        1. El CSV de la bitácora lleva el `id` de cada fila y el seudónimo
           del actor; el listado, el mismo `id` con el `actor_id` real.
           Cruzando por `id` sale la tabla seudónimo → UUID.
        2. El CSV de eventos de seguridad lleva `user_id_hash`. Hasta el
           2026-09-22 estaba en el mismo espacio que la bitácora, así que la
           tabla lo invertía: persona ↔ evento de crisis.
        """
        bitacora_falsa(
            [
                fila("user_login", actor_role="student", actor_id=ESTUDIANTE, target_id=ESTUDIANTE),
                fila("view_user", actor_role="clinical_reviewer", actor_id=REVISOR, target_id=ESTUDIANTE),
            ]
        )
        listado = {str(item.id): item.actor_id for item in (await listar()).items}
        tabla = {linea["actor_id_hash"]: listado[linea["id"]] for linea in await exportar()}
        assert tabla, "el ataque no llegó a construir la tabla: la prueba no mide nada"

        # Lo que los CSV de eventos de seguridad escriben para esa estudiante.
        en_eventos = seudonimo(ESTUDIANTE, ambito=EVENTOS)

        assert en_eventos not in tabla, "la bitácora sirve de tabla inversa para el CSV de eventos de seguridad"
