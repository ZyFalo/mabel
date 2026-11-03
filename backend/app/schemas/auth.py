import re
import uuid
from datetime import datetime

from pydantic import BaseModel, field_validator

from app.core.config import settings
from app.schemas.contrato import Respuesta
from app.schemas.vocabularios import MotivoDeEnlaceInvalido, Rol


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


# La dirección entera, según RFC 5321.
MAXIMO_DEL_CORREO = 254


def validar_correo_institucional(v: str) -> str:
    """Formato + dominio + límites de RFC 5321. Devuelve normalizado.

    La usan el registro y el cambio de correo del panel, que desde el
    2026-10-17 exige también el dominio institucional (decisión 17b del PO,
    cambio `alcances-del-admin`). La regla de qué es institucional vive aquí
    y en ningún otro sitio: dos validadores que puedan divergir es el tipo de
    defecto que solo aparece meses después, cuando uno de los dos se
    actualiza y el otro no.
    """
    dominios = settings.institutional_email_domains_list
    local, _, dominio = v.strip().partition("@")
    if not re.match(r"^[a-zA-Z0-9._%+-]+$", local) or dominio.lower() not in dominios:
        permitidos = ", ".join(f"@{d}" for d in dominios)
        raise ValueError(f"El email debe ser institucional ({permitidos})")
    # Límites de RFC 5321: 64 octetos la parte local, 254 la dirección
    # entera. No sobraban: en el QA del 2026-09-14 se registró con éxito
    # una cuenta con ~1.000 caracteres antes de la arroba.
    if len(local) > 64 or len(v.strip()) > MAXIMO_DEL_CORREO:
        raise ValueError("El email es demasiado largo")
    return v.strip().lower()


def validar_correo(v: str) -> str:
    """Formato y tamaño, SIN exigir dominio institucional.

    La usa el alta de revisión clínica desde el panel (decisión 36 del PO,
    2026-10-17): el correo de la persona de Bienestar puede no ser del dominio
    de los estudiantes. Lo que no se relaja es el resto —formato de la parte
    local y los topes de RFC 5321—, porque eso sí produjo un defecto real.
    """
    local, _, dominio = v.strip().partition("@")
    if not local or not dominio or "." not in dominio:
        raise ValueError("El email no tiene un formato válido")
    if not re.match(r"^[a-zA-Z0-9._%+-]+$", local):
        raise ValueError("El email no tiene un formato válido")
    if len(local) > 64 or len(v.strip()) > MAXIMO_DEL_CORREO:
        raise ValueError("El email es demasiado largo")
    return v.strip().lower()


class RegisterRequest(BaseModel):
    email: str
    password: str
    display_name: str

    @field_validator("email")
    @classmethod
    def validate_institutional_email(cls, v: str) -> str:
        return validar_correo_institucional(v)

    @field_validator("password")
    @classmethod
    def validate_password_strength(cls, v: str) -> str:
        if len(v) < 8:
            raise ValueError("La contraseña debe tener al menos 8 caracteres")
        if not re.search(r"[A-Z]", v):
            raise ValueError("La contraseña debe tener al menos 1 mayúscula")
        if not re.search(r"[0-9]", v):
            raise ValueError("La contraseña debe tener al menos 1 número")
        if not re.search(r"[^a-zA-Z0-9]", v):
            raise ValueError("La contraseña debe tener al menos 1 carácter especial")
        return v

    @field_validator("display_name")
    @classmethod
    def validate_display_name(cls, v: str) -> str:
        return validar_nombre_visible(v)


def normalizar_correo(v: str) -> str:
    """Sin espacios y en minúsculas, SIN validar el dominio.

    El registro guarda el correo así (`validar_correo_institucional`), pero
    el inicio de sesión y la recuperación lo buscaban tal cual se tecleó:
    «Ana.Perez@…» no encontraba la cuenta, ni para entrar ni para anotar el
    intento fallido en la bitácora (R-1, 2026-09-22). Sin anotar la cuenta,
    la IP de ese intento sobrevivía al borrado. Aquí no se exige el dominio
    institucional: el personal puede tener otro, y un 422 en el login
    delataría qué correos admite el sistema.
    """
    return v.strip().lower()


def correo_de_acceso(v: str) -> str:
    """El correo con el que alguien intenta entrar o recuperar su cuenta.

    Normalizado como `normalizar_correo` y con el tope de RFC 5321. El tope
    no estaba (PER3-01, 2026-09-27): el limitador de intentos usa este correo
    como clave en memoria, y la bitácora lo guarda enmascarado, así que alguien
    sin cuenta podía hacer crecer el proceso con correos de varios megas, sin
    que esa memoria volviera hasta reiniciar. Rechazado aquí, no llega ni al
    limitador ni a la bitácora.

    Se mide el texto tal como llega, antes de normalizarlo: recortar y pasar a
    minúsculas un correo de varios megas son dos copias más para acabar
    rechazándolo. El mensaje es el de `validar_correo`, y no dice nada del
    dominio.
    """
    if len(v) > MAXIMO_DEL_CORREO:
        raise ValueError("El email es demasiado largo")
    return normalizar_correo(v)


class LoginRequest(BaseModel):
    email: str
    password: str
    remember_me: bool = False

    @field_validator("email")
    @classmethod
    def _normalizar(cls, v: str) -> str:
        return correo_de_acceso(v)


class LoginResponse(Respuesta):
    access_token: str
    token_type: str = "bearer"
    user: "UserResponse"


class ForgotPasswordRequest(BaseModel):
    email: str

    @field_validator("email")
    @classmethod
    def _normalizar(cls, v: str) -> str:
        return correo_de_acceso(v)


class ForgotPasswordResponse(Respuesta):
    # Sin `reset_link`: se eliminó el 2026-09-19. Nunca se rellenaba, y
    # exponerlo permitía que cualquiera que conociese el correo de otra
    # persona pidiese el endpoint y recibiera un token válido para
    # tomarle la cuenta. El enlace viaja por correo y por ningún otro sitio.
    message: str


class ResetPasswordResponse(Respuesta):
    """Lo que devuelve `POST /auth/reset-password` cuando la contraseña nueva quedó guardada."""

    message: str


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str

    @field_validator("new_password")
    @classmethod
    def validate_password_strength(cls, v: str) -> str:
        if len(v) < 8:
            raise ValueError("La contraseña debe tener al menos 8 caracteres")
        if not re.search(r"[A-Z]", v):
            raise ValueError("La contraseña debe tener al menos 1 mayúscula")
        if not re.search(r"[0-9]", v):
            raise ValueError("La contraseña debe tener al menos 1 número")
        if not re.search(r"[^a-zA-Z0-9]", v):
            raise ValueError("La contraseña debe tener al menos 1 carácter especial")
        return v


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str

    @field_validator("new_password")
    @classmethod
    def validate_password_strength(cls, v: str) -> str:
        if len(v) < 8:
            raise ValueError("La contraseña debe tener al menos 8 caracteres")
        if not re.search(r"[A-Z]", v):
            raise ValueError("La contraseña debe tener al menos 1 mayúscula")
        if not re.search(r"[0-9]", v):
            raise ValueError("La contraseña debe tener al menos 1 número")
        if not re.search(r"[^a-zA-Z0-9]", v):
            raise ValueError("La contraseña debe tener al menos 1 carácter especial")
        return v


class ChangePasswordResponse(Respuesta):
    """Lo que devuelve `PUT /auth/change-password` (SEG-07, 2026-10-17).

    Cambiar la contraseña cierra todas las sesiones, también la del token con
    que se pidió. `access_token` es la de este dispositivo: lleva la versión de
    sesión nueva y vence cuando vencía la anterior. El cliente la guarda en vez
    de la vieja (`ChangePasswordModal`). `message` sigue por compatibilidad con
    el cliente anterior, que solo leía el código de estado.
    """

    message: str = "Contraseña actualizada exitosamente"
    access_token: str
    token_type: str = "bearer"


class TokenValidationResponse(Respuesta):
    valid: bool
    reason: MotivoDeEnlaceInvalido | None = None


class UserResponse(Respuesta):
    id: uuid.UUID
    email: str
    display_name: str | None
    role: Rol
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
