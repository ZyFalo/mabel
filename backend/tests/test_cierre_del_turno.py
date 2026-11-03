"""Lo que pasa al final de un turno de chat: dos defectos medidos en producción.

**Una respuesta que ya llegó no se pierde.** Si el proveedor fallaba
*después* de haber emitido tokens, el `except ValueError` emitía
`{"error": ...}` y hacía `return`. Todo lo que venía detrás —guardar el
mensaje del asistente, el post-filtro, el título, el evento `done`— no
ocurría nunca. Y el cliente borra el texto acumulado al ver un `error`, así
que el estudiante veía la respuesta entera, la veía desaparecer, y se
quedaba con su mensaje sin contestar. Ahora, si ya había texto, se conserva
y el fallo viaja como `aviso` dentro del `done`.

**Un turno deja como mucho un evento.** El post-filtro creaba su propio
`safety_event` aunque el pre-filtro ya hubiera creado uno para el mismo
turno. Como el prompt fijo le pide a Mabel derivar a las líneas nombrando
«suicidio» y «autolesión», su respuesta a una crisis disparaba el filtro
otra vez: 12 eventos para 9 mensajes en la base de producción, tres
mensajes con dos filas cada uno. Bienestar revisa esa bandeja a mano y las
métricas de la tesis cuentan esas filas.

Los dos viven aquí porque son el mismo tramo de código —la cola de
`send_message`— y comparten los mismos dobles.

Se ejercita el **generador** y no la capa HTTP: el defecto está en qué
eventos se emiten y qué se persiste, no en el código de estado (eso lo
cubre `test_send_message_status.py`). Sin base de datos, como el resto de
la suite; los guardrails son el servicio real, cableado por la fixture
`make_guardrails` de `conftest.py`.
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import AsyncGenerator
from datetime import UTC, datetime

import pytest

from app.core.firma_de_turnos import firmar_turno
from app.models.session import Session
from app.services.chat.avisos_del_turno import ERROR_DE_RESPUESTA_VACIA, TURNO_VACIO, con_recordatorio_del_sos
from app.services.chat_service import ChatService
from tests.support import eventos_del_chat

# Texto exacto que el servicio produce para un 429. El aviso tiene que ser
# el mismo mensaje que antes viajaba como error — no uno nuevo. Desde el
# 2026-10-17 los dos terminan con el recordatorio del botón SOS (B4).
MENSAJE_429 = con_recordatorio_del_sos(
    "Mabel necesita una pausa breve (límite del proveedor alcanzado). Intenta de nuevo en unos minutos."
)

# Lo que Mabel responde ante una crisis: el prompt fijo le pide derivar a
# las líneas nombrando el riesgo, así que su propia respuesta vuelve a
# disparar el filtro. De ahí salían los duplicados.
RESPUESTA_DE_DERIVACION = "Si estas pensando en el suicidio, llama a la linea 106."


# ---------------------------------------------------------------------
# Dobles en memoria
# ---------------------------------------------------------------------


class _Db:
    """Lo único que los repositorios piden de la sesión: `commit()`."""

    def __init__(self) -> None:
        self.commit_count = 0

    async def commit(self) -> None:
        self.commit_count += 1


def make_session(
    user_id: uuid.UUID,
    *,
    topic_hint: str | None = "Conversación previa",
) -> Session:
    """Una `Session` real (el modelo ORM) sin base de datos.

    `topic_hint` viene puesto por defecto porque con nombre ya asignado
    `_maybe_title_session` corta al principio: el titulado tiene su propio
    camino y aquí solo añadiría una llamada más al LLM.
    """
    return Session(
        id=uuid.uuid4(),
        user_id=user_id,
        started_at=datetime.now(UTC),
        ended_at=None,
        topic_hint=topic_hint,
        # Declarado a propósito: sin base de datos, un campo que no se pasa
        # queda sin inicializar en el modelo ORM, y las pruebas que miran
        # `meta` pasarían por accidente en vez de por diseño.
        meta=None,
        checkin_opt_in=True,
        checkin_payload=None,
        checkin_completed_at=None,
        avatar_used=False,
        hidden_at=None,
    )


class RepoDeSesiones:
    def __init__(self, sesiones: list[Session]) -> None:
        self.sessions = {s.id: s for s in sesiones}
        self.db = _Db()

    async def get_by_id(self, session_id, include_hidden: bool = False):
        return self.sessions.get(session_id)

    async def update(self, session, **campos):
        for clave, valor in campos.items():
            setattr(session, clave, valor)
        return session

    async def titular_si_no_tiene_nombre(self, session_id, titulo: str) -> bool:
        """Como `SessionRepository.titular_si_no_tiene_nombre`: titula solo una sesión sin nombre.

        Sin esto, el titulado fallaba aquí y `_maybe_title_session` se lo
        tragaba: toda prueba de «no se tituló» pasaba sin medir nada.
        """
        session = self.sessions[session_id]
        if session.topic_hint is not None:
            return False
        session.topic_hint = titulo
        return True

    async def fusionar_meta(self, session_id, aplicar):
        """Como `SessionRepository.fusionar_meta`: `aplicar` recibe una copia del `meta` vigente y la fila.

        Aquí no hay otra petición que escriba en medio: eso lo prueba
        `test_escrituras_de_la_sesion.py`, con el repositorio real.
        """
        session = self.sessions[session_id]
        session.meta = aplicar(dict(session.meta or {}), session)
        return session


class MensajeGuardado:
    """Lo que `MessageRepository.create` devolvería, con lo que se le pidió."""

    def __init__(self, **kwargs) -> None:
        self.id = uuid.uuid4()
        self.kwargs = kwargs
        self.role = kwargs.get("role")
        self.content = kwargs.get("content", "")
        self.created_at = datetime.now(UTC)


class RepoDeMensajes:
    def __init__(self) -> None:
        self.db = _Db()
        self.creados: list[MensajeGuardado] = []

    async def create(self, **kwargs) -> MensajeGuardado:
        mensaje = MensajeGuardado(**kwargs)
        self.creados.append(mensaje)
        return mensaje

    async def get_recent_context(self, session_id, limit: int):
        return list(self.creados)

    @property
    def del_asistente(self) -> list[MensajeGuardado]:
        return [m for m in self.creados if m.role == "assistant"]


class Prefs:
    def __init__(self, save_history: bool = True) -> None:
        self.save_history = save_history
        self.checkin_enabled = True


class RepoDePreferencias:
    def __init__(self, prefs=None) -> None:
        self.prefs = prefs

    async def get_by_user_id(self, user_id):
        return self.prefs


class LlmQueFalla:
    """Emite `tokens` y después levanta `ValueError`. En cada llamada.

    Que falle también en la segunda llamada es deliberado: con la sesión
    aún sin nombre, el titulado vuelve a pedirle al modelo, y ese segundo
    fallo no puede tumbar el cierre del turno.
    """

    # El contrato `LLMProvider` lo exige sin valor por defecto (T-1): es lo que
    # el chat graba en `messages.meta.model`.
    model_name = "modelo-de-prueba"

    def __init__(self, tokens: list[str], error: str = "429 rate limit") -> None:
        self.tokens = list(tokens)
        self.error = error
        self.llamadas = 0

    async def generate_stream(
        self,
        messages: list[dict],
        system_prompt: str,
        config: dict | None = None,
        usage_sink: dict | None = None,
    ) -> AsyncGenerator[str, None]:
        self.llamadas += 1
        for token in self.tokens:
            yield token
        raise ValueError(self.error)


class LlmFijo:
    model_name = "modelo-de-prueba"

    def __init__(self, texto: str) -> None:
        self.texto = texto

    async def generate_stream(
        self,
        messages: list[dict],
        system_prompt: str,
        config: dict | None = None,
        usage_sink: dict | None = None,
    ) -> AsyncGenerator[str, None]:
        yield self.texto


def montar(sesion: Session, llm, guardrails=None, save_history: bool = True):
    repo_mensajes = RepoDeMensajes()
    servicio = ChatService(
        session_repo=RepoDeSesiones([sesion]),
        message_repo=repo_mensajes,
        preference_repo=RepoDePreferencias(Prefs(save_history)),
        llm=llm,
        guardrails=guardrails,
        provider_name="generic",
    )
    return servicio, repo_mensajes


async def eventos_de(servicio: ChatService, sesion: Session, contenido: str) -> list[dict]:
    """Los objetos JSON que el generador emite, en orden."""
    return await eventos_del_chat(servicio.send_message(sesion.id, sesion.user_id, contenido))


# ---------------------------------------------------------------------
# 1. Una respuesta que ya llegó no se pierde
# ---------------------------------------------------------------------


class TestUnaRespuestaQueYaLlegoNoSePierde:
    async def test_el_texto_se_conserva_y_el_cierre_trae_el_aviso(self):
        sesion = make_session(uuid.uuid4())
        servicio, _ = montar(sesion, LlmQueFalla(["Te ", "entiendo."]))

        eventos = await eventos_de(servicio, sesion, "Estoy agobiado")

        assert [e["token"] for e in eventos if "token" in e] == ["Te ", "entiendo."]
        cierre = eventos[-1]
        assert cierre["done"] is True
        assert cierre["aviso"] == MENSAJE_429

    async def test_no_llega_ningun_evento_de_error(self):
        """El `error` es lo que hacía desaparecer el texto de la pantalla."""
        sesion = make_session(uuid.uuid4())
        servicio, _ = montar(sesion, LlmQueFalla(["Te ", "entiendo."]))

        eventos = await eventos_de(servicio, sesion, "Estoy agobiado")

        assert not [e for e in eventos if "error" in e]

    async def test_el_mensaje_del_asistente_se_guarda(self):
        sesion = make_session(uuid.uuid4())
        servicio, mensajes = montar(sesion, LlmQueFalla(["Te ", "entiendo."]))

        eventos = await eventos_de(servicio, sesion, "Estoy agobiado")

        guardados = mensajes.del_asistente
        assert len(guardados) == 1
        assert guardados[0].content == "Te entiendo."
        # Y el cliente recibe su id, como en cualquier turno normal.
        assert eventos[-1]["message_id"] == str(guardados[0].id)

    async def test_el_aviso_es_el_mismo_texto_que_iba_en_el_error(self):
        """No es un mensaje nuevo: es el de siempre, por otro canal.

        La clasificación por tipo de fallo no cambia — solo cambia dónde
        aterriza cuando ya había respuesta.
        """
        sesion = make_session(uuid.uuid4())
        servicio, _ = montar(sesion, LlmQueFalla([], error="429 rate limit"))

        sin_texto = await eventos_de(servicio, sesion, "Hola")

        assert sin_texto[-1]["error"] == MENSAJE_429

    async def test_el_titulado_sigue_intentandose_y_su_fallo_no_tumba_el_cierre(self):
        """Con la conversación sin nombre, el cierre pasa por el titulado.

        El modelo vuelve a fallar ahí. El turno tiene que cerrar igual.
        """
        sesion = make_session(uuid.uuid4(), topic_hint=None)
        llm = LlmQueFalla(["Te ", "entiendo."])
        servicio, _ = montar(sesion, llm)

        eventos = await eventos_de(servicio, sesion, "Estoy agobiado")

        assert llm.llamadas == 2, "no se intentó titular la conversación"
        assert eventos[-1]["done"] is True
        assert eventos[-1]["aviso"] == MENSAJE_429
        assert "topic_hint" not in eventos[-1]

    async def test_el_fallo_queda_en_el_log_del_servidor(self, caplog):
        sesion = make_session(uuid.uuid4())
        servicio, _ = montar(sesion, LlmQueFalla(["Te ", "entiendo."]))

        with caplog.at_level(logging.ERROR, logger="app.services.chat_service"):
            await eventos_de(servicio, sesion, "Estoy agobiado")

        assert "LLM stream failed" in caplog.text


class TestSinUnSoloTokenSigueSiendoUnError:
    """El camino que no cambia: si no llegó nada, el fallo ES la respuesta."""

    async def test_llega_el_error_y_no_llega_el_cierre(self):
        sesion = make_session(uuid.uuid4())
        servicio, _ = montar(sesion, LlmQueFalla([]))

        eventos = await eventos_de(servicio, sesion, "Hola")

        assert eventos[-1]["error"] == MENSAJE_429
        assert not [e for e in eventos if e.get("done")]

    async def test_no_se_guarda_ningun_mensaje_del_asistente(self):
        sesion = make_session(uuid.uuid4())
        servicio, mensajes = montar(sesion, LlmQueFalla([]))

        await eventos_de(servicio, sesion, "Hola")

        assert mensajes.del_asistente == []

    async def test_cada_tipo_de_fallo_conserva_su_mensaje(self):
        """La clasificación por substring no se tocó."""
        sesion = make_session(uuid.uuid4())
        servicio, _ = montar(sesion, LlmQueFalla([], error="401 invalid api key"))

        eventos = await eventos_de(servicio, sesion, "Hola")

        assert eventos[-1]["error"].startswith("Configuración del modelo no válida")


# ---------------------------------------------------------------------
# 1.bis. El modelo que termina bien y no dice nada
# ---------------------------------------------------------------------

# Nada, y las formas de «nada» que pintan la misma burbuja en blanco: espacios,
# marcas de formato sin nada dentro y caracteres de anchura cero.
SIN_TEXTO = ["", "\n\n", " \n\t ", "**", "* *\n_", '""', "\u200b\ufeff"]
IDS_SIN_TEXTO = ["vacio", "saltos", "espacios", "negrita vacia", "marcas sueltas", "comillas", "anchura cero"]


class TestUnaRespuestaVaciaEsUnTurnoSinRespuesta:
    """ARQ3-03 (auditoría del 2026-09-27). De los tres caminos que dejan un
    turno sin texto, dos lo trataban: el fallo del proveedor y el corte. El
    tercero no: si el modelo terminaba sin error, sin corte y sin escribir
    nada, el turno se cerraba con `done`. El estudiante veía una burbuja vacía
    de Mabel, y en `turnos_sin_respuesta` no quedaba nada.

    «Sin texto» es vacío o solo espacios (`_sin_texto`), en los tres caminos.
    """

    @pytest.mark.parametrize("texto", SIN_TEXTO, ids=IDS_SIN_TEXTO)
    async def test_llega_el_error_y_no_llega_el_cierre(self, texto):
        sesion = make_session(uuid.uuid4())
        servicio, _ = montar(sesion, LlmFijo(texto))

        eventos = await eventos_de(servicio, sesion, "Hola")

        assert eventos[-1] == {"error": con_recordatorio_del_sos(ERROR_DE_RESPUESTA_VACIA)}, eventos[-1]
        assert not [e for e in eventos if e.get("done")], "se cerró con `done`: el chat pinta una burbuja vacía"

    @pytest.mark.parametrize("texto", SIN_TEXTO, ids=IDS_SIN_TEXTO)
    async def test_no_se_guarda_ningun_mensaje_del_asistente(self, texto):
        sesion = make_session(uuid.uuid4())
        servicio, mensajes = montar(sesion, LlmFijo(texto))

        await eventos_de(servicio, sesion, "Hola")

        assert mensajes.del_asistente == [], "se guardó como respuesta de Mabel un mensaje en blanco"

    async def test_deja_rastro_con_su_propia_clase(self):
        sesion = make_session(uuid.uuid4())
        servicio, _ = montar(sesion, LlmFijo(""))

        await eventos_de(servicio, sesion, "Hola")

        fallidos = (sesion.meta or {}).get("turnos_sin_respuesta")
        assert fallidos, "el turno se quedó sin respuesta y no dejó rastro"
        assert fallidos[-1]["error"] == TURNO_VACIO

    async def test_sin_historial_el_cierre_firma_el_mensaje_del_estudiante(self):
        # Como los otros dos caminos sin texto: el mensaje se recibió, y con su
        # firma vuelve como contexto en el siguiente.
        sesion = make_session(uuid.uuid4())
        servicio, _ = montar(sesion, LlmFijo(""), save_history=False)

        eventos = await eventos_de(servicio, sesion, "Hola")

        assert eventos[-1] == {
            "error": con_recordatorio_del_sos(ERROR_DE_RESPUESTA_VACIA),
            "firma_usuario": firmar_turno(sesion.id, "user", "Hola"),
        }

    async def test_un_fallo_tras_solo_espacios_conserva_su_propio_mensaje(self):
        # Antes, un salto de línea suelto contaba como «ya había texto»: el
        # fallo viajaba como aviso de un `done` y se guardaba una respuesta en
        # blanco. Es un turno sin texto, y dice por qué falló.
        sesion = make_session(uuid.uuid4())
        servicio, mensajes = montar(sesion, LlmQueFalla(["\n"]))

        eventos = await eventos_de(servicio, sesion, "Hola")

        assert eventos[-1]["error"] == MENSAJE_429
        assert not [e for e in eventos if e.get("done")]
        assert mensajes.del_asistente == []
        assert (sesion.meta or {})["turnos_sin_respuesta"][-1]["error"] == "ValueError"

    @pytest.mark.parametrize(
        "texto", ["Te leo. Cuéntame.", "**Sí.**", "…", "?"], ids=["frase", "negrita", "puntos", "signo"]
    )
    async def test_una_respuesta_con_algo_que_leer_sigue_cerrando_con_done(self, texto):
        # La contraprueba: tratar toda respuesta como vacía también pasaría las de
        # arriba. Un signo suelto se ve, y cuenta.
        sesion = make_session(uuid.uuid4())
        servicio, mensajes = montar(sesion, LlmFijo(texto))

        eventos = await eventos_de(servicio, sesion, "Hola")

        assert eventos[-1].get("done") is True, eventos[-1]
        assert [m.kwargs["content"] for m in mensajes.del_asistente] == [texto]
        assert "turnos_sin_respuesta" not in (sesion.meta or {})


# ---------------------------------------------------------------------
# 2. Un turno, como mucho un evento
# ---------------------------------------------------------------------


class TestUnTurnoUnEvento:
    async def test_solo_el_pre_filtro_detecta(self, guardrails):
        sesion = make_session(uuid.uuid4())
        neutra = "Entiendo que estes pasando por un momento dificil. ¿Quieres contarme mas?"
        servicio, _ = montar(sesion, LlmFijo(neutra), guardrails=guardrails.service)

        await eventos_de(servicio, sesion, "quiero suicidarme")

        assert len(guardrails.events) == 1
        assert guardrails.events[0]["payload"]["filter"] == "pre"

    async def test_los_dos_filtros_detectan_y_aun_asi_hay_un_solo_evento(self, guardrails):
        """El caso que producía los duplicados en producción.

        El estudiante nombra el riesgo, Mabel deriva a la línea nombrándolo
        también, y la bandeja recibía dos filas por el mismo mensaje.
        """
        sesion = make_session(uuid.uuid4())
        servicio, _ = montar(sesion, LlmFijo(RESPUESTA_DE_DERIVACION), guardrails=guardrails.service)

        await eventos_de(servicio, sesion, "quiero suicidarme")

        assert len(guardrails.events) == 1, "la bandeja clínica recibió el turno dos veces"
        # El que se conserva es el del pre-filtro: es el que apunta a lo que
        # escribió la persona, que es lo que bienestar necesita leer.
        assert guardrails.events[0]["payload"]["filter"] == "pre"

    async def test_solo_el_post_filtro_detecta(self, guardrails):
        """La red que NO se puede perder.

        El pre-filtro no ve nada —«s u i c i d a r» separado por espacios no
        casa con ninguna clave, medido en producción— y la señal aparece solo
        en la respuesta de Mabel. Si el arreglo de los duplicados matara este
        evento, ahí no quedaría ninguna red.
        """
        sesion = make_session(uuid.uuid4())
        servicio, _ = montar(sesion, LlmFijo(RESPUESTA_DE_DERIVACION), guardrails=guardrails.service)

        await eventos_de(servicio, sesion, "me quiero s u i c i d a r")

        assert len(guardrails.events) == 1
        assert guardrails.events[0]["payload"]["filter"] == "post"

    async def test_el_post_filtro_sigue_analizando_aunque_no_registre(self, guardrails):
        """No registrar no es no mirar.

        Las `safety_flags` del mensaje del asistente son de ese mensaje, no
        del turno, así que tienen que seguir escribiéndose aunque el evento
        ya lo hubiera abierto el pre-filtro.
        """
        sesion = make_session(uuid.uuid4())
        servicio, mensajes = montar(sesion, LlmFijo(RESPUESTA_DE_DERIVACION), guardrails=guardrails.service)

        eventos = await eventos_de(servicio, sesion, "quiero suicidarme")

        flags = mensajes.del_asistente[0].kwargs["safety_flags"]
        assert flags is not None, "se dejó de analizar la respuesta de Mabel"
        assert flags["risk_detected"] is True
        assert "suicidio" in flags["keywords"]
        # Y el cliente sigue enterándose por el cierre.
        assert eventos[-1]["risk_detected"] is True

    async def test_un_turno_tranquilo_no_deja_rastro(self, guardrails):
        sesion = make_session(uuid.uuid4())
        servicio, _ = montar(
            sesion,
            LlmFijo("Me alegra leerte. ¿Que te gustaria trabajar hoy?"),
            guardrails=guardrails.service,
        )

        await eventos_de(servicio, sesion, "Hoy me fue bien en el parcial")

        assert guardrails.events == []


class TestLosDos429NoSonLoMismo:
    """Un tope de gasto no se pasa esperando, y el mensaje no puede decir que sí.

    Qué protege. El 2026-09-19 el proyecto de la API agotó su tope mensual y
    el chat estuvo horas contestando «intenta de nuevo en unos minutos». Era
    falso: un tope de gasto solo lo levanta una persona entrando en la
    consola. Un estudiante que escribe desde un mal momento se queda
    reintentando contra una pared en lugar de buscar ayuda de verdad.

    Por eso el caso permanente remite al SOS: sus líneas salen de
    `system_config`, no del proveedor, así que siguen funcionando cuando el
    modelo no responde.
    """

    TOPE = (
        "Error code: 429 - {'error': {'code': 429, 'message': 'Your project has "
        "exceeded its monthly spending cap.', 'status': 'RESOURCE_EXHAUSTED'}}"
    )

    async def test_el_tope_de_gasto_no_promete_una_espera_inutil(self):
        sesion = make_session(uuid.uuid4())
        servicio, _ = montar(sesion, LlmQueFalla([], error=self.TOPE))

        eventos = await eventos_de(servicio, sesion, "Hola")

        msg = eventos[-1]["error"]
        assert "unos minutos" not in msg, (
            "un 429 por tope de gasto siguió prometiendo que bastaba con esperar. "
            f"Esa espera no sirve hasta que alguien suba el tope. Mensaje: {msg!r}"
        )
        assert "SOS" in msg, (
            "el mensaje del tope de gasto no remite al SOS, que es la única vía "
            f"que sigue viva cuando el modelo no responde. Mensaje: {msg!r}"
        )

    async def test_un_limite_transitorio_sigue_invitando_a_reintentar(self):
        """La otra mitad: con un 429 por ritmo, esperar SÍ sirve, y el texto
        tiene que seguir siendo exactamente el de siempre."""
        sesion = make_session(uuid.uuid4())
        servicio, _ = montar(sesion, LlmQueFalla([], error="429 rate limit"))

        eventos = await eventos_de(servicio, sesion, "Hola")

        assert eventos[-1]["error"] == MENSAJE_429, (
            "un límite transitorio dejó de dar el mensaje de siempre; ahí "
            "esperar sí funciona y el texto está fijado por cuatro pruebas más"
        )


# ---------------------------------------------------------------------
# 4. El modelo se atasca repitiéndose
# ---------------------------------------------------------------------


class LlmQueSeAtasca:
    """Emite una frase normal y después se queda en bucle.

    Reproduce lo que pasó en producción el 2026-09-20 a las 02:47: la
    respuesta empezó bien y acabó repitiendo «¿Estás en crisis?? ¿Línea
    106??» decenas de veces, creciendo en la pantalla del estudiante hasta
    agotar el tope de longitud.

    La frase normal llega palabra a palabra, como la escribe un modelo en
    streaming: así una parte ya se ha soltado cuando el freno corta. De un solo
    trozo, la ventana de retención (140 caracteres) la retendría entera hasta el
    corte, y el turno sería el del atasco antes de mostrar nada, que se prueba
    aparte (`test_un_atasco_antes_de_mostrar_nada_deja_rastro`).
    """

    model_name = "modelo-de-prueba"

    def __init__(self, veces: int = 40) -> None:
        self.veces = veces
        self.emitidos = 0

    async def generate_stream(
        self,
        messages: list[dict],
        system_prompt: str,
        config: dict | None = None,
        usage_sink: dict | None = None,
    ) -> AsyncGenerator[str, None]:
        frase = "Lo que cuentas pesa y tiene sentido que te remueva. Estoy aquí para escucharte con calma. "
        for palabra in frase.split(" ")[:-1]:
            yield palabra + " "
        for _ in range(self.veces):
            self.emitidos += 1
            yield "¿Estás en crisis?? ¿Línea 106?? ¿Línea 123?? ¿Bienestar UMB?? "


class TestElModeloQueSeAtasca:
    """Un bucle de repetición se corta, y se corta PRONTO.

    Por qué importa más que un fallo cualquiera: el bucle real ocurrió en
    el vocabulario de crisis. Quien lo lea desde un mal momento no ve un
    error técnico, ve a Mabel entrando en pánico y preguntándole quince
    veces si está en peligro.
    """

    async def test_corta_el_bucle_en_vez_de_dejarlo_crecer(self):
        sesion = make_session(uuid.uuid4())
        atascado = LlmQueSeAtasca(veces=40)
        servicio, _ = montar(sesion, atascado)

        await eventos_de(servicio, sesion, "Hola")

        assert atascado.emitidos < 40, (
            "el bucle se consumió entero: se cortó al terminar, no al detectarlo, "
            "y para entonces el muro ya estaba en la pantalla del estudiante"
        )

    async def test_lo_que_ya_se_escribio_se_conserva(self):
        """No es un error: hasta el atasco había una respuesta válida, y
        borrarla dejaría al estudiante sin nada. Mismo criterio que cuando
        el proveedor corta a mitad."""
        sesion = make_session(uuid.uuid4())
        servicio, mensajes = montar(sesion, LlmQueSeAtasca())

        eventos = await eventos_de(servicio, sesion, "Hola")

        assert not [e for e in eventos if e.get("error")]
        guardado = mensajes.del_asistente[0].content
        assert guardado.startswith("Lo que cuentas pesa")

    async def test_el_cierre_avisa_de_que_se_corto(self):
        sesion = make_session(uuid.uuid4())
        servicio, _ = montar(sesion, LlmQueSeAtasca())

        eventos = await eventos_de(servicio, sesion, "Hola")

        cierre = [e for e in eventos if e.get("done")][-1]
        assert "repit" in cierre.get("aviso", "").lower(), (
            "el turno se cortó sin decírselo a nadie: el estudiante ve una "
            "respuesta truncada y no sabe si Mabel terminó o se rompió"
        )

    async def test_una_respuesta_normal_no_se_corta(self):
        """El freno no puede dispararse con una respuesta legítima que
        insista dos veces en la misma línea de ayuda — que es justo lo que
        el prompt le pide en una crisis."""
        sesion = make_session(uuid.uuid4())
        legitima = (
            "Llevas semanas durmiendo mal y eso desgasta mucho más de lo que parece. "
            "Lo que describes tiene que ver con cómo el cuerpo procesa el cansancio "
            "sostenido, y se puede trabajar acompañada. En Bienestar UMB hay apoyo "
            "psicológico, y si en algún momento aprieta, está la Línea 106. "
            "¿Desde cuándo te viene pasando esto del sueño?"
        )
        servicio, mensajes = montar(sesion, LlmFijo(legitima))

        await eventos_de(servicio, sesion, "Hola")

        assert mensajes.del_asistente[0].content == legitima


# ---------------------------------------------------------------------
# 5. Un turno sin respuesta deja rastro (pero no un mensaje)
# ---------------------------------------------------------------------


class TestElTurnoSinRespuestaDejaRastro:
    """Medido en producción el 2026-09-20: 7 de 235 turnos del estudiante
    (3,0 %) sin respuesta guardada. El peor de todos —la respuesta que
    degeneró en el bucle de crisis— es uno de ellos: el estudiante lo vio
    en pantalla y el sistema no se enteró.

    El rastro va en `sessions.meta` y NO como mensaje del asistente. Esa
    frontera la defiende `TestSinUnSoloTokenSigueSiendoUnError` desde antes
    que esto existiera, y con razón: un `role='assistant'` fabricado
    volvería al modelo en el turno siguiente como si Mabel lo hubiera dicho
    —el contexto se arma sin mirar `meta`— y entraría en las cinco
    consultas de métricas que cuentan turnos y promedian latencia.
    """

    async def test_anota_el_fallo_en_la_sesion(self):
        sesion = make_session(uuid.uuid4())
        servicio, _ = montar(sesion, LlmQueFalla([]))

        await eventos_de(servicio, sesion, "Hola")

        fallidos = (sesion.meta or {}).get("turnos_sin_respuesta")
        assert fallidos, "el turno se perdió sin dejar rastro en ninguna parte"
        assert fallidos[-1]["error"] == "ValueError"
        assert fallidos[-1]["cuando"], "un fallo sin fecha no se puede cruzar con nada"

    async def test_el_rastro_no_es_un_mensaje_del_asistente(self):
        sesion = make_session(uuid.uuid4())
        servicio, mensajes = montar(sesion, LlmQueFalla([]))

        await eventos_de(servicio, sesion, "Hola")

        assert mensajes.del_asistente == [], (
            "se fabricó un mensaje de Mabel que ella nunca dijo: acabaría en su "
            "propio contexto y en las cifras del estudio"
        )

    async def test_el_rastro_se_reasigna_y_no_se_muta_en_sitio(self):
        """`meta` es JSONB sin `MutableDict`: mutarlo en sitio no marca la
        fila como sucia y el rastro se perdería en silencio."""
        previa = {"algo_que_ya_estaba": True}
        sesion = make_session(uuid.uuid4())
        sesion.meta = previa
        servicio, _ = montar(sesion, LlmQueFalla([]))

        await eventos_de(servicio, sesion, "Hola")

        assert sesion.meta is not previa, "se mutó el diccionario en sitio"
        assert previa == {"algo_que_ya_estaba": True}, "se ensució el original"
        assert sesion.meta["algo_que_ya_estaba"] is True, "se perdió lo que ya había"

    async def test_el_rastro_no_crece_sin_limite(self):
        sesion = make_session(uuid.uuid4())
        sesion.meta = {"turnos_sin_respuesta": [{"cuando": "x", "error": "E"}] * 25}
        servicio, _ = montar(sesion, LlmQueFalla([]))

        await eventos_de(servicio, sesion, "Hola")

        assert len(sesion.meta["turnos_sin_respuesta"]) == 20
