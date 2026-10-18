"""«Reintentar» un turno que se quedó sin respuesta no lo duplica (P01, cambio `pulido-del-estudiante`).

Cuando Mabel deja un turno sin respuesta —el proveedor falla, la respuesta se
corta o sale vacía, o se cae la conexión—, el estudiante ve en el hilo un
aviso con «Reintentar». El mensaje ya llegó al servidor una vez:

- **con historial**, está guardado. Reenviarlo como un mensaje nuevo lo
  guardaba dos veces, y el modelo lo leía dos veces seguidas en su contexto;
- **sin historial**, no se guarda, pero el cierre con error trajo su firma
  (`firma_usuario`), y el hilo del cliente lo manda firmado como contexto.
  Reenviarlo como mensaje nuevo, con él ya en el contexto, también se lo
  ponía dos veces al modelo.

Con `reintento: true`, el servidor reconoce el turno: si el último mensaje que
conoce (guardado, o firmado al final del contexto) es este mismo, del
estudiante y sin respuesta, lo responde sin guardarlo otra vez ni repetirlo en
el contexto. Y no lo vuelve a pasar por el filtro de riesgo: ya lo pasó en el
primer intento, y un turno deja como mucho un evento. Si con historial la
respuesta ya estaba guardada (la conexión se cortó justo después), la entrega
tal cual, sin llamar al modelo. Un `reintento` que no corresponde al último
turno se trata como un mensaje nuevo.

Sin base de datos, como el resto de la suite: el `ChatService` real con
dobles mínimos, y los guardrails reales de `make_guardrails`.
"""

from __future__ import annotations

import hashlib
import json
import uuid
from collections.abc import AsyncGenerator
from datetime import UTC, datetime
from types import SimpleNamespace

from app.core.firma_de_turnos import firmar_turno
from app.models.session import Session
from app.schemas.chat import SendMessageRequest
from app.services.chat_service import ChatService

MENSAJE = "Hoy no me concentro en nada y me siento muy cansada."
RESPUESTA = "Suena agotador. ¿Desde cuándo te sientes así?"


class _Db:
    def __init__(self) -> None:
        self.commit_count = 0

    async def commit(self) -> None:
        self.commit_count += 1


class RepoDeSesiones:
    def __init__(self, sesion: Session) -> None:
        self.sesion = sesion
        self.db = _Db()

    async def get_by_id(self, session_id, include_hidden: bool = False):
        return self.sesion if session_id == self.sesion.id else None

    async def fusionar_meta(self, session_id, aplicar):
        self.sesion.meta = aplicar(dict(self.sesion.meta or {}), self.sesion)
        return self.sesion


class RepoDeMensajes:
    def __init__(self) -> None:
        self.db = _Db()
        self.creados: list[SimpleNamespace] = []

    async def create(self, **campos):
        mensaje = SimpleNamespace(id=uuid.uuid4(), created_at=datetime.now(UTC), **campos)
        self.creados.append(mensaje)
        return mensaje

    async def get_recent_context(self, session_id, limit: int):
        return list(self.creados)[-limit:]

    def guardar(self, role: str, content: str, **extra):
        """Un mensaje que ya estaba en la base antes de esta prueba."""
        self.creados.append(
            SimpleNamespace(
                id=uuid.uuid4(),
                created_at=datetime.now(UTC),
                role=role,
                content=content,
                content_sha256=hashlib.sha256(content.encode()).hexdigest(),
                safety_flags=extra.get("safety_flags"),
            )
        )
        return self.creados[-1]


class RepoDePreferencias:
    def __init__(self, save_history: bool) -> None:
        self.prefs = SimpleNamespace(save_history=save_history, checkin_enabled=True)

    async def get_by_user_id(self, user_id):
        return self.prefs


class Modelo:
    """Responde `respuestas` en orden, una por llamada; `None` es un fallo del proveedor."""

    model_name = "modelo-de-prueba"

    def __init__(self, *respuestas: str | None) -> None:
        self.respuestas = list(respuestas)
        self.llamadas: list[list[dict]] = []

    async def generate_stream(
        self,
        messages: list[dict],
        system_prompt: str,
        config=None,
        usage_sink=None,
        corte=None,
    ) -> AsyncGenerator[str, None]:
        self.llamadas.append([dict(m) for m in messages])
        respuesta = self.respuestas.pop(0) if self.respuestas else RESPUESTA
        if respuesta is None:
            raise ValueError("Mabel tardó demasiado en responder.")
        yield respuesta


def hacer_sesion() -> Session:
    ahora = datetime.now(UTC)
    return Session(
        id=uuid.uuid4(),
        user_id=uuid.uuid4(),
        started_at=ahora,
        ended_at=None,
        # Con nombre: el titulado no le pide nada más al modelo.
        topic_hint="Una conversación",
        meta=None,
        checkin_opt_in=True,
        checkin_payload={"mood": 6},
        checkin_completed_at=ahora,
        avatar_used=False,
        hidden_at=None,
    )


def montar(*, save_history: bool, modelo: Modelo, guardrails=None) -> SimpleNamespace:
    sesion = hacer_sesion()
    mensajes = RepoDeMensajes()
    servicio = ChatService(
        session_repo=RepoDeSesiones(sesion),
        message_repo=mensajes,
        preference_repo=RepoDePreferencias(save_history),
        llm=modelo,
        guardrails=guardrails.service if guardrails is not None else None,
        provider_name="mabel_gemma4",
    )
    if guardrails is not None:
        guardrails.session_id = sesion.id
        guardrails.user_id = sesion.user_id
    return SimpleNamespace(sesion=sesion, modelo=modelo, mensajes=mensajes, servicio=servicio)


async def enviar(h: SimpleNamespace, contenido: str, *, reintento: bool = False, contexto=None) -> list[dict]:
    salida = h.servicio.send_message(h.sesion.id, h.sesion.user_id, contenido, contexto=contexto, reintento=reintento)
    return [json.loads(evento) async for evento in salida]


def firmado(session_id, role: str, content: str) -> dict:
    return {"role": role, "content": content, "firma": firmar_turno(session_id, role, content)}


def veces_en_el_contexto(llamada: list[dict], texto: str) -> int:
    return sum(1 for m in llamada if m["role"] == "user" and m["content"].endswith(texto))


def test_el_esquema_acepta_el_reintento_y_por_defecto_es_un_mensaje_nuevo():
    assert SendMessageRequest(content="hola").reintento is False
    assert SendMessageRequest(content="hola", reintento=True).reintento is True


class TestConHistorial:
    async def test_reintentar_no_guarda_el_mensaje_otra_vez(self):
        h = montar(save_history=True, modelo=Modelo(None, RESPUESTA))

        primero = await enviar(h, MENSAJE)
        assert any("error" in e for e in primero), "el primer intento tenía que quedarse sin respuesta"
        assert [m.role for m in h.mensajes.creados] == ["user"]

        segundo = await enviar(h, MENSAJE, reintento=True)

        assert any(e.get("done") for e in segundo), "el reintento no terminó con su respuesta"
        assert [m.role for m in h.mensajes.creados] == ["user", "assistant"], (
            "el reintento guardó otra vez el mensaje del estudiante"
        )
        assert veces_en_el_contexto(h.modelo.llamadas[-1], MENSAJE) == 1, "el modelo leyó el mensaje dos veces seguidas"

    async def test_un_reintento_que_no_es_del_ultimo_mensaje_se_guarda_como_nuevo(self):
        h = montar(save_history=True, modelo=Modelo(RESPUESTA))
        h.mensajes.guardar("user", "Otra cosa que dije antes")

        await enviar(h, MENSAJE, reintento=True)

        assert [m.content for m in h.mensajes.creados if m.role == "user"] == [
            "Otra cosa que dije antes",
            MENSAJE,
        ]

    async def test_si_la_respuesta_ya_estaba_guardada_se_entrega_la_misma_sin_llamar_al_modelo(self):
        h = montar(save_history=True, modelo=Modelo("Una respuesta nueva que no debe salir"))
        h.mensajes.guardar("user", MENSAJE)
        guardada = h.mensajes.guardar("assistant", RESPUESTA)

        eventos = await enviar(h, MENSAJE, reintento=True)

        assert h.modelo.llamadas == [], "se volvió a llamar al modelo para una respuesta que ya existía"
        assert "".join(e.get("token", "") for e in eventos) == RESPUESTA
        cierre = [e for e in eventos if e.get("done")]
        assert cierre and cierre[0]["message_id"] == str(guardada.id)
        assert len(h.mensajes.creados) == 2, "se guardó algo más"


class TestSinHistorial:
    async def test_el_turno_firmado_no_llega_dos_veces_al_modelo(self):
        h = montar(save_history=False, modelo=Modelo(RESPUESTA))
        s = h.sesion.id
        contexto = [
            firmado(s, "assistant", "Hola, ¿cómo llegas hoy?"),
            firmado(s, "user", MENSAJE),  # el turno que se quedó sin respuesta, con su firma
        ]

        await enviar(h, MENSAJE, reintento=True, contexto=contexto)

        llamada = h.modelo.llamadas[0]
        assert veces_en_el_contexto(llamada, MENSAJE) == 1, "el modelo leyó el mensaje dos veces"
        assert llamada[0]["content"] == "Hola, ¿cómo llegas hoy?", "se perdió el turno anterior"
        assert h.mensajes.creados == []

    async def test_sin_su_firma_al_final_es_un_mensaje_nuevo(self):
        # Se cortó la conexión y el cierre con la firma no llegó: el turno no
        # está en el contexto, y el mensaje va como nuevo, una sola vez.
        h = montar(save_history=False, modelo=Modelo(RESPUESTA))
        contexto = [firmado(h.sesion.id, "assistant", "Hola, ¿cómo llegas hoy?")]

        await enviar(h, MENSAJE, reintento=True, contexto=contexto)

        assert veces_en_el_contexto(h.modelo.llamadas[0], MENSAJE) == 1


class TestUnTurnoDejaComoMuchoUnEvento:
    async def test_reintentar_un_mensaje_de_riesgo_no_abre_un_segundo_evento(self, guardrails):
        riesgo = "Ya no quiero vivir, quiero suicidarme"
        derivacion = "Lo que sientes importa. Si piensas en el suicidio, llama a la línea 106."
        h = montar(save_history=True, modelo=Modelo(None, derivacion), guardrails=guardrails)

        primero = await enviar(h, riesgo)
        assert any(e.get("risk_detected") for e in primero), "el primer intento tenía que ver el riesgo"
        assert len(guardrails.events) == 1

        segundo = await enviar(h, riesgo, reintento=True)

        assert any(e.get("done") for e in segundo)
        assert len(guardrails.events) == 1, (
            f"el reintento abrió otro evento para el mismo turno: {len(guardrails.events)}"
        )
        # El panel ya se abrió en el primer intento: el reintento no lo vuelve a pedir
        # antes de responder.
        assert not any(e.get("risk_detected") and not e.get("done") for e in segundo)


class ServicioQueAnota:
    """Lo que la ruta le pide al servicio, sin modelo ni base."""

    def __init__(self) -> None:
        self.argumentos: list[dict] = []

    async def validate_send(self, session_id, user_id):
        return None

    async def es_de_riesgo(self, content: str) -> bool:
        # Con riesgo no se cuenta en el cupo (R-4): la prueba no toca el limitador.
        return True

    async def send_message(self, *args, **kwargs) -> AsyncGenerator[str, None]:
        self.argumentos.append(kwargs)
        yield '{"done": true, "message_id": null, "latency_ms": 0}'


async def test_la_ruta_le_pasa_el_reintento_al_servicio():
    import httpx
    from fastapi import FastAPI

    from app.middleware.auth import require_consent
    from app.routers import session_router

    servicio = ServicioQueAnota()
    app = FastAPI()
    app.include_router(session_router.router, prefix="/api/v1")
    app.dependency_overrides[require_consent] = lambda: SimpleNamespace(id=uuid.uuid4())
    app.dependency_overrides[session_router._get_chat_service] = lambda: servicio
    transporte = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transporte, base_url="http://test") as cliente:
        await cliente.post(f"/api/v1/sessions/{uuid.uuid4()}/messages", json={"content": MENSAJE, "reintento": True})
        await cliente.post(f"/api/v1/sessions/{uuid.uuid4()}/messages", json={"content": MENSAJE})

    assert [a.get("reintento") for a in servicio.argumentos] == [True, False]
