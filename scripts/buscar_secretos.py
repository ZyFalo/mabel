#!/usr/bin/env python3
"""buscar_secretos.py — busca claves y credenciales en lo que se va a subir.

Qué hace. Lee archivos de texto del repositorio y avisa, con salida distinta de
cero, si alguno trae una clave de servicio con el formato de un proveedor
(Google, OpenAI, Anthropic, Resend, Modal, GitHub, Hugging Face, AWS, Slack,
Stripe, SendGrid, Figma, Notion), un JWT, una clave privada, una URL con
`usuario:clave@`, o un valor hexadecimal largo asignado a algo que se llama
`*SECRET*` o `*KEY*`. Solo usa la biblioteca estándar.

Dos modos, y uno de los dos es obligatorio:

    python3 scripts/buscar_secretos.py --preparado   # lo que está en el índice
    python3 scripts/buscar_secretos.py --arbol       # todo lo rastreado en HEAD

- `--preparado` mira la versión que está en el índice (lo que `git commit`
  guardaría), no el archivo del disco, que puede ser otro. Lo llama el gancho
  de pre-commit (`scripts/install_pre_commit_hook.sh`), que bloquea.
- `--arbol` mira todos los archivos rastreados en HEAD. Lo llama el CI. Mira el
  árbol entero y no el rango de commits que trae el push porque un push de una
  rama nueva no trae `before` (llega como `000…0`), y lo que no se puede
  delimitar no se puede comprobar. El árbol siempre se puede.

Qué imprime. Archivo, línea y tipo de hallazgo; del valor, solo cuántos
caracteres tiene y como mucho los 4 primeros (nunca más de la quinta parte). Ni
el valor ni la línea donde estaba: el aviso se queda en la terminal y en los
registros del CI, y no debe ser un segundo sitio donde esté el secreto.

Salida: 0 sin hallazgos, 1 con alguno, 2 si no pudo comprobar (no es un
repositorio, no hay HEAD, `git` falla). El gancho trata las dos últimas como un
bloqueo: una comprobación que no se pudo hacer no es una comprobación hecha.

Cambio `proteccion-de-secretos` (`openspec/changes/proteccion-de-secretos/`).
Los formatos salen de la revisión de secretos del 2026-10-17.
"""

from __future__ import annotations

import argparse
import re
import string
import subprocess
import sys
import tarfile
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from pathlib import Path

# --- Qué no se lee ---------------------------------------------------------------

# Binarios por extensión: no son texto, y mirarlos solo da coincidencias por
# azar. Los PNG van aquí a propósito (la revisión del 2026-10-17 encontró uno
# con datos personales, pero un patrón de claves no lo habría visto: eso se
# arregla retirándolo, no escaneándolo). Aparte, cualquier archivo con un byte
# nulo en sus primeros 8 KiB se trata como binario.
EXTENSIONES_BINARIAS = frozenset(
    {
        ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".ico", ".tif", ".tiff", ".psd",
        ".pdf", ".docx", ".doc", ".xlsx", ".xls", ".pptx", ".ppt",
        ".zip", ".rar", ".7z", ".gz", ".tgz", ".tar", ".bz2",
        ".woff", ".woff2", ".ttf", ".otf", ".eot",
        ".mp3", ".mp4", ".wav", ".ogg", ".webm", ".mov",
        ".onnx", ".gguf", ".bin", ".pyc", ".so", ".db",
    }
)  # fmt: skip


# --- Qué se considera un marcador, y no un secreto -------------------------------

# Lista de permitidos, explícita: cada entrada con su porqué. Aplica al valor que
# se habría reportado (la clave de una URL, el valor hexadecimal), no a la línea
# ni al archivo. Es exacta, sin comodines: un valor entra solo si está aquí, y
# quien añada una entrada tiene que decir por qué (`backend/tests/test_buscar_secretos.py`
# falla si falta el porqué, si hay un comodín o si un prefijo es tan corto que
# casaría con casi todo). Se compara sin distinguir mayúsculas.
#
# Dos clases de entrada: las que el árbol usa hoy en una URL (`x`, `pass`,
# `password`, `clave`, `nada`, `mabel_dev`, `solo-para-ci-…`) y las que el PO pidió
# dejar pasar como marcadores del proyecto (`contraseña`, `not-used`, `clave-falsa`,
# `sin-clave`, `change-me…`, `your-…`), que el árbol usa en variables y no en una URL,
# pero son las que alguien pondría en una.
VALORES_PERMITIDOS: dict[str, str] = {
    "x": "valor ficticio de las pruebas y de las variables de ejemplo (`x:x@localhost`)",
    "pass": "palabra de relleno de una URL de ejemplo (`driver://user:pass@host`, en `backend/alembic.ini`)",
    "password": "marcador de `.env.example` y de los specs de OpenSpec (`user:password@localhost`)",
    "clave": "marcador de las pruebas del emisor de tokens (`mabel:clave@localhost`) y de la documentación",
    "contraseña": "marcador de la documentación (`usuario:contraseña@host`)",
    "nada": "valor de la URL inalcanzable de `test_cron_l2.py` (`nadie:nada@127.0.0.1:1`): no hay nada que alcanzar",
    "mabel_dev": "contraseña de la base de `docker-compose.yml`: pública por diseño, y solo en 127.0.0.1",
    "solo-para-ci-no-es-un-secreto-real": "contraseña del PostgreSQL desechable del CI (`ci.yml`)",
    "not-used": "el texto que `.env.example` ponía en `LLM_API_KEY` (SEG-13); `test_configuracion.py` lo vigila",
    "not_used": "variante con guion bajo de `not-used`",
    "clave-falsa": "clave ficticia de las pruebas con un modelo falso (`medir_pool_bajo_carga.py`, el runbook)",
    "sin-clave": "el texto de `LLM_API_KEY` cuando el servidor del modelo no pide clave (`DEPLOY_RUNBOOK.md` §4.3)",
}

# Prefijos permitidos, aún más estrictos que los valores: la prueba exige al menos
# 5 caracteres, para que no entre uno que case con casi todo.
PREFIJOS_PERMITIDOS: dict[str, str] = {
    "change-me": "la plantilla `.env.example` empieza así sus valores de ejemplo (`change-me-to-a-random-secret`)",
    "your-": "convención de las plantillas para un valor por rellenar (`your-api-key`)",
}

# Marcador por forma, además de la lista: `<…>` (lo que hay que sustituir),
# `${…}` o `$VAR` (el shell lo resuelve), `{…}` y `%s`/`%(x)s` (el formato lo
# resuelve el código). Una forma así no es un valor, es el hueco de uno.
FORMAS_DE_MARCADOR = (
    re.compile(r"^<[^<>]+>$"),
    re.compile(r"^\$\{[^{}]+\}$"),
    re.compile(r"^\$[A-Za-z_][A-Za-z0-9_]*$"),
    re.compile(r"^\{[^{}]*\}$"),
    re.compile(r"^%(?:\([^)]*\))?[sd]$"),
)


def es_permitido(valor: str) -> bool:
    """Si `valor` es un marcador o está en la lista de permitidos."""
    minusculas = valor.lower()
    if minusculas in VALORES_PERMITIDOS:
        return True
    if any(minusculas.startswith(prefijo) for prefijo in PREFIJOS_PERMITIDOS):
        return True
    return any(forma.match(valor) for forma in FORMAS_DE_MARCADOR)


# --- Los formatos ----------------------------------------------------------------


def _mezclado(valor: str) -> bool:
    """Mayúsculas, minúsculas y dígitos a la vez.

    Una clave aleatoria de 20 caracteres o más casi siempre lo cumple; un
    identificador, un nombre de función o un lema, casi nunca: no mezclan las
    tres cosas.
    """
    return (
        any(c in string.ascii_uppercase for c in valor)
        and any(c in string.ascii_lowercase for c in valor)
        and any(c in string.digits for c in valor)
    )


def _letras_y_digitos(valor: str) -> bool:
    return any(c in string.ascii_letters for c in valor) and any(c in string.digits for c in valor)


def _con_mayusculas_y_minusculas(valor: str) -> bool:
    return any(c in string.ascii_uppercase for c in valor) and any(c in string.ascii_lowercase for c in valor)


@dataclass(frozen=True)
class Formato:
    """Un tipo de hallazgo: su nombre, su patrón y qué parte del patrón es el valor."""

    id: str
    tipo: str
    patron: re.Pattern[str]
    grupo: int | str = 0
    # Comprobación extra sobre el valor: separa una clave aleatoria de un
    # identificador que empieza igual (`re_compile_…`, `sk-…` en un lema).
    validar: Callable[[str], bool] | None = None
    # Si la lista de permitidos se aplica al valor. Las claves de proveedor no
    # tienen marcador posible; las URL y los hexadecimales, sí.
    admite_marcadores: bool = False


_NO_PALABRA = r"(?<![A-Za-z0-9_-])"

FORMATOS: tuple[Formato, ...] = (
    Formato(
        "google",
        "clave de API de Google (Gemini)",
        re.compile(_NO_PALABRA + r"AIza[0-9A-Za-z_-]{35}(?![A-Za-z0-9_-])"),
    ),
    Formato(
        "anthropic",
        "clave de API de Anthropic",
        re.compile(_NO_PALABRA + r"sk-ant-[A-Za-z0-9_-]{20,}"),
    ),
    Formato(
        "openai",
        "clave de API de OpenAI",
        re.compile(_NO_PALABRA + r"sk-(?!ant-)(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{32,}"),
        validar=_letras_y_digitos,
    ),
    Formato(
        "resend",
        "clave de API de Resend",
        re.compile(_NO_PALABRA + r"re_[A-Za-z0-9_]{20,}"),
        validar=_mezclado,
    ),
    Formato(
        "modal",
        "token de Modal",
        re.compile(_NO_PALABRA + r"a[ks]-[A-Za-z0-9]{20,}(?![A-Za-z0-9_-])"),
        validar=_letras_y_digitos,
    ),
    Formato(
        "github",
        "token de GitHub",
        re.compile(r"(?<![A-Za-z0-9_])(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})"),
    ),
    Formato(
        "huggingface",
        "token de Hugging Face",
        re.compile(r"(?<![A-Za-z0-9_])hf_[A-Za-z0-9]{30,}(?![A-Za-z0-9_])"),
        validar=_con_mayusculas_y_minusculas,
    ),
    Formato(
        "aws",
        "clave de acceso de AWS",
        re.compile(r"(?<![A-Z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Z0-9])"),
    ),
    Formato(
        "slack",
        "token de Slack",
        re.compile(r"(?<![A-Za-z0-9])xox[abeprs]-[A-Za-z0-9-]{10,}"),
    ),
    Formato(
        "stripe",
        "clave de Stripe",
        re.compile(r"(?<![A-Za-z0-9_])[sr]k_live_[A-Za-z0-9]{16,}"),
    ),
    Formato(
        "sendgrid",
        "clave de SendGrid",
        re.compile(r"(?<![A-Za-z0-9_])SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}"),
    ),
    Formato(
        "figma",
        "token de Figma",
        re.compile(r"(?<![A-Za-z0-9_])figd_[A-Za-z0-9_-]{30,}"),
    ),
    Formato(
        "notion",
        "token de Notion",
        re.compile(r"(?<![A-Za-z0-9_])ntn_[A-Za-z0-9]{30,}"),
    ),
    Formato(
        "jwt",
        "JWT firmado",
        re.compile(r"(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}"),
    ),
    Formato(
        "clave-privada",
        "clave privada",
        re.compile(r"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----"),
    ),
    Formato(
        "url-con-clave",
        "contraseña en una URL (usuario:clave@host)",
        # El esquema, `usuario:clave@` y el host. La clave es el grupo `clave`:
        # lo que se enmascara y lo que se compara con la lista de permitidos.
        re.compile(
            r"[A-Za-z][A-Za-z0-9+.-]{1,30}://[^\s:/@'\"`]+:(?P<clave>[^\s@/'\"`]+)@"
        ),
        grupo="clave",
        admite_marcadores=True,
    ),
    Formato(
        "hexadecimal",
        "valor hexadecimal largo asignado a un SECRET o una KEY",
        # El nombre contiene SECRET o KEY (sin distinguir mayúsculas), luego `=`
        # o `:` (con una anotación de tipo en medio, `JWT_SECRET: str = "…"`) y
        # un valor de 32 a 128 hexadecimales que termina ahí. Un hexadecimal
        # largo suelto es un hash, un SHA o un UUID sin guiones: solo cuenta lo
        # que se asigna a algo que se llama como un secreto.
        re.compile(
            r"(?i)(?:SECRET|KEY)[A-Za-z0-9_.-]*[\"']?(?:\s*:\s*[A-Za-z_][\w\[\], |.]*)?\s*[:=]\s*[\"']?"
            r"(?P<valor>[0-9a-f]{32,128})(?![0-9A-Za-z])"
        ),
        grupo="valor",
        admite_marcadores=True,
    ),
)  # fmt: skip


# --- Hallazgos -------------------------------------------------------------------


@dataclass(frozen=True)
class Hallazgo:
    ruta: str
    linea: int
    tipo: str
    valor_enmascarado: str

    def __str__(self) -> str:
        return f"{self.ruta}:{self.linea}: {self.tipo} ({self.valor_enmascarado})"


def enmascarar(valor: str) -> str:
    """Los primeros caracteres y la longitud: nunca más de la quinta parte, nunca más de 4.

    Una contraseña de 4 dígitos no enseña ninguno; una clave de 39 caracteres,
    su prefijo (`AIza`), que no es secreto.
    """
    visibles = min(4, len(valor) // 5)
    return f"{valor[:visibles]}… {len(valor)} car."


def buscar_en_linea(linea: str) -> Iterator[tuple[Formato, str]]:
    """Cada (formato, valor) que la línea trae y que no es un marcador permitido."""
    for formato in FORMATOS:
        for coincidencia in formato.patron.finditer(linea):
            valor = coincidencia.group(formato.grupo)
            if formato.validar is not None and not formato.validar(valor):
                continue
            if formato.admite_marcadores and es_permitido(valor):
                continue
            yield formato, valor


def buscar_en_texto(ruta: str, texto: str) -> list[Hallazgo]:
    """Los hallazgos de un archivo. Las líneas se cuentan solo por `\\n`, como un editor."""
    hallazgos = []
    for numero, linea in enumerate(texto.split("\n"), start=1):
        for formato, valor in buscar_en_linea(linea.rstrip("\r")):
            hallazgos.append(Hallazgo(ruta, numero, formato.tipo, enmascarar(valor)))
    return hallazgos


def es_binario(ruta: str, contenido: bytes) -> bool:
    return Path(ruta).suffix.lower() in EXTENSIONES_BINARIAS or b"\0" in contenido[:8192]


def buscar_en_bytes(ruta: str, contenido: bytes) -> list[Hallazgo]:
    if es_binario(ruta, contenido):
        return []
    return buscar_en_texto(ruta, contenido.decode("utf-8", errors="replace"))


# --- Dónde se lee ----------------------------------------------------------------


class ErrorDeEntorno(Exception):
    """No se pudo hacer la comprobación (no es un repositorio, falla git…): salida 2."""


def _git(*argumentos: str, cwd: Path, entrada: bytes | None = None) -> bytes:
    try:
        proceso = subprocess.run(["git", *argumentos], cwd=cwd, input=entrada, capture_output=True, check=False)
    except FileNotFoundError as error:
        raise ErrorDeEntorno("no se encontró `git` en el PATH") from error
    if proceso.returncode != 0:
        mensaje = proceso.stderr.decode("utf-8", errors="replace").strip()
        raise ErrorDeEntorno(f"`git {' '.join(argumentos)}` falló: {mensaje}")
    return proceso.stdout


def raiz_del_repositorio(desde: Path) -> Path:
    return Path(_git("rev-parse", "--show-toplevel", cwd=desde).decode("utf-8").strip())


def archivos_preparados(raiz: Path) -> Iterator[tuple[str, bytes]]:
    """Los archivos añadidos o modificados en el índice, con su contenido del índice (no del disco)."""
    nombres = _git(
        "-c", "core.quotepath=false", "diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z", cwd=raiz
    )
    for nombre in nombres.split(b"\0"):
        if not nombre:
            continue
        ruta = nombre.decode("utf-8", errors="replace")
        yield ruta, _git("show", f":{ruta}", cwd=raiz)


def archivos_del_arbol(raiz: Path) -> Iterator[tuple[str, bytes]]:
    """Todos los archivos rastreados en HEAD, con su contenido en HEAD, de un solo `git archive`."""
    try:
        hay_head = subprocess.run(
            ["git", "rev-parse", "--verify", "--quiet", "HEAD^{commit}"], cwd=raiz, capture_output=True
        )
    except FileNotFoundError as error:
        raise ErrorDeEntorno("no se encontró `git` en el PATH") from error
    if hay_head.returncode != 0:
        raise ErrorDeEntorno("el repositorio no tiene commits: HEAD no existe")
    try:
        proceso = subprocess.Popen(
            ["git", "archive", "--format=tar", "HEAD"], cwd=raiz, stdout=subprocess.PIPE, stderr=subprocess.PIPE
        )
    except FileNotFoundError as error:
        raise ErrorDeEntorno("no se encontró `git` en el PATH") from error
    assert proceso.stdout is not None and proceso.stderr is not None
    terminado = False
    try:
        with tarfile.open(fileobj=proceso.stdout, mode="r|") as tar:
            for miembro in tar:
                if not miembro.isfile():
                    continue
                fichero = tar.extractfile(miembro)
                if fichero is not None:
                    yield miembro.name, fichero.read()
        # El relleno con el que `git archive` completa el último bloque: si no se lee,
        # `git` puede recibir SIGPIPE al cerrar y salir con un código que no es 0.
        proceso.stdout.read()
        terminado = True
    except tarfile.TarError as error:
        raise ErrorDeEntorno(f"no se pudo leer lo que devolvió `git archive HEAD`: {error}") from error
    finally:
        proceso.stdout.close()
        if not terminado:
            proceso.terminate()
        mensaje = proceso.stderr.read().decode("utf-8", errors="replace").strip()
        salida = proceso.wait()
    if salida != 0:
        raise ErrorDeEntorno(f"`git archive HEAD` falló: {mensaje}")


# --- Línea de órdenes ------------------------------------------------------------


def revisar(archivos: Iterator[tuple[str, bytes]]) -> tuple[int, list[Hallazgo]]:
    revisados, hallazgos = 0, []
    for ruta, contenido in archivos:
        revisados += 1
        hallazgos += buscar_en_bytes(ruta, contenido)
    return revisados, hallazgos


def principal(argv: list[str] | None = None) -> int:
    analizador = argparse.ArgumentParser(
        description="Busca claves y credenciales en los archivos del repositorio. Nunca imprime el valor."
    )
    modo = analizador.add_mutually_exclusive_group(required=True)
    modo.add_argument(
        "--preparado", action="store_true", help="lo que está en el índice (para el gancho de pre-commit)"
    )
    modo.add_argument("--arbol", action="store_true", help="todos los archivos rastreados en HEAD (para el CI)")
    argumentos = analizador.parse_args(argv)

    try:
        raiz = raiz_del_repositorio(Path.cwd())
        origen = archivos_preparados(raiz) if argumentos.preparado else archivos_del_arbol(raiz)
        revisados, hallazgos = revisar(origen)
    except ErrorDeEntorno as error:
        print(f"buscar_secretos: no se pudo comprobar: {error}", file=sys.stderr)
        return 2

    donde = "lo preparado" if argumentos.preparado else "el árbol de HEAD"
    if not hallazgos:
        print(f"buscar_secretos: {revisados} archivos revisados en {donde}, sin hallazgos.")
        return 0

    archivos = sorted({h.ruta for h in hallazgos})
    print(f"buscar_secretos: {len(hallazgos)} hallazgo(s) en {len(archivos)} archivo(s), en {donde}:")
    for hallazgo in sorted(hallazgos, key=lambda h: (h.ruta, h.linea, h.tipo)):
        print(f"  {hallazgo}")
    print()
    print("Si es una clave real: quítala del archivo, no la subas, y rótala en el servicio que la emitió.")
    print("Si es un valor de prueba o un marcador: usa un marcador (`<contraseña>`) o, si es indispensable,")
    print("añádelo a la lista de permitidos de scripts/buscar_secretos.py con su porqué.")
    return 1


if __name__ == "__main__":
    sys.exit(principal())
