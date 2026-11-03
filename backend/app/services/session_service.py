"""El ciclo de vida de una conversación: lo que el estudiante hace con ella sin llamar al modelo (ARQ2-03b).

Crear, listar, leer, ajustar el check-in, renombrar, finalizar y listar los
mensajes. Hasta el 2026-11-03 vivía en `ChatService`, y el router construía el
proveedor del modelo (una consulta a `system_config` y un cliente del adaptador)
también para estas rutas, que nunca lo llaman. Se movió tal cual (cambio
`archivos-grandes`): `session_router._get_session_service` construye este servicio
sin proveedor, y `ChatService` hereda de él para el saludo y el envío, que
comprueban la propiedad con el mismo `get_session`.

El criterio de la frontera es «¿llama al modelo?»: las anotaciones que el turno
escribe en `sessions.meta` mientras espera al modelo (el turno sin respuesta, la
marca del saludo y el título) se quedan en `ChatService`, con la disciplina de
R2-5; su atomicidad la da `SessionRepository.fusionar_meta` (ARQ2-02).
"""

import uuid
from datetime import UTC, datetime

from sqlalchemy.exc import IntegrityError

from app.core.centinelas import ACCESS_DENIED, SESSION_ENDED, SESSION_NOT_FOUND, TITLE_EMPTY
from app.repositories.message_repository import MessageRepository
from app.repositories.preference_repository import PreferenceRepository
from app.repositories.session_repository import SessionRepository

# Tope del histórico de ediciones del check-in guardado en `sessions.meta`.
# El valor ORIGINAL no entra en este tope: vive aparte en
# `meta["checkin_original"]`, que se escribe una sola vez y nunca se pisa,
# porque es el dato que la tesis necesita —«cómo llegó»— y truncarlo por
# antigüedad sería justo perder el único que no se puede reconstruir.
MAX_EDICIONES_DE_CHECKIN = 20


class SessionService:
    def __init__(
        self,
        session_repo: SessionRepository,
        message_repo: MessageRepository,
        preference_repo: PreferenceRepository,
    ) -> None:
        self.session_repo = session_repo
        self.message_repo = message_repo
        self.preference_repo = preference_repo

    async def create_session(
        self,
        user_id: uuid.UUID,
        topic_hint: str | None = None,
        checkin_payload: dict | None = None,
    ) -> tuple:
        """Create a session for `user_id`.

        Lazy-creation pattern (2026-05-23): el caller decide cuándo
        crear la sesión — típicamente cuando hay una acción real del
        estudiante (submit del check-in o envío de primer mensaje).
        Si `checkin_payload` viene, la sesión nace con el check-in
        ya completado en la MISMA transacción, evitando el window de
        "sesión creada sin check-in" que provocaba sesiones huérfanas
        cuando el usuario abandonaba.

        Returns `(session, previous_closed)`. `previous_closed` es
        True si hubo que cerrar una sesión activa anterior para
        respetar el UNIQUE constraint `uq_sessions_user_active`.
        """
        prefs = await self.preference_repo.get_by_user_id(user_id)
        checkin_opt_in = prefs.checkin_enabled if prefs else True

        # Si el payload trae check-in, la sesión nace completada;
        # `checkin_opt_in` se preserva como pista histórica pero el
        # `checkin_completed_at` ya está marcado.
        now = datetime.now(UTC) if checkin_payload else None

        previous_closed = False
        try:
            session = await self.session_repo.create(
                user_id=user_id,
                topic_hint=topic_hint,
                checkin_opt_in=checkin_opt_in,
                checkin_payload=checkin_payload,
                checkin_completed_at=now,
            )
        except IntegrityError:
            await self.session_repo.db.rollback()
            await self.session_repo.close_active(user_id)
            await self.session_repo.db.commit()
            session = await self.session_repo.create(
                user_id=user_id,
                topic_hint=topic_hint,
                checkin_opt_in=checkin_opt_in,
                checkin_payload=checkin_payload,
                checkin_completed_at=now,
            )
            previous_closed = True

        await self.session_repo.db.commit()
        return session, previous_closed

    async def list_sessions(self, user_id: uuid.UUID):
        return await self.session_repo.list_by_user(user_id)

    async def get_session(self, session_id: uuid.UUID, user_id: uuid.UUID):
        session = await self.session_repo.get_by_id(session_id)
        if not session:
            raise ValueError(SESSION_NOT_FOUND)
        if session.user_id != user_id:
            raise ValueError(ACCESS_DENIED)
        return session

    async def update_checkin(self, session_id: uuid.UUID, user_id: uuid.UUID, checkin_payload: dict):
        """Completa el check-in que falta, o ajusta uno ya respondido.

        Hasta el 2026-09-20 la segunda mitad no existía: reescribir
        devolvía 409 y el estudiante que se equivocaba al marcar su
        estado de ánimo no tenía ninguna salida. Ahora puede volver
        sobre él desde el chat.

        Se permite DEJANDO RASTRO, y eso no es burocracia: el
        `checkin_payload` es un instrumento de medida del estudio —sale
        para la tesis, al cierre, con `scripts/checkins_de_la_tesis.py`;
        el panel no lo lee desde el 2026-10-17—, así que una edición
        silenciosa convertiría «cómo llegué» en «cómo lo recuerdo ahora»
        sin que el análisis pudiera distinguir un caso del otro. Con el
        rastro, ese script entrega la primera respuesta y marca las
        sesiones ajustadas y las tardías, y quien analice puede
        excluirlas; sin él, no podría ni saber cuáles son.

        Lo que NO cambia al editar es `checkin_completed_at`. Conserva el
        momento de la primera respuesta porque es lo que ordena los
        check-ins de cada participante en los datos de la tesis:
        actualizarlo los reordenaría.

        Una conversación terminada sigue sin poder reescribirse: lo que
        se cerró ya produjo su dato.
        """
        session = await self.get_session(session_id, user_id)
        if session.ended_at is not None:
            raise ValueError(SESSION_ENDED)

        campos: dict = {"checkin_payload": checkin_payload}

        # `meta` se escribe con `fusionar_meta`: sobre el valor que hay en la
        # base y bajo bloqueo de fila, nunca sobre la copia cargada arriba. Un
        # turno del chat puede anotar un fallo mientras tanto, y escribir la
        # copia lo borraba (ARQ2-02, 2026-09-26).
        if session.checkin_completed_at is None:
            # Primera vez. No hay nada anterior que guardar, y escribir
            # una entrada vacía haría contar como editadas sesiones que
            # nadie tocó.
            campos["checkin_completed_at"] = datetime.now(UTC)

            # ¿Llega tarde? Si el estudiante ya escribió, esto deja de
            # medir «cómo llegué» y pasa a medir «cómo estoy después de
            # hablar un rato con Mabel»: un pretest tomado durante el
            # tratamiento. Sigue siendo útil —el prompt se reconstruye en
            # cada mensaje, así que Mabel lo usará de aquí en adelante—,
            # pero mezclado sin marcar contaminaría la línea base del
            # estudio. Se cuenta solo `role='user'`: el saludo de Mabel lo
            # genera el sistema y no significa que nadie haya hablado.
            if await self.message_repo.count_user_messages(session_id) > 0:

                def marcar_tardio(meta: dict, fila) -> dict:
                    meta["checkin_tardio"] = True
                    return meta

                session = await self.session_repo.fusionar_meta(session_id, marcar_tardio)
        else:
            # `meta` es JSONB declarado SIN `MutableDict`, así que mutar
            # el diccionario en sitio no lo marca como sucio y el UPDATE
            # saldría sin esta columna —el rastro se perdería en
            # silencio, que es el peor fallo posible aquí—. `fusionar_meta`
            # entrega una copia y reasigna lo que vuelve.
            #
            # `anterior` es el check-in que hay en la base al ajustar, leído
            # bajo el bloqueo (`fila`), no el de la copia cargada arriba.
            def anotar_ajuste(meta: dict, fila) -> dict:
                if "checkin_original" not in meta:
                    meta["checkin_original"] = fila.checkin_payload
                ediciones = list(meta.get("checkin_ediciones") or [])
                ediciones.append(
                    {
                        "editado_en": datetime.now(UTC).isoformat(),
                        "anterior": fila.checkin_payload,
                    }
                )
                meta["checkin_ediciones"] = ediciones[-MAX_EDICIONES_DE_CHECKIN:]
                return meta

            session = await self.session_repo.fusionar_meta(session_id, anotar_ajuste)

        session = await self.session_repo.update(session, **campos)
        await self.session_repo.db.commit()
        return session

    async def rename_session(self, session_id: uuid.UUID, user_id: uuid.UUID, titulo: str):
        """Cambia el nombre de la conversación.

        A diferencia del check-in, esto SÍ se permite en una conversación
        terminada: el nombre es una etiqueta para encontrarla en la lista,
        no un dato del estudio. Poner orden en lo que uno ya vivió es
        justamente cuando hace falta.

        El nombre lo escribe también `_maybe_title_session` tras el primer
        intercambio, pero solo cuando la sesión no tiene ninguno, así que
        un título puesto a mano no lo pisa nadie.
        """
        session = await self.get_session(session_id, user_id)

        limpio = titulo.strip()
        if not limpio:
            # El esquema ya exige `min_length=1`, pero eso cuenta
            # caracteres antes de recortar: una cadena de espacios lo
            # pasaría y dejaría la conversación sin nombre visible.
            raise ValueError(TITLE_EMPTY)

        session = await self.session_repo.update(session, topic_hint=limpio)
        await self.session_repo.db.commit()
        return session

    async def end_session(self, session_id: uuid.UUID, user_id: uuid.UUID):
        session = await self.get_session(session_id, user_id)
        if session.ended_at is not None:
            raise ValueError(SESSION_ENDED)

        session = await self.session_repo.update(session, ended_at=datetime.now(UTC))
        await self.session_repo.db.commit()
        return session

    async def list_messages(self, session_id: uuid.UUID, user_id: uuid.UUID):
        await self.get_session(session_id, user_id)
        return await self.message_repo.list_by_session(session_id)
