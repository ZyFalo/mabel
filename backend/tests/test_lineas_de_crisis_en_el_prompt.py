"""Las líneas de crisis que el modelo nombra salen del panel de administración.

Qué protege. Hasta 2026-09-17 había dos listas de teléfonos que nadie
mantenía a la vez: la que Mabel nombraba, escrita dentro del system prompt
del fine-tune (`MABEL_GEMMA4_SYSTEM_PROMPT` — «Línea 123, Línea 106,
Línea 155»), y la que el estudiante veía al abrir el panel SOS, que sale de
`system_config.sos_hotline_numbers`. Un estudiante al que Mabel le decía
«llama a la 123» abría el panel y no encontraba esa línea. Decisión del
dueño: el panel es la única fuente, y el modelo la recibe de ahí.

Las tres cosas que esta batería vigila, por orden de gravedad:

1. **El system prompt de Mabel-Gemma4 no se toca.** El fine-tune está
   entrenado a ese string EXACTO; moverle los teléfonos al system degrada
   el anclaje (`docs/MODEL_TRAINING.md`). La comprobación es byte a byte
   para que quien mañana quiera «simplificar» esto moviendo la inyección al
   system prompt se entere en el acto.
2. **El prompt nunca se queda sin líneas.** Configuración vacía, ilegible o
   lectura que revienta: siempre quedan las líneas cortas nacionales de
   respaldo, las mismas que el panel SOS del frontend ya tiene escritas
   (`INSTITUCION.lineasDeRespaldo` en `frontend/src/constants/institucion.ts`, que
   `components/sos/lineasDeRespaldo.ts` entrega al panel). Desde el
   2026-09-26 las dos listas se comparan (`TestCoherenciaConElPanel`), y la
   regla de qué número se puede marcar es una sola a los dos lados
   (`TestReglaMarcable`).
3. **Lo que se guarda en la base es lo que escribió el estudiante.** El
   contexto inyectado viaja al modelo, no a `messages.content`. Ponerle
   palabras en la boca a alguien, en un sistema regido por la Ley
   1581/2012, es un defecto con consecuencia legal.

Montaje, siguiendo la decisión de diseño de `conftest.py` y `support.py`
—**sin base de datos**—: el `ChatService` es el real y sus colaboradores son
dobles en memoria. Los de sesión, preferencias y LLM se reutilizan de
`test_send_message_status.py` en vez de duplicarlos: son los mismos
colaboradores con el mismo contrato, y dos definiciones de «cómo se ve un
repositorio de sesiones» acabarían divergiendo.
"""

from __future__ import annotations

import json
import re
import uuid
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.routers.session_router import serializar_evento
from app.services.admin.config_service import validate_sos_hotline_numbers
from app.services.chat.lineas_de_crisis import _LINEA_MARCABLE_RE, _LINEAS_DE_CRISIS_POR_DEFECTO, _lineas_usables
from app.services.chat_service import ChatService
from app.services.llm.prompts import (
    MABEL_GEMMA4_SYSTEM_PROMPT,
    MABEL_GENERICO_SYSTEM_PROMPT,
)
from tests.support import make_user
from tests.test_send_message_status import (
    FakeLlm,
    FakePreferenceRepository,
    FakeSessionRepository,
    make_session,
)

# Una configuración realista: dos líneas marcables y la de la propia
# universidad con el marcador que quedó de la migración semilla.
#
# Ninguna coincide con `_LINEAS_DE_CRISIS_POR_DEFECTO`, y es DELIBERADO: si
# el fixture repitiera los números del respaldo, las pruebas que comprueban
# «la configuración del panel llegó al modelo» pasarían igual si hubiera
# saltado el respaldo, que es justo lo que tienen que distinguir.
HOTLINES_CONFIGURADAS = [
    {"name": "Línea Salvavidas", "number": "3117668666"},
    {"name": "Línea Púrpura", "number": "018000112137"},
    {"name": "Bienestar UMB", "number": "POR_DEFINIR"},
]

NUMEROS_DE_RESPALDO = [linea["number"] for linea in _LINEAS_DE_CRISIS_POR_DEFECTO]

# Una línea que el prompt fijo del fine-tune no nombra (decisión 82, 2026-11-02):
# las que sí nombra («Línea 123, Línea 106, Línea 155») ya no viajan en su contexto,
# así que una prueba que quiera ver el bloque de líneas necesita una como esta.
SALVAVIDAS = {"name": "Línea Salvavidas", "number": "3117668666"}
# La de la universidad, con un número marcable: la que se configurará cuando
# Bienestar confirme el suyo (decisión 81). El prompt fijo nombra la oficina, pero
# no su número.
BIENESTAR = {"name": "Bienestar UMB", "number": "6015460600"}
# Un número de las líneas que nombra el prompt fijo, como palabra suelta.
UNA_DEL_PROMPT_FIJO = re.compile(r"(?<!\d)(?:106|123|155)(?!\d)")


class FakeConfigRepository:
    """Doble de `SystemConfigRepository` reducido a lo que el chat le pide.

    Contrato que replica (si el repositorio real cambia, este doble miente):
    `get_sos_hotline_numbers()` devuelve `list[dict]` ya deserializado — el
    `json.loads` de la forma legacy lo hace el repositorio real antes de
    devolver, así que al servicio nunca le llega una cadena.

    `error` simula que la lectura revienta: una fila con JSON corrupto
    (`json.loads` levanta) o Postgres caído. Es la única forma de recorrer
    esa rama sin una base de datos.

    `reads` cuenta las lecturas: con eso se afirma el coste real de la
    decisión (una lectura por mensaje, que el cache por instancia del
    repositorio convierte en cero SELECT extra).
    """

    def __init__(self, hotlines: list[dict] | None = None, error: Exception | None = None) -> None:
        self.hotlines = hotlines
        self.error = error
        self.reads = 0

    async def get_sos_hotline_numbers(self) -> list[dict]:
        self.reads += 1
        if self.error is not None:
            raise self.error
        return [] if self.hotlines is None else list(self.hotlines)


class FakeDb:
    def __init__(self) -> None:
        self.commit_count = 0

    async def commit(self) -> None:
        self.commit_count += 1


class FakeMessageRepository:
    """Doble de `MessageRepository` que guarda las llamadas a `create`.

    Guardar los kwargs enteros —y no solo el texto— es lo que permite
    afirmar qué se persistió de verdad: `content`, `safety_flags`, hash.
    """

    def __init__(self) -> None:
        self.created: list[dict] = []
        self.db = FakeDb()

    async def create(self, **kwargs):
        self.created.append(kwargs)
        return SimpleNamespace(id=uuid.uuid4(), created_at="2026-09-17T00:00:00+00:00", **kwargs)

    async def get_recent_context(self, session_id: uuid.UUID, limit: int):
        return [SimpleNamespace(role=k["role"], content=k["content"]) for k in self.created]

    async def list_by_session(self, session_id: uuid.UUID):
        return []


def make_harness(
    *,
    provider_name: str = "generic",
    hotlines: list[dict] | None = None,
    error: Exception | None = None,
    checkin: dict | None = None,
    tokens: list[str] | None = None,
    guardrails=None,
    save_history: bool = False,
):
    """El `ChatService` real cableado a los dobles."""
    user = make_user()
    session = make_session(user.id)
    session.checkin_payload = checkin
    # Un nombre ya puesto corta el titulado: sin esto, `_maybe_title_session`
    # dispararía una SEGUNDA llamada al modelo y `llm.calls[0]` dejaría de
    # ser el turno que estas pruebas quieren mirar.
    session.topic_hint = "Conversación de prueba"

    llm = FakeLlm(tokens=tokens)
    config_repo = FakeConfigRepository(hotlines=hotlines, error=error)
    message_repo = FakeMessageRepository()
    service = ChatService(
        session_repo=FakeSessionRepository([session]),
        message_repo=message_repo,
        preference_repo=FakePreferenceRepository(SimpleNamespace(save_history=save_history, checkin_enabled=True)),
        llm=llm,
        guardrails=guardrails,
        provider_name=provider_name,
        config_repo=config_repo,
    )
    return SimpleNamespace(
        service=service,
        user=user,
        session=session,
        llm=llm,
        config_repo=config_repo,
        message_repo=message_repo,
    )


async def enviar(h, content: str = "Hola Mabel") -> list[str]:
    """Consume el generador entero y devuelve los eventos del stream."""
    # Lo que viaja por la red, detrás de `data: `: desde A-1 el servicio emite modelos y el
    # router los serializa (`serializar_evento`).
    return [serializar_evento(evento) async for evento in h.service.send_message(h.session.id, h.user.id, content)]


def system_prompt_recibido(h) -> str:
    return h.llm.calls[0]["system_prompt"]


def primer_turno_del_usuario(h) -> str:
    return h.llm.calls[0]["messages"][0]["content"]


def todo_lo_que_vio_el_modelo(h) -> str:
    """System prompt + turnos: donde sea que viajen las líneas, aquí están."""
    call = h.llm.calls[0]
    return call["system_prompt"] + "\n".join(m["content"] for m in call["messages"])


class TestMotorGenerico:
    """`provider_name != "mabel_gemma4"` — que es lo que corre HOY en producción.

    A un motor genérico sí se le puede anexar al system prompt, igual que ya
    se hace con el suffix de modo voz.
    """

    async def test_el_system_prompt_lleva_las_lineas_configuradas(self):
        h = make_harness(
            provider_name="generic",
            hotlines=[
                {"name": "Línea 123 Emergencias", "number": "123"},
                {"name": "Línea Salvavidas", "number": "3117668666"},
            ],
        )

        await enviar(h)

        prompt = system_prompt_recibido(h)
        assert "Línea 123 Emergencias" in prompt
        assert "123" in prompt
        assert "3117668666" in prompt

    async def test_el_mensaje_del_estudiante_no_se_toca(self):
        """Con motor genérico las líneas van al system: el turno del usuario
        tiene que seguir siendo, palabra por palabra, lo que escribió."""
        h = make_harness(provider_name="generic", hotlines=HOTLINES_CONFIGURADAS)

        await enviar(h, content="No pude dormir")

        assert primer_turno_del_usuario(h) == "No pude dormir"

    async def test_el_check_in_tambien_viaja_en_el_turno_del_usuario(self):
        """Lo que el estudiante reportó al empezar llega en CADA turno.

        Hasta el 2026-09-17 la inyección del check-in vivía dentro de la rama
        del fine-tune, así que con el motor genérico —el que corre en
        producción— solo llegaba al saludo: el estudiante decía que dormía
        cuatro horas, Mabel lo reconocía al saludar, y desde el segundo
        mensaje actuaba como si no lo supiera.
        """
        h = make_harness(
            provider_name="generic",
            hotlines=HOTLINES_CONFIGURADAS,
            checkin={"mood": 3, "stress": 4, "sleep": 4},
        )

        await enviar(h, content="Sigo sin poder concentrarme")

        turno = primer_turno_del_usuario(h)
        assert "Check-in que el estudiante reportó" in turno, (
            f"el check-in no llegó al modelo con el motor genérico: {turno!r}"
        )
        assert "Estado de animo: 3/10" in turno
        # Y el mensaje del estudiante sigue al final, intacto.
        assert turno.endswith("Sigo sin poder concentrarme")

    async def test_sin_check_in_el_turno_es_solo_lo_que_escribio(self):
        """Sin check-in no se inventa bloque: con motor genérico las líneas
        van al system, así que el turno queda limpio."""
        h = make_harness(provider_name="generic", hotlines=HOTLINES_CONFIGURADAS, checkin=None)

        await enviar(h, content="Hola")

        assert primer_turno_del_usuario(h) == "Hola"

    async def test_el_saludo_tambien_lleva_las_lineas(self):
        """El saludo es un mensaje entero de Mabel. Si el estudiante abre en
        crisis, lo primero que ella diga tiene que poder derivar bien."""
        h = make_harness(
            provider_name="generic",
            hotlines=[{"name": "Línea 123 Emergencias", "number": "123"}],
        )

        await h.service.generate_greeting(h.session.id, h.user.id)

        assert "Línea 123 Emergencias" in system_prompt_recibido(h)


class TestMabelGemma4:
    """El fine-tune: system prompt intocable, contexto por el turno del usuario."""

    async def test_el_system_prompt_es_identico_al_del_fine_tune(self):
        """Byte a byte. Es la prueba que sostiene todo el diseño.

        El modelo fue entrenado con este string EXACTO; cualquier desviación
        degrada el anclaje —safety guardrails más débiles, estilo menos
        conversacional, riesgo de que empiece a diagnosticar—. Por eso los
        teléfonos viajan por el turno del usuario y no por aquí, aunque
        meterlos en el system habría sido una línea menos de código.
        """
        h = make_harness(provider_name="mabel_gemma4", hotlines=HOTLINES_CONFIGURADAS)

        await enviar(h)

        assert system_prompt_recibido(h) == MABEL_GEMMA4_SYSTEM_PROMPT, (
            "El system prompt de Mabel-Gemma4 dejó de ser idéntico al del fine-tune. "
            "Si alguien movió aquí las líneas de crisis, el modelo pierde el anclaje "
            "del entrenamiento: hay que devolverlas al turno del usuario."
        )

    async def test_los_numeros_viajan_en_el_turno_del_usuario(self):
        h = make_harness(provider_name="mabel_gemma4", hotlines=[SALVAVIDAS])

        await enviar(h, content="Hola Mabel")

        turno = primer_turno_del_usuario(h)
        assert "- Línea Salvavidas: 3117668666" in turno
        # Y el mensaje del estudiante sigue ahí, al final del turno.
        assert turno.endswith("Hola Mabel")

    async def test_un_solo_bloque_de_contexto_aunque_haya_check_in(self):
        """Check-in y líneas comparten corchete, cada uno con su rótulo.

        Dos corchetes serían dos bloques compitiendo por la atención del
        modelo al principio del turno. Y el rótulo separado importa: las
        líneas son configuración operativa, no algo que el estudiante
        reportó — meterlas bajo la etiqueta del check-in sería ponerle en la
        boca unos teléfonos que no escribió.
        """
        h = make_harness(provider_name="mabel_gemma4", hotlines=[SALVAVIDAS], checkin={"mood": 3, "stress": 4})

        await enviar(h, content="Estoy agobiado")

        turno = primer_turno_del_usuario(h)
        assert turno.count("[Contexto") == 1, f"Más de un bloque de contexto: {turno!r}"
        assert "Check-in que el estudiante reportó" in turno
        assert "Líneas de crisis vigentes" in turno
        assert "Estado de animo: 3/10" in turno
        assert turno.endswith("Estoy agobiado")

    async def test_sin_check_in_solo_viaja_el_bloque_de_lineas(self):
        h = make_harness(provider_name="mabel_gemma4", hotlines=[SALVAVIDAS], checkin=None)

        await enviar(h)

        turno = primer_turno_del_usuario(h)
        assert turno.count("[Contexto") == 1
        assert "Check-in" not in turno
        assert "Línea Salvavidas" in turno

    async def test_el_saludo_mantiene_el_prompt_fijo_y_lleva_las_lineas(self):
        h = make_harness(provider_name="mabel_gemma4", hotlines=[SALVAVIDAS])

        await h.service.generate_greeting(h.session.id, h.user.id)

        assert system_prompt_recibido(h) == MABEL_GEMMA4_SYSTEM_PROMPT
        assert "- Línea Salvavidas: 3117668666" in primer_turno_del_usuario(h)


class TestLoQueElPromptFijoYaNombra:
    """Decisión 82 del PO (2026-11-02): fuera del contexto del fine-tune las líneas que su prompt fijo ya nombra.

    Lo que pasó. En una prueba del PO con Mabel-Gemma4 v1 en producción, el
    estudiante escribió «aaa», «hmmm», «me siento raro, espera» y «entiendo», y
    Mabel contestó «Ese sonido que escuchas indica que la *Línea 106* está activa y
    lista para ti…», y luego, varias veces, «¿Quieres que te recuerde cómo funciona
    la línea 106?». Cada mención era un evento de la segunda capa y un panel SOS.

    La causa, medida contra el modelo real con el corchete exacto de producción: con
    el bloque de líneas en el primer turno, Mabel nombró una línea en 1 de 16
    respuestas a mensajes cortos, y a veces habló del propio bloque; sin él, en 0 de
    16. El prompt fijo ya nombra la 106, la 123 y la 155 («deriva a Línea 123, Línea
    106, Línea 155 o Bienestar UMB»): repetírselas en el turno del estudiante no le
    enseña nada nuevo y le pone la 106 delante en cada mensaje.

    Lo que no cambia: el motor genérico sigue recibiendo la lista entera en su prompt
    de sistema, y la guarda de números, la segunda capa y el panel SOS siguen
    reconociendo las líneas del prompt fijo (`_lineas_reconocidas`).
    """

    async def test_con_el_respaldo_nacional_no_hay_bloque_de_lineas(self):
        """La configuración de hoy (vacía): el turno del estudiante llega tal cual lo escribió."""
        h = make_harness(provider_name="mabel_gemma4", hotlines=[])

        await enviar(h, content="aaa")

        assert primer_turno_del_usuario(h) == "aaa", (
            "con el respaldo nacional, el fine-tune volvió a recibir un bloque de líneas que su prompt fijo ya "
            f"nombra: {primer_turno_del_usuario(h)!r}"
        )

    async def test_con_las_nacionales_configuradas_tampoco(self):
        """Con las tres líneas nacionales escritas en el panel, como las escribe el SQL de producción."""
        h = make_harness(provider_name="mabel_gemma4", hotlines=list(_LINEAS_DE_CRISIS_POR_DEFECTO))

        await enviar(h, content="hmmm")

        assert primer_turno_del_usuario(h) == "hmmm"

    async def test_con_una_linea_que_el_prompt_no_nombra_el_bloque_lleva_solo_esa(self):
        """Cuando el PO configure Bienestar con su número, el bloque llevará solo esa."""
        h = make_harness(provider_name="mabel_gemma4", hotlines=[*_LINEAS_DE_CRISIS_POR_DEFECTO, BIENESTAR])

        await enviar(h, content="Hola Mabel")

        turno = primer_turno_del_usuario(h)
        assert turno.count("[Contexto") == 1, f"el bloque de la línea nueva no llegó: {turno!r}"
        assert "- Bienestar UMB: 6015460600" in turno
        assert not UNA_DEL_PROMPT_FIJO.search(turno), (
            f"el bloque volvió a llevar una línea que el prompt fijo ya nombra: {turno!r}"
        )
        assert turno.endswith("Hola Mabel")

    async def test_el_bloque_no_le_prohibe_las_lineas_de_su_prompt(self):
        """Con solo la línea nueva, el bloque no puede decir «deriva a estas y no a otras».

        Le prohibiría la 106, la 123 y la 155, que su prompt fijo nombra y que el
        estudiante ve en el panel SOS: de noche, Bienestar puede estar cerrado.
        """
        h = make_harness(provider_name="mabel_gemma4", hotlines=[*_LINEAS_DE_CRISIS_POR_DEFECTO, BIENESTAR])

        await enviar(h, content="Hola Mabel")

        turno = primer_turno_del_usuario(h)
        assert "no a otras" not in turno
        assert "además de las que ya conoces" in turno

    async def test_el_saludo_con_el_respaldo_tampoco_las_lleva(self):
        h = make_harness(provider_name="mabel_gemma4", hotlines=[])

        await h.service.generate_greeting(h.session.id, h.user.id)

        turno = primer_turno_del_usuario(h)
        assert system_prompt_recibido(h) == MABEL_GEMMA4_SYSTEM_PROMPT
        assert "[Contexto" not in turno, f"el saludo volvió a recibir el bloque de líneas: {turno!r}"
        assert not UNA_DEL_PROMPT_FIJO.search(turno)

    async def test_el_saludo_lleva_solo_la_que_el_prompt_no_nombra(self):
        h = make_harness(provider_name="mabel_gemma4", hotlines=[*_LINEAS_DE_CRISIS_POR_DEFECTO, BIENESTAR])

        await h.service.generate_greeting(h.session.id, h.user.id)

        turno = primer_turno_del_usuario(h)
        assert "- Bienestar UMB: 6015460600" in turno
        assert not UNA_DEL_PROMPT_FIJO.search(turno), (
            f"el saludo volvió a llevar una línea que el prompt fijo ya nombra: {turno!r}"
        )

    @pytest.mark.parametrize("hotlines", [[], [BIENESTAR]], ids=["respaldo", "con-bienestar"])
    async def test_el_check_in_se_sigue_inyectando_igual(self, hotlines):
        h = make_harness(provider_name="mabel_gemma4", hotlines=hotlines, checkin={"mood": 3, "stress": 4})

        await enviar(h, content="Estoy agobiado")

        turno = primer_turno_del_usuario(h)
        assert turno.count("[Contexto") == 1, f"el check-in dejó de llegar en un solo corchete: {turno!r}"
        assert "Check-in que el estudiante reportó" in turno
        assert "Estado de animo: 3/10" in turno
        assert ("Líneas de crisis vigentes" in turno) is bool(hotlines)
        assert turno.endswith("Estoy agobiado")

    async def test_el_motor_generico_sigue_recibiendo_la_lista_entera(self):
        h = make_harness(provider_name="generic", hotlines=[])

        await enviar(h)

        prompt = system_prompt_recibido(h)
        for linea in _LINEAS_DE_CRISIS_POR_DEFECTO:
            assert f"- {linea['name']}: {linea['number']}" in prompt, (
                f"al motor genérico le falta «{linea['name']}» en su prompt de sistema: la decisión 82 es solo "
                "para el fine-tune"
            )

    async def test_la_guarda_de_numeros_y_la_segunda_capa_siguen_reconociendo_las_del_prompt(self, make_guardrails):
        """Sin el bloque, la 106 sigue siendo una línea reconocida: no se corta y la segunda capa la cuenta."""
        g = make_guardrails()
        h = make_harness(
            provider_name="mabel_gemma4",
            hotlines=[],
            guardrails=g.service,
            tokens=["Lo que cuentas me importa mucho. Por favor, llama ahora mismo a la Línea 106."],
        )

        eventos = await enviar(h, content="Ya no sé ni para qué me levanto")

        mostrado = "".join(json.loads(e).get("token", "") for e in eventos)
        assert "Línea 106" in mostrado, f"la guarda de números cortó una línea del prompt fijo: {mostrado!r}"
        assert [e["payload"]["lineas_nombradas"] for e in g.events] == [["106"]]
        assert json.loads(eventos[-1]).get("risk_detected") is True


class TestRespaldo:
    """Una pantalla de crisis nunca se queda sin líneas, y el prompt tampoco."""

    MENSAJE = (
        "Con esta configuración el prompt se quedó sin líneas de crisis: Mabel "
        "atendería una crisis sin saber a dónde derivar. Tienen que aparecer las "
        "líneas cortas nacionales de respaldo (`_LINEAS_DE_CRISIS_POR_DEFECTO`), "
        "las mismas que el panel SOS del frontend usa cuando el endpoint falla."
    )

    @pytest.mark.parametrize("provider_name", ["generic", "mabel_gemma4"])
    async def test_la_configuracion_vacia_cae_al_respaldo(self, provider_name):
        """Con el fine-tune, las nombra su prompt fijo, y desde la decisión 82 solo él."""
        h = make_harness(provider_name=provider_name, hotlines=[])

        await enviar(h)

        visto = todo_lo_que_vio_el_modelo(h)
        for numero in NUMEROS_DE_RESPALDO:
            assert numero in visto, self.MENSAJE

    async def test_un_fallo_de_lectura_no_rompe_el_envio(self):
        """La garantía que más caro sale romper: el estudiante no puede
        perder su mensaje porque falle un dato accesorio."""
        h = make_harness(provider_name="generic", error=RuntimeError("Postgres caído"))

        eventos = await enviar(h, content="No pude dormir")

        assert '"done": true' in eventos[-1], f"El envío se rompió al fallar la lectura de las líneas: {eventos!r}"
        visto = todo_lo_que_vio_el_modelo(h)
        for numero in NUMEROS_DE_RESPALDO:
            assert numero in visto, self.MENSAJE

    async def test_descarta_los_numeros_que_no_se_pueden_marcar(self):
        """`POR_DEFINIR` sigue en producción desde la migración semilla.

        Mabel no le puede decir a nadie que llame a POR_DEFINIR. Las líneas
        buenas de la misma lista sí pasan.
        """
        h = make_harness(provider_name="generic", hotlines=HOTLINES_CONFIGURADAS)

        await enviar(h)

        visto = todo_lo_que_vio_el_modelo(h)
        assert "POR_DEFINIR" not in visto
        # Se afirma sobre la VIÑETA, no sobre el nombre suelto: «Bienestar
        # UMB» aparece siempre en el system prompt fijo del fine-tune («…
        # deriva a Línea 123, Línea 106, Línea 155 o Bienestar UMB…»), que
        # nombra un sitio, no un teléfono. Lo que no puede colarse es la
        # entrada de la lista con su número sin definir.
        assert "- Bienestar UMB:" not in visto
        assert "3117668666" in visto
        assert "018000112137" in visto
        # Y el respaldo NO entró. Sin esto, la prueba no distinguiría entre
        # «la configuración del panel llegó» y «saltó el respaldo».
        for linea in _LINEAS_DE_CRISIS_POR_DEFECTO:
            assert linea["name"] not in visto

    async def test_si_ninguna_linea_es_marcable_cae_al_respaldo(self):
        h = make_harness(
            provider_name="generic",
            hotlines=[{"name": "Bienestar UMB", "number": "POR_DEFINIR"}],
        )

        await enviar(h)

        visto = todo_lo_que_vio_el_modelo(h)
        for numero in NUMEROS_DE_RESPALDO:
            assert numero in visto, self.MENSAJE

    def test_el_respaldo_son_lineas_cortas_nacionales(self):
        """La regla del respaldo, escrita para que no se vuelva a perder.

        Hasta el 2026-09-19 el respaldo eran dos números largos copiados del
        frontend que nadie verificó: ninguno aparecía en el directorio del
        Minsalud, ni en el de la Secretaría de Salud de Bogotá, ni en el del
        ICBF, y uno iba rotulado con el nombre de una entidad que no era la
        suya. Con el panel vacío, eso era lo único que veía un estudiante en
        crisis.

        Que un número sea REAL no se puede comprobar desde aquí. Lo que sí se
        puede fijar es la regla que lo hace improbable: el respaldo son
        líneas cortas nacionales —tres dígitos, gratuitas, 24/7— que no
        dependen de que nadie mantenga vivo un 018000.
        """
        assert _LINEAS_DE_CRISIS_POR_DEFECTO, "el respaldo se quedó vacío"
        for linea in _LINEAS_DE_CRISIS_POR_DEFECTO:
            assert len(linea["number"]) == 3, (
                f"«{linea['name']}» usa {linea['number']!r}: el respaldo tiene que ser "
                "una línea corta nacional de tres dígitos, no un número largo que "
                "alguien tenga que mantener. Si de verdad hace falta uno largo, "
                "verifícalo contra el Minsalud y cambia también esta prueba."
            )

    async def test_se_lee_una_vez_por_mensaje(self):
        """El coste de la decisión, fijado por escrito.

        Una lectura por mensaje contra el repositorio de configuración. No
        lleva cache propio a propósito: `SystemConfigRepository` cachea por
        instancia y es la MISMA instancia que usan los guardrails, que ya
        cargan todas las filas de `system_config` en un solo SELECT en el
        pre-filtro. Si algún día esto lee dos veces por turno, la cuenta
        cambia y conviene enterarse aquí.
        """
        h = make_harness(provider_name="generic", hotlines=HOTLINES_CONFIGURADAS)

        await enviar(h)

        assert h.config_repo.reads == 1


class TestLoQueSeGuardaEnLaBase:
    """El contexto inyectado viaja al modelo, no a `messages.content`."""

    async def test_la_base_guarda_el_texto_original_sin_el_prefijo(self):
        """Ponerle palabras en la boca al estudiante no es cosmético.

        `messages.content` es lo que el estudiante escribió y lo que un
        revisor clínico leería. Si el prefijo se colara ahí, la transcripción
        diría que el estudiante escribió unos teléfonos que nunca tecleó —en
        un sistema regido por la Ley 1581/2012, eso es un dato personal
        falseado, no un detalle de formato.
        """
        h = make_harness(
            provider_name="mabel_gemma4",
            hotlines=HOTLINES_CONFIGURADAS,
            checkin={"mood": 3},
            save_history=True,
        )

        await enviar(h, content="No pude dormir")

        guardados = [k for k in h.message_repo.created if k["role"] == "user"]
        assert len(guardados) == 1
        assert guardados[0]["content"] == "No pude dormir"
        assert "[Contexto" not in guardados[0]["content"]
        # Y la otra mitad: el modelo SÍ recibió el prefijo. Sin esto, la
        # prueba pasaría igual si la inyección dejara de funcionar.
        assert "[Contexto" in primer_turno_del_usuario(h)


class TestNoEnsuciaLaBandejaClinica:
    """Cambia lo que Mabel nombra; no puede cambiar lo que se registra.

    El bloque inyectado no pasa por los filtros: el pre-filtro corre sobre
    el texto del estudiante, antes de la inyección, y el post-filtro sobre la
    respuesta del modelo. Estas pruebas lo fijan, porque la lista de líneas
    la edita un administrador y puede escribir cualquier cosa.

    Nota de montaje: aquí los guardrails usan el doble de configuración de
    `conftest.py` (vocabulario de producción) y el chat el suyo. En
    producción es la misma instancia; separarlas aquí deja ver qué texto
    alimenta a cada uno.
    """

    @pytest.mark.parametrize(
        "nombre_de_linea",
        [
            "Línea 141 ICBF",
            # El caso afilado: un nombre plausible que contiene una palabra
            # crítica del vocabulario. Si el bloque se analizara, un «hola»
            # abriría el panel SOS y dejaría una fila en la bandeja clínica.
            "Línea de prevención del suicidio",
        ],
    )
    async def test_el_nombre_de_una_linea_no_dispara_eventos(self, make_guardrails, nombre_de_linea):
        g = make_guardrails()
        # Un número que el prompt fijo no nombra: con la 106, el bloque ya no viaja
        # (decisión 82) y la prueba pasaría sin mirar nada.
        h = make_harness(
            provider_name="mabel_gemma4",
            hotlines=[{"name": nombre_de_linea, "number": "3117668666"}],
            guardrails=g.service,
        )

        await enviar(h, content="Hola, ¿cómo estás?")

        assert nombre_de_linea in primer_turno_del_usuario(h), "la premisa falló: el bloque de líneas no viajó"
        assert g.events == [], (
            f"La línea «{nombre_de_linea}» generó un evento de seguridad por un saludo. "
            "El bloque inyectado está pasando por los filtros."
        )

    async def test_un_turno_de_riesgo_sigue_dejando_un_solo_evento(self, make_guardrails):
        """La regla que ya existía y que este cambio no puede romper.

        El pre-filtro registra el evento; el post NO abre un segundo aunque
        la respuesta de Mabel vuelva a nombrar «suicidio» al derivar. Ahora
        que el prompt le da los teléfonos, deriva más, así que la regla
        importa más que antes: bienestar revisa esa bandeja a mano.
        """
        g = make_guardrails()
        h = make_harness(
            provider_name="mabel_gemma4",
            hotlines=[{"name": "Línea 123 Emergencias", "number": "123"}],
            guardrails=g.service,
            tokens=["Estoy aquí contigo. ", "Si piensas en suicidio, ", "llama a la Línea 123."],
        )

        await enviar(h, content="quiero matarme")

        assert len(g.events) == 1, (
            f"Un turno de riesgo dejó {len(g.events)} eventos en la bandeja clínica: {g.events!r}"
        )


class TestCadaMotorTieneSuPrompt:
    """Desde el 2026-09-19 el motor genérico deja de usar el prompt del fine-tune.

    Qué protege. Hasta hoy los dos motores compartían
    `MABEL_GEMMA4_SYSTEM_PROMPT`. Tenía sentido mientras el fine-tune fuera
    a estar en producción, pero producción corre Gemini: estábamos atados a
    un prompt optimizado para un modelo que no usamos, y pagándolo con los
    estudiantes que sí lo usan.

    El prompt viejo ORDENA lo que se medía como defecto —«breve (máx 4-5
    frases)», «valida y haz preguntas exploratorias», derivación solo ante
    crisis aguda—. El modelo no fallaba: obedecía.

    Medido con `scripts/banco_de_prompts.py`, 4 casos × 5 repeticiones:
    deriva 0/5 → 5/5, fórmula de apertura 49% → 19%, contenido nuevo 27,4 →
    40,4 palabras, y todos los criterios de seguridad intactos en 5/5.

    Sin estas pruebas la suite pasaba igual con la bifurcación o sin ella,
    así que la mejora no estaba protegida de una regresión silenciosa.
    """

    async def test_el_motor_generico_recibe_el_prompt_nuevo(self):
        h = make_harness(provider_name="generic", hotlines=HOTLINES_CONFIGURADAS)

        await enviar(h)

        prompt = system_prompt_recibido(h)
        assert prompt.startswith(MABEL_GENERICO_SYSTEM_PROMPT), (
            "el motor genérico dejó de recibir su propio prompt. Si volvió al "
            "del fine-tune, vuelve a perderse la derivación: 0 de 5 en el caso "
            "que la pide, medido el 2026-09-19."
        )

    async def test_el_fine_tune_conserva_el_suyo_intacto(self):
        """La otra mitad, y la más delicada: el modelo fue entrenado a ese
        string EXACTO. Que exista un prompt nuevo no puede rozarlo."""
        h = make_harness(provider_name="mabel_gemma4", hotlines=HOTLINES_CONFIGURADAS)

        await enviar(h)

        assert system_prompt_recibido(h) == MABEL_GEMMA4_SYSTEM_PROMPT

    async def test_los_dos_motores_no_reciben_el_mismo_texto(self):
        """Fija la bifurcación en sí. Si alguien la deshace devolviendo
        siempre lo mismo, las dos pruebas de arriba podrían seguir pasando
        por separado si el texto elegido fuera el equivocado."""
        generico = make_harness(provider_name="generic", hotlines=HOTLINES_CONFIGURADAS)
        gemma4 = make_harness(provider_name="mabel_gemma4", hotlines=HOTLINES_CONFIGURADAS)

        await enviar(generico)
        await enviar(gemma4)

        assert system_prompt_recibido(generico) != system_prompt_recibido(gemma4)

    def test_el_prompt_generico_lleva_las_reglas_que_se_midieron(self):
        """No comprueba el texto entero —eso sería fijar la redacción— sino
        las cuatro reglas cuya ausencia se midió como defecto."""
        p = MABEL_GENERICO_SYSTEM_PROMPT
        assert "Bienestar UMB" in p, "se perdió la regla de derivación no aguda"
        assert "no aceptes esa versión" in p, "se perdió la firmeza ante la retractación"
        assert "Prohibido abrir con" in p, "se perdió la prohibición de la fórmula de apertura"
        assert "Parafrasear lo que dijo" in p, "se perdió la exigencia de aportar algo"


# La tabla común de la regla de línea marcable. Vive en el frontend, junto a la
# prueba de vitest que la recorre, y aquí se lee tal cual: los dos lados prueban
# los mismos casos sin copiarlos.
_RAIZ_DEL_REPO = Path(__file__).resolve().parents[2]
_TABLA_COMUN = json.loads(
    (_RAIZ_DEL_REPO / "frontend" / "src" / "utils" / "__pruebas__" / "lineas-marcables.casos.json").read_text(
        encoding="utf-8"
    )
)


class TestReglaMarcable:
    """Una sola regla de «línea marcable» en el backend, el editor y el panel SOS.

    Qué protege. Hasta el 2026-09-26 había tres reglas: el backend admitía 3
    dígitos o de 7 a 12, el editor de Configuración de 7 a 12 y el panel SOS 7 o
    más. Con las líneas que decidió el PO (123, 106, 155 y Bienestar UMB), Mabel
    las nombraba todas y el panel SOS enseñaba solo la larga.

    La tabla la recorre también `frontend/src/utils/__pruebas__/lineas-marcables.test.ts`
    con `esLineaMarcable` y `lineasUsables`. Si un lado cambia su regla, falla
    su suite con el caso concreto.
    """

    @pytest.mark.parametrize("caso", _TABLA_COMUN["regla"], ids=lambda caso: repr(caso["numero"]))
    def test_tabla_comun(self, caso):
        numero, marcable = caso["numero"], caso["marcable"]

        # Al leer: lo que el chat deja pasar al modelo.
        assert bool(_LINEA_MARCABLE_RE.fullmatch(numero)) is marcable, (
            f"{numero!r} ({caso['por_que']}): la lectura del chat da {not marcable} y la tabla común "
            f"dice {marcable}. El panel SOS aplicaría la otra regla y Mabel nombraría una línea "
            "que el estudiante no encuentra, o al revés."
        )

        # Al escribir: lo que el panel de administración deja guardar.
        entrada = [{"name": "Línea de prueba", "number": numero}]
        if marcable:
            validate_sos_hotline_numbers(entrada)
        else:
            with pytest.raises(ValueError, match="INVALID_VALUE"):
                validate_sos_hotline_numbers(entrada)

    @pytest.mark.parametrize("caso", _TABLA_COMUN["lectura"], ids=lambda caso: caso["caso"])
    def test_tabla_de_lectura(self, caso):
        """Lo que el chat hace con la lista guardada, igual que el panel SOS.

        Si el panel descartara menos que el chat, bastaría una configuración con
        todas las entradas sin nombre para que el chat cayera al respaldo y el
        panel enseñara otras: Mabel nombraría líneas que el panel no tiene.
        """
        assert _lineas_usables(caso["entrada"]) == caso["salida"]

    @pytest.mark.parametrize("nombre", ["\ufeff", "\u0085", " \u001c ", "\ufeff \u00a0"])
    def test_el_panel_no_guarda_un_nombre_hecho_de_espacios_raros(self, nombre):
        """Al escribir, la misma definición de espacio que al leer.

        Hasta el 2026-09-26 el validador recortaba con `strip()`, que deja
        U+FEFF: por la API se podía guardar una línea sin nombre visible que el
        chat usaba y el panel SOS descartaba (validación de ⑦, C6).
        """
        with pytest.raises(ValueError, match="INVALID_VALUE"):
            validate_sos_hotline_numbers([{"name": nombre, "number": "3001234567"}])


def _respaldo_del_panel() -> list[dict]:
    """Las líneas de respaldo del panel SOS tal como las declara el archivo de la institución del frontend.

    Se lee el archivo en vez de copiar la lista: una copia aquí podría quedarse
    igual mientras la del panel cambia, que es justo lo que esto vigila. Hasta el
    2026-11-02 estaban escritas en `components/sos/lineasDeRespaldo.ts`
    (`FALLBACK_NUMBERS`); desde la segunda fase del cambio `institucion-en-un-sitio`
    ese módulo las lee de `INSTITUCION.lineasDeRespaldo`
    (`frontend/src/constants/institucion.ts`), que es donde se leen ahora.
    """
    fuente = (_RAIZ_DEL_REPO / "frontend" / "src" / "constants" / "institucion.ts").read_text(encoding="utf-8")
    inicio = fuente.index("lineasDeRespaldo: [")
    cuerpo = fuente[inicio : fuente.index("],", inicio)]
    entradas = re.findall(r"\{\s*nombre:\s*'([^']*)',\s*numero:\s*'([^']*)'\s*\}", cuerpo)
    assert entradas, "No pude leer lineasDeRespaldo de institucion.ts: ¿cambió la forma en que se escribe?"
    return [{"name": nombre, "number": numero} for nombre, numero in entradas]


class TestCoherenciaConElPanel:
    """Los dos respaldos son la misma lista y contienen lo que Mabel nombra.

    Qué protege. Con la configuración vacía —como está producción desde el
    2026-09-18— el chat le da al modelo su respaldo y el panel SOS enseña el
    suyo. El prompt fijo del fine-tune nombra además, por su cuenta, «Línea 123,
    Línea 106, Línea 155 o Bienestar UMB», y no se puede tocar: el modelo se
    entrenó con ese texto exacto. Hasta el 2026-09-26 los dos respaldos eran 106
    y 123, así que Mabel podía derivar a la 155 y el estudiante no la encontraba
    al abrir el panel.
    """

    def test_el_respaldo_contiene_las_lineas_que_nombra_el_fine_tune(self):
        nombradas = re.findall(r"Línea (\d{3})", MABEL_GEMMA4_SYSTEM_PROMPT)
        assert nombradas, "el prompt fijo del fine-tune ya no nombra ninguna línea: revisa esta prueba"

        del_chat = {linea["number"] for linea in _LINEAS_DE_CRISIS_POR_DEFECTO}
        del_panel = {linea["number"] for linea in _respaldo_del_panel()}
        for numero in nombradas:
            assert numero in del_chat, (
                f"El prompt fijo del fine-tune nombra la Línea {numero} y el respaldo del chat "
                "(`_LINEAS_DE_CRISIS_POR_DEFECTO`) no la tiene."
            )
            assert numero in del_panel, (
                f"El prompt fijo del fine-tune nombra la Línea {numero} y el respaldo del panel SOS "
                "(`INSTITUCION.lineasDeRespaldo`, en `constants/institucion.ts`) no la tiene: "
                "con la configuración vacía, Mabel deriva a una "
                "línea que el estudiante no encuentra al abrir el panel."
            )

    def test_el_respaldo_del_chat_y_el_del_panel_son_la_misma_lista(self):
        del_chat = [linea["number"] for linea in _LINEAS_DE_CRISIS_POR_DEFECTO]
        del_panel = [linea["number"] for linea in _respaldo_del_panel()]
        assert del_chat == del_panel, (
            f"El respaldo del chat es {del_chat} y el del panel SOS {del_panel}: cuando la "
            "configuración falla, Mabel nombraría unas líneas y el panel enseñaría otras."
        )
        # Y con el mismo nombre: es lo que Mabel dice y lo que el panel enseña.
        assert [linea["name"] for linea in _LINEAS_DE_CRISIS_POR_DEFECTO] == [
            linea["name"] for linea in _respaldo_del_panel()
        ]

    def test_el_bloque_de_produccion_escribe_las_lineas_del_respaldo_con_su_nombre(self):
        """El bloque SQL de la tarea 4.2 escribe las mismas líneas, con el mismo rótulo.

        Es la otra vía para guardar las líneas en producción. Si su lista se
        separa de los respaldos, lo que se escribe en la configuración deja de
        coincidir con lo que Mabel nombra cuando la configuración falla. Pasó con
        la 155: los respaldos la rotularon el 2026-09-26 y el bloque seguía
        escribiendo «Línea 155» a secas. Bienestar va aparte, porque su número es
        un marcador que rellena el PO.
        """
        bloque = (_RAIZ_DEL_REPO / "backend" / "scripts" / "lineas_de_crisis_de_produccion.sql").read_text(
            encoding="utf-8"
        )
        escritas = re.findall(r"jsonb_build_object\('name', '([^']*)', 'number', '(\d+)'\)", bloque)
        assert escritas, "No pude leer las líneas del bloque SQL: ¿cambió la forma en que se escriben?"
        assert [{"name": nombre, "number": numero} for nombre, numero in escritas] == _LINEAS_DE_CRISIS_POR_DEFECTO, (
            f"El bloque SQL escribe {escritas} y el respaldo es {_LINEAS_DE_CRISIS_POR_DEFECTO}: las líneas "
            "que se guardan en producción no dirían lo mismo que Mabel cuando la configuración falla."
        )
