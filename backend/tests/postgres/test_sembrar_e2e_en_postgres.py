"""La siembra de las e2e deja siempre el mismo estado, borra lo que deja la suite y no regala contraseñas (decisión 7).

Qué protege. Las e2e solo valen si el veredicto no depende de lo que dejó la
corrida anterior: hasta el 2026-11-02 corrían contra la base de desarrollo, con
sus 2.976 conversaciones, y el resultado dependía de ese historial. La siembra
(`python -m scripts.sembrar_e2e`) migra la base, borra lo que ya hubiera de sus
cuentas y lo que la suite deja (`e2e.tactil.*`…) y lo crea de nuevo. Aquí se
lanza como se lanza de verdad, en un proceso aparte contra una base propia y
desechable, y se mira lo que queda:

- **Idempotente**: sembrar, estropear la cuenta de pruebas y volver a sembrar
  deja las mismas cuentas, el mismo consentimiento, las mismas preferencias, las
  mismas conversaciones, el mismo evento y el mismo reporte.
- **Lo que deja la suite desaparece**: una cuenta `e2e.tactil.*` y una
  conversación nueva de la cuenta de pruebas, como las que crea la suite.
- **Personal sin contraseña conocida**: las dos cuentas de personal (que entran
  con `token_de_prueba.py`) reciben una contraseña aleatoria que se descarta.
  Nada de lo que está escrito en el repositorio abre una cuenta de administración.
- **El relleno** añade cuentas, conversaciones, eventos y reportes con fechas
  anteriores y posteriores, y la siguiente siembra, sin relleno, lo quita todo.

Cada prueba trabaja en una base propia que crea y borra (con «prueba» en el
nombre); la base compartida de las demás pruebas `postgres` no se toca. Una
copia de una plantilla migrada hace de «base con el esquema de producción»,
salvo en la primera prueba, que parte de una base vacía: la siembra tiene que
migrarla ella.

Cambio `ci-completo` (decisión 7 de su diseño).
"""

from __future__ import annotations

import asyncio
import json
import os
import subprocess
import sys
import uuid
from datetime import UTC, datetime
from pathlib import Path

import bcrypt
import pytest
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import _coerce_async_pg_url
from tests.postgres.conftest import URL

pytestmark = pytest.mark.postgres

BACKEND = Path(__file__).resolve().parents[2]
CUENTA = json.loads((BACKEND.parent / "frontend" / "e2e" / "cuenta-de-pruebas.json").read_text(encoding="utf-8"))
CORREO = CUENTA["email"]
OTRO = CUENTA["segundo_estudiante"]["email"]


def _url_de(base: str) -> str:
    return make_url(_coerce_async_pg_url(URL)).set(database=base).render_as_string(hide_password=False)


async def _orden_de_servicio(sql: str) -> None:
    gestor = create_async_engine(_coerce_async_pg_url(URL), isolation_level="AUTOCOMMIT")
    try:
        async with gestor.connect() as conexion:
            await conexion.execute(text(sql))
    finally:
        await gestor.dispose()


def _entorno(base: str) -> dict[str, str]:
    return {
        **os.environ,
        "DATABASE_URL": _url_de(base),
        "CANONICAL_HOST": "",
        "JWT_SECRET": os.environ.get("JWT_SECRET") or "solo-para-las-pruebas",
        "PYTHONDONTWRITEBYTECODE": "1",
    }


def sembrar(base: str, *argumentos: str) -> subprocess.CompletedProcess:
    """`python -m scripts.sembrar_e2e`, como lo lanza `frontend/e2e/preparar-la-base.ts`."""
    return subprocess.run(
        [sys.executable, "-B", "-m", "scripts.sembrar_e2e", *argumentos],
        cwd=BACKEND,
        env=_entorno(base),
        capture_output=True,
        text=True,
        timeout=300,
        check=False,
    )


def sembrar_bien(base: str, *argumentos: str) -> None:
    hijo = sembrar(base, *argumentos)
    assert hijo.returncode == 0, f"la siembra falló ({hijo.returncode}):\n{hijo.stdout}\n{hijo.stderr}"


def _migrar(base: str) -> None:
    hijo = subprocess.run(
        [sys.executable, "-B", "-m", "alembic", "upgrade", "head"],
        cwd=BACKEND,
        env=_entorno(base),
        capture_output=True,
        text=True,
        timeout=300,
        check=False,
    )
    assert hijo.returncode == 0, f"`alembic upgrade head` falló:\n{hijo.stdout}\n{hijo.stderr}"


@pytest.fixture(scope="module")
def plantilla():
    """Una base migrada, de la que cada prueba saca su copia (milisegundos, en vez de segundos de migración)."""
    nombre = f"prueba_sembrar_plantilla_{uuid.uuid4().hex[:10]}"
    asyncio.run(_orden_de_servicio(f'CREATE DATABASE "{nombre}"'))
    try:
        _migrar(nombre)
        yield nombre
    finally:
        asyncio.run(_orden_de_servicio(f'DROP DATABASE IF EXISTS "{nombre}" WITH (FORCE)'))


@pytest.fixture
def base(plantilla):
    """Una base propia, ya migrada: lo que se siembra aquí no lo ve ninguna otra prueba."""
    nombre = f"prueba_sembrar_{uuid.uuid4().hex[:12]}"
    asyncio.run(_orden_de_servicio(f'CREATE DATABASE "{nombre}" TEMPLATE "{plantilla}"'))
    try:
        yield nombre
    finally:
        asyncio.run(_orden_de_servicio(f'DROP DATABASE IF EXISTS "{nombre}" WITH (FORCE)'))


@pytest.fixture
def base_vacia():
    """Una base sin una sola tabla: la siembra tiene que migrarla ella."""
    nombre = f"prueba_sembrar_vacia_{uuid.uuid4().hex[:10]}"
    asyncio.run(_orden_de_servicio(f'CREATE DATABASE "{nombre}"'))
    try:
        yield nombre
    finally:
        asyncio.run(_orden_de_servicio(f'DROP DATABASE IF EXISTS "{nombre}" WITH (FORCE)'))


def consultar(base: str, sql: str, **parametros):
    """Las filas de una consulta de lectura, o `None` si es una orden que escribe."""

    async def _consultar():
        motor = create_async_engine(_url_de(base))
        try:
            async with motor.begin() as conexion:
                resultado = await conexion.execute(text(sql), parametros)
                return [tuple(f) for f in resultado.fetchall()] if resultado.returns_rows else None
        finally:
            await motor.dispose()

    return asyncio.run(_consultar())


def escalar(base: str, sql: str, **parametros):
    return consultar(base, sql, **parametros)[0][0]


def foto(base: str) -> dict[str, list]:
    """Lo sembrado, sin ids ni fechas: es lo que tiene que repetirse tal cual en cada siembra."""
    return {
        "cuentas": consultar(
            base, "SELECT email, role, display_name, cohort, (disabled_at IS NULL) FROM users ORDER BY email"
        ),
        "consentimientos": consultar(
            base,
            "SELECT u.email, c.scope, (c.revoked_at IS NULL), v.version, v.status "
            "FROM consents c JOIN users u ON u.id = c.user_id JOIN consent_versions v ON v.id = c.consent_version_id "
            "ORDER BY u.email",
        ),
        "preferencias": consultar(
            base,
            "SELECT u.email, p.save_history, p.ui_language, p.tts_voice, p.accessibility::text, p.checkin_enabled, "
            "p.preferred_chat_mode FROM preferences p JOIN users u ON u.id = p.user_id ORDER BY u.email",
        ),
        "conversaciones": consultar(
            base,
            "SELECT u.email, s.topic_hint, (s.ended_at IS NULL), (s.checkin_payload IS NOT NULL), "
            "(SELECT count(*) FROM messages m WHERE m.session_id = s.id) "
            "FROM sessions s JOIN users u ON u.id = s.user_id ORDER BY u.email, s.topic_hint",
        ),
        "eventos": consultar(
            base,
            "SELECT u.email, e.event_type, e.status, (e.session_id IS NOT NULL) "
            "FROM safety_events e LEFT JOIN users u ON u.id = e.user_id ORDER BY u.email, e.event_type, e.status",
        ),
        "reportes": consultar(
            base,
            "SELECT u.email, r.reason, r.status, r.severity FROM message_reports r "
            "JOIN users u ON u.id = r.reporter_id ORDER BY u.email, r.reason",
        ),
        "bitacora": consultar(base, "SELECT actor_role, action, count(*) FROM audit_logs GROUP BY 1, 2 ORDER BY 1, 2"),
        "configuracion": consultar(base, "SELECT key, value::text FROM system_config ORDER BY key"),
    }


# --- Una base vacía --------------------------------------------------------------


def test_sembrar_una_base_vacia_la_deja_migrada_y_sembrada(base_vacia):
    sembrar_bien(base_vacia)

    version = escalar(base_vacia, "SELECT version_num FROM alembic_version")
    assert version, "la siembra no dejó la base migrada"
    estado = foto(base_vacia)
    assert [c[0] for c in estado["cuentas"]] == sorted(
        [CORREO, OTRO, "e2e.administracion@academia.umb.edu.co", "e2e.revision@academia.umb.edu.co"]
    )
    # La configuración que siembran las migraciones sigue ahí: la siembra no la borra ni la crea.
    claves = {fila[0] for fila in estado["configuracion"]}
    assert {"guardrails_enabled", "safety_keywords", "sos_hotline_numbers", "llm_provider_active"} <= claves


def test_la_cuenta_sembrada_entra_con_el_consentimiento_y_las_preferencias_con_que_pasan_las_e2e(base):
    sembrar_bien(base)

    hash_guardado = escalar(base, "SELECT hashed_password FROM users WHERE email = :e", e=CORREO)
    assert bcrypt.checkpw(CUENTA["password"].encode(), hash_guardado.encode())
    assert escalar(base, "SELECT role FROM users WHERE email = :e", e=CORREO) == "student"

    # Consentimiento vigente y sin revocar: la puerta de consentimiento no la desvía.
    filas = consultar(
        base,
        "SELECT c.scope, c.revoked_at, v.status FROM consents c JOIN users u ON u.id = c.user_id "
        "JOIN consent_versions v ON v.id = c.consent_version_id WHERE u.email = :e",
        e=CORREO,
    )
    assert filas == [("uso_mejora_anon", None, "active")]

    # Onboarding hecho (`OnboardingGuard` solo mira que exista la fila) y el check-in apagado: el chat abre directo.
    preferencias = consultar(
        base,
        "SELECT save_history, checkin_enabled, ui_language, preferred_chat_mode, accessibility::text "
        "FROM preferences p JOIN users u ON u.id = p.user_id WHERE u.email = :e",
        e=CORREO,
    )
    assert len(preferencias) == 1
    guardar, check_in, idioma, modo, accesibilidad = preferencias[0]
    assert (guardar, check_in, idioma, modo) == (True, False, "es", "chat")
    assert json.loads(accesibilidad) == {"voice_enabled": True, "voice_mode_enabled": True, "tts_enabled": True}

    # Ninguna conversación sin terminar: `uq_sessions_user_active` solo admite una, y la crea cada prueba.
    assert (
        escalar(
            base,
            "SELECT count(*) FROM sessions s JOIN users u ON u.id = s.user_id "
            "WHERE u.email = :e AND s.ended_at IS NULL",
            e=CORREO,
        )
        == 0
    )
    assert (
        escalar(base, "SELECT count(*) FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = :e", e=CORREO)
        >= 2
    )


def test_el_segundo_estudiante_trae_lo_que_piden_las_pruebas_del_panel(base):
    """Un evento con estudiante y conversación (la cola de revisión clínica), un reporte abierto y un grupo."""
    sembrar_bien(base)

    assert escalar(base, "SELECT cohort FROM users WHERE email = :e", e=OTRO) == CUENTA["segundo_estudiante"]["cohort"]
    eventos = consultar(
        base,
        "SELECT e.event_type, e.status, e.session_id IS NOT NULL FROM safety_events e "
        "JOIN users u ON u.id = e.user_id WHERE u.email = :e ORDER BY 1, 2",
        e=OTRO,
    )
    assert ("risk_detected", "active", True) in eventos
    assert ("user_report", "active", True) in eventos, "el reporte crea su evento, como cuando lo hace un estudiante"
    reportes = consultar(
        base,
        "SELECT r.status FROM message_reports r JOIN users u ON u.id = r.reporter_id WHERE u.email = :e",
        e=OTRO,
    )
    assert reportes == [("open",)]
    # La bitácora tiene filas con detalle que desplegar: las escriben los servicios reales.
    acciones = {fila[1] for fila in foto(base)["bitacora"]}
    assert {"user_register", "consent_granted"} <= acciones


# --- Idempotencia ------------------------------------------------------------------


def test_la_siembra_es_idempotente(base):
    sembrar_bien(base)
    primera = foto(base)
    id_antes = escalar(base, "SELECT id::text FROM users WHERE email = :e", e=CORREO)

    # Lo que una corrida de la suite le haría a la cuenta de pruebas.
    consultar(base, "UPDATE preferences SET save_history = false, checkin_enabled = true, accessibility = '{}'::jsonb")
    consultar(
        base,
        "UPDATE users SET display_name = 'Cambiado por una prueba', cohort = 'otro grupo' WHERE email = :e",
        e=CORREO,
    )
    consultar(
        base,
        "DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = :e) AND topic_hint IS NOT NULL",
        e=CORREO,
    )
    consultar(base, "UPDATE message_reports SET status = 'resolved'")
    consultar(base, "UPDATE safety_events SET status = 'reviewed'")

    sembrar_bien(base)

    assert foto(base) == primera
    # Recrear es recrear: la cuenta tiene un id nuevo, y con él un cupo nuevo en el límite de llamadas al modelo.
    assert escalar(base, "SELECT id::text FROM users WHERE email = :e", e=CORREO) != id_antes


def test_sembrar_dos_veces_seguidas_no_acumula_nada(base):
    sembrar_bien(base)
    una = foto(base)
    sembrar_bien(base)

    assert foto(base) == una
    # La bitácora de la cuenta anterior no se acumula: sin cuenta, sus filas ya no cuentan nada.
    assert escalar(base, "SELECT count(*) FROM audit_logs WHERE actor_id IS NULL") == 0
    assert escalar(base, "SELECT count(*) FROM safety_events WHERE user_id IS NULL") == 0


# --- Lo que deja la suite --------------------------------------------------------


def test_la_siembra_no_toca_las_filas_sin_autor_que_no_son_de_sus_cuentas(base):
    """Las filas `system` de la bitácora y los eventos anónimos (D-14) no se borran: no son de las cuentas `e2e.*`.

    Revisión de `ci-completo` (H2). La siembra borraba TODA fila de `audit_logs` con `actor_id` NULL y
    TODO `safety_events` con `user_id` NULL: es lo que `ON DELETE SET NULL` deja huérfano al borrar una
    cuenta, pero también lo que escribe el sistema (el cron de retención) y lo que la D-14 conserva de
    una cuenta eliminada, que son datos de la tesis. Ahora borra por los ids de sus cuentas, antes de
    borrarlas, y nada sin autor y ajeno a ellas se toca.
    """
    sembrar_bien(base)
    consultar(
        base,
        "INSERT INTO audit_logs (actor_id, actor_role, action, detail) "
        "VALUES (NULL, 'system', 'retention_run', '{\"origen\": \"cron\"}'::jsonb)",
    )
    consultar(
        base,
        "INSERT INTO safety_events (user_id, event_type, payload) "
        'VALUES (NULL, \'risk_detected\', \'{"severity": 5, "origen": "cuenta eliminada"}\'::jsonb)',
    )
    # Y una fila de una cuenta que no es de las e2e, con autor: tampoco.
    consultar(
        base,
        "INSERT INTO users (email, hashed_password, display_name, role) "
        "VALUES ('alguien.mas@academia.umb.edu.co', 'x', 'Otra persona', 'student')",
    )
    consultar(
        base,
        "INSERT INTO audit_logs (actor_id, actor_role, action) "
        "SELECT id, 'student', 'user_login' FROM users WHERE email = 'alguien.mas@academia.umb.edu.co'",
    )

    sembrar_bien(base)

    assert escalar(base, "SELECT count(*) FROM audit_logs WHERE actor_id IS NULL AND action = 'retention_run'") == 1
    anonimos = "SELECT count(*) FROM safety_events WHERE user_id IS NULL AND payload->>'origen' = 'cuenta eliminada'"
    assert escalar(base, anonimos) == 1
    de_otra_cuenta = (
        "SELECT count(*) FROM audit_logs a JOIN users u ON u.id = a.actor_id "
        "WHERE u.email = 'alguien.mas@academia.umb.edu.co'"
    )
    assert escalar(base, de_otra_cuenta) == 1
    # Y lo suyo sigue sin acumularse: tras dos siembras, la bitácora de las cuentas e2e es la de una.
    assert escalar(base, "SELECT count(*) FROM audit_logs WHERE actor_id IS NULL") == 1
    assert escalar(base, "SELECT count(*) FROM safety_events WHERE user_id IS NULL") == 1


def test_la_siembra_borra_lo_que_las_cuentas_e2e_dejaron_en_bitacora_y_eventos(base):
    """Lo que la suite escribió a nombre de sus cuentas se va con ellas, sin dejar huérfanos."""
    sembrar_bien(base)
    consultar(
        base,
        "INSERT INTO audit_logs (actor_id, actor_role, action) "
        "SELECT id, 'student', 'user_login' FROM users WHERE email = :e",
        e=CORREO,
    )
    consultar(
        base,
        "INSERT INTO safety_events (user_id, event_type, payload) "
        "SELECT id, 'redirect_shown', '{}'::jsonb FROM users WHERE email = :e",
        e=CORREO,
    )
    antes_bitacora = escalar(base, "SELECT count(*) FROM audit_logs")
    antes_eventos = escalar(base, "SELECT count(*) FROM safety_events")

    sembrar_bien(base)

    assert escalar(base, "SELECT count(*) FROM audit_logs") < antes_bitacora
    assert escalar(base, "SELECT count(*) FROM safety_events") < antes_eventos
    assert escalar(base, "SELECT count(*) FROM audit_logs WHERE actor_id IS NULL") == 0
    assert escalar(base, "SELECT count(*) FROM safety_events WHERE user_id IS NULL") == 0
    assert escalar(base, "SELECT count(*) FROM audit_logs WHERE action = 'user_login'") == 0


def test_la_siembra_borra_lo_que_deja_la_suite(base):
    sembrar_bien(base)
    # Una cuenta nueva por corrida (`objetivos-tactiles`, `cambio-de-contrasena`, `supresion-del-historial`)…
    for prefijo in ("e2e.tactil", "e2e.cambio", "e2e.supresion"):
        consultar(
            base,
            "INSERT INTO users (email, hashed_password, display_name, role) "
            "VALUES (:e, 'x', 'Cuenta de la suite', 'student')",
            e=f"{prefijo}.{uuid.uuid4().hex[:8]}@academia.umb.edu.co",
        )
    # …y una conversación por prueba en la cuenta de pruebas.
    consultar(
        base,
        "INSERT INTO sessions (user_id, topic_hint, started_at) "
        "SELECT id, 'Conversación de la suite', now() FROM users WHERE email = :e",
        e=CORREO,
    )
    conversaciones = escalar(base, "SELECT count(*) FROM sessions")

    sembrar_bien(base)

    assert (
        escalar(
            base,
            "SELECT count(*) FROM users "
            "WHERE email LIKE 'e2e.tactil.%' OR email LIKE 'e2e.cambio.%' OR email LIKE 'e2e.supresion.%'",
        )
        == 0
    )
    assert escalar(base, "SELECT count(*) FROM sessions WHERE topic_hint = 'Conversación de la suite'") == 0
    assert escalar(base, "SELECT count(*) FROM sessions") < conversaciones


def test_una_cuenta_que_no_es_de_las_e2e_no_se_toca(base):
    """La siembra borra lo suyo (`e2e.*`), no cualquier cuenta de la base."""
    sembrar_bien(base)
    consultar(
        base,
        "INSERT INTO users (email, hashed_password, display_name, role) "
        "VALUES ('alguien.mas@academia.umb.edu.co', 'x', 'Otra persona', 'student')",
    )

    sembrar_bien(base)

    assert escalar(base, "SELECT count(*) FROM users WHERE email = 'alguien.mas@academia.umb.edu.co'") == 1


# --- El personal --------------------------------------------------------------------


def test_el_personal_sembrado_no_tiene_contrasena_conocida(base):
    sembrar_bien(base)
    primeros = dict(consultar(base, "SELECT role, hashed_password FROM users WHERE role <> 'student'"))
    sembrar_bien(base)
    segundos = dict(consultar(base, "SELECT role, hashed_password FROM users WHERE role <> 'student'"))

    assert set(primeros) == set(segundos) == {"admin", "clinical_reviewer"}
    for rol in primeros:
        assert primeros[rol] != segundos[rol], (
            f"el hash de «{rol}» es el mismo en dos siembras: la contraseña no es aleatoria"
        )
        for hash_guardado in (primeros[rol], segundos[rol]):
            for conocida in (CUENTA["password"], "Estudiante2026", "Admin2026!", "admin", "password"):
                assert not bcrypt.checkpw(conocida.encode(), hash_guardado.encode()), (
                    f"la cuenta «{rol}» acepta una contraseña que está en el repositorio: {conocida!r}"
                )
    # Y pueden entrar: activas, sin desactivar. Entran con `token_de_prueba.py`, no con contraseña.
    assert escalar(base, "SELECT count(*) FROM users WHERE role <> 'student' AND disabled_at IS NULL") == 2


# --- La configuración ----------------------------------------------------------------------


def configuracion(base: str) -> list:
    """Cada clave de `system_config` con su valor y si alguien la guardó (`updated_by`), ordenadas."""
    return consultar(base, "SELECT key, value::text, updated_by IS NULL FROM system_config ORDER BY key")


def test_la_siembra_devuelve_system_config_a_como_lo_dejan_las_migraciones(plantilla, base):
    """Lo que una corrida cambió en `system_config` (el motor activo, el bloqueo, la detección) vuelve a la siembra.

    Revisión de `ci-completo` (H7). `system_config` no cuelga de ninguna cuenta, así que el borrado de
    cuentas no lo toca: una corrida que activó Gemini en el panel, apagó la detección o guardó otras
    líneas SOS dejaba la base así para la siguiente, y `panel-estados` da por sentados la detección
    encendida y el bloqueo de estudio quitado. La referencia son las propias migraciones: la plantilla
    es una base recién migrada y la siembra tiene que dejar `base` igual que ella, clave por clave.
    Cada clave se estropea antes, así que una que la siembra no cubra (una migración nueva que siembre
    otra) falla aquí en vez de pasar sin que nadie decida si la suite la da por sentada.
    """
    de_las_migraciones = configuracion(plantilla)
    assert {fila[0] for fila in de_las_migraciones} >= {
        "guardrails_enabled",
        "llm_provider_active",
        "study_lock_enabled",
        "safety_keywords",
        "sos_hotline_numbers",
        "sos_severity_threshold",
    }
    assert all(fila[2] for fila in de_las_migraciones), "las migraciones no dejan nada guardado por una persona"
    sembrar_bien(base)
    # Guardadas por alguien que no es de las e2e: su cuenta sobrevive a la siembra, y con ella el
    # `updated_by` (el de una cuenta e2e se pondría solo a NULL al borrarla).
    consultar(
        base,
        "INSERT INTO users (email, hashed_password, display_name, role) "
        "VALUES ('otro.admin@academia.umb.edu.co', 'x', 'Otro administrador', 'admin')",
    )
    consultar(
        base,
        "UPDATE system_config SET value = '\"estropeado por una corrida\"'::jsonb, "
        "updated_by = (SELECT id FROM users WHERE email = 'otro.admin@academia.umb.edu.co')",
    )
    assert configuracion(base) != de_las_migraciones

    sembrar_bien(base)

    assert configuracion(base) == de_las_migraciones


# --- El relleno ---------------------------------------------------------------------------


def test_el_relleno_anade_filas_con_fechas_de_antes_y_de_despues_y_la_siguiente_siembra_lo_quita(base):
    sembrar_bien(base)
    sin_relleno = foto(base)
    cuando = escalar(base, "SELECT created_at FROM users WHERE email = :e", e=CORREO)
    assert cuando.tzinfo is not None

    sembrar_bien(base, "--relleno", "8")

    relleno = foto(base)
    cuentas = escalar(base, "SELECT count(*) FROM users WHERE email LIKE 'e2e.relleno.%'")
    assert cuentas >= 8
    assert escalar(base, "SELECT count(*) FROM users WHERE role = 'student'") > len(
        [c for c in sin_relleno["cuentas"] if c[1] == "student"]
    )
    assert escalar(base, "SELECT count(*) FROM users WHERE role <> 'student'") > 2, "el relleno añade personal"
    # Más conversaciones de la cuenta de pruebas (llenan la barra lateral), más eventos y más reportes.
    suyas = escalar(
        base, "SELECT count(*) FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = :e", e=CORREO
    )
    assert suyas >= 8 + 2
    assert len(relleno["eventos"]) > len(sin_relleno["eventos"])
    assert len(relleno["reportes"]) > len(sin_relleno["reportes"])
    # Fechas de antes Y de después de las sembradas: el relleno cambia el orden de los listados en los dos sentidos.
    antes = escalar(base, "SELECT count(*) FROM users WHERE email LIKE 'e2e.relleno.%' AND created_at < :c", c=cuando)
    despues = escalar(base, "SELECT count(*) FROM users WHERE email LIKE 'e2e.relleno.%' AND created_at > :c", c=cuando)
    assert antes > 0 and despues > 0, f"el relleno no cubre los dos lados: {antes} antes, {despues} después"
    # Sus conversaciones: lo mismo, y ninguna sin terminar.
    assert escalar(base, "SELECT count(*) FROM sessions WHERE ended_at IS NULL") == 0
    ahora = datetime.now(UTC)
    assert (
        escalar(
            base,
            "SELECT count(*) FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = :e AND s.started_at > :a",
            e=CORREO,
            a=ahora,
        )
        > 0
    )

    sembrar_bien(base)

    assert foto(base) == sin_relleno
    assert escalar(base, "SELECT count(*) FROM users WHERE email LIKE 'e2e.relleno.%'") == 0


def test_con_mucho_relleno_la_primera_fila_del_listado_sigue_siendo_personal(base):
    """Los estudiantes "de después" llegan a `ahora + N minutos`: el personal de relleno va más allá.

    Revisión de `ci-completo` (H9). El personal se fechaba en `ahora + 1 h`, y con `--relleno` de 61
    o más había alumnos más nuevos que él: el listado de usuarios (por fecha de alta, la más nueva
    primero) abría entonces con un estudiante, y una prueba que abre «la primera fila» dejaba de
    medir lo que decía. 70 pasa los 60 minutos del personal con una sola cuenta.
    """
    sembrar_bien(base, "--relleno", "70")

    mas_nuevo_de_los_alumnos = escalar(base, "SELECT max(created_at) FROM users WHERE role = 'student'")
    mas_viejo_del_personal_de_relleno = escalar(
        base, "SELECT min(created_at) FROM users WHERE role <> 'student' AND email LIKE 'e2e.relleno.%'"
    )
    assert mas_viejo_del_personal_de_relleno > mas_nuevo_de_los_alumnos, (
        f"hay un estudiante más nuevo ({mas_nuevo_de_los_alumnos}) que el personal de relleno "
        f"({mas_viejo_del_personal_de_relleno})"
    )
    assert escalar(base, "SELECT role FROM users ORDER BY created_at DESC LIMIT 1") != "student"
