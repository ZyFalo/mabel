"""Batería del código de estado de `POST /sessions/{id}/messages`.

Qué protege. El endpoint del chat es el único de la API que responde con
un stream, y eso le da una forma de fallar que ningún otro tiene: una vez
enviadas las cabeceras, el código de estado ya no se puede corregir.

`ChatService.send_message` es un generador asíncrono. Llamarlo **no
ejecuta ni una línea de su cuerpo** — solo construye el objeto. Mientras
el router lo llamó dentro de un `try/except ValueError`, ese `except` no
vio nunca nada: los `raise ValueError("SESSION_ENDED" / ...)` salían más
tarde, en el primer `__anext__()` ya dentro del `StreamingResponse`, con
el 200 enviado. Resultado en producción: el estudiante que escribía desde
una pestaña cuya sesión se había cerrado —crear una conversación nueva
cierra la anterior— recibía un 200 con el cuerpo vacío. Ni error, ni
aviso; el mensaje se quedaba colgado, porque `chatStore.ts` solo reacciona
a líneas `data:` y un stream mudo no le da nada que procesar.

Por eso estas pruebas ejercitan la **capa HTTP** y no el servicio: el
defecto era exactamente el número que salía en la línea de estado. Un test
que llamara a `send_message` y esperara el `ValueError` pasaría igual de
verde con el bug puesto.

Cómo está montado, siguiendo la decisión de diseño de `conftest.py` y
`support.py` — **sin base de datos**:

- Se monta una app mínima de FastAPI con solo `session_router`. No se
  importa `app.main` a propósito: arrastra el lifespan, el montaje del
  SPA y la validación de `JWT_SECRET`, nada de lo cual tiene que ver con
  lo que se prueba aquí.
- `require_consent` y `_get_chat_service` se sustituyen por
  `dependency_overrides`, así que no hay token, ni middleware de auth, ni
  consentimiento en juego.
- El servicio bajo prueba es el `ChatService` **real**. Sus repositorios y
  el proveedor de LLM son dobles en memoria. Es lo que hace que el test
  del camino feliz valga como red anti-regresión: recorre la tubería
  entera (prefs → ventana de contexto → system prompt → stream → evento
  de cierre), no una imitación de ella.

Sobre `raise_app_exceptions=False`: el transporte ASGI de httpx, por
defecto, re-lanza en el cliente la excepción que reviente dentro de la
app. Eso escondería precisamente el síntoma que se quiere poder observar.
Con la bandera en `False` el cliente se comporta como uvicorn detrás de un
navegador —devuelve lo que se alcanzó a enviar y cierra— y el test del 409
puede afirmar sobre el estado real que vería el estudiante. El precio es
que una excepción inesperada no sale a gritos; lo compensa que el camino
feliz exige ver el evento `done`, que solo llega si el generador terminó
entero.
"""

from __future__ import annotations

import json
import uuid
from collections.abc import AsyncGenerator
from datetime import UTC, datetime

import httpx
import pytest
from fastapi import FastAPI

from app.middleware.auth import require_consent
from app.models.session import Session
from app.routers import session_router
from app.schemas.chat import TokenEvent
from app.services.chat_service import ChatService
from tests.support import FakeAsyncSession, make_user

# ---------------------------------------------------------------------
# Dobles en memoria
# ---------------------------------------------------------------------


def make_session(
    user_id: uuid.UUID,
    *,
    session_id: uuid.UUID | None = None,
    ended_at: datetime | None = None,
    hidden_at: datetime | None = None,
) -> Session:
    """Construir una `Session` real (el modelo ORM) sin base de datos.

    Igual que `support.make_user`: se usa el modelo de verdad para que
    renombrar `sessions.ended_at` rompa estos tests, que es justo lo que
    un stub paralelo taparía. Los `server_default` no se aplican fuera de
    un INSERT, así que todo se pasa explícito.
    """
    return Session(
        id=session_id or uuid.uuid4(),
        user_id=user_id,
        started_at=datetime.now(UTC),
        ended_at=ended_at,
        topic_hint=None,
        checkin_opt_in=True,
        checkin_payload=None,
        checkin_completed_at=None,
        avatar_used=False,
        hidden_at=hidden_at,
    )


class FakeSessionRepository:
    """Doble de `SessionRepository` con las sesiones en un dict.

    Solo implementa `get_by_id`, que es lo único que toca el camino bajo
    prueba. Replica el filtro de ocultas del repositorio real: sin
    `include_hidden`, una sesión con `hidden_at` se comporta como si no
    existiera.

    `db` es la sesión de base de datos de la petición: el servicio la
    confirma antes de llamar al modelo para soltar la conexión (R2-5).
    """

    def __init__(self, sessions: list[Session] | None = None) -> None:
        self.sessions: dict[uuid.UUID, Session] = {s.id: s for s in (sessions or [])}
        self.db = FakeAsyncSession()

    async def get_by_id(self, session_id: uuid.UUID, include_hidden: bool = False) -> Session | None:
        session = self.sessions.get(session_id)
        if session is None:
            return None
        if not include_hidden and session.hidden_at is not None:
            return None
        return session


class FakePreferenceRepository:
    """Doble de `PreferenceRepository`.

    Devolver `None` deja `save_history=False`, que es la rama sin
    escrituras: ni mensajes persistidos ni titulado de la conversación.
    Es la mitad de los usuarios en producción y el camino que se puede
    recorrer entero sin una sola tabla.
    """

    def __init__(self, prefs=None) -> None:
        self.prefs = prefs

    async def get_by_user_id(self, user_id: uuid.UUID):
        return self.prefs


class FakeLlm:
    """Doble de `LLMProvider` que emite una lista fija de tokens.

    Guarda lo que le llega para poder afirmar, en el camino feliz, que el
    mensaje del estudiante llegó de verdad al modelo y no solo que el
    stream devolvió un 200.
    """

    # El contrato `LLMProvider` lo exige sin valor por defecto (T-1): es lo que
    # el chat graba en `messages.meta.model`.
    model_name = "modelo-de-prueba"

    def __init__(self, tokens: list[str] | None = None) -> None:
        self.tokens = tokens if tokens is not None else ["Hola", ", ", "cuéntame."]
        self.calls: list[dict] = []

    async def generate_stream(
        self,
        messages: list[dict],
        system_prompt: str,
        config: dict | None = None,
        usage_sink: dict | None = None,
    ) -> AsyncGenerator[str, None]:
        self.calls.append({"messages": messages, "system_prompt": system_prompt})
        for token in self.tokens:
            yield token


def make_service(sessions: list[Session], llm: FakeLlm | None = None) -> ChatService:
    """El `ChatService` real cableado a los dobles.

    `guardrails=None` apaga los filtros: tienen su propia batería completa
    en `test_guardrails.py` y aquí solo añadirían ruido.
    """
    return ChatService(
        session_repo=FakeSessionRepository(sessions),
        message_repo=None,
        preference_repo=FakePreferenceRepository(),
        llm=llm or FakeLlm(),
        guardrails=None,
        provider_name="generic",
    )


# ---------------------------------------------------------------------
# App mínima + cliente
# ---------------------------------------------------------------------


def make_client(service: ChatService, user) -> httpx.AsyncClient:
    app = FastAPI()
    app.include_router(session_router.router, prefix="/api/v1")
    app.dependency_overrides[require_consent] = lambda: user
    app.dependency_overrides[session_router._get_chat_service] = lambda: service
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    return httpx.AsyncClient(transport=transport, base_url="http://test")


async def post_message(service: ChatService, user, session_id: uuid.UUID, content: str = "Hola Mabel"):
    async with make_client(service, user) as client:
        return await client.post(
            f"/api/v1/sessions/{session_id}/messages",
            json={"content": content},
        )


def sse_payloads(body: str) -> list[dict]:
    """Los objetos JSON de las líneas `data:` del stream.

    Los latidos (`: keepalive`) se descartan aquí igual que los descarta
    `chatStore.ts`, que solo mira las líneas que empiezan por `data: `.
    """
    salida: list[dict] = []
    for linea in body.splitlines():
        if linea.startswith("data: "):
            salida.append(json.loads(linea[len("data: ") :]))
    return salida


# ---------------------------------------------------------------------
# Los cuatro casos
# ---------------------------------------------------------------------


class TestCodigoDeEstado:
    """El número de la línea de estado, que es donde estaba el defecto."""

    async def test_sesion_terminada_responde_409(self):
        """El caso que se veía en producción.

        Crear una conversación nueva cierra la anterior; si el estudiante
        tenía otra pestaña abierta en la vieja, su siguiente mensaje cae
        aquí. Antes del arreglo: 200 con el cuerpo vacío.
        """
        user = make_user()
        session = make_session(user.id, ended_at=datetime.now(UTC))
        service = make_service([session])

        response = await post_message(service, user, session.id)

        assert response.status_code == 409, (
            f"Esperado 409 y llegó {response.status_code} con cuerpo {response.text!r}. "
            "Un 200 aquí es el bug: la validación volvió a ejecutarse dentro del stream."
        )
        assert response.json()["detail"] == "Sesión finalizada"

    async def test_sesion_terminada_no_llega_al_modelo(self):
        """El 409 tiene que cortar antes de gastar una llamada al LLM.

        Importa por dinero, no por elegancia: cada despertar de Modal es
        una GPU T4 arrancando. Si el estado saliera bien pero la llamada
        se hiciera igual, este test lo caza.
        """
        user = make_user()
        session = make_session(user.id, ended_at=datetime.now(UTC))
        llm = FakeLlm()
        service = make_service([session], llm=llm)

        await post_message(service, user, session.id)

        assert llm.calls == []

    async def test_sesion_inexistente_responde_404(self):
        user = make_user()
        service = make_service([])

        response = await post_message(service, user, uuid.uuid4())

        assert response.status_code == 404
        assert response.json()["detail"] == "Sesión no encontrada"

    async def test_sesion_oculta_responde_404(self):
        """Una sesión con `hidden_at` es inexistente para su titular.

        Es la misma regla que ya aplica `GET /sessions/{id}`; se fija aquí
        para que escribir en una conversación que el estudiante quitó del
        historial no la resucite por la puerta de atrás.
        """
        user = make_user()
        session = make_session(user.id, hidden_at=datetime.now(UTC))
        service = make_service([session])

        response = await post_message(service, user, session.id)

        assert response.status_code == 404

    async def test_sesion_de_otro_usuario_responde_403(self):
        """El caso con consecuencias de privacidad.

        Un 200 mudo aquí sería inofensivo; lo que no puede pasar nunca es
        que el mensaje se escriba en la conversación de otra persona. Se
        comprueba el estado y, además, que el modelo no llegó a verlo.
        """
        dueno = make_user()
        intruso = make_user()
        session = make_session(dueno.id)
        llm = FakeLlm()
        service = make_service([session], llm=llm)

        response = await post_message(service, intruso, session.id, content="Mensaje del intruso")

        assert response.status_code == 403
        assert response.json()["detail"] == "Acceso denegado"
        assert llm.calls == []


class TestCaminoFeliz:
    """Red anti-regresión: el arreglo no puede tocar lo que sí funcionaba."""

    async def test_sesion_valida_sigue_devolviendo_200_y_el_stream_fluye(self):
        user = make_user()
        session = make_session(user.id)
        llm = FakeLlm(tokens=["Claro", ", ", "te escucho."])
        service = make_service([session], llm=llm)

        response = await post_message(service, user, session.id, content="Estoy agobiado")

        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/event-stream")

        eventos = sse_payloads(response.text)
        assert [e["token"] for e in eventos if "token" in e] == ["Claro", ", ", "te escucho."]

        # El evento de cierre solo llega si el generador terminó entero:
        # es lo que delata una excepción tragada a mitad de stream.
        assert eventos[-1]["done"] is True
        # Sin `save_history` no se persiste nada, así que no hay id de
        # mensaje ni título — el contrato que el cliente ya espera.
        assert eventos[-1]["message_id"] is None
        assert "topic_hint" not in eventos[-1]

    async def test_el_mensaje_del_estudiante_llega_al_modelo(self):
        """Que el 200 no sea un stream vacío con buen aspecto."""
        user = make_user()
        session = make_session(user.id)
        llm = FakeLlm()
        service = make_service([session], llm=llm)

        await post_message(service, user, session.id, content="No pude dormir")

        assert len(llm.calls) == 1
        assert llm.calls[0]["messages"][-1]["content"] == "No pude dormir"


class TestRedDeSeguridadDelGenerador:
    """Si un `ValueError` se escapara al stream, no puede cerrar en silencio.

    Con la validación previa no debería llegar nada aquí. Pero la carrera
    existe —la sesión puede cerrarse desde otra pestaña entre la
    comprobación y el primer token— y en ese punto el 200 ya salió. Lo
    único que queda es avisar por el canal que el cliente sí entiende:
    `{"error": "..."}`, la misma forma que ya emite el servicio cuando
    falla el modelo y la única que `chatStore.ts` sabe leer.
    """

    async def test_un_valueerror_tardio_se_emite_como_evento_de_error(self):
        user = make_user()
        session = make_session(user.id)
        service = make_service([session])

        async def stream_que_revienta():
            yield TokenEvent(token="Hola")
            raise ValueError("SESSION_ENDED")

        # Se sustituye solo el generador, no la validación: así se simula
        # exactamente la carrera (la comprobación pasó, el fallo salió
        # después) sin tocar el resto de la tubería.
        service.send_message = lambda *a, **k: stream_que_revienta()

        response = await post_message(service, user, session.id)

        assert response.status_code == 200, "El estado ya estaba enviado; no se puede corregir"
        eventos = sse_payloads(response.text)
        assert eventos[0] == {"token": "Hola"}
        assert eventos[-1] == {"error": "Sesión finalizada"}

    async def test_un_valueerror_desconocido_tambien_avisa(self):
        user = make_user()
        session = make_session(user.id)
        service = make_service([session])

        async def stream_que_revienta():
            raise ValueError("ALGO_QUE_NADIE_PREVIO")
            yield  # pragma: no cover — hace de esto un generador

        service.send_message = lambda *a, **k: stream_que_revienta()

        response = await post_message(service, user, session.id)

        eventos = sse_payloads(response.text)
        assert len(eventos) == 1
        assert eventos[0]["error"].startswith("No pude enviar tu mensaje")


class TestContratoConElServicio:
    """`validate_send` es lo que el router llama; su contrato es el mapeo.

    Se fija aquí, en la misma batería, porque el día que alguien cambie el
    texto de un `ValueError` el síntoma vuelve a ser un 200 mudo y conviene
    que el test que falle señale la causa, no solo el estado.
    """

    @pytest.mark.parametrize(
        "construir_sesion, codigo_esperado",
        [
            (lambda uid: make_session(uid, ended_at=datetime.now(UTC)), "SESSION_ENDED"),
            (lambda uid: None, "SESSION_NOT_FOUND"),
        ],
    )
    async def test_levanta_el_codigo_que_el_router_mapea(self, construir_sesion, codigo_esperado):
        user = make_user()
        session = construir_sesion(user.id)
        service = make_service([session] if session else [])
        session_id = session.id if session else uuid.uuid4()

        with pytest.raises(ValueError) as exc:
            await service.validate_send(session_id, user.id)

        assert str(exc.value) == codigo_esperado

    async def test_sesion_activa_devuelve_la_sesion(self):
        user = make_user()
        session = make_session(user.id)
        service = make_service([session])

        assert await service.validate_send(session.id, user.id) is session
