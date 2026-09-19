import re
import uuid
from datetime import datetime

from pydantic import BaseModel, field_validator

from app.core.config import settings


def validar_nombre_visible(v: str) -> str:
    """Reglas del nombre que el estudiante muestra. Fuente única.

    La usan el registro y la edición del perfil: si cada uno tuviera las
    suyas, se podría crear una cuenta con un nombre que luego no se puede
    volver a guardar, o al revés.
    """
    if len(v.strip()) < 2:
        raise ValueError("El nombre debe tener al menos 2 caracteres")
    # Mismo hueco que el del email: había mínimo pero no máximo. El
    # nombre encabeza el saludo de Home («Hola, {nombre}»), el hilo del
    # chat y la ficha del revisor clínico; sin tope, un pegado
    # accidental rompe esas tres pantallas. 100 es holgado para un
    # nombre real y corta el disparate.
    if len(v.strip()) > 100:
        raise ValueError("El nombre no puede superar los 100 caracteres")
    return v.strip()


class RegisterRequest(BaseModel):
    email: str
    password: str
    display_name: str

    @field_validator("email")
    @classmethod
    def validate_institutional_email(cls, v: str) -> str:
        # Solo correos de estudiante (`@academia.umb.edu.co`, D-24) pueden
        # registrarse via /register; caen con role='student'. El admin se
        # siembra via env vars (scripts/seed_admin.py) y bypassa este
        # validador. Los dominios permitidos son configurables
        # (INSTITUTIONAL_EMAIL_DOMAINS, CSV) para no tocar código si la
        # universidad cambia de dominio.
        domains = settings.institutional_email_domains_list
        local, _, domain = v.strip().partition("@")
        if not re.match(r"^[a-zA-Z0-9._%+-]+$", local) or domain.lower() not in domains:
            allowed = ", ".join(f"@{d}" for d in domains)
            raise ValueError(f"El email debe ser institucional ({allowed})")
        # Límites de RFC 5321: 64 octetos la parte local, 254 la dirección
        # entera. No sobraban: en el QA del 2026-09-14 se registró con éxito
        # una cuenta con ~1.000 caracteres antes de la arroba. La validación
        # comprobaba el formato y el dominio, nunca el tamaño, así que la
        # dirección entraba tal cual en `users.email` (TEXT, sin tope) y de
        # ahí a cada pantalla que la muestre — incluida la ficha que el
        # revisor clínico abre para contactar a alguien en riesgo.
        if len(local) > 64 or len(v.strip()) > 254:
            raise ValueError("El email es demasiado largo")
        return v.strip().lower()

    @field_validator("password")
    @classmethod
    def validate_password_strength(cls, v: str) -> str:
        if len(v) < 8:
            raise ValueError("La contrasena debe tener al menos 8 caracteres")
        if not re.search(r"[A-Z]", v):
            raise ValueError("La contrasena debe tener al menos 1 mayuscula")
        if not re.search(r"[0-9]", v):
            raise ValueError("La contrasena debe tener al menos 1 numero")
        if not re.search(r"[^a-zA-Z0-9]", v):
            raise ValueError("La contrasena debe tener al menos 1 caracter especial")
        return v

    @field_validator("display_name")
    @classmethod
    def validate_display_name(cls, v: str) -> str:
        return validar_nombre_visible(v)


class LoginRequest(BaseModel):
    email: str
    password: str
    remember_me: bool = False


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: "UserResponse"


class ForgotPasswordRequest(BaseModel):
    email: str


class ForgotPasswordResponse(BaseModel):
    # Sin `reset_link`: se eliminó el 2026-09-19. Nunca se rellenaba, y
    # exponerlo permitía que cualquiera que conociese el correo de otra
    # persona pidiese el endpoint y recibiera un token válido para
    # tomarle la cuenta. El enlace viaja por correo y por ningún otro sitio.
    message: str


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str

    @field_validator("new_password")
    @classmethod
    def validate_password_strength(cls, v: str) -> str:
        if len(v) < 8:
            raise ValueError("La contrasena debe tener al menos 8 caracteres")
        if not re.search(r"[A-Z]", v):
            raise ValueError("La contrasena debe tener al menos 1 mayuscula")
        if not re.search(r"[0-9]", v):
            raise ValueError("La contrasena debe tener al menos 1 numero")
        if not re.search(r"[^a-zA-Z0-9]", v):
            raise ValueError("La contrasena debe tener al menos 1 caracter especial")
        return v


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str

    @field_validator("new_password")
    @classmethod
    def validate_password_strength(cls, v: str) -> str:
        if len(v) < 8:
            raise ValueError("La contrasena debe tener al menos 8 caracteres")
        if not re.search(r"[A-Z]", v):
            raise ValueError("La contrasena debe tener al menos 1 mayuscula")
        if not re.search(r"[0-9]", v):
            raise ValueError("La contrasena debe tener al menos 1 numero")
        if not re.search(r"[^a-zA-Z0-9]", v):
            raise ValueError("La contrasena debe tener al menos 1 caracter especial")
        return v


class TokenValidationResponse(BaseModel):
    valid: bool
    reason: str | None = None


class UserResponse(BaseModel):
    id: uuid.UUID
    email: str
    display_name: str | None
    role: str
    created_at: datetime

    model_config = {"from_attributes": True}


class UpdateProfileRequest(BaseModel):
    """Lo que el estudiante puede cambiar de su propia cuenta.

    Solo el nombre. El correo es la identidad institucional y no se
    edita —la interfaz ya lo dice—, y el resto de columnas de `users`
    (rol, cohorte, estado) son operativas: las gobierna el panel, no la
    persona.
    """

    display_name: str

    @field_validator("display_name")
    @classmethod
    def validate_display_name(cls, v: str) -> str:
        return validar_nombre_visible(v)
