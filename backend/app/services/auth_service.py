import asyncio
import hashlib
import os
import uuid
from datetime import UTC, datetime, timedelta

import bcrypt
import jwt

from app.core.config import settings
from app.core.enmascarado import mask_email
from app.models.user import User
from app.repositories.password_reset_repository import PasswordResetRepository
from app.repositories.user_repository import UserRepository
from app.schemas.auth import (
    ForgotPasswordResponse,
    LoginResponse,
    ResetPasswordRequest,
    TokenValidationResponse,
    UserResponse,
)
from app.services.audit_service import audit_log_action
from app.services.email_service import EmailService
from app.services.email_templates import recuperacion_de_contrasena

JWT_ALGORITHM = "HS256"
JWT_EXPIRY_HOURS = 24
JWT_EXPIRY_REMEMBER_DAYS = 7
# Cuánto vale un enlace de recuperación. Es UNA constante y no dos
# porque el correo tiene que anunciar exactamente lo que el token dura:
# antes el `timedelta(hours=1)` vivía aquí y el texto «1 hora» habría
# vivido en la plantilla, libres de divergir en cuanto alguien tocara
# uno. `test_correo_de_recuperacion.py` lo vigila.
RESET_TOKEN_EXPIRY_HOURS = 1


def nuevo_token_de_contrasena() -> tuple[str, str]:
    """Un token para elegir contraseña: el que viaja en el enlace y su hash.

    La base guarda solo el hash, y `validate_reset_token` y `reset_password`
    lo recalculan con `hash_del_token`. Una sola regla para la recuperación y
    para el alta de revisión clínica (cambio `alcances-del-admin`): con dos,
    el día que una cambiara, los enlaces de la otra dejarían de abrir.
    """
    crudo = os.urandom(32).hex()
    return crudo, hash_del_token(crudo)


def hash_del_token(crudo: str) -> str:
    return hashlib.sha256(crudo.encode()).hexdigest()


def enlace_de_contrasena(crudo: str) -> str:
    """La dirección que abre la pantalla de elegir contraseña con ese token."""
    return f"{settings.public_base_url}/reset-password/{crudo}"


class CredencialesInvalidas(ValueError):
    """El inicio de sesión falló, y a qué cuenta se intentó entrar.

    Sigue siendo un `ValueError` con el mensaje `INVALID_CREDENTIALS`, así
    que quien ya lo capturaba no cambia. Lleva además `cuenta_id` —la cuenta
    cuyo correo se tecleó, si existe— para que el router la anote como
    destino del `user_login_failed` (R-1, 2026-09-22). `login` ya la tenía
    cargada; antes el router volvía a buscarla por su cuenta, con una segunda
    consulta y metiendo la mano en el repositorio del servicio.
    """

    def __init__(self, cuenta_id: uuid.UUID | None) -> None:
        super().__init__("INVALID_CREDENTIALS")
        self.cuenta_id = cuenta_id


class AuthService:
    def __init__(
        self,
        user_repo: UserRepository,
        password_reset_repo: PasswordResetRepository,
        email_service: EmailService | None = None,
    ):
        self.user_repo = user_repo
        self.password_reset_repo = password_reset_repo
        # Opcional: sin él, `forgot_password` se comporta como antes de
        # 2026-09-19 —crea el token y no lo entrega—. Los tests que no van
        # sobre el correo no tienen que construirlo.
        self.email_service = email_service

    # bcrypt con 12 rondas son unos 170 ms de CPU. Estos dos helpers son
    # síncronos y NUNCA se llaman tal cual desde una corrutina: cada llamada
    # va a un hilo con `asyncio.to_thread`, y bcrypt suelta el GIL mientras
    # calcula, así que el event loop sigue atendiendo a los demás (E-2). Antes,
    # treinta inicios de sesión a la vez congelaban todas las conversaciones.
    # Son el único sitio con `rounds=12`: `AccountService.change_password` los
    # reutiliza. Vigilado por `tests/test_bcrypt_fuera_del_bucle.py`.
    @staticmethod
    def hash_password(password: str) -> str:
        salt = bcrypt.gensalt(rounds=12)
        return bcrypt.hashpw(password.encode(), salt).decode()

    @staticmethod
    def verify_password(password: str, hashed: str) -> bool:
        return bcrypt.checkpw(password.encode(), hashed.encode())

    @staticmethod
    def create_jwt(
        user_id: uuid.UUID,
        role: str,
        remember_me: bool = False,
        *,
        version: int,
        expires: datetime | None = None,
    ) -> str:
        """Firma el token de una sesión.

        `version` es la versión de sesión de la cuenta (`users.token_version`,
        migración 015), y es obligatoria a propósito: el middleware rechaza el
        token cuya versión no es la vigente, así que olvidarla aquí dejaría
        fuera a la persona en cuanto cambiara su contraseña una vez.

        `expires` sustituye a la vigencia de `remember_me`. La da el cambio de
        contraseña, que firma el token nuevo con el vencimiento del anterior.
        """
        if expires is None:
            if remember_me:
                expires = datetime.now(UTC) + timedelta(days=JWT_EXPIRY_REMEMBER_DAYS)
            else:
                expires = datetime.now(UTC) + timedelta(hours=JWT_EXPIRY_HOURS)

        payload = {
            "sub": str(user_id),
            "role": role,
            "ver": version,
            "exp": expires,
        }
        return jwt.encode(payload, settings.JWT_SECRET, algorithm=JWT_ALGORITHM)

    @staticmethod
    def decode_jwt(token: str) -> dict:
        return jwt.decode(token, settings.JWT_SECRET, algorithms=[JWT_ALGORITHM])

    async def register(
        self,
        email: str,
        password: str,
        display_name: str,
        ip: str | None = None,
    ) -> UserResponse:
        """Create a new student account ATOMICALLY with its audit entry.

        Per D-12 the user_repo.create() no longer commits — it only flushes
        so the new user_id is available for the audit row. We then emit
        `user_register` against `self.user_repo.db` and commit ONCE. If the
        audit raises (a constraint or a transient DB error),
        the user creation rolls back too and the endpoint returns 5xx
        without orphaning a row in `users` without its matching audit
        trail in `audit_logs`.
        """
        existing = await self.user_repo.get_by_email(email)
        if existing:
            raise ValueError("DUPLICATE_EMAIL")

        hashed = await asyncio.to_thread(self.hash_password, password)
        user = await self.user_repo.create(email=email, hashed_password=hashed, display_name=display_name)
        await audit_log_action(
            self.user_repo.db,
            actor_id=user.id,
            actor_role="student",
            action="user_register",
            target_type="user",
            target_id=user.id,
            # Enmascarado (R-1, 2026-09-22): el actor ya identifica la cuenta, y el
            # correo en claro llegaba íntegro al administrador por la bitácora.
            details={"email_masked": mask_email(email)},
            ip=ip,
        )
        await self.user_repo.db.commit()
        await self.user_repo.db.refresh(user)
        return UserResponse.model_validate(user)

    async def login(self, email: str, password: str, remember_me: bool = False) -> LoginResponse:
        user = await self.user_repo.get_by_email(email)

        if not user or user.deleted_at is not None:
            raise CredencialesInvalidas(user.id if user else None)

        if user.disabled_at is not None:
            raise ValueError(f"DISABLED:{user.disabled_reason}")

        if not await asyncio.to_thread(self.verify_password, password, user.hashed_password):
            raise CredencialesInvalidas(user.id)

        token = self.create_jwt(user.id, user.role, remember_me, version=user.token_version)
        return LoginResponse(
            access_token=token,
            user=UserResponse.model_validate(user),
        )

    async def forgot_password(self, email: str, *, ip: str | None = None) -> ForgotPasswordResponse:
        """Crea el enlace de recuperación y lo envía; responde lo mismo exista o no la cuenta.

        La respuesta es idéntica con o sin cuenta (D-03 / anti-enumeración).

        Con una cuenta activa guarda en UNA transacción el token y la fila
        `password_reset_requested` (con el rol real de la cuenta desde el
        2026-10-17), la confirma, y solo entonces envía el correo: un enlace
        no puede salir con un token que no existe, ni quedar sin su rastro. Hasta
        el 2026-11-03 el servicio solo confirmaba el token y la ruta escribía y
        confirmaba la fila aparte, DESPUÉS de enviar el correo, en una segunda
        transacción (hallazgo 3 de la revisión de código de
        `capas-y-transacciones`). Sin cuenta, o con una borrada o deshabilitada,
        no se escribe ni se confirma nada.
        """
        respuesta = ForgotPasswordResponse(message="Si el email está registrado, recibirás instrucciones")
        user = await self.user_repo.get_by_email(email)

        # We treat deleted AND disabled accounts as "non-existent" for the
        # reset flow. Issuing a working reset_link for a disabled account
        # would let the user reset their password but still be blocked at
        # login (DISABLED: error), which is confusing and useless. It also
        # weakens anti-enumeration: an attacker that sees `reset_link`
        # present learns the email belongs to a real (disabled) account.
        if user is None or user.deleted_at is not None or user.disabled_at is not None:
            return respuesta

        raw_token, token_hash = nuevo_token_de_contrasena()
        expires_at = datetime.now(UTC) + timedelta(hours=RESET_TOKEN_EXPIRY_HOURS)

        await self.password_reset_repo.create(user_id=user.id, token_hash=token_hash, expires_at=expires_at)
        await audit_log_action(
            self.password_reset_repo.db,
            actor_id=user.id,
            actor_role=user.role,
            action="password_reset_requested",
            target_type="user",
            target_id=user.id,
            # Enmascarado (R-1, 2026-09-22): el actor ya identifica la cuenta.
            details={"email_masked": mask_email(email)},
            ip=ip,
        )
        # Un solo commit, ANTES de enviar el correo (A-4 y hallazgo 3,
        # 2026-11-03): el token y su fila, o ninguno de los dos.
        await self.password_reset_repo.db.commit()

        # SEGURIDAD: el enlace NO viaja en la response. Antes sí, para
        # acelerar el dev local, pero en producción eso significa que
        # cualquiera que conozca el correo de otra persona puede pedir el
        # endpoint y recibir un token válido para tomarle la cuenta. Los
        # correos institucionales son enumerables
        # (nombre.apellido@academia.umb.edu.co), así que el riesgo es real.
        #
        # Desde 2026-09-19 viaja por correo, que es el único canal que
        # prueba que quien lo pide controla ese buzón. Hasta esa fecha el
        # token se creaba y no se lo entregaba nadie: la recuperación de
        # contraseña llevaba meses sin funcionar en producción, y el
        # comentario que había aquí decía que el operador consultara la
        # tabla a mano.
        await self._enviar_enlace_de_recuperacion(user, raw_token)

        return respuesta

    async def _enviar_enlace_de_recuperacion(self, user, raw_token: str) -> None:
        """Entrega el enlace por correo. Nunca levanta.

        Un fallo de correo no puede costarle al estudiante su petición: el
        token ya está creado y confirmado cuando se llega aquí (lo confirma
        `forgot_password` justo antes), así que si el envío falla la respuesta
        sigue siendo la misma y el operador puede reenviar. `EmailService.send` ya absorbe cualquier excepción;
        esto solo decide qué se manda.
        """
        if self.email_service is None:
            return

        enlace = enlace_de_contrasena(raw_token)
        asunto, html, texto = recuperacion_de_contrasena(
            nombre=user.display_name,
            enlace=enlace,
            caduca_en_horas=RESET_TOKEN_EXPIRY_HOURS,
        )
        await self.email_service.send(to=user.email, subject=asunto, html=html, text=texto)

    async def validate_reset_token(self, raw_token: str) -> TokenValidationResponse:
        token_hash = hash_del_token(raw_token)
        record = await self.password_reset_repo.get_by_token_hash(token_hash)

        if not record:
            return TokenValidationResponse(valid=False, reason="invalid")

        if record.expires_at.replace(tzinfo=UTC) < datetime.now(UTC):
            return TokenValidationResponse(valid=False, reason="expired")

        return TokenValidationResponse(valid=True)

    async def reset_password(self, request: ResetPasswordRequest) -> User:
        """Reset password and return the account whose password was changed.

        Its id and, since 2026-10-17, its real role let the router emit the
        `password_reset_completed` audit log entry (until then it was written
        as `student` for everyone, staff included). Its email, since
        2026-09-23 (R-4), lets it clear that account's failed-login lock: the
        429 tells the person to recover the password, and doing so must
        unlock them.
        """
        token_hash = hash_del_token(request.token)
        record = await self.password_reset_repo.get_by_token_hash(token_hash)

        if not record:
            raise ValueError("INVALID_TOKEN")

        if record.expires_at.replace(tzinfo=UTC) < datetime.now(UTC):
            raise ValueError("EXPIRED_TOKEN")

        hashed = await asyncio.to_thread(self.hash_password, request.new_password)
        # Sube la versión de sesión en el mismo UPDATE (SEG-07): todas las
        # sesiones abiertas de la cuenta dejan de valer. Restablecer no emite
        # token: quien restablece no tiene sesión, y entra después con la
        # contraseña nueva. Sin fila, la cuenta ya no existe y el enlace no
        # lleva a ninguna parte.
        if await self.user_repo.update_password(record.user_id, hashed) is None:
            raise ValueError("INVALID_TOKEN")
        await self.password_reset_repo.mark_used(record.id)
        # Y los demás enlaces abiertos de la cuenta, que si no seguirían
        # sirviendo hasta caducar: el de 72 horas del alta de revisión clínica
        # abría aunque la persona ya hubiera elegido su contraseña con otro.
        await self.password_reset_repo.anular_los_abiertos(record.user_id)
        usuario = await self.user_repo.get_by_id(record.user_id)
        if usuario is None:
            raise ValueError("INVALID_TOKEN")
        return usuario
