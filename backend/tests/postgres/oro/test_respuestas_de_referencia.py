"""Las respuestas de referencia: cada ruta de `/api/v1`, con cada identidad, devuelve y escribe lo mismo que ayer.

Qué protege. Los refactors de la segunda tanda (decisión 88: contratos en las
rutas, escrituras en los repositorios con un solo dueño por transacción, archivos
partidos) no deben cambiar lo que la API hace. Esta red lo comprueba ruta a ruta:
llama a cada una sobre una base sembrada siempre igual (`siembra.py`), con una
estudiante, administración, revisión clínica y sin sesión, más los casos que
importan de cada ruta (`casos.py`), y compara con lo guardado en `referencias/`:

- el código de estado, el tipo de contenido y el cuerpo, normalizado
  (`normalizar.py`): ids, instantes, tokens y hashes por marcadores estables, y las
  listas en el orden en que las da la aplicación, porque el orden es comportamiento;
- en las de streaming, la secuencia de eventos;
- lo que la petición escribió en la base, fila a fila (el «efecto»).

El modelo es el falso de las e2e, en el mismo proceso (`modelo_falso.py`), al que la
aplicación llega por su camino de siempre: la ficha de Mabel v1 y el adaptador
compatible con OpenAI.

Cuándo se regenera. Solo con un cambio de contrato hecho a propósito y revisado
(⑨, por ejemplo): `REGENERAR_REFERENCIAS=1` y el diff de `referencias/` va en el
mismo commit, para que se lea. Un refactor que no cambia el contrato no regenera
nada: si esta prueba cae, el refactor cambió el comportamiento. Cómo, en
`docs/TESTING_STRATEGY.md` («La red de contratos»).
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
import pytest_asyncio

from tests.postgres.conftest import URL
from tests.postgres.oro.arnes import abrir_la_red
from tests.postgres.oro.casos import POR_CLAVE, RUTAS, nombre_de_archivo, pide_regenerar

pytestmark = [pytest.mark.postgres, pytest.mark.asyncio(loop_scope="module")]

REFERENCIAS = Path(__file__).resolve().parent / "referencias"
REGENERAR = pide_regenerar()
# Cuántas diferencias se cuentan por caso antes de resumir.
MAXIMO_POR_CASO = 12


@pytest_asyncio.fixture(scope="module", loop_scope="module")
async def red():
    async with abrir_la_red(URL) as arnes:
        yield arnes


def _resumen(valor) -> str:
    texto = json.dumps(valor, ensure_ascii=False, sort_keys=True)
    return texto if len(texto) <= 90 else texto[:87] + "…"


def diferencias(antes, ahora, ruta: str = "$") -> list[str]:
    """Dónde y cómo cambió un valor: rutas JSON y lo de antes → lo de ahora."""
    if type(antes) is not type(ahora):
        return [f"{ruta}: {_resumen(antes)} → {_resumen(ahora)}"]
    if isinstance(antes, dict):
        salida = []
        for clave in sorted(antes.keys() | ahora.keys()):
            sub = f"{ruta}.{clave}"
            if clave not in ahora:
                salida.append(f"{sub}: desapareció (era {_resumen(antes[clave])})")
            elif clave not in antes:
                salida.append(f"{sub}: apareció ({_resumen(ahora[clave])})")
            else:
                salida.extend(diferencias(antes[clave], ahora[clave], sub))
        return salida
    if isinstance(antes, list):
        if antes == ahora:
            return []
        ordenar = lambda lista: sorted(json.dumps(x, ensure_ascii=False, sort_keys=True) for x in lista)  # noqa: E731
        if len(antes) == len(ahora) and ordenar(antes) == ordenar(ahora):
            return [f"{ruta}: los mismos {len(antes)} elementos, en otro orden"]
        if len(antes) != len(ahora):
            return [f"{ruta}: {len(antes)} elementos → {len(ahora)}"] + [
                linea
                for i, (a, b) in enumerate(zip(antes, ahora, strict=False))
                for linea in diferencias(a, b, f"{ruta}[{i}]")
            ]
        return [
            linea
            for i, (a, b) in enumerate(zip(antes, ahora, strict=True))
            for linea in diferencias(a, b, f"{ruta}[{i}]")
        ]
    if antes != ahora:
        return [f"{ruta}: {_resumen(antes)} → {_resumen(ahora)}"]
    return []


def _comparar(guardado: list[dict], actual: list[dict]) -> list[str]:
    """Una línea por caso que cambió, con el detalle debajo."""
    por_nombre = {c["caso"]: c for c in guardado}
    lineas: list[str] = []
    for caso in actual:
        antes = por_nombre.pop(caso["caso"], None)
        etiqueta = f"«{caso['caso']}» ({caso['quien']})"
        if antes is None:
            lineas.append(f"{etiqueta}: caso sin referencia guardada")
            continue
        detalle: list[str] = []
        ra, rb = antes["respuesta"], caso["respuesta"]
        if ra["estado"] != rb["estado"]:
            detalle.append(f"el estado pasó de {ra['estado']} a {rb['estado']}")
        if ra.get("tipo") != rb.get("tipo"):
            detalle.append(f"el tipo de contenido pasó de {ra.get('tipo')!r} a {rb.get('tipo')!r}")
        detalle += [f"cuerpo {d}" for d in diferencias(ra.get("cuerpo"), rb.get("cuerpo"))]
        detalle += [f"cabecera {d}" for d in diferencias(ra.get("disposicion"), rb.get("disposicion"), "disposición")]
        detalle += [f"base {d}" for d in diferencias(antes["efecto"], caso["efecto"], "efecto")]
        detalle += [f"petición {d}" for d in diferencias(antes["peticion"], caso["peticion"], "petición")]
        if detalle:
            lineas.append(f"{etiqueta}: {detalle[0]}")
            lineas += [f"      {d}" for d in detalle[1:MAXIMO_POR_CASO]]
            if len(detalle) > MAXIMO_POR_CASO:
                lineas.append(f"      … y {len(detalle) - MAXIMO_POR_CASO} diferencias más")
    for nombre, antes in por_nombre.items():
        lineas.append(f"«{nombre}» ({antes['quien']}): la referencia tiene un caso que el catálogo ya no corre")
    return lineas


@pytest.mark.parametrize("clave", [ruta.clave for ruta in RUTAS])
async def test_respuestas_de_referencia(red, clave):
    ruta = POR_CLAVE[clave]
    actual = [await red.correr(ruta, caso) for caso in ruta.casos]
    archivo = REFERENCIAS / nombre_de_archivo(clave)
    contenido = {"ruta": clave, "casos": actual}
    if REGENERAR:
        archivo.write_text(json.dumps(contenido, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        return
    assert archivo.exists(), (
        f"{clave}: no tiene referencia guardada ({archivo.name}). Si la ruta es nueva, genérala con "
        "REGENERAR_REFERENCIAS=1 y revisa el archivo antes de subirlo "
        "(docs/TESTING_STRATEGY.md, «La red de contratos»)."
    )
    guardado = json.loads(archivo.read_text(encoding="utf-8"))["casos"]
    lineas = _comparar(guardado, actual)
    if lineas:
        cambiaron = sum(1 for linea in lineas if not linea.startswith(" "))
        pytest.fail(
            f"{clave}: cambió el comportamiento en {cambiaron} de {len(ruta.casos)} casos. {lineas[0]}\n"
            + "\n".join(f"  {linea}" for linea in lineas)
            + "\nSi el cambio de contrato es a propósito y está revisado: REGENERAR_REFERENCIAS=1 y el diff de "
            "tests/postgres/oro/referencias/ en el mismo commit. Si no, el refactor cambió lo que hace la API.",
            pytrace=False,
        )
