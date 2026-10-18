"""El verificador de la documentación bloquea el CI, así que no puede dar falsos positivos.

Qué protege. `scripts/verify_docs.py` comprueba que lo que `docs/` y `CLAUDE.md`
citan entre comillas invertidas exista: rutas, hashes de git y secciones. Hasta
el 2026-10-17 era `continue-on-error` en el CI, porque de sus 48 violaciones 45
eran falsas: rutas relativas que existen (`admin/metrics_router.py`),
identificadores de revisión de Alembic tomados por commits y citas deliberadas
de archivos retirados. Un verificador que se equivoca así enseña a ignorarlo, y
uno que se ignora no protege nada. Estas pruebas fijan los mecanismos que lo
hacen digno de bloquear (cambio `ci-completo`, decisión 13 de su diseño):

- una ruta relativa se resuelve por sufijo sobre los archivos del repositorio;
- un identificador de revisión de Alembic no es un commit;
- una cita deliberada se declara con su motivo en
  `scripts/verify_docs_excepciones.txt`, y la declaración caduca sola cuando el
  archivo reaparece o el documento deja de citarlo;
- sin PyYAML sale con 2, un error del entorno, y no con quince violaciones.

Cada prueba monta un repositorio mínimo en un directorio temporal, con su
`git init`, y apunta el verificador a él: no depende del estado de `docs/`.
"""

from __future__ import annotations

import importlib.util
import subprocess
import sys
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[2]
VERIFICADOR = RAIZ / "scripts" / "verify_docs.py"

pytestmark = pytest.mark.skipif(not VERIFICADOR.exists(), reason="sin scripts/: no es un checkout del repositorio")


@pytest.fixture(scope="module")
def verificador():
    especificacion = importlib.util.spec_from_file_location("verify_docs_bajo_prueba", VERIFICADOR)
    modulo = importlib.util.module_from_spec(especificacion)
    sys.modules["verify_docs_bajo_prueba"] = modulo
    especificacion.loader.exec_module(modulo)
    yield modulo
    sys.modules.pop("verify_docs_bajo_prueba", None)


def montar(
    raiz: Path,
    docs: dict[str, str],
    *,
    archivos: dict[str, str] | None = None,
    revisiones: tuple[str, ...] = (),
    excepciones: str | None = None,
) -> Path:
    """Un repositorio mínimo: documentos, archivos, revisiones de Alembic y excepciones."""
    contenido = dict(docs)
    contenido.update(archivos or {})
    for revision in revisiones:
        contenido[f"backend/alembic/versions/{revision}_una_migracion.py"] = f'revision = "{revision}"\n'
    if excepciones is not None:
        contenido["scripts/verify_docs_excepciones.txt"] = excepciones
    for ruta, texto in contenido.items():
        destino = raiz / ruta
        destino.parent.mkdir(parents=True, exist_ok=True)
        destino.write_text(texto, encoding="utf-8")
    subprocess.run(["git", "init", "-q"], cwd=raiz, check=True)
    return raiz


def verificar(verificador, monkeypatch, capsys, raiz: Path, *argumentos: str) -> tuple[int, str]:
    monkeypatch.setattr(verificador, "REPO_ROOT", raiz)
    monkeypatch.setattr(sys, "argv", ["verify_docs.py", *argumentos])
    codigo = verificador.main()
    salida = capsys.readouterr()
    return codigo, salida.out + salida.err


def test_una_ruta_muerta_es_una_violacion(verificador, monkeypatch, capsys, tmp_path):
    # El control: lo que el verificador existe para encontrar sigue encontrándolo.
    raiz = montar(tmp_path, {"docs/EJEMPLO.md": "Mira `backend/app/no_existe.py` para el detalle.\n"})

    codigo, salida = verificar(verificador, monkeypatch, capsys, raiz)

    assert codigo == 1, salida
    assert "dead-path" in salida and "backend/app/no_existe.py" in salida


def test_una_ruta_relativa_que_existe_no_es_violacion(verificador, monkeypatch, capsys, tmp_path):
    # `API_REFERENCE.md` cita `admin/metrics_router.py`: el archivo es
    # `backend/app/routers/admin/metrics_router.py`. Con una lista fija de
    # prefijos hubo 25 falsos positivos; el sufijo no depende de qué carpeta
    # contiene a quién.
    raiz = montar(
        tmp_path,
        {
            "docs/EJEMPLO.md": (
                "El router es `admin/metrics_router.py` y el servicio `services/admin/users_service.py`.\n"
            )
        },
        archivos={
            "backend/app/routers/admin/metrics_router.py": "",
            "backend/app/services/admin/users_service.py": "",
        },
    )

    codigo, salida = verificar(verificador, monkeypatch, capsys, raiz)

    assert codigo == 0, salida


def test_el_sufijo_se_alinea_con_los_directorios(verificador, monkeypatch, capsys, tmp_path):
    # `api/admin.ts` no existe, aunque `frontend/src/types/admin.ts` sí: el
    # sufijo es de directorios completos, no de cualquier trozo del nombre. Así
    # se encontró la ruta muerta de verdad de `API_REFERENCE.md`. Y `pes/admin.ts`
    # acaba igual que el nombre del archivo, letra por letra, sin ser un
    # directorio.
    raiz = montar(
        tmp_path,
        {"docs/EJEMPLO.md": "El contrato vive en `api/admin.ts` y no en `pes/admin.ts`.\n"},
        archivos={"frontend/src/types/admin.ts": ""},
    )

    codigo, salida = verificar(verificador, monkeypatch, capsys, raiz)

    assert codigo == 1, salida
    assert "`api/admin.ts` no existe" in salida
    assert "`pes/admin.ts` no existe" in salida


def test_una_cita_con_linea_se_comprueba_aunque_se_resuelva_por_sufijo(verificador, monkeypatch, capsys, tmp_path):
    archivos = {"backend/app/routers/admin/metrics_router.py": "uno\ndos\ntres\n"}
    raiz = montar(
        tmp_path,
        {"docs/EJEMPLO.md": "Dentro, `admin/metrics_router.py:3` y fuera, `admin/metrics_router.py:99`.\n"},
        archivos=archivos,
    )

    codigo, salida = verificar(verificador, monkeypatch, capsys, raiz)

    assert codigo == 1, salida
    assert "line-out-of-range" in salida and ":99" in salida
    assert ":3`" not in salida.replace(":99", ""), "la línea 3 existe y no es violación"


def test_un_sufijo_ambiguo_existe_pero_no_se_mide(verificador, monkeypatch, capsys, tmp_path):
    # Dos archivos acaban igual: la ruta no está muerta (apunta a algo), pero no
    # se puede saber contra cuál medir la línea citada.
    raiz = montar(
        tmp_path,
        {"docs/EJEMPLO.md": "Mira `admin/config_router.py:500`.\n"},
        archivos={
            "backend/app/routers/admin/config_router.py": "uno\n",
            "backend/otro/admin/config_router.py": "uno\n",
        },
    )

    codigo, salida = verificar(verificador, monkeypatch, capsys, raiz)

    assert codigo == 0, salida


def test_un_id_de_revision_de_alembic_no_es_un_commit(verificador, monkeypatch, capsys, tmp_path):
    # `08b6189ffc35` es la primera migración, no un commit. El patrón de commits
    # solo los dejaba pasar si les seguía `_`, y la documentación los cita sueltos.
    raiz = montar(
        tmp_path,
        {"docs/EJEMPLO.md": "La base parte de `08b6189ffc35` y sigue por `3c6f5125803d`.\n"},
        revisiones=("08b6189ffc35", "3c6f5125803d"),
    )

    codigo, salida = verificar(verificador, monkeypatch, capsys, raiz)

    assert codigo == 0, salida


def test_un_hash_que_no_es_commit_ni_revision_sigue_siendo_violacion(verificador, monkeypatch, capsys, tmp_path):
    raiz = montar(
        tmp_path,
        {"docs/EJEMPLO.md": "Se arregló en `deadbeef1234`.\n"},
        revisiones=("08b6189ffc35",),
    )

    codigo, salida = verificar(verificador, monkeypatch, capsys, raiz)

    assert codigo == 1, salida
    assert "dead-commit" in salida and "deadbeef1234" in salida


EXCEPCION = (
    "# documento | ruta citada | motivo\n"
    "docs/EJEMPLO.md | frontend/src/pages/admin/EmpathyRatings.tsx | Página retirada el 2026-09-13; la sección 7.\n"
)
CITA = "La página `frontend/src/pages/admin/EmpathyRatings.tsx` se retiró.\n"


def test_una_cita_declarada_no_es_violacion(verificador, monkeypatch, capsys, tmp_path):
    raiz = montar(tmp_path, {"docs/EJEMPLO.md": CITA}, excepciones=EXCEPCION)

    codigo, salida = verificar(verificador, monkeypatch, capsys, raiz)

    assert codigo == 0, salida


def test_una_excepcion_vale_solo_para_su_documento(verificador, monkeypatch, capsys, tmp_path):
    raiz = montar(tmp_path, {"docs/EJEMPLO.md": CITA, "docs/OTRO.md": CITA}, excepciones=EXCEPCION)

    codigo, salida = verificar(verificador, monkeypatch, capsys, raiz)

    assert codigo == 1, salida
    assert "docs/OTRO.md" in salida and "dead-path" in salida


@pytest.mark.parametrize(
    ("docs", "archivos", "motivo"),
    [
        pytest.param(
            {"docs/EJEMPLO.md": CITA},
            {"frontend/src/pages/admin/EmpathyRatings.tsx": ""},
            "el archivo existe",
            id="el-archivo-volvio",
        ),
        pytest.param({"docs/EJEMPLO.md": "Ya no se cita nada.\n"}, {}, "ya no la cita", id="la-cita-desaparecio"),
    ],
)
def test_una_excepcion_que_ya_no_aplica_es_violacion(
    verificador, monkeypatch, capsys, tmp_path, docs, archivos, motivo
):
    # La lista no puede crecer en silencio: una declaración que ya no hace falta
    # es un hallazgo más, y quien la quita deja el archivo como estaba.
    raiz = montar(tmp_path, docs, archivos=archivos, excepciones=EXCEPCION)

    codigo, salida = verificar(verificador, monkeypatch, capsys, raiz)

    assert codigo == 1, salida
    assert "excepcion-obsoleta" in salida and "EmpathyRatings.tsx" in salida
    assert motivo in salida


def test_una_excepcion_de_un_documento_inexistente_es_violacion(verificador, monkeypatch, capsys, tmp_path):
    raiz = montar(tmp_path, {"docs/OTRO.md": "Nada.\n"}, excepciones=EXCEPCION)

    codigo, salida = verificar(verificador, monkeypatch, capsys, raiz)

    assert codigo == 1, salida
    assert "excepcion-obsoleta" in salida and "docs/EJEMPLO.md" in salida


@pytest.mark.parametrize(
    "linea",
    [
        pytest.param("docs/EJEMPLO.md | frontend/src/pages/admin/EmpathyRatings.tsx\n", id="sin-motivo"),
        pytest.param("docs/EJEMPLO.md | frontend/src/pages/admin/EmpathyRatings.tsx |   \n", id="motivo-en-blanco"),
        pytest.param("una linea suelta\n", id="sin-separadores"),
    ],
)
def test_una_linea_de_excepciones_mal_formada_es_violacion(verificador, monkeypatch, capsys, tmp_path, linea):
    # Sin motivo no hay excepción: el motivo es lo que la revisión de código lee.
    raiz = montar(tmp_path, {"docs/EJEMPLO.md": CITA}, excepciones=linea)

    codigo, salida = verificar(verificador, monkeypatch, capsys, raiz)

    assert codigo == 1, salida
    assert "excepcion-mal-formada" in salida
    assert "dead-path" in salida, "la cita sigue sin estar declarada"


def test_sin_pyyaml_sale_con_2(verificador, monkeypatch, capsys, tmp_path):
    # El CI no instalaba PyYAML y cada uno de los quince agentes sumaba un
    # `yaml-skip`: 65 violaciones donde había 50. Un entorno al que le falta una
    # dependencia no es una violación de la documentación.
    raiz = montar(tmp_path, {"docs/EJEMPLO.md": "Mira `backend/app/no_existe.py`.\n"})
    monkeypatch.setitem(sys.modules, "yaml", None)

    for argumentos in ((), ("--report-only",)):
        codigo, salida = verificar(verificador, monkeypatch, capsys, raiz, *argumentos)

        assert codigo == 2, salida
        assert "PyYAML" in salida
        assert "dead-path" not in salida and "yaml-skip" not in salida


def test_fuera_de_un_repositorio_de_git_sale_con_2(verificador, monkeypatch, capsys, tmp_path):
    # Sin `git` no hay índice de archivos contra el que resolver: error del entorno.
    (tmp_path / "docs").mkdir()
    (tmp_path / "docs" / "EJEMPLO.md").write_text("Mira `backend/app/no_existe.py`.\n", encoding="utf-8")

    codigo, salida = verificar(verificador, monkeypatch, capsys, tmp_path)

    assert codigo == 2, salida
    assert "git" in salida
