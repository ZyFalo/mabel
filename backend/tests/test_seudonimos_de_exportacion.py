"""Los seudónimos de los CSV no se pueden adivinar.

Qué protege. Hasta el 2026-09-21 esto era `sha256(uuid)[:16]` sin clave, y
como el administrador obtiene los UUID reales por `GET /admin/users` —misma
guarda `require_admin` que las tres exportaciones—, le bastaba con hashear
hacia delante los treinta identificadores que ya tenía para reconstruir la
tabla inversa. Medido contra desarrollo: seis de seis eventos reidentificados.

Eso anulaba D-29: el administrador acababa sabiendo quién tuvo una crisis y
cuándo, sin tocar ninguna ruta del rol clínico y sin dejar rastro en la
bitácora.

La prueba central es `no_se_puede_precalcular`: reproduce el ataque completo
con el algoritmo público y comprueba que ya no acierta.
"""

from __future__ import annotations

import hashlib
import uuid

import pytest

from app.core.anonimizacion import (
    ClaveDeAnonimizacionAusente,
    seudonimo,
)
from app.core.config import settings


@pytest.fixture(autouse=True)
def _con_clave(monkeypatch):
    """Una clave de despliegue cualquiera, distinta de la de producción."""
    monkeypatch.setattr(settings, "JWT_SECRET", "clave-de-pruebas-no-real")


class TestNoSePuedePrecalcular:
    def test_el_ataque_que_funcionaba_ya_no_acierta(self):
        # El ataque completo, tal cual: el admin tiene los UUID reales y
        # construye la tabla inversa con el algoritmo público.
        identificadores = [uuid.uuid4() for _ in range(30)]
        tabla_del_atacante = {hashlib.sha256(str(i).encode()).hexdigest()[:16]: i for i in identificadores}

        # Y estos son los seudónimos que hoy salen en el CSV.
        en_el_csv = [seudonimo(i) for i in identificadores]

        acertados = [s for s in en_el_csv if s in tabla_del_atacante]
        assert acertados == [], (
            f"{len(acertados)} de {len(identificadores)} seudónimos siguen siendo "
            "precalculables: el CSV vuelve a reidentificar estudiantes"
        )

    def test_sin_la_clave_no_se_puede_reproducir(self):
        valor = uuid.uuid4()
        con_una = seudonimo(valor)
        # La misma entrada con OTRA clave da otra cosa: la clave es lo que
        # separa los dos espacios de seudónimos.
        settings.JWT_SECRET = "otra-clave-distinta"
        assert seudonimo(valor) != con_una


class TestSigueSirviendoParaLoQueSeCreo:
    def test_el_mismo_identificador_da_siempre_lo_mismo(self):
        # Sin esto no se podrían cruzar el CSV de métricas y el de eventos,
        # que es el propósito legítimo: analizar el estudio sin nombres.
        valor = uuid.uuid4()
        assert seudonimo(valor) == seudonimo(valor)

    def test_identificadores_distintos_dan_seudonimos_distintos(self):
        assert seudonimo(uuid.uuid4()) != seudonimo(uuid.uuid4())

    def test_mantiene_los_16_caracteres_del_formato_anterior(self):
        # El formato del CSV no cambia: solo deja de poder adivinarse.
        s = seudonimo(uuid.uuid4())
        assert len(s) == 16
        assert all(c in "0123456789abcdef" for c in s)

    def test_acepta_texto_ademas_de_uuid(self):
        # `metrics_service` lo usa también sobre palabras clave.
        assert len(seudonimo("ansiedad")) == 16


class TestCasosLimite:
    def test_none_es_cadena_vacia_y_no_un_grupo(self):
        # Antes, `_hash16(None)` devolvía el hash del texto «None»: el mismo
        # valor para TODAS las filas sin identificador. Eso no es un
        # seudónimo, es agruparlas todas bajo una identidad falsa.
        assert seudonimo(None) == ""

    def test_sin_clave_falla_ruidosamente_en_vez_de_degradar(self, monkeypatch):
        # Degradar en silencio a un hash sin clave devolvería el defecto
        # entero sin que nadie se entere.
        monkeypatch.setattr(settings, "JWT_SECRET", "")
        with pytest.raises(ClaveDeAnonimizacionAusente):
            seudonimo(uuid.uuid4())

    def test_sin_clave_y_sin_valor_no_falla(self, monkeypatch):
        # `None` se resuelve antes de mirar la clave: una fila sin
        # identificador no debe tumbar una exportación entera.
        monkeypatch.setattr(settings, "JWT_SECRET", "")
        assert seudonimo(None) == ""
