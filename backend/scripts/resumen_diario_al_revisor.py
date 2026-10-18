"""Resumen diario a la persona de revisión clínica: cuántos eventos de seguridad hay sin revisar.

Para qué existe
---------------
La bandeja de eventos (`/admin/safety-events`) cuenta los pendientes en el
menú lateral, pero ese contador solo se ve con la sesión abierta: si la persona
de revisión clínica no entra, el evento espera sin que nadie se lo diga. Este
guion es el aviso (cambio `resumen-diario-al-revisor`, B3 del plan de cierre,
§2 filas 11 y 44 del PO).

Qué hace (y qué NO hace)
------------------------
- HACE: cuenta los eventos `safety_events.status = 'active'` —la regla del
  contador del menú, `SafetyEventRepository.count_sin_revisar`— y, si hay al
  menos uno, manda un correo a cada cuenta `clinical_reviewer` activa (sin
  `disabled_at` ni `deleted_at`, de cualquier dominio de correo). Con cero no
  manda nada.
- NO HACE: llevar nada del estudiante ni del evento en el correo (ni nombres,
  ni correos, ni textos, ni gravedad, ni día u hora, ni identificadores: solo
  el recuento y un enlace a la bandeja); mandarlo a administradores ni a
  estudiantes; escribir en ninguna tabla, tampoco en `audit_logs` (el rastro es
  su línea de registro); correr migraciones (el web es quien migra).

Cuándo sale
-----------
- Servicio cron propio de Railway, `railway.resumen-diario.toml`: 12:00 UTC =
  07:00 de Bogotá (Colombia no tiene horario de verano). `HORA_DE_ENVIO` y el
  `.toml` se cambian juntos; una prueba lo exige.
- Railway ejecuta el `startCommand` de un cron también en cada despliegue
  (`docs/DEPLOY_RUNBOOK.md` §5.3), y cada push a `master` redespliega los
  servicios. Por eso el guion solo envía de las 07:00 a las 08:59 de Bogotá —dos
  horas, para que un retraso de Railway no cueste el correo del día— y marca
  cada correo con una clave de idempotencia de Resend por día, cuenta y
  recuento: una segunda corrida el mismo día con el mismo recuento no lo
  duplica.
- `RESUMEN_DIARIO_FORZAR=1` (o `true`) salta la ventana y no usa clave. Es de
  un solo uso, para comprobar el primer envío sin esperar a las 7:00; quitarla
  después. Con cero pendientes sigue sin mandar nada.

Cómo se ve si falla
-------------------
Cada corrida escribe UNA línea con el prefijo `[resumen_diario]` en la salida
estándar. Sale con 1 —Railway la enseña como corrida fallida— si algo que debía
salir no salió: un envío fallido, `RESEND_API_KEY` o `CANONICAL_HOST` sin
configurar con pendientes (con `CANONICAL_HOST` vacío el enlace apuntaría a
`localhost`, y no se envía), o un error de base de datos. Sin ninguna cuenta de
revisión clínica no falla: lo registra y sale con 0. Un fallo con una cuenta no
impide las demás. No hay reintento (`restartPolicyType = "NEVER"`): el panel es
la fuente, y el riesgo de que un fallo se confunda con un día sin pendientes
está aceptado por el PO (§3 del plan, fila 44).

Operación
---------
- Variables: `DATABASE_URL`, `RESEND_API_KEY` y `CANONICAL_HOST`. Nada más.
- Ejecución manual local (forzada, porque a cualquier hora fuera de la ventana
  no hace nada):
    cd backend && source .venv/bin/activate
    RESUMEN_DIARIO_FORZAR=1 python -m scripts.resumen_diario_al_revisor
  (Forma `-m` por la misma razón que `redact_old_message_ids`.) Sin
  `RESEND_API_KEY` no envía y sale con 1 si hay pendientes.
- Exit codes: 0 correcto (se envió, o no había nada que enviar), 1 algo que
  debía salir no salió.

Diseño
------
- Engine propio, como `redact_old_message_ids`; lee dentro de una sesión y la
  CIERRA antes de mandar los correos, para no tener una conexión del pool
  abierta durante la red.
- Importa `app.models` entero, como `seed_admin`, para que los mapeadores se
  resuelvan; pero lee solo las columnas que necesita (`users.id`, `email`,
  `display_name`) y no la fila del modelo, de modo que no depende de columnas
  que una migración todavía no aplicada pudiera no tener.
"""

from __future__ import annotations

import asyncio
import logging
import os
import sys
import uuid
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

# Importamos el paquete `app.models` (no solo User) para forzar el registro de
# TODOS los mappers SQLAlchemy; ver `seed_admin.py`.
from app import models  # noqa: F401
from app.core.config import settings
from app.core.fechas import BOGOTA
from app.models.user import User
from app.repositories.safety_event_repository import SafetyEventRepository
from app.services.email_service import EmailService
from app.services.email_templates import resumen_diario_de_eventos

# Hora de Bogotá a la que sale el correo. NO mover sin cambiar a la vez el
# `cronSchedule` de `railway.resumen-diario.toml` (12:00 UTC = 07:00 de Bogotá):
# `tests/test_resumen_diario_al_revisor.py` falla si no coinciden.
HORA_DE_ENVIO = 7
# Horas desde `HORA_DE_ENVIO` en las que todavía se envía: de 07:00 a 08:59.
HORAS_DE_VENTANA = 2
VARIABLE_FORZAR = "RESUMEN_DIARIO_FORZAR"
PREFIJO = "[resumen_diario]"
RUTA_DE_LA_BANDEJA = "/admin/safety-events"

# Connect timeout corto, como el otro cron: si la BD está en restart, fallar
# rápido y visible en lugar de bloquear el contenedor.
_CONNECT_ARGS = {"timeout": 10, "command_timeout": 30}


def _linea(mensaje: str) -> None:
    """La línea del día: una por corrida, sin correos ni nombres."""
    print(f"{PREFIJO} {mensaje}")


def _error(mensaje: str) -> None:
    print(f"{PREFIJO} ERROR: {mensaje}", file=sys.stderr)


def _forzado() -> bool:
    """¿Se pidió saltar la ventana en esta corrida? Solo un «sí» explícito: `1` o `true`."""
    return os.environ.get(VARIABLE_FORZAR, "").strip().lower() in {"1", "true"}


def _en_la_ventana(ahora: datetime) -> bool:
    return HORA_DE_ENVIO <= ahora.hour < HORA_DE_ENVIO + HORAS_DE_VENTANA


def _eventos(cuantos: int) -> str:
    return f"{cuantos} evento" if cuantos == 1 else f"{cuantos} eventos"


async def _destinatarios(db) -> list[tuple[uuid.UUID, str, str | None]]:
    """Las cuentas de revisión clínica activas: `(id, correo, nombre)`, por correo.

    Solo ellas: ni administradores, ni estudiantes, ni cuentas deshabilitadas o
    eliminadas. Cualquier dominio de correo (la persona de Bienestar puede no
    tener uno institucional; decisión 36, cambio `alcances-del-admin`).
    """
    resultado = await db.execute(
        select(User.id, User.email, User.display_name)
        .where(
            User.role == "clinical_reviewer",
            User.disabled_at.is_(None),
            User.deleted_at.is_(None),
        )
        .order_by(User.email)
    )
    return [(cuenta, correo, nombre) for cuenta, correo, nombre in resultado.all()]


async def resumen_diario(fabrica, *, ahora: datetime | None = None, servicio=None) -> int:
    """Una corrida del resumen. Devuelve el código de salida (0 o 1).

    `fabrica` abre sesiones (`async_sessionmaker`); `servicio` es el cliente de
    correo (`EmailService`), inyectable para las pruebas; `ahora` es el reloj.
    """
    ahora_en_bogota = (ahora or datetime.now(UTC)).astimezone(BOGOTA)
    dia = ahora_en_bogota.date().isoformat()
    forzado = _forzado()

    if not forzado and not _en_la_ventana(ahora_en_bogota):
        _linea(
            f"{dia} {ahora_en_bogota:%H:%M} en Bogotá: fuera de la ventana de envío "
            f"({HORA_DE_ENVIO:02d}:00 a {HORA_DE_ENVIO + HORAS_DE_VENTANA - 1:02d}:59); no se consulta nada"
        )
        return 0

    marca = " (envío forzado)" if forzado else ""

    try:
        async with fabrica() as db:
            pendientes = await SafetyEventRepository(db).count_sin_revisar()
            destinatarios = await _destinatarios(db) if pendientes else []
    except Exception as exc:  # noqa: BLE001 — un cron devuelve un código de salida limpio
        _error(f"no se pudo leer la base de datos: {exc!r}")
        return 1

    if pendientes == 0:
        _linea(f"{dia}: 0 eventos sin revisar; no se envía nada{marca}")
        return 0

    cuando = f"{dia}: {_eventos(pendientes)} sin revisar"
    if not destinatarios:
        _linea(f"{cuando}; no hay ninguna cuenta de revisión clínica activa; no se envía nada{marca}")
        return 0

    servicio = EmailService() if servicio is None else servicio
    if not servicio.enabled:
        _linea(f"{cuando}; RESEND_API_KEY sin configurar; no se envió nada{marca}")
        return 1
    if not settings.CANONICAL_HOST.strip():
        _linea(f"{cuando}; CANONICAL_HOST sin configurar: el enlace apuntaría a localhost; no se envió nada{marca}")
        return 1

    enlace = f"{settings.public_base_url}{RUTA_DE_LA_BANDEJA}"
    enviados = 0
    for cuenta, correo, nombre in destinatarios:
        try:
            asunto, html, texto = resumen_diario_de_eventos(
                nombre=nombre, pendientes=pendientes, enlace=enlace, hora_de_envio=HORA_DE_ENVIO
            )
            # Una clave por día, cuenta y recuento: una segunda corrida del mismo día
            # (un despliegue dentro de la ventana) no duplica el correo. Forzado, ninguna:
            # no puede gastar la clave del envío de las 7:00.
            clave = None if forzado else f"resumen-diario-{dia}-{cuenta}-{pendientes}"
            enviado = await servicio.send(to=correo, subject=asunto, html=html, text=texto, idempotency_key=clave)
        except Exception as exc:  # noqa: BLE001 — un fallo con una cuenta no impide las demás
            _error(f"no se pudo preparar o mandar el correo a una cuenta: {type(exc).__name__}")
            enviado = None
        enviados += bool(enviado)

    sin_enviar = len(destinatarios) - enviados
    detalle = f" ({sin_enviar} sin enviar)" if sin_enviar else ""
    _linea(f"{cuando}; correo enviado a {enviados} de {len(destinatarios)} cuentas de revisión clínica{detalle}{marca}")
    return 1 if sin_enviar else 0


async def enviar_resumen_diario() -> int:
    try:
        engine = create_async_engine(settings.DATABASE_URL, future=True, connect_args=_CONNECT_ARGS)
    except Exception as exc:  # noqa: BLE001 — DATABASE_URL ausente o ilegible
        _error(f"no se pudo preparar la conexión a la base de datos: {exc!r}")
        return 1
    try:
        return await resumen_diario(async_sessionmaker(engine, expire_on_commit=False))
    finally:
        await engine.dispose()


def main() -> None:
    # Los registros de `EmailService` (con el destinatario enmascarado) a la salida
    # estándar y sin adornos, para que Railway no los tome por errores.
    logging.basicConfig(level=logging.INFO, stream=sys.stdout, format="%(message)s")
    sys.exit(asyncio.run(enviar_resumen_diario()))


if __name__ == "__main__":
    main()
