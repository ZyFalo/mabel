"""Admin Study Imports router — fase 5 de la reforma del panel.

Endpoint único:
- POST /api/v1/admin/study-imports  (multipart: file + kind + dry_run)

Es la vía de entrada de los tres instrumentos del estudio (SUS, bienestar
pre/post y rúbrica de empatía), que se recogen fuera de la aplicación. Ver
`services/admin/study_import_service.py` para las reglas de validación y el
porqué de cada rechazo.

Solo administrador. El informe NUNCA incluye `messages.content` (D-03): lo que
devuelve es la fila del CSV que subió la propia persona.
"""

from __future__ import annotations

import os
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.middleware.auth import require_admin
from app.models.user import User
from app.schemas.admin import StudyImportReport
from app.services.admin.study_import_service import (
    MAX_UPLOAD_BYTES,
    AdminStudyImportService,
    StudyImportFileError,
)

router = APIRouter(prefix="/admin/study-imports", tags=["admin"])

# Tope del nombre que se guarda en la bitácora. El nombre lo elige quien sube
# el archivo, así que no entra crudo en `audit_logs.detail`: se recorta al
# nombre base (sin rutas) y a una longitud razonable.
_MAX_FILENAME = 160


def _client_ip(request: Request) -> str | None:
    if request.client is None:
        return None
    return request.client.host


def _safe_filename(raw: str | None) -> str:
    if not raw:
        return "(sin nombre)"
    return os.path.basename(raw)[:_MAX_FILENAME]


@router.post("", response_model=StudyImportReport)
async def import_study_data(
    request: Request,
    file: UploadFile = File(...),
    kind: Literal["surveys", "empathy"] = Form(...),
    # Por defecto NO escribe. Si el panel olvidara el campo, lo peor que pasa
    # es que la persona vea la previsualización otra vez; al revés, una
    # importación sin confirmar.
    dry_run: bool = Form(default=True),
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> StudyImportReport:
    """Previsualizar (`dry_run=true`) o aplicar (`dry_run=false`) una importación.

    El mismo archivo se sube dos veces —una por modo— y devuelve el mismo
    informe: sin estado intermedio no hay archivos temporales ni borradores
    de sesión que se queden a medias.
    """
    content = await file.read()
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=(
                f"El archivo pesa más de {MAX_UPLOAD_BYTES // 1024} KB. Se esperaba un CSV "
                "con las respuestas del estudio."
            ),
        )

    service = AdminStudyImportService(db)
    try:
        return await service.import_file(
            kind=kind,
            content=content,
            filename=_safe_filename(file.filename),
            dry_run=dry_run,
            admin_id=current_user.id,
            ip=_client_ip(request),
        )
    except StudyImportFileError as e:
        # El archivo entero es inservible (vacío, ilegible, otra cabecera). No
        # son treinta rechazos idénticos, es un solo mensaje que dice qué
        # archivo hace falta.
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(e)) from e
    except IntegrityError as e:
        # La validación mira el estado de la tabla ANTES de escribir; si otra
        # persona importa la misma respuesta entre medias, el UNIQUE salta y
        # la transacción entera se deshace. No se ha guardado nada a medias:
        # basta con volver a subir el archivo.
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "Alguien más importó estas respuestas mientras se validaba el archivo. "
                "No se guardó nada: vuelva a previsualizar y confirmar."
            ),
        ) from e
