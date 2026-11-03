"""Las escrituras de la sesión no se pisan entre peticiones (ARQ2-02).

Qué protege. Un turno del chat carga la sesión al empezar y espera al modelo:
segundos en caliente, minutos en frío. En ese rato el estudiante puede ajustar
su check-in o renombrar la conversación desde otra petición. Hasta el
2026-09-26 el turno escribía después sobre su foto vieja:

- `_anotar_turno_fallido` copiaba el `meta` de la sesión que cargó al empezar
  y lo escribía entero: un ajuste del check-in hecho en medio desaparecía, y
  con él el rastro (`checkin_original`, `checkin_ediciones`) que la tesis
  necesita para saber qué sesiones se editaron.
- El ajuste del check-in hacía lo mismo en sentido contrario: borraba un turno
  fallido anotado entre su carga y su escritura.
- El título automático miraba `topic_hint` en el objeto cargado al empezar el
  turno y escribía sin condición: pisaba un nombre puesto a mano durante la
  primera respuesta.

Cómo lo mira. Con el `SessionRepository` REAL —su SQL es lo que se prueba—
sobre una base falsa que imita lo que importa de SQLAlchemy: cada petición
tiene su propio mapa de identidad y carga su propia copia de la fila; `flush()`
escribe solo las columnas que cambiaron, como el UPDATE real; una lectura con
`populate_existing` refresca el objeto con lo que hay en la base, y sin esa
opción devuelve el objeto que ya estaba cargado, viejo; y el WHERE de un UPDATE
se evalúa de verdad, `IS NULL` incluido. El bloqueo de fila (`FOR UPDATE`) no
lo puede imitar ningún doble: la carrera real se prueba contra PostgreSQL en
`tests/postgres/test_sesion_atomica_en_postgres.py`.

La escritura intermedia se provoca desde dentro del propio turno: el modelo
falso, mientras «genera», lanza la otra petición.
"""

from __future__ import annotations

import copy
import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

from sqlalchemy.sql import Select, Update, operators
from sqlalchemy.sql.elements import BinaryExpression, BindParameter, BooleanClauseList, Grouping, Null

from app.models.session import Session
from app.repositories.session_repository import SessionRepository
from app.services.chat_service import ChatService
from tests.support import eventos_del_chat

DUENO = uuid.uuid4()
PAYLOAD_INICIAL = {"mood": 3, "energy": 2}
PAYLOAD_AJUSTADO = {"mood": 7, "energy": 3}
TITULO_AUTOMATICO = "Agotamiento académico"
NOMBRE_MANUAL = "Mi semana de parciales"

COLUMNAS = [c.key for c in Session.__table__.columns]


# ---------------------------------------------------------------------
# La base falsa
# ---------------------------------------------------------------------


def _columnas(objeto) -> dict:
    return {clave: copy.deepcopy(getattr(objeto, clave, None)) for clave in COLUMNAS}


def _valor(expr, fila: dict):
    if isinstance(expr, BindParameter):
        return expr.value
    if isinstance(expr, Null):
        return None
    clave = getattr(expr, "key", None)
    if getattr(expr, "table", None) is Session.__table__ and clave in fila:
        return fila[clave]
    raise NotImplementedError(f"la base falsa no sabe evaluar {type(expr).__name__}: actualízala")


def _cumple(expr, fila: dict) -> bool:
    """¿Cumple la fila el WHERE? `=`, `AND` e `IS NULL`, con la semántica de SQL."""
    if expr is None:
        return True
    if isinstance(expr, Grouping):
        return _cumple(expr.element, fila)
    if isinstance(expr, BooleanClauseList) and expr.operator is operators.and_:
        return all(_cumple(c, fila) for c in expr.clauses)
    if isinstance(expr, BinaryExpression) and expr.operator is operators.eq:
        izquierda, derecha = _valor(expr.left, fila), _valor(expr.right, fila)
        return izquierda is not None and derecha is not None and izquierda == derecha
    if isinstance(expr, BinaryExpression) and expr.operator is operators.is_:
        return _valor(expr.left, fila) is None
    raise NotImplementedError(f"la base falsa no sabe evaluar {type(expr).__name__}: actualízala")


class Resultado:
    def __init__(self, objetos: list, rowcount: int = 0) -> None:
        self._objetos = objetos
        self.rowcount = rowcount

    def scalar_one_or_none(self):
        assert len(self._objetos) <= 1, f"scalar_one_or_none() con {len(self._objetos)} filas"
        return self._objetos[0] if self._objetos else None


class Base:
    """Las filas de `sessions` tal como están en la base, compartidas por todas las peticiones."""

    def __init__(self, sesion: Session) -> None:
        self.filas: dict[uuid.UUID, dict] = {sesion.id: _columnas(sesion)}

    def fila(self, session_id: uuid.UUID) -> dict:
        return self.filas[session_id]


class SesionDeUnaPeticion:
    """La `AsyncSession` de una petición, con lo que la prueba necesita de ella."""

    def __init__(self, base: Base) -> None:
        self.base = base
        self.mapa: dict[uuid.UUID, Session] = {}
        self.cargado: dict[uuid.UUID, dict] = {}
        self.commit_count = 0
        # Lo que ocurre en OTRA petición justo después de que esta cargue la
        # sesión por primera vez: la escritura intermedia.
        self.al_cargar: Callable[[], Awaitable[None]] | None = None

    def _poner(self, objeto: Session, fila: dict) -> None:
        for clave, valor in fila.items():
            setattr(objeto, clave, copy.deepcopy(valor))
        self.cargado[objeto.id] = _columnas(objeto)

    async def execute(self, stmt):
        if isinstance(stmt, Update):
            valores = {
                getattr(k, "key", k): (v.value if isinstance(v, BindParameter) else v) for k, v in stmt._values.items()
            }
            afectadas = [fila for fila in self.base.filas.values() if _cumple(stmt.whereclause, fila)]
            for fila in afectadas:
                fila.update(copy.deepcopy(valores))
            return Resultado([], rowcount=len(afectadas))
        assert isinstance(stmt, Select), f"la base falsa no sirve {type(stmt).__name__}"
        refrescar = stmt.get_execution_options().get("populate_existing", False)
        objetos = []
        for session_id, fila in self.base.filas.items():
            if not _cumple(stmt.whereclause, fila):
                continue
            objeto = self.mapa.get(session_id)
            if objeto is None:
                objeto = Session()
                self.mapa[session_id] = objeto
                self._poner(objeto, fila)
            elif refrescar:
                self._poner(objeto, fila)
            objetos.append(objeto)
        if self.al_cargar is not None:
            pendiente, self.al_cargar = self.al_cargar, None
            await pendiente()
        return Resultado(objetos)

    async def flush(self) -> None:
        # Como el UPDATE de SQLAlchemy: solo las columnas que cambiaron.
        for session_id, objeto in self.mapa.items():
            actual = _columnas(objeto)
            cambios = {k: v for k, v in actual.items() if v != self.cargado[session_id][k]}
            self.base.filas[session_id].update(copy.deepcopy(cambios))
            self.cargado[session_id] = actual

    async def refresh(self, objeto: Session) -> None:
        self._poner(objeto, self.base.filas[objeto.id])

    async def commit(self) -> None:
        self.commit_count += 1

    async def rollback(self) -> None:
        pass


# ---------------------------------------------------------------------
# El resto del chat, en dobles mínimos
# ---------------------------------------------------------------------


class RepoDeMensajes:
    def __init__(self, db: SesionDeUnaPeticion, del_estudiante: int = 0) -> None:
        self.db = db
        self.creados: list = []
        self.del_estudiante = del_estudiante

    async def create(self, **campos):
        mensaje = SimpleNamespace(id=uuid.uuid4(), created_at=datetime.now(UTC), **campos)
        self.creados.append(mensaje)
        return mensaje

    async def get_recent_context(self, session_id, limit: int):
        return list(self.creados)

    async def count_user_messages(self, session_id) -> int:
        return self.del_estudiante


class RepoDePreferencias:
    def __init__(self, save_history: bool) -> None:
        self.prefs = SimpleNamespace(save_history=save_history, checkin_enabled=True)

    async def get_by_user_id(self, user_id):
        return self.prefs


class ModeloQueFalla:
    """Mientras «genera», lanza la otra petición; después falla sin haber dicho nada."""

    model_name = "modelo-de-prueba"

    def __init__(self, en_medio: Callable[[], Awaitable[None]]) -> None:
        self.en_medio = en_medio

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None):
        await self.en_medio()
        raise ValueError("LLM_ERROR: conexión cortada")
        yield  # pragma: no cover — lo hace generador


class ModeloQueRenombraEnMedio:
    """Responde en dos trozos y, entre uno y otro, el estudiante renombra la conversación."""

    model_name = "modelo-de-prueba"

    def __init__(self, en_medio: Callable[[], Awaitable[None]]) -> None:
        self.en_medio = en_medio
        self.llamadas = 0

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None):
        self.llamadas += 1
        if self.llamadas == 1:
            yield "Te "
            await self.en_medio()
            yield "escucho."
        else:
            yield TITULO_AUTOMATICO


def hacer_sesion(*, topic_hint: str | None = None, meta: dict | None = None, con_checkin: bool = True) -> Session:
    ahora = datetime.now(UTC)
    return Session(
        id=uuid.uuid4(),
        user_id=DUENO,
        started_at=ahora - timedelta(minutes=10),
        ended_at=None,
        topic_hint=topic_hint,
        meta=meta,
        checkin_opt_in=True,
        checkin_payload=dict(PAYLOAD_INICIAL) if con_checkin else None,
        checkin_completed_at=(ahora - timedelta(minutes=9)) if con_checkin else None,
        avatar_used=False,
        hidden_at=None,
        hidden_reason=None,
    )


def peticion(base: Base, *, llm=None, save_history: bool = True, del_estudiante: int = 0) -> SimpleNamespace:
    """Una petición con su propia sesión de base de datos, cableada como en el router."""
    db = SesionDeUnaPeticion(base)
    servicio = ChatService(
        session_repo=SessionRepository(db),
        message_repo=RepoDeMensajes(db, del_estudiante),
        preference_repo=RepoDePreferencias(save_history),
        llm=llm,
        guardrails=None,
        provider_name="generic",
    )
    return SimpleNamespace(db=db, servicio=servicio)


async def eventos(servicio: ChatService, sesion_id: uuid.UUID) -> list[dict]:
    return await eventos_del_chat(servicio.send_message(sesion_id, DUENO, "Hoy no pude dormir"))


# ---------------------------------------------------------------------
# Las tres escrituras
# ---------------------------------------------------------------------


async def test_un_turno_fallido_no_borra_el_ajuste_del_checkin():
    sesion = hacer_sesion()
    base = Base(sesion)

    async def el_estudiante_ajusta_el_checkin():
        await peticion(base).servicio.update_checkin(sesion.id, DUENO, PAYLOAD_AJUSTADO)

    turno = peticion(base, llm=ModeloQueFalla(el_estudiante_ajusta_el_checkin))
    salida = await eventos(turno.servicio, sesion.id)

    assert "error" in salida[-1], "el turno no falló: la prueba no llegó a anotar nada"
    meta = base.fila(sesion.id)["meta"] or {}
    assert meta.get("checkin_ediciones"), "el turno fallido borró el ajuste del check-in que se hizo en medio"
    assert meta["checkin_ediciones"][-1]["anterior"] == PAYLOAD_INICIAL
    assert meta.get("checkin_original") == PAYLOAD_INICIAL
    assert meta.get("turnos_sin_respuesta"), "el turno fallido no quedó anotado"
    assert base.fila(sesion.id)["checkin_payload"] == PAYLOAD_AJUSTADO


async def test_un_ajuste_del_checkin_no_borra_un_turno_fallido():
    sesion = hacer_sesion()
    base = Base(sesion)
    ajuste = peticion(base)

    async def otro_turno_falla_en_medio():
        # Otra petición —un turno del chat— anota su fallo después de que el
        # ajuste cargara la sesión y antes de que la escriba.
        otro = peticion(base)
        cargada = await otro.servicio.session_repo.get_by_id(sesion.id)
        await otro.servicio._anotar_turno_fallido(cargada, err_class="ValueError")

    ajuste.db.al_cargar = otro_turno_falla_en_medio
    await ajuste.servicio.update_checkin(sesion.id, DUENO, PAYLOAD_AJUSTADO)

    meta = base.fila(sesion.id)["meta"] or {}
    assert meta.get("turnos_sin_respuesta"), "el ajuste del check-in borró un turno fallido anotado en medio"
    assert meta.get("checkin_ediciones"), "el ajuste no dejó su rastro"
    assert base.fila(sesion.id)["checkin_payload"] == PAYLOAD_AJUSTADO


async def test_un_checkin_tardio_no_borra_un_turno_fallido():
    """La otra escritura de `meta` del check-in: la marca de que llegó tarde.

    El estudiante empezó a escribir sin check-in y lo responde después; en
    medio, un turno suyo falla. La marca `checkin_tardio` separa en el análisis
    un pretest tomado durante el tratamiento, y el turno fallido es el único
    rastro de una respuesta que no llegó: tienen que quedar los dos.
    """
    sesion = hacer_sesion(con_checkin=False)
    base = Base(sesion)
    tardio = peticion(base, del_estudiante=2)

    async def otro_turno_falla_en_medio():
        otro = peticion(base)
        cargada = await otro.servicio.session_repo.get_by_id(sesion.id)
        await otro.servicio._anotar_turno_fallido(cargada, err_class="ValueError")

    tardio.db.al_cargar = otro_turno_falla_en_medio
    await tardio.servicio.update_checkin(sesion.id, DUENO, PAYLOAD_AJUSTADO)

    meta = base.fila(sesion.id)["meta"] or {}
    assert meta.get("turnos_sin_respuesta"), "marcar el check-in como tardío borró un turno fallido anotado en medio"
    assert meta.get("checkin_tardio") is True, "el check-in tardío no quedó marcado"
    assert base.fila(sesion.id)["checkin_completed_at"] is not None


async def test_el_titulo_automatico_no_pisa_uno_manual():
    sesion = hacer_sesion(topic_hint=None)
    base = Base(sesion)

    async def el_estudiante_la_renombra():
        await peticion(base).servicio.rename_session(sesion.id, DUENO, NOMBRE_MANUAL)

    llm = ModeloQueRenombraEnMedio(el_estudiante_la_renombra)
    turno = peticion(base, llm=llm)
    salida = await eventos(turno.servicio, sesion.id)

    assert llm.llamadas == 2, "no se llegó a pedir el título: la prueba no midió nada"
    assert base.fila(sesion.id)["topic_hint"] == NOMBRE_MANUAL, (
        "el título automático pisó el nombre que el estudiante puso durante la primera respuesta"
    )
    assert "topic_hint" not in salida[-1], "el cierre anunció un título que no se guardó"


async def test_sin_nadie_en_medio_el_titulo_automatico_se_pone():
    """El contrapunto: sin esto, el arreglo podría ser «no titular nunca»."""
    sesion = hacer_sesion(topic_hint=None)
    base = Base(sesion)

    async def nada():
        return None

    turno = peticion(base, llm=ModeloQueRenombraEnMedio(nada))
    salida = await eventos(turno.servicio, sesion.id)

    assert base.fila(sesion.id)["topic_hint"] == TITULO_AUTOMATICO
    assert salida[-1].get("topic_hint") == TITULO_AUTOMATICO
