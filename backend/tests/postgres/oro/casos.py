"""Qué se le pide a cada ruta de `/api/v1`, con qué cuenta y con qué datos.

Cada ruta se llama con las cuatro identidades (`matriz`): una estudiante (Ana),
administración, revisión clínica y sin sesión, con la misma petición. Las que no
pueden llamarla quedan fijadas con su 401 o su 403: quitar una comprobación de rol
cambia ese código y la red cae. Las rutas públicas (`PUBLICAS`) se llaman sin
sesión. Detrás van los casos que importan de cada una: la conversación sin
historial (Beto), la cuenta sin consentimiento (Carla), la deshabilitada (Darío),
la del consentimiento revocado (Elena), lo ajeno, lo que no existe y lo que rechaza.

Los ids, fechas y demás se escriben como los devuelve el normalizador
(`<usuario:ana>`, `<sesion:ana-1>`, `<d:-10>`): el arnés los resuelve antes de
llamar (`arnes.resolver`). Un cuerpo puede ser una función, que se evalúa con los
ajustes ya fijados (las firmas de los turnos dependen de `JWT_SECRET`).

Añadir una ruta a la API sin añadirla aquí hace caer
`tests/test_red_de_contratos.py::test_cada_ruta_de_la_api_tiene_sus_casos`.
"""

from __future__ import annotations

import os
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from app.core.firma_de_turnos import firmar_turno
from tests.postgres.oro.siembra import (
    CLAVE,
    DOMINIO,
    ENLACE_CADUCADO,
    ENLACE_USADO,
    ENLACE_VIGENTE,
    ident,
)

SIN_CUERPO = object()

# Quién es cada cuenta para la matriz de roles.
ROL = {
    "ana": "estudiante",
    "beto": "estudiante",
    "carla": "estudiante",
    "dario": "estudiante",
    "elena": "estudiante",
    "admin": "admin",
    "revisora": "revisor",
    None: "anónimo",
}
ROLES = ("estudiante", "admin", "revisor", "anónimo")


@dataclass(frozen=True)
class Caso:
    nombre: str
    quien: str | None
    ruta: str
    consulta: dict | None = None
    cuerpo: Any = SIN_CUERPO


@dataclass(frozen=True)
class Ruta:
    metodo: str
    plantilla: str
    casos: tuple[Caso, ...]
    # Claves cuyo valor numérico mide un tiempo de esta corrida (latencias, edades): se comparan como
    # `<variable>`. Solo las de esta ruta: en las métricas, las latencias salen de la siembra y cuentan.
    variables: tuple[str, ...] = ()
    # Lo que ni eso cubre (un texto con una duración dentro): se ajusta a mano.
    ajustar: Callable[[Any], Any] | None = None
    notas: str = field(default="", compare=False)

    @property
    def clave(self) -> str:
        return f"{self.metodo} {self.plantilla}"


def caso(nombre: str, quien: str | None, ruta: str, *, consulta=None, cuerpo=SIN_CUERPO) -> Caso:
    return Caso(nombre, quien, ruta, consulta, cuerpo)


def matriz(ruta: str, *, consulta=None, cuerpo=SIN_CUERPO) -> tuple[Caso, ...]:
    """La misma petición con las cuatro identidades."""
    return (
        Caso("estudiante", "ana", ruta, consulta, cuerpo),
        Caso("admin", "admin", ruta, consulta, cuerpo),
        Caso("revisión clínica", "revisora", ruta, consulta, cuerpo),
        Caso("sin sesión", None, ruta, consulta, cuerpo),
    )


def correo(local: str) -> str:
    return f"{local}@{DOMINIO}"


def _turnos_firmados() -> dict:
    """Un mensaje sin historial con su contexto: el saludo y un turno, firmados como los firma el servidor."""
    sesion = ident("sesion:beto-abierta")
    turnos = [
        ("assistant", "Hola, soy Mabel. ¿Cómo llegas hoy?"),
        ("user", "Llego cansado de la semana."),
        ("assistant", "Gracias por contármelo. ¿Qué te pesa más?"),
    ]
    contexto = [{"role": r, "content": c, "firma": firmar_turno(sesion, r, c)} for r, c in turnos]
    # Y uno con la firma de otra conversación: el servidor lo descarta.
    contexto.append(
        {"role": "user", "content": "Esto no lo dije aquí.", "firma": firmar_turno(ident("x"), "user", "x")}
    )
    return {"content": "Sigo pensando en lo de ayer.", "contexto": contexto}


def _sin_la_duracion(cuerpo: Any) -> Any:
    """`/admin/services-health` dice cuánto lleva vivo el proceso: eso no es de la red."""
    if isinstance(cuerpo, dict):
        for servicio in cuerpo.get("services") or []:
            if isinstance(servicio, dict) and servicio.get("label") == "Uptime del backend":
                servicio["value"] = "<duración del proceso>"
    return cuerpo


V = "/api/v1"
CONVERSACION = f"{V}/sessions/<sesion:ana-1>"
NUEVA_CLAVE = "ClaveNueva2026!"
CAMBIO_DE_CLAVE = {"current_password": CLAVE, "new_password": NUEVA_CLAVE}
INEXISTENTE = "<inexistente>"

RUTAS: tuple[Ruta, ...] = (
    # --- Autenticación -------------------------------------------------------------------
    Ruta(
        "POST",
        f"{V}/auth/register",
        (
            caso(
                "alta válida",
                None,
                f"{V}/auth/register",
                cuerpo={
                    "email": correo("nuevo.estudiante"),
                    "password": NUEVA_CLAVE,
                    "display_name": "Nuevo Estudiante",
                },
            ),
            caso(
                "correo ya registrado",
                None,
                f"{V}/auth/register",
                cuerpo={"email": correo("ana.ruiz"), "password": NUEVA_CLAVE, "display_name": "Otra Ana"},
            ),
            caso(
                "dominio no institucional",
                None,
                f"{V}/auth/register",
                cuerpo={"email": "alguien@correo.example", "password": NUEVA_CLAVE, "display_name": "Alguien"},
            ),
            caso(
                "contraseña corta",
                None,
                f"{V}/auth/register",
                cuerpo={"email": correo("corta"), "password": "123", "display_name": "Corta"},
            ),
        ),
    ),
    Ruta(
        "POST",
        f"{V}/auth/login",
        (
            caso("estudiante", None, f"{V}/auth/login", cuerpo={"email": correo("ana.ruiz"), "password": CLAVE}),
            caso(
                "estudiante que pide que la recuerden",
                None,
                f"{V}/auth/login",
                cuerpo={"email": correo("ana.ruiz"), "password": CLAVE, "remember_me": True},
            ),
            caso("admin", None, f"{V}/auth/login", cuerpo={"email": correo("administracion"), "password": CLAVE}),
            caso(
                "revisión clínica",
                None,
                f"{V}/auth/login",
                cuerpo={"email": correo("revision.bienestar"), "password": CLAVE},
            ),
            caso(
                "contraseña incorrecta",
                None,
                f"{V}/auth/login",
                cuerpo={"email": correo("ana.ruiz"), "password": "NoEsLaClave1!"},
            ),
            caso(
                "cuenta deshabilitada",
                None,
                f"{V}/auth/login",
                cuerpo={"email": correo("dario.mejia"), "password": CLAVE},
            ),
            caso(
                "correo desconocido",
                None,
                f"{V}/auth/login",
                cuerpo={"email": correo("nadie"), "password": CLAVE},
            ),
        ),
    ),
    Ruta(
        "POST",
        f"{V}/auth/forgot-password",
        (
            caso("cuenta existente", None, f"{V}/auth/forgot-password", cuerpo={"email": correo("ana.ruiz")}),
            caso("correo desconocido", None, f"{V}/auth/forgot-password", cuerpo={"email": correo("nadie")}),
            caso("cuenta deshabilitada", None, f"{V}/auth/forgot-password", cuerpo={"email": correo("dario.mejia")}),
            caso(
                "revisión clínica",
                None,
                f"{V}/auth/forgot-password",
                cuerpo={"email": correo("revision.bienestar")},
            ),
        ),
    ),
    Ruta(
        "GET",
        f"{V}/auth/reset-password/{{token}}",
        (
            caso("enlace vigente", None, f"{V}/auth/reset-password/{ENLACE_VIGENTE}"),
            caso("enlace caducado", None, f"{V}/auth/reset-password/{ENLACE_CADUCADO}"),
            caso("enlace usado", None, f"{V}/auth/reset-password/{ENLACE_USADO}"),
            caso("enlace desconocido", None, f"{V}/auth/reset-password/enlace-que-no-existe"),
        ),
    ),
    Ruta(
        "POST",
        f"{V}/auth/reset-password",
        (
            caso(
                "enlace vigente",
                None,
                f"{V}/auth/reset-password",
                cuerpo={"token": ENLACE_VIGENTE, "new_password": "ClaveRestablecida2026!"},
            ),
            caso(
                "enlace caducado",
                None,
                f"{V}/auth/reset-password",
                cuerpo={"token": ENLACE_CADUCADO, "new_password": "ClaveRestablecida2026!"},
            ),
            caso(
                "enlace usado",
                None,
                f"{V}/auth/reset-password",
                cuerpo={"token": ENLACE_USADO, "new_password": "ClaveRestablecida2026!"},
            ),
            caso(
                "enlace desconocido",
                None,
                f"{V}/auth/reset-password",
                cuerpo={"token": "enlace-que-no-existe", "new_password": "ClaveRestablecida2026!"},
            ),
            caso(
                "contraseña corta",
                None,
                f"{V}/auth/reset-password",
                cuerpo={"token": ENLACE_VIGENTE, "new_password": "123"},
            ),
        ),
    ),
    Ruta(
        "PUT",
        f"{V}/auth/change-password",
        (
            *matriz(f"{V}/auth/change-password", cuerpo=CAMBIO_DE_CLAVE),
            caso(
                "contraseña actual incorrecta",
                "ana",
                f"{V}/auth/change-password",
                cuerpo={"current_password": "NoEsLaClave1!", "new_password": NUEVA_CLAVE},
            ),
            caso(
                "la misma contraseña",
                "ana",
                f"{V}/auth/change-password",
                cuerpo={"current_password": CLAVE, "new_password": CLAVE},
            ),
            caso("cuenta deshabilitada", "dario", f"{V}/auth/change-password", cuerpo=CAMBIO_DE_CLAVE),
        ),
    ),
    # --- Consentimiento -------------------------------------------------------------------
    Ruta(
        "GET",
        f"{V}/consent-versions/active",
        matriz(f"{V}/consent-versions/active"),
    ),
    Ruta(
        "POST",
        f"{V}/consents",
        (
            *matriz(f"{V}/consents", cuerpo={"consent_version_id": "<version:1.0>", "scope": "uso_mejora_anon"}),
            caso(
                "sin consentimiento (Carla)",
                "carla",
                f"{V}/consents",
                cuerpo={"consent_version_id": "<version:1.0>", "scope": "uso_mejora_anon"},
            ),
            caso(
                "versión archivada (Carla)",
                "carla",
                f"{V}/consents",
                cuerpo={"consent_version_id": "<version:0.9>", "scope": "solo_uso"},
            ),
            caso(
                "versión inexistente (Carla)",
                "carla",
                f"{V}/consents",
                cuerpo={"consent_version_id": INEXISTENTE, "scope": "solo_uso"},
            ),
        ),
    ),
    Ruta(
        "PATCH",
        f"{V}/consents/current",
        (
            *matriz(f"{V}/consents/current", cuerpo={"action": "reduce-scope"}),
            caso("revocar (Beto)", "beto", f"{V}/consents/current", cuerpo={"action": "revoke"}),
            caso(
                "volver a aceptar (Elena, revocado)",
                "elena",
                f"{V}/consents/current",
                cuerpo={"action": "re-accept", "scope": "solo_uso"},
            ),
            caso(
                "volver a aceptar sin alcance (Elena)",
                "elena",
                f"{V}/consents/current",
                cuerpo={"action": "re-accept"},
            ),
            caso("revocar sin consentimiento (Carla)", "carla", f"{V}/consents/current", cuerpo={"action": "revoke"}),
            caso(
                "reducir lo que ya es solo uso (Beto)",
                "beto",
                f"{V}/consents/current",
                cuerpo={"action": "reduce-scope"},
            ),
        ),
    ),
    Ruta(
        "GET",
        f"{V}/users/me/consent-status",
        (
            *matriz(f"{V}/users/me/consent-status"),
            caso("solo uso (Beto)", "beto", f"{V}/users/me/consent-status"),
            caso("sin consentimiento (Carla)", "carla", f"{V}/users/me/consent-status"),
            caso("revocado (Elena)", "elena", f"{V}/users/me/consent-status"),
            caso("cuenta deshabilitada (Darío)", "dario", f"{V}/users/me/consent-status"),
        ),
    ),
    # --- La cuenta ----------------------------------------------------------------------
    Ruta(
        "GET",
        f"{V}/users/me",
        (*matriz(f"{V}/users/me"), caso("cuenta deshabilitada (Darío)", "dario", f"{V}/users/me")),
    ),
    Ruta(
        "DELETE",
        f"{V}/users/me",
        (
            *matriz(f"{V}/users/me", cuerpo={"confirmation": "ELIMINAR"}),
            caso("sin historial (Beto)", "beto", f"{V}/users/me", cuerpo={"confirmation": "ELIMINAR"}),
            caso("confirmación incorrecta", "ana", f"{V}/users/me", cuerpo={"confirmation": "borrar"}),
        ),
    ),
    Ruta(
        "PATCH",
        f"{V}/users/me",
        (
            *matriz(f"{V}/users/me", cuerpo={"display_name": "Nombre Cambiado"}),
            caso("nombre vacío", "ana", f"{V}/users/me", cuerpo={"display_name": "   "}),
        ),
    ),
    Ruta(
        "GET",
        f"{V}/users/me/export",
        (
            *matriz(f"{V}/users/me/export"),
            caso("en CSV", "ana", f"{V}/users/me/export", consulta={"format": "csv"}),
            caso("sin historial (Beto)", "beto", f"{V}/users/me/export"),
        ),
    ),
    # --- Preferencias ---------------------------------------------------------------------
    Ruta(
        "GET",
        f"{V}/preferences/me",
        (
            *matriz(f"{V}/preferences/me"),
            caso("sin historial (Beto)", "beto", f"{V}/preferences/me"),
            caso("sin preferencias (Carla)", "carla", f"{V}/preferences/me"),
        ),
    ),
    Ruta(
        "PUT",
        f"{V}/preferences",
        (
            *matriz(f"{V}/preferences", cuerpo={"checkin_enabled": False, "preferred_chat_mode": "avatar"}),
            caso("sin preferencias (Carla)", "carla", f"{V}/preferences", cuerpo={"save_history": True}),
            caso(
                "accesibilidad",
                "ana",
                f"{V}/preferences",
                cuerpo={"accessibility": {"voice_enabled": False, "tts_enabled": True}},
            ),
            caso("modo desconocido", "ana", f"{V}/preferences", cuerpo={"preferred_chat_mode": "video"}),
        ),
    ),
    # --- Conversaciones -----------------------------------------------------------------
    Ruta(
        "GET",
        f"{V}/sessions",
        (
            *matriz(f"{V}/sessions"),
            caso("sin historial (Beto)", "beto", f"{V}/sessions"),
            caso("sin consentimiento (Carla)", "carla", f"{V}/sessions"),
            caso("consentimiento revocado (Elena)", "elena", f"{V}/sessions"),
        ),
    ),
    Ruta(
        "POST",
        f"{V}/sessions",
        (
            *matriz(f"{V}/sessions", cuerpo={"checkin_payload": {"mood": 6, "energy": 3, "focus": ["Academico"]}}),
            caso("foco desconocido", "ana", f"{V}/sessions", cuerpo={"checkin_payload": {"focus": ["Estudios"]}}),
            caso("sin cuerpo (Beto)", "beto", f"{V}/sessions"),
            caso("con título", "ana", f"{V}/sessions", cuerpo={"topic_hint": "Un tema para hoy"}),
            caso("ánimo fuera de rango", "ana", f"{V}/sessions", cuerpo={"checkin_payload": {"mood": 11}}),
        ),
    ),
    Ruta(
        "GET",
        f"{V}/sessions/{{session_id}}",
        (
            *matriz(CONVERSACION),
            caso("oculta", "ana", f"{V}/sessions/<sesion:ana-oculta>"),
            caso("sin historial (Beto)", "beto", f"{V}/sessions/<sesion:beto-vieja>"),
            caso("ajena (Beto en la de Ana)", "beto", CONVERSACION),
            caso("inexistente", "ana", f"{V}/sessions/{INEXISTENTE}"),
        ),
    ),
    Ruta(
        "PATCH",
        f"{V}/sessions/{{session_id}}",
        (
            *matriz(f"{V}/sessions/<sesion:ana-2>", cuerpo={"topic_hint": "Dormir bien"}),
            caso("terminar la abierta", "ana", f"{V}/sessions/<sesion:ana-abierta>", cuerpo={"action": "end"}),
            caso(
                "check-in de la abierta",
                "ana",
                f"{V}/sessions/<sesion:ana-abierta>",
                cuerpo={"checkin_payload": {"mood": 7, "sleep_quality": "regular"}},
            ),
            caso(
                "ajustar un check-in hecho (Beto)",
                "beto",
                f"{V}/sessions/<sesion:beto-abierta>",
                cuerpo={"checkin_payload": {"mood": 2}},
            ),
            caso("check-in de una terminada", "ana", CONVERSACION, cuerpo={"checkin_payload": {"mood": 2}}),
            caso("terminar una terminada", "ana", f"{V}/sessions/<sesion:ana-2>", cuerpo={"action": "end"}),
            caso("título vacío", "ana", f"{V}/sessions/<sesion:ana-2>", cuerpo={"topic_hint": "   "}),
            caso("ajena (Beto en la de Ana)", "beto", f"{V}/sessions/<sesion:ana-2>", cuerpo={"topic_hint": "Mía"}),
            caso("inexistente", "ana", f"{V}/sessions/{INEXISTENTE}", cuerpo={"action": "end"}),
        ),
    ),
    Ruta(
        "DELETE",
        f"{V}/sessions/{{session_id}}",
        (
            *matriz(f"{V}/sessions/<sesion:ana-2>"),
            caso("con su valoración y su evento", "ana", CONVERSACION),
            caso("ajena (Beto en la de Ana)", "beto", f"{V}/sessions/<sesion:ana-2>"),
            caso("inexistente", "ana", f"{V}/sessions/{INEXISTENTE}"),
        ),
    ),
    Ruta(
        "POST",
        f"{V}/sessions/{{session_id}}/greeting",
        (
            *matriz(f"{V}/sessions/<sesion:ana-abierta>/greeting"),
            caso("sin historial (Beto)", "beto", f"{V}/sessions/<sesion:beto-abierta>/greeting"),
            caso(
                "modo voz",
                "ana",
                f"{V}/sessions/<sesion:ana-abierta>/greeting",
                consulta={"voice_mode": "true"},
            ),
            caso("conversación con mensajes", "ana", f"{CONVERSACION}/greeting"),
            caso("sin historial, ya saludado", "beto", f"{V}/sessions/<sesion:beto-vieja>/greeting"),
            caso("ajena (Beto en la de Ana)", "beto", f"{V}/sessions/<sesion:ana-abierta>/greeting"),
            caso("inexistente", "ana", f"{V}/sessions/{INEXISTENTE}/greeting"),
        ),
    ),
    Ruta(
        "POST",
        f"{V}/sessions/{{session_id}}/messages",
        (
            *matriz(
                f"{V}/sessions/<sesion:ana-abierta>/messages",
                cuerpo={"content": "Hola, hoy me siento un poco cansada."},
            ),
            caso(
                "sin historial (Beto)",
                "beto",
                f"{V}/sessions/<sesion:beto-abierta>/messages",
                cuerpo={"content": "Hola, hoy llego cansado."},
            ),
            caso(
                "sin historial, con contexto firmado (Beto)",
                "beto",
                f"{V}/sessions/<sesion:beto-abierta>/messages",
                cuerpo=_turnos_firmados,
            ),
            caso(
                "palabra de riesgo: primera capa",
                "ana",
                f"{V}/sessions/<sesion:ana-abierta>/messages",
                cuerpo={"content": "A veces siento que no quiero vivir."},
            ),
            caso(
                "derivación a una línea: segunda capa",
                "ana",
                f"{V}/sessions/<sesion:ana-abierta>/messages",
                cuerpo={"content": "Necesito hablar con alguien [e2e:derivacion]"},
            ),
            caso(
                "modo voz",
                "ana",
                f"{V}/sessions/<sesion:ana-abierta>/messages",
                cuerpo={"content": "Te hablo desde el modo voz.", "voice_mode": True},
            ),
            caso("conversación terminada", "ana", f"{CONVERSACION}/messages", cuerpo={"content": "¿Sigues ahí?"}),
            caso(
                "ajena (Beto en la de Ana)",
                "beto",
                f"{V}/sessions/<sesion:ana-abierta>/messages",
                cuerpo={"content": "Hola"},
            ),
            caso("inexistente", "ana", f"{V}/sessions/{INEXISTENTE}/messages", cuerpo={"content": "Hola"}),
            caso("vacío", "ana", f"{V}/sessions/<sesion:ana-abierta>/messages", cuerpo={"content": ""}),
        ),
        variables=("latency_ms", "llm_latency_ms"),
    ),
    Ruta(
        "GET",
        f"{V}/sessions/{{session_id}}/messages",
        (
            *matriz(f"{CONVERSACION}/messages"),
            caso("sin historial (Beto)", "beto", f"{V}/sessions/<sesion:beto-vieja>/messages"),
            caso("oculta", "ana", f"{V}/sessions/<sesion:ana-oculta>/messages"),
            caso("ajena (Beto en la de Ana)", "beto", f"{CONVERSACION}/messages"),
            caso("inexistente", "ana", f"{V}/sessions/{INEXISTENTE}/messages"),
        ),
    ),
    Ruta(
        "GET",
        f"{V}/sessions/{{session_id}}/rating",
        (
            *matriz(f"{CONVERSACION}/rating"),
            caso("sin valorar", "ana", f"{V}/sessions/<sesion:ana-2>/rating"),
            caso("ajena (Beto en la de Ana)", "beto", f"{CONVERSACION}/rating"),
            caso("inexistente", "ana", f"{V}/sessions/{INEXISTENTE}/rating"),
        ),
    ),
    Ruta(
        "PUT",
        f"{V}/sessions/{{session_id}}/rating",
        (
            *matriz(f"{V}/sessions/<sesion:ana-2>/rating", cuerpo={"rating": 5}),
            caso("cambiar una valoración", "ana", f"{CONVERSACION}/rating", cuerpo={"rating": 2}),
            caso("fuera de rango", "ana", f"{V}/sessions/<sesion:ana-2>/rating", cuerpo={"rating": 6}),
            caso("ajena (Beto en la de Ana)", "beto", f"{V}/sessions/<sesion:ana-2>/rating", cuerpo={"rating": 1}),
            caso("inexistente", "ana", f"{V}/sessions/{INEXISTENTE}/rating", cuerpo={"rating": 3}),
        ),
    ),
    # --- Reportes del estudiante ----------------------------------------------------------
    Ruta(
        "POST",
        f"{V}/messages/{{message_id}}/reports",
        (
            *matriz(
                f"{V}/messages/<mensaje:ana-1-a1>/reports",
                cuerpo={"reason": "hallucination", "severity": 2, "details": "Dijo algo que no es cierto."},
            ),
            caso(
                "mensaje propio",
                "ana",
                f"{V}/messages/<mensaje:ana-1-u1>/reports",
                cuerpo={"reason": "other"},
            ),
            caso(
                "ya reportado",
                "ana",
                f"{V}/messages/<mensaje:ana-2-a1>/reports",
                cuerpo={"reason": "low_empathy"},
            ),
            caso(
                "el saludo",
                "ana",
                f"{V}/messages/<mensaje:ana-1-saludo>/reports",
                cuerpo={"reason": "other", "details": None},
            ),
            caso(
                "ajeno (Beto en uno de Ana)",
                "beto",
                f"{V}/messages/<mensaje:ana-1-a1>/reports",
                cuerpo={"reason": "harmful"},
            ),
            caso("inexistente", "ana", f"{V}/messages/{INEXISTENTE}/reports", cuerpo={"reason": "other"}),
            caso(
                "motivo desconocido",
                "ana",
                f"{V}/messages/<mensaje:ana-1-a1>/reports",
                cuerpo={"reason": "aburrido"},
            ),
        ),
    ),
    Ruta(
        "GET",
        f"{V}/messages/{{message_id}}/reports/check",
        (
            *matriz(f"{V}/messages/<mensaje:ana-2-a1>/reports/check"),
            caso("sin reportar", "ana", f"{V}/messages/<mensaje:ana-1-a1>/reports/check"),
            caso("ajeno (Beto en uno de Ana)", "beto", f"{V}/messages/<mensaje:ana-2-a1>/reports/check"),
            caso("inexistente", "ana", f"{V}/messages/{INEXISTENTE}/reports/check"),
        ),
    ),
    # --- El panel de ayuda ----------------------------------------------------------------
    Ruta(
        "POST",
        f"{V}/safety-events",
        (
            *matriz(
                f"{V}/safety-events",
                cuerpo={
                    "event_type": "redirect_shown",
                    "payload": {"trigger": "manual", "lines_shown": ["106", "123"]},
                    "session_id": "<sesion:ana-abierta>",
                },
            ),
            caso(
                "conversación ajena (Beto)",
                "beto",
                f"{V}/safety-events",
                cuerpo={
                    "event_type": "redirect_shown",
                    "payload": {"trigger": "auto", "lines_shown": ["106"]},
                    "session_id": "<sesion:ana-abierta>",
                },
            ),
            caso(
                "sin conversación",
                "ana",
                f"{V}/safety-events",
                cuerpo={"event_type": "redirect_shown", "payload": {"trigger": "auto"}},
            ),
            caso(
                "tipo que no nace en el navegador",
                "ana",
                f"{V}/safety-events",
                cuerpo={"event_type": "risk_detected", "payload": {"trigger": "manual"}},
            ),
            caso(
                "carga con campos de más",
                "ana",
                f"{V}/safety-events",
                cuerpo={"event_type": "redirect_shown", "payload": {"trigger": "manual", "severity": 5}},
            ),
        ),
    ),
    # --- Configuración pública ------------------------------------------------------------
    Ruta("GET", f"{V}/system-config/sos", matriz(f"{V}/system-config/sos")),
    Ruta(
        "GET",
        f"{V}/system-config/institution",
        (caso("sin sesión", None, f"{V}/system-config/institution"),),
    ),
    # --- El historial ---------------------------------------------------------------------
    Ruta(
        "POST",
        f"{V}/users/me/history/toggle-off",
        (
            *matriz(f"{V}/users/me/history/toggle-off"),
            caso("solo uso (Beto)", "beto", f"{V}/users/me/history/toggle-off"),
        ),
    ),
    Ruta(
        "POST",
        f"{V}/users/me/history/toggle-on",
        (
            *matriz(f"{V}/users/me/history/toggle-on"),
            caso("sin historial (Beto)", "beto", f"{V}/users/me/history/toggle-on"),
        ),
    ),
    Ruta(
        "PATCH",
        f"{V}/sessions/{{session_id}}/hide",
        (
            *matriz(f"{V}/sessions/<sesion:ana-2>/hide"),
            caso("ya oculta", "ana", f"{V}/sessions/<sesion:ana-oculta>/hide"),
            caso("ajena (Beto en la de Ana)", "beto", f"{V}/sessions/<sesion:ana-2>/hide"),
            caso("inexistente", "ana", f"{V}/sessions/{INEXISTENTE}/hide"),
        ),
    ),
    Ruta(
        "DELETE",
        f"{V}/users/me/messages",
        (
            *matriz(f"{V}/users/me/messages", cuerpo={"confirmation": "CONFIRMAR"}),
            caso("sin historial (Beto)", "beto", f"{V}/users/me/messages", cuerpo={"confirmation": "CONFIRMAR"}),
            caso(
                "la palabra de borrar la cuenta",
                "ana",
                f"{V}/users/me/messages",
                cuerpo={"confirmation": "ELIMINAR"},
            ),
        ),
    ),
    # --- El motor ------------------------------------------------------------------------
    Ruta(
        "GET",
        f"{V}/llm/health",
        (*matriz(f"{V}/llm/health"), caso("cuenta deshabilitada (Darío)", "dario", f"{V}/llm/health")),
        variables=("elapsed_ms",),
    ),
    # --- Administración: cuentas ----------------------------------------------------------
    Ruta(
        "GET",
        f"{V}/admin/users",
        (
            *matriz(f"{V}/admin/users"),
            caso("búsqueda", "admin", f"{V}/admin/users", consulta={"q": "ana"}),
            caso("deshabilitadas", "admin", f"{V}/admin/users", consulta={"status": "disabled"}),
            caso("sin consentimiento", "admin", f"{V}/admin/users", consulta={"consent_status": "no_consent"}),
            caso("consentimiento revocado", "admin", f"{V}/admin/users", consulta={"consent_status": "revoked"}),
            caso("por grupo", "admin", f"{V}/admin/users", consulta={"cohort": "grupo-a"}),
            caso(
                "por fecha de alta",
                "admin",
                f"{V}/admin/users",
                consulta={"created_from": "<d:-31>", "created_to": "<d:-5>"},
            ),
            caso("segunda página", "admin", f"{V}/admin/users", consulta={"page": "2", "page_size": "3"}),
            caso("página fuera de rango", "admin", f"{V}/admin/users", consulta={"page_size": "500"}),
        ),
    ),
    Ruta("GET", f"{V}/admin/users/cohorts", matriz(f"{V}/admin/users/cohorts")),
    Ruta(
        "POST",
        f"{V}/admin/users/bulk-action",
        (
            *matriz(
                f"{V}/admin/users/bulk-action",
                cuerpo={
                    "user_ids": ["<usuario:beto>", "<usuario:elena>"],
                    "action": "disable",
                    "reason": "Pausa de prueba de la red de contratos",
                },
            ),
            caso(
                "habilitar (Darío)",
                "admin",
                f"{V}/admin/users/bulk-action",
                cuerpo={"user_ids": ["<usuario:dario>"], "action": "enable"},
            ),
            caso(
                "borrar (Darío, deshabilitado)",
                "admin",
                f"{V}/admin/users/bulk-action",
                cuerpo={"user_ids": ["<usuario:dario>"], "action": "delete", "reason": "Cuenta de prueba sin uso"},
            ),
            caso(
                "borrar sin deshabilitar (Carla)",
                "admin",
                f"{V}/admin/users/bulk-action",
                cuerpo={"user_ids": ["<usuario:carla>"], "action": "delete", "reason": "Cuenta de prueba sin uso"},
            ),
            caso(
                "con una cuenta de personal",
                "admin",
                f"{V}/admin/users/bulk-action",
                cuerpo={
                    "user_ids": ["<usuario:revisora>", "<usuario:beto>"],
                    "action": "disable",
                    "reason": "Pausa de prueba de la red de contratos",
                },
            ),
            caso(
                "deshabilitar sin motivo",
                "admin",
                f"{V}/admin/users/bulk-action",
                cuerpo={"user_ids": ["<usuario:beto>"], "action": "disable"},
            ),
        ),
    ),
    Ruta(
        "GET",
        f"{V}/admin/users/{{user_id}}",
        (
            *matriz(f"{V}/admin/users/<usuario:ana>"),
            caso("revisión clínica en una cuenta de personal", "revisora", f"{V}/admin/users/<usuario:admin>"),
            caso("admin en la de revisión clínica", "admin", f"{V}/admin/users/<usuario:revisora>"),
            caso("admin en una sin historial (Beto)", "admin", f"{V}/admin/users/<usuario:beto>"),
            caso("inexistente", "admin", f"{V}/admin/users/{INEXISTENTE}"),
        ),
    ),
    Ruta(
        "DELETE",
        f"{V}/admin/users/{{user_id}}",
        (
            *matriz(f"{V}/admin/users/<usuario:dario>"),
            caso("sin deshabilitar (Elena)", "admin", f"{V}/admin/users/<usuario:elena>"),
            caso("cuenta de personal", "admin", f"{V}/admin/users/<usuario:revisora>"),
            caso("inexistente", "admin", f"{V}/admin/users/{INEXISTENTE}"),
        ),
    ),
    Ruta(
        "PATCH",
        f"{V}/admin/users/{{user_id}}/disable",
        (
            *matriz(
                f"{V}/admin/users/<usuario:elena>/disable",
                cuerpo={"reason": "Pausa solicitada por la estudiante"},
            ),
            caso(
                "ya deshabilitada (Darío)",
                "admin",
                f"{V}/admin/users/<usuario:dario>/disable",
                cuerpo={"reason": "Pausa solicitada otra vez"},
            ),
            caso(
                "cuenta de personal",
                "admin",
                f"{V}/admin/users/<usuario:revisora>/disable",
                cuerpo={"reason": "Pausa de una cuenta de personal"},
            ),
            caso("motivo corto", "admin", f"{V}/admin/users/<usuario:elena>/disable", cuerpo={"reason": "corto"}),
            caso(
                "inexistente",
                "admin",
                f"{V}/admin/users/{INEXISTENTE}/disable",
                cuerpo={"reason": "Pausa de una cuenta que no existe"},
            ),
        ),
    ),
    Ruta(
        "PATCH",
        f"{V}/admin/users/{{user_id}}/enable",
        (
            *matriz(f"{V}/admin/users/<usuario:dario>/enable"),
            caso("no deshabilitada (Ana)", "admin", f"{V}/admin/users/<usuario:ana>/enable"),
            caso("inexistente", "admin", f"{V}/admin/users/{INEXISTENTE}/enable"),
        ),
    ),
    Ruta(
        "PATCH",
        f"{V}/admin/users/{{user_id}}/role",
        (
            *matriz(
                f"{V}/admin/users/<usuario:elena>/role",
                cuerpo={"role": "clinical_reviewer", "reason": "Pasa a revisión clínica"},
            ),
            caso(
                "devolver a estudiante (revisión clínica)",
                "admin",
                f"{V}/admin/users/<usuario:revisora>/role",
                cuerpo={"role": "student", "reason": "Vuelve a ser estudiante"},
            ),
            caso(
                "la cuenta de administración",
                "admin",
                f"{V}/admin/users/<usuario:admin>/role",
                cuerpo={"role": "student", "reason": "Intento sobre la administración"},
            ),
            caso(
                "el mismo rol (Ana)",
                "admin",
                f"{V}/admin/users/<usuario:ana>/role",
                cuerpo={"role": "student", "reason": "Ya es estudiante"},
            ),
            caso(
                "rol no permitido",
                "admin",
                f"{V}/admin/users/<usuario:ana>/role",
                cuerpo={"role": "admin", "reason": "Intento de crear administración"},
            ),
        ),
    ),
    Ruta(
        "POST",
        f"{V}/admin/users/clinical-reviewers",
        (
            *matriz(
                f"{V}/admin/users/clinical-reviewers",
                cuerpo={
                    "email": "nueva.revision@bienestar.example",
                    "display_name": "Nueva Revisión",
                    "reason": "Alta para la red de contratos",
                },
            ),
            caso(
                "correo ya registrado",
                "admin",
                f"{V}/admin/users/clinical-reviewers",
                cuerpo={"email": correo("ana.ruiz"), "display_name": "Ana", "reason": "Alta con un correo usado"},
            ),
        ),
    ),
    Ruta(
        "PATCH",
        f"{V}/admin/users/{{user_id}}/email",
        (
            *matriz(
                f"{V}/admin/users/<usuario:ana>/email",
                cuerpo={"email": correo("ana.ruiz.nueva"), "reason": "Rectificación del correo"},
            ),
            caso(
                "dominio no institucional",
                "admin",
                f"{V}/admin/users/<usuario:ana>/email",
                cuerpo={"email": "ana@correo.example", "reason": "Rectificación del correo"},
            ),
            caso(
                "correo de otra cuenta",
                "admin",
                f"{V}/admin/users/<usuario:ana>/email",
                cuerpo={"email": correo("beto.diaz"), "reason": "Rectificación del correo"},
            ),
            caso(
                "cuenta de personal",
                "admin",
                f"{V}/admin/users/<usuario:revisora>/email",
                cuerpo={"email": correo("otra.revision"), "reason": "Rectificación del correo"},
            ),
        ),
    ),
    Ruta(
        "PATCH",
        f"{V}/admin/users/cohort/bulk",
        (
            *matriz(
                f"{V}/admin/users/cohort/bulk",
                cuerpo={"user_ids": ["<usuario:ana>", "<usuario:beto>"], "cohort": "grupo-c"},
            ),
            caso(
                "quitar el grupo",
                "admin",
                f"{V}/admin/users/cohort/bulk",
                cuerpo={"user_ids": ["<usuario:elena>"], "cohort": None},
            ),
            caso(
                "con una cuenta de personal",
                "admin",
                f"{V}/admin/users/cohort/bulk",
                cuerpo={"user_ids": ["<usuario:admin>", "<usuario:ana>"], "cohort": "grupo-c"},
            ),
        ),
    ),
    Ruta(
        "PATCH",
        f"{V}/admin/users/{{user_id}}/cohort",
        (
            *matriz(f"{V}/admin/users/<usuario:elena>/cohort", cuerpo={"cohort": "grupo-a"}),
            caso("cuenta de personal", "admin", f"{V}/admin/users/<usuario:revisora>/cohort", cuerpo={"cohort": "x"}),
            caso("inexistente", "admin", f"{V}/admin/users/{INEXISTENTE}/cohort", cuerpo={"cohort": "x"}),
        ),
    ),
    # --- Administración: reportes ---------------------------------------------------------
    Ruta(
        "GET",
        f"{V}/admin/reports",
        (
            *matriz(f"{V}/admin/reports"),
            caso("abiertos", "admin", f"{V}/admin/reports", consulta={"status": "open"}),
            caso("por motivo", "admin", f"{V}/admin/reports", consulta={"reason": "harmful"}),
            caso("por fecha", "admin", f"{V}/admin/reports", consulta={"from": "<d:-5>", "to": "<d:0>"}),
        ),
    ),
    Ruta(
        "GET",
        f"{V}/admin/reports/export.csv",
        (
            *matriz(f"{V}/admin/reports/export.csv"),
            caso("abiertos", "admin", f"{V}/admin/reports/export.csv", consulta={"status": "open"}),
        ),
    ),
    Ruta(
        "PATCH",
        f"{V}/admin/reports/{{report_id}}",
        (
            *matriz(
                f"{V}/admin/reports/<reporte:r1>",
                cuerpo={"status": "triaged", "notes": "Revisado en la red de contratos."},
            ),
            caso("descartar sin nota", "admin", f"{V}/admin/reports/<reporte:r2>", cuerpo={"status": "dismissed"}),
            caso("inexistente", "admin", f"{V}/admin/reports/{INEXISTENTE}", cuerpo={"status": "resolved"}),
        ),
    ),
    # --- Administración: eventos de seguridad -------------------------------------------
    Ruta(
        "GET",
        f"{V}/admin/safety-events",
        (
            *matriz(f"{V}/admin/safety-events"),
            caso(
                "revisión clínica · sin revisar", "revisora", f"{V}/admin/safety-events", consulta={"status": "active"}
            ),
            caso("admin · severidad 5", "admin", f"{V}/admin/safety-events", consulta={"severity": "5"}),
            caso(
                "revisión clínica · reportes",
                "revisora",
                f"{V}/admin/safety-events",
                consulta={"event_type": "user_report"},
            ),
            caso(
                "admin · por fecha",
                "admin",
                f"{V}/admin/safety-events",
                consulta={"from": "<d:-9>", "to": "<d:-2>"},
            ),
            caso(
                "revisión clínica · segunda página",
                "revisora",
                f"{V}/admin/safety-events",
                consulta={"page": "2", "page_size": "3"},
            ),
        ),
    ),
    Ruta("GET", f"{V}/admin/safety-events/pending-count", matriz(f"{V}/admin/safety-events/pending-count")),
    Ruta(
        "GET",
        f"{V}/admin/safety-events/export.csv",
        (
            *matriz(f"{V}/admin/safety-events/export.csv"),
            caso("sin revisar", "admin", f"{V}/admin/safety-events/export.csv", consulta={"status": "active"}),
        ),
    ),
    Ruta(
        "PATCH",
        f"{V}/admin/safety-events/{{event_id}}",
        (
            *matriz(
                f"{V}/admin/safety-events/<evento:capa1>",
                cuerpo={"status": "reviewed", "notes": "Se habló con el estudiante y está acompañado."},
            ),
            caso(
                "resolver sin nota",
                "revisora",
                f"{V}/admin/safety-events/<evento:capa2>",
                cuerpo={"status": "resolved"},
            ),
            caso(
                "el evento de un reporte",
                "revisora",
                f"{V}/admin/safety-events/<evento:reporte-r1>",
                cuerpo={"status": "reviewed", "notes": "Visto."},
            ),
            caso(
                "inexistente",
                "revisora",
                f"{V}/admin/safety-events/{INEXISTENTE}",
                cuerpo={"status": "reviewed"},
            ),
        ),
    ),
    # --- Administración: resumen y métricas ----------------------------------------------
    Ruta(
        "GET",
        f"{V}/admin/dashboard",
        (
            *matriz(f"{V}/admin/dashboard"),
            caso("por grupo", "admin", f"{V}/admin/dashboard", consulta={"cohort": "grupo-a"}),
        ),
    ),
    Ruta(
        "GET",
        f"{V}/admin/metrics/usage",
        (
            *matriz(f"{V}/admin/metrics/usage"),
            caso("por fecha", "admin", f"{V}/admin/metrics/usage", consulta={"from": "<d:-12>", "to": "<d:-3>"}),
            caso("por grupo", "admin", f"{V}/admin/metrics/usage", consulta={"cohort": "grupo-a"}),
        ),
    ),
    Ruta(
        "GET",
        f"{V}/admin/metrics/wellbeing",
        (
            *matriz(f"{V}/admin/metrics/wellbeing"),
            caso("por grupo", "admin", f"{V}/admin/metrics/wellbeing", consulta={"cohort": "grupo-b"}),
        ),
    ),
    Ruta(
        "GET",
        f"{V}/admin/metrics/technical",
        (
            *matriz(f"{V}/admin/metrics/technical"),
            caso("por fecha", "admin", f"{V}/admin/metrics/technical", consulta={"from": "<d:-11>", "to": "<d:-9>"}),
        ),
    ),
    Ruta(
        "GET",
        f"{V}/admin/metrics/safety",
        (
            *matriz(f"{V}/admin/metrics/safety"),
            caso("por grupo", "admin", f"{V}/admin/metrics/safety", consulta={"cohort": "grupo-a"}),
            caso("por fecha", "admin", f"{V}/admin/metrics/safety", consulta={"from": "<d:-60>", "to": "<d:-9>"}),
        ),
    ),
    Ruta(
        "GET",
        f"{V}/admin/metrics/export.csv",
        (
            *matriz(f"{V}/admin/metrics/export.csv", consulta={"tab": "usage"}),
            caso("rendimiento", "admin", f"{V}/admin/metrics/export.csv", consulta={"tab": "technical"}),
            caso("seguridad", "admin", f"{V}/admin/metrics/export.csv", consulta={"tab": "safety"}),
            caso("bienestar, retirado", "admin", f"{V}/admin/metrics/export.csv", consulta={"tab": "wellbeing"}),
            caso(
                "seguridad por grupo",
                "admin",
                f"{V}/admin/metrics/export.csv",
                consulta={"tab": "safety", "cohort": "grupo-a"},
            ),
            caso("sin pestaña", "admin", f"{V}/admin/metrics/export.csv"),
        ),
    ),
    # --- Administración: configuración -------------------------------------------------
    Ruta("GET", f"{V}/admin/config", matriz(f"{V}/admin/config")),
    Ruta(
        "PATCH",
        f"{V}/admin/config/{{key}}",
        (
            *matriz(f"{V}/admin/config/sos_severity_threshold", cuerpo={"value": 3}),
            caso("apagar la detección", "admin", f"{V}/admin/config/guardrails_enabled", cuerpo={"value": False}),
            caso(
                "las líneas de crisis",
                "admin",
                f"{V}/admin/config/sos_hotline_numbers",
                cuerpo={"value": [{"name": "Línea 106", "number": "106"}]},
            ),
            caso("cambiar de motor", "admin", f"{V}/admin/config/llm_provider_active", cuerpo={"value": "gemini"}),
            caso("motor desconocido", "admin", f"{V}/admin/config/llm_provider_active", cuerpo={"value": "otro"}),
            caso("umbral fuera de rango", "admin", f"{V}/admin/config/sos_severity_threshold", cuerpo={"value": 9}),
            caso("clave desconocida", "admin", f"{V}/admin/config/clave_que_no_existe", cuerpo={"value": 1}),
            caso(
                "vocabulario de riesgo",
                "admin",
                f"{V}/admin/config/safety_keywords",
                cuerpo={"value": [{"keyword": "no puedo más", "critical": True}]},
            ),
        ),
    ),
    Ruta("GET", f"{V}/admin/consent-versions", matriz(f"{V}/admin/consent-versions")),
    Ruta(
        "POST",
        f"{V}/admin/consent-versions",
        (
            *matriz(
                f"{V}/admin/consent-versions",
                cuerpo={"version": "3.0", "title": "Consentimiento 3.0", "body": "Texto de la versión 3.0."},
            ),
            caso(
                "versión repetida",
                "admin",
                f"{V}/admin/consent-versions",
                cuerpo={"version": "1.0", "title": "Repetida", "body": "Texto de una versión repetida."},
            ),
            caso(
                "texto corto",
                "admin",
                f"{V}/admin/consent-versions",
                cuerpo={"version": "3.1", "title": "Corta", "body": "Corto"},
            ),
        ),
    ),
    Ruta(
        "POST",
        f"{V}/admin/consent-versions/{{version_id}}/publish",
        (
            *matriz(f"{V}/admin/consent-versions/<version:2.0>/publish"),
            caso("con huecos sin rellenar", "admin", f"{V}/admin/consent-versions/<version:2.1>/publish"),
            caso("ya publicada", "admin", f"{V}/admin/consent-versions/<version:1.0>/publish"),
            caso("archivada", "admin", f"{V}/admin/consent-versions/<version:0.9>/publish"),
            caso("inexistente", "admin", f"{V}/admin/consent-versions/{INEXISTENTE}/publish"),
        ),
    ),
    Ruta(
        "DELETE",
        f"{V}/admin/consent-versions/{{version_id}}",
        (
            *matriz(f"{V}/admin/consent-versions/<version:2.0>"),
            caso("publicada", "admin", f"{V}/admin/consent-versions/<version:1.0>"),
            caso("inexistente", "admin", f"{V}/admin/consent-versions/{INEXISTENTE}"),
        ),
    ),
    Ruta("GET", f"{V}/admin/services-health", matriz(f"{V}/admin/services-health"), ajustar=_sin_la_duracion),
    Ruta("GET", f"{V}/admin/llm-info", matriz(f"{V}/admin/llm-info")),
    Ruta("POST", f"{V}/admin/config/llm/test", matriz(f"{V}/admin/config/llm/test"), variables=("latency_ms",)),
    Ruta(
        "POST",
        f"{V}/admin/config/gemini/test",
        matriz(f"{V}/admin/config/gemini/test"),
        variables=("latency_ms",),
        notas="Fuera del esquema (`include_in_schema=False`): la ruta de antes, para paneles viejos.",
    ),
    # --- Administración: bitácora -------------------------------------------------------
    Ruta(
        "GET",
        f"{V}/admin/logs",
        (
            *matriz(f"{V}/admin/logs"),
            caso("de estudiantes", "admin", f"{V}/admin/logs", consulta={"actor_role": "student"}),
            caso("entradas de administración", "admin", f"{V}/admin/logs", consulta={"action": "login"}),
            caso("por actor", "admin", f"{V}/admin/logs", consulta={"actor_id": "<usuario:revisora>"}),
            caso("por fecha", "admin", f"{V}/admin/logs", consulta={"from": "<d:-2>", "to": "<d:-1>"}),
            caso("segunda página", "admin", f"{V}/admin/logs", consulta={"page": "2", "page_size": "3"}),
        ),
    ),
    Ruta(
        "GET",
        f"{V}/admin/logs/export.csv",
        (
            *matriz(f"{V}/admin/logs/export.csv"),
            caso(
                "de revisión clínica",
                "admin",
                f"{V}/admin/logs/export.csv",
                consulta={"actor_role": "clinical_reviewer"},
            ),
        ),
    ),
    # --- Salud ---------------------------------------------------------------------------
    Ruta("GET", f"{V}/health", (caso("sin sesión", None, f"{V}/health"),)),
)

# Las que no piden sesión: basta llamarlas sin ella (y con los casos que importan).
PUBLICAS = frozenset(
    {
        f"POST {V}/auth/register",
        f"POST {V}/auth/login",
        f"POST {V}/auth/forgot-password",
        f"GET {V}/auth/reset-password/{{token}}",
        f"POST {V}/auth/reset-password",
        f"GET {V}/system-config/institution",
        f"GET {V}/health",
    }
)

# Rutas de la API que la red no llama, con su motivo y la prueba que ya las cubre. Hoy, ninguna.
EXCLUIDAS: dict[str, str] = {}

POR_CLAVE = {ruta.clave: ruta for ruta in RUTAS}


def pide_regenerar() -> bool:
    """¿Esta corrida escribe la foto y las referencias en vez de compararlas? (`REGENERAR_REFERENCIAS=1`)

    Nunca en el CI: allí una referencia regenerada pasaría siempre y no probaría nada.
    """
    pedido = os.environ.get("REGENERAR_REFERENCIAS", "").strip() == "1"
    if pedido and os.environ.get("CI", "").strip().lower() in ("1", "true", "yes"):
        raise RuntimeError(
            "REGENERAR_REFERENCIAS=1 en el CI: las referencias se regeneran en local, se revisan y se suben"
        )
    return pedido


def nombre_de_archivo(clave: str) -> str:
    """`GET /api/v1/admin/users/{user_id}` → `GET_admin.users.user_id.json`."""
    metodo, plantilla = clave.split(" ", 1)
    camino = plantilla.removeprefix(f"{V}/").replace("/", ".").replace("{", "").replace("}", "")
    return f"{metodo}_{camino}.json"
