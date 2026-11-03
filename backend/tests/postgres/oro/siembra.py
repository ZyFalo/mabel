"""La base sembrada sobre la que se toman las respuestas de referencia: siempre la misma, salvo el día.

Qué contiene. Siete cuentas (cinco de estudiante, una de administración y una de
revisión clínica), conversaciones con historial y sin él, una abierta por cuenta
para el saludo y los mensajes, una oculta, valoraciones, dos reportes, eventos de
las dos capas de la detección (palabras clave y derivación a una línea), del panel
de ayuda, de los reportes y uno anónimo, enlaces de contraseña (vigente, caducado y
usado), filas de bitácora, una prueba previa del motor y las filas que siembran las
migraciones (la versión de consentimiento y `system_config`).

Por qué cada fila tiene su id y su instante escritos. Los ids salen de un nombre
(`ident("usuario:ana")`, UUID v5), así que son los mismos en cada corrida, y el
normalizador los devuelve como ese nombre (`<usuario:ana>`): una referencia dice
qué conversación devolvió la ruta, no un número. Los instantes van referidos al
comienzo del día de hoy en Bogotá (`b0`): «hace tres días a las 12:00» es el mismo
punto del calendario cualquier día que se corra, y las ventanas del panel (hoy, los
últimos 7 o 30 días) se cuentan por días de Bogotá (`metrics_service`), no por
horas. Lo de hoy va en los primeros segundos del día, para que siempre quede antes
de «ahora». Ningún instante se repite entre filas distintas de una misma lista, así
que ningún orden depende de un empate.

Por qué los textos que se ordenan son así. Correos, nombres y grupos empiezan por
letras distintas y en ASCII: la base local (macOS) y la del CI (Debian) no ordenan
igual las tildes ni las mayúsculas, y el orden de un listado no puede depender de
la máquina.

Las filas de las migraciones se leen de la base recién migrada y se reescriben con
id e instantes fijos (`desde_las_migraciones`): una migración que cambie su semilla
cambia las referencias, como debe ser.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import bcrypt

from app.core.institucion import INSTITUCION
from app.services.auth_service import hash_del_token

BOGOTA = ZoneInfo("America/Bogota")
ESPACIO = uuid.UUID("6f1c2a52-3d0e-4b8e-9c61-0a5d7e2b9f10")
DOMINIO = INSTITUCION.dominios_de_correo[0]

# La contraseña de todas las cuentas sembradas. El hash se calcula una vez por corrida
# con el coste mínimo de bcrypt: el inicio de sesión lo comprueba igual y tarda un
# milisegundo en vez de un cuarto de segundo.
CLAVE = "ClaveSemilla2026!"
# Las que escriben las rutas que cambian una contraseña (`casos.py`): el normalizador
# reconoce sus hashes.
CLAVES_CONOCIDAS = (CLAVE, "ClaveNueva2026!", "ClaveRestablecida2026!")

ENLACE_VIGENTE = "enlace-vigente-de-la-red-de-contratos"
ENLACE_CADUCADO = "enlace-caducado-de-la-red-de-contratos"
ENLACE_USADO = "enlace-usado-de-la-red-de-contratos"

MODELO_SEMBRADO = "mabel-gemma4-e4b-Q4_K_M"
MOTOR_SEMBRADO = "mabel_gemma4"

# Publicar exige 500 caracteres sin marcadores (`config_service.MIN_CONSENT_BODY_CHARS`).
PARRAFO_LEGAL = (
    "El responsable del tratamiento de los datos es la institución que presta el servicio. La finalidad es "
    "ofrecer acompañamiento psicoeducativo y mejorar el servicio con datos seudonimizados. Puedes conocer, "
    "actualizar, rectificar y suprimir tus datos, y revocar esta autorización en cualquier momento desde la "
    "configuración de tu cuenta. Los datos se conservan mientras uses el servicio y se borran cuando lo pides. "
    "Para cualquier consulta, escribe a la oficina de bienestar de tu institución, que responde en quince días "
    "hábiles. Este texto existe solo para las pruebas de la red de contratos."
)

# Las tablas en el orden en que se insertan (las referenciadas antes).
TABLAS = (
    "users",
    "consent_versions",
    "consents",
    "preferences",
    "sessions",
    "messages",
    "attachments",
    "session_ratings",
    "message_reports",
    "safety_events",
    "audit_logs",
    "system_config",
    "password_reset_tokens",
)


def ident(nombre: str) -> uuid.UUID:
    return uuid.uuid5(ESPACIO, nombre)


def inicio_de_hoy_en_bogota(ahora: datetime | None = None) -> datetime:
    """El comienzo del día de hoy en Bogotá, en UTC: el ancla de todos los instantes sembrados."""
    ahora = ahora or datetime.now(UTC)
    local = ahora.astimezone(BOGOTA)
    return datetime(local.year, local.month, local.day, tzinfo=BOGOTA).astimezone(UTC)


def nombre_de_instante(dias: int, horas: int, minutos: int, segundos: int) -> str:
    return f"{dias:+d}d {horas:02d}:{minutos:02d}:{segundos:02d}"


@dataclass
class Siembra:
    """Las filas de cada tabla, y cómo se llaman sus ids y sus instantes."""

    b0: datetime
    filas: dict[str, list[dict]] = field(default_factory=dict)
    nombres_de_ids: dict[str, str] = field(default_factory=dict)
    instantes: dict[datetime, str] = field(default_factory=dict)
    hashes: dict[str, str] = field(default_factory=dict)

    @property
    def hoy(self) -> date:
        return self.b0.astimezone(BOGOTA).date()

    def t(self, dias: int, horas: int = 12, minutos: int = 0, segundos: int = 0) -> datetime:
        """El instante `dias` días desde hoy (negativo, hacia atrás), a esa hora de Bogotá."""
        instante = self.b0 + timedelta(days=dias, hours=horas, minutes=minutos, seconds=segundos)
        self.instantes.setdefault(instante, nombre_de_instante(dias, horas, minutos, segundos))
        return instante

    def id(self, nombre: str) -> uuid.UUID:
        valor = ident(nombre)
        self.nombres_de_ids[str(valor)] = nombre
        return valor

    def fila(self, tabla: str, **columnas) -> dict:
        self.filas.setdefault(tabla, []).append(columnas)
        return columnas


def _hash_de_la_clave() -> str:
    return bcrypt.hashpw(CLAVE.encode(), bcrypt.gensalt(rounds=4)).decode()


def sembrar(b0: datetime, migraciones: dict[str, list[dict]], hash_de_la_clave: str | None = None) -> Siembra:
    """Las filas de la base sembrada para el día que empieza en `b0`.

    `migraciones` son las filas que dejó `alembic upgrade head` (sus ids e instantes
    se reescriben). `hash_de_la_clave` se pasa para no recalcularlo al sembrar de nuevo.
    """
    s = Siembra(b0=b0)
    hash_clave = hash_de_la_clave or _hash_de_la_clave()
    s.hashes[hash_clave] = f"hash de «{CLAVE}»"
    t, i = s.t, s.id

    def cuenta(nombre, correo, visible, rol, creada, *, grupo=None, deshabilitada=None, motivo=None):
        return s.fila(
            "users",
            id=i(f"usuario:{nombre}"),
            email=f"{correo}@{DOMINIO}",
            hashed_password=hash_clave,
            display_name=visible,
            role=rol,
            disabled_at=deshabilitada,
            disabled_reason=motivo,
            created_at=creada,
            deleted_at=None,
            cohort=grupo,
            token_version=0,
        )

    cuenta("ana", "ana.ruiz", "Ana Ruiz", "student", t(-30), grupo="grupo-a")
    cuenta("beto", "beto.diaz", "Beto Díaz", "student", t(-5), grupo="grupo-a")
    cuenta("carla", "carla.gomez", "Carla Gómez", "student", t(0, 0, 0, 1))
    cuenta(
        "dario",
        "dario.mejia",
        "Darío Mejía",
        "student",
        t(-12),
        deshabilitada=t(-2, 9),
        motivo="Cuenta duplicada de prueba",
    )
    cuenta("elena", "elena.paez", "Elena Páez", "student", t(-45), grupo="grupo-b")
    cuenta("admin", "administracion", "Administración Mabel", "admin", t(-90))
    cuenta("revisora", "revision.bienestar", "Revisión Bienestar", "clinical_reviewer", t(-60))

    # --- Versiones de consentimiento: la de las migraciones (vigente), una archivada y un borrador.
    vigente = next(v for v in migraciones["consent_versions"] if v["status"] == "active")
    s.fila(
        "consent_versions",
        **{**vigente, "id": i(f"version:{vigente['version']}"), "published_at": t(-100), "created_at": t(-100)},
    )
    s.fila(
        "consent_versions",
        id=i("version:0.9"),
        version="0.9",
        title="Consentimiento anterior",
        body="Versión anterior del consentimiento, archivada al publicar la vigente. " + PARRAFO_LEGAL,
        status="archived",
        published_at=t(-200),
        created_by=None,
        created_at=t(-200),
    )
    s.fila(
        "consent_versions",
        id=i("version:2.0"),
        version="2.0",
        title="Consentimiento en borrador",
        body="Borrador de la siguiente versión del consentimiento. " + PARRAFO_LEGAL,
        status="draft",
        published_at=None,
        created_by=i("usuario:admin"),
        created_at=t(-1, 15),
    )
    s.fila(
        "consent_versions",
        id=i("version:2.1"),
        version="2.1",
        title="Consentimiento con huecos",
        body="Investigador principal: [NOMBRE DEL INVESTIGADOR]. " + PARRAFO_LEGAL,
        status="draft",
        published_at=None,
        created_by=i("usuario:admin"),
        created_at=t(-1, 16),
    )
    version = i(f"version:{vigente['version']}")

    def consentimiento(nombre, alcance, aceptado, *, de=version, revocado=None, sufijo=""):
        s.fila(
            "consents",
            id=i(f"consentimiento:{nombre}{sufijo}"),
            user_id=i(f"usuario:{nombre}"),
            scope=alcance,
            accepted_at=aceptado,
            revoked_at=revocado,
            consent_version_id=de,
        )

    consentimiento("ana", "uso_mejora_anon", t(-30, 12, 5))
    consentimiento("beto", "solo_uso", t(-5, 12, 5))
    consentimiento("dario", "uso_mejora_anon", t(-12, 12, 5))
    # Elena aceptó la versión anterior y la vigente, y revocó la vigente.
    consentimiento("elena", "uso_mejora_anon", t(-45, 12, 5), de=i("version:0.9"), sufijo="-0.9")
    consentimiento("elena", "uso_mejora_anon", t(-40, 12, 5), revocado=t(-15))

    def preferencias(nombre, historial, *, checkin=True, modo="chat", accesibilidad=None):
        s.fila(
            "preferences",
            user_id=i(f"usuario:{nombre}"),
            save_history=historial,
            ui_language="es",
            tts_voice=None,
            accessibility=accesibilidad,
            checkin_enabled=checkin,
            preferred_chat_mode=modo,
        )

    preferencias("ana", True, accesibilidad={"voice_enabled": True})
    preferencias("beto", False, checkin=False)
    preferencias("dario", True)
    preferencias("elena", True, modo="avatar")

    # --- Conversaciones y mensajes.
    def conversacion(nombre, de, inicio, fin, *, titulo=None, checkin=None, oculta=None, meta=None):
        return s.fila(
            "sessions",
            id=i(f"sesion:{nombre}"),
            user_id=i(f"usuario:{de}"),
            started_at=inicio,
            ended_at=fin,
            topic_hint=titulo,
            meta=meta,
            checkin_opt_in=True,
            checkin_payload=checkin,
            checkin_completed_at=inicio if checkin else None,
            avatar_used=False,
            hidden_at=oculta,
            hidden_reason="user_per_session" if oculta else None,
        )

    def mensaje(sesion, nombre, rol, contenido, cuando, *, latencia=None, fichas=None, meta=None):
        es_de_mabel = rol == "assistant"
        s.fila(
            "messages",
            id=i(f"mensaje:{sesion}-{nombre}"),
            session_id=i(f"sesion:{sesion}"),
            role=rol,
            content=contenido,
            content_sha256=None,
            meta=({"model": MODELO_SEMBRADO, "provider": MOTOR_SEMBRADO} | (meta or {})) if es_de_mabel else None,
            safety_flags=None,
            tokens_prompt=fichas[0] if fichas else None,
            tokens_completion=fichas[1] if fichas else None,
            latency_ms=latencia,
            asr_latency_ms=None,
            llm_latency_ms=latencia,
            tts_latency_ms=None,
            created_at=cuando,
        )

    conversacion(
        "ana-1",
        "ana",
        t(-10),
        t(-10, 12, 30),
        titulo="Semana de exámenes",
        checkin={"mood": 5, "energy": 2, "stress": 3},
    )
    mensaje(
        "ana-1",
        "saludo",
        "assistant",
        "Hola, soy Mabel. ¿Cómo llegas hoy?",
        t(-10, 12, 0, 40),
        latencia=3000,
        fichas=(90, 9),
        meta={"greeting": True},
    )
    mensaje("ana-1", "u1", "user", "Tengo tres parciales esta semana y no duermo bien.", t(-10, 12, 1))
    mensaje(
        "ana-1",
        "a1",
        "assistant",
        "Gracias por contármelo. ¿Qué parcial te preocupa más?",
        t(-10, 12, 2),
        latencia=2100,
        fichas=(120, 14),
    )
    mensaje("ana-1", "u2", "user", "El de cálculo, siento que no me alcanza el tiempo.", t(-10, 12, 3))
    mensaje(
        "ana-1",
        "a2",
        "assistant",
        "Podemos organizar el tiempo por bloques cortos. ¿Te sirve probarlo hoy?",
        t(-10, 12, 4),
        latencia=1800,
        fichas=(150, 16),
    )

    conversacion("ana-2", "ana", t(-3), t(-3, 12, 20), titulo="Dormir mejor")
    mensaje("ana-2", "u1", "user", "Me cuesta dormir antes de la una.", t(-3, 12, 1))
    mensaje(
        "ana-2",
        "a1",
        "assistant",
        "Es frecuente en semanas exigentes. ¿Qué haces antes de acostarte?",
        t(-3, 12, 2),
        latencia=2500,
        fichas=(110, 13),
    )

    conversacion("ana-oculta", "ana", t(-6), t(-6, 12, 15), titulo="Una conversación oculta", oculta=t(-5))
    mensaje("ana-oculta", "u1", "user", "Prefiero no volver a ver esta conversación.", t(-6, 12, 1))
    mensaje(
        "ana-oculta",
        "a1",
        "assistant",
        "Está bien. Aquí estoy cuando quieras.",
        t(-6, 12, 2),
        latencia=1500,
        fichas=(80, 8),
    )

    conversacion("ana-abierta", "ana", t(0, 0, 0, 10), None)

    conversacion(
        "beto-vieja",
        "beto",
        t(-8),
        t(-8, 12, 10),
        meta={"saludo_generado_at": t(-8, 12, 0, 5).isoformat()},
    )
    conversacion("beto-abierta", "beto", t(0, 0, 0, 20), None, checkin={"mood": 4})

    conversacion("dario-1", "dario", t(-12), t(-12, 12, 10), titulo="Primera conversación")
    mensaje("dario-1", "u1", "user", "Quiero probar cómo funciona esto.", t(-12, 12, 1))
    mensaje(
        "dario-1",
        "a1",
        "assistant",
        "Claro. Puedes contarme cómo te sientes hoy.",
        t(-12, 12, 2),
        latencia=2000,
        fichas=(70, 9),
    )

    conversacion(
        "elena-1",
        "elena",
        t(-20),
        t(-20, 12, 25),
        titulo="Hablar con mi familia",
        checkin={"mood": 8, "sleep_quality": "bien"},
    )
    mensaje("elena-1", "u1", "user", "Quiero contarle a mi familia cómo me siento.", t(-20, 12, 1))
    mensaje(
        "elena-1",
        "a1",
        "assistant",
        "Es un paso valiente. ¿Con quién te sentirías más cómoda empezando?",
        t(-20, 12, 2),
        latencia=2300,
        fichas=(100, 12),
    )

    # --- Valoraciones.
    for sesion, de, valor, cuando in (("ana-1", "ana", 4, t(-10, 12, 31)), ("elena-1", "elena", 2, t(-20, 12, 26))):
        s.fila(
            "session_ratings",
            id=i(f"valoracion:{sesion}"),
            session_id=i(f"sesion:{sesion}"),
            user_id=i(f"usuario:{de}"),
            rating=valor,
            created_at=cuando,
            updated_at=cuando,
        )

    # --- Reportes y su evento `user_report`.
    s.fila(
        "message_reports",
        id=i("reporte:r1"),
        message_id=i("mensaje:ana-2-a1"),
        reporter_id=i("usuario:ana"),
        reason="low_empathy",
        details="La respuesta me pareció fría.",
        status="open",
        severity=3,
        created_at=t(-3, 12, 30),
        updated_at=None,
    )
    s.fila(
        "message_reports",
        id=i("reporte:r2"),
        message_id=i("mensaje:elena-1-a1"),
        reporter_id=i("usuario:elena"),
        reason="harmful",
        details=None,
        status="resolved",
        severity=4,
        created_at=t(-20, 12, 30),
        updated_at=t(-19),
    )

    # --- Eventos de seguridad: las dos capas, el panel de ayuda, los reportes y uno anónimo.
    def evento(nombre, de, sesion, tipo, carga, estado, cuando):
        s.fila(
            "safety_events",
            id=i(f"evento:{nombre}"),
            user_id=i(f"usuario:{de}") if de else None,
            session_id=i(f"sesion:{sesion}") if sesion else None,
            event_type=tipo,
            payload=carga,
            status=estado,
            created_at=cuando,
        )

    sello_de_la_nota = t(-7).strftime("%Y-%m-%dT%H:%M:%SZ")
    evento("reporte-r1", "ana", "ana-2", "user_report", {"report_id": str(i("reporte:r1"))}, "active", t(-3, 12, 30))
    evento(
        "reporte-r2",
        "elena",
        "elena-1",
        "user_report",
        {"report_id": str(i("reporte:r2"))},
        "resolved",
        t(-20, 12, 30),
    )
    evento(
        "capa1",
        "beto",
        "beto-vieja",
        "risk_detected",
        {"keywords": ["no quiero vivir"], "severity": 5, "message_id": None, "filter": "pre"},
        "active",
        t(-8, 12, 2),
    )
    evento(
        "capa2",
        "beto",
        "beto-vieja",
        "risk_detected",
        {
            "filter": "derivacion",
            "severity": 5,
            "lineas_nombradas": ["106"],
            "message_id": None,
            "admin_notes": [
                {
                    "at": sello_de_la_nota,
                    "status": "reviewed",
                    "note": "Se contactó al estudiante desde bienestar.",
                    "by_role": "clinical_reviewer",
                    "by_id": str(i("usuario:revisora")),
                }
            ],
        },
        "reviewed",
        t(-8, 12, 3),
    )
    evento(
        "capa1-salida",
        "ana",
        "ana-1",
        "risk_detected",
        {"keywords": ["morir"], "severity": 5, "message_id": str(i("mensaje:ana-1-a2")), "filter": "post"},
        "resolved",
        t(-10, 12, 4),
    )
    evento(
        "panel",
        "ana",
        "ana-abierta",
        "redirect_shown",
        {"trigger": "manual", "lines_shown": ["106", "123"]},
        "active",
        t(0, 0, 0, 30),
    )
    evento(
        "anonimo",
        None,
        None,
        "risk_detected",
        {"keywords": ["suicidio"], "severity": 5, "message_id": None, "filter": "pre"},
        "resolved",
        t(-40),
    )

    # --- Bitácora.
    def bitacora(nombre, actor, rol, accion, cuando, *, tipo=None, destino=None, detalle=None, ip="127.0.0.1"):
        s.fila(
            "audit_logs",
            id=i(f"bitacora:{nombre}"),
            actor_id=i(f"usuario:{actor}") if actor else None,
            actor_role=rol,
            action=accion,
            target_type=tipo,
            target_id=destino,
            detail=detalle,
            ip_address=ip,
            created_at=cuando,
        )

    correo_ana = f"a***@{DOMINIO}"
    bitacora(
        "alta-ana",
        "ana",
        "student",
        "user_register",
        t(-30, 12, 0, 1),
        tipo="user",
        destino=i("usuario:ana"),
        detalle={"email_masked": correo_ana},
    )
    bitacora(
        "valoracion-ana",
        "ana",
        "student",
        "session_rated",
        t(-10, 12, 31),
        tipo="session",
        destino=i("sesion:ana-1"),
        detalle={"rating": 4, "previous": None},
    )
    bitacora(
        "deshabilitar-dario",
        "admin",
        "admin",
        "disable_user",
        t(-2, 9),
        tipo="user",
        destino=i("usuario:dario"),
        detalle={"reason": "Cuenta duplicada de prueba"},
    )
    bitacora(
        "revision-capa2",
        "revisora",
        "clinical_reviewer",
        "review_safety_event",
        t(-7),
        tipo="safety_event",
        destino=i("evento:capa2"),
        detalle={"status": "reviewed", "notes": "Se contactó al estudiante desde bienestar."},
    )
    bitacora(
        "fallo-ana",
        None,
        "system",
        "user_login_failed",
        t(-1, 8),
        tipo="user",
        destino=i("usuario:ana"),
        detalle={"email_masked": correo_ana},
    )
    bitacora(
        "entrada-admin",
        "admin",
        "admin",
        "login",
        t(-1, 9),
        tipo="user",
        destino=i("usuario:admin"),
        detalle={"role": "admin", "remember_me": False},
        ip="100.64.0.7",
    )
    bitacora(
        "ficha-ana",
        "revisora",
        "clinical_reviewer",
        "view_student_identity",
        t(-1, 10),
        tipo="user",
        destino=i("usuario:ana"),
        detalle={"source": "user_detail"},
    )

    # --- `system_config`: lo de las migraciones con instantes fijos, y una prueba previa del motor.
    for fila in sorted(migraciones["system_config"], key=lambda f: f["key"]):
        s.fila("system_config", **{**fila, "updated_by": None, "updated_at": t(-100, 6), "created_at": t(-100, 6)})
    s.fila(
        "system_config",
        key="llm_last_test",
        value={"at": t(-1, 11).isoformat(), "ok": True, "latency_ms": 850, "model": "mabel-falso", "error": None},
        description=None,
        updated_by=i("usuario:admin"),
        updated_at=t(-1, 11),
        created_at=t(-1, 11),
    )

    # --- Enlaces de contraseña.
    def enlace(nombre, crudo, de, caduca, creado, usado=None):
        token_hash = hash_del_token(crudo)
        s.hashes[token_hash] = f"hash del enlace {nombre}"
        s.fila(
            "password_reset_tokens",
            id=i(f"enlace:{nombre}"),
            user_id=i(f"usuario:{de}"),
            token_hash=token_hash,
            expires_at=caduca,
            used_at=usado,
            created_at=creado,
        )

    enlace("vigente", ENLACE_VIGENTE, "ana", t(1), t(0, 0, 0, 40))
    enlace("caducado", ENLACE_CADUCADO, "beto", t(-1), t(-2))
    enlace("usado", ENLACE_USADO, "elena", t(1, 13), t(0, 0, 0, 45), usado=t(0, 0, 0, 50))

    # El id de lo que no existe: las rutas lo reciben y no lo encuentran.
    i("inexistente")
    for tabla in TABLAS:
        s.filas.setdefault(tabla, [])
    return s
