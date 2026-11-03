import uuid
from enum import Enum

from pydantic import BaseModel, field_validator

from app.schemas.contrato import Respuesta
from app.schemas.vocabularios import AlApagarElHistorial, ModoDeChat

# Las claves de `accessibility` que se retiraron (decisiones 25 y 49 del PO,
# 2026-10-17): alto contraste y tamaño de letra nunca tuvieron efecto, y el
# resaltado de palabras quedó siempre encendido en el chat. No se guardan
# aunque un cliente las mande: la app es una PWA, y uno con el código anterior
# en caché las volvería a escribir (Ajustes copiaba toda `accessibility` al
# guardar la voz). Las filas que ya las tenían las limpió la migración 017.
CLAVES_RETIRADAS = ("contrast", "font_size", "subtitles")


class UpdatePreferencesRequest(BaseModel):
    save_history: bool | None = None
    ui_language: str | None = None
    tts_voice: str | None = None
    accessibility: dict | None = None
    checkin_enabled: bool | None = None
    preferred_chat_mode: ModoDeChat | None = None

    @field_validator("accessibility")
    @classmethod
    def sin_claves_retiradas(cls, v: dict | None) -> dict | None:
        """Quita las preferencias retiradas; las demás claves pasan tal cual.

        No reinterpreta nada más: lo que el estudiante eligió se guarda como lo
        eligió (ver `services/preference_service.py`).
        """
        if v is None:
            return None
        return {k: valor for k, valor in v.items() if k not in CLAVES_RETIRADAS}


class PreferencesResponse(Respuesta):
    user_id: uuid.UUID
    save_history: bool
    ui_language: str
    tts_voice: str | None
    accessibility: dict | None
    checkin_enabled: bool
    preferred_chat_mode: ModoDeChat

    model_config = {"from_attributes": True}


class DeleteAccountRequest(BaseModel):
    confirmation: str

    @field_validator("confirmation")
    @classmethod
    def validate_confirmation(cls, v: str) -> str:
        if v != "ELIMINAR":
            raise ValueError("Debes escribir ELIMINAR para confirmar")
        return v


class DeleteAccountResponse(Respuesta):
    """Lo que devuelve `DELETE /users/me` cuando la cuenta se borró."""

    message: str


class HistoryToggleOffResponse(Respuesta):
    """Lo que hizo apagar el historial (`POST /users/me/history/toggle-off`): ocultar o borrar, y cuánto."""

    behavior: AlApagarElHistorial
    affected_sessions: int
    deleted_messages: int


class HistoryToggleOnResponse(Respuesta):
    """`POST /users/me/history/toggle-on`: las conversaciones nuevas se guardan otra vez."""

    ok: bool


class HideSessionResponse(Respuesta):
    """`PATCH /sessions/{id}/hide`: `changed` es falso si ya estaba oculta."""

    ok: bool
    changed: bool


class DeleteHistoryResponse(Respuesta):
    """Lo que borró `DELETE /users/me/messages`: las conversaciones y sus mensajes."""

    affected_sessions: int
    deleted_messages: int


class DeleteHistoryRequest(BaseModel):
    """Confirmación de `DELETE /users/me/messages` (supresión del historial).

    La palabra es distinta de la de borrar la cuenta a propósito: son acciones
    distintas, y una confirmación copiada de la otra no debe valer. Es la misma
    que pide la interfaz para borrar una sola conversación («CONFIRMAR»).
    """

    confirmation: str

    @field_validator("confirmation")
    @classmethod
    def validate_confirmation(cls, v: str) -> str:
        if v != "CONFIRMAR":
            raise ValueError("Debes escribir CONFIRMAR para continuar")
        return v


class ExportFormatEnum(str, Enum):
    json = "json"
    csv = "csv"
