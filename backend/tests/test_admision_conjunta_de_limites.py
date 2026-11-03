"""Admitir una llamada al modelo en varios límites a la vez pasa por el puerto, no por sus entrañas (hallazgo 4).

Qué protege. `admitir_llamada_al_modelo` (el día y el minuto de R-4) llamaba a
`Limite._espera` y a `Limite._anotar`, los dos pasos privados que el grupo 3 de
`capas-y-transacciones` había escondido a propósito para que nadie volviera al par
«comprobar, esperar, anotar». Funcionaba, pero se saltaba el puerto
(`AlmacenDeLimites`): un almacén que no fuera `Limite` (el que algún día salga del
proceso) no habría servido. Desde la revisión de código del 2026-11-03 el puerto
tiene `cabe` (sondear sin anotar) y la función `admitir_todos` compone varios
almacenes con solo eso: o caben en todos y se anota en todos, o no se anota en ninguno.

Los 429, `Retry-After`, el recordatorio del SOS y que los mensajes de riesgo pasen sin
contar los fijan `test_limites_de_intentos.py` y `test_el_aviso_del_sos_en_los_limites`,
que entran por las rutas y no cambian.
"""

from __future__ import annotations

import ast
import uuid
from datetime import timedelta
from pathlib import Path

from app.core import limites
from app.core.limites import Limite, admitir_llamada_al_modelo, admitir_todos

APP = Path(__file__).resolve().parents[1] / "app"


class Reloj:
    def __init__(self) -> None:
        self.ahora = 1000.0

    def __call__(self) -> float:
        return self.ahora


class AlmacenSoloDelPuerto:
    """Un almacén que solo sabe lo que dice el puerto: nada de `_espera`, `_anotar` ni `_eventos`."""

    def __init__(self, nombre: str, bitacora: list[tuple[str, str]], *, frena_con: int | None = None) -> None:
        self.nombre = nombre
        self.bitacora = bitacora
        self.frena_con = frena_con

    def cabe(self, clave: str) -> int | None:
        self.bitacora.append((self.nombre, "cabe"))
        return self.frena_con

    def admitir(self, clave: str) -> int | None:
        self.bitacora.append((self.nombre, "admitir"))
        return self.frena_con

    def olvidar(self, clave: str) -> None:
        self.bitacora.append((self.nombre, "olvidar"))


class TestLaLlamadaAlModeloSoloUsaElPuerto:
    def test_con_un_almacen_que_solo_conoce_el_puerto_admite_y_anota_en_los_dos(self, monkeypatch):
        bitacora: list[tuple[str, str]] = []
        monkeypatch.setattr(limites, "LLAMADAS_POR_DIA", AlmacenSoloDelPuerto("dia", bitacora))
        monkeypatch.setattr(limites, "LLAMADAS_POR_MINUTO", AlmacenSoloDelPuerto("minuto", bitacora))

        assert admitir_llamada_al_modelo(uuid.uuid4()) is None

        # Primero se mira el día y el minuto, y solo entonces se anota en los dos.
        assert bitacora == [("dia", "cabe"), ("minuto", "cabe"), ("dia", "admitir"), ("minuto", "admitir")]

    def test_si_frena_el_dia_no_se_toca_el_minuto(self, monkeypatch):
        bitacora: list[tuple[str, str]] = []
        monkeypatch.setattr(limites, "LLAMADAS_POR_DIA", AlmacenSoloDelPuerto("dia", bitacora, frena_con=7))
        monkeypatch.setattr(limites, "LLAMADAS_POR_MINUTO", AlmacenSoloDelPuerto("minuto", bitacora))

        assert admitir_llamada_al_modelo(uuid.uuid4()) == ("dia", 7)

        assert bitacora == [("dia", "cabe")], "el intento frenado por el día tocó otro cupo"

    def test_si_frena_el_minuto_no_se_anota_el_dia(self, monkeypatch):
        bitacora: list[tuple[str, str]] = []
        monkeypatch.setattr(limites, "LLAMADAS_POR_DIA", AlmacenSoloDelPuerto("dia", bitacora))
        monkeypatch.setattr(limites, "LLAMADAS_POR_MINUTO", AlmacenSoloDelPuerto("minuto", bitacora, frena_con=42))

        assert admitir_llamada_al_modelo(uuid.uuid4()) == ("minuto", 42)

        assert ("dia", "admitir") not in bitacora, "un intento frenado por el minuto gastó el cupo del día"

    def test_la_clave_es_el_id_de_la_persona(self, monkeypatch):
        claves: list[str] = []

        class Anota(AlmacenSoloDelPuerto):
            def cabe(self, clave):
                claves.append(clave)
                return None

        monkeypatch.setattr(limites, "LLAMADAS_POR_DIA", Anota("dia", []))
        monkeypatch.setattr(limites, "LLAMADAS_POR_MINUTO", Anota("minuto", []))
        usuario = uuid.uuid4()

        admitir_llamada_al_modelo(usuario)

        assert claves == [str(usuario)] * 2


class TestAdmitirTodos:
    def test_si_caben_en_todos_se_anota_en_todos(self):
        reloj = Reloj()
        uno, otro = Limite(2, timedelta(minutes=1), reloj=reloj), Limite(5, timedelta(days=1), reloj=reloj)

        assert admitir_todos([uno, otro], "a") is None

        assert len(uno._eventos["a"]) == 1 and len(otro._eventos["a"]) == 1

    def test_si_no_cabe_en_uno_no_se_anota_en_ninguno_y_dice_cual_frena(self):
        reloj = Reloj()
        uno, otro = Limite(5, timedelta(days=1), reloj=reloj), Limite(1, timedelta(seconds=30), reloj=reloj)
        assert admitir_todos([uno, otro], "a") is None

        assert admitir_todos([uno, otro], "a") == (1, 30)

        assert len(uno._eventos["a"]) == 1, "el límite que sí cabía anotó un intento que otro frenó"
        assert len(otro._eventos["a"]) == 1

    def test_si_frenan_dos_dice_el_primero_de_la_lista(self):
        reloj = Reloj()
        uno, otro = Limite(1, timedelta(seconds=10), reloj=reloj), Limite(1, timedelta(seconds=99), reloj=reloj)
        admitir_todos([uno, otro], "a")

        assert admitir_todos([uno, otro], "a") == (0, 10)

    def test_cada_clave_cuenta_por_su_lado(self):
        uno, otro = Limite(1, timedelta(minutes=1), reloj=Reloj()), Limite(1, timedelta(minutes=1), reloj=Reloj())
        admitir_todos([uno, otro], "a")

        assert admitir_todos([uno, otro], "b") is None


def test_cabe_dice_la_espera_sin_anotar():
    reloj = Reloj()
    limite = Limite(1, timedelta(seconds=30), reloj=reloj)

    assert limite.cabe("a") is None
    assert "a" not in limite._eventos, "sondear anotó un intento"
    limite.admitir("a")
    assert limite.cabe("a") == 30
    assert len(limite._eventos["a"]) == 1


def _llamadas_a_las_entranas_fuera_de_la_clase(ruta: Path) -> list[str]:
    """Las funciones sueltas del módulo que leen `_espera`, `_anotar`, `_reloj` o `_eventos` de otro objeto."""
    arbol = ast.parse(ruta.read_text(encoding="utf-8"))
    encontradas = []
    for nodo in arbol.body:
        if isinstance(nodo, (ast.FunctionDef, ast.AsyncFunctionDef)):
            for hijo in ast.walk(nodo):
                if isinstance(hijo, ast.Attribute) and hijo.attr in {"_espera", "_anotar", "_reloj", "_eventos"}:
                    encontradas.append(f"{nodo.name}: .{hijo.attr}")
    return encontradas


def test_ninguna_funcion_del_modulo_llama_a_las_entranas_de_un_limite():
    """Solo `Limite` mira dentro de `Limite`: lo de fuera pasa por el puerto (hallazgo 4)."""
    sueltas = _llamadas_a_las_entranas_fuera_de_la_clase(APP / "core" / "limites.py")

    assert not sueltas, f"funciones de core/limites.py que se saltan el puerto: {sueltas}"


def test_nadie_fuera_del_nucleo_sondea_con_cabe_ni_toca_los_pasos_privados():
    """`cabe` existe para componer límites en `core/limites.py`; el resto admite con `admitir`.

    Comprobar con `cabe` y anotar después, con un `await` en medio, es justo el par que
    `admitir` evita (ARQ2-04b): dos peticiones podrían comprobar antes de que cualquiera anote.
    """
    ofensores = []
    for ruta in sorted(APP.rglob("*.py")):
        relativa = ruta.relative_to(APP).as_posix()
        if relativa == "core/limites.py":
            continue
        for nodo in ast.walk(ast.parse(ruta.read_text(encoding="utf-8"))):
            if isinstance(nodo, ast.Attribute) and nodo.attr in {"cabe", "_espera", "_anotar"}:
                ofensores.append(f"{relativa}:{nodo.lineno} .{nodo.attr}")
    assert not ofensores, f"fuera de core/limites.py se sondea o se anota a mano: {ofensores}"
