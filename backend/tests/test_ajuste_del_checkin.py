"""El estudiante puede volver sobre su check-in inicial.

Qué protege. `update_checkin` gobierna el único dato que la tesis mide
antes de que empiece la conversación —`checkin_payload`, que sale para la
tesis al cierre con `scripts/checkins_de_la_tesis.py`; el panel no lo lee
desde el 2026-10-17— y hasta hoy no tenía ni una prueba. Esta batería se escribe ANTES de
cambiarlo, con el comportamiento que el servicio tiene hoy, para que el
cambio se vea como lo que es y no como una casualidad.

Las cuatro cosas que vigila:

1. **Un check-in que faltaba se completa.** Es el camino de siempre.
2. **Una conversación terminada no se reescribe.** Lo que se cerró queda
   cerrado; si no, se podría editar el «cómo llegué» de una sesión que
   ya produjo su dato.
3. **Nadie toca el check-in de otra persona.** `get_session` compara el
   dueño, y esa comparación no estaba cubierta por nada.
4. **Una reescritura deja rastro.** Es lo que cambia hoy: antes el
   servicio respondía 409 y el estudiante no tenía salida. Ahora se
   permite, pero el valor anterior y el momento quedan guardados, porque
   una edición silenciosa convertiría «cómo llegué» en «cómo lo recuerdo
   ahora» sin que el análisis pudiera distinguirlas.

Montaje, siguiendo la decisión de `conftest.py` —**sin base de datos**—:
el servicio es el real y el repositorio un doble mínimo. Los otros tres
colaboradores de `ChatService` van en `None` a propósito: este camino no
los toca, y pasar dobles de mentira sugeriría que sí.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest

from app.models.session import Session
from app.services.chat_service import ChatService

DUENO = uuid.uuid4()
OTRA_PERSONA = uuid.uuid4()

PAYLOAD_INICIAL = {"mood": 3, "energy": 2, "note": "semana dura"}
PAYLOAD_CORREGIDO = {"mood": 8, "energy": 4, "note": "me equivoque al marcar"}


class _Db:
    """Lo único que el servicio le pide a la sesión de base de datos."""

    def __init__(self) -> None:
        self.commit_count = 0

    async def commit(self) -> None:
        self.commit_count += 1


class RepoDeSesiones:
    """Doble mínimo. Propio y no importado de otra batería a propósito:
    dos ficheros de prueba que comparten dobles quedan atados, y el de
    `test_cierre_del_turno.py` existe para observar otra cosa."""

    def __init__(self, sesiones: list[Session]) -> None:
        self.sessions = {s.id: s for s in sesiones}
        self.db = _Db()

    async def get_by_id(self, session_id, include_hidden: bool = False):
        return self.sessions.get(session_id)

    async def update(self, session, **campos):
        for clave, valor in campos.items():
            setattr(session, clave, valor)
        return session

    async def fusionar_meta(self, session_id, aplicar):
        """Como `SessionRepository.fusionar_meta`: `aplicar` recibe una copia del `meta` vigente y la fila.

        Aquí no hay otra petición que escriba en medio: eso lo prueba
        `test_escrituras_de_la_sesion.py`, con el repositorio real.
        """
        session = self.sessions[session_id]
        session.meta = aplicar(dict(session.meta or {}), session)
        return session


def hacer_sesion(
    *,
    payload: dict | None = None,
    completado_hace: timedelta | None = None,
    terminada: bool = False,
    meta: dict | None = None,
) -> Session:
    ahora = datetime.now(UTC)
    return Session(
        id=uuid.uuid4(),
        user_id=DUENO,
        started_at=ahora - timedelta(hours=1),
        ended_at=ahora if terminada else None,
        topic_hint=None,
        meta=meta,
        checkin_opt_in=True,
        checkin_payload=payload,
        checkin_completed_at=(ahora - completado_hace) if completado_hace else None,
        avatar_used=False,
        hidden_at=None,
    )


class RepoDeMensajes:
    """Solo sabe cuántas veces escribió el estudiante.

    Entró aquí el 2026-09-20 y su llegada la anunció una prueba: hasta
    entonces `message_repo` iba en `None` con un comentario que decía que
    si algún día esta ruta lo tocaba, la batería reventaría señalando la
    línea nueva. Es exactamente lo que pasó al detectar los check-in
    tardíos. Se deja escrito porque es la prueba de que ese `None` no era
    dejadez sino un detector."""

    def __init__(self, mensajes_del_estudiante: int = 0) -> None:
        self.mensajes_del_estudiante = mensajes_del_estudiante

    async def count_user_messages(self, session_id) -> int:
        return self.mensajes_del_estudiante


def montar(sesion: Session, mensajes_del_estudiante: int = 0) -> tuple[ChatService, RepoDeSesiones]:
    repo = RepoDeSesiones([sesion])
    # `preference_repo` y `llm` siguen en None: esta ruta no los toca, y
    # pasar dobles de mentira sugeriría que sí.
    servicio = ChatService(
        session_repo=repo,
        message_repo=RepoDeMensajes(mensajes_del_estudiante),
        preference_repo=None,
        llm=None,
        provider_name="generic",
    )
    return servicio, repo


class TestElCaminoDeSiempre:
    async def test_completa_un_checkin_que_faltaba(self):
        s = hacer_sesion()
        servicio, repo = montar(s)

        actualizada = await servicio.update_checkin(s.id, DUENO, PAYLOAD_INICIAL)

        assert actualizada.checkin_payload == PAYLOAD_INICIAL
        assert actualizada.checkin_completed_at is not None
        assert repo.db.commit_count == 1

    async def test_no_deja_rastro_de_edicion_la_primera_vez(self):
        """La primera vez no es una edición: no hay nada anterior que
        guardar, y una entrada vacía en `meta` haría contar como editadas
        sesiones que nunca se tocaron."""
        s = hacer_sesion()
        servicio, _ = montar(s)

        actualizada = await servicio.update_checkin(s.id, DUENO, PAYLOAD_INICIAL)

        assert not (actualizada.meta or {}).get("checkin_ediciones")


class TestElCheckinQueLlegaTarde:
    """Responder el check-in con la conversación ya empezada.

    El caso existe desde que una sesión puede nacer escribiendo: se crea
    con el primer mensaje, sin check-in, y el estudiante puede querer
    responderlo después. Funciona —el prompt se reconstruye en cada
    mensaje, así que Mabel lo usa de ahí en adelante— pero el dato deja
    de medir «cómo llegué» y pasa a medir «cómo estoy después de hablar
    un rato»: un pretest tomado durante el tratamiento. Por eso se marca.
    """

    async def test_se_marca_cuando_el_estudiante_ya_habia_escrito(self):
        s = hacer_sesion()
        servicio, _ = montar(s, mensajes_del_estudiante=3)

        actualizada = await servicio.update_checkin(s.id, DUENO, PAYLOAD_INICIAL)

        assert actualizada.meta["checkin_tardio"] is True
        assert actualizada.checkin_payload == PAYLOAD_INICIAL

    async def test_no_se_marca_si_nadie_habia_escrito(self):
        """El saludo de Mabel no cuenta: lo genera el sistema al abrir la
        conversación, y marcar por él daría por tardías todas las sesiones
        que empiezan por el formulario. Por eso se cuenta `role='user'`."""
        s = hacer_sesion()
        servicio, _ = montar(s, mensajes_del_estudiante=0)

        actualizada = await servicio.update_checkin(s.id, DUENO, PAYLOAD_INICIAL)

        assert not (actualizada.meta or {}).get("checkin_tardio")

    async def test_ajustar_uno_ya_respondido_no_lo_marca_como_tardio(self):
        """Son dos cosas distintas y no deben confundirse en el análisis:
        «lo respondí tarde» habla de CUÁNDO se respondió por primera vez;
        «lo ajusté» habla de que había uno y se cambió."""
        s = hacer_sesion(payload=PAYLOAD_INICIAL, completado_hace=timedelta(minutes=20))
        servicio, _ = montar(s, mensajes_del_estudiante=5)

        actualizada = await servicio.update_checkin(s.id, DUENO, PAYLOAD_CORREGIDO)

        assert not actualizada.meta.get("checkin_tardio")
        assert len(actualizada.meta["checkin_ediciones"]) == 1


class TestLasGuardasQueSeQuedan:
    async def test_una_conversacion_terminada_no_se_reescribe(self):
        s = hacer_sesion(payload=PAYLOAD_INICIAL, completado_hace=timedelta(minutes=30), terminada=True)
        servicio, repo = montar(s)

        with pytest.raises(ValueError, match="SESSION_ENDED"):
            await servicio.update_checkin(s.id, DUENO, PAYLOAD_CORREGIDO)
        assert s.checkin_payload == PAYLOAD_INICIAL
        assert repo.db.commit_count == 0

    async def test_nadie_toca_el_checkin_de_otra_persona(self):
        """`get_session` compara el dueño. Sin esta prueba, quitar esa
        comparación dejaría a cualquiera reescribir el estado de ánimo
        inicial de otro estudiante conociendo un id."""
        s = hacer_sesion()
        servicio, repo = montar(s)

        with pytest.raises(ValueError, match="ACCESS_DENIED"):
            await servicio.update_checkin(s.id, OTRA_PERSONA, PAYLOAD_CORREGIDO)
        assert s.checkin_payload is None
        assert repo.db.commit_count == 0

    async def test_una_sesion_que_no_existe(self):
        s = hacer_sesion()
        servicio, _ = montar(s)

        with pytest.raises(ValueError, match="SESSION_NOT_FOUND"):
            await servicio.update_checkin(uuid.uuid4(), DUENO, PAYLOAD_CORREGIDO)


class TestLaEdicionDejaRastro:
    """Lo que cambió el 2026-09-20. Antes esto era un 409."""

    async def test_se_puede_ajustar_un_checkin_ya_respondido(self):
        s = hacer_sesion(payload=PAYLOAD_INICIAL, completado_hace=timedelta(minutes=20))
        servicio, repo = montar(s)

        actualizada = await servicio.update_checkin(s.id, DUENO, PAYLOAD_CORREGIDO)

        assert actualizada.checkin_payload == PAYLOAD_CORREGIDO
        assert repo.db.commit_count == 1

    async def test_conserva_el_momento_de_la_primera_respuesta(self):
        """`metrics_service` agrupa los días y las semanas por
        `checkin_completed_at`. Si el ajuste lo actualizara, la sesión
        cambiaría de fecha en las curvas de la tesis: el dato de un lunes
        aparecería contado en miércoles."""
        original = datetime.now(UTC) - timedelta(hours=3)
        s = hacer_sesion(payload=PAYLOAD_INICIAL, completado_hace=timedelta(hours=3))
        marca_antes = s.checkin_completed_at
        servicio, _ = montar(s)

        actualizada = await servicio.update_checkin(s.id, DUENO, PAYLOAD_CORREGIDO)

        assert actualizada.checkin_completed_at == marca_antes
        assert abs((actualizada.checkin_completed_at - original).total_seconds()) < 5

    async def test_guarda_lo_que_habia_antes_y_cuando_se_cambio(self):
        s = hacer_sesion(payload=PAYLOAD_INICIAL, completado_hace=timedelta(minutes=20))
        servicio, _ = montar(s)

        actualizada = await servicio.update_checkin(s.id, DUENO, PAYLOAD_CORREGIDO)

        ediciones = actualizada.meta["checkin_ediciones"]
        assert len(ediciones) == 1
        assert ediciones[0]["anterior"] == PAYLOAD_INICIAL
        assert ediciones[0]["editado_en"], "una edición sin fecha no sirve para excluirla del análisis"
        assert actualizada.meta["checkin_original"] == PAYLOAD_INICIAL

    async def test_el_valor_original_no_se_pisa_en_la_segunda_edicion(self):
        """Es el dato que la tesis no puede reconstruir de ninguna otra
        forma: lo que el estudiante respondió ANTES de conversar."""
        s = hacer_sesion(payload=PAYLOAD_INICIAL, completado_hace=timedelta(minutes=20))
        servicio, _ = montar(s)

        await servicio.update_checkin(s.id, DUENO, PAYLOAD_CORREGIDO)
        tercero = {"mood": 6}
        actualizada = await servicio.update_checkin(s.id, DUENO, tercero)

        assert actualizada.meta["checkin_original"] == PAYLOAD_INICIAL
        assert len(actualizada.meta["checkin_ediciones"]) == 2
        assert actualizada.meta["checkin_ediciones"][-1]["anterior"] == PAYLOAD_CORREGIDO

    async def test_el_historico_no_crece_sin_limite(self):
        """25 ajustes dejan 20 entradas, y el original sigue intacto: la
        columna es JSONB y un histórico sin tope crece con cada clic."""
        s = hacer_sesion(payload=PAYLOAD_INICIAL, completado_hace=timedelta(minutes=20))
        servicio, _ = montar(s)

        for i in range(25):
            await servicio.update_checkin(s.id, DUENO, {"mood": i})

        assert len(s.meta["checkin_ediciones"]) == 20
        assert s.meta["checkin_original"] == PAYLOAD_INICIAL

    async def test_el_rastro_se_reasigna_y_no_se_muta_en_sitio(self):
        """`meta` es JSONB sin `MutableDict`: si el servicio mutara el
        diccionario que ya cuelga de la sesión, SQLAlchemy no lo marcaría
        como sucio y el rastro no llegaría a la base. Aquí se comprueba
        que el objeto entregado es OTRO, que es lo que fuerza el UPDATE."""
        meta_previa = {"algo_que_ya_estaba": True}
        s = hacer_sesion(
            payload=PAYLOAD_INICIAL,
            completado_hace=timedelta(minutes=20),
            meta=meta_previa,
        )
        servicio, _ = montar(s)

        actualizada = await servicio.update_checkin(s.id, DUENO, PAYLOAD_CORREGIDO)

        assert actualizada.meta is not meta_previa, "se mutó el diccionario en sitio"
        assert meta_previa == {"algo_que_ya_estaba": True}, "se ensució el original"
        assert actualizada.meta["algo_que_ya_estaba"] is True, "se perdió lo que ya había en meta"
