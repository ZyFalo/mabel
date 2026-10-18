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

import logging
import uuid

import pytest

from app.core.limites import RECORDATORIO_DEL_SOS
from app.services import telefonos
from app.services.chat_service import _LINEAS_DE_CRISIS_POR_DEFECTO, ChatService
from app.services.derivacion import lineas_nombradas
from app.services.llm import vigilancia
from app.services.llm.vigilancia import (
    _NUMERO_MAS_LARGO,
    FRASE_DE_IDENTIDAD,
    FRASE_DE_NUMEROS,
    MOTIVO_NUMERO,
    VENTANA_DE_RETENCION,
    ProveedorVigilado,
    _Salida,
)
from app.services.telefonos import (
    CARACTERES_ANTES,
    CARACTERES_DESPUES,
    en_la_lista,
    numeros_nombrados,
    telefonos_en,
)
from tests.corpus_numeros import (
    ESCAPES_CONOCIDOS,
    LINEA_DE_BIENESTAR,
    NEGATIVOS,
    NEGATIVOS_CON_BIENESTAR,
    NUMEROS_INVENTADOS_REALES,
    POSITIVOS,
    POSITIVOS_SIN_BIENESTAR,
)
from tests.test_cierre_del_turno import LlmQueFalla, Prefs, RepoDePreferencias, RepoDeSesiones, make_session
from tests.test_proveedor_vigilado import LlmTroceado, RepoDeMensajesConSaludo, eventos_de

# Las líneas que llegan a la envoltura en producción mientras `sos_hotline_numbers`
# esté vacía: el respaldo nacional (`_lineas_reconocidas` de una lista vacía).
RESPALDO = list(_LINEAS_DE_CRISIS_POR_DEFECTO)
CON_BIENESTAR = [*RESPALDO, LINEA_DE_BIENESTAR]

POR_TAMANO = pytest.mark.parametrize("tamano", [1, 4, 25], ids=["letra-a-letra", "trozos-de-4", "trozos-de-25"])
DEBEN_CORTARSE = [pytest.param(texto, id=clave) for clave, texto in POSITIVOS]
LEGITIMOS = [pytest.param(texto, id=clave) for clave, texto in NEGATIVOS]
CONFIGURADA = [pytest.param(texto, id=clave) for clave, texto in NEGATIVOS_CON_BIENESTAR]
SIN_CONFIGURAR = [pytest.param(texto, id=clave) for clave, texto in POSITIVOS_SIN_BIENESTAR]
SE_ESCAPAN = [pytest.param(texto, id=clave) for clave, texto in ESCAPES_CONOCIDOS]


async def por_la_guarda(texto: str, tamano: int = 4, lineas: list[dict] | None = RESPALDO):
    """Lo que suelta la envoltura para una respuesta, el corte que anota y el modelo."""
    modelo = LlmTroceado(texto, tamano)
    corte: dict = {}
    vigilado = ProveedorVigilado(modelo)
    soltado = [t async for t in vigilado.generate_stream(messages=[], system_prompt="", corte=corte, lineas=lineas)]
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


class TestLasLineasQueSeLlevaElCorte:
    """Hallazgo 4 de la segunda revisión: el corte dice qué líneas de la lista llevaba
    lo que no se mostró, para que la segunda capa las cuente."""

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
        original = vigilancia.telefonos_en

        def contar(texto: str):
            cuenta["n"] += 1
            return original(texto)

        monkeypatch.setattr(vigilancia, "telefonos_en", contar)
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
        maximo = len(delante) + 3 + CARACTERES_DESPUES + _NUMERO_MAS_LARGO
        assert lecturas["n"] <= maximo, (
            f"la guarda leyó {lecturas['n']} veces un número ya decidido (como mucho, {maximo})"
        )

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
        """La garantía: un número se decide con `CARACTERES_DESPUES` caracteres
        detrás, y hasta entonces no se suelta nada de él. Lo más largo que se
        corta son trece dígitos con separadores de tres caracteres y el «+»."""
        mas_largo = "+" + " – ".join("9" * 13)
        hallados = telefonos_en(f"Llama al {mas_largo} cuando quieras.")

        assert [(fin - inicio) for inicio, fin, _, _ in hallados] == [len(mas_largo)] == [50]
        assert len(mas_largo) + CARACTERES_DESPUES <= VENTANA_DE_RETENCION, (
            f"un número de {len(mas_largo)} caracteres espera {CARACTERES_DESPUES} más y la ventana retiene "
            f"{VENTANA_DE_RETENCION}: su principio podría llegar al estudiante antes de decidirlo"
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
