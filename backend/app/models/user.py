import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, Index, Integer, String, Text, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        # 'clinical_reviewer' (mig 014) es personal de bienestar de la UMB:
        # ve la identidad del estudiante detrás de un evento de seguridad
        # para poder contactarlo o derivarlo, cosa que el admin técnico NO
        # puede hacer por decisión del PO (2026-09-13). Es un rol aparte y
        # no un flag sobre 'admin' precisamente para que el privilegio de
        # ver identidades no venga de regalo con el acceso operativo.
        CheckConstraint(
            "role IN ('student', 'admin', 'clinical_reviewer')",
            name="chk_users_role",
        ),
        CheckConstraint(
            "disabled_at IS NULL OR disabled_reason IS NOT NULL",
            name="chk_users_disabled_reason",
        ),
        # Migración 015: la versión de sesión solo sube.
        CheckConstraint("token_version >= 0", name="chk_users_token_version"),
        # Mirrors migration 006 + `db/schema_postgresql.sql`. Without this
        # declaration `alembic revision --autogenerate` would propose to
        # DROP `idx_users_cohort` on the next schema change.
        Index(
            "idx_users_cohort",
            "cohort",
            postgresql_where=text("cohort IS NOT NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()")
    )
    email: Mapped[str] = mapped_column(String, nullable=False, unique=True)
    hashed_password: Mapped[str] = mapped_column(String, nullable=False)
    display_name: Mapped[str | None] = mapped_column(String, nullable=True)
    role: Mapped[str] = mapped_column(String, nullable=False, server_default="student")
    disabled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    disabled_reason: Mapped[str | None] = mapped_column(String, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("CURRENT_TIMESTAMP")
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    cohort: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Versión de sesión (migración 015, SEG-07). El JWT la firma en el claim
    # `ver` y el middleware rechaza el token que no coincide. La sube toda
    # escritura de la contraseña, en el mismo UPDATE que el hash
    # (`UserRepository.update_password`): así se cierran las demás sesiones.
    # El `default` de Python no se aplica al construir el objeto, solo al
    # insertarlo; quien construya un `User` a mano y lo lea antes, que la dé.
    token_version: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default=text("0"))

    consents = relationship("Consent", back_populates="user", cascade="all, delete-orphan")
    preferences = relationship("Preference", back_populates="user", uselist=False, cascade="all, delete-orphan")
    sessions = relationship("Session", back_populates="user", cascade="all, delete-orphan")
