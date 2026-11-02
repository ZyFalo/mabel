"""Las protecciones del repositorio contra los secretos: lo que se ignora, lo que se publica y el gancho.

Qué protege. La revisión de secretos del 2026-10-17 no encontró claves de servicio
en el historial, pero sí que nada impedía que entraran: `.gitignore` solo cubría
`.env`, `.env.local` y `.env.*.local`, el `.dockerignore` no excluía `.env*`, la
base de desarrollo de la compose escuchaba en todas las interfaces, y el gancho de
pre-commit ni miraba secretos ni bloqueaba. Cada protección nueva tiene aquí su
prueba, para que quitarla ponga algo en rojo y no deje el repositorio igual de
abierto sin que nadie lo vea (la misma historia que R2-2 con el CI):

- `.gitignore` ignora los archivos de secretos y las copias de entorno, conserva
  la plantilla `.env.example` y no deja ignorado ningún archivo rastreado.
- `docker-compose.yml` publica la base solo en `127.0.0.1`.
- `.env.example` solo lleva marcadores.
- Los restos que la revisión encontró en el árbol (H1, H5, H9) siguen retirados.
- El gancho de pre-commit BLOQUEA lo preparado que trae un secreto (salida 1) y lo
  que no pudo comprobar (salida 2), mira el índice y no el disco, no rompe la
  verificación de documentos que ya hacía, y se instala también en un worktree.

La comprobación en sí (formatos, lista de permitidos, salida) está en
`test_buscar_secretos.py`; el `.dockerignore`, en `test_despliegue.py`; el paso del
CI, en `test_integracion_continua.py`.

Cambio `proteccion-de-secretos` (`openspec/changes/archive/2026-11-02-proteccion-de-secretos/`).
"""

from __future__ import annotations

import importlib.util
import os
import re
import shutil
import stat
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

RAIZ = Path(__file__).resolve().parents[2]
ESCANER = RAIZ / "scripts" / "buscar_secretos.py"
INSTALADOR = RAIZ / "scripts" / "install_pre_commit_hook.sh"

pytestmark = pytest.mark.skipif(not ESCANER.exists(), reason="sin scripts/: no es un checkout del repositorio")

requiere_git = pytest.mark.skipif(shutil.which("git") is None, reason="sin git en el PATH")
requiere_bash = pytest.mark.skipif(shutil.which("bash") is None, reason="sin bash en el PATH")


def _entorno(**extra: str) -> dict[str, str]:
    """El entorno sin las variables de git (la prueba puede correr dentro de un gancho) ni la configuración global.

    `HOME` y `XDG_CONFIG_HOME` apuntan a un sitio vacío: el archivo global de
    ignorados del desarrollador no tiene que cambiar el resultado.
    """
    entorno = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    vacio = str(Path(os.environ.get("TMPDIR", "/tmp")) / "sin-configuracion-de-git")
    entorno.update(HOME=vacio, XDG_CONFIG_HOME=vacio, GIT_CONFIG_NOSYSTEM="1", GIT_TERMINAL_PROMPT="0", **extra)
    return entorno


def _correr(cwd: Path, *orden: str, entorno: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
    return subprocess.run(list(orden), cwd=cwd, env=entorno or _entorno(), capture_output=True, text=True)


def _git(cwd: Path, *argumentos: str, entorno: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
    return _correr(
        cwd,
        "git",
        "-c",
        "user.name=prueba",
        "-c",
        "user.email=prueba@ejemplo.test",
        "-c",
        "commit.gpgsign=false",
        *argumentos,
        entorno=entorno,
    )


# --- .gitignore ------------------------------------------------------------------

IGNORADAS = [
    ".env",
    ".env.local",
    ".env.production",
    ".env.staging",
    ".env.prod",
    "backend/.env.production",
    "frontend/.env.development.local",
    "clave.pem",
    "deploy/certificado/servidor.key",
    "almacen.p12",
    "almacen.pfx",
    "id_rsa",
    "id_rsa.pub",
    "id_ed25519",
    "credentials.json",
    "credentials-produccion.json",
    "service-account.json",
    "service-account-mabel.json",
    "mabel-main-F.rar",
    "copia.7z",
    "volcado.dump",
    "volcado.sql.gz",
    ".mabel/prod-readonly.env",
    "prod-readonly.env",
    ".claude/settings.local.json",
    ".claude/worktrees/agent-1/README.md",
]

CONSERVADAS = [
    ".env.example",
    "backend/.env.example",
    ".dockerignore",
    ".gitignore",
    ".claude/agents/AGENT_01_PROJECT_MANAGER.md",
    "docs/README.md",
]


@pytest.fixture(scope="module")
def hay_repositorio():
    if shutil.which("git") is None or not (RAIZ / ".git").exists():
        pytest.skip("no es un checkout de git")


@pytest.mark.parametrize("ruta", IGNORADAS)
def test_gitignore_cubre_los_secretos(hay_repositorio, ruta):
    ignorada = _git(RAIZ, "check-ignore", "-q", "--no-index", "--", ruta).returncode == 0

    assert ignorada, f"{ruta} no está en .gitignore: un `git add .` lo subiría"


@pytest.mark.parametrize("ruta", CONSERVADAS)
def test_gitignore_no_ignora_lo_que_se_versiona(hay_repositorio, ruta):
    """La negación `!.env.example` conserva la plantilla, y ninguna regla se come lo legítimo."""
    ignorada = _git(RAIZ, "check-ignore", "-q", "--no-index", "--", ruta).returncode == 0

    assert not ignorada, f"{ruta} está ignorada: se dejaría de versionar"


def test_ningun_archivo_rastreado_esta_ignorado(hay_repositorio):
    """Una regla nueva de `.gitignore` no puede dejar fuera de la vista un archivo que ya se versiona."""
    resultado = _git(RAIZ, "ls-files", "-ci", "--exclude-standard")

    assert resultado.returncode == 0, resultado.stderr
    assert resultado.stdout.strip() == "", f"rastreados e ignorados a la vez:\n{resultado.stdout}"


# --- docker-compose.yml ----------------------------------------------------------


def test_la_base_de_desarrollo_solo_escucha_en_localhost():
    """Su contraseña está en el repositorio (`mabel_dev`): no puede responder a otras máquinas de la red."""
    compose = RAIZ / "docker-compose.yml"
    if not compose.exists():
        pytest.skip("sin docker-compose.yml")
    servicios = yaml.safe_load(compose.read_text(encoding="utf-8"))["services"]

    publicados = [(nombre, str(puerto)) for nombre, s in servicios.items() for puerto in s.get("ports", [])]

    assert publicados, "la compose ya no publica ningún puerto: la prueba dejó de ver lo que vigila"
    for nombre, puerto in publicados:
        assert puerto.startswith("127.0.0.1:"), (
            f"el servicio «{nombre}» publica «{puerto}» en todas las interfaces: usa «127.0.0.1:{puerto}»"
        )


# --- .env.example y los restos de la revisión ------------------------------------


@pytest.fixture(scope="module")
def escaner():
    especificacion = importlib.util.spec_from_file_location("buscar_secretos_de_las_protecciones", ESCANER)
    modulo = importlib.util.module_from_spec(especificacion)
    sys.modules["buscar_secretos_de_las_protecciones"] = modulo
    especificacion.loader.exec_module(modulo)
    yield modulo
    sys.modules.pop("buscar_secretos_de_las_protecciones", None)


def test_la_plantilla_solo_lleva_marcadores(escaner):
    """Todo lo que se llama contraseña, clave, secreto o token en `.env.example` va vacío o es un marcador.

    Incluye los comentarios: hasta el 2026-10-18 el ejemplo de `ADMIN_PASSWORD` de un
    comentario cumplía la política de contraseñas, y valía como contraseña real (H5).
    """
    plantilla = RAIZ / ".env.example"
    if not plantilla.exists():
        pytest.skip("sin .env.example")
    asignaciones = re.findall(
        r"\b[A-Z0-9_]*(?:SECRET|KEY|PASSWORD|TOKEN)[A-Z0-9_]*=('[^']*'|\"[^\"]*\"|[^\s\\]*)",
        plantilla.read_text(encoding="utf-8"),
    )

    assert asignaciones, "no se encontró ninguna asignación sensible en la plantilla: el patrón de búsqueda está roto"
    for valor in asignaciones:
        limpio = valor.strip("'\"")
        assert limpio == "" or escaner.es_permitido(limpio), (
            f".env.example trae un valor que no es un marcador ({escaner.enmascarar(limpio)}): "
            "usa un marcador entre ángulos, como <contraseña-fuerte>"
        )


def test_los_restos_de_la_revision_de_secretos_siguen_retirados():
    """H9: una captura con datos personales del PO, que ningún documento citaba."""
    captura = RAIZ / "docs" / "design-references" / "mabel-brand-skin" / "pasted-1779299679717-0.png"

    assert not captura.exists(), "la captura con datos personales (H9) volvió al árbol"


# --- El gancho de pre-commit -----------------------------------------------------


def _pitonista(destino: Path) -> Path:
    """Un `python3` que ejecuta el intérprete de las pruebas, para que el gancho encuentre uno."""
    destino.mkdir(parents=True, exist_ok=True)
    envoltorio = destino / "python3"
    envoltorio.write_text(f'#!/bin/sh\nexec "{sys.executable}" "$@"\n', encoding="utf-8")
    envoltorio.chmod(envoltorio.stat().st_mode | stat.S_IXUSR)
    return destino


@pytest.fixture
def gancho(tmp_path):
    """Un repositorio mínimo con el escáner, el instalador y el gancho ya instalado."""
    repo = tmp_path / "repo"
    repo.mkdir()
    _git(repo, "init", "-q")
    (repo / "scripts").mkdir()
    for origen in (ESCANER, INSTALADOR):
        shutil.copy2(origen, repo / "scripts" / origen.name)
    entorno = _entorno(PATH=f"{_pitonista(tmp_path / 'bin')}{os.pathsep}{os.environ['PATH']}")
    instalado = _correr(repo, "bash", "scripts/install_pre_commit_hook.sh", entorno=entorno)
    assert instalado.returncode == 0, instalado.stdout + instalado.stderr
    return repo, entorno


CLAVE_INVENTADA = "AIza" + "Qz7" + "kP3mX9" * 5 + "ab"  # 39 caracteres, con la forma de una clave de Google
CON_CLAVE = f"uno\ndos\nGEMINI_API_KEY={CLAVE_INVENTADA}\n"
SIN_CLAVE = "uno\ndos\nGEMINI_API_KEY=<tu-clave>\n"


def _commit(repo: Path, entorno: dict[str, str], *extra: str) -> subprocess.CompletedProcess[str]:
    return _git(repo, "commit", "-q", "-m", "prueba", *extra, entorno=entorno)


def _preparar(repo: Path, archivos: dict[str, str], entorno: dict[str, str]) -> None:
    for ruta, texto in archivos.items():
        destino = repo / ruta
        destino.parent.mkdir(parents=True, exist_ok=True)
        destino.write_text(texto, encoding="utf-8")
    assert _git(repo, "add", "--", *archivos, entorno=entorno).returncode == 0


def _ruta_del_gancho(repo: Path, entorno: dict[str, str]) -> Path:
    """Dónde guarda git el gancho de `repo`: en un worktree, el directorio común. Puede ser relativa a `repo`."""
    ruta = Path(_git(repo, "rev-parse", "--git-path", "hooks/pre-commit", entorno=entorno).stdout.strip())
    return ruta if ruta.is_absolute() else repo / ruta


def _hay_commits(repo: Path, entorno: dict[str, str]) -> bool:
    return _git(repo, "rev-parse", "--verify", "-q", "HEAD", entorno=entorno).returncode == 0


@requiere_git
@requiere_bash
def test_el_gancho_bloquea_un_secreto_preparado(gancho):
    repo, entorno = gancho
    _preparar(repo, {"src/config.py": CON_CLAVE}, entorno)

    resultado = _commit(repo, entorno)

    assert resultado.returncode != 0, "el commit con un secreto preparado salió adelante"
    salida = resultado.stdout + resultado.stderr
    assert "COMMIT BLOQUEADO" in salida
    assert "src/config.py:3:" in salida, "el aviso no dice dónde está"
    assert CLAVE_INVENTADA[5:] not in salida, "el aviso del gancho imprime el valor"
    assert not _hay_commits(repo, entorno), "el commit se hizo a pesar del bloqueo"


@requiere_git
@requiere_bash
def test_el_gancho_deja_pasar_lo_limpio(gancho):
    repo, entorno = gancho
    _preparar(repo, {"src/config.py": SIN_CLAVE}, entorno)

    resultado = _commit(repo, entorno)

    assert resultado.returncode == 0, resultado.stdout + resultado.stderr
    assert _hay_commits(repo, entorno)


@requiere_git
@requiere_bash
def test_el_gancho_mira_lo_que_se_va_a_confirmar_y_no_el_disco(gancho):
    """Sin `-a`, el commit guarda el índice; con `-a`, también lo modificado: el gancho ve las dos cosas."""
    repo, entorno = gancho
    _preparar(repo, {"src/config.py": SIN_CLAVE}, entorno)
    (repo / "src/config.py").write_text(CON_CLAVE, encoding="utf-8")  # el disco cambia, el índice no

    sin_a = _commit(repo, entorno)
    assert sin_a.returncode == 0, "el gancho miró el disco y bloqueó un secreto que no se iba a subir"

    (repo / "src/config.py").write_text(CON_CLAVE, encoding="utf-8")
    con_a = _commit(repo, entorno, "-a")
    assert con_a.returncode != 0, "con `git commit -a` el secreto sí se subiría y el gancho no lo vio"
    assert "src/config.py:3:" in con_a.stdout + con_a.stderr


@requiere_git
@requiere_bash
@pytest.mark.parametrize(("salida", "bloquea"), [(0, False), (1, True), (2, True), (3, True)])
def test_el_gancho_bloquea_si_la_busqueda_no_sale_limpia(gancho, salida, bloquea):
    """Salir con 1 es un hallazgo; salir con 2 (u otro código) es no haber podido comprobar: las dos bloquean."""
    repo, entorno = gancho
    (repo / "scripts" / "buscar_secretos.py").write_text(f"import sys\nsys.exit({salida})\n", encoding="utf-8")
    _preparar(repo, {"src/a.py": SIN_CLAVE}, entorno)

    resultado = _commit(repo, entorno)

    assert (resultado.returncode != 0) == bloquea, (
        f"con la búsqueda saliendo con {salida}, el commit {'salió adelante' if bloquea else 'se bloqueó'}: "
        f"{resultado.stdout}{resultado.stderr}"
    )


@requiere_git
@requiere_bash
def test_el_gancho_sigue_verificando_la_documentacion_sin_bloquear(gancho):
    """Lo que el gancho ya hacía: llamar al verificador de `docs/` en modo informe, y no bloquear."""
    repo, entorno = gancho
    marca = repo / "verify_docs_llamado.txt"
    verificador = repo / "scripts" / "verify_docs.py"
    verificador.write_text(
        f"import pathlib, sys\npathlib.Path({str(marca)!r}).write_text(' '.join(sys.argv[1:]))\nsys.exit(1)\n",
        encoding="utf-8",
    )
    _preparar(repo, {"src/a.py": SIN_CLAVE}, entorno)
    sin_docs = _commit(repo, entorno)
    assert sin_docs.returncode == 0
    assert not marca.exists(), "el gancho verificó documentos en un commit que no toca ninguno"

    _preparar(repo, {"docs/guia.md": "# Guía\n"}, entorno)
    con_docs = _commit(repo, entorno)

    assert con_docs.returncode == 0, "el verificador de documentos volvió a bloquear: sus violaciones las bloquea el CI"
    assert marca.read_text(encoding="utf-8") == "--staged --report-only", "ya no llama al verificador en modo informe"
    assert "verificando docs" in con_docs.stdout + con_docs.stderr


@requiere_git
@requiere_bash
def test_el_gancho_se_reinstala_y_queda_ejecutable(gancho):
    repo, entorno = gancho
    ruta = _ruta_del_gancho(repo, entorno)

    assert ruta.exists() and os.access(ruta, os.X_OK), "el gancho no quedó instalado y ejecutable"
    de_nuevo = _correr(repo, "bash", "scripts/install_pre_commit_hook.sh", entorno=entorno)
    assert de_nuevo.returncode == 0, "reinstalar el gancho falló: el instalador tiene que ser idempotente"


@requiere_git
@requiere_bash
def test_el_gancho_se_instala_desde_un_worktree(gancho, tmp_path):
    """En un worktree `.git` es un archivo: el gancho vive en el directorio común, y vale para los dos."""
    repo, entorno = gancho
    assert _git(repo, "add", "scripts", entorno=entorno).returncode == 0  # el worktree los trae de aquí
    assert _commit(repo, entorno, "--no-verify").returncode == 0
    otro = tmp_path / "otro"
    assert _git(repo, "worktree", "add", "-q", str(otro), "-b", "rama-aparte", entorno=entorno).returncode == 0
    ruta_comun = _ruta_del_gancho(repo, entorno)
    ruta_comun.unlink()

    instalado = _correr(otro, "bash", "scripts/install_pre_commit_hook.sh", entorno=entorno)

    assert instalado.returncode == 0, instalado.stdout + instalado.stderr
    assert ruta_comun.exists(), "el instalador, corrido desde un worktree, no dejó el gancho en el directorio común"
    _preparar(otro, {"src/config.py": CON_CLAVE}, entorno)
    assert _commit(otro, entorno).returncode != 0, "el gancho instalado desde un worktree no bloquea"


def test_el_instalador_corrido_desde_una_subcarpeta_deja_el_gancho_donde_git_lo_busca(gancho):
    """`git rev-parse --git-path` responde relativo a donde se pregunta: desde `scripts/` instalaba fuera."""
    repo, entorno = gancho
    ruta = _ruta_del_gancho(repo, entorno)
    ruta.unlink()

    instalado = _correr(repo / "scripts", "bash", "install_pre_commit_hook.sh", entorno=entorno)

    assert instalado.returncode == 0, instalado.stdout + instalado.stderr
    assert ruta.exists(), f"dijo que lo instaló, pero no está donde git lo busca: {instalado.stdout}"
    _preparar(repo, {"src/config.py": CON_CLAVE}, entorno)
    assert _commit(repo, entorno).returncode != 0, "con el gancho reinstalado, una clave no se bloquea"


def test_sin_python_el_gancho_detiene_el_commit(gancho, tmp_path):
    """Una comprobación que no se pudo hacer no es una comprobación hecha, y eso incluye que no haya con qué hacerla."""
    repo, entorno = gancho
    solo_git = tmp_path / "sin-python"
    solo_git.mkdir()
    for programa in ("git", "bash", "env", "grep", "dirname"):
        (solo_git / programa).symlink_to(shutil.which(programa))
    _preparar(repo, {"src/config.py": SIN_CLAVE}, entorno)
    sin_python = {**entorno, "PATH": str(solo_git)}

    hecho = _commit(repo, sin_python)

    assert hecho.returncode != 0, "sin Python, el gancho dejó pasar el commit sin mirar"
    assert "Python" in hecho.stdout + hecho.stderr
    assert not _hay_commits(repo, entorno), "el commit se creó aunque el gancho no pudo mirar"
