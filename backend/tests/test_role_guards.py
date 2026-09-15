"""Batería de guardas de rol — `app/middleware/auth.py`.

Qué protege. Desde D-29 conviven tres roles y dos de ellos entran a
`/admin/*` con permisos distintos:

- `admin` — operador técnico. Ve el panel entero y **nunca** la identidad
  del estudiante detrás de un evento de riesgo.
- `clinical_reviewer` — bienestar UMB. Ve esa identidad y **solo** la cola
  de crisis y la ficha del estudiante.
- `student` — no entra a `/admin/*` en absoluto.

Todo eso se apoya en dos funciones diminutas (`require_role` y
`require_roles`) y en que cada endpoint elija la correcta. Un fallo aquí no
degrada una funcionalidad: entrega el correo de un estudiante en crisis a
quien no debía verlo, o deja a bienestar sin poder contactarlo.

Se prueba en dos planos:

1. **La guarda en sí**, invocando la dependencia directamente con un
   usuario falso — incluidos el rol desconocido, el vacío y el `None`.
2. **El cableado**, recorriendo las rutas reales de `/admin/*` y
   comprobando qué guarda declara cada una. Es lo que detecta el error de
   verdad probable: no reescribir `require_roles`, sino colgar
   `require_admin_or_reviewer` de un endpoint que no tocaba.

También se cubre `get_current_user`, que es la puerta anterior: token,
cuenta borrada y cuenta deshabilitada, con el código exacto de cada caso.
"""

from __future__ import annotations

import importlib
import inspect
import uuid
from datetime import UTC, datetime, timedelta

import jwt
import pytest
from fastapi import HTTPException, params
from fastapi.security import HTTPAuthorizationCredentials

from app.core.config import settings
from app.middleware.auth import (
    JWT_ALGORITHM,
    get_current_user,
    require_admin,
    require_admin_or_reviewer,
    require_consent,
    require_role,
    require_roles,
)
from tests.support import make_user

ROLES_REALES = ["student", "admin", "clinical_reviewer"]

# Valores que no existen en `chk_users_role` pero que podrían llegar en un
# objeto `User` si alguien editara la tabla a mano o añadiera un rol sin
# revisar las guardas.
ROLES_IMPOSIBLES = ["", "superadmin", "Admin", "ADMIN", "clinical reviewer", "reviewer", "root", None]

MODULOS_ADMIN = [
    "users_router",
    "safety_events_router",
    "reports_router",
    "config_router",
    "metrics_router",
    "audit_logs_router",
    "study_imports_router",
]


def _rutas_con_guarda() -> list[tuple[str, str, str]]:
    """`(metodo, ruta, nombre_de_la_guarda)` para cada endpoint de `/admin/*`.

    La guarda se identifica por identidad del objeto función: `require_admin`
    y `require_admin_or_reviewer` son clausuras concretas creadas una sola
    vez al importar el middleware, así que `is` distingue una de otra sin
    depender de nombres ni de texto.
    """
    filas: list[tuple[str, str, str]] = []
    for nombre_modulo in MODULOS_ADMIN:
        modulo = importlib.import_module(f"app.routers.admin.{nombre_modulo}")
        for ruta in modulo.router.routes:
            guardas = []
            for parametro in inspect.signature(ruta.endpoint).parameters.values():
                if not isinstance(parametro.default, params.Depends):
                    continue
                dependencia = parametro.default.dependency
                if dependencia is require_admin:
                    guardas.append("require_admin")
                elif dependencia is require_admin_or_reviewer:
                    guardas.append("require_admin_or_reviewer")
            metodo = sorted(ruta.methods)[0]
            filas.append((metodo, ruta.path, guardas[0] if guardas else "SIN_GUARDA"))
    return filas


# ---------------------------------------------------------------------------
# 1. `require_role` / `require_admin`
# ---------------------------------------------------------------------------


class TestRequireAdmin:
    async def test_el_administrador_entra(self):
        usuario = make_user(role="admin")

        assert await require_admin(current_user=usuario) is usuario

    @pytest.mark.parametrize("rol", ["student", "clinical_reviewer"])
    async def test_los_demas_roles_reales_reciben_403(self, rol):
        with pytest.raises(HTTPException) as excinfo:
            await require_admin(current_user=make_user(role=rol))

        assert excinfo.value.status_code == 403
        assert excinfo.value.detail == "Acceso denegado"

    @pytest.mark.parametrize("rol", ROLES_IMPOSIBLES)
    async def test_un_rol_desconocido_no_entra_a_ninguna_parte(self, rol):
        """Incluye `None` y la cadena vacía: la comparación es `!=`, así que
        cualquier valor que no sea exactamente `"admin"` rebota."""
        with pytest.raises(HTTPException) as excinfo:
            await require_admin(current_user=make_user(role=rol))

        assert excinfo.value.status_code == 403

    async def test_el_rol_distingue_mayusculas(self):
        """`"Admin"` NO es `"admin"`. Fijado porque el CHECK de la tabla solo
        admite minúsculas y esta guarda no normaliza: si alguna vez se
        insertara `"Admin"` a mano, la cuenta quedaría fuera del panel en vez
        de dentro — que es el lado seguro del error."""
        with pytest.raises(HTTPException):
            await require_admin(current_user=make_user(role="Admin"))

    async def test_require_role_es_una_fabrica_no_una_guarda_fija(self):
        guarda = require_role("clinical_reviewer")
        revisor = make_user(role="clinical_reviewer")

        assert await guarda(current_user=revisor) is revisor
        with pytest.raises(HTTPException):
            await guarda(current_user=make_user(role="admin"))


# ---------------------------------------------------------------------------
# 2. `require_roles` / `require_admin_or_reviewer`
# ---------------------------------------------------------------------------


class TestRequireAdminOrReviewer:
    @pytest.mark.parametrize("rol", ["admin", "clinical_reviewer"])
    async def test_los_dos_oficios_de_personal_entran(self, rol):
        usuario = make_user(role=rol)

        assert await require_admin_or_reviewer(current_user=usuario) is usuario

    async def test_el_estudiante_no_entra(self):
        with pytest.raises(HTTPException) as excinfo:
            await require_admin_or_reviewer(current_user=make_user(role="student"))

        assert excinfo.value.status_code == 403
        assert excinfo.value.detail == "Acceso denegado"

    @pytest.mark.parametrize("rol", ROLES_IMPOSIBLES)
    async def test_un_rol_desconocido_tampoco_entra_aqui(self, rol):
        with pytest.raises(HTTPException) as excinfo:
            await require_admin_or_reviewer(current_user=make_user(role=rol))

        assert excinfo.value.status_code == 403

    async def test_require_roles_sin_argumentos_no_deja_pasar_a_nadie(self):
        """`frozenset()` vacío: la guarda más restrictiva posible. Se fija
        para que un `require_roles(*lista)` con la lista vacía falle cerrado
        y no abierto."""
        guarda = require_roles()

        for rol in ROLES_REALES:
            with pytest.raises(HTTPException):
                await guarda(current_user=make_user(role=rol))

    async def test_require_roles_no_acepta_prefijos_ni_parecidos(self):
        guarda = require_roles("admin")

        for parecido in ["admin ", " admin", "administrador", "admins", "adm"]:
            with pytest.raises(HTTPException):
                await guarda(current_user=make_user(role=parecido))

    async def test_la_guarda_devuelve_el_mismo_objeto_usuario(self):
        """El endpoint usa `current_user.id` y `current_user.role` después;
        si la guarda devolviera una copia, el rol que se audita podría no
        ser el de quien entró."""
        revisor = make_user(role="clinical_reviewer")

        devuelto = await require_admin_or_reviewer(current_user=revisor)

        assert devuelto is revisor
        assert devuelto.role == "clinical_reviewer"


# ---------------------------------------------------------------------------
# 3. El cableado real de `/admin/*`
# ---------------------------------------------------------------------------


# Las rutas que el revisor clínico alcanza. La lista es exhaustiva a
# propósito: si alguien comparte un endpoint nuevo con bienestar, tiene que
# venir aquí y justificarlo, no colarse.
#
# NOTA DE DOCUMENTACIÓN: `CLAUDE.md` y `docs/API_REFERENCE.md` §468 dicen
# «tres endpoints». Rutas hay CUATRO — la tercera y la cuarta son
# `GET /admin/safety-events` y `GET /admin/safety-events/pending-count`, que
# la documentación cuenta como una sola superficie («la cola de crisis»).
# No es un permiso de más: `pending-count` devuelve un entero (cuántos
# eventos siguen en `active`) y alimenta el contador del menú del revisor,
# que sin él se quedaba en cero para siempre. Es una imprecisión del conteo
# en la documentación, no un agujero.
RUTAS_DEL_REVISOR = {
    ("GET", "/admin/users/{user_id}"),
    ("GET", "/admin/safety-events"),
    ("GET", "/admin/safety-events/pending-count"),
    ("PATCH", "/admin/safety-events/{event_id}"),
}


class TestCableadoDeLosEndpoints:
    def test_toda_ruta_admin_declara_una_guarda(self):
        sin_guarda = [(m, r) for m, r, g in _rutas_con_guarda() if g == "SIN_GUARDA"]

        assert sin_guarda == [], f"endpoints de /admin/* sin guarda de rol: {sin_guarda}"

    def test_el_revisor_clinico_alcanza_exactamente_las_rutas_previstas(self):
        compartidas = {(m, r) for m, r, g in _rutas_con_guarda() if g == "require_admin_or_reviewer"}

        assert compartidas == RUTAS_DEL_REVISOR

    def test_todo_lo_demas_es_solo_de_administrador(self):
        todas = {(m, r) for m, r, _ in _rutas_con_guarda()}
        solo_admin = {(m, r) for m, r, g in _rutas_con_guarda() if g == "require_admin"}

        assert solo_admin == todas - RUTAS_DEL_REVISOR

    @pytest.mark.parametrize(
        "ruta_csv",
        [
            "/admin/safety-events/export.csv",
            "/admin/reports/export.csv",
            "/admin/metrics/export.csv",
            "/admin/logs/export.csv",
        ],
    )
    def test_ninguna_exportacion_csv_la_alcanza_el_revisor(self, ruta_csv):
        """Decisión explícita de D-29: el revisor ve identidades en pantalla,
        una a una y dejando rastro; llevarse el archivo entero es otra cosa y
        se queda en administración."""
        guardas = {g for _, r, g in _rutas_con_guarda() if r == ruta_csv}

        assert guardas == {"require_admin"}

    def test_el_revisor_no_alcanza_ninguna_accion_sobre_cuentas(self):
        """Deshabilitar, eliminar, cambiar rol y asignar cohorte cambian el
        estado de una cuenta; el revisor solo lee la ficha."""
        acciones = {
            ("DELETE", "/admin/users/{user_id}"),
            ("PATCH", "/admin/users/{user_id}/disable"),
            ("PATCH", "/admin/users/{user_id}/enable"),
            ("PATCH", "/admin/users/{user_id}/role"),
            ("PATCH", "/admin/users/{user_id}/cohort"),
            ("POST", "/admin/users/bulk-action"),
        }
        cableado = {(m, r): g for m, r, g in _rutas_con_guarda()}

        for clave in acciones:
            assert cableado[clave] == "require_admin", f"{clave} quedó al alcance del revisor clínico"

    def test_el_revisor_no_alcanza_el_panel_de_metricas_ni_la_bitacora(self):
        cableado = {r: g for _, r, g in _rutas_con_guarda()}

        for ruta in ["/admin/dashboard", "/admin/metrics/study", "/admin/logs", "/admin/config"]:
            assert cableado[ruta] == "require_admin"


# ---------------------------------------------------------------------------
# 4. `get_current_user`: la puerta anterior a las guardas de rol
# ---------------------------------------------------------------------------


SECRETO_DE_PRUEBA = "secreto-solo-para-tests-no-el-de-produccion"


class _RepoUsuariosFalso:
    """Sustituye a `UserRepository` dentro del middleware."""

    usuarios: dict[uuid.UUID, object] = {}

    def __init__(self, db) -> None:
        self.db = db

    async def get_by_id(self, user_id: uuid.UUID):
        return type(self).usuarios.get(user_id)


def _credenciales(token: str) -> HTTPAuthorizationCredentials:
    return HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)


@pytest.fixture
def middleware_sin_bd(monkeypatch):
    """Fija un secreto propio y corta el acceso a la base de datos.

    No se toca ningún archivo: se sustituyen en memoria el secreto de firma
    y la clase de repositorio que el middleware importó.
    """
    monkeypatch.setattr(settings, "JWT_SECRET", SECRETO_DE_PRUEBA)
    monkeypatch.setattr("app.middleware.auth.UserRepository", _RepoUsuariosFalso)
    _RepoUsuariosFalso.usuarios = {}

    def registrar(usuario):
        _RepoUsuariosFalso.usuarios[usuario.id] = usuario
        return usuario

    yield registrar
    _RepoUsuariosFalso.usuarios = {}


def _token(sub: str | uuid.UUID, expira_en: timedelta = timedelta(hours=1)) -> str:
    return jwt.encode(
        {"sub": str(sub), "exp": datetime.now(UTC) + expira_en},
        SECRETO_DE_PRUEBA,
        algorithm=JWT_ALGORITHM,
    )


class TestGetCurrentUser:
    async def test_sin_credenciales_es_401(self, middleware_sin_bd):
        with pytest.raises(HTTPException) as excinfo:
            await get_current_user(credentials=None, db=None)

        assert excinfo.value.status_code == 401
        assert excinfo.value.detail == "No autenticado"

    async def test_token_caducado_es_401_con_mensaje_propio(self, middleware_sin_bd):
        usuario = middleware_sin_bd(make_user(role="student"))
        caducado = _token(usuario.id, expira_en=timedelta(hours=-1))

        with pytest.raises(HTTPException) as excinfo:
            await get_current_user(credentials=_credenciales(caducado), db=None)

        assert excinfo.value.status_code == 401
        assert excinfo.value.detail == "Token expirado"

    @pytest.mark.parametrize("basura", ["", "no-es-un-jwt", "a.b.c"])
    async def test_token_ilegible_es_401(self, middleware_sin_bd, basura):
        with pytest.raises(HTTPException) as excinfo:
            await get_current_user(credentials=_credenciales(basura), db=None)

        assert excinfo.value.status_code == 401
        assert excinfo.value.detail == "Token invalido"

    async def test_token_firmado_con_otro_secreto_es_401(self, middleware_sin_bd):
        otro_secreto = "otro-secreto-igual-de-largo-pero-distinto"
        ajeno = jwt.encode({"sub": str(uuid.uuid4())}, otro_secreto, algorithm=JWT_ALGORITHM)

        with pytest.raises(HTTPException) as excinfo:
            await get_current_user(credentials=_credenciales(ajeno), db=None)

        assert excinfo.value.status_code == 401

    async def test_token_sin_sub_es_401(self, middleware_sin_bd):
        sin_sub = jwt.encode({"rol": "admin"}, SECRETO_DE_PRUEBA, algorithm=JWT_ALGORITHM)

        with pytest.raises(HTTPException) as excinfo:
            await get_current_user(credentials=_credenciales(sin_sub), db=None)

        assert excinfo.value.status_code == 401

    async def test_usuario_inexistente_es_401(self, middleware_sin_bd):
        with pytest.raises(HTTPException) as excinfo:
            await get_current_user(credentials=_credenciales(_token(uuid.uuid4())), db=None)

        assert excinfo.value.status_code == 401

    async def test_cuenta_eliminada_es_401_y_no_403(self, middleware_sin_bd):
        """Una cuenta borrada se trata como token inválido: no se confirma
        siquiera que existiera."""
        usuario = middleware_sin_bd(make_user(role="student"))
        usuario.deleted_at = datetime.now(UTC)

        with pytest.raises(HTTPException) as excinfo:
            await get_current_user(credentials=_credenciales(_token(usuario.id)), db=None)

        assert excinfo.value.status_code == 401

    async def test_cuenta_deshabilitada_es_403_aunque_el_token_siga_vivo(self, middleware_sin_bd):
        """El token que se emitió antes de deshabilitar la cuenta no se
        revoca (no hay lista de revocación en el MVP), así que el corte tiene
        que estar aquí. Si esto se rompe, una cuenta deshabilitada sigue
        consumiendo endpoints — incluido `/llm/health`, que despierta la GPU
        y cuesta dinero."""
        usuario = middleware_sin_bd(
            make_user(role="student", disabled_at=datetime.now(UTC), disabled_reason="uso indebido")
        )

        with pytest.raises(HTTPException) as excinfo:
            await get_current_user(credentials=_credenciales(_token(usuario.id)), db=None)

        assert excinfo.value.status_code == 403
        assert excinfo.value.detail == "Cuenta deshabilitada"

    @pytest.mark.parametrize("rol", ROLES_REALES)
    async def test_cuenta_sana_pasa_con_cualquiera_de_los_tres_roles(self, middleware_sin_bd, rol):
        """`get_current_user` autentica; quien filtra por rol es la guarda."""
        usuario = middleware_sin_bd(make_user(role=rol))

        assert await get_current_user(credentials=_credenciales(_token(usuario.id)), db=None) is usuario


# ---------------------------------------------------------------------------
# 5. `require_consent`: el personal no pasa por el consentimiento
# ---------------------------------------------------------------------------


class _BdProhibida:
    """Cualquier uso de la base de datos aquí es un fallo de la prueba."""

    def __getattr__(self, nombre):
        raise AssertionError(f"se consultó la base de datos ({nombre}) cuando no debía")


class TestRequireConsent:
    @pytest.mark.parametrize("rol", ["admin", "clinical_reviewer"])
    async def test_el_personal_no_consulta_siquiera_la_tabla_de_consentimientos(self, rol):
        """El consentimiento es el del estudiante que entrega datos de salud
        mental. El caso que obliga a nombrar al revisor: una cuenta de
        estudiante promovida conserva sus consentimientos viejos y, sin esta
        excepción, quedaría rebotada a `/consent-required` para siempre."""
        usuario = make_user(role=rol)

        assert await require_consent(current_user=usuario, db=_BdProhibida()) is usuario

    async def test_el_estudiante_si_pasa_por_la_comprobacion(self):
        """Contraprueba del test anterior: sin ella, una excepción que
        cubriera a TODOS los roles pasaría igual de verde."""
        with pytest.raises(AssertionError, match="se consultó la base de datos"):
            await require_consent(current_user=make_user(role="student"), db=_BdProhibida())
