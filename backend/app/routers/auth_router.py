from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.enmascarado import mask_email
from app.core.limites import FALLOS_DE_INICIO, RECUPERACIONES, cuanto, demasiados
from app.middleware.auth import CurrentSession, get_current_session
from app.repositories.password_reset_repository import PasswordResetRepository
from app.repositories.user_repository import UserRepository
from app.schemas.auth import (
    ChangePasswordRequest,
    ChangePasswordResponse,
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    LoginRequest,
    LoginResponse,
    RegisterRequest,
    ResetPasswordRequest,
    TokenValidationResponse,
    UserResponse,
    normalizar_correo,
)
from app.services.account_service import AccountService
from app.services.audit_service import audit_log_action
from app.services.auth_service import AuthService, CredencialesInvalidas
from app.services.email_service import EmailService

router = APIRouter(prefix="/auth", tags=["auth"])


def _get_auth_service(db: AsyncSession = Depends(get_db)) -> AuthService:
    # `EmailService` se construye por petición: el volumen del piloto son
    # decenas de correos, así que un cliente compartido con su pool no
    # compra nada y sí añade un ciclo de vida que mantener. Sin
    # RESEND_API_KEY no envía y el flujo sigue igual que antes.
    return AuthService(UserRepository(db), PasswordResetRepository(db), email_service=EmailService())


@router.post("/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
async def register(
    request: RegisterRequest,
    http_request: Request,
    service: AuthService = Depends(_get_auth_service),
):
    # AuthService.register is atomic post-code-review: it persists the user
    # AND the `user_register` audit row in a single transaction (D-12). The
    # router no longer issues a second commit — that pattern previously
    # left orphan users in `users` whenever the audit write failed.
    try:
        user = await service.register(
            request.email,
            request.password,
            request.display_name,
            ip=http_request.client.host if http_request.client else None,
        )
    except ValueError as e:
        if str(e) == "DUPLICATE_EMAIL":
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Este email ya está registrado")
        raise
    return user


@router.post("/login", response_model=LoginResponse)
async def login(
    body: LoginRequest,
    request: Request,
    service: AuthService = Depends(_get_auth_service),
    db: AsyncSession = Depends(get_db),
):
    ip = request.client.host if request.client else None
    # R-4: 10 fallos por cuenta cada 15 minutos (`app/core/limites.py`). Se
    # comprueba ANTES de mirar la contraseña: con la cuenta frenada no se
    # prueba ninguna más. La clave es el correo ya normalizado, exista la
    # cuenta o no, así que la respuesta no dice qué correos están registrados.
    if (segundos := FALLOS_DE_INICIO.espera(body.email)) is not None:
        raise demasiados(
            f"Demasiados intentos fallidos con este correo. Espera {cuanto(segundos)} "
            "o usa «¿Olvidaste tu contraseña?».",
            segundos,
        )
    # El intento se anota ANTES de esperar al servicio, sin un `await` de por
    # medio: si se anotara al volver el fallo, cien peticiones en paralelo
    # pasarían todas la comprobación con el contador aún a cero. Entrar bien
    # lo borra más abajo.
    FALLOS_DE_INICIO.anotar(body.email)
    try:
        response = await service.login(body.email, body.password, body.remember_me)
    except CredencialesInvalidas as e:
        # Evolucion 007: audit failed credential attempts so the admin
        # panel surfaces brute-force patterns. actor_id is None (no
        # trusted identity); actor_role='system' indicates the event was
        # not driven by an authenticated user. NEVER include password
        # or hash in details (D-03).
        #
        # R-1 (2026-09-22): el correo, ya enmascarado; en claro llegaba
        # íntegro al administrador por la bitácora. Y la cuenta a la que se
        # intentó entrar, si existe, como destino: al borrar esa cuenta,
        # `anonimizar_bitacora` encuentra esta fila por ahí, porque ya no
        # puede buscarla por el correo en claro. La cuenta la dice el
        # propio servicio (`CredencialesInvalidas`), que ya la tenía.
        #
        # Un intento hecho ANTES de registrarse no tiene cuenta que anotar,
        # y si esa cuenta se borra después, la IP de ese intento se queda.
        # Es el precio de no guardar el correo en claro; está documentado
        # en `docs/DATA_RETENTION_POLICY.md` §3.1.
        await audit_log_action(
            db,
            actor_id=None,
            actor_role="system",
            action="user_login_failed",
            target_type="user",
            target_id=e.cuenta_id,
            details={"email_masked": mask_email(body.email)},
            ip=ip,
        )
        await db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Credenciales inválidas")
    except ValueError as e:
        msg = str(e)
        if msg.startswith("DISABLED:"):
            reason = msg.split(":", 1)[1]
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"Cuenta deshabilitada: {reason}")
        raise

    # D-09 + Evolucion 007: audit successful logins.
    # `login` (admin role) is preserved verbatim for admin sessions to keep
    # the legacy admin panel filter `action=login` working; every other role
    # uses the explicit `user_login` action, and `actor_role` carries who it
    # actually was so the /admin/logs panel can scope by role.
    #
    # Migration 014: the clinical reviewer used to fall through to the
    # student branch and sign its session `actor_role='student'` — in the
    # very ledger that exists to watch whoever looks up student identities.
    # It is staff, so it signs as `clinical_reviewer`. It stays on
    # `user_login` rather than `login` on purpose: `action=login` means
    # "administrator session" to the legacy filter, and mixing reviewer
    # sessions into it would silently widen what that filter answers. The
    # role, not the action, is the discriminator of the current scheme.
    await audit_log_action(
        db,
        actor_id=response.user.id,
        actor_role=response.user.role,
        action="login" if response.user.role == "admin" else "user_login",
        target_type="user",
        target_id=response.user.id,
        details={"role": response.user.role, "remember_me": body.remember_me},
        ip=ip,
    )
    await db.commit()
    # Quien entra con su contraseña deja de arrastrar los fallos de antes.
    FALLOS_DE_INICIO.olvidar(body.email)

    return response


@router.post("/forgot-password", response_model=ForgotPasswordResponse)
async def forgot_password(
    request: ForgotPasswordRequest,
    http_request: Request,
    service: AuthService = Depends(_get_auth_service),
    db: AsyncSession = Depends(get_db),
):
    # Service returns (response, user_id_or_None). The response is identical
    # whether or not the email exists (anti-enumeration, D-03); the user_id
    # is used here only to attribute the audit log to the right actor when
    # we have one. No log is written when the email is unknown so we don't
    # store noise for typos/probes.
    #
    # R-4: 5 por cuenta cada hora (`app/core/limites.py`); cada una envía un
    # correo real. Cuenta igual exista la cuenta o no: el 429 no revela nada.
    if (segundos := RECUPERACIONES.espera(request.email)) is not None:
        raise demasiados(
            f"Ya pediste varios enlaces para este correo. Espera {cuanto(segundos)} antes de pedir "
            "otro; revisa también la carpeta de spam.",
            segundos,
        )
    RECUPERACIONES.anotar(request.email)
    response, real_user_id = await service.forgot_password(request.email)
    ip = http_request.client.host if http_request.client else None
    if real_user_id is not None:
        # KNOWN GAP (mig 014): `actor_role` is hardcoded because the service
        # returns only the id — deliberately, "without an extra lookup". A
        # student account promoted to `clinical_reviewer` therefore files its
        # password-reset rows as a student. Fixing it honestly means having
        # `AuthService.forgot_password` / `reset_password` return the role
        # alongside the id (auth_service.py), not a second SELECT here.
        await audit_log_action(
            db,
            actor_id=real_user_id,
            actor_role="student",
            action="password_reset_requested",
            target_type="user",
            target_id=real_user_id,
            # Enmascarado (R-1, 2026-09-22): el actor ya identifica la cuenta.
            details={"email_masked": mask_email(request.email)},
            ip=ip,
        )
        await db.commit()
    return response


@router.get("/reset-password/{token}", response_model=TokenValidationResponse)
async def validate_reset_token(token: str, service: AuthService = Depends(_get_auth_service)):
    return await service.validate_reset_token(token)


@router.post("/reset-password")
async def reset_password(
    request: ResetPasswordRequest,
    http_request: Request,
    service: AuthService = Depends(_get_auth_service),
    db: AsyncSession = Depends(get_db),
):
    try:
        user_id, correo = await service.reset_password(request)
    except ValueError as e:
        msg = str(e)
        if msg == "INVALID_TOKEN":
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Token inválido")
        if msg == "EXPIRED_TOKEN":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Este enlace ha expirado. Solicita uno nuevo.",
            )
        raise

    # Same `actor_role` gap as /forgot-password above — see the note there.
    await audit_log_action(
        db,
        actor_id=user_id,
        actor_role="student",
        action="password_reset_completed",
        target_type="user",
        target_id=user_id,
        ip=http_request.client.host if http_request.client else None,
    )
    await db.commit()
    # R-4: el aviso de «demasiados intentos» manda a recuperar la contraseña;
    # recuperarla tiene que desbloquear la cuenta.
    if correo:
        FALLOS_DE_INICIO.olvidar(normalizar_correo(correo))
    return {"message": "Contraseña actualizada exitosamente"}


@router.put("/change-password", response_model=ChangePasswordResponse)
async def change_password(
    request: ChangePasswordRequest,
    http_request: Request,
    current_session: CurrentSession = Depends(get_current_session),
    db: AsyncSession = Depends(get_db),
):
    # `get_current_session` y no `get_current_user`: el token nuevo vence
    # cuando vencía el de la petición (D4 de `sesion-y-cabeceras`).
    current_user = current_session.user
    service = AccountService(UserRepository(db), db)
    # R-4: la contraseña actual se adivina aquí igual que en el inicio de
    # sesión (un rechazo por cada intento), así que comparte su límite. Mismo
    # patrón: comprobar, anotar sin `await` de por medio, borrar si acierta.
    clave = normalizar_correo(current_user.email)
    if (segundos := FALLOS_DE_INICIO.espera(clave)) is not None:
        raise demasiados(
            f"Demasiados intentos con tu contraseña actual. Espera {cuanto(segundos)} o pulsa «¿No la recuerdas?».",
            segundos,
        )
    FALLOS_DE_INICIO.anotar(clave)
    try:
        version = await service.change_password(current_user, request.current_password, request.new_password)
        FALLOS_DE_INICIO.olvidar(clave)
        # Audit trail Ley 1581 art. 25 (registro de operaciones sobre data
        # personal). El servicio NO emite — se hace aquí para mantener D-12
        # atomicidad: el commit del audit va junto al UPDATE del password.
        await audit_log_action(
            db,
            actor_id=current_user.id,
            actor_role=current_user.role,
            action="password_changed",
            target_type="user",
            target_id=current_user.id,
            ip=http_request.client.host if http_request.client else None,
        )
        await db.commit()
        # El cambio cerró todas las sesiones de la cuenta, también la del token
        # de esta petición (SEG-07). Este dispositivo sigue dentro con uno
        # nuevo: la versión de sesión nueva y el vencimiento del anterior.
        token = AuthService.create_jwt(
            current_user.id, current_user.role, version=version, expires=current_session.expires_at
        )
        return ChangePasswordResponse(access_token=token)
    except ValueError as e:
        msg = str(e)
        if msg != "WRONG_PASSWORD":
            # Conocía la contraseña actual (p. ej. SAME_PASSWORD): no es un fallo.
            FALLOS_DE_INICIO.olvidar(clave)
        if msg == "WRONG_PASSWORD":
            # 403 y no 401. Quien llega aquí tiene una sesión válida: lo que
            # falla es un dato de la petición. Hasta el 2026-10-13 respondía
            # 401, y el cliente trata el 401 de cualquier ruta con sesión como
            # sesión caducada: borraba el token y sacaba a la persona de la
            # aplicación por escribir mal su contraseña. Es la decisión D6 de
            # `openspec/changes/sesion-y-cabeceras`, adelantada.
            # `tests/test_contrasena_del_personal.py` fija que, fuera del
            # inicio de sesión, solo el middleware responde 401.
            #
            # El texto va con tilde porque lo lee una persona: un cliente
            # anterior a este cambio, servido desde la caché del navegador,
            # no conoce el 403 y pinta este `detail` tal cual.
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Contraseña actual incorrecta",
            )
        if msg == "SAME_PASSWORD":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="La nueva contraseña debe ser diferente a la actual",
            )
        raise
