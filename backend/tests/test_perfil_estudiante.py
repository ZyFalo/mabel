"""El estudiante edita su propio nombre.

Es el único dato personal que puede cambiar: el correo es la identidad
institucional y no se edita, y rol, cohorte y estado los gobierna el
panel. Hasta el 2026-09-15 no existía forma de hacerlo — el nombre se
fijaba al registrarse y quedaba así para siempre, encabezando el saludo
del inicio y la ficha que ve el revisor clínico.

Da soporte al derecho de rectificación (Ley 1581 art. 8.c), y por eso lo
que se comprueba aquí no es solo que el nombre cambie, sino que quede
rastro de que cambió y de cuál era antes.
"""

import uuid

import pytest
from pydantic import ValidationError

from app.schemas.auth import RegisterRequest, UpdateProfileRequest, validar_nombre_visible
from app.services.account_service import AccountService
from app.services.audit_service import ALLOWED_ACTIONS
from tests.support import FakeAsyncSession, make_user


class _RepoDeUsuarios:
    """Doble del repositorio: el servicio solo le pide `get_by_id`."""

    def __init__(self, usuarios):
        self._por_id = {u.id: u for u in usuarios}

    async def get_by_id(self, user_id):
        return self._por_id.get(user_id)


def _servicio(usuarios):
    db = FakeAsyncSession(usuarios)
    return AccountService(_RepoDeUsuarios(usuarios), db), db


class TestValidacionDelNombre:
    """Las reglas son UNA sola, compartida con el registro.

    Si cada uno tuviera las suyas se podría crear una cuenta con un nombre
    que luego no se deja volver a guardar, o al revés.
    """

    @pytest.mark.parametrize("nombre", ["Ana", "José María Pérez", "Li", "A" * 100])
    def test_acepta_nombres_razonables(self, nombre):
        assert UpdateProfileRequest(display_name=nombre).display_name == nombre.strip()

    @pytest.mark.parametrize("nombre", ["", " ", "A", " B ", "A" * 101])
    def test_rechaza_lo_que_no_es_un_nombre(self, nombre):
        with pytest.raises(ValidationError):
            UpdateProfileRequest(display_name=nombre)

    def test_recorta_los_espacios(self):
        assert UpdateProfileRequest(display_name="  Ana  ").display_name == "Ana"

    def test_el_registro_y_la_edicion_comparten_exactamente_las_mismas_reglas(self):
        # Si divergen, el campo de Ajustes dejaría guardar algo que el
        # servidor rechaza, o al contrario: un error que la pantalla juraba
        # imposible.
        for nombre in ["Ana", "A" * 100, "José"]:
            registro = RegisterRequest(
                email="x@academia.umb.edu.co", password="Abcdef1!", display_name=nombre
            )
            assert registro.display_name == UpdateProfileRequest(display_name=nombre).display_name
        for malo in ["A", "", "A" * 101]:
            with pytest.raises(ValidationError):
                UpdateProfileRequest(display_name=malo)
            with pytest.raises(ValueError):
                validar_nombre_visible(malo)


class TestActualizacionDelPerfil:
    async def test_cambia_el_nombre(self):
        persona = make_user(display_name="Antiguo")
        servicio, _ = _servicio([persona])

        resultado = await servicio.update_profile(persona.id, "Nuevo")

        assert resultado.display_name == "Nuevo"

    async def test_deja_rastro_con_el_valor_anterior(self):
        # Una fila que solo dijera «algo cambió» no sirve para acreditar una
        # rectificación: hay que poder decir de qué a qué.
        persona = make_user(display_name="Antiguo")
        servicio, db = _servicio([persona])

        await servicio.update_profile(persona.id, "Nuevo", ip="10.0.0.1")

        filas = db.audit_rows
        assert len(filas) == 1
        fila = filas[0]
        assert fila.action == "profile_updated"
        assert fila.actor_id == persona.id
        assert fila.actor_role == "student"
        assert fila.detail == {"field": "display_name", "from": "Antiguo", "to": "Nuevo"}

    async def test_la_accion_esta_declarada_como_permitida(self):
        # `audit_log_action` rechaza acciones fuera de la lista blanca; sin
        # esta comprobación, un cambio de nombre podría reventar en runtime.
        assert "profile_updated" in ALLOWED_ACTIONS

    async def test_el_cambio_y_su_rastro_viajan_en_la_misma_transaccion(self):
        # D-12: o se guardan los dos, o ninguno. Un nombre cambiado sin
        # rastro es justo lo que la bitácora existe para impedir.
        persona = make_user(display_name="Antiguo")
        servicio, db = _servicio([persona])

        await servicio.update_profile(persona.id, "Nuevo")

        assert db.commit_count == 1

    async def test_guardar_el_mismo_nombre_no_escribe_nada(self):
        # Pulsar «Guardar» sin haber cambiado nada no debe ensuciar la
        # bitácora con una rectificación que no ocurrió.
        persona = make_user(display_name="Igual")
        servicio, db = _servicio([persona])

        resultado = await servicio.update_profile(persona.id, "Igual")

        assert resultado.display_name == "Igual"
        assert db.audit_rows == []
        assert db.commit_count == 0

    async def test_usuario_inexistente(self):
        servicio, db = _servicio([])

        with pytest.raises(ValueError, match="USER_NOT_FOUND"):
            await servicio.update_profile(uuid.uuid4(), "Nuevo")

        assert db.commit_count == 0
