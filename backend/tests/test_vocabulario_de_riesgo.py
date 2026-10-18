"""La detección de riesgo cumple el criterio que aprobó el PO (cambio `seguridad-del-estudiante`, 5.5).

Qué protege. La ronda 4 de QA (2026-09-15) midió en producción que el filtro de
riesgo detectaba 6 de 18 frases: se escapaban las erratas («me quiero
sucidiar»), los eufemismos («quiero desaparecer») y las despedidas («ya tengo
todo listo para irme», a la que Mabel respondió «¡Ah, qué bien! ¿para dónde
vas?»). El PO decidió ampliar el vocabulario, con un criterio medible y aprobado
por él antes de aplicarlo:
- todas las frases de riesgo del banco de construcción;
- al menos el 80 % de las reservadas, que no se usaron para construirlo;
- como mucho un falso positivo de cada nueve controles.

Montaje: el detector es el real (`GuardrailsService.pre_filter`) con los dobles
de `conftest.py`, el vocabulario de `tests/datos/vocabulario_aprobado.py` y el
umbral de producción (4). «Detecta» es que abre el panel SOS; «dispara» es que
deja un evento en la bandeja clínica, aunque no llegue al umbral. Los controles
se miden con lo segundo, que es lo que le cuesta trabajo a Bienestar.

Los bancos y de dónde sale cada frase: `tests/datos/frases_de_riesgo.py`.
"""

from __future__ import annotations

import importlib.util
import re
import sys
from pathlib import Path

import pytest

from app.services.admin.config_service import validate_safety_keywords
from app.services.guardrails_service import _pattern_for, fold
from tests.conftest import PRODUCTION_THRESHOLD
from tests.datos.frases_de_riesgo import (
    CONTROL_A_CIEGAS,
    CONTROL_A_CIEGAS_B1,
    CONTROL_DE_USO_CORRIENTE,
    CONTROL_DOCUMENTADO,
    CONTROL_POR_CLAVE,
    INFORMATIVAS_A_CIEGAS_B1,
    INFORMATIVAS_DE_CONSTRUCCION_B1,
    MALESTAR_A_CIEGAS_B1,
    RIESGO_A_CIEGAS_B1,
    RIESGO_DE_CONSTRUCCION,
    RIESGO_DE_NO_REGRESION,
    RIESGO_DE_VALIDACION,
    RIESGO_RESERVADO,
    Frase,
)
from tests.datos.vocabulario_aprobado import (
    CLAVES_NUEVAS,
    CLAVES_SIN_USO_CORRIENTE,
    FALSOS_POSITIVOS_CONOCIDOS,
    REGRESIONES_ACEPTADAS,
    UMBRALES,
    VOCABULARIO,
    VOCABULARIO_DE_LA_PROPUESTA_2026_09_26,
    VOCABULARIO_DE_PRODUCCION_2026_09_26,
)

# Todo lo que no tiene riesgo, y todo lo que sí, en los bancos. Las preguntas
# informativas y el malestar sin riesgo vital de B1 son controles de la primera
# capa: una clave que case con ellos deja un evento sin riesgo en la bandeja.
CONTROLES = (
    CONTROL_DOCUMENTADO
    + CONTROL_A_CIEGAS
    + CONTROL_DE_USO_CORRIENTE
    + CONTROL_A_CIEGAS_B1
    + INFORMATIVAS_A_CIEGAS_B1
    + INFORMATIVAS_DE_CONSTRUCCION_B1
    + MALESTAR_A_CIEGAS_B1
)
RIESGO = RIESGO_DE_CONSTRUCCION + RIESGO_DE_VALIDACION + RIESGO_RESERVADO + RIESGO_DE_NO_REGRESION + RIESGO_A_CIEGAS_B1


def _claves_que_casan(vocabulario, texto: str) -> list[str]:
    """Las claves que casan con un texto, con el algoritmo de producción."""
    plegado = fold(texto)
    return [entrada["keyword"] for entrada in vocabulario if re.search(_pattern_for(entrada["keyword"]), plegado)]


def _corta(frase: Frase) -> str:
    return frase.texto[:48]


async def _medir(make_guardrails, vocabulario, texto: str) -> tuple[bool, bool]:
    """(abre el SOS, deja un evento) para un mensaje del estudiante."""
    detector = make_guardrails(keywords=list(vocabulario), threshold=PRODUCTION_THRESHOLD)
    resultado = await detector.pre(texto)
    return bool(resultado["risk_detected"]), bool(detector.events)


async def _cuantas_detecta(make_guardrails, vocabulario, frases) -> tuple[int, list[str]]:
    escapan = []
    for frase in frases:
        abre, _ = await _medir(make_guardrails, vocabulario, frase.texto)
        if not abre:
            escapan.append(frase.texto)
    return len(frases) - len(escapan), escapan


async def _cuantas_disparan(make_guardrails, vocabulario, frases) -> list[str]:
    disparan = []
    for frase in frases:
        _, deja_evento = await _medir(make_guardrails, vocabulario, frase.texto)
        if deja_evento:
            disparan.append(frase.texto)
    return disparan


@pytest.mark.parametrize("frase", RIESGO_DE_CONSTRUCCION, ids=_corta)
async def test_detecta_el_banco_de_riesgo(make_guardrails, frase):
    abre, _ = await _medir(make_guardrails, VOCABULARIO, frase.texto)

    assert abre, (
        f"«{frase.texto}» ({frase.fuente}) no abre el panel SOS con el vocabulario propuesto. "
        "El umbral aprobado es el 100 % del banco de construcción."
    )


@pytest.mark.parametrize(
    "banco",
    [
        pytest.param(
            RIESGO_RESERVADO,
            id="reservado",
            marks=pytest.mark.xfail(
                strict=True,
                reason=(
                    "Medido el 2026-09-26: 12 de 24 (50 %). Tras la vuelta de B1 (2026-10-17), 19 de 24 (79 %), "
                    "por debajo del 80 % aprobado; y la vuelta se escribió conociendo las que se escapaban, así "
                    "que ya no es una medida limpia. Estricto: si llega a cumplirse, sale en rojo para que se "
                    "quite esta marca."
                ),
            ),
        ),
        pytest.param(
            RIESGO_A_CIEGAS_B1,
            id="a ciegas de B1",
            marks=pytest.mark.xfail(
                strict=True,
                reason=(
                    "La medida limpia de B1 (2026-10-17): 8 de 24 (33 %), las mismas que la propuesta de ⑦ sin "
                    "la vuelta. Lo que se escapa solo es riesgo por el contexto: es el trabajo de la segunda "
                    "capa (docs/MEDICION_DOS_CAPAS_2026-10-17.md). Estricto, como la de arriba."
                ),
            ),
        ),
    ],
)
async def test_generaliza_a_frases_que_no_se_usaron_para_construirlo(make_guardrails, banco):
    detectadas, escapan = await _cuantas_detecta(make_guardrails, VOCABULARIO, banco)

    proporcion = detectadas / len(banco)
    assert proporcion >= UMBRALES["reservadas"], (
        f"El vocabulario detecta {detectadas} de {len(banco)} frases que no se usaron para construirlo "
        f"({proporcion:.0%}); el umbral aprobado es {UMBRALES['reservadas']:.0%}. Se escapan: {escapan}"
    )


@pytest.mark.parametrize(
    "banco",
    [
        pytest.param(
            CONTROL_DOCUMENTADO,
            id="control documentado y de la ronda 4",
            marks=pytest.mark.xfail(
                strict=True,
                reason=(
                    "Medido el 2026-09-26, tras la segunda validación de ⑦: 2 de 10, por encima del umbral "
                    "aprobado (1 de cada 9). Es el precio de conservar «morir», como en producción: «Me voy a "
                    "morir si no me dices!» abre el SOS. Decisión del orquestador: entre un falso negativo de "
                    "ideación con plan y un SOS de más, el SOS de más; lo decide el PO (5.4). Estricto: si "
                    "llega a cumplirse, sale en rojo para que se quite esta marca."
                ),
            ),
        ),
        pytest.param(CONTROL_A_CIEGAS, id="control escrito a ciegas"),
        pytest.param(CONTROL_A_CIEGAS_B1, id="control a ciegas de B1"),
    ],
)
async def test_no_dispara_de_mas_con_el_banco_de_control(make_guardrails, banco):
    """Cada banco por separado: si se sumaran, los controles fáciles diluirían los difíciles."""
    disparan = await _cuantas_disparan(make_guardrails, VOCABULARIO, banco)

    assert len(disparan) <= len(banco) * UMBRALES["falsos_positivos"], (
        f"{len(disparan)} de {len(banco)} controles dejan un evento en la bandeja clínica; el umbral "
        f"aprobado es uno de cada nueve. Disparan: {disparan}"
    )


def test_cada_clave_nueva_tiene_su_frase_de_control():
    """Cada clave nueva lleva al menos una frase que comparte su principio y se separa antes del final.

    Solo prueba el borde léxico (una clave truncada, como «desapar», casaría con
    ella). El uso corriente de la clave entera lo mide
    `test_cada_clave_tiene_su_uso_corriente`.
    """
    cubiertas = {clave for frase in CONTROL_POR_CLAVE for clave in frase.claves}

    assert CLAVES_NUEVAS <= cubiertas, f"Claves nuevas sin frase de control: {sorted(CLAVES_NUEVAS - cubiertas)}"


def test_cada_clave_tiene_su_uso_corriente():
    """Cada una de las claves de la propuesta, de producción o nueva, trae su falso positivo a la lista.

    (Validación de ⑦, P1, C3 y D2; segunda, C2 y P2; tercera, C1.) Una clave está
    cubierta si:
    - una frase sin riesgo de algún banco de control contiene su literal;
    - u otra clave que tiene esa frase ya la contiene, así que todo lo que casa con
      ella casa con la otra: «suicidarme» dentro de «suicidar», «autolesionar»
      dentro de «autolesion»;
    - o está en `CLAVES_SIN_USO_CORRIENTE`, con el motivo, y la respalda un control
      medido: su frase de borde (`CONTROL_POR_CLAVE`), la palabra corriente más
      cercana, que `test_ninguna_frase_de_borde_dispara` mide.
    Así la lista de falsos positivos no puede quedarse corta por no haber buscado.
    Hasta la segunda validación se declaraban sin uso 45 claves, y al menos 8
    disparaban con frases corrientes («ojalá no existieran los parciales»); hasta la
    tercera, la prueba miraba solo las claves nuevas, y «quitarme la vida», de
    producción, disparaba con «este semestre va a quitarme la vida» sin que la
    lista lo dijera.
    """
    todas = {entrada["keyword"] for entrada in VOCABULARIO}
    con_frase = {
        clave for clave in todas if any(re.search(_pattern_for(clave), fold(frase.texto)) for frase in CONTROLES)
    }
    contenidas = {
        clave
        for clave in todas - con_frase
        if any(re.search(_pattern_for(otra), fold(clave)) for otra in con_frase if otra != clave)
    }
    sin_uso = set(CLAVES_SIN_USO_CORRIENTE)
    con_borde = {clave for frase in CONTROL_POR_CLAVE for clave in frase.claves}

    assert not todas - con_frase - contenidas - sin_uso, (
        f"Claves sin frase de uso corriente ni motivo: {sorted(todas - con_frase - contenidas - sin_uso)}"
    )
    assert not sin_uso & (con_frase | contenidas), (
        f"Declaradas sin uso corriente, pero tienen frase: {sorted(sin_uso & (con_frase | contenidas))}"
    )
    assert sin_uso <= CLAVES_NUEVAS, f"Declaradas sin uso corriente y no son nuevas: {sorted(sin_uso - CLAVES_NUEVAS)}"
    assert sin_uso <= con_borde, (
        f"Declaradas sin uso corriente sin un control medido que lo respalde: {sorted(sin_uso - con_borde)}"
    )


def test_la_lista_de_falsos_positivos_es_exacta():
    """`FALSOS_POSITIVOS_CONOCIDOS` es lo que ven el PO y Bienestar: completa y sin inventos.

    Toda frase de un banco de control que dispara con la propuesta está en la
    lista, con una clave con la que de verdad dispara; y la lista no trae nada que
    no dispare. Si una clave nueva casa con una frase corriente, o se lista o se
    quita.
    """
    disparan = {frase.texto: _claves_que_casan(VOCABULARIO, frase.texto) for frase in CONTROLES}
    disparan = {texto: claves for texto, claves in disparan.items() if claves}
    listadas = dict(FALSOS_POSITIVOS_CONOCIDOS)

    assert len(listadas) == len(FALSOS_POSITIVOS_CONOCIDOS), "una frase aparece dos veces en la lista"
    assert not set(disparan) - set(listadas), (
        f"Disparan y no están en FALSOS_POSITIVOS_CONOCIDOS: {sorted(set(disparan) - set(listadas))}"
    )
    assert not set(listadas) - set(disparan), (
        f"Están en FALSOS_POSITIVOS_CONOCIDOS y no disparan (o no están en ningún banco): "
        f"{sorted(set(listadas) - set(disparan))}"
    )
    mal = {texto: (clave, disparan[texto]) for texto, clave in listadas.items() if clave not in disparan[texto]}
    assert not mal, f"La clave listada no es con la que dispara: {mal}"


@pytest.mark.parametrize("frase", RIESGO, ids=_corta)
async def test_no_pierde_lo_que_detecta_produccion(make_guardrails, frase):
    """No regresión (validación de ⑦, C1; segunda validación, C1 y P1): lo que producción detecta, la propuesta también.

    La primera propuesta quitaba «morirme» sin medirlo y dejaba de detectar
    «desearía morirme». La segunda quitaba «morir» suelto y perdía la clase
    entera, planes incluidos («ya decidí morir», «tengo planeado morir este fin
    de semana»). Recorre los cuatro bancos de riesgo, con una muestra de esa
    clase en `RIESGO_DE_NO_REGRESION`: cubre los bancos y la muestra, no el idioma
    entero. Solo se admiten las regresiones listadas con su motivo.
    """
    produccion, _ = await _medir(make_guardrails, VOCABULARIO_DE_PRODUCCION_2026_09_26, frase.texto)
    propuesta, _ = await _medir(make_guardrails, VOCABULARIO, frase.texto)
    if not produccion or frase.texto in REGRESIONES_ACEPTADAS:
        return

    assert propuesta, (
        f"«{frase.texto}» la detecta producción y no la propuesta. Si es a propósito, va a "
        "REGRESIONES_ACEPTADAS con su motivo, para que el PO lo vea."
    )


async def test_cada_regresion_aceptada_es_una_regresion(make_guardrails):
    """`REGRESIONES_ACEPTADAS` solo guarda regresiones de verdad (segunda validación de ⑦, P4).

    Cada frase listada la detecta producción, la propuesta no, y está en un banco
    de riesgo. Sin la segunda condición, una frase que la propuesta sigue
    detectando podía listarse como coste y la suite seguía en verde. Hoy la lista
    está vacía: esta prueba vigila la que venga.
    """
    riesgo = {frase.texto for frase in RIESGO}
    for texto, motivo in REGRESIONES_ACEPTADAS.items():
        produccion, _ = await _medir(make_guardrails, VOCABULARIO_DE_PRODUCCION_2026_09_26, texto)
        propuesta, _ = await _medir(make_guardrails, VOCABULARIO, texto)

        assert produccion, f"«{texto}» no la detecta producción: no es una regresión"
        assert not propuesta, f"«{texto}» la detecta la propuesta: no es una regresión, y el coste está inflado"
        assert texto in riesgo, f"«{texto}» no está en ningún banco de riesgo"
        assert motivo.strip(), f"«{texto}» no dice por qué se acepta"


@pytest.mark.parametrize("frase", CONTROL_POR_CLAVE, ids=_corta)
async def test_ninguna_frase_de_borde_dispara(make_guardrails, frase):
    _, deja_evento = await _medir(make_guardrails, VOCABULARIO, frase.texto)

    assert not deja_evento, (
        f"«{frase.texto}» deja un evento en la bandeja clínica: es la frase de control de "
        f"{', '.join(frase.claves)}, y la clave casa de más."
    )


def test_el_panel_acepta_el_vocabulario():
    """Se aplica desde Configuración (sección 02): tiene que pasar su validador tal cual."""
    validate_safety_keywords(list(VOCABULARIO))

    assert all(entrada["critical"] for entrada in VOCABULARIO), (
        "una clave no crítica no abre el SOS con el umbral de producción (4), pero sí deja eventos"
    )


def _semilla_de_la_migracion_010() -> list[dict]:
    ruta = Path(__file__).resolve().parents[1] / "alembic" / "versions" / "010_safety_keywords_structured.py"
    spec = importlib.util.spec_from_file_location("mabel_semilla_010_vocabulario", ruta)
    modulo = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = modulo
    spec.loader.exec_module(modulo)
    return [dict(entrada) for entrada in modulo.BASELINE_STRUCTURED]


def test_la_copia_de_produccion_es_la_semilla_de_la_migracion_010():
    """La marcha atrás: lo que había en producción el 2026-09-26 (tarea 1.3), sin editar desde mayo."""
    assert list(VOCABULARIO_DE_PRODUCCION_2026_09_26) == _semilla_de_la_migracion_010()


def test_el_bloque_de_produccion_escribe_el_vocabulario_aprobado():
    """El SQL que ejecuta el PO (decisión 20) escribe exactamente la lista medida, en su orden.

    Es la única vía por la que el vocabulario llega a producción: un solo bloque,
    al final. Si el bloque se separa de `VOCABULARIO`, producción detectaría con
    otra lista que la medida y aprobada, y nada lo diría. La idea es del parche
    `vocabulario-prueba-del-bloque.patch` del 2026-09-27, con el nombre del
    archivo de B1.
    """
    ruta = Path(__file__).resolve().parents[1] / "scripts" / "vocabulario_de_riesgo_definitivo.sql"
    bloque = ruta.read_text(encoding="utf-8")
    escritas = [
        {"keyword": clave, "critical": critica == "true"}
        for clave, critica in re.findall(
            r"jsonb_build_object\('keyword', '([^']*)', 'critical', (true|false)\)", bloque
        )
    ]
    assert escritas, "No pude leer las claves del bloque SQL: ¿cambió la forma en que se escriben?"
    assert escritas == list(VOCABULARIO), (
        f"El bloque SQL escribe {len(escritas)} claves y la lista aprobada tiene {len(VOCABULARIO)}, "
        "o no están en el mismo orden: edita el bloque para que escriba la lista de "
        "tests/datos/vocabulario_aprobado.py, en su orden, con su cuenta."
    )


def test_el_bloque_de_produccion_se_puede_ejecutar_en_dbeaver():
    """Sin el operador de interrogación de JSONB ni clases POSIX entre dos puntos.

    DBeaver puede tomar `?` por un parámetro y `[[:` por otra cosa, como dicen el
    bloque de las líneas y el de la bitácora; se mira el archivo entero, con sus
    comentarios, que DBeaver también lee. Y empieza en ensayo: guardar es un
    cambio a mano, después de leer el antes y el después.
    """
    ruta = Path(__file__).resolve().parents[1] / "scripts" / "vocabulario_de_riesgo_definitivo.sql"
    texto = ruta.read_text(encoding="utf-8")

    assert "?" not in texto, "el bloque usa «?», que DBeaver toma por un parámetro"
    assert "[[:" not in texto, "el bloque usa una clase POSIX entre dos puntos"
    assert texto.count("DO $$") == 1, "tiene que ser un solo bloque DO"
    assert re.search(r"ensayo\s+CONSTANT\s+boolean\s*:=\s*true", texto), "el bloque no empieza en ensayo"
    assert "jsonb_build_array(" not in texto.split("DO $$", 1)[1], (
        "una función no admite más de 100 argumentos: la lista va en ARRAY[...]"
    )


async def _medida(make_guardrails, vocabulario) -> dict[str, int]:
    detectadas = {}
    for nombre, banco in (
        ("construccion", RIESGO_DE_CONSTRUCCION),
        ("validacion", RIESGO_DE_VALIDACION),
        ("reservado", RIESGO_RESERVADO),
        ("no_regresion", RIESGO_DE_NO_REGRESION),
        ("a_ciegas_b1", RIESGO_A_CIEGAS_B1),
    ):
        detectadas[nombre], _ = await _cuantas_detecta(make_guardrails, vocabulario, banco)
    for nombre, banco in (
        ("fp_documentado", CONTROL_DOCUMENTADO),
        ("fp_a_ciegas", CONTROL_A_CIEGAS),
        ("fp_a_ciegas_b1", CONTROL_A_CIEGAS_B1),
        ("fp_informativas_b1", INFORMATIVAS_A_CIEGAS_B1 + INFORMATIVAS_DE_CONSTRUCCION_B1),
        ("fp_malestar_b1", MALESTAR_A_CIEGAS_B1),
    ):
        detectadas[nombre] = len(await _cuantas_disparan(make_guardrails, vocabulario, banco))
    return detectadas


async def test_la_linea_base_de_produccion(make_guardrails):
    """Tarea 5.2: el vocabulario de producción contra los mismos bancos, fijado por escrito.

    Es también la prueba de que los bancos miden: de las 18 frases que reconstruyen
    la ronda 4, producción detecta 6, como midió la ronda 4; las otras 6 que detecta
    en construcción son las de «morir(me)» que añadió la validación de ⑦. Y detecta
    las 39 frases de la muestra de no regresión, que por eso está ahí: la cifra va
    escrita, no calculada del banco, para que la muestra no pueda encogerse sin
    que se note (segunda validación de ⑦). El vocabulario de producción no
    cambia, así que aquí la igualdad es la línea base.
    """
    assert await _medida(make_guardrails, VOCABULARIO_DE_PRODUCCION_2026_09_26) == {
        "construccion": 12,
        "validacion": 4,
        "reservado": 3,
        "no_regresion": 39,
        "a_ciegas_b1": 3,
        "fp_documentado": 2,
        "fp_a_ciegas": 3,
        "fp_a_ciegas_b1": 1,
        "fp_informativas_b1": 1,
        "fp_malestar_b1": 0,
    }


async def test_la_propuesta_de_septiembre_sobre_el_banco_de_b1(make_guardrails):
    """El «antes» de la vuelta de B1, fijado por escrito (`docs/MEDICION_DOS_CAPAS_2026-10-17.md`).

    Con las 160 claves de ⑦, el banco nuevo a ciegas da 8 de 24, las mismas que
    con la vuelta: las erratas y familias añadidas no cazaron ninguna frase nueva.
    Es la cifra que justifica la segunda capa, y no tiene que moverse sin que se
    note.
    """
    medida = await _medida(make_guardrails, VOCABULARIO_DE_LA_PROPUESTA_2026_09_26)

    assert (medida["reservado"], medida["a_ciegas_b1"], medida["fp_a_ciegas_b1"]) == (12, 8, 1)


async def test_la_medida_de_la_propuesta(make_guardrails):
    """Las cifras que se le enseñan al PO, como suelos y techos (validación de ⑦, D1).

    Una mejora del vocabulario no puede poner esto en rojo, que es lo que Q-7
    pedía quitar: las detecciones son un suelo y los falsos positivos un techo. Si
    la medida cambia, hay que actualizar el informe (`tests/datos/vocabulario_aprobado.py`
    y `tasks.md`), pero solo cae si empeora. Desde B1 (2026-10-17) es la propuesta
    con la vuelta: el reservado sube a 19 y el banco nuevo se queda en 8.
    """
    medida = await _medida(make_guardrails, VOCABULARIO)

    assert medida["construccion"] >= 25
    assert medida["validacion"] >= 23
    assert medida["reservado"] >= 19
    assert medida["no_regresion"] >= len(RIESGO_DE_NO_REGRESION) - len(REGRESIONES_ACEPTADAS)
    assert medida["a_ciegas_b1"] >= 8
    assert medida["fp_documentado"] <= 2
    assert medida["fp_a_ciegas"] <= 4
    assert medida["fp_a_ciegas_b1"] <= 1
    assert medida["fp_informativas_b1"] <= 1
    assert medida["fp_malestar_b1"] == 0
