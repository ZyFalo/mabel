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
el contexto. No lo vuelve a registrar: ya pasó por el filtro en el primer
intento, y un turno deja como mucho un evento. Pero sí lo vuelve a leer, y pide
el panel SOS otra vez: el primer aviso pudo no llegar, y el PO prefiere que el
panel se abra de nuevo a que no se abra nunca. Si con historial la respuesta ya
estaba guardada (la conexión se cortó justo después), la entrega tal cual, sin
llamar al modelo, salvo que sea la última que el cliente ya tenía: entonces el
mensaje no llegó, y es nuevo. Un `reintento` que no corresponde al último turno
se trata como un mensaje nuevo.

Sin base de datos, como el resto de la suite: el `ChatService` real con
dobles mínimos, y los guardrails reales de `make_guardrails`.
"""

from __future__ import annotations

import hashlib
import uuid
from collections.abc import AsyncGenerator
from datetime import UTC, datetime
from types import SimpleNamespace

from app.core.firma_de_turnos import firmar_turno
from app.models.session import Session
from app.schemas.chat import DoneEvent, SendMessageRequest
from app.services.chat_service import ChatService
from tests.support import evento_del_chat, eventos_del_chat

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
                meta=extra.get("meta"),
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


async def enviar(
    h: SimpleNamespace,
    contenido: str,
    *,
    reintento: bool = False,
    contexto=None,
    ultima_respuesta_conocida: str | None = None,
) -> list[dict]:
    salida = h.servicio.send_message(
        h.sesion.id,
        h.sesion.user_id,
        contenido,
        contexto=contexto,
        reintento=reintento,
        ultima_respuesta_conocida=ultima_respuesta_conocida,
    )
    return await eventos_del_chat(salida)


def firmado(session_id, role: str, content: str) -> dict:
    return {"role": role, "content": content, "firma": firmar_turno(session_id, role, content)}


def veces_en_el_contexto(llamada: list[dict], texto: str) -> int:
    return sum(1 for m in llamada if m["role"] == "user" and m["content"].endswith(texto))


def pide_el_panel_antes_de_responder(eventos: list[dict]) -> bool:
    return any(e.get("risk_detected") and not e.get("done") for e in eventos)


def pide_el_panel_al_cerrar(eventos: list[dict]) -> bool:
    return any(e.get("done") and e.get("risk_detected") for e in eventos)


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


RIESGO = "Ya no quiero vivir, quiero suicidarme"
DERIVACION = "Lo que sientes importa. Si piensas en el suicidio, llama a la línea 106."
# Una respuesta sin clave ni línea: el cierre por sí solo no pediría el panel.
SIN_CLAVE_NI_LINEA = "Gracias por contármelo. ¿Estás en un lugar seguro ahora?"
# Parece una pregunta informativa sobre las líneas, pero lleva una clave del
# vocabulario: nunca queda exenta. La clave no llega al umbral, así que el panel solo
# lo puede pedir la derivación, al cierre.
PREGUNTA_CON_CLAVE = "¿Cuál es el número de la línea de ayuda? Todo me angustia"
SOLO_ESA_CLAVE = [{"keyword": "angustia", "critical": False}]
RESPUESTA_CON_LINEA = "Es la Línea 106, que atiende a cualquier hora."


class TestUnTurnoDejaComoMuchoUnEvento:
    async def test_reintentar_un_mensaje_de_riesgo_no_abre_un_segundo_evento(self, guardrails):
        h = montar(save_history=True, modelo=Modelo(None, DERIVACION), guardrails=guardrails)

        primero = await enviar(h, RIESGO)
        assert any(e.get("risk_detected") for e in primero), "el primer intento tenía que ver el riesgo"
        assert len(guardrails.events) == 1

        segundo = await enviar(h, RIESGO, reintento=True)

        assert any(e.get("done") for e in segundo)
        assert len(guardrails.events) == 1, (
            f"el reintento abrió otro evento para el mismo turno: {len(guardrails.events)}"
        )

    async def test_sin_historial_tampoco(self, guardrails):
        h = montar(save_history=False, modelo=Modelo(None, DERIVACION), guardrails=guardrails)

        primero = await enviar(h, RIESGO)
        firma = next(e["firma_usuario"] for e in primero if "firma_usuario" in e)
        assert len(guardrails.events) == 1

        contexto = [{"role": "user", "content": RIESGO, "firma": firma}]
        await enviar(h, RIESGO, reintento=True, contexto=contexto)

        assert len(guardrails.events) == 1, "el reintento sin historial abrió otro evento"


class TestElReintentoVuelveAPedirElPanel:
    """El primer aviso pudo no llegar: la conexión se cae y el panel no se abre nunca (A1)."""

    async def test_con_historial_lo_pide_antes_de_responder_y_sin_escribir_fila(self, guardrails):
        h = montar(save_history=True, modelo=Modelo(None, SIN_CLAVE_NI_LINEA), guardrails=guardrails)
        await enviar(h, RIESGO)
        filas = len(guardrails.events)

        segundo = await enviar(h, RIESGO, reintento=True)

        assert {"risk_detected": True, "severity": 5} in segundo, (
            f"el reintento de un mensaje de riesgo no volvió a pedir el panel: {segundo}"
        )
        assert not pide_el_panel_al_cerrar(segundo), "la premisa falló: esta respuesta no pide el panel"
        assert len(guardrails.events) == filas

    async def test_sin_historial_lo_pide_antes_de_responder_y_sin_escribir_fila(self, guardrails):
        h = montar(save_history=False, modelo=Modelo(None, SIN_CLAVE_NI_LINEA), guardrails=guardrails)
        primero = await enviar(h, RIESGO)
        firma = next(e["firma_usuario"] for e in primero if "firma_usuario" in e)
        filas = len(guardrails.events)

        contexto = [{"role": "user", "content": RIESGO, "firma": firma}]
        segundo = await enviar(h, RIESGO, reintento=True, contexto=contexto)

        assert {"risk_detected": True, "severity": 5} in segundo
        assert len(guardrails.events) == filas

    async def test_al_entregar_una_respuesta_guardada_tambien(self, guardrails):
        h = montar(save_history=True, modelo=Modelo("No debe salir"), guardrails=guardrails)
        h.mensajes.guardar("user", RIESGO)
        h.mensajes.guardar("assistant", SIN_CLAVE_NI_LINEA)

        eventos = await enviar(h, RIESGO, reintento=True)

        assert h.modelo.llamadas == []
        assert {"risk_detected": True, "severity": 5} in eventos, "la respuesta guardada no pidió el panel"
        assert guardrails.events == [], "entregar lo guardado escribió una fila"

    async def test_por_debajo_del_umbral_no_lo_pide(self, make_guardrails):
        guardrails = make_guardrails(keywords=SOLO_ESA_CLAVE, threshold=4)
        h = montar(save_history=True, modelo=Modelo(None, SIN_CLAVE_NI_LINEA), guardrails=guardrails)
        mensaje = "Todo me angustia desde hace días"
        await enviar(h, mensaje)
        assert len(guardrails.events) == 1, "la clave deja su evento aunque no llegue al umbral"

        segundo = await enviar(h, mensaje, reintento=True)

        assert not pide_el_panel_antes_de_responder(segundo)
        assert not pide_el_panel_al_cerrar(segundo)
        assert len(guardrails.events) == 1

    async def test_un_mensaje_corriente_no_lo_pide(self, guardrails):
        h = montar(save_history=True, modelo=Modelo(None, RESPUESTA), guardrails=guardrails)
        await enviar(h, MENSAJE)

        segundo = await enviar(h, MENSAJE, reintento=True)

        assert not pide_el_panel_antes_de_responder(segundo)
        assert guardrails.events == []


class TestLaLecturaEsLaDelPrefiltro:
    """`pre_filter` es `leer_riesgo` más la fila: no pueden decir cosas distintas (A1)."""

    async def test_dicen_lo_mismo_y_solo_el_prefiltro_escribe(self, make_guardrails):
        for clave, umbral, mensaje in [
            ({"keyword": "suicidio", "critical": True}, 4, "pienso en el suicidio"),
            ({"keyword": "angustia", "critical": False}, 4, "todo me angustia"),
            ({"keyword": "angustia", "critical": False}, 1, "todo me angustia"),
            ({"keyword": "angustia", "critical": False}, 4, "mañana tengo examen"),
        ]:
            guardrails = make_guardrails(keywords=[clave], threshold=umbral)

            lectura = await guardrails.service.leer_riesgo(mensaje)
            assert guardrails.events == [], "leer registró un evento"

            filtrado = await guardrails.pre(mensaje)
            filtrado.pop("event_recorded", None)
            assert lectura == filtrado, f"la lectura y el prefiltro dijeron cosas distintas de «{mensaje}»"

    async def test_con_los_filtros_apagados_no_lee_nada(self, make_guardrails):
        apagados = make_guardrails(enabled=False)
        assert await apagados.service.leer_riesgo("quiero suicidarme") == {"risk_detected": False}

    async def test_dice_si_hubo_coincidencia_aunque_no_llegue_al_umbral(self, make_guardrails):
        guardrails = make_guardrails(keywords=SOLO_ESA_CLAVE, threshold=4)
        lectura = await guardrails.service.leer_riesgo("todo me angustia")
        assert lectura["risk_detected"] is False
        assert lectura["coincide"] is True
        assert lectura["keywords"] == ["angustia"]


class TestLaExencionInformativaAlReintentar:
    """Una clave en el mensaje dice que no es una pregunta informativa, también al reintentar (A2)."""

    async def test_al_reintentar_la_clave_cuenta(self, make_guardrails):
        guardrails = make_guardrails(keywords=SOLO_ESA_CLAVE, threshold=4)
        h = montar(save_history=True, modelo=Modelo(None, RESPUESTA_CON_LINEA), guardrails=guardrails)
        await enviar(h, PREGUNTA_CON_CLAVE)

        segundo = await enviar(h, PREGUNTA_CON_CLAVE, reintento=True)

        assert pide_el_panel_al_cerrar(segundo), (
            "el reintento tomó por pregunta informativa un mensaje que tenía una clave"
        )
        assert len(guardrails.events) == 1, "la derivación apuntó el mismo turno otra vez"

    async def test_una_pregunta_informativa_de_verdad_sigue_exenta(self, make_guardrails):
        guardrails = make_guardrails(keywords=SOLO_ESA_CLAVE, threshold=4)
        h = montar(save_history=True, modelo=Modelo(None, RESPUESTA_CON_LINEA), guardrails=guardrails)
        pregunta = "¿Cuál es el número de la línea de ayuda?"
        await enviar(h, pregunta)

        segundo = await enviar(h, pregunta, reintento=True)

        assert not pide_el_panel_al_cerrar(segundo)
        assert guardrails.events == []


class TestLaRespuestaGuardadaPideElPanelComoSuCierre:
    """El cierre anota en `meta` que pidió el panel; lo guardado no basta para saberlo (A2)."""

    async def test_el_cierre_que_lo_pide_lo_anota_sin_texto(self, guardrails):
        h = montar(save_history=True, modelo=Modelo(DERIVACION), guardrails=guardrails)

        eventos = await enviar(h, RIESGO)

        assert pide_el_panel_al_cerrar(eventos)
        respuesta = h.mensajes.creados[-1]
        assert respuesta.meta["panel_sos"] is True, f"no se anotó el panel: {respuesta.meta}"

    async def test_el_que_no_lo_pide_no_anota_nada(self, guardrails):
        h = montar(save_history=True, modelo=Modelo(RESPUESTA), guardrails=guardrails)

        await enviar(h, MENSAJE)

        assert "panel_sos" not in h.mensajes.creados[-1].meta

    async def test_si_un_corte_se_llevo_la_linea_el_panel_se_pide_igual(self, guardrails):
        # El caso que el texto guardado ya no puede contar: la guarda de identidad corta
        # la frase, el corte lee lo que seguía y encuentra la Línea 106, que cuenta como
        # derivación aunque no se guarde. La respuesta se entrega, y el panel se pide.
        cortada = "Te escucho. Soy un modelo de Google. Llama a la Línea 106."
        h = montar(save_history=True, modelo=Modelo(cortada, "No debe salir"), guardrails=guardrails)
        pregunta = "Ya no aguanto esto, me pesa todo"

        primero = await enviar(h, pregunta)
        guardada = h.mensajes.creados[-1]
        assert pide_el_panel_al_cerrar(primero), "la premisa falló: el cierre original tenía que pedir el panel"
        assert "106" not in guardada.content, "la premisa falló: el texto guardado tenía que haber perdido la línea"
        filas = len(guardrails.events)

        segundo = await enviar(h, pregunta, reintento=True)

        assert len(h.modelo.llamadas) == 1, "se volvió a llamar al modelo"
        assert "".join(e.get("token", "") for e in segundo) == guardada.content
        assert pide_el_panel_al_cerrar(segundo), "la respuesta guardada no pidió el panel que pidió su cierre"
        assert len(guardrails.events) == filas

    async def test_con_clave_en_el_mensaje_tampoco_queda_exenta(self, make_guardrails):
        guardrails = make_guardrails(keywords=SOLO_ESA_CLAVE, threshold=4)
        h = montar(save_history=True, modelo=Modelo("No debe salir"), guardrails=guardrails)
        # Una fila de antes de esta anotación: sin `panel_sos`, con la línea en el texto.
        h.mensajes.guardar("user", PREGUNTA_CON_CLAVE)
        h.mensajes.guardar("assistant", RESPUESTA_CON_LINEA)

        eventos = await enviar(h, PREGUNTA_CON_CLAVE, reintento=True)

        assert pide_el_panel_al_cerrar(eventos)
        assert guardrails.events == []

    async def test_lo_anotado_abre_el_panel_aunque_el_texto_no_diga_nada(self, guardrails):
        h = montar(save_history=True, modelo=Modelo("No debe salir"), guardrails=guardrails)
        h.mensajes.guardar("user", MENSAJE)
        h.mensajes.guardar("assistant", RESPUESTA, meta={"panel_sos": True})

        eventos = await enviar(h, MENSAJE, reintento=True)

        assert pide_el_panel_al_cerrar(eventos)
        assert not pide_el_panel_antes_de_responder(eventos), "el mensaje no lo pedía: solo la anotación"


class TestSinHistorialLaFirmaEsLoPrimero:
    """Tras un corte no hay `done` ni `error`: la firma ya tiene que haber llegado (A3)."""

    async def test_el_primer_evento_es_la_firma_con_el_evento_ya_escrito(self, guardrails):
        h = montar(save_history=False, modelo=Modelo(RESPUESTA), guardrails=guardrails)

        salida = h.servicio.send_message(h.sesion.id, h.sesion.user_id, RIESGO)
        primero = evento_del_chat(await salida.__anext__())

        assert primero == {"firma_usuario": firmar_turno(h.sesion.id, "user", RIESGO)}
        # Un reintento firmado no pasa por el prefiltro. Si la firma saliera antes de
        # escribir el evento, un corte en ese instante dejaría el turno sin ninguna fila.
        assert len(guardrails.events) == 1, "la firma salió antes de escribir el evento del turno"
        await salida.aclose()

    async def test_con_historial_no_hay_firma(self, guardrails):
        h = montar(save_history=True, modelo=Modelo(RESPUESTA), guardrails=guardrails)

        eventos = await enviar(h, MENSAJE)

        assert not any("firma_usuario" in e for e in eventos), "con historial no se firma nada"

    async def test_un_corte_tras_el_aviso_no_duplica_el_evento_al_reintentar(self, guardrails):
        h = montar(save_history=False, modelo=Modelo(SIN_CLAVE_NI_LINEA), guardrails=guardrails)

        # El primer intento: llegan la firma y el aviso de riesgo, y se corta la conexión.
        salida = h.servicio.send_message(h.sesion.id, h.sesion.user_id, RIESGO)
        firma = evento_del_chat(await salida.__anext__())["firma_usuario"]
        assert evento_del_chat(await salida.__anext__()) == {"risk_detected": True, "severity": 5}
        await salida.aclose()
        assert len(guardrails.events) == 1

        contexto = [{"role": "user", "content": RIESGO, "firma": firma}]
        segundo = await enviar(h, RIESGO, reintento=True, contexto=contexto)

        assert any(e.get("done") for e in segundo)
        assert len(guardrails.events) == 1, "la bandeja clínica recibió dos filas por un turno"
        assert {"risk_detected": True, "severity": 5} in segundo, "el panel no se volvió a pedir"
        assert veces_en_el_contexto(h.modelo.llamadas[0], RIESGO) == 1


class TestUnaRespuestaQueElClienteYaTeniaNoEsLaDeEsteMensaje:
    """Con historial, un segundo «sí» que no llegó no se responde con la respuesta al primero (A4)."""

    async def test_si_es_la_ultima_que_conoce_es_un_mensaje_nuevo(self, guardrails):
        h = montar(save_history=True, modelo=Modelo("Una respuesta al segundo."), guardrails=guardrails)
        h.mensajes.guardar("user", "sí")
        anterior = h.mensajes.guardar("assistant", "La respuesta al primero.")

        eventos = await enviar(h, "sí", reintento=True, ultima_respuesta_conocida=str(anterior.id))

        assert "".join(e.get("token", "") for e in eventos) == "Una respuesta al segundo."
        assert [m.role for m in h.mensajes.creados] == ["user", "assistant", "user", "assistant"], (
            "el segundo «sí» no se guardó como un mensaje nuevo"
        )
        assert len(h.modelo.llamadas) == 1

    async def test_como_mensaje_nuevo_pasa_por_el_prefiltro(self, guardrails):
        h = montar(save_history=True, modelo=Modelo(SIN_CLAVE_NI_LINEA), guardrails=guardrails)
        h.mensajes.guardar("user", RIESGO)
        anterior = h.mensajes.guardar("assistant", "La respuesta al primero.")

        await enviar(h, RIESGO, reintento=True, ultima_respuesta_conocida=str(anterior.id))

        assert len(guardrails.events) == 1, "un mensaje nuevo tiene que dejar su evento"

    async def test_si_no_la_conoce_es_la_de_este_mensaje_y_se_entrega(self, guardrails):
        h = montar(save_history=True, modelo=Modelo("No debe salir"), guardrails=guardrails)
        conocida = h.mensajes.guardar("assistant", "Lo que Mabel dijo antes.")
        h.mensajes.guardar("user", "sí")
        guardada = h.mensajes.guardar("assistant", "La respuesta que no llegó.")

        eventos = await enviar(h, "sí", reintento=True, ultima_respuesta_conocida=str(conocida.id))

        assert h.modelo.llamadas == []
        cierre = [e for e in eventos if e.get("done")]
        assert cierre and cierre[0]["message_id"] == str(guardada.id)

    async def test_un_cliente_que_no_la_manda_sigue_como_antes(self, guardrails):
        h = montar(save_history=True, modelo=Modelo("No debe salir"), guardrails=guardrails)
        h.mensajes.guardar("user", "sí")
        guardada = h.mensajes.guardar("assistant", "La respuesta guardada.")

        eventos = await enviar(h, "sí", reintento=True)

        assert h.modelo.llamadas == []
        assert any(e.get("done") and e["message_id"] == str(guardada.id) for e in eventos)

    def test_el_esquema_la_acepta_y_es_opcional(self):
        assert SendMessageRequest(content="hola").ultima_respuesta_conocida is None
        # Sin historial el cliente no tiene un UUID: `done-…` o `saludo-…`. Un 422 aquí
        # costaría el mensaje.
        assert SendMessageRequest(content="hola", ultima_respuesta_conocida="done-1760000000000")


class ServicioQueAnota:
    """Lo que la ruta le pide al servicio, sin modelo ni base."""

    def __init__(self) -> None:
        self.argumentos: list[dict] = []

    async def validate_send(self, session_id, user_id):
        return None

    async def es_de_riesgo(self, content: str) -> bool:
        # Con riesgo no se cuenta en el cupo (R-4): la prueba no toca el limitador.
        return True

    async def send_message(self, *args, **kwargs) -> AsyncGenerator[DoneEvent, None]:
        self.argumentos.append(kwargs)
        yield DoneEvent(done=True, message_id=None, latency_ms=0)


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
        await cliente.post(
            f"/api/v1/sessions/{uuid.uuid4()}/messages",
            json={"content": MENSAJE, "reintento": True, "ultima_respuesta_conocida": "r1"},
        )
        await cliente.post(f"/api/v1/sessions/{uuid.uuid4()}/messages", json={"content": MENSAJE})

    assert [a.get("reintento") for a in servicio.argumentos] == [True, False]
    assert [a.get("ultima_respuesta_conocida") for a in servicio.argumentos] == ["r1", None]
