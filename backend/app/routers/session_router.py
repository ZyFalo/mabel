import asyncio
import json
import logging
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import StreamingResponse

from app.core.database import get_db
from app.middleware.auth import require_consent
from app.middleware.limites_http import comprobar_llamada_al_modelo
from app.models.user import User
from app.repositories.message_repository import MessageRepository
from app.repositories.preference_repository import PreferenceRepository
from app.repositories.safety_event_repository import SafetyEventRepository
from app.repositories.session_repository import SessionRepository
from app.repositories.system_config_repository import SystemConfigRepository
from app.schemas.chat import (
    ChatEvent,
    CreateSessionRequest,
    CreateSessionResponse,
    DoneEvent,
    ErrorEvent,
    FalloDelSaludo,
    FirmaEvent,
    GreetingResponse,
    MessageResponse,
    RiskEvent,
    SendMessageRequest,
    SessionDetailResponse,
    SessionRatingResponse,
    SessionRatingUpsertRequest,
    SessionResponse,
    TokenEvent,
    UpdateSessionCheckin,
    UpdateSessionEnd,
    UpdateSessionTitle,
)
from app.services.chat_service import ChatService, SaludoFallido
from app.services.guardrails_service import GuardrailsService
from app.services.llm import get_llm_provider

router = APIRouter(prefix="/sessions", tags=["sessions"])

# Cada cuánto emitir el latido del SSE cuando el modelo aún no ha dicho nada.
# Muy por debajo de los 125 s a los que Cloudflare cierra la conexión, y lo
# bastante espaciado para no ensuciar el stream durante la generación normal:
# mientras llegan tokens este temporizador no llega a vencer. Lo usan los
# mensajes y el saludo (`_con_latido`).
SSE_KEEPALIVE_SECONDS = 15


class _FlujoDeEventos(StreamingResponse):
    """La respuesta de las dos rutas que esperan al modelo: un stream de eventos (SSE)."""

    media_type = "text/event-stream"


# El evento del saludo en OpenAPI, con la forma que FastAPI da a su SSE nativo
# (OpenAPI 3.2): cada evento lleva en `data` un `GreetingResponse` en JSON o, si el
# saludo no llegó, un `FalloDelSaludo`. Este va escrito aquí y no por referencia:
# ninguna ruta lo declara como modelo, así que FastAPI no lo pondría en `components`.
_EVENTO_DEL_SALUDO = {
    "type": "object",
    "properties": {
        "data": {
            "type": "string",
            "contentMediaType": "application/json",
            "contentSchema": {
                "oneOf": [
                    {"$ref": "#/components/schemas/GreetingResponse"},
                    FalloDelSaludo.model_json_schema(),
                ]
            },
        }
    },
    "required": ["data"],
}


def serializar_evento(evento: ChatEvent) -> str:
    """El texto de un evento del chat, el que va detrás de `data: ` (A-1, D7).

    El único sitio que serializa el sobre. Los mismos bytes que cuando el servicio lo
    escribía a mano: `json.dumps` con sus separadores (`", "` y `": "`) y escapando lo
    que no es ASCII, las claves en el orden del modelo, y solo las que alguien rellenó
    (`exclude_unset`): un `aviso` que no hubo no viaja, ni siquiera nulo. Los clientes de
    la PWA en caché leen este sobre tal cual (`tests/test_sobre_del_chat.py`).
    """
    return json.dumps(evento.model_dump(mode="json", exclude_unset=True))


def _json_del_saludo(evento: GreetingResponse | FalloDelSaludo) -> str:
    """El evento del saludo, en su formato de siempre: el JSON compacto de Pydantic."""
    return evento.model_dump_json()


async def _con_latido(
    eventos: AsyncIterator,
    cliente_se_fue: Callable[[], Awaitable[bool]] | None = None,
    serializar: Callable[[object], str] = serializar_evento,
) -> AsyncIterator[str]:
    """Emite cada evento como una línea `data:`, con latido mientras no haya nada que decir.

    Entre que llega la petición y sale lo primero que dice el modelo pueden pasar
    de dos a tres minutos: Modal apaga el worker a los 5 min de inactividad, los
    arranques medidos el 2026-09-26 tardaron de 139 a 201 s, y el adaptador los
    espera hasta un plazo de 225 s (hasta ese día, 8 reintentos de 10 s). Durante
    todo ese rato no hay nada que emitir.

    Delante hay un proxy —Cloudflare— que cierra la conexión con un 524 si el
    origen no manda un byte en 125 s. Justo la primera llamada del día, cuando el
    modelo despierta, era la candidata a morir ahí: el estudiante vería una
    página de error del proxy en lugar de los avisos de «Mabel está
    despertando» que la interfaz tiene preparados para ese momento.

    El latido es un comentario SSE (`:` al principio). El cliente lo descarta
    —solo lee las líneas que empiezan por `data: `—, pero para el proxy es
    tráfico, que es lo único que le importa. Lo usan los mensajes y, desde el
    cambio `saludo-con-latido` (decisión 8 del PO), el saludo, que viajaba como
    un JSON sin latido y en frío acababa siempre en un 524.

    Si quien escucha se va, no se sigue generando (PER3-02). Con uvicorn, que
    anuncia ASGI 2.3, Starlette lo avisa enseguida: cancela este generador, y el
    `finally` cancela la espera del modelo. Con un servidor que anuncie la 2.4
    nadie escucha la desconexión; por eso cada latido pregunta además
    `cliente_se_fue()`, y la generación se detiene como mucho en el latido
    siguiente.
    """
    # El siguiente evento se espera como tarea, NO con `asyncio.wait_for`: ese
    # cancela la espera al expirar, y cancelar un `__anext__()` deja el
    # generador del modelo a medias y pierde la respuesta en curso. Aquí la
    # tarea sobrevive al tiempo de espera y se sigue esperando la misma.
    iterator = eventos.__aiter__()
    pending: asyncio.Task | None = None
    try:
        while True:
            if pending is None:
                pending = asyncio.ensure_future(iterator.__anext__())
            done, _ = await asyncio.wait({pending}, timeout=SSE_KEEPALIVE_SECONDS)
            if not done:
                if cliente_se_fue is not None and await cliente_se_fue():
                    return
                yield ": keepalive\n\n"
                continue
            try:
                chunk = pending.result()
            except StopAsyncIteration:
                break
            except ValueError as e:
                # Red de seguridad de los mensajes. Con la validación previa no
                # debería llegar nada aquí, pero si llegara —una sesión que se
                # cierra entre la comprobación y el primer token— el status ya
                # está enviado y no hay forma de corregirlo. Lo que NO puede pasar
                # es que la conexión se cierre en silencio otra vez: se emite el
                # evento de error que `chatStore` ya sabe leer (`data.error`), por el
                # mismo serializador que los demás eventos del chat.
                yield f"data: {serializar_evento(_evento_error(e))}\n\n"
                break
            finally:
                pending = None
            yield f"data: {serializar(chunk)}\n\n"
    finally:
        # Quien escuchaba se fue con el modelo generando: sin esto el worker se
        # quedaría con la tarea huérfana, y el modelo, generando para nadie.
        if pending is not None and not pending.done():
            logging.getLogger(__name__).info("El cliente se fue con el modelo generando: se cancela la generación")
            pending.cancel()


def _evento_error(e: ValueError) -> ErrorEvent:
    """Traduce un `ValueError` del servicio al evento de error del stream.

    Mismo contrato que ya emite `ChatService.send_message` cuando falla el
    modelo, y el único que `chatStore.ts` sabe leer: `{"error": "..."}`.
    Los textos coinciden con los `detail` de las HTTPException de arriba
    para que el estudiante lea lo mismo venga por donde venga el fallo.
    """
    msg = str(e)
    if "NOT_FOUND" in msg:
        texto = "Sesión no encontrada"
    elif "ACCESS_DENIED" in msg:
        texto = "Acceso denegado"
    elif "SESSION_ENDED" in msg:
        texto = "Sesión finalizada"
    else:
        texto = "No pude enviar tu mensaje. Intenta de nuevo o avisa al administrador si persiste."
    return ErrorEvent(error=texto)


async def _get_chat_service(db=Depends(get_db)) -> ChatService:
    """Async para que `get_llm_provider(db)` pueda leer la key
    `system_config.llm_provider_active` desde BD via SystemConfigRepository
    (cache per-request). FastAPI ejecuta Depends async sin cambios para
    los callers.
    """
    config_repo = SystemConfigRepository(db)
    event_repo = SafetyEventRepository(db)
    guardrails = GuardrailsService(config_repo=config_repo, event_repo=event_repo)
    llm, provider_name = await get_llm_provider(db)
    return ChatService(
        session_repo=SessionRepository(db),
        message_repo=MessageRepository(db),
        preference_repo=PreferenceRepository(db),
        llm=llm,
        guardrails=guardrails,
        provider_name=provider_name,
        # La MISMA instancia que los guardrails: `SystemConfigRepository`
        # cachea por instancia, así que las líneas de crisis que el prompt
        # nombra salen del SELECT que el pre-filtro ya hace. Cero consultas
        # extra por mensaje.
        config_repo=config_repo,
    )


@router.post("", status_code=status.HTTP_201_CREATED, response_model=CreateSessionResponse)
async def create_session(
    body: CreateSessionRequest | None = None,
    current_user: User = Depends(require_consent),
    service: ChatService = Depends(_get_chat_service),
):
    # Lazy session creation (2026-05-23): el body puede traer
    # `checkin_payload`. Si viene, la sesión nace con el check-in
    # ya completado en la misma transacción — atómico, sin window
    # donde queden sesiones "huérfanas" sin check-in.
    checkin_payload_dict: dict | None = None
    if body and body.checkin_payload is not None:
        # `model_dump(exclude_none=True)` evita persistir keys con None
        # — la BD ya guarda JSONB y un dict con valores None ensucia
        # los downstream consumers (prompts.py, metrics).
        checkin_payload_dict = body.checkin_payload.model_dump(exclude_none=True)
    session, previous_closed = await service.create_session(
        user_id=current_user.id,
        topic_hint=body.topic_hint if body else None,
        checkin_payload=checkin_payload_dict,
    )
    return CreateSessionResponse(
        id=session.id,
        started_at=session.started_at,
        ended_at=session.ended_at,
        topic_hint=session.topic_hint,
        checkin_opt_in=session.checkin_opt_in,
        checkin_completed_at=session.checkin_completed_at,
        avatar_used=session.avatar_used,
        previous_session_closed=previous_closed,
    )


@router.get("", response_model=list[SessionResponse])
async def list_sessions(
    current_user: User = Depends(require_consent),
    service: ChatService = Depends(_get_chat_service),
):
    return await service.list_sessions(current_user.id)


@router.get("/{session_id}", response_model=SessionDetailResponse)
async def get_session(
    session_id: uuid.UUID,
    current_user: User = Depends(require_consent),
    service: ChatService = Depends(_get_chat_service),
):
    try:
        session = await service.get_session(session_id, current_user.id)
    except ValueError as e:
        if "NOT_FOUND" in str(e):
            raise HTTPException(status_code=404, detail="Sesión no encontrada")
        raise HTTPException(status_code=403, detail="Acceso denegado")
    return SessionDetailResponse.model_validate(session)


@router.patch("/{session_id}", response_model=SessionDetailResponse)
async def update_session(
    session_id: uuid.UUID,
    body: UpdateSessionCheckin | UpdateSessionEnd | UpdateSessionTitle,
    current_user: User = Depends(require_consent),
    service: ChatService = Depends(_get_chat_service),
):
    # La unión discrimina por los campos de cada forma, que no se solapan:
    # `action` literal para terminar, `topic_hint` para renombrar y
    # `checkin_payload` para el check-in. Las ramas van de la más
    # específica a la más general por el mismo motivo.
    try:
        if isinstance(body, UpdateSessionEnd):
            session = await service.end_session(session_id, current_user.id)
        elif isinstance(body, UpdateSessionTitle):
            session = await service.rename_session(session_id, current_user.id, body.topic_hint)
        else:
            session = await service.update_checkin(session_id, current_user.id, body.checkin_payload.model_dump())
    except ValueError as e:
        msg = str(e)
        if "NOT_FOUND" in msg:
            raise HTTPException(status_code=404, detail="Sesión no encontrada")
        if "ACCESS_DENIED" in msg:
            raise HTTPException(status_code=403, detail="Acceso denegado")
        if "SESSION_ENDED" in msg:
            raise HTTPException(status_code=409, detail="Sesión finalizada")
        if "TITLE_EMPTY" in msg:
            raise HTTPException(status_code=422, detail="El nombre no puede quedar vacío")
        # El 409 «Check-in ya completado» se retiró el 2026-09-20: ajustar
        # un check-in respondido dejó de ser un error y pasó a ser el caso
        # normal, con el valor anterior guardado en `sessions.meta`.
        raise
    return SessionDetailResponse.model_validate(session)


@router.post(
    "/{session_id}/greeting",
    # El contrato del único evento del stream (ARQ2-01). FastAPI no lo aplica al
    # responder, porque la ruta devuelve la respuesta ya construida, pero lo
    # registra en OpenAPI, de donde lo leen el cliente y sus tipos.
    response_model=GreetingResponse,
    response_class=_FlujoDeEventos,
    responses={
        200: {
            "description": (
                "Un stream de eventos: un latido (`: keepalive`) cada "
                f"{SSE_KEEPALIVE_SECONDS} s mientras el modelo no responde, y un solo evento "
                "`data:` con el saludo, con `null` si no hay saludo que dar, o, si no llegó (el "
                'proveedor falló, o el modelo degeneró, llegó a su tope o no dijo nada), `{"error": …}`: '
                "el aviso para el estudiante, o `null` si vale el de su pantalla. Un saludo que no "
                "llega no cuenta como dado."
            ),
            "content": {"text/event-stream": {"itemSchema": _EVENTO_DEL_SALUDO}},
        }
    },
)
async def generate_greeting(
    session_id: uuid.UUID,
    voice_mode: bool = False,
    current_user: User = Depends(require_consent),
    service: ChatService = Depends(_get_chat_service),
    request: Request = None,
):
    """El saludo, en un stream con latido como el de los mensajes (cambio `saludo-con-latido`).

    En frío, el saludo tarda de 139 a 201 s, y como JSON no mandaba nada hasta
    tenerlo entero: Cloudflare cortaba la espera a los 125 s (ARQ3-04). Y si el
    cliente se iba, el modelo lo terminaba igual, para nadie (PER3-02).

    Si el saludo no llega, el evento es `{"error": …}` y no `{"greeting": null}`,
    que el cliente lee como «ya se dio» (`ChatService.generar_saludo`).
    """
    # `request` es `None` cuando una prueba llama a la ruta sin pasar por FastAPI.
    cliente_se_fue = request.is_disconnected if request is not None else None
    # Lo que puede fallar con un código de estado va antes de abrir el stream,
    # como `validate_send` en los mensajes: una vez enviado el 200, ya no se
    # puede corregir. R-4: el saludo también llama al modelo, y abrir
    # conversaciones nuevas en bucle era la otra forma de gastar el presupuesto
    # sin escribir nada. Se cuenta dentro, justo antes del modelo: un saludo que
    # ya existe o de una sesión ajena no gasta cupo.
    try:
        preparado = await service.preparar_saludo(
            session_id,
            current_user.id,
            voice_mode=voice_mode,
            antes_del_modelo=lambda: comprobar_llamada_al_modelo(current_user.id),
        )
    except ValueError as e:
        msg = str(e)
        if "NOT_FOUND" in msg:
            raise HTTPException(status_code=404, detail="Sesión no encontrada")
        raise HTTPException(status_code=403, detail="Acceso denegado")

    async def el_saludo() -> AsyncIterator[GreetingResponse | FalloDelSaludo]:
        """El único evento: el saludo, `null` si no hay saludo que dar, o el fallo si no llegó."""
        if preparado is None:
            yield GreetingResponse(greeting=None)
            return
        try:
            # Sin historial, el saludo solo se anota como dado si quien lo pidió
            # sigue ahí (`ChatService._anotar_saludo`).
            saludo = await service.generar_saludo(preparado, cliente_se_fue=cliente_se_fue)
            evento = GreetingResponse(greeting=saludo)
        except SaludoFallido as fallo:
            # No es «no hay saludo»: el cliente termina la espera con un aviso, y el
            # siguiente intento lo genera (tercera revisión de código, 2026-10-18).
            evento = FalloDelSaludo(error=fallo.aviso)
        except ValueError:
            # Cualquier otro `ValueError` acabaría en la red de `_con_latido`, que
            # emite el texto de los mensajes («No pude enviar tu mensaje…»), y el
            # cliente lo enseñaría como aviso del saludo. Aquí, el de su pantalla.
            logging.getLogger(__name__).exception("El saludo de la sesión %s falló fuera del proveedor", session_id)
            evento = FalloDelSaludo(error=None)
        yield evento

    return _FlujoDeEventos(_con_latido(el_saludo(), cliente_se_fue=cliente_se_fue, serializar=_json_del_saludo))


# --- Nested message endpoints ---


# El evento del chat en OpenAPI, con la misma forma que el del saludo (OpenAPI 3.2): cada
# evento lleva en `data` uno de los cinco modelos en JSON. Van por referencia: la ruta
# declara `response_model=ChatEvent`, y con eso FastAPI pone los cinco en `components`.
_EVENTO_DEL_CHAT = {
    "type": "object",
    "properties": {
        "data": {
            "type": "string",
            "contentMediaType": "application/json",
            "contentSchema": {
                "oneOf": [
                    {"$ref": f"#/components/schemas/{modelo.__name__}"}
                    for modelo in (DoneEvent, ErrorEvent, TokenEvent, RiskEvent, FirmaEvent)
                ]
            },
        }
    },
    "required": ["data"],
}


@router.post(
    "/{session_id}/messages",
    # El contrato de cada evento del stream (A-1). FastAPI no lo aplica al responder,
    # porque la ruta devuelve la respuesta ya construida: lo registra en OpenAPI, de
    # donde lo leen el cliente y sus tipos.
    response_model=ChatEvent,
    response_class=_FlujoDeEventos,
    responses={
        200: {
            "description": (
                "Un stream de eventos: un latido (`: keepalive`) cada "
                f"{SSE_KEEPALIVE_SECONDS} s mientras el modelo no dice nada, y los eventos del turno en "
                "líneas `data:`. Sin historial, primero la firma del mensaje; si el prefiltro detecta "
                "riesgo, el aviso de riesgo; después los trozos de la respuesta, y al final el cierre "
                "(`done`) o, si el turno se quedó sin respuesta, el error. Se distinguen por sus claves."
            ),
            "content": {"text/event-stream": {"itemSchema": _EVENTO_DEL_CHAT}},
        }
    },
)
async def send_message(
    session_id: uuid.UUID,
    body: SendMessageRequest,
    current_user: User = Depends(require_consent),
    service: ChatService = Depends(_get_chat_service),
    request: Request = None,
):
    try:
        # Validar ANTES de construir la StreamingResponse.
        #
        # `send_message` es un generador asíncrono: llamarlo no ejecuta nada
        # de su cuerpo. Sus `ValueError` salían en el primer `__anext__()`,
        # ya dentro del stream, con el 200 y las cabeceras enviados — y el
        # estudiante veía una conexión que se cerraba sin una sola línea
        # `data:`. Esta llamada con `await` sí ejecuta la comprobación
        # mientras el código de estado todavía se puede elegir.
        await service.validate_send(session_id, current_user.id)
        # R-4: 20 por minuto y 300 al día (`app/core/limites.py`). Después de
        # validar: un 404 o un 403 no gastan cupo. Y un mensaje con señales
        # de riesgo pasa SIEMPRE y no cuenta (decisión del PO, 2026-09-23):
        # frenado, nunca llegaba al filtro de riesgo —ni evento para la
        # revisión clínica, ni SOS, ni respuesta—, y quien más escribe
        # seguido puede ser justo quien está en crisis.
        if not await service.es_de_riesgo(body.content):
            comprobar_llamada_al_modelo(current_user.id)
        stream = service.send_message(
            session_id,
            current_user.id,
            body.content,
            voice_mode=body.voice_mode,
            # Sin historial, los turnos anteriores firmados; el servicio
            # descarta los que no firmó él (2.bis del diseño).
            contexto=[turno.model_dump() for turno in body.contexto],
            # «Reintentar» un turno sin respuesta: no lo guarda ni lo repite
            # en el contexto (P01, `ChatService.send_message`).
            reintento=body.reintento,
            ultima_respuesta_conocida=body.ultima_respuesta_conocida,
        )
    except ValueError as e:
        msg = str(e)
        if "NOT_FOUND" in msg:
            raise HTTPException(status_code=404, detail="Sesión no encontrada")
        if "ACCESS_DENIED" in msg:
            raise HTTPException(status_code=403, detail="Acceso denegado")
        if "SESSION_ENDED" in msg:
            raise HTTPException(status_code=409, detail="Sesión finalizada")
        raise

    # Con latido mientras el modelo no dice nada, y sin generar para nadie si
    # quien escucha se va (`_con_latido`). `request` es `None` cuando una prueba
    # llama a la ruta sin pasar por FastAPI.
    cliente_se_fue = request.is_disconnected if request is not None else None
    return _FlujoDeEventos(_con_latido(stream, cliente_se_fue=cliente_se_fue))


@router.get("/{session_id}/messages", response_model=list[MessageResponse])
async def list_messages(
    session_id: uuid.UUID,
    current_user: User = Depends(require_consent),
    service: ChatService = Depends(_get_chat_service),
):
    try:
        return await service.list_messages(session_id, current_user.id)
    except ValueError as e:
        msg = str(e)
        if "NOT_FOUND" in msg:
            raise HTTPException(status_code=404, detail="Sesión no encontrada")
        raise HTTPException(status_code=403, detail="Acceso denegado")


# --- Session rating (corazones, 1-5) ---


@router.get("/{session_id}/rating", response_model=SessionRatingResponse | None)
async def get_session_rating(
    session_id: uuid.UUID,
    current_user: User = Depends(require_consent),
    db=Depends(get_db),
):
    """Devuelve la calificacion del usuario actual para esta sesion,
    o None si nunca la calificó. Permite que el componente HeartRating
    del frontend hidrate el estado al montar el header del chat.
    """
    from sqlalchemy import select

    from app.models.session import Session as SessionModel
    from app.models.session_rating import SessionRating

    # Verificar propiedad de la sesion (el rating es self-rating)
    session_row = (await db.execute(select(SessionModel).where(SessionModel.id == session_id))).scalar_one_or_none()
    if session_row is None:
        raise HTTPException(status_code=404, detail="Sesión no encontrada")
    if session_row.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Acceso denegado")

    rating_row = (
        await db.execute(
            select(SessionRating).where(
                SessionRating.session_id == session_id,
                SessionRating.user_id == current_user.id,
            )
        )
    ).scalar_one_or_none()
    if rating_row is None:
        return None
    return SessionRatingResponse.model_validate(rating_row)


@router.put("/{session_id}/rating", response_model=SessionRatingResponse)
async def upsert_session_rating(
    session_id: uuid.UUID,
    body: SessionRatingUpsertRequest,
    request: Request,
    current_user: User = Depends(require_consent),
    db=Depends(get_db),
):
    """Crea o actualiza la calificacion del estudiante para una sesion.

    Idempotente via UNIQUE(session_id, user_id) — el segundo PUT
    cambia el valor sin duplicar filas. Funciona en sesiones activas
    y finalizadas (decision UX: el estudiante puede ajustar su
    calificacion al releer la conversacion en cualquier momento).

    D-12 compliance (code-review #3, 2026-05-23): la mutacion +
    audit_log_action + commit suceden en UNA sola transaccion. El
    audit guarda action='session_rated' con details que incluye el
    valor anterior (si existia) y el nuevo, permitiendo al admin
    responder "quien cambio su calificacion" en la UI de AuditLogs.
    """
    from datetime import UTC, datetime

    from sqlalchemy import select

    from app.models.session import Session as SessionModel
    from app.models.session_rating import SessionRating
    from app.services.audit_service import audit_log_action

    # Verificar propiedad
    session_row = (await db.execute(select(SessionModel).where(SessionModel.id == session_id))).scalar_one_or_none()
    if session_row is None:
        raise HTTPException(status_code=404, detail="Sesión no encontrada")
    if session_row.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Acceso denegado")

    existing = (
        await db.execute(
            select(SessionRating).where(
                SessionRating.session_id == session_id,
                SessionRating.user_id == current_user.id,
            )
        )
    ).scalar_one_or_none()

    now = datetime.now(UTC)
    previous_value: int | None = None
    if existing is None:
        rating_row = SessionRating(
            session_id=session_id,
            user_id=current_user.id,
            rating=body.rating,
        )
        db.add(rating_row)
    else:
        previous_value = existing.rating
        existing.rating = body.rating
        existing.updated_at = now
        rating_row = existing

    # Solo emitimos audit si el valor realmente cambia, para no
    # ensuciar el log con re-puts del mismo numero (los UI clients
    # pueden disparar PUT al click incluso si el valor no cambio).
    if previous_value != body.rating:
        await audit_log_action(
            db,
            actor_id=current_user.id,
            actor_role="student",
            action="session_rated",
            target_type="session",
            target_id=session_id,
            details={
                "rating": body.rating,
                "previous_rating": previous_value,
            },
            ip=(request.client.host if request.client else None),
        )

    await db.commit()
    await db.refresh(rating_row)
    return SessionRatingResponse.model_validate(rating_row)
