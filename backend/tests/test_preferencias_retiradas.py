"""Las preferencias retiradas no se guardan, y las filas que las tenían las pierden.

Decisiones 25 y 49 del PO (2026-10-17, cambio `pulido-del-estudiante`): se
retiraron alto contraste (`contrast`), tamaño de letra (`font_size`) y el
interruptor de resaltar palabras (`subtitles`). Los dos primeros nunca tuvieron
efecto; el resaltado queda siempre encendido en el chat. La interfaz ya no los
ofrece, pero:

- la app es una PWA y un cliente con el código anterior en caché los volvería a
  escribir (Ajustes copiaba toda `accessibility` al guardar la voz), así que
  `PUT /preferences` los quita al validar;
- las filas de las cuentas que ya existen los llevan, y «Mis datos» se los
  enseñaría al estudiante. La migración de solo datos 016 los quita.

Con PostgreSQL de verdad, `tests/postgres/test_preferencias_retiradas_en_postgres.py`.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

from app.schemas.preferences import CLAVES_RETIRADAS, UpdatePreferencesRequest

RUTA_017 = Path(__file__).resolve().parents[1] / "alembic" / "versions" / "017_preferencias_retiradas.py"


def _migracion_017():
    spec = importlib.util.spec_from_file_location("mabel_migracion_017", RUTA_017)
    modulo = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = modulo
    spec.loader.exec_module(modulo)
    return modulo


class TestElServidorNoLasGuarda:
    def test_quita_las_tres_aunque_un_cliente_viejo_las_mande(self):
        pedido = UpdatePreferencesRequest(
            accessibility={
                "voice_enabled": True,
                "subtitles": True,
                "font_size": "large",
                "contrast": "high",
            }
        )
        assert pedido.accessibility == {"voice_enabled": True}

    def test_las_demas_claves_pasan_intactas(self):
        pedido = UpdatePreferencesRequest(
            accessibility={"voice_enabled": False, "tts_enabled": True, "otra_clave": [1, 2]}
        )
        assert pedido.accessibility == {"voice_enabled": False, "tts_enabled": True, "otra_clave": [1, 2]}

    def test_sin_accessibility_no_se_inventa_una(self):
        assert UpdatePreferencesRequest(save_history=True).accessibility is None

    def test_las_retiradas_son_estas_tres(self):
        assert set(CLAVES_RETIRADAS) == {"contrast", "font_size", "subtitles"}


class TestLaMigracion017:
    def test_va_detras_de_la_016(self):
        m = _migracion_017()
        assert m.revision == "017_preferencias_retiradas"
        assert m.down_revision == "016_retiro_del_estudio"

    def test_ningun_identificador_de_migracion_pasa_de_32_caracteres(self):
        # `alembic_version.version_num` es VARCHAR(32). Esta migración se llamó
        # primero «016_quitar_preferencias_retiradas» (33): el ensayo con
        # Alembic en una base desechable falló al escribir la versión, y en
        # producción habría tumbado el arranque del contenedor.
        largos = {}
        for archivo in RUTA_017.parent.glob("*.py"):
            for linea in archivo.read_text(encoding="utf-8").splitlines():
                if linea.startswith("revision"):
                    ident = linea.split("=", 1)[1].strip().strip("'\"")
                    if len(ident) > 32:
                        largos[archivo.name] = ident
                    break
        assert largos == {}, f"identificadores de más de 32 caracteres: {largos}"

    def test_quita_exactamente_las_claves_que_el_esquema_rechaza(self):
        m = _migracion_017()
        assert tuple(m.CLAVES_RETIRADAS) == tuple(CLAVES_RETIRADAS)
        for clave in CLAVES_RETIRADAS:
            assert f"- '{clave}'" in m.SUBIDA, f"la subida no quita «{clave}»"
            assert f"accessibility -> '{clave}' IS NOT NULL" in m.SUBIDA, f"no busca las filas con «{clave}»"

    def test_no_toca_lo_que_no_es_un_objeto(self):
        # `accessibility` nulo, o un JSON que no es un objeto: `-` fallaría
        # sobre un escalar, y no hay nada que quitar.
        assert "jsonb_typeof(accessibility) = 'object'" in _migracion_017().SUBIDA

    def test_la_subida_ejecuta_su_sentencia(self, monkeypatch):
        m = _migracion_017()
        ejecutado: list[str] = []
        monkeypatch.setattr(m.op, "execute", lambda sql: ejecutado.append(str(sql)))
        m.upgrade()
        assert ejecutado == [m.SUBIDA]

    def test_la_bajada_no_repone_nada(self, monkeypatch):
        # Los valores retirados no tenían efecto; reponerlos con uno inventado
        # sería peor que no tenerlos.
        m = _migracion_017()
        ejecutado: list[str] = []
        monkeypatch.setattr(m.op, "execute", lambda sql: ejecutado.append(str(sql)))
        m.downgrade()
        assert ejecutado == []
