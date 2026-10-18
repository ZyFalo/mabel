"""Idempotent admin seed for production deploys (Railway).

Reads ADMIN_EMAIL / ADMIN_PASSWORD / ADMIN_DISPLAY_NAME from the
environment and ensures an `admin` row exists in `users`. Safe to run
on every boot:

- If ADMIN_EMAIL/PASSWORD are not set → no-op (logs a warning, exits 0).
- If the user does not exist → creates it with role='admin'.
- If it exists with another role → promotes it to 'admin'.
- Creating or promoting writes a `grant_admin` row to `audit_logs` as
  `system`, in the same transaction, and then emails the account, and only
  it (PO decision 17c, change `alcances-del-admin`, 2026-10-17). Until then
  neither left any trace but Railway's boot log. An account that already is
  an admin writes nothing and gets no email: this runs on every boot.
- If it exists, its password is NOT touched: the one the admin set
  afterwards survives every deploy. That is «Cambiar contraseña» at the foot
  of the panel's menu, or the recovery link; until 2026-10-13 the panel had
  no such entry and the link was the only way. Until 2026-09-26 a different
  ADMIN_PASSWORD overwrote it on each boot, silently; the PO decided to stop
  that.
- To reset it to ADMIN_PASSWORD (e.g. locked out), set
  ADMIN_RESET_PASSWORD=1 for ONE deploy and remove it afterwards. The reset
  writes a `password_changed` row to `audit_logs` as `system`. Since
  2026-10-17 (SEG-07) it goes through `UserRepository.update_password`, like
  every password write: it bumps the session version, so any session the
  account had open stops working, and it voids pending recovery links. Only
  when the hash really changes.

Runs OUTSIDE the FastAPI app to avoid coupling boot to a request loop —
this script owns its own engine/session and disposes them cleanly.
"""

from __future__ import annotations

import asyncio
import os
import re
import sys
import uuid
from datetime import UTC, datetime

import bcrypt
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

# Importamos el paquete `app.models` (no solo User) para forzar el registro
# de TODOS los mappers SQLAlchemy. Sin esto, cualquier futuro acceso a
# `user.consents` o `user.sessions` tiraria InvalidRequestError porque los
# mappers referenciados por string ("Consent", "Session") no estarian
# resueltos.
from app import models  # noqa: F401
from app.core.config import settings
from app.models.user import User
from app.repositories.password_reset_repository import PasswordResetRepository
from app.repositories.user_repository import UserRepository
from app.services.audit_service import audit_log_action
from app.services.email_service import EmailService
from app.services.email_templates import aviso_de_cambio_de_rol

# Mismas reglas que `RegisterRequest.validate_password_strength`. Sin esto,
# el admin (la cuenta de mayor privilegio) podria tener un password mas
# debil que cualquier estudiante — auditoria/pen-test lo marcaria primero.
_PASSWORD_RULES = [
    (lambda p: len(p) >= 8, "mínimo 8 caracteres"),
    (lambda p: re.search(r"[A-Z]", p) is not None, "al menos 1 mayúscula"),
    (lambda p: re.search(r"[0-9]", p) is not None, "al menos 1 número"),
    (lambda p: re.search(r"[^a-zA-Z0-9]", p) is not None, "al menos 1 carácter especial"),
]


def _validate_password(password: str) -> list[str]:
    return [msg for check, msg in _PASSWORD_RULES if not check(password)]


def _hash(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def _verify(password: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), hashed.encode())
    except ValueError:
        return False


async def _avisar(user: User, cambio: str) -> None:
    """El aviso a la cuenta, después del commit. `EmailService.send` nunca levanta."""
    asunto, html, texto = aviso_de_cambio_de_rol(nombre=user.display_name, cambio=cambio)
    enviado = await EmailService().send(to=user.email, subject=asunto, html=html, text=texto)
    print(f"[seed_admin] aviso de {cambio}: {'enviado' if enviado else 'no enviado'}")


def _reset_requested() -> bool:
    """¿Se pidió restablecer la contraseña en este despliegue?

    Solo un «sí» explícito: `1` o `true`. Cualquier otro valor, o la variable
    ausente, deja la contraseña como esté.
    """
    return os.environ.get("ADMIN_RESET_PASSWORD", "").strip().lower() in {"1", "true"}


async def seed_admin() -> int:
    email = os.environ.get("ADMIN_EMAIL", "").strip().lower()
    password = os.environ.get("ADMIN_PASSWORD", "")
    display_name = os.environ.get("ADMIN_DISPLAY_NAME", "Administrador").strip() or "Administrador"

    if not email or not password:
        print("[seed_admin] ADMIN_EMAIL/ADMIN_PASSWORD not set — skipping.")
        return 0

    failures = _validate_password(password)
    if failures:
        print(
            "[seed_admin] ADMIN_PASSWORD no cumple politica — "
            + ", ".join(failures)
            + ". Aborto el seed para no introducir credenciales debiles."
        )
        return 1

    engine = create_async_engine(settings.DATABASE_URL, future=True)
    Session = async_sessionmaker(engine, expire_on_commit=False)

    try:
        async with Session() as db:
            result = await db.execute(select(User).where(User.email == email))
            user = result.scalar_one_or_none()

            if user is None:
                # El `id` se da aquí para que la fila de la bitácora lo tenga
                # sin esperar a un `flush`.
                user = User(
                    id=uuid.uuid4(),
                    email=email,
                    hashed_password=_hash(password),
                    display_name=display_name,
                    role="admin",
                    created_at=datetime.now(UTC),
                )
                db.add(user)
                await audit_log_action(
                    db,
                    actor_id=None,
                    actor_role="system",
                    action="grant_admin",
                    target_type="user",
                    target_id=user.id,
                    details={"source": "seed_admin", "previous_role": None, "new_account": True},
                )
                await db.commit()
                print(f"[seed_admin] created admin {email}")
                await _avisar(user, "administracion_creada")
                return 0

            # Compliance: si la cuenta fue deshabilitada explicitamente
            # via panel admin (`disabled_at` seteado), NO la re-activamos
            # silenciosamente — eso anularia una revocacion humana sin
            # audit_log. Para re-activarla, el operador debe limpiar el
            # disabled_at manualmente (o via panel) primero.
            if user.disabled_at is not None:
                print(
                    f"[seed_admin] admin {email} esta deshabilitada "
                    f"(disabled_reason={user.disabled_reason!r}). "
                    "No se modifica. Reactivar via panel admin si procede."
                )
                return 0

            changed = False
            ascendida = user.role != "admin"
            if ascendida:
                await audit_log_action(
                    db,
                    actor_id=None,
                    actor_role="system",
                    action="grant_admin",
                    target_type="user",
                    target_id=user.id,
                    details={"source": "seed_admin", "previous_role": user.role, "new_account": False},
                )
                user.role = "admin"
                changed = True

            reset = _reset_requested()
            password_matches = _verify(password, user.hashed_password)
            if not password_matches and reset:
                # Por el mismo camino que cambiarla desde el panel (SEG-07):
                # sube la versión de sesión en el UPDATE del hash, así que la
                # sesión que tuviera abierta quien pidió el reinicio —o quien
                # se la hubiera quitado— deja de valer, y los enlaces de
                # recuperación pendientes también. Solo cuando de verdad
                # cambia el hash: si no, cada despliegue con la variable
                # puesta echaría al administrador.
                await UserRepository(db).update_password(user.id, _hash(password))
                await PasswordResetRepository(db).anular_los_abiertos(user.id)
                # Un cambio de credenciales sin nadie delante: queda en la
                # bitácora como `system`, sin el correo (va en el target).
                await audit_log_action(
                    db,
                    actor_id=None,
                    actor_role="system",
                    action="password_changed",
                    target_type="user",
                    target_id=user.id,
                    details={"source": "seed_admin"},
                )
                changed = True

            if changed:
                await db.commit()
                print(f"[seed_admin] updated admin {email}")
                if ascendida:
                    await _avisar(user, "administracion_concedida")
            else:
                print(f"[seed_admin] admin {email} already up-to-date")

            if not password_matches and not reset:
                print(
                    "[seed_admin] la cuenta ya existe y su contraseña no se toca (puede haberse "
                    "cambiado desde el panel). Para restablecerla a ADMIN_PASSWORD, define "
                    "ADMIN_RESET_PASSWORD=1 durante un despliegue y quítala después."
                )
            elif reset:
                estado = "restablecida" if not password_matches else "ya coincidía; no se cambió nada"
                print(
                    f"[seed_admin] contraseña del admin {estado}. Quita ADMIN_RESET_PASSWORD de las "
                    "variables: mientras esté, cada despliegue vuelve a restablecerla."
                )
            return 0
    finally:
        await engine.dispose()


def main() -> None:
    sys.exit(asyncio.run(seed_admin()))


if __name__ == "__main__":
    main()
