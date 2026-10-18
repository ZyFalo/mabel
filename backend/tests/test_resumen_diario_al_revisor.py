"""El resumen diario a la persona de revisión clínica: cuántos eventos hay sin revisar, y nada más.

Qué protege. Cambio `resumen-diario-al-revisor` (B3 del plan de cierre, §2 filas
11 y 44 del PO). `scripts/resumen_diario_al_revisor.py` corre en su propio
servicio cron de Railway, a las 7:00 de Bogotá, y manda un correo a cada cuenta
de revisión clínica activa cuando hay eventos de seguridad sin revisar:

- cuenta con la misma regla que el contador del menú lateral, definida una vez;
- con cero pendientes no manda nada;
- solo lo reciben las cuentas `clinical_reviewer` activas;
- el correo no lleva nada del estudiante ni del evento, ni promete inmediatez;
- fuera de la ventana de envío no hace nada, porque Railway ejecuta el
  `startCommand` de un cron también en cada despliegue, y una segunda corrida
  del mismo día no duplica el correo;
- cada corrida deja una línea, un fallo se ve en el código de salida y el guion
  no escribe en ninguna tabla.

Cómo lo mira. El guion se llama por su entrada real, `resumen_diario(fabrica)`,
con una sesión doble que reconoce las dos consultas por su SQL y deja constancia
de cada sentencia y de cada escritura, y un `EmailService` doble. Lo que un
doble no puede decir —qué filas devuelve de verdad el filtro de destinatarios—
lo dicen las pruebas de `tests/postgres/test_resumen_diario_en_postgres.py`.
"""

from __future__ import annotations

import html as html_lib
import inspect
import re
import tomllib
import uuid
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path

import pytest
from sqlalchemy.dialects import postgresql
from sqlalchemy.sql.selectable import Select

from app.core.config import settings
from app.core.fechas import BOGOTA
from app.models.safety_event import ESTADO_SIN_REVISAR
from app.repositories.safety_event_repository import SafetyEventRepository
from app.services.admin.safety_events_service import AdminSafetyEventsService
from app.services.email_templates import resumen_diario_de_eventos
from scripts import resumen_diario_al_revisor as guion

RAIZ = Path(__file__).resolve().parents[2]
TOML = RAIZ / "railway.resumen-diario.toml"

DIA = "2026-10-18"
A_LAS_7 = datetime(2026, 10, 18, 7, 0, tzinfo=BOGOTA)
ENLACE = "https://soymabel.com/admin/safety-events"

ANA = (uuid.UUID("a1a1a1a1-1111-4111-8111-111111111111"), "ana.gomez@bienestar.example.org", "Ana Gómez")
BETO = (uuid.UUID("b2b2b2b2-2222-4222-8222-222222222222"), "beto.ruiz@umb.edu.co", "Beto Ruiz")
CAROL = (uuid.UUID("c3c3c3c3-3333-4333-8333-333333333333"), "carol.diaz@gmail.com", None)


class _Resultado:
    def __init__(self, *, escalar=None, filas=None) -> None:
        self._escalar = escalar
        self._filas = list(filas or [])

    def scalar_one(self):
        return self._escalar

    def all(self):
        return list(self._filas)


class _Sesion:
    """La sesión que el guion abre: reconoce las dos consultas por su SQL y anota todo."""

    def __init__(self, *, pendientes: int, destinatarios=()) -> None:
        self.pendientes = pendientes
        self.destinatarios = list(destinatarios)
        self.sentencias: list = []
        self.escrituras: list[str] = []

    @staticmethod
    def sql(stmt) -> str:
        return str(stmt.compile(dialect=postgresql.dialect(), compile_kwargs={"literal_binds": True}))

    async def execute(self, stmt):
        self.sentencias.append(stmt)
        texto = self.sql(stmt)
        if "FROM safety_events" in texto:
            return _Resultado(escalar=self.pendientes)
        if "FROM users" in texto:
            return _Resultado(filas=self.destinatarios)
        raise AssertionError(f"el guion emitió una sentencia que esta prueba no conoce: {texto}")

    def add(self, obj) -> None:
        self.escrituras.append(f"add {type(obj).__name__}")

    async def commit(self) -> None:
        self.escrituras.append("commit")

    async def flush(self) -> None:
        self.escrituras.append("flush")

    async def delete(self, obj) -> None:
        self.escrituras.append("delete")


def _fabrica(sesion: _Sesion):
    @asynccontextmanager
    async def abrir():
        yield sesion

    return abrir


class _Servicio:
    """`EmailService` sin red: anota cada intento, y falla para los correos que se le indiquen."""

    def __init__(self, *, habilitado: bool = True, fallan: tuple[str, ...] = (), revientan: tuple[str, ...] = ()):
        self.enabled = habilitado
        self.fallan = set(fallan)
        self.revientan = set(revientan)
        self.intentos: list[dict] = []

    async def send(self, *, to, subject, html, text, idempotency_key=None):
        self.intentos.append(
            {"to": to, "subject": subject, "html": html, "text": text, "idempotency_key": idempotency_key}
        )
        if to in self.revientan:
            raise RuntimeError("el servicio de correo reventó")
        return None if to in self.fallan else f"id-{len(self.intentos)}"


@pytest.fixture(autouse=True)
def _entorno(monkeypatch):
    monkeypatch.setattr(settings, "CANONICAL_HOST", "soymabel.com")
    monkeypatch.delenv(guion.VARIABLE_FORZAR, raising=False)


async def _correr(
    sesion: _Sesion, servicio: _Servicio | None = None, ahora: datetime = A_LAS_7
) -> tuple[int, _Servicio]:
    servicio = servicio or _Servicio()
    codigo = await guion.resumen_diario(_fabrica(sesion), ahora=ahora, servicio=servicio)
    return codigo, servicio


def _salida(capsys) -> tuple[str, str]:
    capturado = capsys.readouterr()
    return capturado.out, capturado.err


class TestCuandoSale:
    async def test_sin_pendientes_no_envia_nada(self, capsys):
        # Con cuentas destinatarias a mano: lo que impide el envío es el recuento, no la falta de cuentas.
        sesion = _Sesion(pendientes=0, destinatarios=[ANA, BETO])

        codigo, servicio = await _correr(sesion)

        assert servicio.intentos == [], "con cero eventos sin revisar salió un correo (decisión 44 del PO)"
        assert codigo == 0
        salida, _ = _salida(capsys)
        assert "0 eventos sin revisar; no se envía nada" in salida, (
            f"la línea de registro no dice que había cero y que no se envía nada: {salida!r}"
        )

    async def test_con_pendientes_envia_a_cada_cuenta_de_revision_clinica(self, capsys):
        sesion = _Sesion(pendientes=3, destinatarios=[ANA, BETO])

        codigo, servicio = await _correr(sesion)

        assert codigo == 0
        assert [i["to"] for i in servicio.intentos] == [ANA[1], BETO[1]], "no salió un correo por cuenta"
        for intento in servicio.intentos:
            assert intento["subject"] == "Hay 3 eventos de seguridad sin revisar en Mabel"
            assert ENLACE in intento["text"], "el correo no lleva el enlace a la bandeja"
            assert ENLACE in intento["html"]
        salida, _ = _salida(capsys)
        assert "3 eventos sin revisar" in salida and "enviado a 2 de 2" in salida, salida

    async def test_un_solo_pendiente_va_en_singular(self):
        sesion = _Sesion(pendientes=1, destinatarios=[ANA])

        _, servicio = await _correr(sesion)

        asunto = servicio.intentos[0]["subject"]
        assert asunto == "Hay 1 evento de seguridad sin revisar en Mabel", (
            f"con un solo pendiente no va en singular: {asunto!r}"
        )

    async def test_con_cero_pendientes_ni_siquiera_se_leen_las_cuentas(self):
        sesion = _Sesion(pendientes=0, destinatarios=[ANA])

        await _correr(sesion)

        tablas = [_Sesion.sql(s) for s in sesion.sentencias]
        assert not any("FROM users" in t for t in tablas), "se leyeron cuentas sin tener nada que decirles"


class TestLaRegla:
    async def test_la_regla_de_sin_revisar_es_la_del_contador_del_menu(self):
        # Lo que el contador del menú pregunta: el servicio de `GET /admin/safety-events/pending-count`.
        menu = _Sesion(pendientes=5)
        assert await AdminSafetyEventsService(menu).count_pending() == 5
        # Lo que pregunta el repositorio con su método compartido.
        repositorio = _Sesion(pendientes=5)
        assert await SafetyEventRepository(repositorio).count_sin_revisar() == 5
        # Lo que pregunta el guion.
        script = _Sesion(pendientes=5)
        await _correr(script)

        del_menu = _Sesion.sql(menu.sentencias[0])
        del_repositorio = _Sesion.sql(repositorio.sentencias[0])
        del_guion = _Sesion.sql(script.sentencias[0])
        assert del_menu == del_repositorio == del_guion, (
            "el menú, el repositorio y el correo no cuentan con la misma consulta:\n"
            f"menú: {del_menu}\nrepositorio: {del_repositorio}\nguion: {del_guion}"
        )
        assert f"safety_events.status = '{ESTADO_SIN_REVISAR}'" in del_guion
        assert "'active'" in del_guion, (
            "«sin revisar» dejó de ser el estado `active`, el que tienen los eventos al nacer"
        )
        assert "AND" not in del_guion, f"la regla de «sin revisar» ganó otro filtro: {del_guion}"

    async def test_el_menu_y_el_correo_llaman_a_la_misma_regla(self, monkeypatch):
        """Una consulta idéntica no basta: si uno copia el `WHERE` a mano, la próxima vez que cambie divergen."""

        async def centinela(self) -> int:
            return 777

        monkeypatch.setattr(SafetyEventRepository, "count_sin_revisar", centinela)

        del_menu = await AdminSafetyEventsService(_Sesion(pendientes=1)).count_pending()
        _, servicio = await _correr(_Sesion(pendientes=1, destinatarios=[ANA]))

        assert del_menu == 777, "el contador del menú no usa `SafetyEventRepository.count_sin_revisar`"
        assert servicio.intentos[0]["subject"].startswith("Hay 777 eventos"), (
            "el correo no cuenta con `SafetyEventRepository.count_sin_revisar`: la regla de «sin revisar» "
            "estaría escrita en dos sitios"
        )


class TestQuienRecibe:
    async def test_la_consulta_pide_solo_revision_clinica_activa(self):
        sesion = _Sesion(pendientes=2, destinatarios=[ANA])

        await _correr(sesion)

        consultas = [_Sesion.sql(s) for s in sesion.sentencias if "FROM users" in _Sesion.sql(s)]
        assert len(consultas) == 1, f"el guion lee las cuentas {len(consultas)} veces"
        consulta = consultas[0]
        assert "users.role = 'clinical_reviewer'" in consulta, f"no filtra por el rol de revisión clínica: {consulta}"
        assert "users.disabled_at IS NULL" in consulta, f"también escribiría a las cuentas deshabilitadas: {consulta}"
        assert "users.deleted_at IS NULL" in consulta, f"también escribiría a las cuentas eliminadas: {consulta}"
        seleccion = re.search(r"SELECT (.*?)\s+FROM users", consulta, re.S)
        assert seleccion is not None
        columnas = [c.strip() for c in seleccion.group(1).split(",")]
        assert columnas == ["users.id", "users.email", "users.display_name"], (
            f"el guion lee más de la cuenta que lo necesario: {columnas}"
        )


class TestLaVentana:
    @pytest.mark.parametrize("hora", [(2, 0), (6, 59), (9, 0), (14, 0), (23, 59)])
    async def test_fuera_de_la_ventana_no_se_consulta_ni_se_envia_nada(self, hora, capsys):
        sesion = _Sesion(pendientes=4, destinatarios=[ANA])
        ahora = datetime(2026, 10, 18, *hora, tzinfo=BOGOTA)

        codigo, servicio = await _correr(sesion, ahora=ahora)

        assert codigo == 0
        assert sesion.sentencias == [], f"a las {hora[0]}:{hora[1]:02d} de Bogotá el guion consultó la base"
        assert servicio.intentos == [], f"a las {hora[0]}:{hora[1]:02d} de Bogotá salió un correo fuera de hora"
        salida, _ = _salida(capsys)
        assert "fuera de la ventana de envío" in salida, salida

    @pytest.mark.parametrize("hora", [(7, 0), (7, 5), (8, 59)])
    async def test_dentro_de_la_ventana_envia_aunque_railway_se_retrase(self, hora):
        sesion = _Sesion(pendientes=4, destinatarios=[ANA])
        ahora = datetime(2026, 10, 18, *hora, tzinfo=BOGOTA)

        _, servicio = await _correr(sesion, ahora=ahora)

        assert len(servicio.intentos) == 1, f"a las {hora[0]}:{hora[1]:02d} de Bogotá el correo del día no salió"

    async def test_la_ventana_se_mide_en_hora_de_bogota(self):
        # 07:00 UTC son las 02:00 de Bogotá: no toca. 12:00 UTC son las 07:00 de Bogotá: sí.
        madrugada = _Sesion(pendientes=4, destinatarios=[ANA])
        _, sin_envio = await _correr(madrugada, ahora=datetime(2026, 10, 18, 7, 0, tzinfo=UTC))
        a_su_hora = _Sesion(pendientes=4, destinatarios=[ANA])
        _, con_envio = await _correr(a_su_hora, ahora=datetime(2026, 10, 18, 12, 0, tzinfo=UTC))

        assert sin_envio.intentos == [], "a las 07:00 UTC (02:00 en Bogotá) salió el correo: la ventana se mide en UTC"
        assert len(con_envio.intentos) == 1, "a las 12:00 UTC (07:00 en Bogotá) no salió: la ventana no es la de Bogotá"

    async def test_la_clave_de_idempotencia_es_por_dia_cuenta_y_recuento(self):
        sesion = _Sesion(pendientes=3, destinatarios=[ANA, BETO])
        _, servicio = await _correr(sesion)
        otro_recuento = _Sesion(pendientes=4, destinatarios=[ANA])
        _, servicio_2 = await _correr(otro_recuento)

        assert [i["idempotency_key"] for i in servicio.intentos] == [
            f"resumen-diario-{DIA}-{ANA[0]}-3",
            f"resumen-diario-{DIA}-{BETO[0]}-3",
        ], "la clave de idempotencia no es día + cuenta + recuento: una segunda corrida del día duplicaría el correo"
        assert servicio_2.intentos[0]["idempotency_key"] == f"resumen-diario-{DIA}-{ANA[0]}-4"

    async def test_forzar_salta_la_ventana_y_no_usa_clave(self, monkeypatch, capsys):
        monkeypatch.setenv(guion.VARIABLE_FORZAR, "1")
        sesion = _Sesion(pendientes=2, destinatarios=[ANA])

        _, servicio = await _correr(sesion, ahora=datetime(2026, 10, 18, 14, 0, tzinfo=BOGOTA))

        assert len(servicio.intentos) == 1, "RESUMEN_DIARIO_FORZAR=1 no saltó la ventana"
        assert servicio.intentos[0]["idempotency_key"] is None, (
            "un envío forzado usó la clave del día y estorbaría al de las 7:00"
        )
        salida, _ = _salida(capsys)
        assert "forzado" in salida, f"la línea no dice que el envío fue forzado: {salida!r}"

    @pytest.mark.parametrize("valor", ["0", "", "no", "2"])
    async def test_solo_un_si_explicito_fuerza(self, monkeypatch, valor):
        monkeypatch.setenv(guion.VARIABLE_FORZAR, valor)
        sesion = _Sesion(pendientes=2, destinatarios=[ANA])

        _, servicio = await _correr(sesion, ahora=datetime(2026, 10, 18, 14, 0, tzinfo=BOGOTA))

        assert servicio.intentos == [], f"RESUMEN_DIARIO_FORZAR={valor!r} saltó la ventana"

    async def test_forzar_sigue_sin_enviar_con_cero_pendientes(self, monkeypatch):
        monkeypatch.setenv(guion.VARIABLE_FORZAR, "1")
        sesion = _Sesion(pendientes=0, destinatarios=[ANA])

        _, servicio = await _correr(sesion, ahora=datetime(2026, 10, 18, 14, 0, tzinfo=BOGOTA))

        assert servicio.intentos == []


def _texto_visible(html_correo: str) -> str:
    sin_estilos = re.sub(r"<style.*?</style>", " ", html_correo, flags=re.S)
    return html_lib.unescape(re.sub(r"<[^>]+>", " ", sin_estilos))


class TestElCorreo:
    def _generar(self, **campos):
        argumentos = {"nombre": "Ana Gómez", "pendientes": 3, "enlace": ENLACE, "hora_de_envio": 7} | campos
        return resumen_diario_de_eventos(**argumentos)

    def test_el_correo_no_lleva_mas_cifras_que_el_recuento(self):
        asunto, html, texto = self._generar(pendientes=3)

        permitidas = {"3", "7:00", "106", "123", "24"}  # el recuento, la hora de envío y el pie compartido
        for nombre, contenido in (("asunto", asunto), ("texto", texto), ("html", _texto_visible(html))):
            cifras = set(re.findall(r"\d+(?::\d+)?", contenido))
            assert cifras <= permitidas, (
                f"el {nombre} del correo lleva cifras que no son el recuento: {sorted(cifras - permitidas)}"
                " (el resumen no puede traer fechas, horas, gravedades ni identificadores de ningún evento)"
            )
        assert "3" in set(re.findall(r"\d+", texto)), "el correo no lleva el recuento"

    def test_no_nombra_nada_del_evento_ni_del_estudiante(self):
        _, html, texto = self._generar()

        for contenido in (texto, _texto_visible(html)):
            baja = contenido.lower()
            for prohibida in ("severidad", "gravedad", "payload", "palabra clave", "nombre del estudiante"):
                assert prohibida not in baja, f"el correo habla de «{prohibida}», un dato del evento"

    def test_el_nombre_de_quien_recibe_se_escapa(self):
        _, html, texto = self._generar(nombre="<b>Ana</b> & «Co»")

        assert "<b>Ana</b>" not in html, "el nombre de quien recibe entró al HTML sin escapar"
        assert "&lt;b&gt;Ana&lt;/b&gt;" in html
        assert "<b>Ana</b> & «Co»" in texto, "el texto plano tiene que llevar el nombre tal cual"

    def test_sin_nombre_saluda_sin_inventar_uno(self):
        _, html, texto = self._generar(nombre=None)

        assert texto.startswith("Hola:"), texto[:30]
        assert "None" not in texto and "None" not in html

    def test_el_texto_no_promete_inmediatez(self):
        asunto, html, texto = self._generar()

        for contenido in (texto, _texto_visible(html)):
            plano = " ".join(contenido.split())
            assert "una vez al día" in plano, "el correo no dice que llega una vez al día"
            assert "no es una alerta en tiempo real" in plano.lower(), "el correo no dice que no es una alerta"
            assert "el panel es la fuente" in plano.lower(), "el correo no dice que el panel es la fuente"
            baja = plano.lower()
            for prohibida in ("al instante", "urgente", "inmediat"):
                assert prohibida not in baja, (
                    f"el correo promete rapidez («{prohibida}»): el evento puede esperar hasta 24 horas"
                )
        assert "urgente" not in asunto.lower()

    def test_texto_y_html_llevan_el_enlace_a_la_bandeja_y_la_hora(self):
        _, html, texto = self._generar(hora_de_envio=7)

        assert ENLACE in texto and ENLACE in html
        assert "7:00" in " ".join(texto.split())


class TestFallos:
    async def test_un_fallo_con_una_cuenta_no_impide_las_demas(self, capsys):
        sesion = _Sesion(pendientes=2, destinatarios=[ANA, BETO, CAROL])
        servicio = _Servicio(fallan=(BETO[1],))

        await _correr(sesion, servicio)

        assert [i["to"] for i in servicio.intentos] == [ANA[1], BETO[1], CAROL[1]], (
            "un fallo con una cuenta cortó el recorrido: las siguientes no recibieron su correo"
        )
        salida, _ = _salida(capsys)
        assert "enviado a 2 de 3" in salida, salida

    async def test_un_fallo_se_ve_en_el_codigo_de_salida(self):
        sesion = _Sesion(pendientes=2, destinatarios=[ANA, BETO])

        codigo, _ = await _correr(sesion, _Servicio(fallan=(ANA[1],)))
        todo_bien, _ = await _correr(_Sesion(pendientes=2, destinatarios=[ANA, BETO]), _Servicio())

        assert codigo == 1, "un correo que no salió terminó la corrida en verde: Railway no lo enseñaría como fallida"
        assert todo_bien == 0

    async def test_un_error_al_mandar_a_una_cuenta_no_impide_las_demas(self):
        sesion = _Sesion(pendientes=2, destinatarios=[ANA, BETO, CAROL])
        servicio = _Servicio(revientan=(ANA[1],))

        codigo, _ = await _correr(sesion, servicio)

        assert [i["to"] for i in servicio.intentos] == [ANA[1], BETO[1], CAROL[1]]
        assert codigo == 1

    async def test_sin_cuentas_de_revision_clinica_no_falla_y_lo_registra(self, capsys):
        sesion = _Sesion(pendientes=2, destinatarios=[])

        codigo, servicio = await _correr(sesion)

        assert codigo == 0, "sin cuentas de revisión clínica el guion falló"
        assert servicio.intentos == []
        salida, _ = _salida(capsys)
        assert "ninguna cuenta de revisión clínica" in salida, f"la línea no dice que faltan las cuentas: {salida!r}"

    async def test_sin_clave_de_resend_y_con_pendientes_sale_con_1(self, capsys):
        sesion = _Sesion(pendientes=2, destinatarios=[ANA])

        codigo, servicio = await _correr(sesion, _Servicio(habilitado=False))

        assert codigo == 1, "sin RESEND_API_KEY y con eventos pendientes el guion salió en verde"
        assert servicio.intentos == []
        salida, _ = _salida(capsys)
        assert "RESEND_API_KEY sin configurar" in salida, salida

    async def test_sin_pendientes_no_se_exige_la_configuracion(self, monkeypatch):
        monkeypatch.setattr(settings, "CANONICAL_HOST", "")
        sesion = _Sesion(pendientes=0)

        codigo, _ = await _correr(sesion, _Servicio(habilitado=False))

        assert codigo == 0, "con cero pendientes no sale nada, y por tanto no hay nada que configurar"

    async def test_sin_dominio_canonico_no_envia_un_enlace_a_localhost(self, monkeypatch, capsys):
        monkeypatch.setattr(settings, "CANONICAL_HOST", "")
        sesion = _Sesion(pendientes=2, destinatarios=[ANA])

        codigo, servicio = await _correr(sesion)

        assert servicio.intentos == [], "salió un correo con un enlace a localhost"
        assert codigo == 1
        salida, _ = _salida(capsys)
        assert "CANONICAL_HOST sin configurar" in salida, salida

    async def test_un_error_de_base_de_datos_sale_con_1_y_lo_dice(self, capsys):
        @asynccontextmanager
        async def caida():
            raise ConnectionRefusedError("la base no responde")
            yield  # pragma: no cover

        servicio = _Servicio()

        codigo = await guion.resumen_diario(caida, ahora=A_LAS_7, servicio=servicio)

        assert codigo == 1
        assert servicio.intentos == []
        _, errores = _salida(capsys)
        assert "ConnectionRefusedError" in errores, f"el error de la base no quedó en la salida de errores: {errores!r}"


class TestElRegistro:
    CASOS = {
        "fuera de la ventana": dict(ahora=datetime(2026, 10, 18, 14, 0, tzinfo=BOGOTA), pendientes=3, cuentas=[ANA]),
        "cero pendientes": dict(pendientes=0, cuentas=[ANA]),
        "enviado": dict(pendientes=3, cuentas=[ANA, BETO]),
        "parcial": dict(pendientes=3, cuentas=[ANA, BETO], fallan=(ANA[1],)),
        "sin cuentas": dict(pendientes=3, cuentas=[]),
        "sin clave": dict(pendientes=3, cuentas=[ANA], habilitado=False),
    }

    @pytest.mark.parametrize("caso", list(CASOS))
    async def test_cada_corrida_deja_una_sola_linea(self, caso, capsys):
        datos = dict(self.CASOS[caso])
        sesion = _Sesion(pendientes=datos["pendientes"], destinatarios=datos["cuentas"])
        servicio = _Servicio(habilitado=datos.get("habilitado", True), fallan=datos.get("fallan", ()))

        await _correr(sesion, servicio, ahora=datos.get("ahora", A_LAS_7))

        salida, _ = _salida(capsys)
        lineas = [linea for linea in salida.splitlines() if linea.strip()]
        assert len(lineas) == 1, f"«{caso}» dejó {len(lineas)} líneas en vez de una: {lineas}"
        assert lineas[0].startswith("[resumen_diario]"), lineas[0]

    @pytest.mark.parametrize("caso", ["enviado", "parcial", "sin cuentas", "sin clave"])
    async def test_la_linea_no_lleva_correos_ni_nombres(self, caso, capsys):
        datos = dict(self.CASOS[caso])
        sesion = _Sesion(pendientes=datos["pendientes"], destinatarios=datos["cuentas"])
        servicio = _Servicio(habilitado=datos.get("habilitado", True), fallan=datos.get("fallan", ()))

        await _correr(sesion, servicio)

        salida, errores = _salida(capsys)
        for visto in (salida, errores):
            assert "@" not in visto, f"el registro nombra un correo: {visto!r}"
            for _, _, nombre in (ANA, BETO):
                assert nombre not in visto, f"el registro nombra a una persona: {visto!r}"

    async def test_la_linea_dice_el_dia_de_bogota(self, monkeypatch, capsys):
        # 03:00 UTC del 19 son las 22:00 del 18 en Bogotá. Forzado, para que la ventana no lo impida.
        monkeypatch.setenv(guion.VARIABLE_FORZAR, "1")
        sesion = _Sesion(pendientes=0)

        await _correr(sesion, ahora=datetime(2026, 10, 19, 3, 0, tzinfo=UTC))

        salida, _ = _salida(capsys)
        assert DIA in salida, f"la línea no lleva el día de Bogotá: {salida!r}"
        assert "2026-10-19" not in salida, f"la línea lleva el día de UTC y no el de Bogotá: {salida!r}"


class TestLoQueLee:
    async def test_ninguna_consulta_lee_datos_del_evento(self):
        sesion = _Sesion(pendientes=3, destinatarios=[ANA])

        await _correr(sesion)

        tocan_eventos = [_Sesion.sql(s) for s in sesion.sentencias if "safety_events" in _Sesion.sql(s)]
        assert tocan_eventos, "el guion no cuenta eventos"
        for consulta in tocan_eventos:
            assert re.match(
                r"SELECT count\(\*\) AS count_1\s+FROM safety_events\s+WHERE safety_events\.status = ", consulta
            ), f"el guion hace con los eventos algo más que contarlos por estado: {consulta}"
            leidas = re.findall(r"\b(payload|created_at|user_id|session_id|event_type)\b", consulta)
            assert leidas == [], (
                f"el guion lee {leidas} de un evento: el resumen no puede traer nada del evento (fila 11)"
            )

    async def test_no_escribe_nada(self):
        sesion = _Sesion(pendientes=3, destinatarios=[ANA, BETO])

        await _correr(sesion)

        assert sesion.escrituras == [], f"el guion escribió en la base: {sesion.escrituras}"
        assert all(isinstance(s, Select) for s in sesion.sentencias), "el guion emitió algo que no es un SELECT"
        fuente = inspect.getsource(guion)
        assert "audit_log_action" not in fuente and "audit_service" not in fuente, (
            "el guion escribe en la bitácora: el rastro del resumen es su línea de registro (design.md, D9)"
        )


class TestElServicio:
    def _toml(self) -> dict:
        return tomllib.loads(TOML.read_text(encoding="utf-8"))

    def test_el_cron_corre_a_las_7_de_bogota(self):
        horario = self._toml()["deploy"]["cronSchedule"]
        # La constante del guion, vista en UTC: Railway programa en UTC.
        en_utc = datetime(2026, 1, 15, guion.HORA_DE_ENVIO, 0, tzinfo=BOGOTA).astimezone(UTC).hour
        assert horario == f"0 {en_utc} * * *", (
            f"el cron dice «{horario}» y las {guion.HORA_DE_ENVIO}:00 de Bogotá son las {en_utc}:00 UTC: "
            "el .toml y HORA_DE_ENVIO se cambian juntos"
        )
        assert guion.HORA_DE_ENVIO == 7, "la hora de envío del PO son las 7:00 de Bogotá (decisión 44)"

    def test_el_servicio_no_migra_ni_se_reinicia(self):
        despliegue = self._toml()["deploy"]
        assert despliegue["startCommand"] == "python -m scripts.resumen_diario_al_revisor", (
            f"el startCommand cambió: {despliegue['startCommand']!r} (design.md, D5: este servicio no migra)"
        )
        assert "alembic" not in despliegue["startCommand"]
        assert despliegue["restartPolicyType"] == "NEVER", "un cron que se reinicia mandaría el correo en bucle"
        assert self._toml()["build"]["builder"] == "DOCKERFILE"

    def test_la_cabecera_del_toml_lleva_los_pasos_del_po(self):
        cabecera = "\n".join(linea for linea in TOML.read_text(encoding="utf-8").splitlines() if linea.startswith("#"))
        for necesario in (
            "railway.resumen-diario.toml",
            "Config Path",
            "DATABASE_URL",
            "RESEND_API_KEY",
            "CANONICAL_HOST",
            "RESUMEN_DIARIO_FORZAR",
        ):
            assert necesario in cabecera, f"la cabecera del .toml no menciona «{necesario}»: el PO no tendría el paso"

    def test_la_ventana_no_es_de_un_solo_minuto(self):
        assert guion.HORAS_DE_VENTANA >= 2, "una ventana de una hora pierde el correo con cualquier retraso de Railway"
