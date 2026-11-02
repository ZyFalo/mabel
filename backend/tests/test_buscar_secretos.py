"""La comprobación de secretos bloquea el CI y el gancho, así que tiene que acertar en las dos direcciones.

Qué protege. `scripts/buscar_secretos.py` busca claves y credenciales en lo que se
va a subir (`--preparado`, el índice) y en todo lo rastreado en HEAD (`--arbol`).
La revisión de secretos del 2026-10-17 encontró que el historial no tenía claves
de servicio reales, pero que nada impedía que entraran: ni el gancho ni el CI
miraban. Una comprobación así solo vale si cumple tres cosas, y cada bloque de
este archivo fija una:

- **Reconoce lo que hay que reconocer.** Un corpus de positivos sintéticos, uno
  por formato de proveedor: valores INVENTADOS con la forma de cada clave, sacados
  de un generador con semilla fija. Ningún valor es real ni sale del `.env` local,
  que no se lee. Los positivos se arman en tiempo de ejecución (`"AIza" + …`): si
  estuvieran escritos de corrido en este archivo, la comprobación los encontraría
  en el árbol y esta misma prueba la pondría en rojo.
- **Calla lo que no es un secreto.** Un corpus de negativos tomados del árbol
  (identificadores con la forma de una clave, marcadores, URL de las pruebas y del
  CI), y la prueba que lo cierra: `--arbol` sobre el repositorio da 0 hallazgos.
  Esa última es la que vigila que nadie meta un secreto.
- **No cuenta lo que encontró.** La salida dice archivo, línea y tipo, y del valor
  solo su longitud y, como mucho, los 4 primeros caracteres. Ni el valor ni la
  línea: el aviso queda en la terminal y en el registro del CI, y no puede ser un
  segundo sitio donde esté el secreto.

Los modos, sobre un repositorio mínimo en un directorio temporal: `--preparado`
lee el índice y no el disco; `--arbol` lee HEAD y no lo que está sin subir; los
binarios se saltan; una comprobación que no se pudo hacer sale con 2.

Cambio `proteccion-de-secretos` (`openspec/changes/archive/2026-11-02-proteccion-de-secretos/`).
"""

from __future__ import annotations

import importlib.util
import os
import random
import re
import shutil
import string
import subprocess
import sys
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[2]
ESCANER = RAIZ / "scripts" / "buscar_secretos.py"

pytestmark = pytest.mark.skipif(not ESCANER.exists(), reason="sin scripts/: no es un checkout del repositorio")

requiere_git = pytest.mark.skipif(shutil.which("git") is None, reason="sin git en el PATH")


@pytest.fixture(scope="module")
def escaner():
    especificacion = importlib.util.spec_from_file_location("buscar_secretos_bajo_prueba", ESCANER)
    modulo = importlib.util.module_from_spec(especificacion)
    sys.modules["buscar_secretos_bajo_prueba"] = modulo
    especificacion.loader.exec_module(modulo)
    yield modulo
    sys.modules.pop("buscar_secretos_bajo_prueba", None)


# --- Valores inventados ----------------------------------------------------------

ALFANUMERICO = string.ascii_letters + string.digits
CON_GUIONES = ALFANUMERICO + "_-"


def _inventar(etiqueta: str, largo: int, alfabeto: str = ALFANUMERICO, *, mezclado: bool = True) -> str:
    """`largo` caracteres de un generador con semilla fija (la etiqueta): siempre el mismo valor.

    Con `mezclado`, empieza por una mayúscula, una minúscula y un dígito: así una
    clave inventada cumple lo que una aleatoria casi siempre cumple (ver
    `_mezclado` en el escáner) sin depender de la suerte.
    """
    azar = random.Random(f"proteccion-de-secretos/{etiqueta}")
    caracteres = [azar.choice(alfabeto) for _ in range(largo)]
    if mezclado:
        caracteres[:3] = ["Q", "z", "7"]
    return "".join(caracteres)


def _hexadecimal(etiqueta: str, largo: int) -> str:
    azar = random.Random(f"proteccion-de-secretos/{etiqueta}")
    return "".join(azar.choice("0123456789abcdef") for _ in range(largo))


# Id del formato → los valores inventados con su forma. Cada uno es el valor que el
# escáner tiene que encontrar (la contraseña de una URL, el hexadecimal de una
# asignación). Los valores se arman por partes: ninguno aparece escrito entero.
POSITIVOS: dict[str, list[str]] = {
    "google": ["AIza" + _inventar("google", 35, CON_GUIONES)],
    "anthropic": ["sk-ant-" + _inventar("anthropic", 48, CON_GUIONES)],
    "openai": [
        "sk-" + _inventar("openai", 48),
        "sk-proj-" + _inventar("openai-proyecto", 60, CON_GUIONES),
    ],
    "resend": [
        "re_" + _inventar("resend", 8) + "_" + _inventar("resend-2", 24),
        "re_" + _inventar("resend-largo", 32),
    ],
    "modal": ["ak-" + _inventar("modal-id", 22), "as-" + _inventar("modal-secreto", 22)],
    "github": ["ghp_" + _inventar("github", 36), "github_pat_" + _inventar("github-fino", 40, ALFANUMERICO + "_")],
    "huggingface": ["hf_" + _inventar("hf", 34)],
    "aws": ["AKIA" + _inventar("aws", 16, string.ascii_uppercase + string.digits, mezclado=False)],
    "slack": ["xoxb-" + _inventar("slack", 24, string.digits + "-", mezclado=False)],
    "stripe": ["sk_live_" + _inventar("stripe", 24), "rk_live_" + _inventar("stripe-restringida", 24)],
    "sendgrid": ["SG." + _inventar("sendgrid-1", 22, CON_GUIONES) + "." + _inventar("sendgrid-2", 43, CON_GUIONES)],
    "figma": ["figd_" + _inventar("figma", 40, CON_GUIONES)],
    "notion": ["ntn_" + _inventar("notion", 40)],
    "jwt": [
        "eyJ" + _inventar("jwt-1", 20) + ".eyJ" + _inventar("jwt-2", 30) + "." + _inventar("jwt-3", 43, CON_GUIONES)
    ],
    # La cabecera de una clave privada no es secreta, pero siempre va seguida de una.
    "clave-privada": ["-----BEGIN " + "RSA " + "PRIVATE KEY-----", "-----BEGIN " + "PRIVATE KEY-----"],
    "url-con-clave": [_inventar("url", 14)],
    "hexadecimal": [_hexadecimal("hexadecimal-64", 64), _hexadecimal("hexadecimal-32", 32)],
}


def _linea_con(formato: str, valor: str, contexto: int) -> str:
    """La línea donde el valor aparece, en tres contextos: variable, código y prosa."""
    if formato == "url-con-clave":
        url = f"postgresql+asyncpg://mabel:{valor}@db.ejemplo.test:5432/mabel_ia"
        return [f"DATABASE_URL={url}", f'    URL = "{url}"', f"- Conéctate con {url} (solo a mano)"][contexto]
    if formato == "hexadecimal":
        asignacion = f"JWT_SECRET={valor}"
        return [asignacion, f'    "{asignacion}",', f"- Pon {asignacion} en Railway"][contexto]
    return [f"GEMINI_API_KEY={valor}", f'    "token": "{valor}",', f"- Pega {valor} en el chat"][contexto]


def _casos_positivos() -> list:
    return [
        pytest.param(f, v, c, id=f"{f}-{i}-{c}")
        for f, valores in POSITIVOS.items()
        for i, v in enumerate(valores)
        for c in range(3)
    ]


def _tipos_de(escaner, linea: str) -> set[str]:
    return {formato.id for formato, _ in escaner.buscar_en_linea(linea)}


def test_todo_formato_tiene_su_positivo(escaner):
    """Un formato nuevo sin su positivo quedaría sin probar: la mutación que lo quite no caería."""
    declarados = {formato.id for formato in escaner.FORMATOS}

    assert declarados == set(POSITIVOS), (
        f"formatos sin positivo: {sorted(declarados - set(POSITIVOS))}; "
        f"positivos sin formato: {sorted(set(POSITIVOS) - declarados)}"
    )


@pytest.mark.parametrize(("formato", "valor", "contexto"), _casos_positivos())
def test_cada_formato_se_detecta(escaner, formato, valor, contexto):
    """Cada formato de proveedor se reconoce en una variable, en código y en prosa."""
    linea = _linea_con(formato, valor, contexto)

    assert formato in _tipos_de(escaner, linea), (
        f"el formato «{formato}» no se detecta con un valor inventado de su forma (línea {contexto}, "
        f"{len(valor)} caracteres): un secreto así entraría al repositorio sin que nada avise"
    )


# --- Lo que no es un secreto -----------------------------------------------------

# Líneas tomadas del árbol (o con la forma exacta de las del árbol): identificadores
# que empiezan como una clave, marcadores y las URL de las pruebas y del CI. Si
# alguna se reconociera como un secreto, el CI bloquearía código legítimo.
NEGATIVOS_DEL_ARBOL = [
    # `backend/tests/test_correo_de_recuperacion.py`: empieza por `re_` y es una clave de prueba.
    'kwargs.setdefault("api_key", "re_clave_de_prueba")',
    'assert h.resend.ultimo["headers"]["authorization"] == "Bearer re_clave_de_prueba"',
    # Identificadores y nombres largos con la forma `sk-…`, `ak-…`, `as-…`, `hf_…`, `re_…`.
    "re_compilar_el_patron_de_las_lineas_de_ayuda_para_el_chat = re.compile(r'x')",
    "risk-assessment-for-the-student-conversation-after-the-first-greeting-v2",
    "task-queue-worker-2026-10-18-with-a-very-long-descriptive-name-0001",
    "ask-the-assistant-about-anything-you-want-to-know-today-version-3",
    "las-dos-ak-y-as-solo-son-letras-sin-nada-mas-que-ver-con-una-clave",
    "hf_hub_download_de_un_modelo_con_nombre_muy_largo_para_el_cache_local",
    # Variables de `.env.example`, del CI y de las pruebas con sus marcadores.
    "JWT_SECRET=change-me-to-a-random-secret",
    "LLM_API_KEY=<clave-del-servidor-del-modelo>",
    "GEMINI_API_KEY=",
    "EXPORT_PSEUDONYM_KEY=",
    "JWT_SECRET: solo-para-ci-no-es-un-secreto-real",
    '"LLM_API_KEY": "clave-falsa-de-medicion",',
    'SECRETO_DE_PRUEBA = "secreto-solo-para-tests-no-el-de-produccion"',
    "ADMIN_EMAIL=admin@umb.edu.co ADMIN_PASSWORD='<contraseña-fuerte>' \\",
    # URL de las pruebas, del CI, de la compose y de la documentación.
    "DATABASE_URL: postgresql+asyncpg://ci@localhost:5432/ci",
    "DATABASE_URL: postgresql+asyncpg://postgres:solo-para-ci-no-es-un-secreto-real@localhost:5432/mabel_ci_prueba",
    "DATABASE_URL=postgresql+asyncpg://x:x@localhost:5432/x JWT_SECRET=x \\",
    'URL_INALCANZABLE = "postgresql+asyncpg://nadie:nada@127.0.0.1:1/nada"',
    '"postgresql+asyncpg://mabel:clave@localhost:5432/mabel_ia",',
    "DATABASE_URL=postgresql+asyncpg://mabel:mabel_dev@localhost:5433/mabel_ia",
    "# sqlalchemy.url = driver://user:pass@localhost/dbname",
    "DATABASE_URL=postgresql+asyncpg://user:password@localhost:5432/mabel_ia",
    "export DATABASE_URL=postgresql+asyncpg://USUARIO:CLAVE@localhost:5432/mabel_ci_prueba",
    "la URL es postgresql+asyncpg://<usuario>:<contraseña>@localhost:5432/mabel_ia",
    'url = f"postgresql+asyncpg://{usuario}:{clave}@{host}/{base}"',
    "DATABASE_URL=postgresql://${PGUSER}:${PGPASSWORD}@${PGHOST}/${PGDATABASE}",
    # Sin contraseña, sin esquema o con un puerto: no son `usuario:clave@`.
    "postgresql+asyncpg://postgres@db.railway.internal:5432/railway",
    "git@github.com:ZyFalo/mabel.git",
    "http://localhost:5173/@vite/client",
    # El ejemplo del runbook (§3.3): un hexadecimal que no se asigna a un SECRET ni a una KEY.
    "# 9f3e7b2c4d5a6e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f",
    "openssl rand -hex 32",
    # Las claves de una API que no se llaman SECRET ni KEY, aunque sean hexadecimales largos.
    "commit_sha = '4d124e2a3b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e'",
    "token_hash = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'",
    # Nombres con KEY o SECRET asignados a algo que no es un hexadecimal largo.
    'secret = os.environ["JWT_SECRET"]',
    "PUBLIC_KEY_ID = 'abc123'",
    "# Vacía = usa JWT_SECRET de respaldo. En producción conviene un valor propio",
]


@pytest.mark.parametrize("linea", NEGATIVOS_DEL_ARBOL)
def test_los_negativos_del_arbol_no_se_detectan(escaner, linea):
    assert not _tipos_de(escaner, linea), (
        f"se detectó un secreto donde no lo hay: {_tipos_de(escaner, linea)} en {linea!r}"
    )


def test_un_identificador_no_se_confunde_con_una_clave_de_resend(escaner):
    """`re_` y palabras con guiones bajos no es una clave: una clave mezcla mayúsculas, minúsculas y dígitos."""
    assert "resend" not in _tipos_de(escaner, "re_construir_la_lista_de_lineas_de_ayuda_del_panel")
    assert "resend" not in _tipos_de(escaner, "re_construir_la_lista_de_lineas_de_ayuda_del_panel_2")
    assert "resend" in _tipos_de(escaner, "RESEND_API_KEY=" + POSITIVOS["resend"][0])


def test_un_hexadecimal_solo_cuenta_si_se_asigna_a_un_secret_o_a_una_key(escaner):
    hexadecimal = _hexadecimal("regla-hexadecimal", 64)
    detectado = lambda linea: "hexadecimal" in _tipos_de(escaner, linea)  # noqa: E731

    assert detectado(f"JWT_SECRET={hexadecimal}")
    assert detectado(f'"export_pseudonym_key": "{hexadecimal}"')
    assert detectado(f"clave.secret: {hexadecimal}")
    assert detectado(f'JWT_SECRET: str = "{hexadecimal}"'), (
        "una asignación con anotación de tipo también es una asignación"
    )
    assert detectado(f"api_key: {'abcdef' + hexadecimal[6:]}"), (
        "un valor de YAML que empieza por letra no se toma por anotación"
    )
    assert not detectado(f"hash = {hexadecimal}"), "un hexadecimal suelto es un hash, no un secreto"
    assert not detectado(f"# {hexadecimal}")
    assert not detectado(f"JWT_SECRET={hexadecimal[:31]}"), "31 caracteres: por debajo del mínimo"
    assert detectado(f"JWT_SECRET={hexadecimal[:32]}")
    assert not detectado(f"JWT_SECRET={hexadecimal + hexadecimal + 'ab'}"), "130 caracteres: por encima del máximo"
    assert not detectado(f"JWT_SECRET={hexadecimal}xyz"), "pegado a letras que no son hexadecimales: otra cosa"


def test_una_url_solo_cuenta_si_la_clave_no_es_un_marcador(escaner):
    detectado = lambda clave: "url-con-clave" in _tipos_de(escaner, f"postgresql://usuario:{clave}@db.ejemplo.test/x")  # noqa: E731

    assert detectado(_inventar("clave-de-url", 14)), "una contraseña inventada es un hallazgo"
    assert detectado("1234"), "una contraseña corta tampoco pasa por serlo"
    assert not detectado("<contraseña>")
    assert not detectado("${DB_PASSWORD}")
    assert not detectado("$DB_PASSWORD")
    assert not detectado("{clave}")
    assert not detectado("%s")
    assert "url-con-clave" not in _tipos_de(escaner, "postgresql://usuario@db.ejemplo.test/x")
    assert "url-con-clave" not in _tipos_de(escaner, "usuario:contraseña@host sin esquema")


# --- La lista de permitidos ------------------------------------------------------


def test_la_lista_de_permitidos_esta_explicada_y_sin_comodines(escaner):
    """Cada entrada dice por qué; ninguna es un comodín ni un prefijo tan corto que deje pasar casi todo."""
    for nombre, entradas, minimo in (
        ("VALORES_PERMITIDOS", escaner.VALORES_PERMITIDOS, 1),
        ("PREFIJOS_PERMITIDOS", escaner.PREFIJOS_PERMITIDOS, 5),
    ):
        assert entradas, f"{nombre} está vacía: la prueba no ve nada que comprobar"
        for valor, porque in entradas.items():
            assert len(porque.strip()) >= 20, f"{nombre}[{valor!r}] no tiene un porqué: di por qué se deja pasar"
            assert len(valor) >= minimo, f"{nombre}[{valor!r}] es demasiado corto: casaría con casi todo"
            assert not set(valor) & set("*?[]\\^$|()"), f"{nombre}[{valor!r}] lleva un comodín, y la lista es exacta"
            assert valor == valor.lower(), f"{nombre}[{valor!r}] va en minúsculas: se compara sin distinguirlas"


PERMITIDOS_DEL_PO = [
    *("x", "pass", "password", "clave", "contraseña", "nada", "mabel_dev", "solo-para-ci-no-es-un-secreto-real"),
    *("not-used", "not_used", "clave-falsa", "sin-clave", "change-me-to-a-random-secret", "your-api-key"),
    *("CLAVE", "Password"),  # sin distinguir mayúsculas
]


@pytest.mark.parametrize("valor", PERMITIDOS_DEL_PO)
def test_lo_permitido_pasa_en_una_url(escaner, valor):
    assert "url-con-clave" not in _tipos_de(escaner, f"postgresql://usuario:{valor}@db.ejemplo.test/x")


@pytest.mark.parametrize(
    "valor",
    ["xx", "passw0rd", "claves", "mabel_dev2", "mabel", "nadaz", "not-usedx", "chang-me", "your", "yours-truly"],
)
def test_lo_que_se_parece_a_lo_permitido_no_pasa(escaner, valor):
    """La comparación es exacta (o por prefijo declarado): parecerse no basta."""
    assert "url-con-clave" in _tipos_de(escaner, f"postgresql://usuario:{valor}@db.ejemplo.test/x"), (
        f"«{valor}» pasa por la lista de permitidos sin estar en ella: la lista dejó de ser exacta"
    )


def test_la_lista_de_permitidos_solo_se_consulta_en_las_urls_y_los_hexadecimales(escaner):
    """Una clave de proveedor no tiene marcador posible: la lista no se le aplica nunca."""
    consultan = {formato.id for formato in escaner.FORMATOS if formato.admite_marcadores}

    assert consultan == {"url-con-clave", "hexadecimal"}, (
        f"consultan la lista de permitidos {sorted(consultan)}: una clave de proveedor no puede ser un marcador"
    )
    clave_de_google = POSITIVOS["google"][0]
    assert "google" in _tipos_de(escaner, f"postgresql://x:x@localhost/x {clave_de_google}")


# --- Lo que imprime --------------------------------------------------------------


def test_enmascarar_no_muestra_mas_de_la_quinta_parte(escaner):
    assert escaner.enmascarar("AIza" + "x" * 35) == "AIza… 39 car."
    assert escaner.enmascarar("1234") == "… 4 car."
    assert escaner.enmascarar("abcdefghij") == "ab… 10 car."
    assert escaner.enmascarar("") == "… 0 car."
    for largo in range(0, 60):
        visibles = escaner.enmascarar("a" * largo).split("…")[0]
        assert len(visibles) <= 4
        assert len(visibles) * 5 <= largo


def test_un_hallazgo_no_contiene_el_valor(escaner):
    for formato, valores in POSITIVOS.items():
        for valor in valores:
            hallazgos = escaner.buscar_en_texto("a/b.txt", f"hola\n{_linea_con(formato, valor, 0)}\n")

            assert [h.linea for h in hallazgos] == [2], (formato, hallazgos)
            texto = str(hallazgos[0])
            assert not _tiene_trozo_de(texto, valor), f"el hallazgo de «{formato}» imprime el valor: {texto}"


def _tiene_trozo_de(salida: str, valor: str, largo: int = 5) -> bool:
    """Si `salida` repite `largo` caracteres seguidos de `valor` (con los 4 primeros enmascarados, no)."""
    return any(valor[i : i + largo] in salida for i in range(len(valor) - largo + 1))


# --- El repositorio entero -------------------------------------------------------


def _entorno() -> dict[str, str]:
    """El entorno sin las variables de git: la prueba puede correr dentro de un gancho."""
    entorno = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    entorno.update(GIT_CONFIG_NOSYSTEM="1", GIT_TERMINAL_PROMPT="0")
    return entorno


def _git(cwd: Path, *argumentos: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [
            "git",
            "-c",
            "user.name=prueba",
            "-c",
            "user.email=prueba@ejemplo.test",
            "-c",
            "commit.gpgsign=false",
            *argumentos,
        ],
        cwd=cwd,
        env=_entorno(),
        capture_output=True,
        text=True,
        check=True,
    )


def _ejecutar(cwd: Path, *argumentos: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-I", str(ESCANER), *argumentos], cwd=cwd, env=_entorno(), capture_output=True, text=True
    )


@requiere_git
def test_el_arbol_del_repositorio_no_tiene_secretos():
    """Esta es la prueba que vigila que nadie meta un secreto: HEAD del repositorio, sin hallazgos.

    Es la misma comprobación que corre el CI (`--arbol`). Mira HEAD y no el disco:
    lo que está sin confirmar lo revisa el gancho (`--preparado`).
    """
    if not (RAIZ / ".git").exists():
        pytest.skip("no es un checkout con historia")
    if subprocess.run(
        ["git", "rev-parse", "--verify", "-q", "HEAD"], cwd=RAIZ, env=_entorno(), capture_output=True
    ).returncode:
        pytest.skip("el repositorio no tiene commits")

    resultado = _ejecutar(RAIZ, "--arbol")

    assert resultado.returncode == 0, (
        "hay secretos (o algo que lo parece) en el árbol; el aviso no imprime el valor:\n"
        + resultado.stdout
        + resultado.stderr
    )
    assert "sin hallazgos" in resultado.stdout


@pytest.fixture
def repo(tmp_path):
    _git(tmp_path, "init", "-q")
    return tmp_path


def _escribir(repo: Path, archivos: dict[str, str | bytes]) -> None:
    for ruta, contenido in archivos.items():
        destino = repo / ruta
        destino.parent.mkdir(parents=True, exist_ok=True)
        if isinstance(contenido, bytes):
            destino.write_bytes(contenido)
        else:
            destino.write_text(contenido, encoding="utf-8")


def _preparar(repo: Path, archivos: dict[str, str | bytes]) -> None:
    _escribir(repo, archivos)
    _git(repo, "add", "--", *archivos)


def _confirmar(repo: Path, archivos: dict[str, str | bytes]) -> None:
    _preparar(repo, archivos)
    _git(repo, "commit", "-q", "-m", "prueba", "--no-verify")


CLAVE = POSITIVOS["google"][0]
CON_CLAVE = f"uno\ndos\nGEMINI_API_KEY={CLAVE}\ncuatro\n"
SIN_CLAVE = "uno\ndos\nGEMINI_API_KEY=<tu-clave>\ncuatro\n"


@requiere_git
def test_preparado_detecta_y_dice_donde(repo):
    _preparar(repo, {"src/config.py": CON_CLAVE, "src/limpio.py": SIN_CLAVE})

    resultado = _ejecutar(repo, "--preparado")

    assert resultado.returncode == 1
    assert "src/config.py:3: clave de API de Google" in resultado.stdout
    assert "limpio.py" not in resultado.stdout


@requiere_git
def test_preparado_limpio_sale_con_0(repo):
    _preparar(repo, {"src/limpio.py": SIN_CLAVE})

    resultado = _ejecutar(repo, "--preparado")

    assert resultado.returncode == 0, resultado.stdout + resultado.stderr
    assert "sin hallazgos" in resultado.stdout


@requiere_git
def test_preparado_sin_nada_preparado_sale_con_0(repo):
    _escribir(repo, {"src/config.py": CON_CLAVE})  # en el disco, sin `git add`

    assert _ejecutar(repo, "--preparado").returncode == 0


@requiere_git
def test_preparado_lee_el_indice_y_no_el_disco(repo):
    """Lo que `git commit` guardaría es la versión del índice, y puede no ser la del disco."""
    _preparar(repo, {"a.txt": SIN_CLAVE, "b.txt": CON_CLAVE})
    _escribir(repo, {"a.txt": CON_CLAVE, "b.txt": SIN_CLAVE})  # el disco dice lo contrario del índice

    resultado = _ejecutar(repo, "--preparado")

    assert resultado.returncode == 1
    assert "b.txt:3:" in resultado.stdout, "no vio el secreto que está en el índice"
    assert "a.txt" not in resultado.stdout, "miró el disco: avisó de un secreto que no se va a subir"


@requiere_git
def test_preparado_no_mira_lo_que_no_se_prepara_ni_lo_borrado(repo):
    _confirmar(repo, {"viejo.txt": CON_CLAVE})  # un secreto que ya estaba en HEAD
    _preparar(repo, {"nuevo.txt": SIN_CLAVE})
    _git(repo, "rm", "-q", "--", "viejo.txt")  # y que ahora se borra

    assert _ejecutar(repo, "--preparado").returncode == 0


@requiere_git
def test_arbol_mira_todo_lo_rastreado_en_head(repo):
    _confirmar(repo, {"src/a.py": SIN_CLAVE, "docs/b.md": CON_CLAVE, "docs/c/d.md": SIN_CLAVE})

    resultado = _ejecutar(repo, "--arbol")

    assert resultado.returncode == 1
    assert "docs/b.md:3: clave de API de Google" in resultado.stdout
    assert "1 hallazgo(s) en 1 archivo(s)" in resultado.stdout


@requiere_git
def test_arbol_no_depende_de_los_atributos_de_exportacion(repo):
    """`git archive` respeta `export-ignore`: bastaba esa marca para dar verde sin haber mirado el archivo."""
    _confirmar(repo, {".gitattributes": "b.txt export-ignore\n", "b.txt": CON_CLAVE})

    resultado = _ejecutar(repo, "--arbol")

    assert resultado.returncode == 1, resultado.stdout
    assert "b.txt:3:" in resultado.stdout


@requiere_git
def test_arbol_no_lee_los_enlaces_simbolicos_como_archivos(repo):
    _confirmar(repo, {"a.txt": SIN_CLAVE})
    (repo / "enlace").symlink_to("a.txt")
    _git(repo, "add", "enlace")
    _git(repo, "commit", "-q", "--no-verify", "-m", "enlace")

    resultado = _ejecutar(repo, "--arbol")

    assert resultado.returncode == 0, resultado.stdout + resultado.stderr
    assert "1 archivos revisados" in resultado.stdout


@requiere_git
def test_preparado_lee_tambien_un_cambio_de_tipo(repo):
    """Sustituir un enlace simbólico por un archivo es un cambio de tipo (T): también puede traer un secreto."""
    (repo / "config.txt").symlink_to("otro.txt")
    _git(repo, "add", "config.txt")
    _git(repo, "commit", "-q", "--no-verify", "-m", "enlace")
    (repo / "config.txt").unlink()
    _preparar(repo, {"config.txt": CON_CLAVE})

    resultado = _ejecutar(repo, "--preparado")

    assert resultado.returncode == 1, resultado.stdout
    assert "config.txt:3:" in resultado.stdout


@requiere_git
def test_arbol_mira_head_y_no_lo_que_no_esta_en_head(repo):
    _confirmar(repo, {"src/a.py": SIN_CLAVE})
    _preparar(repo, {"preparado.txt": CON_CLAVE})  # en el índice, sin confirmar
    _escribir(repo, {"suelto.txt": CON_CLAVE})  # ni rastreado

    assert _ejecutar(repo, "--arbol").returncode == 0
    assert _ejecutar(repo, "--preparado").returncode == 1


@requiere_git
def test_arbol_salta_los_binarios_pero_no_el_texto(repo):
    relleno = f"GEMINI_API_KEY={CLAVE}".encode()
    _confirmar(
        repo,
        {
            "logo.png": b"\x89PNG\r\n\x1a\n" + relleno,  # por extensión
            "datos.dat": b"\x00\x01\x02" + relleno,  # por el byte nulo
        },
    )
    assert _ejecutar(repo, "--arbol").returncode == 0

    _confirmar(repo, {"texto.txt": relleno.decode()})
    resultado = _ejecutar(repo, "--arbol")

    assert resultado.returncode == 1
    assert "texto.txt:1:" in resultado.stdout
    assert "logo.png" not in resultado.stdout
    assert "datos.dat" not in resultado.stdout


@requiere_git
def test_las_lineas_se_cuentan_como_las_cuenta_un_editor(repo):
    """Solo `\\n` cuenta: ni `\\r`, ni el avance de página, ni el separador de línea de Unicode."""
    texto = "uno\r\ndos\x0c\ntres tres y medio\nGEMINI_API_KEY=" + CLAVE + "\n"
    _preparar(repo, {"mezcla.txt": texto})

    resultado = _ejecutar(repo, "--preparado")

    assert "mezcla.txt:4:" in resultado.stdout


@requiere_git
def test_un_nombre_con_tilde_y_espacios_se_lee(repo):
    _preparar(repo, {"notas de reunión/clave ñandú.txt": CON_CLAVE})

    resultado = _ejecutar(repo, "--preparado")

    assert resultado.returncode == 1
    assert "notas de reunión/clave ñandú.txt:3:" in resultado.stdout


@requiere_git
def test_la_salida_no_imprime_el_valor_ni_la_linea(repo):
    """Archivo, línea y tipo: del valor, su longitud y, como mucho, los 4 primeros caracteres."""
    contexto = "CONTEXTO-QUE-NO-DEBE-SALIR"
    archivos, esperados = {}, []
    muestras = [(formato, valor) for formato, valores in POSITIVOS.items() for valor in valores]
    for numero, (formato, valor) in enumerate(muestras):
        # El nombre no dice el formato: un trozo del nombre no puede pasar por un trozo del valor.
        nombre = f"muestra-{numero}.txt"
        archivos[nombre] = f"{contexto}\n{_linea_con(formato, valor, 1)} {contexto}\n"
        esperados.append((nombre, valor))
    _confirmar(repo, archivos)
    en_el_arbol = _ejecutar(repo, "--arbol")
    _preparar(repo, {nombre: texto + "\n" for nombre, texto in archivos.items()})
    en_lo_preparado = _ejecutar(repo, "--preparado")

    for modo, resultado in (("--arbol", en_el_arbol), ("--preparado", en_lo_preparado)):
        assert resultado.returncode == 1, f"{modo}: {resultado.stdout}{resultado.stderr}"
        salida = resultado.stdout + resultado.stderr
        for nombre, valor in esperados:
            assert f"{nombre}:2:" in salida, f"{nombre}: no apareció en la salida de {modo}"
            assert not _tiene_trozo_de(salida, valor), f"la salida de {modo} repite el valor de {nombre}"
        assert contexto not in salida, f"la salida de {modo} imprime la línea donde estaba el valor"


@requiere_git
def test_sin_un_modo_no_hace_nada_y_falla(repo):
    resultado = _ejecutar(repo)

    assert resultado.returncode == 2
    assert "--preparado" in resultado.stderr and "--arbol" in resultado.stderr


@requiere_git
def test_los_dos_modos_a_la_vez_son_un_error(repo):
    assert _ejecutar(repo, "--preparado", "--arbol").returncode == 2


@requiere_git
@pytest.mark.parametrize("modo", ["--preparado", "--arbol"])
def test_fuera_de_un_repositorio_sale_con_2(tmp_path, modo):
    """No poder comprobar no es haber comprobado: sale con 2, y lo dice."""
    entorno = {**_entorno(), "GIT_CEILING_DIRECTORIES": str(tmp_path.parent)}
    resultado = subprocess.run(
        [sys.executable, "-I", str(ESCANER), modo], cwd=tmp_path, env=entorno, capture_output=True, text=True
    )

    assert resultado.returncode == 2
    assert "no se pudo comprobar" in resultado.stderr


@requiere_git
def test_el_arbol_de_un_repositorio_sin_commits_sale_con_2(repo):
    resultado = _ejecutar(repo, "--arbol")

    assert resultado.returncode == 2
    assert "no se pudo comprobar" in resultado.stderr


def test_el_modulo_no_importa_nada_de_fuera_de_la_biblioteca_estandar():
    """Corre en el CI y en el gancho sin instalar nada: solo la biblioteca estándar."""
    importados = set(re.findall(r"^(?:import|from) ([a-z_]+)", ESCANER.read_text(encoding="utf-8"), re.M))

    assert importados <= sys.stdlib_module_names | {"__future__"}, (
        f"importa de fuera de la biblioteca estándar: {importados}"
    )
