from fastapi import APIRouter, Depends

from app.core.config import settings
from app.core.database import get_db
from app.middleware.auth import get_current_user
from app.repositories.system_config_repository import SystemConfigRepository
from app.schemas.guardrails import InstitucionPublicaResponse, SosConfigResponse

router = APIRouter(prefix="/system-config", tags=["system-config"])


@router.get("/sos", response_model=SosConfigResponse)
async def get_sos_config(
    _current_user=Depends(get_current_user),
    db=Depends(get_db),
):
    repo = SystemConfigRepository(db)
    return SosConfigResponse(
        hotline_numbers=await repo.get_sos_hotline_numbers(),
        guardrails_enabled=await repo.get_guardrails_enabled(),
    )


@router.get("/institution", response_model=InstitucionPublicaResponse)
async def get_institucion_publica():
    """Los dominios de correo institucional que el servidor acepta (`institucion-en-un-sitio`, D4).

    Público a propósito: la pantalla de registro los pide antes de que exista una sesión. No toca la base de
    datos (los dominios son configuración del despliegue: el valor por defecto de `app/core/institucion.py` o
    la variable `INSTITUTIONAL_EMAIL_DOMAINS`), así que tampoco puede fallar por ella. El cliente trae el valor
    por defecto en su propio archivo y lo usa si esta petición no contesta.
    """
    return InstitucionPublicaResponse(email_domains=settings.institutional_email_domains_list)
