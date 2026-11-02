import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base

# El tipo del evento que `report_service` crea junto a cada reporte de una
# respuesta. Tiene nombre propio porque quien lo lee lo trata distinto: Reportes
# le enseña al administrador quién reportó, así que en sus salidas este evento
# no puede compartir nada con los demás, ni su conversación
# (`services/admin/safety_events_service.py`, `metrics_service.py`). Escrito a
# mano en cada sitio, bastaría una errata para que la regla dejara de aplicarse
# sin que nada fallara.
TIPO_DE_REPORTE = "user_report"

# El `payload.filter` de los eventos que escribe la segunda capa de la detección
# (`GuardrailsService.filtro_de_derivacion`, cambio `deteccion-en-dos-capas`): Mabel
# derivó a una línea de crisis. Vive aquí por lo mismo que `TIPO_DE_REPORTE`: lo
# escribe la segunda capa y lo lee el repositorio para saber qué líneas ya contaron
# en una conversación (`SafetyEventRepository.lineas_ya_derivadas`, decisión 83).
FILTRO_DE_LA_DERIVACION = "derivacion"

# El estado de un evento que nadie ha revisado: el que tiene al nacer (el
# `server_default` de abajo) y en el que espera a la persona de revisión. Es la
# regla de «sin revisar», y la cuentan igual el contador del menú lateral
# (`GET /admin/safety-events/pending-count`) y el resumen diario por correo
# (`scripts/resumen_diario_al_revisor.py`, cambio `resumen-diario-al-revisor`):
# el correo tiene que decir lo mismo que el menú, y por eso la regla se define en
# un solo sitio, `SafetyEventRepository.count_sin_revisar`. El CHECK y el
# `server_default` de la tabla son DDL y siguen con su literal.
ESTADO_SIN_REVISAR = "active"


class SafetyEvent(Base):
    __tablename__ = "safety_events"
    __table_args__ = (
        CheckConstraint("status IN ('active', 'reviewed', 'resolved')", name="chk_safety_events_status"),
        Index("idx_safety_events_user_time", "user_id", "created_at"),
        Index("idx_safety_events_type", "event_type"),
        Index("idx_safety_events_status", "status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    session_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("sessions.id", ondelete="SET NULL"), nullable=True
    )
    event_type: Mapped[str] = mapped_column(String, nullable=False)  # No CHECK — free text
    payload: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    status: Mapped[str] = mapped_column(String, nullable=False, server_default="active")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("CURRENT_TIMESTAMP")
    )
