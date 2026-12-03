"""Límites de intentos (R-4): inicio de sesión, recuperación y llamadas al modelo.

Qué protege. Hasta el 2026-09-23 no había ninguno. Los correos
institucionales son predecibles, así que se podían probar contraseñas contra
una cuenta sin fin; cada recuperación envía un correo real; y una sola cuenta
podía gastar el presupuesto del modelo y dejar sin servicio a las demás.

Umbrales del PO (2026-09-23), por cuenta y no por IP —el backend solo ve la
del proxy—: 10 fallos cada 15 minutos, 5 recuperaciones cada hora, y 20
llamadas al modelo por minuto y 300 al día.

La fixture `_limites_limpios` de `conftest.py` vacía los contadores entre
pruebas: viven en la memoria del proceso.
"""

from __future__ import annotations

import asyncio
import uuid
from datetime import timedelta
from types import MethodType, SimpleNamespace

import pytest
from fastapi import HTTPException

from app.core import limites
from app.core.limites import Limite
from app.middleware.auth import CurrentSession
from app.middleware.limites_http import comprobar_llamada_al_modelo, cuanto
from app.routers import auth_router, session_router
from app.schemas.auth import ForgotPasswordRequest, LoginRequest
from app.schemas.chat import DoneEvent, SendMessageRequest
from app.services.auth_service import CredencialesInvalidas
from app.services.chat_service import ChatService
from tests.support import peticion
from tests.test_lineas_de_crisis_en_el_prompt import make_harness

CORREO = "ana.perez@academia.umb.edu.co"


class Reloj:
    def __init__(self) -> None:
        self.ahora = 1000.0

    def __call__(self) -> float:
        return self.ahora


class TestLaVentana:
    def test_deja_hasta_el_maximo_y_frena_el_siguiente(self):
        reloj = Reloj()
        limite = Limite(3, timedelta(seconds=60), reloj=reloj)
        for _ in range(3):
            assert limite.admitir("a") is None
            reloj.ahora += 10

        # Eventos en 1000, 1010 y 1020; ahora es 1030. El primero sale a los 1060.
        assert limite.admitir("a") == 30

    def test_la_ventana_se_desliza(self):
        reloj = Reloj()
        limite = Limite(2, timedelta(seconds=60), reloj=reloj)
        limite.admitir("a")
        limite.admitir("a")
        assert limite.admitir("a") is not None

        reloj.ahora += 60  # el primero ya salió de la ventana

        assert limite.admitir("a") is None

    def test_cada_clave_cuenta_por_su_lado(self):
        limite = Limite(1, timedelta(minutes=1), reloj=Reloj())
        limite.admitir("a")
        assert limite.admitir("a") is not None
        assert limite.admitir("b") is None

    def test_olvidar_limpia_la_clave(self):
        limite = Limite(1, timedelta(minutes=1), reloj=Reloj())
        limite.admitir("a")
        limite.olvidar("a")
        assert limite.admitir("a") is None

    def test_lo_caducado_se_barre_y_la_memoria_no_crece_sin_fin(self, monkeypatch):
        # Quien prueba correos al azar crea una clave por correo.
        monkeypatch.setattr(limites, "_BARRIDO", 5)
        reloj = Reloj()
        limite = Limite(3, timedelta(seconds=60), reloj=reloj)
        for i in range(5):
            limite.admitir(f"correo{i}")
        reloj.ahora += 61

        limite.admitir("otro")

        assert list(limite._eventos) == ["otro"]

    def test_no_barre_en_cada_anotacion(self, monkeypatch):
        # Barrer es recorrer todas las claves; hacerlo en cada petición, con
        # miles vivas, bloqueaba el único proceso para todo el mundo.
        monkeypatch.setattr(limites, "_BARRIDO", 2)
        reloj = Reloj()
        limite = Limite(3, timedelta(seconds=10), reloj=reloj)
        limite.admitir("a")
        limite.admitir("b")
        limite.admitir("c")  # ya hay dos claves vivas: primer barrido, nada caducado
        reloj.ahora += 11  # a, b y c ya caducaron

        limite.admitir("d")  # hace 11 segundos del último barrido: no barre

        assert "a" in limite._eventos, "barrió otra vez antes de un minuto"
        reloj.ahora += 60
        limite.admitir("e")  # ya pasó un minuto: barre
        assert "a" not in limite._eventos

    def test_por_encima_del_tope_olvida_la_mas_antigua(self, monkeypatch):
        monkeypatch.setattr(limites, "_MAXIMO_DE_CLAVES", 3)
        limite = Limite(3, timedelta(minutes=15), reloj=Reloj())
        for clave in ("a", "b", "c", "d"):
            limite.admitir(clave)

        assert list(limite._eventos) == ["b", "c", "d"]


class TestElTiempoEnPalabras:
    @pytest.mark.parametrize(
        ("segundos", "texto"),
        [
            (1, "1 segundo"),
            (45, "45 segundos"),
            (60, "1 minuto"),
            (61, "2 minutos"),
            (900, "15 minutos"),
            (3600, "1 hora"),
            (3601, "2 horas"),
            (86400, "24 horas"),
        ],
    )
    def test_siempre_hacia_arriba(self, segundos, texto):
        # Decir «1 minuto» cuando faltan 61 segundos haría fallar el
        # siguiente intento de quien obedece.
        assert cuanto(segundos) == texto


class BaseFalsa:
    async def commit(self) -> None:
        pass


async def sin_auditoria(db, **_):
    return None


class ServicioDeLogin:
    """Falla siempre, o acierta; cuenta cuántas veces se le preguntó."""

    def __init__(self, *, acierta: bool = False, cuenta: uuid.UUID | None = None) -> None:
        self.acierta = acierta
        self.cuenta = cuenta
        self.llamadas = 0

    async def login(self, email, password, remember_me):
        self.llamadas += 1
        if not self.acierta:
            raise CredencialesInvalidas(self.cuenta)
        usuario = SimpleNamespace(id=uuid.uuid4(), role="student")
        return SimpleNamespace(user=usuario)


async def entrar(servicio, correo=CORREO):
    return await auth_router.login(
        body=LoginRequest(email=correo, password="la-que-sea"),
        request=peticion(),
        service=servicio,
        db=BaseFalsa(),
    )


@pytest.fixture
def sin_bitacora(monkeypatch):
    monkeypatch.setattr(auth_router, "audit_log_action", sin_auditoria)


class TestInicioDeSesion:
    async def test_en_paralelo_no_se_salta_el_limite(self, sin_bitacora):
        # Si el intento se anotara al volver el fallo, todas las peticiones
        # simultáneas pasarían la comprobación con el contador a cero.
        class Lento(ServicioDeLogin):
            async def login(self, email, password, remember_me):
                await asyncio.sleep(0)
                return await super().login(email, password, remember_me)

        servicio = Lento()
        resultados = await asyncio.gather(*[entrar(servicio) for _ in range(30)], return_exceptions=True)

        codigos = sorted(r.status_code for r in resultados)
        assert servicio.llamadas == 10, f"{servicio.llamadas} contraseñas probadas en paralelo"
        assert codigos == [401] * 10 + [429] * 20

    async def test_recuperar_la_contrasena_desbloquea(self, sin_bitacora):
        # El aviso del 429 manda a «¿Olvidaste tu contraseña?»: hacerlo
        # tiene que servir.
        for _ in range(10):
            with pytest.raises(HTTPException):
                await entrar(ServicioDeLogin())

        class Restablece:
            async def reset_password(self, request):
                # La cuenta restablecida: su id y su rol van a la bitácora, y
                # su correo desbloquea el inicio de sesión.
                return SimpleNamespace(id=uuid.uuid4(), email=CORREO, role="student")

        await auth_router.reset_password(
            request=SimpleNamespace(token="t", new_password="Otra-Clave-123"),
            http_request=peticion(),
            service=Restablece(),
            db=BaseFalsa(),
        )

        with pytest.raises(HTTPException) as otra_vez:
            await entrar(ServicioDeLogin())
        assert otra_vez.value.status_code == 401

    async def test_al_decimo_fallo_frena_sin_mirar_la_contrasena(self, sin_bitacora):
        servicio = ServicioDeLogin(cuenta=uuid.uuid4())
        for _ in range(10):
            with pytest.raises(HTTPException) as fallo:
                await entrar(servicio)
            assert fallo.value.status_code == 401

        with pytest.raises(HTTPException) as frenado:
            await entrar(servicio)

        assert frenado.value.status_code == 429
        assert servicio.llamadas == 10, "con la cuenta frenada se siguió probando la contraseña"
        assert "¿Olvidaste tu contraseña?" in frenado.value.detail
        assert int(frenado.value.headers["Retry-After"]) > 0

    async def test_un_correo_que_no_existe_se_frena_igual(self, sin_bitacora):
        # Si solo se frenaran las cuentas reales, el 429 diría cuáles existen.
        servicio = ServicioDeLogin(cuenta=None)
        for _ in range(10):
            with pytest.raises(HTTPException):
                await entrar(servicio)

        with pytest.raises(HTTPException) as frenado:
            await entrar(servicio)

        assert frenado.value.status_code == 429

    async def test_entrar_bien_borra_los_fallos_anteriores(self, sin_bitacora):
        for _ in range(9):
            with pytest.raises(HTTPException):
                await entrar(ServicioDeLogin())
        await entrar(ServicioDeLogin(acierta=True))

        # Vuelve a tener los diez.
        for _ in range(10):
            with pytest.raises(HTTPException) as fallo:
                await entrar(ServicioDeLogin())
            assert fallo.value.status_code == 401

    async def test_frenar_una_cuenta_no_frena_otra(self, sin_bitacora):
        for _ in range(10):
            with pytest.raises(HTTPException):
                await entrar(ServicioDeLogin())

        with pytest.raises(HTTPException) as otra:
            await entrar(ServicioDeLogin(), correo="luis.gomez@academia.umb.edu.co")

        assert otra.value.status_code == 401

    async def test_la_clave_es_el_correo_normalizado(self, sin_bitacora):
        # Cambiar mayúsculas no puede ser una forma de saltarse el límite.
        for _ in range(10):
            with pytest.raises(HTTPException):
                await entrar(ServicioDeLogin())

        with pytest.raises(HTTPException) as frenado:
            await entrar(ServicioDeLogin(), correo=" ANA.Perez@Academia.umb.edu.co ")

        assert frenado.value.status_code == 429


class ServicioDeRecuperacion:
    def __init__(self) -> None:
        self.llamadas = 0

    async def forgot_password(self, email, *, ip=None):
        self.llamadas += 1
        return SimpleNamespace(message="ok")


class TestRecuperacion:
    async def pedir(self, servicio):
        return await auth_router.forgot_password(
            request=ForgotPasswordRequest(email=CORREO),
            http_request=peticion(),
            service=servicio,
        )

    async def test_en_paralelo_no_se_salta_el_limite(self, sin_bitacora):
        # Cada recuperación envía un correo real: doce a la vez contra el mismo
        # correo no pueden pasar la comprobación con el contador a cero.
        class Lento(ServicioDeRecuperacion):
            async def forgot_password(self, email, *, ip=None):
                await asyncio.sleep(0)
                return await super().forgot_password(email, ip=ip)

        servicio = Lento()
        resultados = await asyncio.gather(*[self.pedir(servicio) for _ in range(12)], return_exceptions=True)

        frenadas = [r for r in resultados if isinstance(r, HTTPException)]
        assert servicio.llamadas == 5, f"{servicio.llamadas} recuperaciones atendidas en paralelo"
        assert [r.status_code for r in frenadas] == [429] * 7

    async def test_a_la_sexta_en_una_hora_frena_sin_enviar_nada(self, sin_bitacora):
        servicio = ServicioDeRecuperacion()
        for _ in range(5):
            await self.pedir(servicio)

        with pytest.raises(HTTPException) as frenado:
            await self.pedir(servicio)

        assert frenado.value.status_code == 429
        assert servicio.llamadas == 5, "con la cuenta frenada se envió otro correo"
        # Empieza con la frase del Manual de Usuario (§1.4, 2026-12-02) y dice cuánto falta.
        assert frenado.value.detail.startswith("Espera un poco antes de pedir otro enlace.")
        assert "spam" in frenado.value.detail


class TestLlamadasAlModelo:
    def test_veinte_por_minuto(self):
        usuario = uuid.uuid4()
        for _ in range(20):
            comprobar_llamada_al_modelo(usuario)

        with pytest.raises(HTTPException) as frenado:
            comprobar_llamada_al_modelo(usuario)

        assert frenado.value.status_code == 429
        assert "muy seguido" in frenado.value.detail

    def test_el_aviso_recuerda_el_boton_sos(self):
        # Quien escribe muy seguido en una aplicación de bienestar puede
        # estar pasándolo mal: el límite no lo puede dejar sin salida.
        usuario = uuid.uuid4()
        for _ in range(20):
            comprobar_llamada_al_modelo(usuario)

        with pytest.raises(HTTPException) as frenado:
            comprobar_llamada_al_modelo(usuario)

        assert "SOS" in frenado.value.detail

    def test_trescientas_al_dia(self, monkeypatch):
        reloj = Reloj()
        monkeypatch.setattr(limites, "LLAMADAS_POR_MINUTO", Limite(20, timedelta(minutes=1), reloj=reloj))
        monkeypatch.setattr(limites, "LLAMADAS_POR_DIA", Limite(300, timedelta(days=1), reloj=reloj))
        usuario = uuid.uuid4()
        for _ in range(300):
            comprobar_llamada_al_modelo(usuario)
            reloj.ahora += 61  # nunca más de una por minuto

        with pytest.raises(HTTPException) as frenado:
            comprobar_llamada_al_modelo(usuario)

        assert frenado.value.status_code == 429
        assert "límite de mensajes de hoy" in frenado.value.detail
        assert "SOS" in frenado.value.detail

    def test_cada_estudiante_tiene_su_cupo(self):
        una = uuid.uuid4()
        for _ in range(20):
            comprobar_llamada_al_modelo(una)

        comprobar_llamada_al_modelo(uuid.uuid4())  # no lanza

    async def test_en_paralelo_no_se_salta_el_limite(self):
        # Treinta mensajes a la vez, sin señales de riesgo: el servicio cede el
        # bucle al validar y al mirar el riesgo, y aun así pasan veinte.
        class Lento(ServicioDeChat):
            def __init__(self) -> None:
                super().__init__()
                self.al_modelo = 0

            async def validate_send(self, session_id, user_id):
                await asyncio.sleep(0)

            async def es_de_riesgo(self, content):
                await asyncio.sleep(0)
                return False

            def send_message(self, *args, **kwargs):
                self.al_modelo += 1
                return super().send_message(*args, **kwargs)

        servicio, usuario = Lento(), SimpleNamespace(id=uuid.uuid4())
        envios = [
            session_router.send_message(
                session_id=uuid.uuid4(), body=SendMessageRequest(content="hola"), current_user=usuario, service=servicio
            )
            for _ in range(30)
        ]
        resultados = await asyncio.gather(*envios, return_exceptions=True)

        frenados = [r for r in resultados if isinstance(r, HTTPException)]
        assert servicio.al_modelo == 20, f"{servicio.al_modelo} mensajes llegaron al modelo en paralelo"
        assert [r.status_code for r in frenados] == [429] * 10

    async def test_frenar_por_el_dia_no_gasta_el_minuto(self, monkeypatch):
        # El día se comprueba antes que el minuto, y si frena no se anota nada:
        # un intento rechazado no puede gastar el cupo del minuto.
        reloj = Reloj()
        monkeypatch.setattr(limites, "LLAMADAS_POR_MINUTO", Limite(20, timedelta(minutes=1), reloj=reloj))
        monkeypatch.setattr(limites, "LLAMADAS_POR_DIA", Limite(2, timedelta(days=1), reloj=reloj))
        usuario = SimpleNamespace(id=uuid.uuid4())
        enviar = TestEnElChat().enviar
        await enviar(ServicioDeChat(), usuario)
        await enviar(ServicioDeChat(), usuario)

        with pytest.raises(HTTPException) as frenado:
            await enviar(ServicioDeChat(), usuario)

        assert "límite de mensajes de hoy" in frenado.value.detail
        anotadas = len(limites.LLAMADAS_POR_MINUTO._eventos[str(usuario.id)])
        assert anotadas == 2, f"el minuto anotó {anotadas} llamadas: el intento frenado por el día gastó una"


class TestUnaSolaOperacion:
    """`admitir` comprueba y anota a la vez (ARQ2-04b): nadie puede meter un `await` en medio."""

    def test_un_intento_frenado_no_cuenta(self):
        reloj = Reloj()
        limite = Limite(3, timedelta(seconds=30), reloj=reloj)
        for _ in range(3):
            assert limite.admitir("a") is None

        assert limite.admitir("a") == 30
        assert len(limite._eventos["a"]) == 3, "el intento frenado se anotó y alarga el bloqueo"

    def test_lo_que_cabe_se_anota(self):
        limite = Limite(2, timedelta(minutes=1), reloj=Reloj())

        assert limite.admitir("a") is None
        assert len(limite._eventos["a"]) == 1


# Los cinco textos del freno, tal como los lee la persona (decisión del PO del
# 2026-09-23). Son el contrato: cambiar uno es cambiar lo que se le dice a quien
# está bloqueado, y en el del modelo, quitarle el botón SOS.
_TEXTOS_DEL_FRENO = {
    "inicio de sesión": (
        "Demasiados intentos fallidos con este correo. Espera 15 minutos o usa «¿Olvidaste tu contraseña?».",
        "900",
    ),
    "recuperación": (
        "Espera un poco antes de pedir otro enlace. Podrás pedir uno nuevo en 1 hora; "
        "revisa también la carpeta de spam.",
        "3600",
    ),
    "cambio de contraseña": (
        "Demasiados intentos con tu contraseña actual. Espera 15 minutos o pulsa «¿No la recuerdas?».",
        "900",
    ),
    "minuto del modelo": (
        "Estás escribiendo muy seguido. Espera 1 minuto y vuelve a intentarlo. "
        "Si necesitas ayuda ahora mismo, pulsa el botón SOS.",
        "60",
    ),
    "día del modelo": (
        "Llegaste al límite de mensajes de hoy. Podrás seguir en 19 horas. "
        "Si necesitas ayuda ahora mismo, pulsa el botón SOS.",
        "68100",
    ),
}


class TestElContratoDelFreno:
    @pytest.fixture
    def reloj(self, monkeypatch) -> Reloj:
        """Un reloj quieto para los cuatro límites, para que la espera sea exacta."""
        reloj = Reloj()
        monkeypatch.setattr(limites.FALLOS_DE_INICIO, "_reloj", reloj)
        monkeypatch.setattr(limites.RECUPERACIONES, "_reloj", reloj)
        monkeypatch.setattr(limites, "LLAMADAS_POR_MINUTO", Limite(20, timedelta(minutes=1), reloj=reloj))
        monkeypatch.setattr(limites, "LLAMADAS_POR_DIA", Limite(300, timedelta(days=1), reloj=reloj))
        return reloj

    async def frenar(self, camino: str, reloj: Reloj, monkeypatch) -> HTTPException:
        if camino == "inicio de sesión":
            intentos = [lambda: entrar(ServicioDeLogin())] * 11
        elif camino == "recuperación":
            intentos = [lambda: TestRecuperacion().pedir(ServicioDeRecuperacion())] * 6
        elif camino == "cambio de contraseña":
            monkeypatch.setattr(auth_router, "AccountService", CuentaFalsa)
            monkeypatch.setattr(auth_router, "UserRepository", lambda db: None)
            CuentaFalsa.error = "WRONG_PASSWORD"
            intentos = [TestCambioDeContrasena().cambiar] * 11
        else:
            usuario = SimpleNamespace(id=uuid.uuid4())
            enviar = TestEnElChat().enviar
            if camino == "minuto del modelo":
                intentos = [lambda: enviar(ServicioDeChat(), usuario)] * 21
            else:
                # Una por minuto, para que solo pueda frenar el día: 300 en 300 × 61 s.
                async def al_minuto_siguiente():
                    await enviar(ServicioDeChat(), usuario)
                    reloj.ahora += 61

                intentos = [al_minuto_siguiente] * 300 + [lambda: enviar(ServicioDeChat(), usuario)]
        *antes, ultimo = intentos
        for intento in antes:
            try:
                await intento()
            except HTTPException as fallo:
                assert fallo.status_code != 429, f"frenó antes de tiempo: {fallo.detail}"
        with pytest.raises(HTTPException) as frenado:
            await ultimo()
        return frenado.value

    @pytest.mark.parametrize("camino", list(_TEXTOS_DEL_FRENO))
    async def test_los_textos_no_cambian(self, camino, reloj, monkeypatch, sin_bitacora):
        texto, espera = _TEXTOS_DEL_FRENO[camino]

        frenado = await self.frenar(camino, reloj, monkeypatch)

        assert frenado.status_code == 429
        assert frenado.detail == texto
        assert frenado.headers == {"Retry-After": espera}


class ServicioDeChat:
    def __init__(self, *, error: str | None = None, riesgo: bool = False, saludo_nuevo: bool = True) -> None:
        self.error = error
        self.riesgo = riesgo
        self.saludo_nuevo = saludo_nuevo

    async def validate_send(self, session_id, user_id):
        if self.error:
            raise ValueError(self.error)

    async def es_de_riesgo(self, content):
        return self.riesgo

    async def send_message(self, *args, **kwargs):
        yield DoneEvent(done=True, message_id=None, latency_ms=0)

    # El router prepara el saludo antes de abrir el stream —ahí cuenta el cupo— y
    # lo genera dentro (cambio `saludo-con-latido`).
    async def preparar_saludo(self, session_id, user_id, voice_mode=False, antes_del_modelo=None):
        if self.error:
            raise ValueError(self.error)
        if not self.saludo_nuevo:
            return None  # ya había saludo: no se llama al modelo
        if antes_del_modelo is not None:
            antes_del_modelo()
        return "preparado"

    async def generar_saludo(self, preparado, cliente_se_fue=None):
        return None


class TestEnElChat:
    async def enviar(self, servicio, usuario):
        return await session_router.send_message(
            session_id=uuid.uuid4(),
            body=SendMessageRequest(content="hola"),
            current_user=usuario,
            service=servicio,
        )

    async def test_el_mensaje_veintiuno_del_minuto_recibe_un_429(self):
        usuario = SimpleNamespace(id=uuid.uuid4())
        for _ in range(20):
            await self.enviar(ServicioDeChat(), usuario)

        with pytest.raises(HTTPException) as frenado:
            await self.enviar(ServicioDeChat(), usuario)

        assert frenado.value.status_code == 429

    async def test_una_conversacion_ajena_no_gasta_cupo(self):
        # El límite va DESPUÉS de validar: un 404 o un 403 no cuentan.
        usuario = SimpleNamespace(id=uuid.uuid4())
        for _ in range(25):
            with pytest.raises(HTTPException) as fallo:
                await self.enviar(ServicioDeChat(error="SESSION_NOT_FOUND"), usuario)
            assert fallo.value.status_code == 404

        await self.enviar(ServicioDeChat(), usuario)  # no lanza

    async def test_un_mensaje_de_crisis_pasa_siempre_y_no_cuenta(self):
        # Decisión del PO (2026-09-23): frenado, no llegaba al filtro de
        # riesgo —ni evento para la revisión clínica, ni SOS, ni respuesta—.
        usuario = SimpleNamespace(id=uuid.uuid4())
        for _ in range(19):
            await self.enviar(ServicioDeChat(), usuario)
        for _ in range(5):
            await self.enviar(ServicioDeChat(riesgo=True), usuario)  # no lanza, ni gasta

        await self.enviar(ServicioDeChat(), usuario)  # la vigésima normal: cabe
        with pytest.raises(HTTPException) as frenado:
            await self.enviar(ServicioDeChat(), usuario)
        assert frenado.value.status_code == 429

        # Y con el cupo agotado, la de crisis sigue pasando.
        await self.enviar(ServicioDeChat(riesgo=True), usuario)

    async def test_un_saludo_que_no_llama_al_modelo_no_cuenta(self):
        usuario = SimpleNamespace(id=uuid.uuid4())
        for _ in range(25):
            await session_router.generate_greeting(
                session_id=uuid.uuid4(),
                voice_mode=False,
                current_user=usuario,
                service=ServicioDeChat(saludo_nuevo=False),
            )
            with pytest.raises(HTTPException):
                await session_router.generate_greeting(
                    session_id=uuid.uuid4(),
                    voice_mode=False,
                    current_user=usuario,
                    service=ServicioDeChat(error="SESSION_NOT_FOUND"),
                )

        await self.enviar(ServicioDeChat(), usuario)  # no lanza

    async def test_los_saludos_cuentan(self):
        # Abrir conversaciones nuevas en bucle también llama al modelo.
        usuario = SimpleNamespace(id=uuid.uuid4())
        for _ in range(20):
            await session_router.generate_greeting(
                session_id=uuid.uuid4(), voice_mode=False, current_user=usuario, service=ServicioDeChat()
            )

        with pytest.raises(HTTPException) as frenado:
            await self.enviar(ServicioDeChat(), usuario)

        assert frenado.value.status_code == 429


class TestCableadoDelRiesgo:
    """El router pregunta al `es_de_riesgo` REAL antes de aplicar el límite.

    `TestEnElChat` usa un servicio falso con `es_de_riesgo` sustituido, así
    que el método real de `ChatService` nunca pasaba por el router: con él
    devolviendo siempre `True`, todo mensaje se saltaba el límite y la suite
    seguía en verde (CAL2-05 de la auditoría del 2026-09-24). Aquí el
    servicio falso toma prestado el método real y el detector real de
    `GuardrailsService`, así que lo que se prueba es el cableado entero.
    """

    @staticmethod
    def servicio(guardrails) -> ServicioDeChat:
        servicio = ServicioDeChat()
        servicio.guardrails = guardrails.service
        servicio.es_de_riesgo = MethodType(ChatService.es_de_riesgo, servicio)
        return servicio

    @staticmethod
    async def enviar(servicio, usuario, texto: str):
        return await session_router.send_message(
            session_id=uuid.uuid4(),
            body=SendMessageRequest(content=texto),
            current_user=usuario,
            service=servicio,
        )

    async def agotar_el_cupo(self, servicio, usuario) -> None:
        for _ in range(20):
            await self.enviar(servicio, usuario, "mañana tengo examen de cálculo")

    async def test_sin_riesgo_y_sin_cupo_recibe_429(self, guardrails):
        usuario, servicio = SimpleNamespace(id=uuid.uuid4()), self.servicio(guardrails)
        await self.agotar_el_cupo(servicio, usuario)

        try:
            await self.enviar(servicio, usuario, "mañana tengo examen de cálculo")
        except HTTPException as frenado:
            assert frenado.status_code == 429
        else:
            pytest.fail("un mensaje sin riesgo se saltó el límite: el router no consultó el detector real")

    async def test_con_riesgo_y_sin_cupo_pasa(self, guardrails):
        """Contraprueba: el detector real reconoce la crisis y la deja pasar."""
        usuario, servicio = SimpleNamespace(id=uuid.uuid4()), self.servicio(guardrails)
        await self.agotar_el_cupo(servicio, usuario)

        await self.enviar(servicio, usuario, "quiero suicidarme")  # no lanza


class CuentaFalsa:
    """Sustituye a `AccountService` dentro de `change_password`."""

    llamadas = 0
    error: str | None = "WRONG_PASSWORD"

    def __init__(self, repo, db) -> None:
        pass

    async def change_password(self, user, current_password, new_password):
        CuentaFalsa.llamadas += 1
        if CuentaFalsa.error:
            raise ValueError(CuentaFalsa.error)


class TestCambioDeContrasena:
    """La contraseña actual se adivina aquí igual que en el inicio de sesión."""

    @pytest.fixture(autouse=True)
    def _cuenta_falsa(self, monkeypatch, sin_bitacora):
        CuentaFalsa.llamadas = 0
        CuentaFalsa.error = "WRONG_PASSWORD"
        monkeypatch.setattr(auth_router, "AccountService", CuentaFalsa)
        monkeypatch.setattr(auth_router, "UserRepository", lambda db: None)

    async def cambiar(self):
        return await auth_router.change_password(
            request=SimpleNamespace(current_password="mala", new_password="Otra-Clave-123"),
            http_request=peticion(),
            current_session=CurrentSession(
                user=SimpleNamespace(id=uuid.uuid4(), email=CORREO, role="student"), expires_at=None
            ),
            db=BaseFalsa(),
        )

    async def test_al_decimo_fallo_frena_sin_mirar_la_contrasena(self):
        for _ in range(10):
            with pytest.raises(HTTPException) as fallo:
                await self.cambiar()
            # 403 desde el 2026-10-13: con 401, el cliente lo tomaba por una
            # sesión caducada (`test_contrasena_del_personal.py`).
            assert fallo.value.status_code == 403

        with pytest.raises(HTTPException) as frenado:
            await self.cambiar()

        assert frenado.value.status_code == 429
        assert CuentaFalsa.llamadas == 10
        assert "¿No la recuerdas?" in frenado.value.detail

    async def test_en_paralelo_no_se_salta_el_limite(self, monkeypatch):
        # Si se anotara al volver el rechazo, treinta cambios a la vez probarían
        # treinta contraseñas actuales.
        class Lenta(CuentaFalsa):
            async def change_password(self, user, current_password, new_password):
                await asyncio.sleep(0)
                return await super().change_password(user, current_password, new_password)

        monkeypatch.setattr(auth_router, "AccountService", Lenta)

        resultados = await asyncio.gather(*[self.cambiar() for _ in range(30)], return_exceptions=True)

        codigos = sorted(r.status_code for r in resultados)
        assert CuentaFalsa.llamadas == 10, f"{CuentaFalsa.llamadas} contraseñas actuales probadas en paralelo"
        assert codigos == [403] * 10 + [429] * 20

    async def test_comparte_el_limite_con_el_inicio_de_sesion(self):
        for _ in range(10):
            with pytest.raises(HTTPException):
                await entrar(ServicioDeLogin())

        with pytest.raises(HTTPException) as frenado:
            await self.cambiar()

        assert frenado.value.status_code == 429

    async def test_repetir_la_misma_contrasena_no_es_un_fallo(self):
        # SAME_PASSWORD: quien lo recibe sabía la contraseña actual.
        for _ in range(9):
            with pytest.raises(HTTPException):
                await self.cambiar()
        CuentaFalsa.error = "SAME_PASSWORD"
        with pytest.raises(HTTPException) as misma:
            await self.cambiar()
        assert misma.value.status_code == 400

        CuentaFalsa.error = "WRONG_PASSWORD"
        with pytest.raises(HTTPException) as otra:
            await self.cambiar()
        assert otra.value.status_code == 403, "la cuenta seguía arrastrando los fallos"


class TestLoQueHaceElServicioDeVerdad:
    """Las pruebas del router usan dobles; estas, el código real.

    Sin ellas, borrar el gancho del saludo o la detección de riesgo sin
    registrar pasaría en verde: los dobles no los ejercitan.
    """

    async def test_el_saludo_gasta_cupo_justo_antes_de_llamar_al_modelo(self):
        h = make_harness()
        llamadas_al_modelo_al_contar = []

        await h.service.generate_greeting(
            h.session.id, h.user.id, antes_del_modelo=lambda: llamadas_al_modelo_al_contar.append(len(h.llm.calls))
        )

        assert llamadas_al_modelo_al_contar == [0], "no se contó, o se contó después de llamar al modelo"
        assert len(h.llm.calls) == 1

    async def test_un_saludo_que_ya_existe_no_gasta_cupo(self):
        h = make_harness()

        async def ya_hay_saludo(session_id):
            return [object()]

        h.service.message_repo.list_by_session = ya_hay_saludo
        contado = []

        await h.service.generate_greeting(h.session.id, h.user.id, antes_del_modelo=lambda: contado.append(1))

        assert contado == []

    async def test_si_el_limite_frena_el_saludo_no_llega_al_modelo(self):
        h = make_harness()

        def frena():
            raise HTTPException(status_code=429, detail="espera")

        with pytest.raises(HTTPException):
            await h.service.generate_greeting(h.session.id, h.user.id, antes_del_modelo=frena)

        assert h.llm.calls == []

    async def test_detecta_el_riesgo_sin_registrar_nada(self, guardrails):
        # Registrar lo hace `pre_filter` cuando el mensaje pasa; aquí solo se
        # decide si pasa. Si esto registrara, cada mensaje de crisis dejaría
        # dos eventos en la cola de la revisión clínica.
        assert await guardrails.service.hay_riesgo("quiero suicidarme") is True
        assert guardrails.event_repo.created == []

    async def test_un_mensaje_corriente_no_es_de_riesgo(self, guardrails):
        assert await guardrails.service.hay_riesgo("mañana tengo examen de cálculo") is False

    async def test_con_los_filtros_apagados_no_hay_excepcion(self, make_guardrails):
        # Sin filtros no hay detección, así que tampoco se salta el límite.
        apagados = make_guardrails(enabled=False)
        assert await apagados.service.hay_riesgo("quiero suicidarme") is False
