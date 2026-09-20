"""El estudiante pone nombre a su conversación.

Qué protege. `sessions.topic_hint` existía desde la Fase 3 cableada de
punta a punta y nadie la escribía nunca —0 de 30 sesiones en producción
al 2026-09-14— hasta que el titulado automático empezó a llenarla. Desde
el 2026-09-20 el estudiante también puede escribirla, y eso obliga a
fijar dos cosas que antes no existían.

**La asimetría con el check-in, que es deliberada.** Ajustar el check-in
de una conversación terminada se rechaza: ese dato ya entró en el
estudio. Renombrarla se permite, porque el nombre es una etiqueta para
encontrarla en la lista, no una medida — y poner orden en lo que uno ya
vivió es justo cuando hace falta. Sin esta batería, cualquiera
«unificaría» las dos reglas por parecer inconsistentes.

**Que el titulado automático no pise un nombre puesto a mano.** La
protección existe (`_maybe_title_session` se retira si ya hay título),
pero nada la defendía: un refactor podía borrarla y el síntoma sería que
a un estudiante se le renombra sola la conversación que acaba de
nombrar, mientras la está mirando.

Montaje sin base de datos, como el resto de la suite.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.models.session import Session
from app.services.chat_service import ChatService

DUENO = uuid.uuid4()
OTRA_PERSONA = uuid.uuid4()


class _Db:
    def __init__(self) -> None:
        self.commit_count = 0

    async def commit(self) -> None:
        self.commit_count += 1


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


def hacer_sesion(*, titulo: str | None = None, terminada: bool = False) -> Session:
    ahora = datetime.now(UTC)
    return Session(
        id=uuid.uuid4(),
        user_id=DUENO,
        started_at=ahora - timedelta(hours=1),
        ended_at=ahora if terminada else None,
        topic_hint=titulo,
        meta=None,
        checkin_opt_in=True,
        checkin_payload=None,
        checkin_completed_at=None,
        avatar_used=False,
        hidden_at=None,
    )


def montar(sesion: Session) -> tuple[ChatService, RepoDeSesiones]:
    repo = RepoDeSesiones([sesion])
    servicio = ChatService(
        session_repo=repo,
        message_repo=None,
        preference_repo=None,
        llm=None,
        provider_name="generic",
    )
    return servicio, repo


class TestPonerNombre:
    async def test_guarda_el_nombre(self):
        s = hacer_sesion(titulo="Sesión del 20 de septiembre")
        servicio, repo = montar(s)

        actualizada = await servicio.rename_session(s.id, DUENO, "Lo de mi mamá")

        assert actualizada.topic_hint == "Lo de mi mamá"
        assert repo.db.commit_count == 1

    async def test_recorta_los_espacios(self):
        """Un nombre con espacios delante se alinea distinto en la lista y
        parece un fallo de la aplicación."""
        s = hacer_sesion()
        servicio, _ = montar(s)

        actualizada = await servicio.rename_session(s.id, DUENO, "   Parciales   ")

        assert actualizada.topic_hint == "Parciales"

    async def test_un_nombre_de_solo_espacios_no_pasa(self):
        """El esquema exige `min_length=1`, pero eso cuenta caracteres
        ANTES de recortar: tres espacios lo pasarían y dejarían la
        conversación sin nombre visible en la lista."""
        s = hacer_sesion(titulo="Tenía nombre")
        servicio, repo = montar(s)

        with pytest.raises(ValueError, match="TITLE_EMPTY"):
            await servicio.rename_session(s.id, DUENO, "    ")
        assert s.topic_hint == "Tenía nombre"
        assert repo.db.commit_count == 0

    async def test_nadie_renombra_la_conversacion_de_otro(self):
        s = hacer_sesion(titulo="Mía")
        servicio, repo = montar(s)

        with pytest.raises(ValueError, match="ACCESS_DENIED"):
            await servicio.rename_session(s.id, OTRA_PERSONA, "Tuya")
        assert s.topic_hint == "Mía"
        assert repo.db.commit_count == 0


class TestLaAsimetriaConElCheckin:
    async def test_una_conversacion_terminada_SI_se_renombra(self):
        """A diferencia del check-in, que se rechaza. El nombre es una
        etiqueta para encontrarla, no un dato del estudio: ordenar lo que
        uno ya vivió es justo cuando hace falta. Si algún día alguien
        «unifica» las dos reglas por parecer inconsistentes, cae aquí."""
        s = hacer_sesion(titulo="Sin nombre claro", terminada=True)
        servicio, repo = montar(s)

        actualizada = await servicio.rename_session(s.id, DUENO, "La noche difícil")

        assert actualizada.topic_hint == "La noche difícil"
        assert repo.db.commit_count == 1


class TestElTituladoAutomatico:
    """`_maybe_title_session` corre tras el primer intercambio."""

    async def test_no_pisa_un_nombre_puesto_a_mano(self):
        """El síntoma de perder esta guarda sería que a un estudiante se le
        renombra sola la conversación que acaba de nombrar, mientras la
        está mirando. Se comprueba que ni siquiera llega a pedirle un
        título al modelo: `llm=None` reventaría si lo intentara."""
        s = hacer_sesion(titulo="Le puse este nombre yo")
        servicio, _ = montar(s)

        resultado = await servicio._maybe_title_session(
            s, save_history=True, user_text="hola", assistant_text="hola, cuéntame"
        )

        assert resultado is None
        assert s.topic_hint == "Le puse este nombre yo"

    async def test_sin_historial_no_titula(self):
        """Un título es una síntesis del contenido: guardarlo en la
        conversación de quien pidió no guardar historial sería quedarnos
        por la puerta de atrás con lo que decidió no dejar."""
        s = hacer_sesion()
        servicio, _ = montar(s)

        resultado = await servicio._maybe_title_session(
            s, save_history=False, user_text="hola", assistant_text="hola"
        )

        assert resultado is None
        assert s.topic_hint is None
