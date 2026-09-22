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
import hmac
import uuid

import pytest

from app.core.anonimizacion import (
    BITACORA,
    EVENTOS,
    INVESTIGACION,
    REPORTES,
    ClaveDeAnonimizacionAusente,
    exigir_clave,
    seudonimo,
)
from app.core.config import settings


@pytest.fixture(autouse=True)
def _con_clave(monkeypatch):
    """Una clave de despliegue cualquiera, distinta de la de producción."""
    monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "clave-de-pruebas-no-real")
    monkeypatch.setattr(settings, "JWT_SECRET", "otro-secreto-de-pruebas")


class TestLaClaveYSuRespaldo:
    """`EXPORT_PSEUDONYM_KEY` manda; `JWT_SECRET` es el respaldo."""

    def test_usa_la_clave_propia_cuando_la_hay(self, monkeypatch):
        valor = uuid.uuid4()
        con_propia = seudonimo(valor, ambito=INVESTIGACION)
        # Cambiar solo el respaldo no altera nada mientras haya clave propia.
        monkeypatch.setattr(settings, "JWT_SECRET", "un-secreto-completamente-distinto")
        assert seudonimo(valor, ambito=INVESTIGACION) == con_propia

    def test_cae_al_respaldo_si_no_hay_clave_propia(self, monkeypatch):
        # Es lo que ocurre hoy en todos los despliegues: nadie tiene aún la
        # variable nueva, y las exportaciones tienen que seguir funcionando.
        monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "")
        assert len(seudonimo(uuid.uuid4(), ambito=INVESTIGACION)) == 16

    def test_sin_ninguna_de_las_dos_falla(self, monkeypatch):
        monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "")
        monkeypatch.setattr(settings, "JWT_SECRET", "")
        with pytest.raises(ClaveDeAnonimizacionAusente):
            seudonimo(uuid.uuid4(), ambito=INVESTIGACION)


class TestSeAvisaAntesDeEmpezarAEnviar:
    """`exigir_clave` existe para no dejar un CSV truncado bajo un HTTP 200."""

    def test_con_clave_no_protesta(self):
        exigir_clave()  # no lanza

    def test_sin_clave_lanza_antes_de_abrir_el_flujo(self, monkeypatch):
        # Las cuatro exportaciones la llaman ANTES de construir su
        # `StreamingResponse`. Si la comprobación viviera solo dentro del
        # generador, el cliente recibiría un fichero a medias que parece
        # correcto, y la bitácora diría que la exportación salió bien.
        monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "")
        monkeypatch.setattr(settings, "JWT_SECRET", "")
        with pytest.raises(ClaveDeAnonimizacionAusente):
            exigir_clave()


class TestNoSePuedePrecalcular:
    def test_el_ataque_que_funcionaba_ya_no_acierta(self):
        # El ataque completo, tal cual: el admin tiene los UUID reales y
        # construye la tabla inversa con el algoritmo público.
        identificadores = [uuid.uuid4() for _ in range(30)]
        tabla_del_atacante = {hashlib.sha256(str(i).encode()).hexdigest()[:16]: i for i in identificadores}

        # Y estos son los seudónimos que hoy salen en el CSV.
        en_el_csv = [seudonimo(i, ambito=INVESTIGACION) for i in identificadores]

        acertados = [s for s in en_el_csv if s in tabla_del_atacante]
        assert acertados == [], (
            f"{len(acertados)} de {len(identificadores)} seudónimos siguen siendo "
            "precalculables: el CSV vuelve a reidentificar estudiantes"
        )

    def test_sin_la_clave_no_se_puede_reproducir(self, monkeypatch):
        valor = uuid.uuid4()
        con_una = seudonimo(valor, ambito=INVESTIGACION)
        # La misma entrada con OTRA clave da otra cosa: la clave es lo que
        # separa los dos espacios de seudónimos. Se cambia la que MANDA
        # (`EXPORT_PSEUDONYM_KEY`); tocar el respaldo no haría nada mientras
        # la propia esté puesta, y eso lo fija `TestLaClaveYSuRespaldo`.
        monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "otra-clave-distinta")
        assert seudonimo(valor, ambito=INVESTIGACION) != con_una


class TestSigueSirviendoParaLoQueSeCreo:
    def test_el_mismo_identificador_da_siempre_lo_mismo(self):
        # Sin esto no se podrían cruzar el CSV de métricas y el de eventos,
        # que es el propósito legítimo: analizar el estudio sin nombres.
        valor = uuid.uuid4()
        assert seudonimo(valor, ambito=INVESTIGACION) == seudonimo(valor, ambito=INVESTIGACION)

    def test_identificadores_distintos_dan_seudonimos_distintos(self):
        assert seudonimo(uuid.uuid4(), ambito=INVESTIGACION) != seudonimo(uuid.uuid4(), ambito=INVESTIGACION)

    def test_mantiene_los_16_caracteres_del_formato_anterior(self):
        # El formato del CSV no cambia: solo deja de poder adivinarse.
        s = seudonimo(uuid.uuid4(), ambito=INVESTIGACION)
        assert len(s) == 16
        assert all(c in "0123456789abcdef" for c in s)

    def test_acepta_texto_ademas_de_uuid(self):
        # `metrics_service` lo usa también sobre palabras clave.
        assert len(seudonimo("ansiedad", ambito=INVESTIGACION)) == 16


class TestCasosLimite:
    def test_none_es_cadena_vacia_y_no_un_grupo(self):
        # Antes, `_hash16(None)` devolvía el hash del texto «None»: el mismo
        # valor para TODAS las filas sin identificador. Eso no es un
        # seudónimo, es agruparlas todas bajo una identidad falsa.
        assert seudonimo(None, ambito=INVESTIGACION) == ""

    def test_sin_clave_falla_ruidosamente_en_vez_de_degradar(self, monkeypatch):
        # Degradar en silencio a un hash sin clave devolvería el defecto
        # entero sin que nadie se entere. Hay que vaciar LAS DOS: con el
        # respaldo puesto sigue habiendo clave, que es justo lo que quiere
        # `TestLaClaveYSuRespaldo`.
        monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "")
        monkeypatch.setattr(settings, "JWT_SECRET", "")
        with pytest.raises(ClaveDeAnonimizacionAusente):
            seudonimo(uuid.uuid4(), ambito=INVESTIGACION)

    def test_sin_clave_y_sin_valor_no_falla(self, monkeypatch):
        # `None` se resuelve antes de mirar la clave: una fila sin
        # identificador no debe tumbar una exportación entera.
        monkeypatch.setattr(settings, "EXPORT_PSEUDONYM_KEY", "")
        monkeypatch.setattr(settings, "JWT_SECRET", "")
        assert seudonimo(None, ambito=INVESTIGACION) == ""


class TestEspaciosSeparados:
    """Cada exportación que el administrador ve en claro, en su propio espacio.

    R-1 (2026-09-22): el CSV de la bitácora lleva el `id` de cada fila junto
    al seudónimo del actor, y el listado devuelve esa fila con el UUID real;
    el de reportes, lo mismo con `reporter_id`; y las métricas de
    investigación se casan con lo que el administrador importa o ve en el
    listado de usuarios. Todas son tablas seudónimo ↔ identidad que el
    administrador puede construir, así que los eventos de seguridad firman en
    un espacio que no comparte con ninguna.
    """

    def test_el_mismo_identificador_no_cruza_entre_espacios(self):
        valor = uuid.uuid4()
        vistos = {seudonimo(valor, ambito=a) for a in (INVESTIGACION, BITACORA, REPORTES, EVENTOS)}
        assert len(vistos) == 4

    def test_ninguna_tabla_que_pueda_construir_invierte_los_eventos(self):
        estudiantes = [uuid.uuid4() for _ in range(30)]
        # Todo lo que el administrador puede reconstruir: bitácora y reportes
        # cruzando con sus listados, investigación con lo que él importa.
        tabla = {seudonimo(e, ambito=a): e for e in estudiantes for a in (BITACORA, REPORTES, INVESTIGACION)}

        en_eventos = [seudonimo(e, ambito=EVENTOS) for e in estudiantes]

        assert not [s for s in en_eventos if s in tabla]

    def test_investigacion_conserva_el_formato_de_antes(self):
        # Lo que ya se exportó para la tesis tiene que seguir cruzando con lo
        # que se exporte después: `INVESTIGACION` es HMAC(clave, valor), sin
        # prefijo, igual que antes de que hubiera espacios.
        valor = uuid.uuid4()
        esperado = hmac.new(b"clave-de-pruebas-no-real", str(valor).encode(), hashlib.sha256).hexdigest()[:16]
        assert seudonimo(valor, ambito=INVESTIGACION) == esperado

    def test_el_espacio_es_obligatorio(self):
        # El defecto era que una exportación nueva caía por defecto en el
        # espacio de investigación. Sin `ambito`, no se puede llamar.
        with pytest.raises(TypeError):
            seudonimo(uuid.uuid4())  # type: ignore[call-arg]
