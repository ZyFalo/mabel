"""Las cuatro exportaciones CSV del panel se arman en un solo sitio (`convenciones-y-herramientas`).

Qué protege. Métricas, bitácora, cola de crisis y reportes repetían las mismas dos cosas:

- la comprobación de la clave de seudónimos (`exigir_clave()`) con su explicación de por qué va
  antes de abrir el flujo, escrita cuatro veces, y
- el armado de la respuesta (`StreamingResponse`, `text/csv`, `Content-Disposition`) y la
  conversión de cada fila a texto (`io.StringIO` + `csv.writer`), copiada cuatro veces.

Ahora ambas viven en `app/routers/exportacion_csv.py`. Esta prueba fija sus bytes con casos que el
formato complica (comas, comillas, saltos de línea, tildes, `None`, números) y vigila que ningún
router vuelva a armar un CSV por su cuenta. Que la clave se exija ANTES de escribir la bitácora, y
que las cuatro rutas la exijan, lo siguen vigilando `test_exportaciones_sin_clave.py` (por HTTP) y la
red de respuestas de referencia (`tests/postgres/oro/`, que ve los bytes y las cabeceras de cada CSV).
"""

from __future__ import annotations

import ast
import importlib
from pathlib import Path

import pytest

from app.core.anonimizacion import ClaveDeAnonimizacionAusente
from app.core.config import settings

APP = Path(__file__).resolve().parents[1] / "app"
ROUTERS = APP / "routers"
EL_AYUDANTE = ROUTERS / "exportacion_csv.py"


def _ayudante():
    return importlib.import_module("app.routers.exportacion_csv")


async def _filas(*filas):
    for fila in filas:
        yield fila


async def _cuerpo(respuesta) -> list[str]:
    return [trozo async for trozo in respuesta.body_iterator]


class TestElFormato:
    """Los bytes de cada fila son los de `csv.writer` con el dialecto por defecto, uno por trozo."""

    @pytest.fixture(autouse=True)
    def con_clave(self, monkeypatch):
        monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "clave-de-prueba")

    async def test_cada_fila_sale_como_un_trozo(self):
        respuesta = _ayudante().ExportacionCsv.abrir("datos.csv").responder(_filas(["a", "b"], ["c", "d"]))

        assert await _cuerpo(respuesta) == ["a,b\r\n", "c,d\r\n"]

    async def test_comas_comillas_saltos_tildes_vacios_y_numeros(self):
        fila = ["a,b", 'dice "hola"', "dos\nlíneas", "tilde ñ é", None, 3, 2.5, True, ""]

        respuesta = _ayudante().ExportacionCsv.abrir("datos.csv").responder(_filas(fila))

        assert await _cuerpo(respuesta) == ['"a,b","dice ""hola""","dos\nlíneas",tilde ñ é,,3,2.5,True,\r\n']

    async def test_sin_filas_no_hay_cuerpo(self):
        respuesta = _ayudante().ExportacionCsv.abrir("datos.csv").responder(_filas())

        assert await _cuerpo(respuesta) == []

    async def test_la_cabecera_es_una_fila_mas(self):
        respuesta = _ayudante().ExportacionCsv.abrir("datos.csv").responder(_filas(["id", "ip"], ["1", "127.0.0.1"]))

        assert await _cuerpo(respuesta) == ["id,ip\r\n", "1,127.0.0.1\r\n"]


class TestLaRespuesta:
    @pytest.fixture(autouse=True)
    def con_clave(self, monkeypatch):
        monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "clave-de-prueba")

    def test_tipo_y_nombre_del_archivo(self):
        respuesta = _ayudante().ExportacionCsv.abrir("metrics_usage.csv").responder(_filas())

        assert respuesta.media_type == "text/csv"
        assert respuesta.headers["content-type"] == "text/csv; charset=utf-8"
        assert respuesta.headers["content-disposition"] == 'attachment; filename="metrics_usage.csv"'
        # Solo esas dos: la longitud no se conoce de antemano, es un flujo.
        assert sorted(respuesta.headers) == ["content-disposition", "content-type"]

    def test_es_un_flujo(self):
        from fastapi.responses import StreamingResponse

        respuesta = _ayudante().ExportacionCsv.abrir("datos.csv").responder(_filas())

        assert isinstance(respuesta, StreamingResponse)


class TestLaClave:
    def test_sin_clave_no_se_abre_la_exportacion(self, monkeypatch):
        monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "")
        monkeypatch.setattr(settings, "JWT_SECRET", "")

        with pytest.raises(ClaveDeAnonimizacionAusente):
            _ayudante().ExportacionCsv.abrir("datos.csv")

    @pytest.mark.parametrize(
        ("export", "jwt"),
        [("clave-propia", ""), ("", "secreto-de-sesion"), ("clave-propia", "secreto-de-sesion")],
    )
    def test_basta_con_cualquiera_de_las_dos(self, monkeypatch, export, jwt):
        monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", export)
        monkeypatch.setattr(settings, "JWT_SECRET", jwt)

        assert _ayudante().ExportacionCsv.abrir("datos.csv").archivo == "datos.csv"


# ---------------------------------------------------------------------------
# La regla estructural: ningún router arma un CSV por su cuenta
# ---------------------------------------------------------------------------

# Lo único que escribe `text/csv` fuera del ayudante: la exportación de los datos propios del estudiante
# (`GET /users/me/export?format=csv`), que es un texto ya armado por `AccountService`, sin clave de
# seudónimos y con otra cabecera. No es una exportación del panel.
TEXT_CSV_PERMITIDO = {"users_router.py"}


def _usos_del_csv(codigo: str) -> list[tuple[int, str]]:
    """Dónde el código arma un CSV: `csv.writer(...)`, `exigir_clave(...)` o el tipo `text/csv`."""
    usos: list[tuple[int, str]] = []
    for n in ast.walk(ast.parse(codigo)):
        if isinstance(n, ast.Call):
            f = n.func
            if isinstance(f, ast.Attribute) and f.attr == "writer" and getattr(f.value, "id", None) == "csv":
                usos.append((n.lineno, "csv.writer"))
            if (isinstance(f, ast.Name) and f.id == "exigir_clave") or (
                isinstance(f, ast.Attribute) and f.attr == "exigir_clave"
            ):
                usos.append((n.lineno, "exigir_clave"))
        if isinstance(n, ast.Constant) and n.value == "text/csv":
            usos.append((n.lineno, "text/csv"))
    return usos


def test_ningun_router_arma_un_csv_por_su_cuenta():
    sobran: list[str] = []
    for archivo in sorted(ROUTERS.rglob("*.py")):
        if archivo == EL_AYUDANTE:
            continue
        for linea, que in _usos_del_csv(archivo.read_text(encoding="utf-8")):
            if que == "text/csv" and archivo.name in TEXT_CSV_PERMITIDO:
                continue
            sobran.append(f"{archivo.relative_to(APP.parent)}:{linea}: {que}")

    assert not sobran, (
        "las exportaciones CSV del panel se arman con `ExportacionCsv` (`app/routers/exportacion_csv.py`): "
        "la clave se exige al abrirla y la respuesta sale de `responder`:\n" + "\n".join(sobran)
    )


def test_el_ayudante_exige_la_clave_y_escribe_el_csv():
    usos = {que for _, que in _usos_del_csv(EL_AYUDANTE.read_text(encoding="utf-8"))}

    assert usos == {"csv.writer", "exigir_clave", "text/csv"}


def test_las_cuatro_exportaciones_del_panel_usan_el_ayudante():
    """Las rutas `…csv` del panel abren la exportación con el ayudante (la clave, antes de nada)."""
    esperadas = {
        "admin/audit_logs_router.py": "export_admin_logs_csv",
        "admin/metrics_router.py": "export_metrics_csv",
        "admin/reports_router.py": "export_reports_csv",
        "admin/safety_events_router.py": "export_safety_events_csv",
    }
    for archivo, funcion in esperadas.items():
        arbol = ast.parse((ROUTERS / archivo).read_text(encoding="utf-8"))
        (ruta,) = [n for n in ast.walk(arbol) if isinstance(n, ast.AsyncFunctionDef) and n.name == funcion]
        aperturas = [
            n
            for n in ast.walk(ruta)
            if isinstance(n, ast.Call)
            and isinstance(n.func, ast.Attribute)
            and n.func.attr == "abrir"
            and getattr(n.func.value, "id", None) == "ExportacionCsv"
        ]
        assert len(aperturas) == 1, f"{archivo}: `{funcion}` tiene que abrir la exportación con `ExportacionCsv.abrir`"


def test_el_detector_ve_lo_que_tiene_que_ver():
    assert _usos_del_csv("csv.writer(buf).writerow(row)\n") == [(1, "csv.writer")]
    assert _usos_del_csv("exigir_clave()\n") == [(1, "exigir_clave")]
    assert _usos_del_csv("anonimizacion.exigir_clave()\n") == [(1, "exigir_clave")]
    assert _usos_del_csv('Response(media_type="text/csv")\n') == [(1, "text/csv")]
    assert _usos_del_csv("otro.writer(buf)\nprint('csv')\n") == []
