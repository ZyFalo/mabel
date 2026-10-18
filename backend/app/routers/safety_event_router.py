import logging
import uuid

from fastapi import APIRouter, Depends, status

from app.core.database import get_db
from app.middleware.auth import require_consent
from app.models.user import User
from app.repositories.safety_event_repository import SafetyEventRepository
from app.repositories.session_repository import SessionRepository
from app.schemas.guardrails import CreateSafetyEventRequest, SafetyEventResponse

router = APIRouter(prefix="/safety-events", tags=["safety-events"])

logger = logging.getLogger(__name__)


async def _conversacion_propia(db, session_id: uuid.UUID | None, user_id: uuid.UUID) -> uuid.UUID | None:
    """La conversación del evento, solo si es de quien lo envía (SEG-11, 2026-10-17).

    El panel de ayuda lee la conversación de la URL (`StudentLayout.tsx`), y
    hasta esa fecha se guardaba la que llegara. La de otra persona quedaba
    atribuida al evento, y la cola de revisión clínica lo agrupaba bajo ella.
    Una que ya no existe —la URL de una conversación recién borrada, sin
    manipular nada— chocaba con la clave foránea: 500, y el evento se perdía.

    Las ocultas cuentan (`include_hidden=True`): siguen siendo del estudiante,
    y el panel se puede abrir desde una que acaba de ocultar.

    Si no es suya o no existe, el evento se registra igual, sin conversación:
    el panel sí se mostró, y perderlo sería perder una señal de seguridad. El
    aviso no lleva identificadores; basta con que la anomalía quede contada.
    """
    if session_id is None:
        return None
    conversacion = await SessionRepository(db).get_by_id(session_id, include_hidden=True)
    if conversacion is not None and conversacion.user_id == user_id:
        return session_id
    logger.warning(
        "Evento del panel de ayuda con una conversación que no es de quien lo envía, o que ya no existe: "
        "se registra sin conversación."
    )
    return None


@router.post("", status_code=status.HTTP_201_CREATED, response_model=SafetyEventResponse)
async def create_safety_event(
    body: CreateSafetyEventRequest,
    current_user: User = Depends(require_consent),
    db=Depends(get_db),
):
    repo = SafetyEventRepository(db)
    event = await repo.create(
        user_id=current_user.id,
        session_id=await _conversacion_propia(db, body.session_id, current_user.id),
        event_type=body.event_type,
        # `model_dump()` del modelo validado, nunca el cuerpo crudo de la
        # petición: así lo que se guarda son exactamente los campos que
        # `RedirectShownPayload` declara y nada más. Ver el porqué en el
        # docstring de ese modelo.
        payload=body.payload.model_dump(),
    )
    await db.commit()
    return SafetyEventResponse.model_validate(event)
