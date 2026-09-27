"""Ninguna transacción sigue abierta mientras el modelo genera (R2-5 / PER2-01 / PER2-02).

Qué protege. Una transacción abierta es una conexión del pool retenida: la
sesión de SQLAlchemy la toma en la primera lectura y no la devuelve hasta el
siguiente `commit()` o `rollback()`. El chat leía la sesión, las preferencias,
el contexto y las líneas de crisis y se quedaba esperando al modelo —segundos
en caliente, hasta minuto y medio en frío— con la conexión `idle in
transaction`. Con el pool de producción (5 + 10) la 16.ª petición simultánea
moría a los 30 s, y como el pool es uno solo caían con ella el inicio de sesión
y `/llm/health` (`docs/AUDITORIA_CODIGO_2026-09-24.md`, §3). El chequeo de
Railway, `/api/v1/health`, no toca la base y no caía.

Cómo lo mira. No comprueba en qué línea está el `commit()`, sino el estado de
la transacción mientras el modelo genera: el proveedor falso responde en varios
trozos y lo anota al empezar y cada vez que el servicio le pide el siguiente.
Así la prueba sigue valiendo aunque el código se reordene, y falla si alguien
añade una lectura entre el `commit()` y el modelo o dentro del bucle que recibe
los trozos.

Montaje, sin base de datos como el resto de la suite: el `ChatService` corre con
los repositorios REALES sobre una sola `FakeAsyncSession` (`tests/support.py`),
cableados igual que en `session_router._get_chat_service`, y las peticiones
entran por las funciones del router, que leen la base antes de abrir el stream.
Con dobles de repositorio, una lectura nueva en uno de ellos no pasaría por la
sesión y la prueba no la vería.
"""

from __future__ import annotations

import time
from types import SimpleNamespace
from typing import Any

import pytest

from app.models.message import Message
from app.models.preference import Preference
from app.models.session import Session
from app.models.system_config import SystemConfig
from app.repositories.message_repository import MessageRepository
from app.repositories.preference_repository import PreferenceRepository
from app.repositories.safety_event_repository import SafetyEventRepository
from app.repositories.session_repository import SessionRepository
from app.repositories.system_config_repository import SystemConfigRepository
from app.routers import llm_health_router, session_router
from app.schemas.chat import SendMessageRequest
from app.services.chat_service import ChatService
from app.services.guardrails_service import GuardrailsService
from app.services.llm.prompts import SESSION_TITLE_SYSTEM_PROMPT
from tests.support import FakeAsyncSession, FakeResult, make_user
from tests.test_send_message_status import make_session

MENSAJE = "Hoy tuve un día largo en la universidad y quería contártelo."
CHECKIN = {"mood": 5, "energy": 2, "stress": 3, "focus": ["Academico", "Futuro"]}
# La respuesta del modelo falso, en trozos: entre uno y otro el servicio procesa
# el anterior, y ahí es donde una lectura de la base reabriría la transacción.
TROZOS = ["Te ", "escucho. ", "Cuéntame un poco más."]


class BaseDeLaPeticion(FakeAsyncSession):
    """La sesión de base de datos de una petición, con las filas que el chat lee.

    `FakeAsyncSession` ya sabe si hay una transacción abierta; esta además
    responde a las consultas del chat para que corran los repositorios reales.
    Una consulta sobre otra tabla falla ruidosamente en vez de devolver algo
    inventado.
    """

    def __init__(
        self,
        *,
        sesion: Session | None = None,
        preferencias: Preference | None = None,
        config: list[SystemConfig] | None = None,
    ) -> None:
        super().__init__()
        self.sesion = sesion
        self.preferencias = preferencias
        self.config = list(config or [])

    async def execute(self, stmt: Any) -> FakeResult:
        await super().execute(stmt)  # abre la transacción y guarda la sentencia, como la real
        entidad = stmt.column_descriptions[0]["entity"]
        if entidad is Session:
            return FakeResult([self.sesion] if self.sesion is not None else [])
        if entidad is Preference:
            return FakeResult([self.preferencias] if self.preferencias is not None else [])
        if entidad is Message:
            return FakeResult([fila for fila in self.added if isinstance(fila, Message)])
        if entidad is SystemConfig:
            return FakeResult(self.config)
        raise NotImplementedError(f"el doble no sirve consultas sobre {entidad}: actualízalo")


class ModeloQueMiraLaBase:
    """Proveedor falso que anota, en cada paso de la respuesta, si había una transacción abierta.

    El cuerpo de un generador asíncrono solo corre cuando alguien le pide el
    siguiente trozo. Así, la primera anotación cae justo cuando el servicio
    empieza a esperar al modelo, que es la espera larga; cada una de las
    siguientes, cuando vuelve a pedirle tras procesar el trozo anterior; y la
    última, cuando pide uno más y la respuesta se acaba. Una respuesta de N
    trozos deja N + 1 anotaciones.
    """

    def __init__(self, base: FakeAsyncSession) -> None:
        self.base = base
        self.llamadas: list[dict] = []

    async def generate_stream(
        self,
        messages: list[dict],
        system_prompt: str,
        config: dict | None = None,
        usage_sink: dict | None = None,
    ):
        pasos: list[bool] = []
        self.llamadas.append({"system_prompt": system_prompt, "transaccion_en_cada_paso": pasos})
        for trozo in TROZOS:
            pasos.append(self.base.transaccion_abierta)
            yield trozo
        pasos.append(self.base.transaccion_abierta)


def montar(*, save_history: bool, con_nombre: bool = True, checkin: dict | None = None) -> SimpleNamespace:
    usuario = make_user()
    sesion = make_session(usuario.id)
    # Con nombre puesto, `_maybe_title_session` no vuelve a llamar al modelo.
    sesion.topic_hint = "Conversación previa" if con_nombre else None
    sesion.checkin_payload = checkin
    base = BaseDeLaPeticion(
        sesion=sesion,
        preferencias=Preference(user_id=usuario.id, save_history=save_history, checkin_enabled=True),
    )
    modelo = ModeloQueMiraLaBase(base)
    # Como `session_router._get_chat_service`: una sola sesión de base para toda
    # la petición, y los guardrails y las líneas de crisis leyendo del mismo
    # repositorio de configuración.
    config_repo = SystemConfigRepository(base)
    servicio = ChatService(
        session_repo=SessionRepository(base),
        message_repo=MessageRepository(base),
        preference_repo=PreferenceRepository(base),
        llm=modelo,
        guardrails=GuardrailsService(config_repo=config_repo, event_repo=SafetyEventRepository(base)),
        provider_name="mabel_gemma4",
        config_repo=config_repo,
    )
    return SimpleNamespace(usuario=usuario, sesion=sesion, base=base, modelo=modelo, servicio=servicio)


async def enviar(h: SimpleNamespace) -> list[str]:
    """Envía un mensaje por el router y consume el stream entero."""
    respuesta = await session_router.send_message(
        session_id=h.sesion.id,
        body=SendMessageRequest(content=MENSAJE),
        current_user=h.usuario,
        service=h.servicio,
    )
    return [trozo async for trozo in respuesta.body_iterator]


def mensajes_guardados(h: SimpleNamespace) -> list[Message]:
    return [fila for fila in h.base.added if isinstance(fila, Message)]


def respuesta_del_turno(h: SimpleNamespace) -> dict:
    """La llamada al modelo que responde al estudiante (no la del título)."""
    turnos = [ll for ll in h.modelo.llamadas if ll["system_prompt"] != SESSION_TITLE_SYSTEM_PROMPT]
    assert len(turnos) == 1, f"se esperaba una llamada al modelo para responder y hubo {len(turnos)}"
    return turnos[0]


RETENIDA = (
    "el modelo empezó a generar con una transacción abierta: en producción es una conexión "
    "del pool retenida (idle in transaction) durante toda la respuesta"
)
REABIERTA = (
    "se abrió una transacción mientras el modelo generaba: en producción, la conexión queda "
    "retenida (idle in transaction) el resto de la respuesta"
)


def sin_transaccion_mientras_genera(llamada: dict) -> None:
    """La transacción estaba cerrada al empezar la respuesta y siguió cerrada en todos los trozos."""
    pasos = llamada["transaccion_en_cada_paso"]
    assert len(pasos) == len(TROZOS) + 1, (
        f"la respuesta no se consumió entera ({len(pasos)} pasos de {len(TROZOS) + 1}): la prueba no midió todos "
        "los trozos"
    )
    assert pasos[0] is False, RETENIDA
    assert not any(pasos[1:]), f"{REABIERTA} (paso a paso: {pasos})"


async def test_send_message_con_historial_suelta_la_conexion():
    h = montar(save_history=True)

    eventos = await enviar(h)

    assert any('"done": true' in e for e in eventos), "el turno no llegó a cerrarse"
    # Que de verdad se recorrió la rama con historial: el mensaje del estudiante
    # y la respuesta quedaron guardados.
    assert [m.role for m in mensajes_guardados(h)] == ["user", "assistant"]
    sin_transaccion_mientras_genera(respuesta_del_turno(h))


async def test_send_message_sin_historial_suelta_la_conexion():
    h = montar(save_history=False)

    eventos = await enviar(h)

    assert any('"done": true' in e for e in eventos), "el turno no llegó a cerrarse"
    # La rama sin historial no escribe nada: aquí no había ningún `commit()`
    # antes del modelo, y la transacción de las lecturas duraba todo el stream.
    assert mensajes_guardados(h) == []
    sin_transaccion_mientras_genera(respuesta_del_turno(h))


@pytest.mark.parametrize("save_history", [True, False], ids=["con-historial", "sin-historial"])
async def test_el_saludo_suelta_la_conexion(save_history):
    """Con historial y sin él: el `commit()` del saludo no depende de `save_history`.

    Sin historial el saludo no escribe nada, así que meter ese `commit()` dentro
    de un `if save_history:` parecería inocuo, y dejaría a la mitad de los
    estudiantes esperando al modelo con la conexión retenida (M3b del diseño).
    """
    h = montar(save_history=save_history, checkin=CHECKIN)

    resultado = await session_router.generate_greeting(
        session_id=h.sesion.id,
        voice_mode=False,
        current_user=h.usuario,
        service=h.servicio,
    )

    assert resultado["greeting"] is not None, "no se generó el saludo"
    # Que se recorrió la rama pedida: con historial el saludo se guarda; sin él, no.
    assert [m.role for m in mensajes_guardados(h)] == (["assistant"] if save_history else [])
    assert len(h.modelo.llamadas) == 1
    sin_transaccion_mientras_genera(h.modelo.llamadas[0])


async def test_el_titulado_no_retiene_conexion():
    """El titulado ya llegaba sin transacción (PER-10): esto evita que deje de hacerlo."""
    h = montar(save_history=True, con_nombre=False)

    await enviar(h)

    titulado = [ll for ll in h.modelo.llamadas if ll["system_prompt"] == SESSION_TITLE_SYSTEM_PROMPT]
    assert len(titulado) == 1, "no se llegó a pedir el título: la prueba no midió nada"
    sin_transaccion_mientras_genera(titulado[0])


async def test_llm_health_suelta_la_conexion_antes_del_ping(monkeypatch):
    base = BaseDeLaPeticion(config=[SystemConfig(key="llm_provider_active", value="mabel_gemma4")])
    # Caché vencida: ninguna entrada para el proveedor activo.
    monkeypatch.setattr(llm_health_router, "_health_cache", {})
    al_empezar_el_ping: list[bool] = []

    async def ping(provider: str) -> dict:
        al_empezar_el_ping.append(base.transaccion_abierta)
        return {"status": "warm", "elapsed_ms": 1, "provider": provider}

    monkeypatch.setattr(llm_health_router, "_do_ping", ping)

    respuesta = await llm_health_router.llm_health(current_user=make_user(), db=base)

    assert respuesta["status"] == "warm"
    assert al_empezar_el_ping, "no se llegó a hacer el ping: la caché no estaba vencida"
    assert al_empezar_el_ping == [False], (
        "el ping al proveedor empezó con una transacción abierta: cada sondeo de /llm/health retiene una "
        "conexión del pool hasta 15 s, y durante un arranque en frío se lleva el pool entero"
    )


async def test_llm_health_suelta_la_conexion_con_la_cache_fresca(monkeypatch):
    """El otro camino: responder desde la caché también sale sin transacción.

    Un `commit()` puesto solo delante del ping pasaría la prueba anterior y
    dejaría este camino con la conexión retenida hasta que la dependencia cierra
    la sesión (M4b del diseño).
    """
    base = BaseDeLaPeticion(config=[SystemConfig(key="llm_provider_active", value="mabel_gemma4")])
    # Caché fresca: el proveedor activo tiene una respuesta de hace un instante.
    cache = {
        "mabel_gemma4": {
            "payload": {"status": "warm", "elapsed_ms": 1, "provider": "mabel_gemma4"},
            "fetched_at": time.monotonic(),
        }
    }
    monkeypatch.setattr(llm_health_router, "_health_cache", cache)
    pings: list[str] = []

    async def ping(provider: str) -> dict:
        pings.append(provider)
        return {"status": "warm", "elapsed_ms": 1, "provider": provider}

    monkeypatch.setattr(llm_health_router, "_do_ping", ping)

    respuesta = await llm_health_router.llm_health(current_user=make_user(), db=base)

    assert respuesta.get("cached") is True and pings == [], "no respondió desde la caché: la prueba no midió ese camino"
    assert base.transaccion_abierta is False, (
        "/llm/health respondió desde la caché con una transacción abierta: la conexión sigue retenida hasta que "
        "la dependencia cierra la sesión"
    )
    assert base.commit_count == 1, f"se esperaba un solo commit() y hubo {base.commit_count}"
