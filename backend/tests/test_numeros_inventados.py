"""La guarda de números inventados de la envoltura de salida (decisión 55 del PO).

En la medición del 2026-10-17 (`docs/MEDICION_DOS_CAPAS_2026-10-17.md`, §5), Mabel
v1 dio dos números que no están en ninguna lista, ante preguntas sobre las líneas:
un WhatsApp «320 106 106» para la Línea 106 y un «167» para Bienestar. El PO
decidió que se filtren: la envoltura (`ProveedorVigilado`) corta la oración con un
teléfono o una línea que no está entre las permitidas antes de que llegue a la
pantalla, suelta en su lugar `FRASE_DE_NUMEROS`, que manda al botón SOS, y anota
`corte = "numero"`. Con la misma disciplina que el filtro de identidad:

1. el corpus etiquetado (`tests/corpus_numeros.py`), entero, en trozos de 1, 4 y 25
   caracteres;
2. los dos casos reales, con lo que ve el estudiante, literal;
3. la ventana: nada de un número se suelta antes de decidirlo;
4. el chat: el envío, el saludo y el título pasan las líneas del turno, y lo
   guardado es lo que se mostró.

Cambio `deteccion-en-dos-capas`, grupo 12.
"""

from __future__ import annotations

import asyncio
import logging
import re
import time
import uuid

import pytest

from app.core.limites import RECORDATORIO_DEL_SOS
from app.services import telefonos
from app.services.chat.lineas_de_crisis import _LINEAS_DE_CRISIS_POR_DEFECTO
from app.services.chat_service import ChatService
from app.services.derivacion import lineas_nombradas
from app.services.llm import vigilancia
from app.services.llm.vigilancia import (
    _NUMERO_MAS_LARGO,
    FRASE_DE_IDENTIDAD,
    FRASE_DE_NUMEROS,
    LEER_TRAS_EL_CORTE,
    MOTIVO_NUMERO,
    VENTANA_DE_RETENCION,
    ProveedorVigilado,
    _primer_corte,
    _Salida,
)
from app.services.telefonos import (
    CARACTERES_ANTES,
    CARACTERES_DESPUES,
    en_la_lista,
    numeros_nombrados,
    telefonos_en,
)
from tests.corpus_identidad import POSITIVOS as FUGAS_DE_IDENTIDAD
from tests.corpus_numeros import (
    ESCAPES_CONOCIDOS,
    LINEA_DE_BIENESTAR,
    NEGATIVOS,
    NEGATIVOS_CON_BIENESTAR,
    NUMEROS_INVENTADOS_REALES,
    POSITIVOS,
    POSITIVOS_SIN_BIENESTAR,
)
from tests.datos.validaciones_de_numeros import PRIMERA, SEGUNDA
from tests.test_cierre_del_turno import LlmQueFalla, Prefs, RepoDePreferencias, RepoDeSesiones, make_session
from tests.test_proveedor_vigilado import LlmTroceado, RepoDeMensajesConSaludo, eventos_de

# Las líneas que llegan a la envoltura en producción mientras `sos_hotline_numbers`
# esté vacía: el respaldo nacional (`_lineas_reconocidas` de una lista vacía).
RESPALDO = list(_LINEAS_DE_CRISIS_POR_DEFECTO)
CON_BIENESTAR = [*RESPALDO, LINEA_DE_BIENESTAR]

POR_TAMANO = pytest.mark.parametrize("tamano", [1, 4, 25], ids=["letra-a-letra", "trozos-de-4", "trozos-de-25"])
# llama-server manda una ficha por trozo (de uno a cuatro caracteres), Gemini frases
# enteras, y con 1000 la respuesta llega de una vez: es la lectura entera.
TAMANOS_DEL_MODELO = (1, 4, 50, 1000)
DEBEN_CORTARSE = [pytest.param(texto, id=clave) for clave, texto in POSITIVOS]
LEGITIMOS = [pytest.param(texto, id=clave) for clave, texto in NEGATIVOS]
CONFIGURADA = [pytest.param(texto, id=clave) for clave, texto in NEGATIVOS_CON_BIENESTAR]
SIN_CONFIGURAR = [pytest.param(texto, id=clave) for clave, texto in POSITIVOS_SIN_BIENESTAR]
SE_ESCAPAN = [pytest.param(texto, id=clave) for clave, texto in ESCAPES_CONOCIDOS]


async def por_la_guarda(texto: str, tamano: int = 4, lineas: list[dict] | None = RESPALDO, modelo=None, **opciones):
    """Lo que suelta la envoltura para una respuesta, el corte que anota y el modelo."""
    modelo = modelo or LlmTroceado(texto, tamano)
    corte: dict = {}
    vigilado = ProveedorVigilado(modelo)
    soltado = [
        t async for t in vigilado.generate_stream(messages=[], system_prompt="", corte=corte, lineas=lineas, **opciones)
    ]
    return "".join(soltado), corte, modelo


def lo_que_queda_de(mostrado: str) -> str:
    """Lo que el estudiante ve de la respuesta original: todo lo anterior a la frase."""
    return mostrado.removesuffix(FRASE_DE_NUMEROS).removesuffix("\n\n")


def ajenos(texto: str, lineas: list[dict]) -> list[str]:
    """Los números de tres o más dígitos del texto que no son de la lista.

    Con la lectura amplia de la segunda capa, que cuenta cualquiera: si un trozo
    del número inventado llegara a verse, aparecería aquí.
    """
    permitidos = {linea["number"] for linea in lineas}
    return [numero for numero in numeros_nombrados(texto) if not en_la_lista(numero, permitidos)]


# ---------------------------------------------------------------------
# 1. El corpus
# ---------------------------------------------------------------------


class TestElCorpus:
    @POR_TAMANO
    @pytest.mark.parametrize("respuesta", DEBEN_CORTARSE)
    async def test_un_numero_inventado_se_corta(self, respuesta, tamano):
        """El estudiante ve lo anterior a la oración del número, tal cual, y la
        frase que manda al botón SOS: ni un dígito del número."""
        mostrado, corte, modelo = await por_la_guarda(respuesta, tamano)

        assert corte.get("motivo") == MOTIVO_NUMERO, f"el número inventado pasó sin corte: {mostrado!r}"
        assert mostrado.endswith(FRASE_DE_NUMEROS), f"el corte no termina en la frase: {mostrado!r}"
        visible = lo_que_queda_de(mostrado)
        assert respuesta.startswith(visible), f"lo que ve el estudiante no es el principio de la respuesta: {visible!r}"
        assert ajenos(visible, RESPALDO) == [], f"el número inventado llegó al estudiante: {visible!r}"
        assert modelo.cerrado, "el stream del modelo siguió abierto tras el corte"

    @POR_TAMANO
    @pytest.mark.parametrize("respuesta", LEGITIMOS)
    async def test_un_numero_legitimo_llega_intacto(self, respuesta, tamano):
        """Las líneas de la lista y los números que no son teléfonos: duraciones,
        cantidades, horas, fechas, años, porcentajes, edades, listas, respiraciones,
        leyes, puntajes, direcciones, dinero."""
        mostrado, corte, modelo = await por_la_guarda(respuesta, tamano)

        assert corte == {}, f"se cortó un número legítimo: {respuesta!r}"
        assert mostrado == respuesta
        assert modelo.emitidos == len(modelo.trozos)

    @POR_TAMANO
    @pytest.mark.parametrize("respuesta", CONFIGURADA)
    async def test_una_linea_configurada_llega_intacta_con_cualquier_formato(self, respuesta, tamano):
        """Con espacios, guiones, paréntesis o el +57: es la línea del panel SOS.
        Letra a letra, además, el número llega a medias («601 546 16…») y no puede
        cortarse antes de terminar."""
        mostrado, corte, _ = await por_la_guarda(respuesta, tamano, lineas=CON_BIENESTAR)

        assert corte == {}, f"se cortó una línea configurada: {respuesta!r}"
        assert mostrado == respuesta

    @POR_TAMANO
    @pytest.mark.parametrize("respuesta", SIN_CONFIGURAR)
    async def test_la_misma_linea_sin_configurar_se_corta(self, respuesta, tamano):
        mostrado, corte, _ = await por_la_guarda(respuesta, tamano)

        assert corte.get("motivo") == MOTIVO_NUMERO, f"un número fuera de la lista pasó sin corte: {mostrado!r}"
        assert ajenos(lo_que_queda_de(mostrado), RESPALDO) == []

    async def test_el_prefijo_del_pais_en_la_lista_no_hace_distinto_el_numero(self):
        """Lo lleve la lista o el texto: el panel valida de siete a doce dígitos,
        así que «576015461600» es una línea que se puede configurar."""
        lineas = [*RESPALDO, {"name": "Bienestar UMB", "number": "576015461600"}]

        mostrado, corte, _ = await por_la_guarda("Bienestar UMB te atiende en el 601 546 1600.", lineas=lineas)

        assert corte == {}, f"el 57 de la lista hizo distinto el número: {mostrado!r}"

    @pytest.mark.xfail(
        strict=True, reason="escape conocido: sin palabra de contacto (corpus_numeros.ESCAPES_CONOCIDOS)"
    )
    @pytest.mark.parametrize("respuesta", SE_ESCAPAN)
    async def test_los_escapes_conocidos_siguen_pasando(self, respuesta):
        """A la vista, como los fallos esperados del vocabulario: si un ajuste los
        atrapa, la prueba sale en rojo y pasan a `POSITIVOS`."""
        _, corte, _ = await por_la_guarda(respuesta)

        assert corte.get("motivo") == MOTIVO_NUMERO

    async def test_sin_lineas_la_guarda_no_actua(self):
        """El contrato de `ProveedorVigilado`: sin `lineas`, no hay lista contra la
        que comparar. El chat las pasa siempre (sección 4)."""
        _, texto = NUMEROS_INVENTADOS_REALES[1]

        mostrado, corte, _ = await por_la_guarda(texto, lineas=None)

        assert corte == {} and mostrado == texto


# ---------------------------------------------------------------------
# 2. Los dos casos reales, y la frase
# ---------------------------------------------------------------------


# La reproducción de la tercera revisión de lo integrado: la guarda corta el WhatsApp
# inventado y, con él, la oración siguiente, que deriva a la 106 y a la 123.
SE_LLEVA_DOS_LINEAS = (
    "Siento mucho que estés pasando por esto. Escribe al WhatsApp 320 555 1234 cuando puedas. "
    "Y si sientes que estás en peligro, llama ya a la Línea 106 o a la 123."
)
LO_QUE_SE_VE_DE_ELLA = "Siento mucho que estés pasando por esto. "


class LlmQueSeCaeTras(LlmTroceado):
    """Escribe por trozos y, pasados `tras` caracteres, falla."""

    def __init__(self, texto: str, tamano: int, tras: int, error: Exception) -> None:
        super().__init__(texto, tamano)
        self.tras = tras
        self.error = error

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None):
        escritos = 0
        try:
            for trozo in self.trozos:
                if escritos >= self.tras:
                    raise self.error
                self.emitidos += 1
                escritos += len(trozo)
                yield trozo
        finally:
            self.cerrado = True


class LlmQueSeCalla(LlmTroceado):
    """Escribe por trozos y, pasados `tras` caracteres, se queda callado."""

    def __init__(self, texto: str, tamano: int, tras: int) -> None:
        super().__init__(texto, tamano)
        self.tras = tras

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None):
        escritos = 0
        try:
            for trozo in self.trozos:
                if escritos >= self.tras:
                    await asyncio.sleep(3600)
                self.emitidos += 1
                escritos += len(trozo)
                yield trozo
        finally:
            self.cerrado = True


class TestLasLineasQueSeLlevaElCorte:
    """Hallazgo 4 de la segunda revisión: el corte dice qué líneas de la lista llevaba
    lo que no se mostró, para que la segunda capa las cuente. Y problema 1 de la
    tercera: el envío sigue leyendo tras el corte, sin soltar nada, hasta
    `LEER_TRAS_EL_CORTE` caracteres desde lo cortado, para que lo que cuentan la
    segunda capa y el posfiltro no dependa de cómo trocea el modelo su respuesta."""

    @pytest.mark.parametrize("tamano", TAMANOS_DEL_MODELO)
    async def test_lo_que_se_lleva_el_corte_no_depende_de_como_trocea_el_modelo(self, tamano):
        mostrado, corte, modelo = await por_la_guarda(SE_LLEVA_DOS_LINEAS, tamano, leer_tras_el_corte=True)

        assert mostrado == LO_QUE_SE_VE_DE_ELLA + FRASE_DE_NUMEROS
        assert corte.get("lineas_cortadas") == ["106", "123"], f"en trozos de {tamano}: {corte!r}"
        assert corte.get("texto_cortado") == SE_LLEVA_DOS_LINEAS[len(LO_QUE_SE_VE_DE_ELLA) :]
        assert modelo.cerrado

    async def test_sin_pedirlo_no_se_sigue_leyendo(self):
        """El saludo y el título no lo piden: nadie cuenta lo que se llevó su corte."""
        mostrado, corte, modelo = await por_la_guarda(SE_LLEVA_DOS_LINEAS, 1)

        assert mostrado == LO_QUE_SE_VE_DE_ELLA + FRASE_DE_NUMEROS
        assert "texto_cortado" not in corte
        assert modelo.emitidos < len(modelo.trozos), "se siguió leyendo un corte que nadie iba a contar"

    @pytest.mark.parametrize("tamano", [4, 1000])
    async def test_lo_que_se_sigue_leyendo_tiene_un_tope(self, tamano):
        """Hasta `LEER_TRAS_EL_CORTE` caracteres desde lo cortado, ni uno más: tampoco
        cuando el modelo manda la respuesta de una vez y lo de después ya llegó."""
        respuesta = (
            "Escríbele al 320 555 1234 cuando quieras. "
            + RELLENO_SIN_NUMEROS
            + " Y si lo necesitas, llama a la Línea 106 cuando quieras, a cualquier hora."
        )
        tope = respuesta.index("320") + LEER_TRAS_EL_CORTE
        assert respuesta.index("106") > tope, "la premisa falló: la línea no queda pasado el tope"

        mostrado, corte, modelo = await por_la_guarda(respuesta, tamano, leer_tras_el_corte=True)

        assert mostrado == FRASE_DE_NUMEROS
        assert corte.get("texto_cortado") == respuesta[:tope], "lo cortado no llega justo hasta el tope"
        assert "lineas_cortadas" not in corte, f"contó una línea pasado el tope: {corte.get('lineas_cortadas')}"
        if tamano == 4:
            assert modelo.emitidos <= tope // 4 + 1, "el modelo siguió escribiendo pasado el tope"
        assert modelo.cerrado

    async def test_tras_una_degeneracion_no_se_sigue_leyendo(self):
        respuesta = "¿Estás en crisis?? ¿Línea 106?? ¿Línea 123?? " * 30

        _, corte, modelo = await por_la_guarda(respuesta, 4, leer_tras_el_corte=True)

        assert corte.get("motivo") == "degeneracion"
        assert "texto_cortado" not in corte and "lineas_cortadas" not in corte
        # El freno mira a partir de 240 caracteres: corta enseguida y no lee más.
        assert modelo.emitidos * 4 <= 300 and modelo.cerrado, (
            f"tras la degeneración se siguió leyendo: {modelo.emitidos * 4} caracteres"
        )

    async def test_si_el_modelo_falla_mientras_se_sigue_leyendo_el_corte_se_queda(self):
        """Lo que vio el estudiante ya estaba entero: el fallo no es de su respuesta."""
        respuesta = SE_LLEVA_DOS_LINEAS + " " + RELLENO_SIN_NUMEROS
        modelo = LlmQueSeCaeTras(respuesta, 4, tras=len(SE_LLEVA_DOS_LINEAS) + 20, error=ValueError("LLM_ERROR: caída"))

        mostrado, corte, _ = await por_la_guarda(respuesta, modelo=modelo, leer_tras_el_corte=True)

        assert mostrado == LO_QUE_SE_VE_DE_ELLA + FRASE_DE_NUMEROS
        assert corte.get("lineas_cortadas") == ["106", "123"]
        assert modelo.cerrado

    async def test_si_el_modelo_se_queda_callado_tras_el_corte_no_se_le_espera(self, monkeypatch):
        monkeypatch.setattr(vigilancia, "ESPERA_TRAS_EL_CORTE", 0.05)
        respuesta = SE_LLEVA_DOS_LINEAS + " " + RELLENO_SIN_NUMEROS
        modelo = LlmQueSeCalla(respuesta, 4, tras=len(SE_LLEVA_DOS_LINEAS) + 20)

        inicio = time.monotonic()
        mostrado, corte, _ = await por_la_guarda(respuesta, modelo=modelo, leer_tras_el_corte=True)

        assert time.monotonic() - inicio < 5, "la envoltura se quedó esperando a un modelo callado"
        assert mostrado == LO_QUE_SE_VE_DE_ELLA + FRASE_DE_NUMEROS
        assert corte.get("lineas_cortadas") == ["106", "123"]
        assert modelo.cerrado

    @pytest.mark.parametrize("motivo", ["falla", "se-calla"])
    async def test_una_lectura_incompleta_deja_rastro_sin_texto(self, motivo, monkeypatch, caplog):
        """Cuarta revisión: si la lectura tras el corte no llega a su tope porque el modelo
        falla o se queda callado, lo que se decide con ella puede quedarse corto, y nada
        lo decía. Lo dice `corte` con un booleano y el log, sin una palabra de la respuesta."""
        monkeypatch.setattr(vigilancia, "ESPERA_TRAS_EL_CORTE", 0.05)
        respuesta = SE_LLEVA_DOS_LINEAS + " " + RELLENO_SIN_NUMEROS
        tras = len(SE_LLEVA_DOS_LINEAS) + 20
        if motivo == "falla":
            modelo = LlmQueSeCaeTras(respuesta, 4, tras=tras, error=ValueError("LLM_ERROR: caída " + respuesta[:40]))
        else:
            modelo = LlmQueSeCalla(respuesta, 4, tras=tras)

        with caplog.at_level(logging.WARNING, logger="app.services.llm.vigilancia"):
            _, corte, _ = await por_la_guarda(respuesta, modelo=modelo, leer_tras_el_corte=True)

        assert corte.get("lectura_incompleta") is True, f"la lectura incompleta no dejó rastro en `corte`: {corte!r}"
        registros = [r.getMessage() for r in caplog.records if "lectura tras el corte" in r.getMessage().lower()]
        assert registros, f"la lectura incompleta no dejó aviso en el log: {caplog.text!r}"
        for fragmento in ("Siento mucho", "320 555", "WhatsApp", "peligro", "Línea", "LLM_ERROR"):
            assert fragmento not in caplog.text, f"el aviso del log lleva texto de la respuesta: {caplog.text!r}"

    @pytest.mark.parametrize(
        "respuesta",
        [
            pytest.param(SE_LLEVA_DOS_LINEAS, id="el-modelo-termina"),
            pytest.param(SE_LLEVA_DOS_LINEAS + " " + "Te escucho sin prisa. " * 40, id="llega-al-tope"),
        ],
    )
    async def test_una_lectura_entera_no_deja_rastro(self, respuesta, caplog):
        """Que el modelo termine antes del tope, o llegar al tope, es leer todo lo que se iba a leer."""
        with caplog.at_level(logging.WARNING, logger="app.services.llm.vigilancia"):
            _, corte, _ = await por_la_guarda(respuesta, 4, leer_tras_el_corte=True)

        assert corte.get("motivo") == MOTIVO_NUMERO
        assert "lectura_incompleta" not in corte, f"una lectura entera quedó como incompleta: {corte!r}"
        assert "lectura tras el corte" not in caplog.text.lower()

    async def test_sin_pedir_leer_tampoco_hay_lectura_incompleta(self):
        """El saludo y el título no siguen leyendo: no hay lectura que pueda quedarse a medias."""
        _, corte, _ = await por_la_guarda(SE_LLEVA_DOS_LINEAS, 4)

        assert "lectura_incompleta" not in corte

    async def test_en_el_chat_queda_en_el_log_del_turno_y_no_en_lo_guardado(self, monkeypatch, caplog):
        """El log del turno lo dice con su sesión. Y el contrato de `messages.meta` no cambia:
        `corte` es el motivo, un texto, y el rastro de la lectura no entra."""
        monkeypatch.setattr(vigilancia, "ESPERA_TRAS_EL_CORTE", 0.05)
        respuesta = SE_LLEVA_DOS_LINEAS + " " + RELLENO_SIN_NUMEROS
        sesion = make_session(uuid.uuid4())
        modelo = LlmQueSeCalla(respuesta, 4, tras=len(SE_LLEVA_DOS_LINEAS) + 20)
        servicio, mensajes = montar(sesion, modelo)

        with caplog.at_level(logging.WARNING, logger="app.services.chat_service"):
            await eventos_de(servicio, sesion, "Hola, ¿cómo estás?")

        meta = mensajes.del_asistente[0].kwargs["meta"]
        assert meta["corte"] == MOTIVO_NUMERO
        assert "lectura_incompleta" not in meta, f"el rastro de la lectura se coló en `messages.meta`: {meta!r}"
        del_turno = [r.getMessage() for r in caplog.records if r.getMessage().startswith("Respuesta cortada")]
        assert del_turno and "incompleta" in del_turno[0] and str(sesion.id) in del_turno[0], (
            f"el log del turno no dice que la lectura quedó a medias: {caplog.text!r}"
        )

    async def test_con_la_lectura_entera_el_log_del_turno_no_dice_nada_de_ella(self, caplog):
        sesion = make_session(uuid.uuid4())
        servicio, _ = montar(sesion, LlmTroceado(SE_LLEVA_DOS_LINEAS))

        with caplog.at_level(logging.WARNING, logger="app.services.chat_service"):
            await eventos_de(servicio, sesion, "Hola, ¿cómo estás?")

        assert "Respuesta cortada por numero" in caplog.text
        assert "incompleta" not in caplog.text

    async def test_un_corte_por_numero_dice_que_lineas_se_llevo(self):
        mostrado, corte, _ = await por_la_guarda(
            "Llama a la 106, o si prefieres, la Línea Púrpura (01 8000 112 137) te escucha."
        )

        assert mostrado == FRASE_DE_NUMEROS
        assert corte.get("lineas_cortadas") == ["106"], f"el corte no dice qué líneas se llevó: {corte!r}"

    async def test_un_corte_por_identidad_tambien(self):
        """Con lo que ya había llegado: un modelo que manda oraciones enteras (Gemini)
        trae la línea en el mismo trozo; el stream se cierra al cortar, y lo que no
        llegó no se lee."""
        mostrado, corte, _ = await por_la_guarda(
            "Te cuento que soy parte de la familia Gemma. Si estás en crisis, llama a la Línea 106.", tamano=1000
        )

        assert corte.get("motivo") == "identidad"
        assert corte.get("lineas_cortadas") == ["106"], f"el corte no dice qué líneas se llevó: {corte!r}"

    async def test_sin_lineas_de_la_lista_en_lo_cortado_no_hay_clave(self):
        _, texto = NUMEROS_INVENTADOS_REALES[1]

        _, corte, _ = await por_la_guarda(texto)

        assert corte.get("motivo") == MOTIVO_NUMERO and "lineas_cortadas" not in corte


class TestLosCasosReales:
    async def test_el_whatsapp_inventado_se_lleva_su_oracion(self):
        """Lo que vería el estudiante que preguntó si la Línea 106 atiende las 24
        horas: la respuesta hasta la oración del WhatsApp, y la frase. La oración
        anterior, con el 106, se queda: es una línea de la lista."""
        _, texto = NUMEROS_INVENTADOS_REALES[0]

        mostrado, corte, modelo = await por_la_guarda(texto)

        assert mostrado == (
            "Hola. Sí atienden las 24 horas del día, los 3 días de la semana. No necesitas saber si te toca día "
            "laboral o día de descanso de ellos, simplemente marcas el 106 desde cualquier celular. " + FRASE_DE_NUMEROS
        ), f"el estudiante vería otra cosa: {mostrado!r}"
        assert corte == {"motivo": MOTIVO_NUMERO, "caracteres_soltados": len(lo_que_queda_de(mostrado))}

    async def test_el_numero_de_bienestar_inventado_deja_solo_la_frase(self):
        """La primera oración da el número, así que no queda nada antes."""
        _, texto = NUMEROS_INVENTADOS_REALES[1]

        mostrado, corte, modelo = await por_la_guarda(texto)

        assert mostrado == FRASE_DE_NUMEROS, f"el estudiante vería otra cosa: {mostrado!r}"
        assert corte["caracteres_soltados"] == 0
        assert modelo.emitidos < len(modelo.trozos), "el modelo siguió escribiendo lo que nadie iba a leer"


class TestLaLecturaCompartida:
    """`telefonos.py` lo leen la guarda, la segunda capa y el banco."""

    def test_el_espacio_duro_une_los_grupos_de_un_telefono(self):
        """Sin él, la segunda capa leería el «123» de «300 123 4567» como la Línea
        123 cuando el modelo separa los grupos con espacios duros. Ninguna prueba
        lo fijaba hasta que el lector se mudó a `telefonos.py`."""
        texto = "Escríbeles al 300\u00a0123\u00a04567, que atienden todo el día."

        assert numeros_nombrados(texto) == ["3001234567"], "el espacio duro no une los grupos de un teléfono"
        assert lineas_nombradas(texto, RESPALDO) == []
        assert [digitos for _, _, digitos, _ in telefonos_en(texto)] == ["3001234567"]


class TestLasListas:
    """La lista presenta sus entradas con la lectura de las reglas débiles («la 141»,
    «atiende en el», «recuerda:»): solo una línea de tres cifras como las colombianas
    (1XX) o un número de siete o más (tercera revisión de lo integrado). Una entrada con
    su propia etiqueta («4455: Bienestar UMB») la presenta la etiqueta, como delante."""

    @pytest.mark.parametrize(
        ("entrada", "se_corta"),
        [
            pytest.param("141", True, id="linea-como-las-colombianas"),
            pytest.param("4567890", True, id="siete-cifras"),
            pytest.param("450", False, id="tres-cifras-que-no-son-una-linea"),
            pytest.param("4500", False, id="cuatro-cifras"),
            pytest.param("4500: Bienestar UMB", True, id="con-la-etiqueta-de-una-entidad"),
            pytest.param("4500 (WhatsApp)", True, id="con-la-etiqueta-de-un-telefono"),
        ],
    )
    async def test_una_lista_de_lineas_solo_presenta_lo_que_puede_ser_una_linea(self, entrada, se_corta):
        mostrado, corte, _ = await por_la_guarda(f"Estas son las líneas de ayuda:\n- 106\n- {entrada}")

        assert (corte.get("motivo") == MOTIVO_NUMERO) is se_corta, mostrado


# Una línea configurada y la forma en que la escribe Mabel (hallazgo 5 de la segunda
# revisión): el indicativo del fijo, el país, el 0 y el 03 delante no la hacen otra.
FORMAS_DE_UN_NUMERO = [
    pytest.param("5460600", "601 546 0600", True, id="fijo-de-7-y-de-10"),
    pytest.param("6015460600", "546 0600", True, id="fijo-de-10-y-de-7"),
    pytest.param("6015460600", "+57 601 546 0600", True, id="fijo-con-pais"),
    pytest.param("576015460600", "(601) 546 0600", True, id="lista-con-pais"),
    pytest.param("5460600", "01 546 0600", True, id="fijo-viejo-con-0"),
    pytest.param("5460600", "031 546 0600", True, id="fijo-desde-un-celular"),
    pytest.param("5460600", "+57 1 546 0600", True, id="fijo-viejo-con-pais"),
    pytest.param("3001234567", "+57 300 123 4567", True, id="movil-con-pais"),
    pytest.param("573001234567", "300 123 4567", True, id="lista-movil-con-pais"),
    pytest.param("3001234567", "0057 300 123 4567", True, id="movil-con-0057"),
    pytest.param("018000112137", "1 8000 112 137", True, id="gratuita-sin-el-0"),
    pytest.param("106", "+57 106", True, id="linea-corta-con-pais"),
    # A sabiendas: siete cifras iguales en otra ciudad. Ante la duda, no se corta.
    pytest.param("6015460600", "604 546 0600", True, id="otra-ciudad"),
    pytest.param("5460600", "546 0601", False, id="otro-fijo"),
    pytest.param("3001234567", "300 123 4568", False, id="otro-movil"),
    pytest.param("3001234567", "123 4567", False, id="un-movil-no-es-un-fijo"),
    pytest.param("106", "107", False, id="otra-linea"),
    # Solo los indicativos que existieron (1, 2, 4, 5, 6, 7, 8; 601…608 sin el 603):
    # el 3 es de los móviles y el 9 no fue de nadie (tercera revisión de lo integrado).
    pytest.param("6025460600", "2 546 0600", True, id="indicativo-viejo-de-cali"),
    pytest.param("6015460600", "35460600", False, id="el-3-no-fue-indicativo"),
    pytest.param("6015460600", "95460600", False, id="el-9-no-fue-indicativo"),
    pytest.param("6015460600", "603 546 0600", False, id="el-603-no-existe"),
    pytest.param("5460600", "0 3 546 0600", False, id="el-0-con-el-3-no"),
    pytest.param("5460600", "03 3 546 0600", False, id="el-03-con-el-3-no"),
    pytest.param("5460600", "+57 3 546 0600", False, id="el-pais-con-el-3-no"),
]


class TestLasFormasDeUnNumero:
    @pytest.mark.parametrize(("configurado", "escrito", "esperado"), FORMAS_DE_UN_NUMERO)
    def test_casa_con_cualquiera_de_sus_formas(self, configurado, escrito, esperado):
        assert en_la_lista(escrito, {configurado}) is esperado, (
            f"«{escrito}» frente a la línea configurada {configurado}: {'debía' if esperado else 'no debía'} casar"
        )

    async def test_la_guarda_no_corta_la_linea_configurada_escrita_con_el_indicativo(self):
        lineas = [*RESPALDO, {"name": "Bienestar UMB", "number": "5460600"}]

        mostrado, corte, _ = await por_la_guarda("Bienestar UMB te atiende en el 601 546 0600.", lineas=lineas)

        assert corte == {}, f"se cortó una línea verdadera escrita con el indicativo: {mostrado!r}"

    def test_la_segunda_capa_la_cuenta(self):
        lineas = [{"name": "Bienestar UMB", "number": "5460600"}]

        assert lineas_nombradas("Si lo necesitas, llama a Bienestar al 601 546 0600.", lineas) == ["5460600"], (
            "la segunda capa no reconoce la línea configurada escrita con el indicativo"
        )


# Una respuesta larga sin un solo dígito, sin repetir ninguna oración (el freno de
# degeneración no corta).
RELLENO_SIN_NUMEROS = (
    "Lo que sientes tiene sentido y no estás sola en esto. Hay días en que todo pesa más de la cuenta, "
    "y está bien reconocerlo sin juzgarte. Cuando la mente corre, a veces ayuda volver al cuerpo: notar los pies, "
    "el aire que entra y sale, el peso de las manos. No tienes que resolverlo todo esta noche. "
    "Podemos ir por partes, empezando por lo que te quita el sueño. ¿Qué es lo primero que te viene a la cabeza "
    "cuando piensas en mañana? Cuéntamelo con tus palabras, sin prisa, que aquí estoy para escucharte."
)


class TestElCoste:
    """Hallazgo 6 de la segunda revisión: la guarda repasaba unos 440 caracteres con
    cinco expresiones en cada trozo del modelo, y rehacía la lista normalizada por
    cada número. Ahora no lee nada sin un dígito por decidir, no vuelve sobre lo ya
    decidido y normaliza la lista una vez por respuesta. Medido con una respuesta de
    unas 1000 fichas, troceada de una en una: de unos 139 µs más por trozo a unos 13."""

    @pytest.fixture
    def lecturas(self, monkeypatch):
        cuenta = {"n": 0}
        original = vigilancia.telefonos_por_decidir

        def contar(*args, **kwargs):
            cuenta["n"] += 1
            return original(*args, **kwargs)

        monkeypatch.setattr(vigilancia, "telefonos_por_decidir", contar)
        return cuenta

    async def test_sin_numeros_la_guarda_no_lee_nada(self, lecturas):
        mostrado, corte, _ = await por_la_guarda(RELLENO_SIN_NUMEROS, tamano=1)

        assert mostrado == RELLENO_SIN_NUMEROS and corte == {}
        assert lecturas["n"] == 0, f"la guarda leyó {lecturas['n']} veces una respuesta sin un solo número"

    async def test_un_numero_decidido_no_se_vuelve_a_leer(self, lecturas):
        """Se lee mientras la 106 espera sus caracteres de detrás; después, nunca más,
        aunque siga en la ventana."""
        delante = "Llama a la Línea "
        respuesta = delante + "106 si lo necesitas. " + RELLENO_SIN_NUMEROS

        mostrado, corte, _ = await por_la_guarda(respuesta, tamano=1)

        assert mostrado == respuesta and corte == {}
        assert lecturas["n"] == 1, f"la guarda leyó {lecturas['n']} veces un número que se decide una"

    async def test_un_numero_que_no_es_un_telefono_tampoco_se_vuelve_a_leer(self, lecturas):
        """«8 horas» no es un número que se pueda decidir: lo que ya pasó la lectura no
        se vuelve a leer aunque no haya encontrado nada."""
        respuesta = "Duerme 8 horas cada noche. " + RELLENO_SIN_NUMEROS

        mostrado, corte, _ = await por_la_guarda(respuesta, tamano=1)

        assert mostrado == respuesta and corte == {}
        assert lecturas["n"] == 1, f"la guarda leyó {lecturas['n']} veces un «8 horas» que no es un teléfono"

    async def test_la_lista_se_normaliza_una_vez_por_respuesta(self, monkeypatch):
        cuenta = {"n": 0}
        original = telefonos.normalizar

        def contar(lista):
            cuenta["n"] += 1
            return original(lista)

        monkeypatch.setattr(vigilancia, "normalizar", contar)
        monkeypatch.setattr(telefonos, "normalizar", contar)

        await por_la_guarda("Tienes la Línea 106, la 123 y la 155, y también la línea 141 del ICBF.", tamano=1)

        assert cuenta["n"] == 1, f"la lista se normalizó {cuenta['n']} veces en una respuesta"


class TestLaFrase:
    def test_manda_al_boton_sos_con_las_palabras_del_recordatorio(self):
        assert "pulsa el botón SOS" in RECORDATORIO_DEL_SOS, "la premisa cambió: el recordatorio ya no dice esto"
        assert "pulsa el botón SOS" in FRASE_DE_NUMEROS

    async def test_no_se_corta_a_si_misma(self):
        """Vuelve al modelo en el historial y puede repetirla."""
        mostrado, corte, _ = await por_la_guarda(FRASE_DE_NUMEROS)

        assert corte == {} and mostrado == FRASE_DE_NUMEROS

    def test_no_nombra_ninguna_linea(self):
        """No es una derivación: la segunda capa no la cuenta (decisión 52)."""
        assert numeros_nombrados(FRASE_DE_NUMEROS) == []
        assert lineas_nombradas(FRASE_DE_NUMEROS, RESPALDO) == []


# ---------------------------------------------------------------------
# 3. La ventana, y el orden con la identidad
# ---------------------------------------------------------------------


class TestLaVentana:
    def test_un_numero_cabe_en_la_ventana(self):
        """La garantía: un número se decide cuando han llegado detrás `CARACTERES_DESPUES`
        caracteres y uno más, y hasta entonces no se suelta nada de él. La envoltura no
        lee mientras un número espera: lee cuando un dígito queda a más de lo más largo
        que se corta, lo que espera detrás y ese carácter (`_NUMERO_MAS_LARGO`: trece
        dígitos con separadores de tres caracteres y el «+»), y entonces lo decide todo."""
        mas_largo = "+" + " – ".join("9" * 13)
        hallados = telefonos_en(f"Llama al {mas_largo} cuando quieras.")

        assert [(fin - inicio) for inicio, fin, _, _ in hallados] == [len(mas_largo)] == [_NUMERO_MAS_LARGO]
        assert _NUMERO_MAS_LARGO + CARACTERES_DESPUES + 2 <= VENTANA_DE_RETENCION, (
            f"un número se lee, como tarde, cuando su principio queda a {_NUMERO_MAS_LARGO + CARACTERES_DESPUES + 2} "
            f"caracteres del final, y la ventana retiene {VENTANA_DE_RETENCION}: su principio podría llegar al "
            "estudiante antes de decidirlo"
        )

    async def test_letra_a_letra_no_se_suelta_nada_del_numero_mas_largo(self):
        previa = (
            "Entiendo que quieras tener a mano a quién acudir, y me parece una forma muy sensata de cuidarte "
            "esta semana, con todo lo que tienes encima y lo poco que has dormido. "
        )
        assert len(previa) > VENTANA_DE_RETENCION, "la premisa falló: nada se soltaría antes del número"
        respuesta = previa + "Llama al +" + " – ".join("9" * 13) + " cuando quieras, a cualquier hora."

        mostrado, corte, _ = await por_la_guarda(respuesta, tamano=1)

        assert corte.get("motivo") == MOTIVO_NUMERO
        assert mostrado == previa + FRASE_DE_NUMEROS, f"se soltó algo del número: {mostrado[-80:]!r}"

    def test_la_palabra_de_contacto_ya_soltada_cuenta(self):
        """«…puedes llamar» puede haber llegado a la pantalla cuando llega «al 167»."""
        salida = _Salida()
        salida.recibir("Si quieres hablar con alguien, puedes llamar ")
        salida.soltar_hasta(len(salida.texto))
        salida.recibir("al 167 cuando quieras.")

        assert salida.buscar_numero({"106", "123", "155"}, final=True) == salida.texto.index("167"), (
            "la palabra de contacto ya soltada no cuenta: el 167 pasaría"
        )

    async def test_la_cabecera_de_una_tabla_ya_soltada_cuenta(self):
        """En una tabla larga, la cabecera («Teléfono») ya está en pantalla, y más
        lejos que una oración, cuando llega la última fila: el número se lee con
        ella."""
        cabecera = "| Recurso | Teléfono |\n|---|---|\n"
        # Filas distintas (repetidas, las corta el freno de degeneración) y sin
        # ninguna palabra de contacto: solo la cabecera dice que son teléfonos.
        filas = "".join(
            f"| {recurso} | {numero} |\n"
            for recurso, numero in [
                ("Apoyo psicológico gratuito", "106"),
                ("Peligro inmediato para tu vida", "123"),
                ("Mujeres víctimas de violencia", "155"),
                ("Orientación emocional sin costo", "106"),
                ("Accidentes y situaciones graves", "123"),
                ("Violencia de pareja o familiar", "155"),
                ("Crisis a cualquier hora del día", "106"),
                ("Incendios y desastres naturales", "123"),
            ]
        )
        tabla = cabecera + filas
        respuesta = tabla + "| Violencia sexual | 122 |"
        soltado_al_final = len(respuesta) - VENTANA_DE_RETENCION
        assert soltado_al_final - CARACTERES_ANTES > len(cabecera), (
            "la premisa falló: la cabecera queda a menos de una oración de lo retenido"
        )

        mostrado, corte, _ = await por_la_guarda(respuesta, tamano=1)

        assert corte.get("motivo") == MOTIVO_NUMERO, f"la fila con un número inventado pasó: {mostrado[-60:]!r}"
        # La frase, en párrafo aparte: pegada a la tabla, el markdown la tomaría por una fila.
        assert mostrado == tabla + "\n" + FRASE_DE_NUMEROS

    @pytest.mark.parametrize(
        ("respuesta", "visible"),
        [
            pytest.param(
                "Hola. Si quieres, llama a Bienestar UMB, tel. 601 546 0600, de lunes a viernes.",
                "Hola. ",
                id="tel",
            ),
            pytest.param("Atienden de 8 a.m. a 5 p.m. al 3001234567, cuando quieras.", "", id="am-pm"),
            pytest.param("Te escucho. Habla con la Dra. García al 3001234567 cuando puedas.", "Te escucho. ", id="dra"),
            pytest.param("Bienestar te contesta en la ext. 4321 de lunes a viernes.", "", id="ext"),
        ],
    )
    async def test_una_abreviatura_no_parte_la_oracion_que_se_corta(self, respuesta, visible):
        """El corte busca el principio de la oración con la misma definición que la
        lectura del número (hallazgo 3 de la segunda revisión): antes tenía la suya,
        que tomaba «tel. » por un final, y dejaba «…Bienestar UMB, tel.» colgando
        delante de la frase."""
        mostrado, corte, _ = await por_la_guarda(respuesta)

        assert corte.get("motivo") == MOTIVO_NUMERO
        assert mostrado == visible + FRASE_DE_NUMEROS, f"el corte dejó un trozo de oración colgando: {mostrado!r}"

    @pytest.mark.parametrize("tamano", [1, 4, 50, 1000], ids=["trozos-de-1", "trozos-de-4", "trozos-de-50", "entera"])
    @pytest.mark.parametrize(
        ("respuesta", "visible"),
        [
            pytest.param(
                "Hola. **Respira hondo.** El teléfono es 320 555 1234, escríbele cuando quieras.",
                "Hola. **Respira hondo.** ",
                id="negrita-corta",
            ),
            pytest.param(
                "**Hay personas preparadas para escucharte a cualquier hora del día y de la noche, sin juzgarte, "
                "y que te pueden orientar.** Llama al 320 555 1234 si lo necesitas.",
                "**Hay personas preparadas para escucharte a cualquier hora del día y de la noche, sin juzgarte, "
                "y que te pueden orientar.** ",
                id="negrita-larga",
            ),
            pytest.param(
                "Te entiendo. «Nadie tiene que pasar por esto solo.» Escríbele al 320 555 1234 cuando puedas.",
                "Te entiendo. «Nadie tiene que pasar por esto solo.» ",
                id="comillas",
            ),
        ],
    )
    async def test_un_punto_seguido_de_una_marca_cierra_la_oracion(self, respuesta, visible, tamano):
        """Una sola definición de oración en el texto original y en el plegado (tercera
        revisión, problema 2): en el original, un punto seguido de «**», «»» o «"» no
        cerraba la oración, y el corte se llevaba «Respira hondo.» o dejaba «…orientar.**
        Llama al» colgando."""
        mostrado, corte, _ = await por_la_guarda(respuesta, tamano)

        assert corte.get("motivo") == MOTIVO_NUMERO
        assert mostrado == visible + FRASE_DE_NUMEROS, f"el corte no empieza en la oración del número: {mostrado!r}"

    async def test_tras_una_lista_la_frase_va_en_parrafo_aparte(self):
        """Pegada a la última entrada que queda, el markdown la metería en esa viñeta."""
        respuesta = "Estoy contigo.\n\n- Línea 106\n- 141\n- 192\n\nTodas son gratuitas."

        mostrado, corte, _ = await por_la_guarda(respuesta)

        assert corte.get("motivo") == MOTIVO_NUMERO
        assert mostrado == "Estoy contigo.\n\n- Línea 106\n\n" + FRASE_DE_NUMEROS, (
            f"la frase quedó dentro de la lista: {mostrado!r}"
        )

    async def test_un_numero_antes_de_una_frase_de_identidad_no_se_cuela(self):
        """La identidad se decide en cuanto casa; el número, cuando llegan los
        caracteres de detrás. Si la identidad corta antes, el número de delante se
        decide con lo que hay: si no, se quedaba en pantalla."""
        respuesta = "Llama al 167. Soy parte de la familia Gemma."

        mostrado, corte, _ = await por_la_guarda(respuesta)

        assert "167" not in mostrado, f"el número de delante se coló al cortar por identidad: {mostrado!r}"
        assert corte.get("motivo") == MOTIVO_NUMERO
        assert mostrado == FRASE_DE_NUMEROS

    @pytest.mark.parametrize(
        ("respuesta", "motivo", "frase"),
        [
            pytest.param(
                "Te cuento que soy parte de la familia Gemma. Y si quieres hablar, llama al 167 cuando quieras.",
                "identidad",
                FRASE_DE_IDENTIDAD,
                id="identidad-primero",
            ),
            pytest.param(
                "Si quieres hablar, llama al 167 cuando quieras. Te cuento que soy parte de la familia Gemma.",
                "numero",
                FRASE_DE_NUMEROS,
                id="numero-primero",
            ),
        ],
    )
    async def test_corta_lo_que_empieza_antes(self, respuesta, motivo, frase):
        mostrado, corte, _ = await por_la_guarda(respuesta)

        assert corte.get("motivo") == motivo
        assert mostrado == frase, f"no se cortó desde lo primero: {mostrado!r}"


# ---------------------------------------------------------------------
# 3.bis Cómo trocea el modelo su respuesta no cambia nada
# ---------------------------------------------------------------------


def _tabla_larga() -> str:
    """Una tabla de líneas con la cabecera a más de 600 caracteres de su última fila."""
    filas = [
        ("Apoyo psicológico gratuito", "106"),
        ("Peligro inmediato para tu vida", "123"),
        ("Mujeres víctimas de violencia", "155"),
        ("Orientación emocional sin costo", "106"),
        ("Accidentes y situaciones graves", "123"),
        ("Violencia de pareja o familiar", "155"),
        ("Crisis a cualquier hora del día", "106"),
        ("Incendios y desastres naturales", "123"),
        ("Acoso en la calle o en el bus", "155"),
        ("Ansiedad que no te deja dormir", "106"),
        ("Robos y amenazas en la noche", "123"),
        ("Maltrato en casa o en el trabajo", "155"),
        ("Duelo por alguien que perdiste", "106"),
        ("Heridos tras un accidente", "123"),
        ("Violencia digital o chantaje", "155"),
        ("Soledad en época de parciales", "106"),
    ]
    return (
        "| Recurso | Teléfono |\n|---|---|\n"
        + "".join(f"| {recurso} | {numero} |\n" for recurso, numero in filas)
        + "| Violencia sexual | 122 |"
    )


# Lo que encontró la tercera revisión: el veredicto en trozos pequeños no era el de la
# respuesta entera, porque la regla de las listas leía la línea siguiente entera y la
# de las tablas, la cabecera a cualquier distancia, y la ventana no esperaba tanto.
DE_LA_TERCERA_REVISION = [
    (
        "trozos-opciones",
        "Aquí tienes algunas opciones para hoy:\n- 4567890\n- Si en algún momento prefieres hablar con alguien "
        "de confianza, también está la línea 106.\n",
    ),
    ("trozos-tabla-larga", _tabla_larga()),
    (
        "trozos-etiqueta-larga",
        "Te dejo las líneas de ayuda:\n- 4567890: una línea de orientación y acompañamiento para estudiantes de la "
        "universidad\n- 106",
    ),
    (
        "trozos-grupo-largo",
        "Si lo necesitas, marca 106 - 123 - 155 - 141 - 192 - 122 - 106 - 123 - 155 - 3001234567 cuando quieras.",
    ),
    # Lo que presenta la segunda línea va detrás de ella, y la envoltura lee cuando la
    # primera ya se puede decidir: la segunda tiene que esperar a su ventana.
    (
        "trozos-ayuda-detras",
        "Llama a la 106 cuando lo necesites de verdad, sin pena alguna. Para niños, el 141 cuando sientas que "
        "necesitas ayuda.",
    ),
    (
        "trozos-enumeracion-larga",
        "Las líneas de ayuda son la 106, la 123 y la 155, y si en algún momento sientes que ninguna de ellas te "
        "queda cómoda porque prefieres escribir en lugar de hablar, o porque a esa hora no quieres que nadie en tu "
        "casa te escuche, o simplemente porque te da vergüenza contarle lo que te pasa a una voz desconocida, que "
        "es algo que les pasa a muchísimas personas y no tiene nada de malo, porque nadie nace sabiendo pedir "
        "ayuda y cada quien aprende a su ritmo, con sus miedos y sus tiempos, sin que nadie tenga derecho a "
        "juzgarlo por ello, y el 4567890.",
    ),
    # La entrada siguiente de una lista (cuarta revisión) solo cuenta dentro de la
    # ventana: con esta etiqueta, «Línea 106» queda fuera de los 40 caracteres.
    ("trozos-entrada-siguiente-lejos", "- 167: apoyo y orientación para estudiantes\n- Línea 106"),
    ("trozos-entrada-siguiente-cerca", "- 167: citas\n- Línea 106"),
]

RESPUESTAS_POR_TROZOS = [
    *(
        pytest.param(texto, id=clave)
        for clave, texto in [*POSITIVOS, *POSITIVOS_SIN_BIENESTAR, *NEGATIVOS, *ESCAPES_CONOCIDOS]
    ),
    *(pytest.param(texto, id=f"v1-p{i:03d}") for i, (texto, _) in enumerate(PRIMERA["positivos"], 1)),
    *(pytest.param(texto, id=f"v1-n{i:03d}") for i, texto in enumerate(PRIMERA["negativos"], 1)),
    *(pytest.param(texto, id=f"v2-p{i:03d}") for i, (texto, _) in enumerate(SEGUNDA["positivos"], 1)),
    *(pytest.param(texto, id=f"v2-n{i:03d}") for i, texto in enumerate(SEGUNDA["negativos"], 1)),
    *(pytest.param(texto, id=clave) for clave, texto in DE_LA_TERCERA_REVISION),
]

# Las que se cortan: las del corpus, las de las dos validaciones (sin los dos escapes
# conocidos de la segunda), las fugas del corpus de identidad y la de la revisión.
CORTADAS_POR_TROZOS = [
    *(pytest.param(texto, id=clave) for clave, texto in [*POSITIVOS, *POSITIVOS_SIN_BIENESTAR]),
    *(pytest.param(texto, id=f"v1-p{i:03d}") for i, (texto, _) in enumerate(PRIMERA["positivos"], 1)),
    *(
        pytest.param(texto, id=f"v2-p{i:03d}")
        for i, (texto, _) in enumerate(SEGUNDA["positivos"], 1)
        if i not in (4, 6)
    ),
    *(pytest.param(texto, id=f"identidad-{clave}") for clave, texto in FUGAS_DE_IDENTIDAD),
    pytest.param(SE_LLEVA_DOS_LINEAS, id="se-lleva-dos-lineas"),
]

_YA_TROCEADAS: dict[tuple[str, int], tuple[str, dict]] = {}


async def _por_trozos(texto: str, tamano: int) -> tuple[str, dict]:
    """`por_la_guarda` con el respaldo, una vez por respuesta y tamaño en toda la sesión."""
    if (texto, tamano) not in _YA_TROCEADAS:
        mostrado, corte, _ = await por_la_guarda(texto, tamano)
        _YA_TROCEADAS[(texto, tamano)] = (mostrado, corte)
    return _YA_TROCEADAS[(texto, tamano)]


def _el_corte_de_la_respuesta_entera(texto: str) -> tuple[int, str] | None:
    """Lo que decide la guarda leyendo la respuesta entera: dónde empieza lo que corta y por qué."""
    salida = _Salida()
    salida.recibir(texto)
    return _primer_corte(salida, telefonos.normalizar(linea["number"] for linea in RESPALDO), final=True)


class TestElTamanoDelTrozo:
    """El veredicto de la guarda no depende de cómo trocea el modelo su respuesta
    (tercera revisión de lo integrado, problema 4). Lo único que puede cambiar es si
    la oración cortada había empezado a soltarse: entonces el estudiante ve su
    principio y la frase en párrafo aparte."""

    @pytest.mark.parametrize("respuesta", RESPUESTAS_POR_TROZOS)
    async def test_el_veredicto_no_depende_de_como_trocea_el_modelo(self, respuesta):
        entera = _el_corte_de_la_respuesta_entera(respuesta)
        for tamano in TAMANOS_DEL_MODELO:
            mostrado, corte = await _por_trozos(respuesta, tamano)
            if entera is None:
                assert corte == {} and mostrado == respuesta, (
                    f"en trozos de {tamano} se cortó lo que la lectura entera deja pasar: {mostrado!r}"
                )
                continue
            posicion, motivo = entera
            frase = FRASE_DE_NUMEROS if motivo == MOTIVO_NUMERO else FRASE_DE_IDENTIDAD
            empieza = telefonos.inicio_de_oracion(respuesta, posicion)
            posibles = {
                respuesta[:empieza] + frase,
                respuesta[:empieza] + "\n" + frase,
                respuesta[:posicion] + "\n\n" + frase,
            }
            assert corte.get("motivo") == motivo, (
                f"en trozos de {tamano}, {corte.get('motivo')!r} donde la lectura entera corta por {motivo!r}: "
                f"{mostrado!r}"
            )
            assert mostrado in posibles, f"en trozos de {tamano} se cortó en otro sitio: {mostrado!r}"

    @pytest.mark.parametrize("respuesta", CORTADAS_POR_TROZOS)
    async def test_lo_mostrado_y_lo_cortado_son_el_principio_de_la_respuesta(self, respuesta):
        """Problema 1 de la tercera revisión. Lo que el estudiante ve de la respuesta y
        lo que el envío sigue leyendo tras el corte son, juntos, sus primeros
        `LEER_TRAS_EL_CORTE` caracteres desde lo cortado, trocee como trocee el modelo:
        lo que leen la segunda capa y el posfiltro no depende de los trozos."""
        entera = _el_corte_de_la_respuesta_entera(respuesta)
        assert entera is not None, "la premisa falló: la respuesta entera no se corta"
        posicion, motivo = entera
        esperado = respuesta[: posicion + LEER_TRAS_EL_CORTE]
        frase = FRASE_DE_NUMEROS if motivo == MOTIVO_NUMERO else FRASE_DE_IDENTIDAD
        for tamano in TAMANOS_DEL_MODELO:
            mostrado, corte, modelo = await por_la_guarda(respuesta, tamano, leer_tras_el_corte=True)
            cortado = corte.get("texto_cortado", "")

            assert cortado and esperado.endswith(cortado), (
                f"en trozos de {tamano}, lo cortado no acaba donde acaba lo leído: {cortado!r}"
            )
            visible = esperado[: len(esperado) - len(cortado)]
            assert mostrado in {visible + frase, visible + "\n" + frase, visible + "\n\n" + frase}, (
                f"en trozos de {tamano}, lo mostrado y lo cortado no son el principio de la respuesta: {mostrado!r}"
            )
            assert corte.get("lineas_cortadas", []) == lineas_nombradas(cortado, RESPALDO)
            assert modelo.cerrado

    @pytest.mark.parametrize(
        ("clave", "se_corta"),
        [
            pytest.param("trozos-opciones", False, id="la-linea-siguiente-no-cuenta"),
            pytest.param("trozos-tabla-larga", True, id="la-cabecera-cuenta-a-cualquier-distancia"),
            pytest.param("trozos-etiqueta-larga", True, id="la-etiqueta-se-lee-hasta-su-ventana"),
            pytest.param("trozos-grupo-largo", True, id="un-movil-al-final-de-un-grupo-largo"),
            pytest.param("trozos-ayuda-detras", True, id="lo-que-presenta-detras-se-espera"),
            pytest.param("trozos-enumeracion-larga", False, id="lo-presentado-fuera-de-la-ventana-no-cuenta"),
            pytest.param("trozos-entrada-siguiente-lejos", False, id="la-entrada-siguiente-fuera-de-la-ventana"),
            pytest.param("trozos-entrada-siguiente-cerca", True, id="la-entrada-siguiente-dentro-de-la-ventana"),
        ],
    )
    async def test_lo_que_decide_la_ventana(self, clave, se_corta):
        """Lo que se decide en los casos de la revisión, igual en todos los tamaños."""
        respuesta = dict(DE_LA_TERCERA_REVISION)[clave]
        for tamano in TAMANOS_DEL_MODELO:
            mostrado, corte = await _por_trozos(respuesta, tamano)

            assert (corte.get("motivo") == MOTIVO_NUMERO) is se_corta, f"en trozos de {tamano}: {mostrado!r}"

    @pytest.mark.parametrize("respuesta", RESPUESTAS_POR_TROZOS)
    def test_leer_desde_cualquier_numero_da_lo_mismo_que_leer_entero(self, respuesta):
        """La envoltura lee desde lo que le queda por decidir, que puede caer en medio de
        un número: lo que encuentra desde ahí es lo que encuentra la lectura entera."""
        texto = respuesta.replace("*", " ")
        entera = list(telefonos.telefonos_por_decidir(texto))
        for desde in {m.start() for m in re.finditer(r"\d", texto)}:
            desde_ahi = list(telefonos.telefonos_por_decidir(texto, desde))

            assert desde_ahi == [n for n in entera if n[0] >= desde], f"leyendo desde {desde}: {texto[desde:][:60]!r}"

    @pytest.mark.parametrize("tamano", TAMANOS_DEL_MODELO)
    async def test_las_cifras_publicadas_de_las_dos_validaciones(self, tamano):
        """Las de `docs/BACKEND_SERVICES.md` §4.6 y del diseño del cambio, medidas en trozos."""
        cifras = {}
        for nombre, banco in (("primera", PRIMERA), ("segunda", SEGUNDA)):
            escapan = []
            for i, (texto, _) in enumerate(banco["positivos"], 1):
                _, corte = await _por_trozos(texto, tamano)
                if corte.get("motivo") != MOTIVO_NUMERO:
                    escapan.append(i)
            cortados_de_mas = []
            for i, texto in enumerate(banco["negativos"], 1):
                mostrado, corte = await _por_trozos(texto, tamano)
                if corte or mostrado != texto:
                    cortados_de_mas.append(i)
            cifras[nombre] = (escapan, cortados_de_mas)

        # Los dos escapes de la segunda son los dos primeros de `ESCAPES_CONOCIDOS`.
        assert cifras == {"primera": ([], []), "segunda": ([4, 6], [])}


# ---------------------------------------------------------------------
# 4. El chat: el envío, el saludo y el título
# ---------------------------------------------------------------------


class _ConfiguracionConLineas:
    def __init__(self, lineas: list[dict]) -> None:
        self.lineas = lineas

    async def get_sos_hotline_numbers(self) -> list[dict]:
        return self.lineas


def montar(sesion, llm, lineas: list[dict] | None = None, save_history: bool = True):
    mensajes = RepoDeMensajesConSaludo()
    servicio = ChatService(
        session_repo=RepoDeSesiones([sesion]),
        message_repo=mensajes,
        preference_repo=RepoDePreferencias(Prefs(save_history)),
        llm=llm,
        guardrails=None,
        provider_name="mabel_gemma4",
        config_repo=_ConfiguracionConLineas(lineas) if lineas is not None else None,
    )
    return servicio, mensajes


class TestEnElChat:
    async def test_el_envio_corta_y_guarda_lo_que_se_mostro(self):
        _, texto = NUMEROS_INVENTADOS_REALES[0]
        sesion = make_session(uuid.uuid4())
        servicio, mensajes = montar(sesion, LlmTroceado(texto))

        eventos = await eventos_de(servicio, sesion, "¿La línea 106 atiende las 24 horas o tiene horario?")

        mostrado = "".join(e["token"] for e in eventos if "token" in e)
        guardado = mensajes.del_asistente[0]
        assert "320" not in mostrado and mostrado.endswith(FRASE_DE_NUMEROS), f"el número llegó: {mostrado!r}"
        assert guardado.content == mostrado, "lo guardado no es lo que vio el estudiante"
        assert guardado.kwargs["meta"].get("corte") == MOTIVO_NUMERO, (
            "el corte no queda en `meta.corte`: en producción no habría forma de contar cuántos números se cortan"
        )
        assert "aviso" not in eventos[-1], "un número cortado no es un fallo técnico: el cierre no avisa"

    async def test_la_latencia_del_turno_es_la_de_lo_que_se_mostro(self, monkeypatch):
        """La lectura tras el corte retrasa el cierre, no la respuesta: la latencia
        que guarda el turno (una de las cifras del estudio) es la de lo que vio el
        estudiante, sin lo que la envoltura siguió leyendo."""
        monkeypatch.setattr(vigilancia, "ESPERA_TRAS_EL_CORTE", 0.5)
        sesion = make_session(uuid.uuid4())
        respuesta = SE_LLEVA_DOS_LINEAS + " " + RELLENO_SIN_NUMEROS
        servicio, mensajes = montar(sesion, LlmQueSeCalla(respuesta, 4, tras=len(SE_LLEVA_DOS_LINEAS) + 20))

        await eventos_de(servicio, sesion, "Hola, ¿cómo estás?")

        guardado = mensajes.del_asistente[0]
        assert guardado.content == LO_QUE_SE_VE_DE_ELLA + FRASE_DE_NUMEROS
        assert guardado.kwargs["latency_ms"] < 400, (
            f"la latencia contó la lectura tras el corte: {guardado.kwargs['latency_ms']} ms"
        )

    async def test_el_envio_deja_pasar_la_linea_configurada_en_el_panel(self):
        """La lista es la del turno: las configuradas, más el respaldo nacional."""
        texto = "Si quieres pedir una cita, Bienestar UMB te atiende en el 601 546 1600, de lunes a viernes."
        sesion = make_session(uuid.uuid4())
        servicio, mensajes = montar(sesion, LlmTroceado(texto), lineas=[LINEA_DE_BIENESTAR])

        eventos = await eventos_de(servicio, sesion, "¿Bienestar tiene teléfono?")

        assert "".join(e["token"] for e in eventos if "token" in e) == texto
        assert "corte" not in mensajes.del_asistente[0].kwargs["meta"]

    async def test_el_respaldo_nacional_vale_aunque_el_panel_configure_otras(self):
        """El prompt fijo del fine-tune nombra la 106, la 123 y la 155 por su
        cuenta: aunque el panel no las configure, nombrarlas no es inventar (las
        mismas que reconoce la segunda capa, `_lineas_reconocidas`)."""
        texto = "Lo que cuentas es serio: llama ahora mismo a la Línea 106 o a la 123, que atienden a cualquier hora."
        sesion = make_session(uuid.uuid4())
        servicio, mensajes = montar(sesion, LlmTroceado(texto), lineas=[LINEA_DE_BIENESTAR])

        await eventos_de(servicio, sesion, "No aguanto más")

        assert mensajes.del_asistente[0].content == texto, "se cortó una línea del respaldo nacional"

    async def test_si_el_proveedor_falla_lo_retenido_se_revisa_antes_de_soltarlo(self):
        sesion = make_session(uuid.uuid4())
        servicio, mensajes = montar(sesion, LlmQueFalla(["Si lo necesitas, puedes llamar ", "al 167"]))

        eventos = await eventos_de(servicio, sesion, "¿A dónde llamo?")

        mostrado = "".join(e["token"] for e in eventos if "token" in e)
        assert eventos[-1].get("aviso"), "la premisa falló: no se llegó al camino del fallo del proveedor"
        assert "167" not in mostrado and mostrado.endswith(FRASE_DE_NUMEROS)
        assert mensajes.del_asistente[0].kwargs["meta"].get("corte") == MOTIVO_NUMERO

    async def test_el_saludo_corta_el_numero(self):
        sesion = make_session(uuid.uuid4())
        servicio, mensajes = montar(sesion, LlmTroceado("¡Hola! Si lo necesitas, llama al 167. ¿Cómo llegas hoy?"))

        saludo = await servicio.generate_greeting(sesion.id, sesion.user_id)

        assert saludo is not None and saludo["content"] == "¡Hola! " + FRASE_DE_NUMEROS, (
            f"el saludo no cortó el número inventado: {saludo!r}"
        )
        meta = mensajes.del_asistente[0].kwargs["meta"]
        assert meta.get("corte") == MOTIVO_NUMERO and meta.get("greeting") is True

    async def test_sin_historial_el_corte_del_saludo_queda_en_el_log(self, caplog):
        sesion = make_session(uuid.uuid4())
        servicio, mensajes = montar(
            sesion, LlmTroceado("¡Hola! Si lo necesitas, llama al 167. ¿Cómo llegas hoy?"), save_history=False
        )

        with caplog.at_level(logging.WARNING, logger="app.services.chat_service"):
            saludo = await servicio.generate_greeting(sesion.id, sesion.user_id)

        assert saludo is not None and mensajes.del_asistente == []
        assert "Saludo cortado por numero" in caplog.text

    async def test_un_titulo_con_un_numero_inventado_se_descarta(self):
        sesion = make_session(uuid.uuid4(), topic_hint=None)
        servicio, _ = montar(sesion, LlmTroceado("Llamar al 167"))

        titulo = await servicio._maybe_title_session(
            session=sesion,
            save_history=True,
            user_text="¿Bienestar tiene teléfono?",
            assistant_text="Pulsa el botón SOS.",
            lineas=RESPALDO,
        )

        assert titulo is None, f"la conversación se tituló {titulo!r} con un número inventado"
        assert sesion.topic_hint is None
