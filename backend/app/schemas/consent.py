import uuid
from datetime import datetime
from enum import Enum

from pydantic import BaseModel

from app.schemas.contrato import Respuesta
from app.schemas.vocabularios import AlApagarElHistorial, EstadoDeConsentimiento, EstadoDeVersion


class ScopeEnum(str, Enum):
    solo_uso = "solo_uso"
    uso_mejora_anon = "uso_mejora_anon"


class ConsentActionEnum(str, Enum):
    re_accept = "re-accept"
    reduce_scope = "reduce-scope"
    revoke = "revoke"


class AcceptConsentRequest(BaseModel):
    consent_version_id: uuid.UUID
    scope: ScopeEnum


class PatchConsentRequest(BaseModel):
    action: ConsentActionEnum
    scope: ScopeEnum | None = None


class ConsentStatusResponse(Respuesta):
    status: EstadoDeConsentimiento
    current_version: str | None = None
    new_version: str | None = None
    # Solo con estado `ok`: el alcance de un consentimiento vigente, para nombrarlo.
    # Texto y no `ScopeEnum`, a propósito (ARQ2-05): el código aún trata un alcance
    # heredado, `uso_investigacion`, que `chk_consents_scope` excluye
    # (`HistoryService._scope_allows_retention`). Cerrarlo es retirar ese valor muerto
    # y sus pruebas, en otro cambio.
    scope: str | None = None
    # Lo que haría apagar el historial ahora: ocultar y conservar (`soft_hide`) o borrar
    # (`hard_delete`), con los valores de `behavior` de `POST /users/me/history/toggle-off`.
    # No se deduce de `scope`: con una versión nueva publicada, `scope` no llega y el
    # servidor oculta igual (`HistoryService.que_hara_apagar_el_historial`). Solo lo
    # rellena `GET /users/me/consent-status`.
    al_apagar_historial: AlApagarElHistorial | None = None


class ConsentVersionResponse(Respuesta):
    id: uuid.UUID
    version: str
    title: str
    body: str
    status: EstadoDeVersion
    published_at: datetime | None
    created_at: datetime

    model_config = {"from_attributes": True}


class ConsentResponse(Respuesta):
    id: uuid.UUID
    user_id: uuid.UUID
    # Texto, como `ConsentStatusResponse.scope` (ver allí).
    scope: str
    accepted_at: datetime
    revoked_at: datetime | None
    consent_version_id: uuid.UUID

    model_config = {"from_attributes": True}
