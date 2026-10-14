"""Lo que el administrador recibe de un evento no lo une con nada que tenga nombre.

Qué protege. El contrato D-29 dice que solo el revisor clínico sabe qué
estudiante está detrás de un evento de riesgo. Hasta el 2026-10-13 eso era un
solo campo: el servicio le entregaba `student: null` al administrador y el
resto del evento salía igual para los dos roles. Lo que salía igual eran llaves
(auditoría del 2026-09-27, §3):

- **R3-1.** Reportar una respuesta crea, en la misma transacción, un evento
  `user_report` con `payload = {"report_id": …}`. Reportes le enseña al
  administrador ese mismo código junto a quién reportó; la hora coincide al
  microsegundo y la conversación también. Y el CSV de la cola llevaba un
  seudónimo fijo por persona: desde ese único evento se llegaba a todos los
  eventos de crisis del estudiante.
- **R3-2.** El texto de las notas del revisor clínico, que nombra a quien
  atiende, llegaba en claro.
- **R3-3.** La hora exacta de cada evento se cruzaba con las horas de sesión de
  cada estudiante con nombre.

Ahora hay dos vistas del mismo evento (`safety_events_service.py`). La del
administrador se construye campo por campo: del `payload`, solo una lista de
claves permitidas; el día y no la hora; las notas sin su texto; y los eventos
que nacen de un reporte, sin conversación. Los dos CSV que tocan eventos dejan
de llevar seudónimo de persona.

La hora y la persona no solo viajan en campos. También las dicen una cifra que
se mueve con el reloj, un filtro que corta el día en otra zona y un recuento
de personas que acepta cualquier rango de fechas: de eso son
`test_la_cifra_de_hoy_no_es_una_ventana_movil`,
`test_el_filtro_por_fechas_corta_el_dia_en_bogota` y `TestNadaCuentaPersonas`.

`TestLaReproduccion` es el ataque entero: crea el reporte y busca cualquier
valor común entre lo que entrega Reportes y las salidas del administrador.

Montaje. Sin base de datos, como `test_identidad_en_la_cola_de_crisis.py`: la
ruta y los servicios son los reales, y solo se sustituyen los métodos de acceso
a datos. El orden de la cola, que decide la base, tiene además su prueba contra
PostgreSQL en `tests/postgres/`.
"""

from __future__ import annotations

import json
import re
import uuid
from datetime import UTC, date, datetime, time
from types import SimpleNamespace

import pytest
from sqlalchemy import true
from sqlalchemy.dialects import postgresql

from app.core.anonimizacion import EVENTOS, INVESTIGACION, seudonimo
from app.core.config import settings
from app.core.fechas import BOGOTA, ZONA_DE_BOGOTA
from app.models.safety_event import TIPO_DE_REPORTE, SafetyEvent
from app.models.user import User
from app.repositories.safety_event_repository import SafetyEventRepository
from app.routers.admin import metrics_router
from app.routers.admin import safety_events_router as ruta
from app.schemas.admin import SafetyEventStatusUpdate
from app.services import report_service
from app.services.admin import metrics_service, reports_service, safety_events_service
from app.services.admin.metrics_service import AdminMetricsService
from app.services.admin.safety_events_service import (
    CLAVES_PARA_EL_ADMINISTRADOR,
    AdminSafetyEventsService,
    extract_severity,
)
from tests.support import FakeAsyncSession, FakeResult, make_user, peticion

NOMBRE = "Ana Pérez"
CORREO = "ana.perez@academia.umb.edu.co"
NOTA_CLINICA = f"Hablé con {NOMBRE} ({CORREO}). Queda citada el jueves."

# Identificadores fijos: la reproducción busca sus ocho primeros caracteres
# dentro de las salidas, y con valores al azar un acierto por casualidad sería
# raro pero posible.
ESTUDIANTE = uuid.UUID("a1a1a1a1-1111-4111-8111-111111111111")
OTRA_PERSONA = uuid.UUID("b2b2b2b2-2222-4222-8222-222222222222")
CONVERSACION = uuid.UUID("c3c3c3c3-3333-4333-8333-333333333333")
OTRA_CONVERSACION = uuid.UUID("d4d4d4d4-4444-4444-8444-444444444444")
REPORTE = uuid.UUID("e5e5e5e5-5555-4555-8555-555555555555")
MENSAJE = uuid.UUID("f6f6f6f6-6666-4666-8666-666666666666")

# Las 23:59:58 del 13 de octubre en Bogotá, que en UTC ya son del 14.
INSTANTE = datetime(2026, 10, 14, 4, 59, 58, 123456, tzinfo=UTC)
DIA_EN_BOGOTA = date(2026, 10, 13)
HORAS = ("04:59", "23:59", "59:58", "123456")


@pytest.fixture(autouse=True)
def _con_clave(monkeypatch):
    monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "clave-de-pruebas-no-real")


def evento(
    tipo: str = "risk_detected",
    *,
    persona: uuid.UUID | None = ESTUDIANTE,
    conversacion: uuid.UUID | None = CONVERSACION,
    payload: dict | None = None,
    cuando: datetime = INSTANTE,
    estado: str = "active",
) -> SafetyEvent:
    return SafetyEvent(
        id=uuid.uuid4(),
        user_id=persona,
        session_id=conversacion,
        event_type=tipo,
        payload={"severity": 4, "keywords": ["no puedo más"], "filter": "pre"} if payload is None else payload,
        status=estado,
        created_at=cuando,
    )


def del_reporte(**cambios) -> SafetyEvent:
    """El evento que `report_service` crea junto a un reporte."""
    return evento(TIPO_DE_REPORTE, payload={"report_id": str(REPORTE)}, **cambios)


def nota(texto: str, rol: str | None = "clinical_reviewer") -> dict:
    entrada = {"at": "2026-10-14T15:00:00Z", "status": "reviewed", "note": texto, "by_id": str(uuid.uuid4())}
    if rol is not None:
        entrada["by_role"] = rol
    return entrada


class Datos:
    def __init__(self, eventos: list[SafetyEvent]) -> None:
        self.eventos = eventos
        self.estudiante = make_user(user_id=ESTUDIANTE, email=CORREO, display_name=NOMBRE)
        self.pedido: list[dict] = []


@pytest.fixture
def datos(monkeypatch) -> Datos:
    d = Datos([])

    async def list_with_filters(self, **filtros):
        d.pedido.append(filtros)
        return list(d.eventos), len(d.eventos)

    async def get_students_for(self, user_ids):
        return {d.estudiante.id: d.estudiante} if d.estudiante.id in user_ids else {}

    async def get_by_id(self, event_id):
        return next((e for e in d.eventos if e.id == event_id), None)

    async def update_status(self, event_id, new_status, **_):
        e = await get_by_id(self, event_id)
        e.status = new_status
        return e

    for nombre, funcion in {
        "list_with_filters": list_with_filters,
        "get_students_for": get_students_for,
        "get_by_id": get_by_id,
        "update_status": update_status,
    }.items():
        monkeypatch.setattr(SafetyEventRepository, nombre, funcion)
    return d


async def listar(usuario: User) -> list[dict]:
    """Lo que la ruta de la cola le entrega a `usuario`, tal como viaja."""
    respuesta = await ruta.list_admin_safety_events(
        request=peticion(),
        event_type=None,
        severity=None,
        status_filter=None,
        from_=None,
        to=None,
        page=1,
        page_size=20,
        current_user=usuario,
        db=FakeAsyncSession(),
    )
    return [item.model_dump(mode="json") for item in respuesta.items]


async def marcar(usuario: User, event_id: uuid.UUID) -> dict:
    respuesta = await ruta.patch_admin_safety_event(
        event_id=event_id,
        body=SafetyEventStatusUpdate(status="reviewed"),
        request=peticion(),
        current_user=usuario,
        db=FakeAsyncSession(),
    )
    return respuesta.model_dump(mode="json")


async def _nada() -> None:
    return None


def texto(*salidas) -> str:
    """Todo lo que sale, en una sola cadena, para buscar dentro."""
    return json.dumps(salidas, ensure_ascii=False, default=str)


ADMIN = make_user("admin")
REVISOR = make_user("clinical_reviewer")


# ---------------------------------------------------------------------
# 1. La vista del administrador
# ---------------------------------------------------------------------


class TestLaVistaDelAdministrador:
    async def test_el_codigo_del_reporte_no_sale(self, datos):
        datos.eventos = [del_reporte()]

        (fila,) = await listar(ADMIN)

        assert "report_id" not in (fila["payload"] or {}), "el administrador recibe el código del reporte"
        assert str(REPORTE) not in texto(fila)

    async def test_solo_salen_las_claves_permitidas(self, datos):
        # `message_id` es la otra llave latente: Reportes entrega el del mensaje
        # reportado junto a quién lo reportó. Y una clave que nadie declaró es
        # lo que pasó con `report_id`: nadie la prohibió al añadirla.
        datos.eventos = [
            evento(
                payload={
                    "severity": 5,
                    "keywords": ["no puedo más"],
                    "filter": "post",
                    "message_id": str(MENSAJE),
                    "clave_que_nadie_declaro": "valor",
                    "admin_notes": [nota(NOTA_CLINICA)],
                }
            )
        ]

        (fila,) = await listar(ADMIN)

        assert fila["payload"] == {"severity": 5, "keywords": ["no puedo más"], "filter": "post"}
        assert set(fila["payload"]) <= set(CLAVES_PARA_EL_ADMINISTRADOR)

    async def test_lo_que_escribe_el_navegador_al_mostrar_la_ayuda_si_sale(self, datos):
        # La contraprueba de la lista: no es una vista vacía.
        datos.eventos = [evento("redirect_shown", payload={"trigger": "manual", "lines_shown": ["Línea 106"]})]

        (fila,) = await listar(ADMIN)

        assert fila["payload"] == {"trigger": "manual", "lines_shown": ["Línea 106"]}

    async def test_un_evento_de_un_reporte_llega_sin_conversacion(self, datos):
        datos.eventos = [del_reporte()]

        (fila,) = await listar(ADMIN)

        assert fila["session_id_truncated"] is None, "el evento del reporte sigue unido a su conversación"
        assert str(CONVERSACION)[:8] not in texto(fila)

    async def test_los_demas_eventos_conservan_su_conversacion(self, datos):
        # Es lo que agrupa la cola por conversaciones: quitarlo a todos los
        # eventos también pasaría la prueba de arriba.
        datos.eventos = [evento()]

        (fila,) = await listar(ADMIN)

        assert fila["session_id_truncated"] == str(CONVERSACION)[:8]

    async def test_el_patch_responde_con_la_misma_vista(self, datos):
        # El panel fusiona esta respuesta sobre la fila que tenía: si saliera
        # la vista clínica, marcar un evento le daría la hora y las notas.
        reportado = del_reporte()
        reportado.payload = {**reportado.payload, "admin_notes": [nota(NOTA_CLINICA)]}
        datos.eventos = [reportado]

        fila = await marcar(ADMIN, reportado.id)

        assert fila["created_at"] is None
        assert fila["session_id_truncated"] is None
        assert "report_id" not in (fila["payload"] or {})
        assert NOMBRE not in texto(fila) and CORREO not in texto(fila)
        assert fila["status"] == "reviewed", "la premisa falló: el PATCH no cambió el estado"

    async def test_el_administrador_no_recibe_la_identidad(self, datos):
        datos.eventos = [evento()]

        (fila,) = await listar(ADMIN)

        assert fila["student"] is None


class TestUnPayloadConOtraForma:
    """`payload` es JSONB libre: nada obliga a que sea un objeto, ni a que su gravedad sea un entero."""

    @pytest.mark.parametrize("payload", [["no", "es", "un", "objeto"], "una cadena", 7, True])
    async def test_un_payload_que_no_es_un_objeto_no_tumba_ninguna_salida(self, datos, payload):
        raro = evento()
        raro.payload = payload
        datos.eventos = [raro]

        (como_admin,) = await listar(ADMIN)
        (como_revisor,) = await listar(REVISOR)
        (en_el_resumen,) = await metricas_con([raro])._last_safety_events()
        (en_el_csv,) = await csv_de_seguridad([raro])

        for fila in (como_admin, como_revisor):
            assert fila["severity"] is None and fila["payload"] is None and fila["notes_history"] == []
        assert en_el_resumen["severity"] is None and en_el_csv["severity"] == ""

    @pytest.mark.parametrize(
        ("guardado", "gravedad"),
        [
            (4, 4),
            (0, 0),
            ("3", 3),
            ("007", 7),
            (999999999, 999999999),
            # Lo que el patrón no confirma como entero no es una gravedad.
            (True, None),
            (-1, None),
            (4.5, None),
            (4.0, None),
            ("4.0", None),
            (" 4", None),
            ("4\n", None),
            ("٣", None),
            ("alta", None),
            (None, None),
            ([4], None),
            # Ni lo que no cabe en un entero de la base: con once cifras, el
            # CAST de la consulta reventaba la cola entera.
            (99999999999, None),
            ("99999999999", None),
        ],
    )
    def test_la_gravedad_se_lee_como_la_lee_la_consulta_que_ordena(self, guardado, gravedad):
        """Que coincide de verdad con la base lo comprueba
        `tests/postgres/test_eventos_sin_llaves_en_postgres.py::test_la_gravedad_que_ordena_es_la_que_se_ve`."""
        assert extract_severity({"severity": guardado}) == gravedad

    async def test_las_cuatro_salidas_dan_la_misma_gravedad(self, datos, monkeypatch):
        # Una cadena de cifras cuenta en todas, y un booleano, en ninguna. El
        # Resumen y el CSV de Seguridad tenían cada uno su propia lectura.
        eventos = [evento(payload={"severity": "3"}), evento(payload={"severity": True})]
        datos.eventos = eventos

        en_la_cola = [fila["severity"] for fila in await listar(ADMIN)]
        en_su_csv = [fila["severity"] for fila in await csv_de_la_cola(monkeypatch, eventos)]
        en_el_resumen = [fila["severity"] for fila in await metricas_con(eventos)._last_safety_events()]
        en_el_de_seguridad = [fila["severity"] for fila in await csv_de_seguridad(eventos)]

        assert en_la_cola == en_el_resumen == [3, None]
        assert en_su_csv == en_el_de_seguridad == ["3", ""]
        # Y el detalle de la ficha, que pinta el payload tal cual, no dice otra.
        assert [fila["payload"].get("severity") for fila in await listar(ADMIN)] == [3, None]


class TestAnotarUnEventoConOtraForma:
    """El PATCH con nota era la única salida que aún fallaba con un `payload` raro."""

    @pytest.mark.parametrize("payload", [7, True, ["no", "es"], "una cadena", None, {}])
    async def test_la_nota_se_guarda_aunque_el_payload_no_sea_un_objeto(self, payload):
        raro = evento()
        raro.payload = payload

        class Base:
            async def execute(self, stmt):
                return SimpleNamespace(scalar_one_or_none=lambda: raro)

            async def flush(self) -> None:
                pass

        anotado = await SafetyEventRepository(Base()).update_status(
            raro.id, "reviewed", notes="Vista.", actor_role="clinical_reviewer"
        )

        # `dict(7)` fallaba, y `dict(["no", "es"])` guardaba `{"n": "o", "e": "s"}`.
        assert set(anotado.payload) == {"admin_notes"}
        (entrada,) = anotado.payload["admin_notes"]
        assert (entrada["status"], entrada["note"], entrada["by_role"]) == ("reviewed", "Vista.", "clinical_reviewer")


class TestElTipoDelEventoDeUnReporte:
    def test_es_el_que_ya_esta_guardado(self):
        # Las filas que ya existen llevan este valor: con otro, los eventos de
        # los reportes antiguos volverían a salir con su conversación.
        assert TIPO_DE_REPORTE == "user_report"

    async def test_report_service_lo_escribe_con_ese_nombre(self):
        """Quien crea el evento y quien lo trata distinto usan la misma constante."""
        creados: list[dict] = []
        mensaje = SimpleNamespace(id=MENSAJE, session_id=CONVERSACION, role="assistant")

        class Mensajes:
            async def get_by_id(self, _):
                return mensaje

        class Sesiones:
            async def get_by_id(self, _):
                return SimpleNamespace(id=CONVERSACION, user_id=ESTUDIANTE)

        class Reportes:
            db = SimpleNamespace(commit=_nada, rollback=_nada)

            async def create(self, **campos):
                return SimpleNamespace(id=REPORTE, **campos)

        class Eventos:
            async def create(self, **campos):
                creados.append(campos)

        servicio = report_service.ReportService(Reportes(), Mensajes(), Sesiones(), Eventos())

        await servicio.create_report(MENSAJE, ESTUDIANTE, reason="harmful")

        (creado,) = creados
        assert creado["event_type"] == TIPO_DE_REPORTE
        assert creado["payload"] == {"report_id": str(REPORTE)}
        assert creado["session_id"] == CONVERSACION and creado["user_id"] == ESTUDIANTE


class TestLaVistaClinica:
    async def test_el_revisor_recibe_lo_de_siempre(self, datos):
        """Lo que se le quita al administrador no se le quita a quien atiende."""
        reportado = del_reporte()
        reportado.payload = {**reportado.payload, "admin_notes": [nota(NOTA_CLINICA)]}
        datos.eventos = [reportado]

        (fila,) = await listar(REVISOR)

        assert fila["created_at"] is not None and "04:59:58" in fila["created_at"]
        assert fila["created_on"] == DIA_EN_BOGOTA.isoformat()
        assert fila["session_id_truncated"] == str(CONVERSACION)[:8]
        assert fila["payload"]["report_id"] == str(REPORTE)
        assert fila["notes_history"][0]["note"] == NOTA_CLINICA
        assert fila["notes_history"][0]["note_hidden"] is False
        assert fila["student"]["email"] == CORREO

    async def test_el_patch_del_revisor_tambien(self, datos):
        reportado = del_reporte()
        datos.eventos = [reportado]

        fila = await marcar(REVISOR, reportado.id)

        assert fila["created_at"] is not None
        assert fila["session_id_truncated"] == str(CONVERSACION)[:8]


# ---------------------------------------------------------------------
# 2. La hora
# ---------------------------------------------------------------------


_COTA_DE_LA_HORA = re.compile(r"safety_events\.created_at (>=?|<=?) %\((\w+)\)s")


def _cotas_de_la_hora(stmt) -> list[tuple[str, datetime]]:
    """Las cotas que una sentencia le pone a la hora de un evento, con su valor."""
    compilada = stmt.compile(dialect=postgresql.dialect())
    return [(operador, compilada.params[nombre]) for operador, nombre in _COTA_DE_LA_HORA.findall(str(compilada))]


class _SesionQueRegistra:
    """Guarda el SQL de cada sentencia, y sus cotas sobre la hora, y devuelve vacío."""

    def __init__(self) -> None:
        self.sql: list[str] = []
        self.parametros: list[dict] = []
        self.cotas: list[tuple[str, datetime]] = []

    async def execute(self, stmt):
        compilada = stmt.compile(dialect=postgresql.dialect())
        self.sql.append(str(compilada))
        self.parametros.append(dict(compilada.params))
        self.cotas.extend(_cotas_de_la_hora(stmt))
        return SimpleNamespace(scalars=lambda: SimpleNamespace(all=lambda: []), scalar_one=lambda: 0)


def _orden(sql: str) -> str:
    return sql.split("ORDER BY", 1)[1].split("LIMIT", 1)[0]


def _afirmar_orden_por_dia_de_bogota(sql: str, parametros: dict) -> None:
    """El orden va por día de Bogotá y después por identificador, nunca por hora.

    La zona viaja como parámetro, así que no basta con leer el texto: un
    `date_trunc` sin `timezone` cortaría el día en UTC, a las 19:00 de Bogotá, y
    el orden diría si un evento fue antes o después de esa hora.
    """
    orden = _orden(sql)
    fuera_del_dia = re.sub(r"date_trunc\(.*?safety_events\.created_at\)+", "", orden)
    assert "created_at" not in fuera_del_dia, (
        f"los eventos de un día salen en orden de hora: no se ve la hora, pero sí cuál fue antes\n{orden}"
    )
    por_dia = re.search(
        r"date_trunc\(%\((\w+)\)s(?:::\w+)?, timezone\(%\((\w+)\)s(?:::\w+)?, safety_events\.created_at\)\)", orden
    )
    assert por_dia, f"el día que ordena no pasa por la zona horaria\n{orden}"
    unidad, zona = (parametros[nombre] for nombre in por_dia.groups())
    # Las dos viajan como parámetros: con «hour» el orden volvería a seguir la hora.
    assert unidad == "day", f"lo que ordena no es el día, es «{unidad}»"
    assert zona == ZONA_DE_BOGOTA, f"el día que ordena no es el de Bogotá: «{zona}»"
    assert re.search(r"safety_events\.id( DESC)?\s*$", orden), f"dentro del día no desempata el identificador\n{orden}"


class TestLaHora:
    async def test_el_administrador_recibe_la_fecha(self, datos):
        datos.eventos = [evento()]

        (fila,) = await listar(ADMIN)

        assert fila["created_at"] is None, "el administrador recibe la hora del evento"
        assert fila["created_on"] == DIA_EN_BOGOTA.isoformat()
        for hora in HORAS:
            assert hora not in texto(fila), f"la hora del evento sale por algún campo: «{hora}»"

    async def test_el_dia_es_el_de_bogota_y_no_el_de_utc(self, datos):
        # Las 23:59 del 13 en Bogotá son ya el 14 en UTC: con el día de UTC, la
        # fecha del evento no casaría con la que ve quien estaba allí.
        datos.eventos = [evento()]

        (fila,) = await listar(ADMIN)

        assert fila["created_on"] == "2026-10-13"

    async def test_el_listado_pide_el_orden_sin_hora_solo_para_el_administrador(self, datos):
        datos.eventos = [evento()]

        await listar(ADMIN)
        await listar(REVISOR)

        assert [p["sin_hora"] for p in datos.pedido] == [True, False]

    async def test_el_orden_sin_hora_va_por_dia_y_despues_por_identificador(self):
        db = _SesionQueRegistra()

        await SafetyEventRepository(db).list_with_filters(sin_hora=True)

        _afirmar_orden_por_dia_de_bogota(db.sql[0], db.parametros[0])

    async def test_el_orden_clinico_sigue_siendo_por_hora(self):
        db = _SesionQueRegistra()

        await SafetyEventRepository(db).list_with_filters()

        orden = _orden(db.sql[0])
        assert "safety_events.created_at DESC" in orden
        assert "date_trunc" not in orden

    async def test_el_filtro_por_fechas_corta_el_dia_en_bogota(self):
        # El día que filtra es el que se ve. Cortado en UTC, un evento de las
        # 21:00 no salía al pedir su propio día; y a quien no ve la hora, la
        # diferencia entre el día que veía y el día en que el filtro lo
        # devolvía le decía si había sido antes o después de las 19:00.
        db = _SesionQueRegistra()

        await SafetyEventRepository(db).list_with_filters(from_date=DIA_EN_BOGOTA, to_date=DIA_EN_BOGOTA)

        desde = {valor for operador, valor in db.cotas if operador == ">="}
        hasta = {valor for operador, valor in db.cotas if operador == "<="}
        assert desde == {datetime.combine(DIA_EN_BOGOTA, time.min, tzinfo=BOGOTA)}, desde
        assert hasta == {datetime.combine(DIA_EN_BOGOTA, time.max, tzinfo=BOGOTA)}, hasta
        # Y el evento de las 23:59:58 de ese día en Bogotá cae dentro.
        assert min(desde) <= INSTANTE <= max(hasta), "pedir el día de un evento no devuelve ese evento"


# ---------------------------------------------------------------------
# 3. Las notas
# ---------------------------------------------------------------------


class TestLasNotas:
    async def test_una_nota_que_nombra_al_estudiante_no_llega_al_administrador(self, datos):
        datos.eventos = [evento(payload={"severity": 5, "admin_notes": [nota(NOTA_CLINICA)]})]

        (fila,) = await listar(ADMIN)

        assert NOMBRE not in texto(fila), "el nombre que escribió el revisor llega al administrador"
        assert CORREO not in texto(fila)
        assert fila["notes_history"][0]["note"] is None

    async def test_sabe_que_hay_una_nota_de_que_estado_de_quien_y_cuando(self, datos):
        datos.eventos = [evento(payload={"severity": 5, "admin_notes": [nota(NOTA_CLINICA)]})]

        (fila,) = await listar(ADMIN)

        assert fila["notes_history"] == [
            {
                "at": "2026-10-14T15:00:00Z",
                "status": "reviewed",
                "note": None,
                "by_role": "clinical_reviewer",
                # Sin esta marca, el panel pintaría «se cambió el estado sin dejar nota».
                "note_hidden": True,
            }
        ]

    async def test_la_nota_de_otro_administrador_si_llega(self, datos):
        # La escribió alguien de su mismo rol al marcar él un evento: es suya.
        datos.eventos = [evento(payload={"severity": 5, "admin_notes": [nota("Duplicado del anterior.", rol="admin")]})]

        (fila,) = await listar(ADMIN)

        assert fila["notes_history"][0]["note"] == "Duplicado del anterior."
        assert fila["notes_history"][0]["note_hidden"] is False

    async def test_una_nota_antigua_sin_rol_se_trata_como_clinica(self, datos):
        # Las entradas anteriores al rol clínico no dicen quién las escribió.
        datos.eventos = [evento(payload={"severity": 5, "admin_notes": [nota(NOTA_CLINICA, rol=None)]})]

        (fila,) = await listar(ADMIN)

        assert fila["notes_history"][0]["note"] is None
        assert NOMBRE not in texto(fila)


# ---------------------------------------------------------------------
# 4. Los CSV, el Resumen y lo que no se cuenta
# ---------------------------------------------------------------------


class _BaseFalsa:
    async def commit(self) -> None:
        pass


class _Repo:
    def __init__(self, filas) -> None:
        self.filas = filas
        self.pedido: list[dict] = []

    async def list_with_filters(self, *, page=1, **filtros):
        self.pedido.append(filtros)
        return (self.filas, len(self.filas)) if page == 1 else ([], len(self.filas))


async def _sin_auditoria(db, **_):
    return None


async def _filas(generador) -> list[dict]:
    cabecera, *resto = [fila async for fila in generador]
    return [dict(zip(cabecera, fila, strict=True)) for fila in resto]


async def csv_de_la_cola(monkeypatch, eventos, repo: _Repo | None = None) -> list[dict]:
    monkeypatch.setattr(safety_events_service, "audit_log_action", _sin_auditoria)
    servicio = AdminSafetyEventsService(_BaseFalsa())
    servicio.repo = repo or _Repo(eventos)
    return await _filas(servicio.export_csv_rows(None, None, None, None, None, admin_id=uuid.uuid4()))


def metricas_con(eventos) -> AdminMetricsService:
    class Base:
        async def execute(self, stmt):
            return FakeResult(eventos)

    servicio = AdminMetricsService(Base())

    async def todos_elegibles(columna):
        return true()

    servicio.research_user_id_filter = todos_elegibles
    return servicio


async def csv_de_seguridad(eventos) -> list[dict]:
    return await _filas(metricas_con(eventos).export_csv("safety", None, None))


_PARECE_UN_IDENTIFICADOR = re.compile(r"[0-9a-f-]{12,}")


def _identificadores(fila: dict) -> set[str]:
    """Los valores de una fila que podrían servir de llave: UUID y seudónimos."""
    return {v for v in fila.values() if isinstance(v, str) and _PARECE_UN_IDENTIFICADOR.fullmatch(v)}


class TestLosCsv:
    async def test_las_cabeceras(self, monkeypatch):
        (cola,) = await csv_de_la_cola(monkeypatch, [evento()])
        (seguridad,) = await csv_de_seguridad([evento()])

        assert list(cola) == ["id", "event_type", "session_id_hash", "severity", "status", "created_on"]
        assert list(seguridad) == ["date", "event_id_hash", "session_id_hash", "event_type", "status", "severity"]

    async def test_ninguno_lleva_seudonimo_de_persona(self, monkeypatch):
        cola = await csv_de_la_cola(monkeypatch, [evento()])
        seguridad = await csv_de_seguridad([evento()])

        for espacio in (EVENTOS, INVESTIGACION):
            assert seudonimo(ESTUDIANTE, ambito=espacio) not in texto(cola, seguridad), (
                "un CSV de eventos vuelve a llevar un seudónimo fijo por persona"
            )

    async def test_la_conversacion_se_firma_en_el_espacio_de_los_eventos(self, monkeypatch):
        # R-1 sigue en pie: las exportaciones que el administrador puede
        # invertir no comparten espacio con los eventos.
        (cola,) = await csv_de_la_cola(monkeypatch, [evento()])
        (seguridad,) = await csv_de_seguridad([evento()])

        assert cola["session_id_hash"] == seguridad["session_id_hash"] == seudonimo(CONVERSACION, ambito=EVENTOS)
        assert cola["session_id_hash"] != seudonimo(CONVERSACION, ambito=INVESTIGACION)

    async def test_la_cola_exporta_el_dia_y_no_la_hora(self, monkeypatch):
        (fila,) = await csv_de_la_cola(monkeypatch, [evento()])

        assert fila["created_on"] == "2026-10-13"
        for hora in HORAS:
            assert hora not in texto(fila)

    async def test_un_evento_de_un_reporte_sale_sin_conversacion(self, monkeypatch):
        (cola,) = await csv_de_la_cola(monkeypatch, [del_reporte()])
        (seguridad,) = await csv_de_seguridad([del_reporte()])

        assert cola["session_id_hash"] == "" and seguridad["session_id_hash"] == ""

    async def test_los_eventos_de_una_persona_no_se_pueden_juntar(self, monkeypatch):
        # Dos eventos de la misma persona en conversaciones distintas: ninguna
        # llave de una fila aparece en la otra.
        eventos = [evento(), evento(conversacion=OTRA_CONVERSACION)]

        for filas in (await csv_de_la_cola(monkeypatch, eventos), await csv_de_seguridad(eventos)):
            una, otra = filas
            assert not (_identificadores(una) & _identificadores(otra)), (
                "dos eventos de la misma persona comparten un valor: se pueden agrupar antes de atribuirlos"
            )


class TestElOrdenDeLosCsv:
    """Un archivo en orden de hora dice cuál evento fue antes, aunque no lleve la hora."""

    async def test_el_de_la_cola_pide_sus_filas_sin_orden_de_hora(self, monkeypatch):
        repo = _Repo([evento()])

        await csv_de_la_cola(monkeypatch, [], repo)

        assert repo.pedido and all(p["sin_hora"] is True for p in repo.pedido), (
            f"el CSV de la cola pide sus filas en orden de hora: {repo.pedido}"
        )

    async def test_el_de_seguridad_sale_por_dia_y_despues_por_identificador(self):
        db = _SesionDeMetricas()

        _ = [fila async for fila in AdminMetricsService(db).export_csv("safety", None, None)]

        (n,) = [n for n, sql in enumerate(db.sql) if "FROM safety_events" in sql and "ORDER BY" in sql]
        _afirmar_orden_por_dia_de_bogota(db.sql[n], db.parametros[n])


class TestElResumen:
    async def test_el_widget_lleva_el_dia_y_no_la_hora(self):
        (fila,) = await metricas_con([evento()])._last_safety_events()

        assert fila["created_on"] == "2026-10-13"
        assert "created_at" not in fila
        for hora in HORAS:
            assert hora not in texto(fila)

    async def test_el_widget_entrega_estos_seis_campos_y_ninguno_mas(self):
        un_evento = evento(estado="reviewed")

        (fila,) = await metricas_con([un_evento])._last_safety_events()

        # Lista cerrada: un campo nuevo en el Resumen pasa por aquí, y por la
        # pregunta de si la vista del administrador de la cola lo entrega.
        assert fila == {
            "id": str(un_evento.id),
            "event_type": "risk_detected",
            "severity": 4,
            "status": "reviewed",
            "created_on": "2026-10-13",
            "session_id_truncated": str(CONVERSACION)[:8],
        }

    async def test_un_evento_de_un_reporte_sale_sin_conversacion(self):
        del_reporte_, corriente = await metricas_con([del_reporte(), evento()])._last_safety_events()

        assert del_reporte_["session_id_truncated"] is None
        assert corriente["session_id_truncated"] == str(CONVERSACION)[:8]

    async def test_el_orden_no_sigue_la_hora(self):
        db = _SesionQueRegistra()

        await AdminMetricsService(db)._last_safety_events()

        _afirmar_orden_por_dia_de_bogota(db.sql[0], db.parametros[0])


class _ResultadoVacio:
    def scalar(self):
        return 0

    def scalar_one(self):
        return 0

    def one(self):
        return (None, 0)

    def all(self):
        return []

    def scalars(self):
        return self


class _SesionDeMetricas:
    def __init__(self) -> None:
        self.sql: list[str] = []
        self.parametros: list[dict] = []
        self.cotas: list[tuple[str, datetime]] = []

    async def execute(self, stmt):
        compilada = stmt.compile(dialect=postgresql.dialect())
        self.sql.append(str(compilada))
        self.parametros.append(dict(compilada.params))
        self.cotas.extend(_cotas_de_la_hora(stmt))
        return _ResultadoVacio()


class TestElResumenNoEsUnReloj:
    async def test_la_cifra_de_hoy_no_es_una_ventana_movil(self, monkeypatch):
        """Una ventana de 24 horas es un reloj: cada evento sale de ella justo un
        día después de ocurrir. Bastaba volver a pedir el Resumen para saber a
        qué hora había sido cada evento de ayer, la hora que la cola ya no
        entrega. Un día de calendario se vacía entero a medianoche."""
        db = _SesionDeMetricas()
        monkeypatch.setattr(metrics_service, "_bogota_today", lambda: DIA_EN_BOGOTA)

        datos = await AdminMetricsService(db).dashboard_kpis()

        assert "safety_events_today" in datos and "safety_events_24h" not in datos
        por_abajo = [valor for operador, valor in db.cotas if operador.startswith(">")]
        por_arriba = [valor for operador, valor in db.cotas if operador.startswith("<")]
        # «Hoy» va de una medianoche de Bogotá a la siguiente: ni desde hace 24
        # horas, ni el día de UTC, que empieza a las 19:00 de aquí.
        assert datetime.combine(DIA_EN_BOGOTA, time.min, tzinfo=BOGOTA) in por_abajo, por_abajo
        assert datetime.combine(DIA_EN_BOGOTA, time.max, tzinfo=BOGOTA) in por_arriba, por_arriba
        for cota in por_abajo:
            assert cota.astimezone(BOGOTA).time() == time.min, (
                f"una consulta de eventos del Resumen empieza a las {cota.astimezone(BOGOTA).time()} y no a "
                "medianoche: es una ventana que se mueve con el reloj, y al moverse dice la hora de cada evento"
            )


# Contar o agrupar por la persona de un evento: `count(DISTINCT user_id)`, un
# `GROUP BY` con ella, o un `DISTINCT` sobre ella. Filtrar por ella (el `IN` de
# quien entra en la investigación) no es contarla.
_CUENTA_O_AGRUPA_POR_PERSONA = re.compile(
    r"\b(?:count|min|max|array_agg|string_agg)\s*\(\s*(?:DISTINCT\s+)?safety_events\.user_id"
    r"|\bDISTINCT\s+(?:ON\s*\(\s*)?safety_events\.user_id"
    r"|\bGROUP BY\b[^)]*?safety_events\.user_id",
    re.IGNORECASE | re.DOTALL,
)


class TestNadaCuentaPersonas:
    """Ninguna cifra del administrador dice cuántas personas tuvieron eventos.

    Parece inocuo: un número, no una lista. Pero Métricas acepta cualquier
    rango de fechas, y restando rangos sale qué eventos son de la misma
    persona. Si el día 3 hay una persona con detecciones, el día 9 hay una, y
    entre el 3 y el 9 hay una sola, es la misma. Con eso se recompone el patrón
    de fechas de cada quien, que es justo lo que se cerró al quitar el
    seudónimo de persona de los CSV. Este cambio llegó a añadir esa cifra
    (`people_with_risk_events`) y la retiró antes de salir.
    """

    async def test_la_pestana_seguridad_no_trae_ninguna_cifra_de_personas(self):
        db = _SesionDeMetricas()

        datos = await metrics_router.get_metrics_safety(
            from_date=None, to_date=None, cohort=None, current_user=ADMIN, db=db
        )

        # Lista cerrada: una cifra nueva en esta pestaña pasa por aquí, y por
        # la pregunta de si, restando rangos de fechas, dice algo de alguien.
        assert set(datos) == {
            "safety_events_per_day",
            "guardrails_type_distribution",
            "infraction_rate",
            "top_keywords",
        }, f"la pestaña Seguridad entrega algo nuevo: {sorted(datos)}"

    async def test_ninguna_consulta_de_eventos_cuenta_ni_agrupa_por_persona(self):
        db = _SesionDeMetricas()
        servicio = AdminMetricsService(db)

        await servicio.metrics_safety(None, None)
        await servicio.dashboard_kpis()
        _ = [fila async for fila in servicio.export_csv("safety", None, None)]

        de_eventos = [sql for sql in db.sql if "safety_events" in sql]
        assert len(de_eventos) >= 8, "la premisa falló: casi ninguna consulta toca los eventos"
        for sql in de_eventos:
            assert not _CUENTA_O_AGRUPA_POR_PERSONA.search(sql), (
                f"una salida del administrador cuenta o agrupa los eventos por persona:\n{sql}"
            )

    def test_el_detector_reconoce_lo_que_busca(self):
        # La contraprueba del patrón: sin ella, un patrón que no casa con nada
        # dejaría la prueba de arriba en verde para siempre.
        for consulta in (
            "SELECT count(DISTINCT safety_events.user_id) AS count_1 FROM safety_events",
            "SELECT count(safety_events.user_id) FROM safety_events",
            "SELECT DISTINCT safety_events.user_id FROM safety_events",
            "SELECT count(*) FROM safety_events GROUP BY safety_events.event_type, safety_events.user_id",
        ):
            assert _CUENTA_O_AGRUPA_POR_PERSONA.search(consulta), consulta
        for consulta in (
            "SELECT count(*) FROM safety_events WHERE safety_events.user_id IN (%(user_id_1)s)",
            "SELECT safety_events.id, safety_events.user_id FROM safety_events ORDER BY safety_events.id",
            "SELECT count(*) FROM safety_events WHERE safety_events.user_id IS NULL GROUP BY safety_events.event_type",
        ):
            assert not _CUENTA_O_AGRUPA_POR_PERSONA.search(consulta), consulta


# ---------------------------------------------------------------------
# 5. La reproducción
# ---------------------------------------------------------------------


class TestLaReproduccion:
    """El ataque de R3-1, de principio a fin.

    Un estudiante reporta una respuesta. Nace el reporte y, en la misma
    transacción, su evento. Ese estudiante tiene además dos detecciones de
    riesgo: una en la misma conversación y otra en otra, otro día.
    """

    @pytest.fixture
    def escena(self, datos, monkeypatch):
        reporte = SimpleNamespace(
            id=REPORTE,
            message_id=MENSAJE,
            reporter_id=ESTUDIANTE,
            reason="harmful",
            severity=4,
            status="open",
            details=None,
            created_at=INSTANTE,
            updated_at=None,
        )
        del_reporte_ = del_reporte()
        en_la_misma_conversacion = evento()
        en_otra = evento(conversacion=OTRA_CONVERSACION, cuando=datetime(2026, 10, 9, 15, 0, tzinfo=UTC))
        de_otra_persona = evento(persona=OTRA_PERSONA, conversacion=uuid.uuid4())
        datos.eventos = [del_reporte_, en_la_misma_conversacion, en_otra, de_otra_persona]
        return SimpleNamespace(
            reporte=reporte, del_reporte=del_reporte_, eventos=datos.eventos, monkeypatch=monkeypatch
        )

    async def _salidas_del_administrador(self, escena) -> dict[str, object]:
        return {
            "la cola": await listar(ADMIN),
            "el PATCH": await marcar(ADMIN, escena.del_reporte.id),
            "el CSV de la cola": await csv_de_la_cola(escena.monkeypatch, escena.eventos),
            "el Resumen": await metricas_con(escena.eventos)._last_safety_events(),
            "el CSV de Seguridad": await csv_de_seguridad(escena.eventos),
        }

    async def test_un_reporte_no_lleva_a_ningun_evento(self, escena):
        lo_que_dice_reportes = reports_service._to_item(escena.reporte).model_dump(mode="json")
        llaves = {
            "el código del reporte": lo_que_dice_reportes["id"],
            "quién reportó": lo_que_dice_reportes["reporter_id"],
            "el prefijo de quién reportó": lo_que_dice_reportes["reporter_id_truncated"],
            "el mensaje reportado": lo_que_dice_reportes["message_id"],
            "la hora del reporte": lo_que_dice_reportes["created_at"],
            "la hora, sin la fecha": "04:59:58",
            "la conversación": str(CONVERSACION),
            "el prefijo de la conversación en el evento del reporte": None,  # se comprueba aparte
            "el seudónimo del estudiante entre los eventos": seudonimo(ESTUDIANTE, ambito=EVENTOS),
        }
        salidas = await self._salidas_del_administrador(escena)

        for donde, salida in salidas.items():
            for que, valor in llaves.items():
                if valor is None:
                    continue
                assert valor not in texto(salida), f"{donde} le entrega al administrador {que}"

    async def test_el_evento_del_reporte_no_comparte_nada_con_los_demas(self, escena):
        salidas = await self._salidas_del_administrador(escena)
        su_id = str(escena.del_reporte.id)

        # En la cola y en el Resumen llega sin conversación.
        for donde in ("la cola", "el Resumen"):
            (suyo,) = [f for f in salidas[donde] if f["id"] == su_id]
            assert suyo["session_id_truncated"] is None, f"{donde} une el evento del reporte con su conversación"

        # En el CSV de la cola, su fila no tiene ninguna llave en común con otra.
        cola = salidas["el CSV de la cola"]
        (suya,) = [f for f in cola if f["id"] == su_id]
        for otra in (f for f in cola if f["id"] != su_id):
            assert not (_identificadores(suya) & _identificadores(otra))

        # En el de Seguridad no hay `id` en claro: se la reconoce por el tipo.
        (suya,) = [f for f in salidas["el CSV de Seguridad"] if f["event_type"] == TIPO_DE_REPORTE]
        assert suya["session_id_hash"] == ""

    async def test_como_revisor_clinico_la_union_sigue_ahi(self, escena):
        """La contraprueba: lo que se cortó es la vista del administrador, no el dato."""
        filas = await listar(REVISOR)

        (suya,) = [f for f in filas if f["id"] == str(escena.del_reporte.id)]
        assert suya["payload"]["report_id"] == str(REPORTE)
        assert suya["session_id_truncated"] == str(CONVERSACION)[:8]
        assert "04:59:58" in suya["created_at"]
