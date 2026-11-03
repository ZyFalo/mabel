"""Endpoints de control de datos del estudiante sobre su propia info.

Implementa los flows del paquete "Control de datos" auditado por el
agente etico el 2026-05-23. Detalle completo en
`docs/DATA_RETENTION_POLICY.md`.

Endpoints:
- POST   /users/me/history/toggle-off  — toggle OFF save_history
- POST   /users/me/history/toggle-on   — toggle ON save_history
- PATCH  /sessions/{id}/hide           — quitar sesion del sidebar
- DELETE /sessions/{id}                — hard delete una sesion
- DELETE /users/me/messages            — hard delete TODAS las sesiones
                                         (preserva cuenta, preferences,
                                         consents — ejercicio del
                                         derecho de supresion sin
                                         revocar consentimiento futuro).
                                         Exige {"confirmation":
                                         "CONFIRMAR"} (422 sin ella). Lo usa
                                         Ajustes -> Mis datos -> "Borrar todas
                                         mis conversaciones" desde el
                                         2026-10-17.

Todos los endpoints siguen D-12: la accion, la preferencia `save_history`
cuando cambia, la fila de bitacora y el UNICO commit los hace
`HistoryService` (sus metodos de flujo, desde el 2026-11-03; hasta entonces el
router escribia la bitacora y confirmaba, A-4 de `capas-y-transacciones`).
Aqui solo se traducen los errores y se responde lo mismo de siempre.
"""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.middleware.auth import require_role
from app.models.user import User
from app.schemas.preferences import (
    DeleteHistoryRequest,
    DeleteHistoryResponse,
    HideSessionResponse,
    HistoryToggleOffResponse,
    HistoryToggleOnResponse,
)
from app.services.history_service import HistoryService

router = APIRouter(tags=["data-control"])


def _client_ip(request: Request) -> str | None:
    if request.client is None:
        return None
    return request.client.host


def _traducir_error_de_sesion(error: ValueError) -> None:
    """Los centinelas de `HistoryService`, por igualdad, a los mismos 404 y 403. Lo demás sigue su camino."""
    if str(error) == "SESSION_NOT_FOUND":
        raise HTTPException(status_code=404, detail="Sesión no encontrada") from error
    if str(error) == "ACCESS_DENIED":
        raise HTTPException(status_code=403, detail="Acceso denegado") from error


# -----------------------------------------------------------------------
# Toggle del historial (Settings → Privacidad → "Guardar historial")
# -----------------------------------------------------------------------


@router.post("/users/me/history/toggle-off", response_model=HistoryToggleOffResponse)
async def history_toggle_off(
    request: Request,
    current_user: User = Depends(require_role("student")),
    db: AsyncSession = Depends(get_db),
):
    """Desactiva el historial. Ramifica por scope del consentimiento:

      - `solo_uso` (o sin consentimiento) → hard DELETE de todas las
        sesiones + messages. No hay base legal para retener.
      - `uso_mejora_anon` / `uso_investigacion` → soft hide masivo;
        la data permanece para metricas/investigacion bajo el
        consentimiento aceptado.

    Cualquiera de los dos paths actualiza `preferences.save_history`
    a False de forma atomica, de modo que el estado del toggle y la
    accion ejecutada nunca se desincronicen.
    """
    # Lo hace `HistoryService.turn_history_off`, que confirma. Los docstrings de
    # estas rutas son su descripción en OpenAPI y no cambian (`test_red_de_contratos.py`).
    return await HistoryService(db).turn_history_off(current_user.id, ip=_client_ip(request))


@router.post("/users/me/history/toggle-on", response_model=HistoryToggleOnResponse)
async def history_toggle_on(
    request: Request,
    current_user: User = Depends(require_role("student")),
    db: AsyncSession = Depends(get_db),
):
    """Reactiva el historial. NO des-oculta retroactivamente sesiones
    previamente marcadas con `hidden_at` (one-way intencional segun
    politica documentada). Solo las sesiones nuevas a partir de
    ahora nacen visibles.
    """
    return await HistoryService(db).turn_history_on(current_user.id, ip=_client_ip(request))


# -----------------------------------------------------------------------
# Acciones por sesion (menu 3-puntos del sidebar + boton SessionDetail)
# -----------------------------------------------------------------------


@router.patch("/sessions/{session_id}/hide", response_model=HideSessionResponse)
async def hide_session(
    session_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(require_role("student")),
    db: AsyncSession = Depends(get_db),
):
    """Soft-hide individual: la sesion deja de aparecer en el sidebar
    pero permanece en BD. Idempotente (re-hide no falla).

    Solo emite audit_log_action cuando el estado realmente cambia
    (code-review #4, 2026-05-23): doble-click o retry no inflan el
    audit log con eventos fantasma sin cambio de estado.
    """
    try:
        return await HistoryService(db).hide(session_id, current_user.id, ip=_client_ip(request))
    except ValueError as e:
        _traducir_error_de_sesion(e)
        raise


@router.delete("/sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
async def hard_delete_session(
    session_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(require_role("student")),
    db: AsyncSession = Depends(get_db),
):
    """Hard DELETE de una sesion + CASCADE de sus messages. Ejercicio
    individual del derecho de supresion (Ley 1581 art. 8 lit. e)."""
    try:
        await HistoryService(db).delete_session(session_id, current_user.id, ip=_client_ip(request))
    except ValueError as e:
        _traducir_error_de_sesion(e)
        raise
    # 204 No Content — sin body


# -----------------------------------------------------------------------
# Supresion masiva (Ajustes → Mis datos → "Borrar todas mis conversaciones")
# -----------------------------------------------------------------------


@router.delete("/users/me/messages", response_model=DeleteHistoryResponse)
async def hard_delete_all_messages(
    body: DeleteHistoryRequest,
    request: Request,
    current_user: User = Depends(require_role("student")),
    db: AsyncSession = Depends(get_db),
):
    """Hard DELETE de TODAS las sesiones + messages del usuario.
    Preserva la cuenta, preferencias y consentimientos vigentes (el
    usuario puede seguir usando Mabel pero arranca con historial
    vacio). Ejercicio explicito del derecho de supresion sin tener
    que revocar consentimientos futuros (Ley 1581 art. 9: la
    autorizacion es revocable parcial o totalmente).

    Exige `{"confirmation": "CONFIRMAR"}` en el cuerpo, igual que
    `DELETE /users/me` exige "ELIMINAR": sin ella (o con otra palabra)
    FastAPI responde 422 antes de llegar aqui y no se borra nada. Hasta el
    2026-10-17 la ruta no pedia nada, y cualquier cliente con un fallo
    vaciaba el historial entero de una cuenta. Los avisos de seguridad no se
    borran: pierden la conversacion (`safety_events.session_id` es SET NULL).
    La respuesta lleva `affected_sessions` y `deleted_messages`, y la fila
    `user_messages_hard_delete` de la bitacora, los mismos recuentos en la
    misma transaccion."""
    return await HistoryService(db).delete_all_sessions(current_user.id, ip=_client_ip(request))
