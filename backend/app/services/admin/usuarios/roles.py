"""Dar y quitar la revisión clínica (el único privilegio que ve identidades, D-29), y dar de alta una
cuenta con ese rol (decisión 36).

Movido tal cual desde `users_service.py` el 2026-11-03 (cambio `archivos-grandes`).
"""

from __future__ import annotations

import asyncio
import secrets
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy.exc import IntegrityError

from app.models.user import User
from app.repositories.password_reset_repository import PasswordResetRepository
from app.services.admin.usuarios.base import BaseDeUsuarios
from app.services.audit_service import audit_log_action
from app.services.auth_service import AuthService, nuevo_token_de_contrasena

# Cuánto vale el enlace con el que la persona de revisión clínica elige su
# contraseña al darla de alta. Más que el de la recuperación (una hora): puede
# tardar en abrir el correo. Si caduca, la recuperación de siempre sirve.
HORAS_DEL_ENLACE_DE_ALTA = 72


class RolesDeUsuario(BaseDeUsuarios):
    # ----- role -------------------------------------------------------------

    async def change_user_role(
        self,
        user_id: uuid.UUID,
        new_role: str,  # "student" | "clinical_reviewer"
        reason: str,
        admin_id: uuid.UUID,
        ip: str | None = None,
    ) -> User:
        """Grant or revoke the clinical reviewer role. Commits atomically (D-12).

        Este endpoint reparte el único privilegio del sistema que permite
        ver la identidad de un estudiante en crisis, así que las guardas no
        son burocracia:

        - `CANNOT_CHANGE_OWN_ROLE` va ANTES que la guarda de administrador a
          propósito. Solo un admin llega hasta aquí (`require_admin`), de
          modo que si se comprobara primero el rol del objetivo, el caso
          "me lo doy a mí mismo" saldría siempre con el mensaje de
          administrador y la regla sería inalcanzable — y es la regla que
          impide que alguien se auto-conceda acceso clínico.
        - `CANNOT_CHANGE_ADMIN_ROLE`: una cuenta de administrador no se toca
          por aquí. Degradar al último admin dejaría el panel sin dueño, y
          el rol clínico no se apila sobre el técnico (por eso es un valor
          de `users.role`, no un flag).
        - `USER_DISABLED`: promover una cuenta deshabilitada crearía un
          revisor que no puede ni iniciar sesión (el middleware corta en
          403), y al rehabilitarla el privilegio aparecería de la nada.
        - `ROLE_UNCHANGED`: sin esto, repetir la acción escribiría una
          concesión falsa en la bitácora con una justificación nueva.
        """
        user = await self.user_repo.get_by_id(user_id)
        if user is None:
            raise ValueError("USER_NOT_FOUND")
        if user.id == admin_id:
            raise ValueError("CANNOT_CHANGE_OWN_ROLE")
        if user.role == "admin":
            raise ValueError("CANNOT_CHANGE_ADMIN_ROLE")
        if user.disabled_at is not None:
            raise ValueError("USER_DISABLED")
        if user.role == new_role:
            raise ValueError("ROLE_UNCHANGED")

        previous_role = user.role
        user.role = new_role

        # Dos acciones distintas y no una sola `change_role`: en la bitácora
        # lo que hay que poder buscar es "quién recibió acceso a identidades
        # y por qué", y un filtro por acción debe responderlo sin leer el
        # `details` de cada fila.
        action = "grant_clinical_reviewer" if new_role == "clinical_reviewer" else "revoke_clinical_reviewer"
        await audit_log_action(
            self.db,
            actor_id=admin_id,
            actor_role="admin",
            action=action,
            target_type="user",
            target_id=user.id,
            details={"reason": reason, "previous_role": previous_role},
            ip=ip,
        )

        # Al retirar el rol, los enlaces abiertos de la cuenta dejan de
        # servir (cambio `alcances-del-admin`): el de 72 horas del alta se
        # mandó para entrar como revisión clínica. Si la cuenta se dio de alta
        # con un correo equivocado, sin esto quien lo recibió entraba igual.
        if previous_role == "clinical_reviewer":
            await PasswordResetRepository(self.db).anular_los_abiertos(user.id)

        # UPDATE + fila de auditoría en la misma transacción (D-12): o queda
        # constancia del cambio o no hay cambio.
        await self.db.commit()
        await self.db.refresh(user)
        return user

    # ----- alta de revisión clínica ----------------------------------------

    async def create_clinical_reviewer(
        self,
        email: str,
        display_name: str,
        reason: str,
        admin_id: uuid.UUID,
        ip: str | None = None,
    ) -> tuple[User, str]:
        """Da de alta una cuenta de revisión clínica. Devuelve (cuenta, token del enlace).

        Existe porque el registro solo admite el dominio institucional de los
        estudiantes, y el correo de la persona de Bienestar puede ser de otro
        (decisión 36 del PO, 2026-10-17). Antes había que abrir el registro a
        su dominio, y con él a cualquiera que tuviera un correo de ese dominio.

        En una transacción:
          - si el correo ya tiene cuenta, `EMAIL_ALREADY_EXISTS` y nada más:
            a una cuenta que existe se le da el rol desde su ficha;
          - la cuenta nace con el rol y con una contraseña que nadie conoce,
            el hash de un secreto aleatorio que no se guarda. Hasta que use el
            enlace, nadie puede entrar con ella;
          - `grant_clinical_reviewer`, la misma acción que conceder el rol,
            con `new_account`, para que el filtro de la bitácora responda
            «quién recibió acceso a identidades y por qué» sin leer detalles;
          - el enlace para elegir la contraseña, en `password_reset_tokens`,
            con su propia caducidad.

        El correo con el enlace lo manda la ruta, después del commit.
        """
        correo = email.strip().lower()
        # En minúsculas, como `change_user_email`: lo ya guardado en producción
        # no pasó por el validador. `all()` y no `scalar_one_or_none()`: si dos
        # filas viejas difieren solo en mayúsculas, sigue siendo «ya existe».
        if await self.user_repo.list_by_email_lower(correo):
            raise ValueError("EMAIL_ALREADY_EXISTS")

        # bcrypt en un hilo, como en el resto de la aplicación (E-2).
        inutilizable = await asyncio.to_thread(AuthService.hash_password, secrets.token_urlsafe(32))
        user = User(
            id=uuid.uuid4(),
            email=correo,
            hashed_password=inutilizable,
            display_name=display_name,
            role="clinical_reviewer",
            created_at=datetime.now(UTC),
        )
        self.db.add(user)
        try:
            await self.db.flush()
        except IntegrityError:
            # Dos altas del mismo correo a la vez: las dos pasan la consulta de
            # arriba y la base deja entrar a una (`users.email` es UNIQUE). La
            # otra recibe el 409 de siempre, no un 500.
            await self.db.rollback()
            raise ValueError("EMAIL_ALREADY_EXISTS") from None

        await audit_log_action(
            self.db,
            actor_id=admin_id,
            actor_role="admin",
            action="grant_clinical_reviewer",
            target_type="user",
            target_id=user.id,
            details={"reason": reason, "previous_role": None, "new_account": True},
            ip=ip,
        )

        crudo, token_hash = nuevo_token_de_contrasena()
        # Por su repositorio, la única vía de escritura de esa tabla: solo hace flush, y el
        # commit de abajo confirma la cuenta, su fila y el enlace juntos (hallazgo de la
        # revisión de `capas-y-transacciones`, 2026-11-03; antes, `self.db.add` a mano).
        await PasswordResetRepository(self.db).create(
            user_id=user.id,
            token_hash=token_hash,
            expires_at=datetime.now(UTC) + timedelta(hours=HORAS_DEL_ENLACE_DE_ALTA),
        )

        await self.db.commit()
        return user, crudo
