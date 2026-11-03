"""Cada vocabulario cerrado se declara una sola vez y vale igual en peticiones y respuestas (ARQ2-05).

Qué protege. Las respuestas emitían como `str` campos que solo pueden tomar unos
pocos valores (el rol, el estado de un evento, el motivo de un reporte…), y las
peticiones los cerraban con `Literal` copiados a mano en schemas y routers: el
motivo del reporte estaba tres veces, el estado del evento dos. Un valor nuevo en
una copia y no en otra era una fila que existe y el panel no puede filtrar, o un
valor que el cliente no sabe etiquetar, y nada lo detectaba.

Ahora cada vocabulario es un alias de `app/schemas/vocabularios.py`, y aquí se
comprueba:

- que cada alias coincide con el CHECK de la base que lo cierra (si la base admite
  un valor que el alias no, la respuesta daría 500 con una fila real);
- que las transiciones son subconjuntos de su vocabulario;
- que el contrato publicado dice `enum` en cada respuesta cerrada, que es lo que
  el cliente genera como unión de literales;
- que los vocabularios que la base NO cierra siguen como texto: una fila antigua
  con un valor retirado daría 500 en la cola de crisis o en la bitácora (D2);
- y que ningún router vuelve a copiar una lista.
"""

from __future__ import annotations

import ast
import re
from pathlib import Path
from typing import get_args

import pytest

from app.main import app
from app.models.audit_log import AuditLog
from app.models.consent import Consent
from app.models.consent_version import ConsentVersion
from app.models.message import Message
from app.models.message_report import MessageReport
from app.models.preference import Preference
from app.models.safety_event import SafetyEvent
from app.models.user import User
from app.schemas import vocabularios as v
from app.schemas.consent import ScopeEnum

BACKEND = Path(__file__).resolve().parents[1]
ROUTERS = BACKEND / "app" / "routers"


def _valores_del_check(modelo, nombre: str) -> set[str]:
    """Los valores que admite un CHECK `columna IN ('a', 'b', …)` de `__table_args__`."""
    for restriccion in modelo.__table__.constraints:
        if getattr(restriccion, "name", None) == nombre:
            return set(re.findall(r"'([^']*)'", str(restriccion.sqltext)))
    raise AssertionError(f"no se encontró {nombre} en {modelo.__name__}")


# alias → (modelo, CHECK que lo cierra)
CERRADOS_POR_LA_BASE = {
    "Rol": (User, "chk_users_role"),
    "RolDeActor": (AuditLog, "chk_audit_logs_actor_role"),
    "EstadoDeEvento": (SafetyEvent, "chk_safety_events_status"),
    "EstadoDeReporte": (MessageReport, "chk_message_reports_status"),
    "MotivoDeReporte": (MessageReport, "chk_message_reports_reason"),
    "EstadoDeVersion": (ConsentVersion, "chk_consent_versions_status"),
    "RolDeMensaje": (Message, "chk_messages_role"),
    "ModoDeChat": (Preference, "chk_preferences_chat_mode"),
}


@pytest.mark.parametrize("alias", sorted(CERRADOS_POR_LA_BASE))
def test_cada_vocabulario_coincide_con_su_check(alias):
    modelo, check = CERRADOS_POR_LA_BASE[alias]
    declarados = set(get_args(getattr(v, alias)))
    en_la_base = _valores_del_check(modelo, check)
    assert declarados == en_la_base, (
        f"{alias} declara {sorted(declarados)} y {check} admite {sorted(en_la_base)}: "
        "cambia los dos a la vez (y la migración que cambia el CHECK)"
    )


def test_el_alcance_del_consentimiento_coincide_con_su_check():
    """`ScopeEnum` ya existía y se reutiliza tal cual (D2): no se renombra por estilo."""
    assert {s.value for s in ScopeEnum} == _valores_del_check(Consent, "chk_consents_scope")


@pytest.mark.parametrize(
    ("transicion", "vocabulario"),
    [
        ("RolAsignable", "Rol"),
        ("TransicionDeEvento", "EstadoDeEvento"),
        ("TransicionDeReporte", "EstadoDeReporte"),
    ],
)
def test_las_transiciones_son_subconjuntos_de_su_vocabulario(transicion, vocabulario):
    parte = set(get_args(getattr(v, transicion)))
    todo = set(get_args(getattr(v, vocabulario)))
    assert parte and parte < todo, f"{transicion} {sorted(parte)} no es un subconjunto propio de {vocabulario}"


def test_el_rol_asignable_no_incluye_admin():
    """Crear administradores desde el panel ampliaría la escalada de privilegios (decisión 17d)."""
    assert "admin" not in get_args(v.RolAsignable)


def _propiedad(doc: dict, modelo: str, campo: str) -> dict:
    esquemas = doc["components"]["schemas"]
    assert modelo in esquemas, f"el contrato no publica {modelo}"
    propiedades = esquemas[modelo]["properties"]
    assert campo in propiedades, f"{modelo} no publica {campo}"
    return propiedades[campo]


def _valores_publicados(doc: dict, esquema: dict) -> list[str] | None:
    """Los valores del `enum` de una propiedad, siguiendo referencias y quitando el `null`."""
    if "$ref" in esquema:
        esquema = doc["components"]["schemas"][esquema["$ref"].rsplit("/", 1)[-1]]
    if "enum" in esquema:
        return esquema["enum"]
    if "anyOf" in esquema:
        partes = [p for p in esquema["anyOf"] if p.get("type") != "null"]
        if len(partes) == 1:
            return _valores_publicados(doc, partes[0])
    return None


def _es_texto_libre(esquema: dict) -> bool:
    if esquema.get("type") == "string" and "enum" not in esquema:
        return True
    if "anyOf" in esquema:
        partes = [p for p in esquema["anyOf"] if p.get("type") != "null"]
        return len(partes) == 1 and _es_texto_libre(partes[0])
    return False


# (modelo publicado, campo) → alias que lo cierra
RESPUESTAS_CERRADAS = {
    ("UserResponse", "role"): v.Rol,
    ("UserAdminListItem", "role"): v.Rol,
    ("UserAdminDetail", "role"): v.Rol,
    ("AuditLogItem", "actor_role"): v.RolDeActor,
    ("SafetyEventAdminItem", "status"): v.EstadoDeEvento,
    ("SafetyEventResponse", "status"): v.EstadoDeEvento,
    ("ReportAdminItem", "status"): v.EstadoDeReporte,
    ("ReportAdminItem", "reason"): v.MotivoDeReporte,
    ("ReportResponse", "status"): v.EstadoDeReporte,
    ("ReportResponse", "reason"): v.MotivoDeReporte,
    ("ConsentVersionResponse", "status"): v.EstadoDeVersion,
    ("ConsentVersionItem", "status"): v.EstadoDeVersion,
    ("MessageResponse", "role"): v.RolDeMensaje,
    ("PreferencesResponse", "preferred_chat_mode"): v.ModoDeChat,
    ("ConsentStatusResponse", "status"): v.EstadoDeConsentimiento,
    ("UserAdminListItem", "consent_status"): v.EstadoDeConsentimiento,
    ("UserAdminDetail", "consent_status"): v.EstadoDeConsentimiento,
    ("TokenValidationResponse", "reason"): v.MotivoDeEnlaceInvalido,
    ("ServiceCheck", "status"): v.EstadoDeServicio,
    ("BulkUserActionResponse", "action"): v.AccionMasiva,
}


@pytest.mark.parametrize(("modelo", "campo"), sorted(RESPUESTAS_CERRADAS), ids=lambda x: str(x))
def test_las_respuestas_publican_el_vocabulario_cerrado(modelo, campo):
    doc = app.openapi()
    publicados = _valores_publicados(doc, _propiedad(doc, modelo, campo))
    esperados = list(get_args(RESPUESTAS_CERRADAS[(modelo, campo)]))
    assert publicados == esperados, (
        f"{modelo}.{campo} publica {publicados} y su vocabulario es {esperados}: usa el alias de "
        "app/schemas/vocabularios.py en vez de `str`"
    )


# Lo que la base no cierra, o lo que lee de texto libre o de JSONB histórico (D2).
# El id del motor tampoco: lo declaran las fichas de `motores.py`, y escribirlo en
# otro sitio es justo lo que `test_motores_declarados.py` prohíbe. Y el alcance del
# consentimiento en las respuestas, por ahora: el código aún trata un valor heredado
# (`uso_investigacion`) que el CHECK excluye, y sus pruebas lo ejercitan con dobles;
# cerrarlo es retirar ese valor y esas pruebas, en otro cambio (design, actualización
# del 2026-11-03).
RESPUESTAS_ABIERTAS = [
    ("ConsentResponse", "scope"),
    ("ConsentStatusResponse", "scope"),
    ("UserAdminDetail", "consent_scope"),
    ("SafetyEventAdminItem", "event_type"),
    ("SafetyEventResponse", "event_type"),
    ("AuditLogItem", "action"),
    ("SafetyEventNote", "status"),
    ("SafetyEventNote", "by_role"),
    ("ReportNoteEntry", "status"),
    ("LLMInfoResponse", "provider"),
]


@pytest.mark.parametrize(("modelo", "campo"), RESPUESTAS_ABIERTAS, ids=lambda x: str(x))
def test_los_vocabularios_abiertos_siguen_como_texto(modelo, campo):
    doc = app.openapi()
    esquema = _propiedad(doc, modelo, campo)
    assert _es_texto_libre(esquema), (
        f"{modelo}.{campo} ya no es texto ({esquema}): la base no cierra ese vocabulario, y una fila con "
        "un valor antiguo daría 500 al leerla"
    )


def _listas_de_literales(fuente: str) -> list[tuple[int, tuple[str, ...]]]:
    """Los `Literal["a", "b", …]` escritos en un archivo, con su línea."""
    hallados = []
    for nodo in ast.walk(ast.parse(fuente)):
        if isinstance(nodo, ast.Subscript) and getattr(nodo.value, "id", None) == "Literal":
            elementos = nodo.slice.elts if isinstance(nodo.slice, ast.Tuple) else [nodo.slice]
            valores = tuple(e.value for e in elementos if isinstance(e, ast.Constant) and isinstance(e.value, str))
            if len(valores) > 1:
                hallados.append((nodo.lineno, valores))
    return hallados


def test_ningun_router_copia_un_vocabulario():
    vocabularios = {
        frozenset(get_args(getattr(v, nombre)))
        for nombre in dir(v)
        if not nombre.startswith("_") and get_args(getattr(v, nombre))
    }
    copias = [
        f"{archivo.relative_to(BACKEND)}:{linea}: {valores}"
        for archivo in sorted(ROUTERS.rglob("*.py"))
        for linea, valores in _listas_de_literales(archivo.read_text(encoding="utf-8"))
        if frozenset(valores) in vocabularios
    ]
    assert not copias, (
        "un router vuelve a escribir un vocabulario que ya declara app/schemas/vocabularios.py; "
        "importa el alias:\n" + "\n".join(copias)
    )


def test_el_detector_de_copias_ve_lo_que_tiene_que_ver():
    assert _listas_de_literales('x: Literal["a", "b"] = None\n') == [(1, ("a", "b"))]
    assert _listas_de_literales('x: Literal["solo"] = None\n') == []
