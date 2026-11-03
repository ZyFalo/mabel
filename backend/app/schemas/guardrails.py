import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.contrato import Respuesta
from app.schemas.vocabularios import EstadoDeEvento


class RedirectShownPayload(BaseModel):
    """Lo único que el navegador puede contar: que se mostró el panel de ayuda.

    `extra="forbid"` no es celo: hasta el 2026-09-14 este payload era un
    `dict` libre y cualquier estudiante, con su token normal de sesión,
    podía escribir lo que quisiera dentro. En una prueba de QA se creó un
    evento con `severity: 5` inventada y con una entrada en `admin_notes`
    que el panel del revisor clínico pintaba como **«Revisión clínica —
    Caso revisado y cerrado por Bienestar. No requiere seguimiento.»**.
    Es la falsificación más dañina posible en una herramienta de triaje:
    le dice al psicólogo que se retire de un caso real.
    """

    model_config = ConfigDict(extra="forbid")

    trigger: Literal["manual", "auto"]
    # Solo los nombres de las líneas que se mostraron, para poder auditar
    # qué vio la persona. Acotado para que no sirva de almacén de texto.
    lines_shown: list[str] = Field(default_factory=list, max_length=20)


class CreateSafetyEventRequest(BaseModel):
    """Alta de un evento de seguridad desde el navegador del estudiante.

    `event_type` admite **solo** `redirect_shown`, y no por simplificar:
    `risk_detected` lo escribe `guardrails_service` tras analizar el
    mensaje, y `user_report` lo escribe `report_service` al reportar una
    respuesta. Ninguno de los dos nace en el cliente, así que aceptarlos
    aquí solo servía para que alguien los fabricara — con la severidad
    que quisiera, y por tanto encabezando la cola de triaje por delante
    de casos reales.

    Si algún día el navegador necesita registrar otro tipo de evento,
    añádelo con su propio modelo de payload cerrado. Nunca vuelvas a un
    `dict` libre: lo que entra por aquí acaba delante de un psicólogo.
    """

    event_type: Literal["redirect_shown"]
    payload: RedirectShownPayload
    session_id: uuid.UUID | None = None


class SafetyEventResponse(Respuesta):
    id: uuid.UUID
    event_type: str
    payload: dict | None = None
    status: EstadoDeEvento
    created_at: datetime

    model_config = {"from_attributes": True}


class SosConfigResponse(Respuesta):
    hotline_numbers: list[dict]
    guardrails_enabled: bool


class InstitucionPublicaResponse(Respuesta):
    """Lo de la institución que el cliente necesita antes de entrar: los dominios de correo que el servidor acepta.

    `email_domains` es `Settings.institutional_email_domains_list`, es decir, lo que el servidor admite de verdad
    (el valor por defecto de `app/core/institucion.py` o el de la variable `INSTITUTIONAL_EMAIL_DOMAINS` del
    despliegue), no lo que dice el archivo. No es sensible: el dominio ya está escrito en la portada.
    """

    email_domains: list[str]
