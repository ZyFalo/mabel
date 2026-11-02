"""El SQL de la limpieza de los datos de prueba, ejecutado de verdad (decisión 5 del PO).

Qué protege. Justo antes del estudio, el PO borra en producción todo lo que es
de prueba con `backend/scripts/limpieza_de_datos_de_prueba.sql`, a mano, en
DBeaver. Es el único SQL del cierre que borra, y sin una copia no tiene vuelta
atrás: si se lleva algo que tenía que quedarse —la cuenta de revisión clínica
con su enlace de alta, la configuración, el consentimiento publicado—, el
estudio empieza roto; si deja algo de prueba, se mezcla con los datos de los
participantes. Esta prueba lo ejecuta contra PostgreSQL, como lo ejecutará el
PO, sobre una base con un poco de todo, y mira lo que deja:

- en ensayo, la excepción «ENSAYO» con las cifras exactas, tabla por tabla, y
  ni una fila cambiada;
- aplicado, exactamente lo que su cabecera dice que borra y que conserva, y su
  propia fila en la bitácora, que la vista del administrador enseña entera; y
  cada fila que se queda, idéntica a como estaba;
- repetido, conserva la fila de la limpieza anterior, y no escribe otra si ya no
  queda nada que borrar;
- cada guarda por separado: quien firma no es de administración, el bloqueo del
  estudio está activo, hay una tabla que el bloque no conoce, desaparece una
  fila que el bloque no borra, o no quedaría ninguna cuenta de administración
  activa. Ninguna deja nada cambiado.

**Sobre el esquema de producción** (tercera revisión de código, 2026-10-18).
Producción es PostgreSQL 18 con el esquema que dejan las migraciones de Alembic.
Hasta ese día esta prueba montaba el suyo con `Base.metadata.create_all`, y lo que
solo declaran las migraciones —las acciones de borrado de las claves ajenas, las
CHECK, los índices parciales, un disparador, las filas que siembran— no se
ejercitaba. Ahora una plantilla se migra una vez por módulo con `alembic upgrade
head`, en un proceso aparte, como el job `postgres` del CI y el despliegue; y cada
prueba trabaja en una base propia, copia de esa plantilla, que crea y borra al
terminar: el bloque vacía las tablas de la base en la que corre, y la base de
pruebas es compartida. Así, además, las cifras son exactas. El escenario empieza
desde lo que sembraron las migraciones (la configuración operativa y el
consentimiento 1.0, archivado como lo archiva publicar el 3.1).

**Lo que se queda no cambia.** La guarda de recuentos del bloque solo ve filas
que desaparecen: un `ON DELETE SET NULL`, o un `UPDATE` de un disparador, sobre
una fila que se queda no cambia ningún recuento. Por eso la prueba compara cada
fila que se queda, por su clave primaria, con la que había antes (`_cambiadas`).
El bloque no cambia ninguna columna a propósito, así que se comparan enteras.
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import subprocess
import sys
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.config import _coerce_async_pg_url
from app.core.enmascarado import mask_email
from app.models import Base
from app.models.attachment import Attachment
from app.models.audit_log import AuditLog
from app.models.consent import Consent
from app.models.consent_version import ConsentVersion
from app.models.empathy_rating import EmpathyRating
from app.models.message import Message
from app.models.message_report import MessageReport
from app.models.password_reset_token import PasswordResetToken
from app.models.preference import Preference
from app.models.safety_event import SafetyEvent
from app.models.session import Session
from app.models.session_rating import SessionRating
from app.models.survey_response import SurveyResponse
from app.models.system_config import SystemConfig
from app.models.user import User
from app.routers.admin.audit_logs_router import list_admin_logs
from tests.postgres.conftest import URL

pytestmark = pytest.mark.postgres

BACKEND = Path(__file__).resolve().parents[2]
_RUTA = BACKEND / "scripts" / "limpieza_de_datos_de_prueba.sql"
_MARCADOR = "'UUID_DE_LA_CUENTA_DE_ADMINISTRADOR'"
_ACCION = "limpieza_de_datos_de_prueba"

# Las que el bloque conserva enteras (su `intactas`). Lo que hay en ellas lo deciden
# también las migraciones, que siembran la configuración operativa y el
# consentimiento 1.0: el escenario cuenta sus filas al sembrar (`Escenario.intactas`).
INTACTAS = ("system_config", "consent_versions")

# La única lista de tablas de la prueba, en el orden del informe del bloque, con
# lo que hay de cada una en el escenario de `_sembrar`: (se borran, se quedan). De
# las que se conservan enteras no se borra nada, y lo que se queda lo cuenta el
# escenario. Una tabla que sale del modelo se quita de aquí y de `_sembrar`; lo
# demás se deriva de esta lista.
CIFRAS = {
    "users": (3, 3),
    "consents": (3, 1),
    "preferences": (3, 2),
    "password_reset_tokens": (3, 2),
    "sessions": (4, 0),
    "messages": (9, 0),
    "attachments": (1, 0),
    "session_ratings": (2, 0),
    "message_reports": (1, 0),
    "empathy_ratings": (1, 0),
    "safety_events": (5, 0),
    "survey_responses": (3, 0),
    "audit_logs": (18, 9),
    "system_config": (0, None),
    "consent_versions": (0, None),
}
TABLAS = tuple(CIFRAS)
# Las que el bloque deja vacías en el escenario.
VACIAS_AL_TERMINAR = tuple(tabla for tabla, (_, quedan) in CIFRAS.items() if quedan == 0)

# Lo que dice la fila de la bitácora: lo borrado de cada tabla, sin las que se conservan enteras.
FILAS_BORRADAS = {tabla: borradas for tabla, (borradas, _) in CIFRAS.items() if tabla not in INTACTAS}


def _bloque(administrador: str | None, *, ensayo: bool) -> str:
    sql = _RUTA.read_text(encoding="utf-8")
    if administrador is not None:
        assert sql.count(_MARCADOR) == 1, "el marcador de la cuenta que firma tiene que aparecer una vez"
        sql = sql.replace(_MARCADOR, f"'{administrador}'")
    if not ensayo:
        sql, cambios = re.subn(r"(ensayo\s+CONSTANT boolean := )true;", r"\1false;", sql)
        assert cambios == 1, "no encontré la constante del ensayo"
    return sql


async def _ejecutar(fabrica, sql: str) -> str | None:
    """Ejecuta el bloque en su propia transacción, como en DBeaver. Devuelve el error, si lo hay.

    Con su `HINT`, si lo trae, en una línea aparte: es lo que DBeaver enseña debajo
    del error, y lo que le dice al PO qué hacer.
    """
    async with fabrica() as sesion:
        conexion = await sesion.connection()
        crudo = await conexion.get_raw_connection()
        try:
            await crudo.driver_connection.execute(sql)
        except Exception as e:  # noqa: BLE001 — el error es lo que se mira
            await sesion.rollback()
            pista = getattr(e, "hint", None)
            return f"{e}\nHINT: {pista}" if pista else str(e)
        await sesion.commit()
        return None


def _url_de(base: str) -> str:
    """La URL de la base de pruebas, con otra base: la misma credencial y el mismo servidor."""
    return make_url(_coerce_async_pg_url(URL)).set(database=base).render_as_string(hide_password=False)


async def _orden_de_servicio(sql: str) -> None:
    """Una orden que no puede ir en una transacción (`CREATE DATABASE`, `DROP DATABASE`), en la base de pruebas."""
    gestor = create_async_engine(_coerce_async_pg_url(URL), isolation_level="AUTOCOMMIT")
    try:
        async with gestor.connect() as conexion:
            await conexion.execute(text(sql))
    finally:
        await gestor.dispose()


def _migrar(base: str) -> None:
    """`alembic upgrade head` sobre `base`, en un proceso aparte, como el job `postgres` del CI y el despliegue."""
    entorno = {**os.environ, "DATABASE_URL": _url_de(base), "PYTHONDONTWRITEBYTECODE": "1"}
    migracion = subprocess.run(
        [sys.executable, "-B", "-m", "alembic", "upgrade", "head"],
        cwd=BACKEND,
        env=entorno,
        capture_output=True,
        text=True,
        timeout=300,
        check=False,
    )
    assert migracion.returncode == 0, f"`alembic upgrade head` falló:\n{migracion.stdout}\n{migracion.stderr}"


@pytest.fixture(scope="module")
def plantilla():
    """Una base con el esquema de producción, migrada una vez por módulo con `alembic upgrade head`.

    Cada prueba trabaja en una copia (`CREATE DATABASE … TEMPLATE`), que se hace en
    milisegundos: migrar en cada prueba costaría segundos. Con un nombre que lleva
    «prueba», como toda base contra la que corren estas pruebas.
    """
    nombre = f"prueba_limpieza_plantilla_{uuid.uuid4().hex[:10]}"
    asyncio.run(_orden_de_servicio(f'CREATE DATABASE "{nombre}"'))
    try:
        _migrar(nombre)
        yield nombre
    finally:
        asyncio.run(_orden_de_servicio(f'DROP DATABASE IF EXISTS "{nombre}" WITH (FORCE)'))


@pytest.fixture
async def fabrica(plantilla):
    """Una fábrica de sesiones sobre una base propia, copia de la plantilla migrada.

    Sustituye a propósito a la `fabrica` del conftest, que trabaja en la base
    compartida con las tablas de `create_all`: allí el bloque vaciaría las tablas
    de las demás pruebas, y el esquema no sería el de producción.
    """
    nombre = f"prueba_limpieza_{uuid.uuid4().hex[:12]}"
    await _orden_de_servicio(f'CREATE DATABASE "{nombre}" TEMPLATE "{plantilla}"')
    motor = create_async_engine(_url_de(nombre))
    try:
        yield async_sessionmaker(motor, expire_on_commit=False)
    finally:
        await motor.dispose()
        await _orden_de_servicio(f'DROP DATABASE IF EXISTS "{nombre}" WITH (FORCE)')


@dataclass
class Escenario:
    administrador: uuid.UUID
    correo_del_administrador: str
    retirada: uuid.UUID
    revision: uuid.UUID
    estudiantes: list[uuid.UUID]
    consentimiento_del_personal: uuid.UUID
    enlaces_que_se_quedan: set[uuid.UUID]
    filas_que_se_quedan: set[uuid.UUID] = field(default_factory=set)
    # Cuántas filas hay en las tablas que se conservan enteras, las de las migraciones incluidas.
    intactas: dict[str, int] = field(default_factory=dict)

    def cifras(self) -> dict[str, tuple[int, int]]:
        """`CIFRAS`, con lo que se queda de las tablas que se conservan enteras."""
        return {tabla: (borradas, self.intactas.get(tabla, quedan)) for tabla, (borradas, quedan) in CIFRAS.items()}


async def _sembrar(fabrica) -> Escenario:
    """Un poco de todo: personal que se queda, estudiantes con todo lo suyo y una bitácora variada.

    Sobre lo que sembraron las migraciones: la configuración operativa (las claves que
    el escenario fija se sobrescriben) y el consentimiento 1.0, que se archiva como lo
    archiva publicar el 3.1 desde el panel.
    """
    ahora = datetime.now(UTC)
    admin, retirada, revision = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    s1, s2, s3 = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    borrada_hace_tiempo = uuid.uuid4()
    correo = "administracion@prueba.invalid"
    v30, v31 = uuid.uuid4(), uuid.uuid4()
    s1a, s1b, s2a, admin_a = uuid.uuid4(), uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    m1, m2, m3 = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    evento = uuid.uuid4()
    consentimiento_del_admin = uuid.uuid4()
    enlace_de_alta, enlace_caducado = uuid.uuid4(), uuid.uuid4()

    async with fabrica() as sesion:
        sesion.add_all(
            [
                User(id=admin, email=correo, hashed_password="x", role="admin", display_name="Administración"),
                # Retirada con el SQL de §6.4.bis del runbook.
                User(
                    id=retirada,
                    email="retirada@prueba.invalid",
                    hashed_password="x",
                    role="admin",
                    disabled_at=ahora - timedelta(days=2),
                    disabled_reason="Cuenta de administración retirada",
                ),
                # Dada de alta desde el panel: todavía no eligió su contraseña.
                User(id=revision, email="revision@bienestar.invalid", hashed_password="x", role="clinical_reviewer"),
                User(id=s1, email="s1@academia.umb.edu.co", hashed_password="x", role="student", cohort="piloto"),
                User(id=s2, email="s2@academia.umb.edu.co", hashed_password="x", role="student"),
                # Fue revisión clínica de prueba y se le retiró el rol.
                User(id=s3, email="s3@academia.umb.edu.co", hashed_password="x", role="student"),
            ]
        )
        await sesion.flush()
        await sesion.execute(text("UPDATE consent_versions SET status = 'archived' WHERE status = 'active'"))
        sesion.add_all(
            [
                ConsentVersion(id=v30, version="3.0", title="v3.0", body="…", status="archived", created_by=admin),
                ConsentVersion(
                    id=v31, version="3.1", title="v3.1", body="…", status="active", published_at=ahora, created_by=admin
                ),
            ]
        )
        for clave in (
            SystemConfig(key="study_lock_enabled", value=False),
            SystemConfig(key="safety_keywords", value=[{"keyword": "suicidio", "critical": True}]),
            SystemConfig(key="sos_hotline_numbers", value=[{"name": "Línea 106", "number": "106"}], updated_by=admin),
            SystemConfig(key="llm_provider_active", value="mabel_gemma4"),
        ):
            await sesion.merge(clave)
        await sesion.flush()
        sesion.add_all(
            [
                Consent(id=consentimiento_del_admin, user_id=admin, scope="uso_mejora_anon", consent_version_id=v31),
                Consent(user_id=s1, scope="uso_mejora_anon", consent_version_id=v31),
                Consent(user_id=s2, scope="solo_uso", consent_version_id=v31),
                Consent(user_id=s3, scope="uso_mejora_anon", consent_version_id=v30),
                Preference(user_id=admin),
                Preference(user_id=revision),
                Preference(user_id=s1, save_history=True),
                Preference(user_id=s2),
                Preference(user_id=s3),
                # Abierto (sin usar): el de 72 horas del alta.
                PasswordResetToken(
                    id=enlace_de_alta, user_id=revision, token_hash="alta", expires_at=ahora + timedelta(hours=72)
                ),
                # Sin usar aunque caducado: «abierto» es sin usar, como en `anular_los_abiertos`.
                PasswordResetToken(
                    id=enlace_caducado, user_id=retirada, token_hash="caducado", expires_at=ahora - timedelta(days=9)
                ),
                PasswordResetToken(
                    user_id=admin, token_hash="usado-admin", expires_at=ahora - timedelta(days=1), used_at=ahora
                ),
                PasswordResetToken(user_id=s1, token_hash="abierto-s1", expires_at=ahora + timedelta(hours=1)),
                PasswordResetToken(
                    user_id=s2, token_hash="usado-s2", expires_at=ahora - timedelta(days=1), used_at=ahora
                ),
                Session(
                    id=s1a,
                    user_id=s1,
                    ended_at=ahora - timedelta(days=3),
                    topic_hint="Exámenes",
                    checkin_payload={"mood": 2, "energy": 3},
                    checkin_completed_at=ahora - timedelta(days=3),
                ),
                Session(id=s1b, user_id=s1, hidden_at=ahora, hidden_reason="user_per_session"),
                Session(id=s2a, user_id=s2, ended_at=ahora, checkin_payload={"mood": 4}),
                # El personal también probó el chat.
                Session(id=admin_a, user_id=admin, ended_at=ahora),
            ]
        )
        await sesion.flush()
        sesion.add_all(
            [
                Message(id=m1, session_id=s1a, role="user", content="Estoy agotado con los parciales"),
                Message(id=m2, session_id=s1a, role="assistant", content="Hola", meta={"greeting": "true"}),
                Message(id=m3, session_id=s1a, role="assistant", content="Te entiendo"),
                Message(session_id=s1b, role="user", content="¿Puedo hablar de mi familia?"),
                Message(session_id=s1b, role="assistant", content="Claro"),
                Message(session_id=s2a, role="user", content="No duermo bien"),
                Message(session_id=s2a, role="assistant", content="Cuéntame más"),
                Message(session_id=admin_a, role="user", content="Prueba del panel"),
                Message(session_id=admin_a, role="assistant", content="Hola"),
            ]
        )
        await sesion.flush()
        sesion.add_all(
            [
                Attachment(message_id=m1, kind="audio", path="adjuntos/x.webm"),
                SessionRating(session_id=s1a, user_id=s1, rating=4),
                SessionRating(session_id=s2a, user_id=s2, rating=5),
                MessageReport(message_id=m3, reporter_id=s1, reason="low_empathy"),
                EmpathyRating(message_id=m3, rater_id=admin, score=4),
                SafetyEvent(
                    id=evento,
                    user_id=s1,
                    session_id=s1a,
                    event_type="keyword_detected",
                    payload={"severity": "critical", "keywords": ["morir"]},
                ),
                SafetyEvent(user_id=s1, session_id=s1a, event_type="user_report", payload={"report_id": "x"}),
                SafetyEvent(user_id=s1, event_type="redirect_shown"),
                SafetyEvent(user_id=s2, session_id=s2a, event_type="keyword_detected"),
                # De una cuenta borrada antes de la limpieza: sin persona y sin conversación.
                SafetyEvent(event_type="keyword_detected"),
                SurveyResponse(
                    user_id=s1, instrument="wellbeing_pre", phase="pre", administered_at=ahora, imported_by=admin
                ),
                SurveyResponse(
                    user_id=s1, instrument="wellbeing_post", phase="post", administered_at=ahora, imported_by=admin
                ),
                SurveyResponse(instrument="sus", phase="post", administered_at=ahora, imported_by=admin),
            ]
        )

        def fila(accion, rol, actor=None, tipo=None, destino=None, detalle=None, ip=None):
            registro = AuditLog(
                id=uuid.uuid4(),
                actor_id=actor,
                actor_role=rol,
                action=accion,
                target_type=tipo,
                target_id=destino,
                detail=detalle,
                ip_address=ip,
            )
            sesion.add(registro)
            return registro.id

        quedan = {
            fila("change_config", "admin", admin, "system_config", None, {"key": "x", "old_value": 1, "new_value": 2}),
            fila("change_config", "admin", admin, "consent_version", v31, {"version": "3.1"}),
            fila("change_config", "admin", admin, "gemini_test", None, {"ok": True, "latency_ms": 10}),
            fila("grant_admin", "system", None, "user", admin, {"source": "seed_admin", "new_account": True}),
            fila("grant_admin", "system", None, "user", retirada, {"source": "seed_admin", "new_account": True}),
            # «O nulo»: una concesión sin destino se queda.
            fila("grant_admin", "system", None, "user", None, {"source": "seed_admin"}),
            fila(
                "grant_clinical_reviewer",
                "admin",
                admin,
                "user",
                revision,
                {"reason": "Bienestar UMB", "previous_role": None, "new_account": True},
            ),
            fila("enable_user", "admin", admin, "user", retirada, {"previous_reason": "Pausa"}),
            fila("disable_user", "system", None, "user", retirada, {"reason": "Deja el proyecto", "source": "sql"}),
        }
        for accion, rol, actor, tipo, destino, detalle, ip in (
            # La asignación de grupo desde la ficha usa `change_config`, y no es configuración.
            ("change_config", "admin", admin, "user_cohort", s1, {"old": None, "new": "piloto"}, None),
            ("grant_clinical_reviewer", "admin", admin, "user", s3, {"reason": "Prueba"}, None),
            ("revoke_clinical_reviewer", "admin", admin, "user", s3, {"reason": "Fin de la prueba"}, None),
            ("grant_clinical_reviewer", "admin", admin, "user", borrada_hace_tiempo, {"reason": "Prueba"}, None),
            ("user_register", "student", s1, None, None, {"email_masked": "s***@academia.umb.edu.co"}, "100.64.0.9"),
            ("user_login", "student", s1, None, None, {"remember_me": False}, "100.64.0.9"),
            ("login", "admin", admin, None, None, {"role": "admin"}, "100.64.0.2"),
            ("password_changed", "admin", admin, "user", admin, None, None),
            (
                "user_login_failed",
                "system",
                None,
                "user",
                s2,
                {"email_masked": "s***@academia.umb.edu.co"},
                "100.64.0.3",
            ),
            ("view_student_identity", "clinical_reviewer", revision, None, None, {"student_ids": [str(s1)]}, None),
            ("review_safety_event", "clinical_reviewer", revision, "safety_event", evento, {"notes": "La llamé"}, None),
            ("export_data", "admin", admin, "audit_logs", None, {"resource": "logs"}, None),
            ("study_import", "admin", admin, "study_import", None, {"filename": "pre.csv", "created": 2}, None),
            ("disable_user", "admin", admin, "user", s2, {"reason": "Cuenta de prueba"}, None),
            ("enable_user", "admin", admin, "user", s2, {"previous_reason": "Cuenta de prueba"}, None),
            ("delete_user", "admin", admin, "user", borrada_hace_tiempo, {"email_masked": "b***@x.invalid"}, None),
            ("session_rated", "student", s1, "session", s1a, {"rating": 4}, None),
            ("consent_granted", "student", s1, "consent", None, {"scope": "uso_mejora_anon"}, None),
        ):
            fila(accion, rol, actor, tipo, destino, detalle, ip)
        await sesion.commit()
        intactas = {
            tabla: (await sesion.execute(text(f"SELECT count(*) FROM {tabla}"))).scalar_one() for tabla in INTACTAS
        }

    return Escenario(
        administrador=admin,
        correo_del_administrador=correo,
        retirada=retirada,
        revision=revision,
        estudiantes=[s1, s2, s3],
        consentimiento_del_personal=consentimiento_del_admin,
        enlaces_que_se_quedan={enlace_de_alta, enlace_caducado},
        filas_que_se_quedan=quedan,
        intactas=intactas,
    )


async def _foto(fabrica) -> dict[str, dict[str, str]]:
    """Todas las filas de cada tabla, enteras y por su clave primaria.

    Lo que tiene que seguir igual tras un ensayo o una guarda, y con lo que se
    compara cada fila que se queda tras aplicar (`_cambiadas`).
    """
    foto = {}
    async with fabrica() as sesion:
        for tabla in TABLAS:
            clave = [columna.name for columna in Base.metadata.tables[tabla].primary_key.columns]
            filas = (await sesion.execute(text(f"SELECT * FROM {tabla}"))).mappings().all()
            foto[tabla] = {
                "/".join(str(fila[c]) for c in clave): json.dumps(dict(fila), sort_keys=True, default=str)
                for fila in filas
            }
    return foto


def _cambiadas(antes: dict[str, dict[str, str]], despues: dict[str, dict[str, str]]) -> dict[str, list[str]]:
    """Las filas que siguen ahí y ya no son como eran, por tabla y por su clave.

    La guarda de recuentos del bloque solo ve las filas que desaparecen: un
    `ON DELETE SET NULL` o el `UPDATE` de un disparador sobre una fila que se queda
    no cambian ningún recuento. Esto sí lo ve.
    """
    cambiadas = {
        tabla: sorted(clave for clave, fila in filas.items() if clave in antes[tabla] and antes[tabla][clave] != fila)
        for tabla, filas in despues.items()
    }
    return {tabla: claves for tabla, claves in cambiadas.items() if claves}


def _nuevas(antes: dict[str, dict[str, str]], despues: dict[str, dict[str, str]]) -> dict[str, list[str]]:
    """Las filas que no estaban, por tabla y por su clave."""
    nuevas = {tabla: sorted(set(filas) - set(antes[tabla])) for tabla, filas in despues.items()}
    return {tabla: claves for tabla, claves in nuevas.items() if claves}


async def _ids(fabrica, tabla: str, columna: str = "id") -> set:
    async with fabrica() as sesion:
        return set((await sesion.execute(text(f"SELECT {columna} FROM {tabla}"))).scalars().all())


async def _filas_de_la_limpieza(fabrica) -> list:
    """Las filas `limpieza_de_datos_de_prueba` de la bitácora, de la más antigua a la más nueva."""
    async with fabrica() as sesion:
        filas = await sesion.execute(
            AuditLog.__table__.select().where(AuditLog.action == _ACCION).order_by(AuditLog.created_at)
        )
        return list(filas.mappings().all())


# ----- la base ------------------------------------------------------------------------


async def test_la_base_es_la_de_las_migraciones(fabrica):
    """La base de cada prueba sale de `alembic upgrade head`, no de los modelos.

    Está en la última migración, y tiene lo que solo siembran las migraciones: las
    claves operativas de la configuración que el escenario no fija y el
    consentimiento 1.0.
    """
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    cabeza = ScriptDirectory.from_config(Config(str(BACKEND / "alembic.ini"))).get_current_head()
    async with fabrica() as sesion:
        version = (await sesion.execute(text("SELECT version_num FROM alembic_version"))).scalar_one()
        claves = set((await sesion.execute(text("SELECT key FROM system_config"))).scalars().all())
        consentimientos = set((await sesion.execute(text("SELECT version FROM consent_versions"))).scalars().all())

    assert version == cabeza, f"la base está en la migración {version} y la última es {cabeza}"
    assert {"sos_severity_threshold", "guardrails_enabled"} <= claves, f"faltan claves sembradas: {sorted(claves)}"
    assert "1.0" in consentimientos, "falta el consentimiento que siembran las migraciones"


# ----- ensayo -------------------------------------------------------------------------


async def test_en_ensayo_no_cambia_nada_y_da_las_cifras_exactas(fabrica):
    escenario = await _sembrar(fabrica)
    antes = await _foto(fabrica)

    error = await _ejecutar(fabrica, _bloque(str(escenario.administrador), ensayo=True))

    assert error and error.startswith("ENSAYO, no se ha guardado nada."), (
        f"el ensayo no terminó con la excepción «ENSAYO»: {error}"
    )
    for tabla, (borradas, quedan) in escenario.cifras().items():
        assert f"\n  {tabla}: se borran {borradas}, se quedan {quedan}" in error, (
            f"el ensayo no da las cifras exactas de {tabla} ({borradas} y {quedan}):\n{error}"
        )
    assert "audit_logs: se borran 18, se quedan 9, más la fila de esta limpieza" in error, error
    assert "Cuentas de personal que se conservan: 3 (2 de administración y 1 de revisión clínica)." in error, error
    assert await _foto(fabrica) == antes, "el ensayo cambió la base"


# ----- aplicado -----------------------------------------------------------------------


async def test_aplicado_borra_lo_de_prueba_y_conserva_al_personal_y_la_configuracion(fabrica):
    escenario = await _sembrar(fabrica)
    antes = await _foto(fabrica)

    error = await _ejecutar(fabrica, _bloque(str(escenario.administrador), ensayo=False))

    assert error is None, error
    despues = await _foto(fabrica)
    # Cada fila que se queda, idéntica a como estaba: ni un `SET NULL` ni un `UPDATE`.
    assert not _cambiadas(antes, despues), (
        f"filas que se quedan y ya no son como eran (una cascada o un disparador): {_cambiadas(antes, despues)}"
    )
    # El personal, con sus preferencias, su consentimiento y sus enlaces sin usar.
    assert await _ids(fabrica, "users") == {escenario.administrador, escenario.retirada, escenario.revision}, (
        "no quedan exactamente las cuentas del personal"
    )
    assert await _ids(fabrica, "preferences", "user_id") == {escenario.administrador, escenario.revision}, (
        "no quedan exactamente las preferencias del personal"
    )
    assert await _ids(fabrica, "consents") == {escenario.consentimiento_del_personal}, (
        "no queda exactamente el consentimiento del personal"
    )
    assert await _ids(fabrica, "password_reset_tokens") == escenario.enlaces_que_se_quedan, (
        "el enlace de alta de revisión clínica tiene que sobrevivir, y los usados irse"
    )
    # La configuración y el consentimiento, enteros: también lo que sembraron las migraciones.
    assert despues["system_config"] == antes["system_config"], "la limpieza tocó la configuración"
    assert despues["consent_versions"] == antes["consent_versions"], "la limpieza tocó las versiones del consentimiento"
    # Nada de lo que cuelga de una conversación, de ninguna cuenta, ni de los eventos y los instrumentos.
    for tabla in VACIAS_AL_TERMINAR:
        assert despues[tabla] == {}, f"quedaron filas de prueba en {tabla}"
    assert {"sessions", "messages", "safety_events"} <= set(VACIAS_AL_TERMINAR)
    # La bitácora: lo que documenta la configuración y los roles del personal, intacto, y la fila nueva.
    nuevas = await _filas_de_la_limpieza(fabrica)
    assert len(nuevas) == 1, f"la limpieza tiene que dejar una fila en la bitácora, y deja {len(nuevas)}"
    assert await _ids(fabrica, "audit_logs") == escenario.filas_que_se_quedan | {nuevas[0]["id"]}, (
        "la bitácora no conserva justo lo que documenta la configuración y los roles del personal"
    )
    assert _nuevas(antes, despues) == {"audit_logs": [str(nuevas[0]["id"])]}, (
        f"aparecieron filas que el bloque no escribe: {_nuevas(antes, despues)}"
    )
    fila = nuevas[0]
    assert fila["actor_id"] == escenario.administrador, "la fila no la firma la cuenta que ejecutó la limpieza"
    assert fila["actor_role"] == "admin", "la fila la firma una persona con rol de administración"
    assert (fila["target_type"], fila["target_id"], fila["ip_address"]) == (None, None, None)
    assert fila["detail"] == {"filas_borradas": FILAS_BORRADAS}, "la fila no dice lo que se borró de cada tabla"


async def test_la_bitacora_del_administrador_ensena_la_fila_entera(fabrica):
    escenario = await _sembrar(fabrica)
    assert await _ejecutar(fabrica, _bloque(str(escenario.administrador), ensayo=False)) is None

    async with fabrica() as sesion:
        administrador = await sesion.get(User, escenario.administrador)

        async def listar(**filtros):
            parametros = {"actor_id": None, "actor_role": None, "action": None, "from_": None, "to": None}
            parametros.update(filtros)
            return await list_admin_logs(**parametros, page=1, page_size=100, current_user=administrador, db=sesion)

        por_accion = await listar(action=_ACCION)
        como_admin = await listar(action=_ACCION, actor_role="admin")
        como_sistema = await listar(action=_ACCION, actor_role="system")

    assert por_accion.total == 1, "la Bitácora no encuentra la fila de la limpieza"
    item = por_accion.items[0]
    assert item.actor_role == "admin"
    assert item.actor_email_masked == mask_email(escenario.correo_del_administrador), (
        "la Bitácora no dice quién firmó la limpieza"
    )
    assert item.details == {"filas_borradas": FILAS_BORRADAS}, "la Bitácora no enseña los recuentos enteros"
    assert (item.target_type, item.target_id, item.target_hidden, item.ip) == (None, None, False, None)
    assert como_admin.total == 1, "el filtro «Rol: Admin» no encuentra la limpieza"
    assert como_sistema.total == 0


async def test_repetido_conserva_la_primera_y_no_escribe_si_no_hay_nada(fabrica):
    escenario = await _sembrar(fabrica)
    bloque = _bloque(str(escenario.administrador), ensayo=False)
    assert await _ejecutar(fabrica, bloque) is None
    primera = (await _filas_de_la_limpieza(fabrica))[0]["id"]
    # El PO entra al panel entre una y otra: eso sí es algo que borrar.
    async with fabrica() as sesion:
        sesion.add(
            AuditLog(actor_id=escenario.administrador, actor_role="admin", action="login", detail={"role": "admin"})
        )
        await sesion.commit()
    antes_de_la_segunda = await _foto(fabrica)

    assert await _ejecutar(fabrica, bloque) is None
    filas = await _filas_de_la_limpieza(fabrica)
    assert [f["id"] for f in filas][0] == primera, "la segunda limpieza borró la fila de la primera"
    assert len(filas) == 2
    assert filas[1]["detail"] == {"filas_borradas": {**dict.fromkeys(FILAS_BORRADAS, 0), "audit_logs": 1}}
    assert not _cambiadas(antes_de_la_segunda, await _foto(fabrica)), "la segunda limpieza cambió una fila que se queda"

    antes_de_la_tercera = await _foto(fabrica)
    assert await _ejecutar(fabrica, bloque) is None
    assert len(await _filas_de_la_limpieza(fabrica)) == 2, "sin nada que borrar, no tiene que escribir otra fila"
    assert await _ids(fabrica, "audit_logs") == escenario.filas_que_se_quedan | {f["id"] for f in filas}
    assert await _foto(fabrica) == antes_de_la_tercera, "sin nada que borrar, la limpieza cambió la base"


# ----- guardas ------------------------------------------------------------------------


async def test_sin_la_cuenta_que_firma_no_cambia_nada(fabrica):
    await _sembrar(fabrica)
    antes = await _foto(fabrica)

    error = await _ejecutar(fabrica, _bloque(None, ensayo=False))

    assert error and "Falta la cuenta de administrador que firma la limpieza" in error, (
        f"sin la cuenta que firma, la limpieza no se detuvo: {error}"
    )
    assert await _foto(fabrica) == antes


@pytest.mark.parametrize("quien", ["revision", "estudiante", "nadie", "retirada"])
async def test_si_quien_firma_no_es_de_administracion_activa_no_cambia_nada(fabrica, quien):
    """También una cuenta de administración retirada con el SQL de `docs/DEPLOY_RUNBOOK.md` §6.4.bis (tercera
    revisión de código): la fila de la limpieza quedaría firmada por una cuenta inactiva."""
    escenario = await _sembrar(fabrica)
    firma = {
        "revision": escenario.revision,
        "estudiante": escenario.estudiantes[0],
        "nadie": uuid.uuid4(),
        "retirada": escenario.retirada,
    }[quien]
    antes = await _foto(fabrica)

    error = await _ejecutar(fabrica, _bloque(str(firma), ensayo=False))

    assert error and f"La cuenta {firma} no existe, no es de administrador o está deshabilitada" in error, (
        f"firmada por una cuenta que no es de administración activa, la limpieza no se detuvo: {error}"
    )
    assert "HINT: SELECT id, display_name FROM users WHERE role = 'admin' AND disabled_at IS NULL;" in error, (
        f"el error no dice cómo encontrar una cuenta de administración activa: {error}"
    )
    assert await _foto(fabrica) == antes


@pytest.mark.parametrize("valor", [True, "true"], ids=["booleano", "texto"])
async def test_con_el_bloqueo_del_estudio_activo_no_cambia_nada(fabrica, valor):
    escenario = await _sembrar(fabrica)
    async with fabrica() as sesion:
        (await sesion.get(SystemConfig, "study_lock_enabled")).value = valor
        await sesion.commit()
    antes = await _foto(fabrica)

    error = await _ejecutar(fabrica, _bloque(str(escenario.administrador), ensayo=False))

    assert error and "El bloqueo del estudio está activo" in error, (
        f"con el bloqueo del estudio activo, la limpieza no se detuvo: {error}"
    )
    assert await _foto(fabrica) == antes


async def test_con_una_tabla_que_no_conoce_no_cambia_nada(fabrica):
    escenario = await _sembrar(fabrica)
    async with fabrica() as sesion:
        await sesion.execute(text("CREATE TABLE notas_nuevas (id integer)"))
        await sesion.commit()
    antes = await _foto(fabrica)

    error = await _ejecutar(fabrica, _bloque(str(escenario.administrador), ensayo=False))

    assert error and "tablas que este bloque no conoce (notas_nuevas)" in error, (
        f"con una tabla que no conoce, la limpieza no se detuvo: {error}"
    )
    assert await _foto(fabrica) == antes


async def test_si_desaparece_una_fila_que_no_borra_el_bloque_no_cambia_nada(fabrica):
    """Una cascada o un disparador que nadie esperaba: aquí, uno que borra una clave de la configuración."""
    escenario = await _sembrar(fabrica)
    async with fabrica() as sesion:
        await sesion.execute(
            text(
                "CREATE FUNCTION borra_una_clave() RETURNS trigger LANGUAGE plpgsql AS "
                "'BEGIN DELETE FROM system_config WHERE key = ''llm_provider_active''; RETURN NULL; END'"
            )
        )
        await sesion.execute(
            text(
                "CREATE TRIGGER borra_una_clave AFTER DELETE ON sessions "
                "FOR EACH STATEMENT EXECUTE FUNCTION borra_una_clave()"
            )
        )
        await sesion.commit()
    antes = await _foto(fabrica)

    error = await _ejecutar(fabrica, _bloque(str(escenario.administrador), ensayo=False))

    assert error and "Los recuentos no cuadran" in error, (
        f"con una fila borrada a sus espaldas, la limpieza no se detuvo: {error}"
    )
    claves = escenario.intactas["system_config"]
    assert f"system_config: {claves} antes, 0 borradas aquí y {claves - 1} después" in error, error
    assert await _foto(fabrica) == antes


async def test_sin_ninguna_cuenta_de_administracion_activa_no_cambia_nada(fabrica):
    """Con la guarda 1 exigiendo una cuenta de administración activa, solo se llega aquí
    si algo la deshabilita mientras corre el bloque: un disparador que nadie esperaba.
    No cambia ningún recuento, así que la guarda 4 no lo ve."""
    escenario = await _sembrar(fabrica)
    async with fabrica() as sesion:
        await sesion.execute(
            text(
                "CREATE FUNCTION retira_a_la_administracion() RETURNS trigger LANGUAGE plpgsql AS "
                "'BEGIN UPDATE users SET disabled_at = now(), disabled_reason = ''Retirada a sus espaldas'' "
                "WHERE role = ''admin''; RETURN NULL; END'"
            )
        )
        await sesion.execute(
            text(
                "CREATE TRIGGER retira_a_la_administracion AFTER DELETE ON sessions "
                "FOR EACH STATEMENT EXECUTE FUNCTION retira_a_la_administracion()"
            )
        )
        await sesion.commit()
    antes = await _foto(fabrica)

    error = await _ejecutar(fabrica, _bloque(str(escenario.administrador), ensayo=False))

    assert error and "no quedaría ninguna cuenta de administrador activa" in error, (
        f"sin ninguna cuenta de administración activa, la limpieza no se detuvo: {error}"
    )
    assert await _foto(fabrica) == antes
