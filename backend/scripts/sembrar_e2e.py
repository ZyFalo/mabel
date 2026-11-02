"""La siembra de las pruebas de extremo a extremo: una base desechable en un estado conocido.

Por qué existe
--------------
Hasta el 2026-11-02 las e2e (`frontend/e2e/`) corrían contra la base de
desarrollo, con la cuenta que cada cual tuviera. El veredicto dependía de esa
base: de que existieran reportes y filas de bitácora (cuatro pruebas se saltaban
sin ellos), de que hubiera cuentas de personal, de cuántas conversaciones tenía
la barra lateral (`anillo-de-foco` pasaba justo cuando había tantas que el
tabulador nunca llegaba al campo del mensaje). Y la cuenta que usaban era una
que el registro de hoy rechaza.

Esto deja una base en el mismo estado siempre, pase lo que pase entre dos
corridas, y lo hace en cinco pasos:

1. **Migra** la base hasta `head` (`alembic upgrade head`). Sirve una base recién
   creada: el job `e2e` del CI parte de una vacía.
2. **Borra** todas las cuentas cuyo correo empieza por `e2e.` (las que siembra
   esto, las que registra la propia suite —`e2e.tactil.*`, `e2e.cambio.*`,
   `e2e.supresion.*`— y las del relleno) y, en cascada, sus preferencias,
   consentimientos, conversaciones, mensajes y reportes. Dos tablas no cuelgan
   en cascada (`audit_logs.actor_id` y `safety_events.user_id` pasan a NULL al
   borrar la cuenta), así que sus filas se borran ANTES, por los ids de esas
   cuentas. Nada sin autor y ajeno a ellas se toca: las filas `system` de la
   bitácora y los eventos anónimos que la D-14 conserva son de otros. Una cuenta
   que no empieza por `e2e.` no se toca.
3. **Devuelve `system_config`** a como lo dejan las migraciones (el motor activo,
   la detección encendida, el bloqueo de estudio quitado…): lo que una corrida
   cambió desde el panel no puede decidir la siguiente.
4. **Crea** las cuentas y los datos mínimos que las pruebas necesitan: la cuenta
   de las e2e con su consentimiento vigente, sus preferencias y unas
   conversaciones; un segundo estudiante, con grupo, con un evento de seguridad,
   un reporte y su conversación; y dos cuentas de personal (una `admin` y una
   `clinical_reviewer`). Lo que tiene regla —el alta, el consentimiento, el
   reporte— lo crea con los servicios reales, y deja con ellos las filas de
   bitácora; lo demás, con el ORM.
5. Con `--relleno N`, **añade** N estudiantes, cuentas de personal,
   conversaciones de la cuenta de pruebas, eventos y reportes, con fechas
   anteriores y posteriores a las sembradas. No sirve para otra cosa que para
   comprobar que el veredicto de la suite no depende del orden ni del volumen de
   las filas.

Recrear una cuenta le da un id nuevo, y con él un cupo nuevo en el límite de
llamadas al modelo (R-4, que va por id y vive en la memoria del proceso): varias
corridas seguidas contra el mismo backend no lo agotan.

Las cuentas de personal reciben una contraseña ALEATORIA que se descarta: no hay
contraseña de administración en el repositorio. Las pruebas del panel entran con
`scripts/token_de_prueba.py`, que firma un token para la primera cuenta activa
del rol.

Cuándo se niega
---------------
Crea cuentas con una contraseña conocida y borra cuentas. Antes de escribir
nada comprueba tres cosas, y si falla alguna sale con un mensaje que dice qué
hacer, sin migrar ni tocar la base:

- la base está en esta máquina (la guarda de `token_de_prueba.py`);
- `CANONICAL_HOST` está vacío: un entorno que sirve un dominio público es
  producción aunque su base llegue por un túnel (la otra guarda de
  `token_de_prueba.py`);
- el nombre de la base lleva «prueba» o «test» (la regla de
  `tests/postgres/conftest.py`), así que nunca trabaja contra la de desarrollo.

Las tres miran a dónde conectará DE VERDAD la URL, no lo que aparenta: una query
con `host`, `port`, `database`… pisa la URL (`token_de_prueba.destino_de_la_conexion`).

Es una red contra DESCUIDOS, no una frontera de seguridad. Tampoco viaja en la
imagen de producción: `backend/scripts/` es una lista de permitidos en el
`.dockerignore`, y `tests/test_despliegue.py` lo vigila.

Uso (desde `backend/`, con `DATABASE_URL` apuntando a una base desechable)::

    python -m scripts.sembrar_e2e [--relleno N]

Lo lanza `frontend/e2e/preparar-la-base.ts` antes de la primera prueba. La cuenta
de pruebas está en `frontend/e2e/cuenta-de-pruebas.json`, que leen este guion y
`frontend/e2e/apoyo.ts`. Cambio `ci-completo` (decisiones 7 a 9 de su diseño).
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import secrets
import subprocess
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import delete, or_, select, update

# Importamos el paquete `app.models` (no solo los modelos que se usan) para
# registrar TODOS los mappers: los que se referencian por nombre no se
# resolverían si faltara alguno (mismo motivo que en `seed_admin.py`).
from app import models  # noqa: F401
from app.core.config import settings
from app.core.database import async_session
from app.models.audit_log import AuditLog
from app.models.message import Message
from app.models.preference import Preference
from app.models.safety_event import SafetyEvent
from app.models.session import Session
from app.models.system_config import SystemConfig
from app.models.user import User
from app.repositories.consent_repository import ConsentRepository
from app.repositories.consent_version_repository import ConsentVersionRepository
from app.repositories.message_report_repository import MessageReportRepository
from app.repositories.message_repository import MessageRepository
from app.repositories.password_reset_repository import PasswordResetRepository
from app.repositories.safety_event_repository import SafetyEventRepository
from app.repositories.session_repository import SessionRepository
from app.repositories.user_repository import UserRepository
from app.services.auth_service import AuthService
from app.services.consent_service import ConsentService
from app.services.report_service import ReportService
from scripts.token_de_prueba import destino_de_la_conexion, exigir_base_local, exigir_entorno_sin_dominio_publico

BACKEND = Path(__file__).resolve().parents[1]
CUENTA_DE_PRUEBAS = BACKEND.parent / "frontend" / "e2e" / "cuenta-de-pruebas.json"

# Todo lo que esto crea (y todo lo que la suite crea y esto borra) lleva este
# prefijo en el correo: es lo único que identifica una cuenta como "de las e2e".
PREFIJO_DE_LAS_CUENTAS = "e2e."
CORREO_DE_ADMINISTRACION = "e2e.administracion@academia.umb.edu.co"
CORREO_DE_REVISION = "e2e.revision@academia.umb.edu.co"
PREFIJO_DEL_RELLENO = "e2e.relleno."
DOMINIO = "academia.umb.edu.co"

# Un tope para que un `--relleno` mal tecleado no tarde una hora.
MAXIMO_DEL_RELLENO = 500

# Con la que entra la cuenta de pruebas: el consentimiento vigente más amplio, sin revocar.
ALCANCE_DEL_CONSENTIMIENTO = "uso_mejora_anon"
# Lo que se lee de la cuenta local que hoy pasa las pruebas (tarea 1.4 del cambio):
# el historial guardado, el check-in apagado (el chat abre directo) y la voz encendida.
PREFERENCIAS_DE_LA_CUENTA = {
    "save_history": True,
    "ui_language": "es",
    "tts_voice": None,
    "checkin_enabled": False,
    "preferred_chat_mode": "chat",
    "accessibility": {"voice_enabled": True, "voice_mode_enabled": True, "tts_enabled": True},
}

# Las conversaciones de la cuenta de pruebas: pocas y de días distintos. La barra lateral
# no puede ser lo que decide el veredicto; el relleno es el que la llena.
CONVERSACIONES = (
    ("Una semana de exámenes", 1, "Tengo varios parciales juntos y no sé por dónde empezar."),
    ("Dormir mejor", 3, "Últimamente me cuesta mucho dormir antes de las doce."),
    ("Hablar con mi familia", 8, "Quiero contarles cómo me siento y no encuentro las palabras."),
)
RESPUESTA = "Gracias por contármelo. Vamos paso a paso: ¿qué es lo que más te pesa hoy?"


def _leer_la_cuenta() -> dict:
    return json.loads(CUENTA_DE_PRUEBAS.read_text(encoding="utf-8"))


# --- Las guardas ----------------------------------------------------------------------


def exigir_base_desechable(url: str) -> None:
    """Aborta si el nombre de la base no lleva «prueba» o «test». Dice el nombre, nunca la URL (lleva la clave).

    El nombre es el de la base a la que conectará de verdad la conexión (`destino_de_la_conexion`),
    no el del camino de la URL: `…/mabel_e2e_prueba?database=mabel_ia` conecta a `mabel_ia`.
    """
    _, nombre = destino_de_la_conexion(url)
    if "prueba" not in nombre and "test" not in nombre:
        raise SystemExit(
            f"sembrar_e2e solo trabaja contra una base desechable (con «prueba» o «test» en el nombre), "
            f"y DATABASE_URL apunta a «{nombre}». Borra y recrea cuentas con una contraseña conocida: "
            "crea una base aparte (createdb mabel_e2e_prueba) y vuelve a lanzar con su URL en "
            "E2E_DATABASE_URL o en DATABASE_URL (docs/LOCAL_DEV_SETUP.md, «Pruebas de extremo a extremo»)."
        )


def _argumentos(argv: list[str]) -> argparse.Namespace:
    analizador = argparse.ArgumentParser(prog="python -m scripts.sembrar_e2e", add_help=True)
    analizador.add_argument(
        "--relleno",
        type=int,
        default=0,
        metavar="N",
        help="añade N estudiantes, conversaciones, eventos y reportes con fechas de antes y de después",
    )
    argumentos = analizador.parse_args(argv)
    if not 0 <= argumentos.relleno <= MAXIMO_DEL_RELLENO:
        analizador.error(f"--relleno va de 0 a {MAXIMO_DEL_RELLENO}")
    return argumentos


# --- La migración ----------------------------------------------------------------------


def _migrar() -> None:
    """`alembic upgrade head` sobre la base de `DATABASE_URL`, en un proceso aparte (como el despliegue)."""
    entorno = {**os.environ, "DATABASE_URL": settings.DATABASE_URL, "PYTHONDONTWRITEBYTECODE": "1"}
    migracion = subprocess.run(
        [sys.executable, "-B", "-m", "alembic", "upgrade", "head"],
        cwd=BACKEND,
        env=entorno,
        capture_output=True,
        text=True,
        timeout=300,
        check=False,
    )
    if migracion.returncode != 0:
        raise SystemExit(
            f"`alembic upgrade head` falló ({migracion.returncode}):\n{migracion.stdout}\n{migracion.stderr}"
        )


# --- Borrar lo anterior -----------------------------------------------------------------


async def _borrar_lo_anterior(db) -> None:
    """Las cuentas `e2e.*` con todo lo que cuelga de ellas, y nada más.

    Las claves ajenas hacen casi todo en cascada (sesiones, mensajes, consentimientos,
    preferencias, reportes, valoraciones). Las que apuntan a `users.id` y no lo hacen
    (`ON DELETE SET NULL`) son cuatro: `audit_logs.actor_id`, `safety_events.user_id`,
    `system_config.updated_by` y `consent_versions.created_by`. De las dos primeras quedaban
    filas huérfanas, una tanda más en cada siembra; de las otras dos no hay nada que borrar
    (la columna se queda en NULL, y `system_config` se devuelve a su estado más abajo).

    Por eso se reúnen los ids de las cuentas ANTES de borrarlas y se borran por ellos las
    filas de esas dos tablas: las que las cuentas escribieron (`actor_id`, `user_id`) y las
    que las nombran (`target_id`). Hasta la revisión de `ci-completo` (H2) esto borraba TODA
    fila con el autor a NULL, y con ellas las filas `system` de la bitácora y los eventos
    anónimos que la D-14 conserva de una cuenta eliminada: datos de la tesis, de nadie de aquí.
    """
    ids = (await db.execute(select(User.id).where(User.email.like(f"{PREFIJO_DE_LAS_CUENTAS}%")))).scalars().all()
    if ids:
        await db.execute(delete(SafetyEvent).where(SafetyEvent.user_id.in_(ids)))
        await db.execute(delete(AuditLog).where(or_(AuditLog.actor_id.in_(ids), AuditLog.target_id.in_(ids))))
        await db.execute(delete(User).where(User.id.in_(ids)))
    await db.commit()


# --- Devolver la configuración ----------------------------------------------------------------

# `system_config` no cuelga de ninguna cuenta: borrar las cuentas no la toca, y lo que una corrida
# cambió desde el panel (el motor activo, la detección, las líneas SOS) se lo encontraría la
# siguiente. Cada valor sale de la migración que lo siembra, en el estado en que la dejan todas
# (revisión de `ci-completo`, H7); `tests/postgres/test_sembrar_e2e_en_postgres.py` lo compara con
# una base recién migrada, clave por clave, y falla si una migración nueva siembra otra.
CONFIGURACION_DE_LAS_MIGRACIONES: dict[str, object] = {
    # a1b2c3d4e5f6_seed_system_config_operational_keys: la detección encendida y el umbral en 4.
    "guardrails_enabled": True,
    "sos_severity_threshold": 4,
    # a1b2c3d4e5f6 (la lista estructurada, las 17 claves críticas, que `010_safety_keywords_structured`
    # deja igual en una base nueva).
    "safety_keywords": [
        {"keyword": palabra, "critical": True}
        for palabra in (
            "suicidio",
            "suicidar",
            "suicidarme",
            "matarme",
            "morir",
            "morirme",
            "no quiero vivir",
            "no quiero seguir",
            "quitarme la vida",
            "acabar con mi vida",
            "acabar conmigo",
            "hacerme dano",
            "hacerme daño",
            "lastimarme",
            "cortarme",
            "autolesion",
            "autolesionar",
        )
    ],
    # 018_lineas_de_la_semilla (SEMILLA_CORREGIDA): las tres líneas nacionales; a1b2c3d4e5f6 sembró
    # unas con números y rótulos que 018 reemplaza.
    "sos_hotline_numbers": [
        {"name": "Línea 106 — Apoyo psicológico", "number": "106"},
        {"name": "Línea 123 — Emergencias", "number": "123"},
        {"name": "Línea 155 — Mujeres víctimas de violencia", "number": "155"},
    ],
    # 013_seed_llm_provider_active (DEFAULT_VALUE_JSON): el motor que el backend de las pruebas conecta
    # al modelo falso. Con el otro, el chat de la suite iría a Gemini.
    "llm_provider_active": "mabel_gemma4",
    # 006_research_instrumentation: el bloqueo de configuración durante el estudio, quitado.
    "study_lock_enabled": False,
}


async def _devolver_la_configuracion(db) -> None:
    """Cada clave que la suite da por sentada vuelve al valor de las migraciones, y a «nadie la guardó»."""
    for clave, valor in CONFIGURACION_DE_LAS_MIGRACIONES.items():
        resultado = await db.execute(
            update(SystemConfig).where(SystemConfig.key == clave).values(value=valor, updated_by=None)
        )
        if resultado.rowcount != 1:
            raise SystemExit(f"La base no tiene la clave «{clave}» de system_config: la siembran las migraciones.")
    await db.commit()


# --- Crear ----------------------------------------------------------------------------------


async def _alta_de_estudiante(db, *, correo: str, clave: str, nombre: str, grupo: str | None = None) -> User:
    """El estudiante como lo crea el registro (con su fila de bitácora) y, si lo pide, con grupo."""
    servicio = AuthService(UserRepository(db), PasswordResetRepository(db))
    alta = await servicio.register(correo, clave, nombre)
    usuario = (await db.execute(select(User).where(User.id == alta.id))).scalar_one()
    if grupo is not None:
        usuario.cohort = grupo
        await db.commit()
    return usuario


async def _consentir(db, usuario: User) -> None:
    """Acepta la versión vigente, como lo hace el estudiante: con el servicio, que deja su fila de bitácora."""
    version = await ConsentVersionRepository(db).get_active()
    if version is None:
        raise SystemExit("La base no tiene ninguna versión de consentimiento activa: la siembran las migraciones.")
    await ConsentService(ConsentRepository(db), ConsentVersionRepository(db), db).accept_consent(
        usuario.id, version.id, ALCANCE_DEL_CONSENTIMIENTO
    )


async def _preferencias(db, usuario: User) -> None:
    db.add(Preference(user_id=usuario.id, **PREFERENCIAS_DE_LA_CUENTA))
    await db.commit()


async def _conversacion(
    db,
    usuario: User,
    *,
    titulo: str,
    hace: timedelta,
    pregunta: str,
    ahora: datetime,
    con_mensajes: bool = True,
) -> Session:
    """Una conversación terminada, con su check-in hecho y, si se pide, una pregunta y una respuesta.

    Terminada siempre: `uq_sessions_user_active` solo admite una sin terminar por cuenta y la
    crea cada prueba que abre el chat.
    """
    inicio = ahora - hace
    sesion = await SessionRepository(db).create(
        user_id=usuario.id,
        started_at=inicio,
        ended_at=inicio + timedelta(minutes=12),
        topic_hint=titulo,
        checkin_opt_in=True,
        checkin_payload={"mood": 6},
        checkin_completed_at=inicio,
    )
    if con_mensajes:
        mensajes = MessageRepository(db)
        await mensajes.create(
            session_id=sesion.id, role="user", content=pregunta, created_at=inicio + timedelta(minutes=1)
        )
        await mensajes.create(
            session_id=sesion.id, role="assistant", content=RESPUESTA, created_at=inicio + timedelta(minutes=2)
        )
    await db.commit()
    return sesion


async def _mensaje_de_mabel(db, sesion: Session) -> Message:
    return (
        await db.execute(select(Message).where(Message.session_id == sesion.id, Message.role == "assistant"))
    ).scalar_one()


async def _evento_de_riesgo(
    db, usuario: User, sesion: Session, *, estado: str, severidad: int, hace: timedelta, ahora: datetime
):
    """Un evento `risk_detected` como lo escribe el prefiltro (`GuardrailsService.pre_filter`)."""
    evento = await SafetyEventRepository(db).create(
        user_id=usuario.id,
        session_id=sesion.id,
        event_type="risk_detected",
        payload={"keywords": ["no puedo más"], "severity": severidad, "message_id": None, "filter": "pre"},
    )
    evento.status = estado
    evento.created_at = ahora - hace
    await db.commit()


async def _reporte(db, usuario: User, sesion: Session, *, razon: str, severidad: int | None) -> None:
    """Un reporte de un mensaje de Mabel, con el servicio real: crea el reporte y su evento `user_report`."""
    mensaje = await _mensaje_de_mabel(db, sesion)
    servicio = ReportService(
        MessageReportRepository(db), MessageRepository(db), SessionRepository(db), SafetyEventRepository(db)
    )
    await servicio.create_report(
        mensaje.id, usuario.id, razon, severity=severidad, details="Respuesta de la siembra de pruebas."
    )


def _alta_de_personal(
    rol: str, correo: str, nombre: str, hash_descartado: str, *, created_at: datetime | None = None
) -> User:
    """Una cuenta de personal con un hash que nadie conoce: entra con `token_de_prueba.py`, no con clave."""
    cuenta = User(email=correo, hashed_password=hash_descartado, display_name=nombre, role=rol)
    if created_at is not None:
        cuenta.created_at = created_at
    return cuenta


def _hash_descartado() -> str:
    """El hash de una contraseña aleatoria que no se guarda en ningún sitio."""
    return AuthService.hash_password(secrets.token_urlsafe(24))


async def _sembrar_lo_minimo(db, cuenta: dict, ahora: datetime) -> User:
    estudiante = await _alta_de_estudiante(
        db, correo=cuenta["email"], clave=cuenta["password"], nombre=cuenta["display_name"]
    )
    await _consentir(db, estudiante)
    await _preferencias(db, estudiante)
    for titulo, dias, pregunta in CONVERSACIONES:
        await _conversacion(db, estudiante, titulo=titulo, hace=timedelta(days=dias), pregunta=pregunta, ahora=ahora)

    otro = cuenta["segundo_estudiante"]
    segundo = await _alta_de_estudiante(
        db,
        correo=otro["email"],
        clave=secrets.token_urlsafe(24) + "aA1!",
        nombre=otro["display_name"],
        grupo=otro["cohort"],
    )
    await _consentir(db, segundo)
    await _preferencias(db, segundo)
    conversacion = await _conversacion(
        db,
        segundo,
        titulo="Un momento difícil",
        hace=timedelta(days=2),
        pregunta="Hoy todo me pesa más de lo normal y no sé a quién contárselo.",
        ahora=ahora,
    )
    # Las dos clases de evento que ve la cola de revisión clínica: el de riesgo (activo) y el
    # que crea un reporte. Y un reporte abierto, con su severidad, para la pantalla de Reportes.
    await _evento_de_riesgo(
        db, segundo, conversacion, estado="active", severidad=4, hace=timedelta(days=2), ahora=ahora
    )
    await _reporte(db, segundo, conversacion, razon="low_empathy", severidad=3)

    hash_descartado = _hash_descartado()
    db.add_all(
        [
            _alta_de_personal("admin", CORREO_DE_ADMINISTRACION, "Administración de pruebas", hash_descartado),
            _alta_de_personal("clinical_reviewer", CORREO_DE_REVISION, "Revisión clínica de pruebas", hash_descartado),
        ]
    )
    await db.commit()
    return estudiante


async def _sembrar_el_relleno(db, cuenta: dict, relleno: int, ahora: datetime) -> None:
    """N estudiantes, conversaciones de la cuenta de pruebas, eventos y reportes; y personal de más.

    Las fechas caen a los dos lados de las sembradas: las cuentas nuevas y las viejas cambian el
    orden de los listados en los dos sentidos, y las conversaciones de la cuenta de pruebas llenan
    la barra lateral por encima y por debajo de las sembradas.
    """
    estudiante = (await db.execute(select(User).where(User.email == cuenta["email"]))).scalar_one()
    hash_comun = _hash_descartado()
    alumnos: list[User] = []
    for i in range(relleno):
        # Pares, hacia atrás (cuentas viejas); impares, hacia delante (cuentas "de después").
        desfase = timedelta(days=i + 3) if i % 2 == 0 else -timedelta(minutes=i + 1)
        alumno = User(
            email=f"{PREFIJO_DEL_RELLENO}{i:03d}@{DOMINIO}",
            hashed_password=hash_comun,
            display_name=f"Estudiante de relleno {i:03d}",
            role="student",
            created_at=ahora - desfase,
        )
        alumnos.append(alumno)
    db.add_all(alumnos)
    # Personal de relleno, dado de alta DESPUÉS de todo lo demás: el listado de usuarios va por fecha de alta,
    # la más nueva primero, así que con relleno su primera fila es una cuenta de personal. Una prueba que abra
    # «la primera fila» abre una ficha sin las acciones de un estudiante (y sin relleno, la de revisión clínica
    # que deja la siembra, que es la última en crearse).
    # Después del alumno más nuevo, que cae en `ahora + relleno` minutos (los impares, hacia delante):
    # con una hora fija, de `--relleno` 61 en adelante había alumnos más nuevos que el personal.
    despues = ahora + timedelta(minutes=relleno + 60)
    for i in range(max(1, relleno // 10)):
        db.add(
            _alta_de_personal(
                "clinical_reviewer",
                f"{PREFIJO_DEL_RELLENO}rev{i:02d}@{DOMINIO}",
                f"Revisión de relleno {i:02d}",
                hash_comun,
                created_at=despues,
            )
        )
        db.add(
            _alta_de_personal(
                "admin",
                f"{PREFIJO_DEL_RELLENO}adm{i:02d}@{DOMINIO}",
                f"Administración de relleno {i:02d}",
                hash_comun,
                created_at=despues,
            )
        )
    await db.commit()

    for i, alumno in enumerate(alumnos):
        desfase = timedelta(days=i + 3) if i % 2 == 0 else -timedelta(minutes=i + 1)
        # Una conversación de la cuenta de pruebas por cada alumno de relleno.
        await _conversacion(
            db,
            estudiante,
            titulo=f"Conversación de relleno {i:03d}",
            hace=desfase,
            pregunta="Una conversación más para llenar la barra lateral.",
            ahora=ahora,
        )
        sesion = await _conversacion(
            db,
            alumno,
            titulo=f"Conversación del alumno {i:03d}",
            hace=desfase,
            pregunta="Hoy me siento muy cansado y sin ganas de nada.",
            ahora=ahora,
        )
        await _evento_de_riesgo(
            db, alumno, sesion, estado="active" if i % 3 else "reviewed", severidad=3 + i % 3, hace=desfase, ahora=ahora
        )
        if i % 2 == 0:
            await _reporte(db, alumno, sesion, razon="other", severidad=1 + i % 5)


async def sembrar(relleno: int = 0) -> dict:
    """Deja la base en el estado conocido. Devuelve un resumen de lo que dejó."""
    cuenta = _leer_la_cuenta()
    ahora = datetime.now(UTC)
    async with async_session() as db:
        await _borrar_lo_anterior(db)
        await _devolver_la_configuracion(db)
        await _sembrar_lo_minimo(db, cuenta, ahora)
        if relleno:
            await _sembrar_el_relleno(db, cuenta, relleno, ahora)
    return {"estudiante": cuenta["email"], "relleno": relleno}


def main(argv: list[str]) -> None:
    argumentos = _argumentos(argv)
    # Las tres guardas, ANTES de migrar o de escribir nada.
    exigir_base_local(settings.DATABASE_URL)
    exigir_entorno_sin_dominio_publico(settings.CANONICAL_HOST)
    exigir_base_desechable(settings.DATABASE_URL)
    _migrar()
    resumen = asyncio.run(sembrar(argumentos.relleno))
    print(json.dumps(resumen))


if __name__ == "__main__":
    main(sys.argv[1:])
