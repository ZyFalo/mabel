"""Las versiones del backend están fijadas, y la imagen y el CI las usan.

Qué protege. `requirements.txt` pide rangos (`fastapi>=0.115,<1`…), y hasta
el cambio `fijar-dependencias` (2026-09-26) la imagen y el CI instalaban lo
último dentro de ellos en cada construcción: el despliegue de un arreglo
pequeño podía traer una versión mayor nueva de Starlette sin que nadie la
decidiera ni la probara. Ahora `requirements.txt` dice qué se pide, y los
bloqueos, qué se instala: `requirements.lock` (la imagen) y
`requirements-dev.lock` (el CI y el entorno local), con cada paquete
—también los transitivos— en su versión exacta y con sus hashes.

Qué vigila, además de que todo esté fijado: que el bloqueo corresponda a lo
que se pide en los dos sentidos (nada pedido sin fijar, nada fijado como
pedido que ya no se pida), con sus extras (`uvicorn[standard]`: los bloqueos
se generan con `--no-strip-extras` para poder comprobarlo), y que los dos
bloqueos fijen lo mismo, hashes incluidos.

Qué no mira. Que al bloqueo no le falte ningún transitivo lo garantiza pip
al instalar con `--require-hashes`: se niega a instalar una dependencia que
no esté fijada y con hash. Estas pruebas solo leen archivos; no instalan
nada ni usan la red.

Cómo se regeneran los bloqueos: `docs/LOCAL_DEV_SETUP.md` §4.1.bis.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import NamedTuple

import pytest
from packaging.requirements import InvalidRequirement, Requirement
from packaging.utils import canonicalize_name

BACKEND = Path(__file__).resolve().parents[1]
RAIZ = BACKEND.parent
BLOQUEO = BACKEND / "requirements.lock"
BLOQUEO_DEV = BACKEND / "requirements-dev.lock"
PARES = pytest.mark.parametrize(
    ("pedido", "bloqueo"),
    [(BACKEND / "requirements.txt", BLOQUEO), (BACKEND / "requirements-dev.txt", BLOQUEO_DEV)],
    ids=["produccion", "desarrollo"],
)


class Entrada(NamedTuple):
    requisito: Requirement
    hashes: frozenset[str]
    # Lo que uv anota en «# via»: `-r requirements.txt` si el paquete se pide
    # directamente, el nombre del paquete que lo arrastra si no.
    origenes: frozenset[str]


def _sin_comentarios(texto: str) -> list[str]:
    """Las líneas no vacías, con las continuaciones (`\\`) unidas y sin comentarios."""
    lineas = []
    for linea in texto.replace("\\\n", " ").splitlines():
        linea = re.sub(r"(^|\s)#.*$", "", linea).strip()
        if linea:
            lineas.append(linea)
    return lineas


def _entradas(bloqueo: Path) -> list[Entrada]:
    """Cada paquete del bloqueo, con sus hashes y sus orígenes."""
    bloques: list[tuple[str, list[str]]] = []
    for linea in bloqueo.read_text(encoding="utf-8").replace("\\\n", " ").splitlines():
        if not linea.strip():
            continue
        if linea.lstrip().startswith("#"):
            if bloques:  # lo de antes del primer paquete es la cabecera
                bloques[-1][1].append(linea.strip().lstrip("#").strip())
            continue
        bloques.append((linea.strip(), []))

    entradas = []
    for linea, comentarios in bloques:
        texto = re.sub(r"\s*--hash=\S+", "", linea).strip()
        try:
            requisito = Requirement(texto)
        except InvalidRequirement:
            pytest.fail(f"{bloqueo.name}: «{texto}» no es un paquete fijado")
        origenes = frozenset(c.removeprefix("via").strip() for c in comentarios) - {""}
        entradas.append(Entrada(requisito, frozenset(re.findall(r"--hash=(\S+)", linea)), origenes))
    return entradas


def _pedidos(archivo: Path) -> list[Requirement]:
    """Lo que pide un `requirements*.txt`, siguiendo sus `-r`."""
    pedidos = []
    for linea in _sin_comentarios(archivo.read_text(encoding="utf-8")):
        if linea.startswith("-r "):
            pedidos += _pedidos(archivo.parent / linea[3:].strip())
            continue
        try:
            pedidos.append(Requirement(linea))
        except InvalidRequirement:
            pytest.fail(f"{archivo.name}: «{linea}» no es un paquete; esta prueba solo entiende paquetes y `-r`")
    return pedidos


@pytest.mark.parametrize("bloqueo", [BLOQUEO, BLOQUEO_DEV], ids=lambda r: r.name)
def test_todo_el_bloqueo_esta_fijado(bloqueo: Path) -> None:
    assert bloqueo.exists(), f"falta {bloqueo.name}: la imagen o el CI no tendrían qué instalar"
    entradas = _entradas(bloqueo)
    assert entradas, f"{bloqueo.name} no fija ningún paquete"
    for requisito, hashes, _ in entradas:
        especificadores = list(requisito.specifier)
        exacta = (
            len(especificadores) == 1 and especificadores[0].operator == "==" and "*" not in especificadores[0].version
        )
        assert exacta, f"{bloqueo.name}: «{requisito}» no está fijado a una versión exacta"
        assert hashes, f"{bloqueo.name}: «{requisito.name}» no lleva hash"


# Toda orden que instala paquetes de Python: `pip install` (también `pip3` y
# `python -m pip`), `pip sync` (`uv pip sync`) y `uv sync`.
_INSTALA = re.compile(r"\b(?:pip[\d.]*\s+(?:install|sync)|uv\s+sync)\b")


def _instala_solo_desde(lineas: list[str], bloqueo: str, archivo: str) -> None:
    ordenes = [linea for linea in lineas if _INSTALA.search(linea)]
    assert ordenes, f"{archivo} ya no instala nada con pip: revisar esta prueba"
    for orden in ordenes:
        assert f"-r {bloqueo}" in orden and "--require-hashes" in orden, (
            f"{archivo} instala sin `--require-hashes -r {bloqueo}`: «{orden}». "
            "Toda instalación de la imagen y del CI sale del bloqueo"
        )
        assert "requirements.txt" not in orden and "requirements-dev.txt" not in orden, (
            f"{archivo} vuelve a instalar desde los rangos: «{orden}»"
        )


# Dentro de la imagen (`/app/tests`) no hay repositorio alrededor. Se mira
# `.github` y no el `Dockerfile`: si el Dockerfile se moviera, la prueba
# tiene que fallar, no omitirse.
@pytest.mark.skipif(not (RAIZ / ".github").exists(), reason="sin .github: no es un checkout del repositorio")
def test_la_imagen_y_el_ci_instalan_desde_el_bloqueo() -> None:
    dockerfile = _sin_comentarios((RAIZ / "Dockerfile").read_text(encoding="utf-8"))
    ci = _sin_comentarios((RAIZ / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8"))

    # Sin la copia, `pip install -r requirements.lock` rompería la
    # construcción de la imagen, y el CI —que no la construye— no lo vería.
    copia = [i for i, linea in enumerate(dockerfile) if linea.startswith("COPY backend/requirements.lock ")]
    instala = [i for i, linea in enumerate(dockerfile) if _INSTALA.search(linea)]
    assert copia and instala and copia[0] < instala[0], (
        "el Dockerfile no copia backend/requirements.lock antes de instalar"
    )
    _instala_solo_desde(dockerfile, "requirements.lock", "Dockerfile")
    _instala_solo_desde(ci, "requirements-dev.lock", "ci.yml")


@PARES
def test_el_bloqueo_cumple_los_rangos_pedidos(pedido: Path, bloqueo: Path) -> None:
    fijados: dict[str, list[Requirement]] = {}
    for entrada in _entradas(bloqueo):
        fijados.setdefault(canonicalize_name(entrada.requisito.name), []).append(entrada.requisito)
    for requisito in _pedidos(pedido):
        nombre = canonicalize_name(requisito.name)
        assert nombre in fijados, (
            f"{pedido.name} pide {requisito.name} y {bloqueo.name} no lo fija: hay que regenerar el bloqueo"
        )
        for fijado in fijados[nombre]:
            version = next(iter(fijado.specifier)).version
            assert requisito.specifier.contains(version, prereleases=True), (
                f"{bloqueo.name} fija {requisito.name}=={version}, fuera de lo que pide "
                f"{pedido.name} ({requisito.specifier}): hay que regenerar el bloqueo"
            )
            # pip no instala lo que el bloqueo no lista: un extra pedido y no
            # fijado dejaría sus dependencias fuera sin que nada fallara.
            sin_fijar = sorted(requisito.extras - fijado.extras)
            assert not sin_fijar, (
                f"{pedido.name} pide {requisito.name} con los extras {sin_fijar} y {bloqueo.name} "
                "no los instala: hay que regenerar el bloqueo"
            )


@PARES
def test_el_bloqueo_no_arrastra_lo_que_ya_no_se_pide(pedido: Path, bloqueo: Path) -> None:
    """Lo que el bloqueo da por pedido tiene que ser exactamente lo que se pide.

    Quitar un paquete de `requirements.txt` sin regenerar lo dejaría instalado
    en la imagen, y la prueba anterior, que solo mira lo pedido, no lo vería.
    """
    directos = {
        canonicalize_name(e.requisito.name) for e in _entradas(bloqueo) if any(o.startswith("-r ") for o in e.origenes)
    }
    assert directos, (
        f"{bloqueo.name} no anota qué se pide («# via -r …»): regenerarlo con los comandos de docs/LOCAL_DEV_SETUP.md"
    )
    pedidos = {canonicalize_name(r.name) for r in _pedidos(pedido)}
    assert directos == pedidos, (
        f"{bloqueo.name} no corresponde a {pedido.name}: fija como pedidos {sorted(directos - pedidos)}, "
        f"que ya no se piden, y no anota como pedidos {sorted(pedidos - directos)}: hay que regenerar el bloqueo"
    )


def test_desarrollo_y_produccion_fijan_las_mismas_versiones() -> None:
    """El CI prueba con el bloqueo de desarrollo y la imagen instala el de producción.

    Si difirieran en un paquete que comparten —versión, marcador, extras o
    hashes—, el CI validaría algo distinto de lo que se despliega.
    """
    desarrollo = {(str(e.requisito), e.hashes) for e in _entradas(BLOQUEO_DEV)}
    distintos = sorted(str(e.requisito) for e in _entradas(BLOQUEO) if (str(e.requisito), e.hashes) not in desarrollo)
    assert not distintos, f"requirements-dev.lock no fija igual que requirements.lock: {distintos}"


# Lo que solo hace falta para desarrollar y en el CI. `ruff` viajó en la imagen hasta el 2026-11-03 (`requirements.txt`
# lo pedía): un linter y un formateador no pintan nada en el contenedor que sirve a los estudiantes, ni ocupando
# espacio ni ampliando lo que se ejecuta ahí.
SOLO_DE_DESARROLLO = {"ruff", "pytest", "pytest-asyncio"}


def test_la_imagen_no_lleva_herramientas_de_desarrollo() -> None:
    pedidas = {canonicalize_name(r.name) for r in _pedidos(BACKEND / "requirements.txt")}
    en_la_imagen = {canonicalize_name(e.requisito.name) for e in _entradas(BLOQUEO)}

    sobran = sorted((pedidas | en_la_imagen) & SOLO_DE_DESARROLLO)
    assert not sobran, (
        f"requirements.txt o requirements.lock llevan herramientas de desarrollo {sobran}: pertenecen a "
        "requirements-dev.txt, y la imagen instala requirements.lock (docs/LOCAL_DEV_SETUP.md §4.1.bis)"
    )


def test_las_herramientas_de_desarrollo_siguen_en_el_bloqueo_de_desarrollo() -> None:
    en_desarrollo = {canonicalize_name(e.requisito.name) for e in _entradas(BLOQUEO_DEV)}

    assert SOLO_DE_DESARROLLO <= en_desarrollo, (
        f"requirements-dev.lock ya no fija {sorted(SOLO_DE_DESARROLLO - en_desarrollo)}: el CI y el entorno local "
        "las necesitan (`ruff check` y `ruff format --check` en el CI)"
    )
