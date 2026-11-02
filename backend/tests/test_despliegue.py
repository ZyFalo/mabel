"""La imagen de producción solo lleva los guiones que producción ejecuta.

Qué protege. `backend/scripts/` mezcla dos cosas: lo que producción ejecuta
(`seed_admin.py` en el CMD del `Dockerfile`, `redact_old_message_ids.py` en
el cron de `railway.cron.toml` y `resumen_diario_al_revisor.py` en el de
`railway.resumen-diario.toml`) y herramientas de desarrollo que no deben
poder lanzarse desde una shell de producción: el emisor de tokens de
administrador sin contraseña (`token_de_prueba.py`), smoke tests que crean
y borran cuentas, el banco de prompts. El `Dockerfile` copia `backend/`
entero, así que la frontera es el `.dockerignore` de la raíz, escrito como
lista de permitidos (SEG2-03, ampliado en la revisión del 2026-09-25).

Por qué un comparador y no buscar la línea en el archivo. `.dockerignore`
aplica la ÚLTIMA regla que coincide, `*` no cruza directorios, `**` sí, y
excluir un directorio excluye lo que contiene. Una comparación de cadenas no
ve un `!backend/scripts/*.py` añadido al final (reincluye el emisor) ni un
`backend/scripts/**` (saca el cron). `_excluido` reproduce esas reglas; se
contrastó con `docker.utils.build.exclude_paths` sobre todos los archivos
del repositorio al escribirse (ver `docs/TESTING_STRATEGY.md` §5).

Y al revés: si el CMD o el cron empiezan a usar un guion que la lista no
permite, el contenedor no arrancaría en el despliegue. La última prueba lo
detecta antes.
"""

from __future__ import annotations

import os
import re
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[2]
DOCKERIGNORE = RAIZ / ".dockerignore"
SCRIPTS = RAIZ / "backend" / "scripts"
PERMITIDOS = {"__init__.py", "seed_admin.py", "redact_old_message_ids.py", "resumen_diario_al_revisor.py"}

# Dentro de la imagen (`/app/tests`) no hay repositorio alrededor.
pytestmark = pytest.mark.skipif(
    not DOCKERIGNORE.exists(), reason="sin .dockerignore: no es un checkout del repositorio"
)


def _regex(patron: str) -> re.Pattern[str]:
    """Traduce un patrón de `.dockerignore` a una expresión regular.

    `**/` casa cero o más directorios; `**` solo, cualquier cosa; `*` y `?`
    no cruzan `/`. Es la semántica de `filepath.Match` de Go más `**`, que es
    la que usa Docker.
    """
    salida, i = "", 0
    while i < len(patron):
        if patron.startswith("**/", i):
            salida, i = salida + "(?:.*/)?", i + 3
        elif patron.startswith("**", i):
            salida, i = salida + ".*", i + 2
        elif patron[i] == "*":
            salida, i = salida + "[^/]*", i + 1
        elif patron[i] == "?":
            salida, i = salida + "[^/]", i + 1
        else:
            salida, i = salida + re.escape(patron[i]), i + 1
    return re.compile(f"^{salida}$")


def _reglas() -> list[tuple[re.Pattern[str], bool]]:
    reglas = []
    for linea in DOCKERIGNORE.read_text(encoding="utf-8").splitlines():
        linea = linea.strip()
        if not linea or linea.startswith("#"):
            continue
        negada = linea.startswith("!")
        patron = os.path.normpath(linea.lstrip("!").strip().lstrip("/"))
        reglas.append((_regex(patron), negada))
    return reglas


def _excluido(ruta: str) -> bool:
    """Si Docker dejaría `ruta` (relativa a la raíz) fuera del contexto.

    Gana la última regla que casa con la ruta o con cualquiera de sus
    directorios padre.
    """
    partes = ruta.split("/")
    candidatas = ["/".join(partes[:n]) for n in range(1, len(partes) + 1)]
    excluido = False
    for regex, negada in _reglas():
        if any(regex.match(c) for c in candidatas):
            excluido = not negada
    return excluido


def _archivos_de_scripts() -> list[str]:
    return sorted(str(p.relative_to(RAIZ)) for p in SCRIPTS.rglob("*") if p.is_file() and "__pycache__" not in p.parts)


def test_el_emisor_de_tokens_no_viaja():
    assert _excluido("backend/scripts/token_de_prueba.py"), "el emisor de tokens de prueba viajaría en la imagen"


def test_solo_viajan_los_guiones_que_ejecuta_produccion():
    viajan = [r for r in _archivos_de_scripts() if not _excluido(r)]
    esperados = sorted(f"backend/scripts/{n}" for n in PERMITIDOS if (SCRIPTS / n).exists())

    assert viajan == esperados, f"a la imagen van {viajan}; solo deberían ir {esperados}"


def test_lo_que_ejecuta_produccion_esta_permitido():
    """Un guion que el CMD o el cron usan y la lista no permite tumbaría el despliegue."""
    # Sin comentarios: `railway.cron.toml` explica la forma `python -m scripts.x`
    # con una `x` literal, que no es ningún guion. Todos los `railway*.toml` de la raíz:
    # cada servicio cron tiene el suyo (el del resumen diario, desde el cambio
    # `resumen-diario-al-revisor`).
    archivos = [RAIZ / "Dockerfile", *sorted(RAIZ.glob("railway*.toml"))]
    textos = "\n".join(
        linea.split("#", 1)[0] for archivo in archivos for linea in archivo.read_text(encoding="utf-8").splitlines()
    )
    usados = set(re.findall(r"scripts/([a-z_]+)\.py", textos)) | set(re.findall(r"scripts\.([a-z_]+)", textos))

    assert usados, "no se encontró ningún guion en el Dockerfile ni en el cron: el patrón de búsqueda está roto"
    assert {"seed_admin", "redact_old_message_ids", "resumen_diario_al_revisor"} <= usados, (
        f"la prueba dejó de ver alguno de los tres guiones que ejecuta producción: solo ve {sorted(usados)}"
    )
    for modulo in sorted(usados):
        assert not _excluido(f"backend/scripts/{modulo}.py"), (
            f"producción ejecuta scripts/{modulo}.py y el .dockerignore lo deja fuera: el contenedor no arrancaría"
        )


def test_lo_que_copia_el_dockerfile_viaja():
    """Un archivo que el Dockerfile copia por su nombre y el `.dockerignore` excluye rompe la construcción.

    El CI no construye la imagen: un `*.lock` añadido al `.dockerignore` dejaría
    fuera el bloqueo de dependencias (cambio `fijar-dependencias`) y solo se
    vería al desplegar.
    """
    copiados = [
        origen
        for linea in (RAIZ / "Dockerfile").read_text(encoding="utf-8").splitlines()
        if linea.split("#", 1)[0].strip().startswith("COPY ") and "--from=" not in linea
        for origen in linea.split()[1:-1]
        if (RAIZ / origen).is_file()
    ]

    assert copiados, "no se encontró ningún COPY de un archivo en el Dockerfile: el patrón de búsqueda está roto"
    for origen in copiados:
        assert not _excluido(origen), (
            f"el Dockerfile copia {origen} y el .dockerignore lo deja fuera: la imagen no se construiría"
        )


def _etapa_del_frontend() -> str:
    """El texto de la etapa `frontend-build` del Dockerfile, hasta la siguiente."""
    dockerfile = (RAIZ / "Dockerfile").read_text(encoding="utf-8")
    inicio = dockerfile.index("AS frontend-build")
    fin = dockerfile.index("\nFROM ", inicio)
    return dockerfile[inicio:fin]


def test_el_build_del_frontend_recibe_el_hash_del_commit():
    """Configuración enseña con qué commit se construyó la app (tarea 7.4 de `limpieza-previa`).

    Railway solo pasa sus variables a un build con Dockerfile si la etapa las
    declara con `ARG` (docs.railway.com/guides/dockerfiles). Sin eso,
    `VITE_APP_VERSION` llega vacía y la fila «Versión de la app» diría «build
    local» en producción. Hasta el 2026-09-27 no se definía en ningún sitio y
    el panel enseñaba siempre «0.1.0», que no era ninguna versión.
    """
    lineas = [linea.strip() for linea in _etapa_del_frontend().splitlines()]
    declaracion = [i for i, linea in enumerate(lineas) if re.match(r"ARG RAILWAY_GIT_COMMIT_SHA\b", linea)]
    assert declaracion, "la etapa del frontend no declara ARG RAILWAY_GIT_COMMIT_SHA: Railway no le pasa el SHA"
    build = [i for i, linea in enumerate(lineas) if "npm run build" in linea]
    assert build, "la etapa del frontend ya no ejecuta npm run build: revisa esta prueba"
    assert declaracion[0] < build[0], "el ARG va después del build: el build no lo ve"
    orden = lineas[build[0]]
    # La variable va en la misma orden que el build, como prefijo: con `;` o
    # `&&` en medio se asigna en el shell y npm no la recibe (revisión del
    # grupo 7, hallazgo 3).
    assert (
        orden.startswith('RUN VITE_APP_VERSION="')
        and orden.endswith('" npm run build')
        and "RAILWAY_GIT_COMMIT_SHA" in orden
        and ";" not in orden
        and "&&" not in orden
    ), f"el build no recibe el hash del commit como VITE_APP_VERSION: {orden!r}"


# --- Ningún secreto entra en la imagen (cambio `proteccion-de-secretos`) -----------
#
# El `Dockerfile` hace `COPY backend/ ./` y `COPY frontend/ ./`, y el contexto de
# construcción es la raíz. Hasta el 2026-10-18 el `.dockerignore` no excluía
# `.env*`: un `backend/.env`, un `.env.production` o una clave `.pem` olvidados en
# esas carpetas se habrían copiado a la imagen, y la imagen viaja a Railway.

# Rutas que no pueden entrar, a varias profundidades: la raíz, una carpeta que el
# Dockerfile copia entera y otra más hondo.
RUTAS_QUE_NO_VIAJAN = [
    ".env",
    "backend/.env",
    "frontend/.env",
    "backend/app/.env",
    ".env.local",
    ".env.production",
    ".env.staging",
    ".env.prod",
    "backend/.env.production",
    "backend/app/core/.env.local",
    "frontend/.env.development.local",
    "clave.pem",
    "backend/certificados/servidor.pem",
    "backend/certificados/privada/servidor.key",
    "frontend/clave.key",
]


@pytest.mark.parametrize("ruta", RUTAS_QUE_NO_VIAJAN)
def test_ningun_secreto_viaja_en_la_imagen(ruta):
    """Un `.env`, un `.env.*` (menos la plantilla), un `.pem` y un `.key` quedan fuera, a cualquier profundidad."""
    assert _excluido(ruta), f"{ruta} viajaría en la imagen: el .dockerignore no lo excluye"


def test_la_plantilla_de_entorno_no_se_excluye_por_error():
    """La negación `!**/.env.example` va después de `**/.env.*`: la última regla que casa gana."""
    assert not _excluido(".env.example"), "la plantilla .env.example quedó fuera: `.env.*` le gana a su negación"
    assert not _excluido("backend/.env.example")


def test_ningun_archivo_de_secretos_real_viaja_en_la_imagen():
    """Lo que de verdad hay en el disco: el `.env` de quien construye la imagen en su máquina, por ejemplo."""
    ignorar = {".git", "node_modules", ".venv", "__pycache__", "dist", ".claude"}
    de_secretos = re.compile(r"^(\.env(\..+)?|.+\.(pem|key))$")
    encontrados = []
    for carpeta, subcarpetas, nombres in os.walk(RAIZ):
        subcarpetas[:] = [s for s in subcarpetas if s not in ignorar]
        for nombre in nombres:
            if de_secretos.match(nombre) and nombre != ".env.example":
                encontrados.append((Path(carpeta) / nombre).relative_to(RAIZ).as_posix())

    for ruta in encontrados:
        assert _excluido(ruta), f"{ruta} existe en el disco y viajaría en la imagen"
