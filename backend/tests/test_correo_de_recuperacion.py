"""El enlace de recuperación llega al buzón del estudiante.

Qué protege. Hasta el 2026-09-19 `/auth/forgot-password` creaba el token,
lo guardaba hasheado… y no se lo entregaba a nadie. El comentario del
código lo decía en claro: «el operador puede consultar la tabla
`password_reset_tokens` para asistir al usuario manualmente». Es decir,
la recuperación de contraseña llevaba meses sin funcionar en producción.

Las cuatro cosas que esta batería vigila, por orden de gravedad:

1. **El fallo de correo no le cuesta nada al estudiante.** El token ya está
   persistido cuando se intenta enviar; si Resend responde 500, si hay
   timeout o si no hay clave configurada, la respuesta HTTP tiene que ser
   la misma y el flujo tiene que terminar bien.
2. **La anti-enumeración sigue intacta.** Un correo que no existe, una
   cuenta eliminada o una deshabilitada no pueden provocar envío: si lo
   hicieran, el envío en sí sería el oráculo que la respuesta uniforme
   evita.
3. **El token no aparece en los registros.** El cuerpo del correo lo lleva
   en claro; quien tenga acceso a los logs no puede tomar la cuenta de
   nadie.
4. **Lo que el correo anuncia es lo que el token dura.** Si alguien cambia
   la caducidad y no el texto, el estudiante lee una hora y el enlace
   muere en diez minutos.

Montaje, siguiendo la decisión de diseño de `conftest.py` —**sin base de
datos**— y extendiéndola: **sin red**. El `EmailService` es el real y se le
inyecta un `httpx.MockTransport`, así que se ejercita el servicio de
verdad, incluida su construcción del cuerpo y su manejo de errores, sin
salir de la máquina.
"""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, datetime

import httpx
import pytest

from app.core.config import settings
from app.core.enmascarado import mask_email
from app.services.auth_service import RESET_TOKEN_EXPIRY_HOURS, AuthService
from app.services.email_service import EmailService
from app.services.email_templates import recuperacion_de_contrasena
from tests.support import make_user

CORREO = "ana.perez@academia.umb.edu.co"


class FakeUserRepository:
    """Doble de `UserRepository`: el flujo solo le pide `get_by_email`."""

    def __init__(self, user=None) -> None:
        self.user = user
        self.consultas: list[str] = []

    async def get_by_email(self, email: str):
        self.consultas.append(email)
        return self.user


class SesionQueAnota:
    """La sesión del repositorio de enlaces: anota en `orden` qué se escribe y cuándo se confirma.

    Desde la revisión de código del 2026-11-03 (hallazgo 3 de `capas-y-transacciones`)
    el servicio escribe también la fila `password_reset_requested`, así que la sesión
    sirve `add` y `flush` y guarda las filas que recibe.
    """

    def __init__(self, orden: list[str]) -> None:
        self.orden = orden
        self.filas: list = []
        self.commits = 0

    def add(self, fila) -> None:
        self.filas.append(fila)
        self.orden.append("bitacora")

    async def flush(self) -> None:
        pass

    async def refresh(self, fila) -> None:
        pass

    async def commit(self) -> None:
        self.commits += 1
        self.orden.append("commit")


class FakePasswordResetRepository:
    """Guarda las llamadas a `create` para poder afirmar que el token se
    persistió aunque el correo fallara.

    Como el repositorio de verdad desde el 2026-11-03 (A-4), `create` NO
    confirma: lo hace `AuthService.forgot_password`, sobre `self.db`, antes de
    enviar el correo, junto a la fila de bitácora. `orden` lo comparten la
    sesión y el Resend falso, para afirmar qué pasó antes.
    """

    def __init__(self, orden: list[str] | None = None) -> None:
        self.creados: list[dict] = []
        self.orden = orden if orden is not None else []
        self.db = SesionQueAnota(self.orden)

    async def create(self, user_id: uuid.UUID, token_hash: str, expires_at: datetime):
        registro = {"user_id": user_id, "token_hash": token_hash, "expires_at": expires_at}
        self.creados.append(registro)
        self.orden.append("token")
        return registro


class Resend:
    """Resend falso, en memoria.

    Guarda cada petición entera —cabeceras y cuerpo— porque lo que hay que
    poder afirmar no es «se llamó», sino qué se mandó exactamente y a quién.
    """

    def __init__(self, status: int = 200, cuerpo: dict | None = None, revienta: bool = False) -> None:
        self.status = status
        self.cuerpo = cuerpo if cuerpo is not None else {"id": "email_123"}
        self.revienta = revienta
        self.peticiones: list[dict] = []
        # El orden de lo que pasó, compartido con el repositorio de enlaces.
        self.orden: list[str] = []

    def _handler(self, request: httpx.Request) -> httpx.Response:
        self.orden.append("envio")
        if self.revienta:
            raise httpx.ConnectTimeout("Resend no responde", request=request)
        import json

        self.peticiones.append(
            {
                "url": str(request.url),
                "headers": dict(request.headers),
                "body": json.loads(request.content),
            }
        )
        return httpx.Response(self.status, json=self.cuerpo)

    def servicio(self, **kwargs) -> EmailService:
        cliente = httpx.AsyncClient(transport=httpx.MockTransport(self._handler))
        kwargs.setdefault("api_key", "re_clave_de_prueba")
        return EmailService(client=cliente, **kwargs)

    @property
    def enviados(self) -> int:
        return len(self.peticiones)

    @property
    def ultimo(self) -> dict:
        assert self.peticiones, "no se envió ningún correo"
        return self.peticiones[-1]


# Centinela: `user=None` tiene que significar «esta cuenta no existe», que es
# uno de los casos de anti-enumeración. Con `None` como valor por defecto,
# pasarlo explícitamente acababa construyendo un usuario y la prueba medía
# lo contrario de lo que decía medir.
_SIN_USUARIO = object()


def make_harness(*, user=_SIN_USUARIO, resend: Resend | None = None, con_correo: bool = True):
    """El `AuthService` real cableado a dobles."""
    from types import SimpleNamespace

    if user is _SIN_USUARIO:
        user = make_user(email=CORREO, display_name="Ana")
    resend = resend or Resend()
    user_repo = FakeUserRepository(user)
    reset_repo = FakePasswordResetRepository(resend.orden)
    service = AuthService(
        user_repo,
        reset_repo,
        email_service=resend.servicio() if con_correo else None,
    )
    return SimpleNamespace(
        service=service,
        user=user,
        resend=resend,
        user_repo=user_repo,
        reset_repo=reset_repo,
    )


class TestElEnlaceLlega:
    async def test_se_envia_al_correo_del_estudiante(self):
        h = make_harness()

        await h.service.forgot_password(CORREO)

        assert h.resend.enviados == 1
        assert h.resend.ultimo["body"]["to"] == [CORREO]
        assert h.resend.ultimo["headers"]["authorization"] == "Bearer re_clave_de_prueba"

    async def test_el_enlace_apunta_al_host_publico_y_lleva_el_token(self, monkeypatch):
        monkeypatch.setattr(settings, "CANONICAL_HOST", "soymabel.com")
        h = make_harness()

        await h.service.forgot_password(CORREO)

        cuerpo = h.resend.ultimo["body"]
        assert "https://soymabel.com/reset-password/" in cuerpo["html"], (
            "el enlace no apunta al dominio público: un estudiante que lo abra "
            f"no llega a ninguna parte. HTML: {cuerpo['html'][:300]!r}"
        )
        # El token viaja en el enlace y en ningún otro sitio: se afirma que
        # el enlace del HTML y el del texto plano son el MISMO, porque un
        # texto plano con un token viejo sería un enlace muerto para quien
        # lee el correo en ese modo.
        import re

        del_html = set(re.findall(r"https://soymabel\.com/reset-password/([0-9a-f]{64})", cuerpo["html"]))
        del_texto = set(re.findall(r"https://soymabel\.com/reset-password/([0-9a-f]{64})", cuerpo["text"]))
        assert len(del_html) == 1, f"se esperaba un único token en el HTML, hay {len(del_html)}"
        assert del_html == del_texto, "el enlace del texto plano no coincide con el del HTML"

    async def test_el_token_del_enlace_es_el_que_se_guardo(self):
        """El puente entre lo que se envía y lo que la base acepta.

        Sin esto, las dos mitades podrían funcionar por separado y el
        enlace seguir sin abrir ninguna puerta.
        """
        import hashlib
        import re

        h = make_harness()

        await h.service.forgot_password(CORREO)

        enlace = re.search(r"/reset-password/([0-9a-f]{64})", h.resend.ultimo["body"]["html"])
        assert enlace, "no encontré el token en el correo"
        esperado = hashlib.sha256(enlace.group(1).encode()).hexdigest()
        assert h.reset_repo.creados[0]["token_hash"] == esperado, (
            "el token del correo no es el que quedó guardado: el enlace no abriría nada"
        )

    async def test_va_dirigido_a_la_persona_por_su_nombre(self):
        h = make_harness(user=make_user(email=CORREO, display_name="Ana"))

        await h.service.forgot_password(CORREO)

        assert "Ana" in h.resend.ultimo["body"]["html"]

    async def test_sin_nombre_el_saludo_no_queda_roto(self):
        """`display_name` es opcional en el modelo. Un «Hola, None» sería
        peor que no saludar."""
        h = make_harness(user=make_user(email=CORREO, display_name=None))

        await h.service.forgot_password(CORREO)

        cuerpo = h.resend.ultimo["body"]
        assert "None" not in cuerpo["html"]
        assert "None" not in cuerpo["text"]


class TestElFalloDeCorreoNoCuestaNada:
    MENSAJE = (
        "Un fallo de correo rompió el flujo de recuperación. El token ya está "
        "persistido cuando se intenta enviar: la respuesta tiene que ser la "
        "misma y el operador tiene que poder reenviar."
    )

    @pytest.mark.parametrize(
        "resend",
        [
            Resend(status=500, cuerpo={"message": "internal"}),
            Resend(status=403, cuerpo={"message": "domain not verified"}),
            Resend(status=429, cuerpo={"message": "daily quota"}),
            Resend(revienta=True),
        ],
        ids=["500", "403-dominio", "429-cuota", "timeout"],
    )
    async def test_el_flujo_termina_bien_aunque_resend_falle(self, resend):
        h = make_harness(resend=resend)

        respuesta = await h.service.forgot_password(CORREO)

        assert "Si el email está registrado" in respuesta.message, self.MENSAJE
        assert len(h.reset_repo.creados) == 1, self.MENSAJE
        assert [f.action for f in h.reset_repo.db.filas] == ["password_reset_requested"], self.MENSAJE

    async def test_sin_clave_configurada_no_se_toca_la_red(self):
        """El estado de local, de la suite y de producción hasta hoy."""
        resend = Resend()
        service = AuthService(
            FakeUserRepository(make_user(email=CORREO)),
            FakePasswordResetRepository(),
            email_service=resend.servicio(api_key=""),
        )

        respuesta = await service.forgot_password(CORREO)

        assert resend.enviados == 0
        assert "Si el email está registrado" in respuesta.message

    async def test_sin_servicio_de_correo_se_comporta_como_antes(self):
        h = make_harness(con_correo=False)

        await h.service.forgot_password(CORREO)

        assert len(h.reset_repo.creados) == 1
        assert [f.action for f in h.reset_repo.db.filas] == ["password_reset_requested"]


class TestAntiEnumeracion:
    """El envío no puede convertirse en el oráculo que la respuesta evita."""

    @pytest.mark.parametrize(
        "user",
        [
            None,
            make_user(email=CORREO, deleted_at=datetime.now(UTC)),
            make_user(email=CORREO, disabled_at=datetime.now(UTC), disabled_reason="prueba"),
        ],
        ids=["no-existe", "eliminada", "deshabilitada"],
    )
    async def test_no_se_envia_nada(self, user):
        h = make_harness(user=user)

        respuesta = await h.service.forgot_password(CORREO)

        assert h.resend.enviados == 0, (
            "se envió un correo para una cuenta que el flujo trata como inexistente: "
            "quien observe el buzón sabe que la cuenta existe, que es justo lo que "
            "la respuesta uniforme intenta ocultar"
        )
        assert h.reset_repo.db.filas == [], "se escribió una fila de bitácora para una cuenta que no existe"
        assert "Si el email está registrado" in respuesta.message


class TestLaTransaccion:
    """El token y su fila de bitácora se confirman UNA vez, en el servicio, ANTES de enviar el correo.

    A-4 (2026-11-03): hasta entonces confirmaba el token `PasswordResetRepository.create`
    a escondidas. Hallazgo 3 de la revisión de código del mismo cambio (2026-11-03): el
    router escribía y confirmaba la fila `password_reset_requested` aparte, DESPUÉS de
    enviar el correo, en una segunda transacción: el enlace podía salir con un token que
    quedaba confirmado y una bitácora que podía no escribirse. Si el correo saliera antes
    del commit y el commit fallara, el enlace llegaría con un token que no existe.
    """

    async def test_el_token_y_la_bitacora_se_confirman_antes_de_enviar_el_correo(self):
        h = make_harness()

        await h.service.forgot_password(CORREO)

        assert h.resend.orden == ["token", "bitacora", "commit", "envio"], (
            f"el orden fue {h.resend.orden}: el correo tiene que salir con el token y su fila ya confirmados"
        )

    async def test_se_confirma_una_sola_vez(self):
        h = make_harness()

        await h.service.forgot_password(CORREO)

        assert h.reset_repo.db.commits == 1, f"{h.reset_repo.db.commits} commits: el flujo tiene una sola transacción"

    @pytest.mark.parametrize("rol", ["student", "admin", "clinical_reviewer"])
    async def test_la_fila_lleva_la_cuenta_el_rol_y_el_correo_enmascarado(self, rol):
        h = make_harness(user=make_user(role=rol, email=CORREO, display_name="Ana"))

        await h.service.forgot_password(CORREO, ip="190.0.0.7")

        (fila,) = h.reset_repo.db.filas
        assert fila.action == "password_reset_requested"
        assert (fila.actor_id, fila.target_id, fila.target_type) == (h.user.id, h.user.id, "user")
        assert fila.actor_role == rol, f"la fila de «{rol}» quedó como «{fila.actor_role}»"
        assert fila.detail == {"email_masked": mask_email(CORREO)}
        assert CORREO not in str(fila.detail), "el correo quedó en claro en la bitácora"
        assert fila.ip_address == "190.0.0.7"

    async def test_si_la_bitacora_falla_no_se_confirma_nada_ni_sale_el_correo(self):
        """El token y su fila viajan juntos: sin la fila, no hay token ni enlace."""
        h = make_harness()

        class SesionQueFallaAlEscribir(SesionQueAnota):
            async def flush(self) -> None:
                raise RuntimeError("la bitácora no se pudo escribir")

        h.reset_repo.db = SesionQueFallaAlEscribir(h.resend.orden)

        with pytest.raises(RuntimeError, match="la bitácora no se pudo escribir"):
            await h.service.forgot_password(CORREO)

        assert "commit" not in h.resend.orden, "se confirmó un token cuya bitácora no se escribió"
        assert h.resend.enviados == 0, "salió un enlace de una petición que no quedó registrada"

    @pytest.mark.parametrize(
        "user",
        [
            None,
            make_user(email=CORREO, deleted_at=datetime.now(UTC)),
            make_user(email=CORREO, disabled_at=datetime.now(UTC), disabled_reason="prueba"),
        ],
        ids=["no-existe", "eliminada", "deshabilitada"],
    )
    async def test_sin_cuenta_no_se_escribe_ni_se_confirma_nada(self, user):
        h = make_harness(user=user)

        respuesta = await h.service.forgot_password(CORREO)

        assert h.resend.orden == [], f"sin cuenta que recuperar pasó esto: {h.resend.orden}"
        assert h.reset_repo.creados == []
        assert h.reset_repo.db.filas == []
        assert respuesta.message == "Si el email está registrado, recibirás instrucciones"


class TestElTokenNoSeRegistra:
    async def test_ni_el_token_ni_el_enlace_aparecen_en_los_logs(self, caplog):
        """El cuerpo del correo lleva el token en claro.

        Quien tenga acceso a los registros no puede tomar la cuenta de
        nadie. Se afirma sobre el token extraído del correo realmente
        enviado, no sobre uno inventado.
        """
        import re

        h = make_harness()
        with caplog.at_level(logging.DEBUG):
            await h.service.forgot_password(CORREO)

        token = re.search(r"/reset-password/([0-9a-f]{64})", h.resend.ultimo["body"]["html"]).group(1)
        todo = "\n".join(r.getMessage() for r in caplog.records)
        assert token not in todo, "el token de recuperación quedó escrito en los logs"
        assert "/reset-password/" not in todo, "el enlace de recuperación quedó escrito en los logs"

    async def test_la_direccion_se_enmascara_en_los_logs(self, caplog):
        h = make_harness()
        with caplog.at_level(logging.INFO):
            await h.service.forgot_password(CORREO)

        todo = "\n".join(r.getMessage() for r in caplog.records)
        assert CORREO not in todo, "la dirección completa quedó en los logs"
        assert "an…@academia.umb.edu.co" in todo


class TestLaPlantilla:
    def test_anuncia_exactamente_lo_que_el_token_dura(self):
        """La prueba anti-deriva.

        Si alguien sube la caducidad del token y no toca el texto, el
        estudiante lee una cosa y le pasa otra. Las dos salen de
        `RESET_TOKEN_EXPIRY_HOURS`, y esto lo fija.
        """
        _, html, texto = recuperacion_de_contrasena(
            nombre="Ana", enlace="https://soymabel.com/reset-password/abc", caduca_en_horas=RESET_TOKEN_EXPIRY_HOURS
        )
        assert f"caduca en {RESET_TOKEN_EXPIRY_HOURS} hora" in html
        assert f"caduca en {RESET_TOKEN_EXPIRY_HOURS} hora" in texto

    def test_hay_version_en_texto_plano_con_contenido(self):
        """No es un adorno: los filtros antispam penalizan el HTML sin
        alternativa, y hay quien lee el correo en modo texto."""
        _, _, texto = recuperacion_de_contrasena(nombre="Ana", enlace="https://x/y")
        assert len(texto) > 200
        assert "<" not in texto, "se coló maquetación en la versión de texto plano"

    def test_lleva_las_lineas_de_crisis(self):
        """Este es un servicio de salud mental y alguien puede abrir este
        correo en un mal momento. Las mismas líneas que ve en la
        aplicación tienen que estar aquí."""
        _, html, texto = recuperacion_de_contrasena(nombre="Ana", enlace="https://x/y")
        for pieza in (html, texto):
            assert "106" in pieza
            assert "123" in pieza

    def test_el_asunto_no_promete_nada_que_no_sea(self):
        asunto, _, _ = recuperacion_de_contrasena(nombre="Ana", enlace="https://x/y")
        assert asunto
        assert "contraseña" in asunto.lower()

    def test_el_enlace_aparece_pulsable_y_copiable(self):
        """El botón puede no renderizar (cliente antiguo, imágenes
        bloqueadas, VML ignorado). La dirección en claro es la red."""
        enlace = "https://soymabel.com/reset-password/deadbeef"
        _, html, _ = recuperacion_de_contrasena(nombre="Ana", enlace=enlace)
        assert f'href="{enlace}"' in html
        assert html.count(enlace) >= 2, "el enlace debería estar como botón y como texto copiable"
