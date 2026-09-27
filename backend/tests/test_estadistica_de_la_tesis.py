"""Los números de la comparación pre/post de la tesis, contra valores de referencia.

Qué protege (cambio `limpieza-previa`, hallazgo T-3). La pestaña «Estudio»
de Métricas calcula lo que sostiene un criterio de éxito de la tesis (tamaño
del efecto ≥ 0,3): la d de Cohen para muestras pareadas, el valor p, y la
elección entre t de Student pareada y Wilcoxon según Shapiro-Wilk (D-05).
Hasta este cambio ninguna prueba la tocaba: con la desviación en `ddof=0` o
con el día contado en UTC, la suite seguía en verde.

Los valores de referencia no salen del código que se prueba:

- **Rama Wilcoxon**: el conjunto `sleep` de Student (1908), el de R
  `datasets::sleep`, con el grupo 1 como pre y el 2 como post. Diferencia
  media 1,58, DE 1,23, d_z 1,2846 (con `ddof=0` sería 1,3540), Shapiro
  p = 0,0333 y Wilcoxon p = 0,00390625 = 2/2⁹. Con ceros o empates y n ≤ 13,
  scipy ≥ 1.15 resuelve `method='auto'` con una prueba de permutación exacta.
  Referencia cruzada publicada: t pareada t = 4,062 con 9 grados de libertad,
  p = 0,00283.
- **Rama t**: el p se compara con 2·(1 − F_t(|t|; n − 1)), calculado aparte
  con `t.sf` a partir de t = media/(DE/√n), y no con `ttest_rel`, que es lo
  que llama el código.
- **IC 95 %**: t(0,975; 4) = 2,7764 es el valor de tabla.

Versiones con las que se calcularon (las que fija `requirements.lock`), con
los mismos resultados: scipy 1.17.1 y numpy 2.4.6 en Python 3.11, y scipy
1.18.1 y numpy 2.5.3 en Python 3.14. La rama elegida y d_z no dependen de la
versión. El p de Wilcoxon sí podría cambiar si scipy cambia su método por
defecto: si esta prueba cae ahí tras actualizar scipy, el número de la tesis
cambió con la dependencia, y hay que decidir con cuál se informa.
"""

from __future__ import annotations

import math
from datetime import UTC, date, datetime
from types import SimpleNamespace

import pytest
import scipy.stats

from app.services.admin import metrics_service
from app.services.admin.metrics_service import _ci95, _compute_paired_block

# Student (1908), «The probable error of a mean»: horas de sueño ganadas con
# dos soporíferos por los mismos diez pacientes.
SLEEP_GRUPO_1 = [0.7, -1.6, -0.2, -1.2, -0.1, 3.4, 3.7, 0.8, 0.0, 2.0]
SLEEP_GRUPO_2 = [1.9, 0.8, 1.1, 0.1, -0.1, 4.4, 5.5, 1.6, 4.6, 3.4]

# Doce pares de bienestar (1-5) cuyas diferencias pasan Shapiro con margen
# (p = 0,997): un efecto moderado, d_z = 0,687, con t = 2,381 y p = 0,036.
NORMALES_PRE = [2.8, 3.1, 2.5, 3.4, 2.9, 3.0, 2.6, 3.3, 2.7, 3.2, 2.4, 3.5]
NORMALES_DIF = [0.4, -0.3, 1.1, 0.2, 0.9, -0.5, 0.6, 0.1, 0.8, -0.1, 0.5, 0.3]

T_0975_CON_4_GRADOS = 2.7764451051977934


def _pares(pre: list[float], post: list[float]) -> list[tuple[float, float]]:
    return list(zip(pre, post, strict=True))


def test_conjunto_sleep_elige_wilcoxon_y_calcula_d_z():
    bloque = _compute_paired_block(_pares(SLEEP_GRUPO_1, SLEEP_GRUPO_2), n_excluded=2)

    assert bloque["test_used"] == "wilcoxon"
    assert bloque["shapiro_p"] == pytest.approx(0.0333, abs=1e-4)
    assert bloque["n_paired"] == 10
    assert bloque["n_excluded"] == 2
    assert bloque["mean_pre"] == pytest.approx(0.75)
    assert bloque["mean_post"] == pytest.approx(2.33)
    assert bloque["diff"] == pytest.approx(1.58)
    assert bloque["cohens_d"] == pytest.approx(1.2846, abs=1e-4), (
        "d_z es la media de post − pre sobre su DE muestral: con ddof=0 sería 1,3540, y con pre − post, negativa"
    )
    assert bloque["p_value"] == pytest.approx(0.00390625, abs=1e-9), (
        "El p de Wilcoxon del conjunto sleep ya no es 2/2⁹: ¿cambió scipy su método por defecto?"
    )
    assert bloque["test_skipped_reason"] is None


def test_diferencias_normales_usan_t_pareada():
    post = [round(a + b, 2) for a, b in zip(NORMALES_PRE, NORMALES_DIF, strict=True)]
    bloque = _compute_paired_block(_pares(NORMALES_PRE, post), n_excluded=0)

    # Calculado aparte, sin `ttest_rel`.
    diferencias = [b - a for a, b in zip(NORMALES_PRE, post, strict=True)]
    n = len(diferencias)
    media = sum(diferencias) / n
    de = math.sqrt(sum((x - media) ** 2 for x in diferencias) / (n - 1))
    t = media / (de / math.sqrt(n))
    p_esperado = 2 * scipy.stats.t.sf(abs(t), n - 1)

    assert bloque["shapiro_p"] >= 0.05
    assert bloque["test_used"] == "paired_t"
    assert bloque["p_value"] == pytest.approx(p_esperado, abs=1e-9)
    assert bloque["p_value"] == pytest.approx(0.0364, abs=1e-4)
    assert bloque["cohens_d"] == pytest.approx(media / de, abs=1e-9)


class _ScipyConShapiroFijo:
    """`scipy.stats` de verdad, salvo Shapiro-Wilk, que devuelve el p que se le pide."""

    def __init__(self, p: float) -> None:
        self._p = p

    def shapiro(self, _diferencias):
        return SimpleNamespace(statistic=0.9, pvalue=self._p)

    def __getattr__(self, nombre):
        return getattr(scipy.stats, nombre)


@pytest.mark.parametrize(
    ("shapiro_p", "prueba"), [(0.05, "paired_t"), (0.0499, "wilcoxon")], ids=["p=0.05", "p=0.0499"]
)
def test_el_umbral_de_shapiro_es_0_05(monkeypatch, shapiro_p, prueba):
    """D-05: Wilcoxon cuando Shapiro-Wilk da p < 0,05, y t pareada en otro caso.

    Con las muestras de las otras pruebas (p = 0,033 y 0,997) pasaría cualquier
    umbral entre esos dos valores, también 0,1 o 0,5 (P4 de la validación). Aquí
    Shapiro devuelve justo el borde.
    """
    monkeypatch.setattr(metrics_service, "scipy_stats", _ScipyConShapiroFijo(shapiro_p))
    post = [round(a + b, 2) for a, b in zip(NORMALES_PRE, NORMALES_DIF, strict=True)]

    bloque = _compute_paired_block(_pares(NORMALES_PRE, post), n_excluded=0)

    assert bloque["shapiro_p"] == shapiro_p
    assert bloque["test_used"] == prueba, "el umbral de Shapiro-Wilk ya no es p < 0,05"


# Shapiro sobre diferencias constantes avisa: scipy 1.17 con un UserWarning
# (y p = 1), scipy 1.18 con un RuntimeWarning (y p = NaN, que la API sirve
# como `null`). En los dos casos el bloque se detiene en `zero_variance`.
@pytest.mark.filterwarnings("ignore:.*range zero.*:UserWarning")
@pytest.mark.filterwarnings("ignore:invalid value encountered:RuntimeWarning")
def test_sin_prueba_con_menos_de_diez_pares_o_sin_varianza():
    nueve = _compute_paired_block(_pares(SLEEP_GRUPO_1[:9], SLEEP_GRUPO_2[:9]), n_excluded=0)
    assert nueve["test_skipped_reason"] == "n_paired < 10"
    assert nueve["test_used"] is None
    assert nueve["p_value"] is None
    assert nueve["cohens_d"] is None
    # Las medias sí se informan: son descriptivas, no una prueba.
    assert nueve["diff"] is not None

    # Enteros: 1.0 exacto en cada diferencia, sin restos de coma flotante.
    pre = [2.0, 3.0, 3.0, 4.0, 2.0, 5.0, 3.0, 4.0, 2.0, 3.0, 4.0, 3.0]
    iguales = _compute_paired_block(_pares(pre, [x + 1 for x in pre]), n_excluded=0)
    assert iguales["test_skipped_reason"] == "zero_variance"
    assert iguales["test_used"] is None
    assert iguales["p_value"] is None
    assert iguales["cohens_d"] is None


def test_el_ic95_usa_t_de_student():
    valores = [2.0, 4.0, 4.0, 5.0, 5.0]  # media 4, DE √1,5
    semiamplitud = T_0975_CON_4_GRADOS * math.sqrt(1.5) / math.sqrt(5)

    bajo, alto = _ci95(valores)

    assert bajo == pytest.approx(4 - semiamplitud, abs=1e-9)
    assert alto == pytest.approx(4 + semiamplitud, abs=1e-9)
    # Con z = 1,96 la semiamplitud sería 1,0735 y no 1,5207: demasiado estrecha para n = 5.
    assert alto - bajo == pytest.approx(3.0414, abs=1e-4)
    assert _ci95([4.0]) == (None, None)
    assert _ci95([]) == (None, None)


INSTANTE = datetime(2026, 10, 2, 3, 0, tzinfo=UTC)  # en Bogotá, 2026-10-01 a las 22:00


class _RelojEnUTC(datetime):
    """El reloj de un servidor en UTC (Railway), parado en `INSTANTE`."""

    @classmethod
    def now(cls, tz=None):
        return INSTANTE.astimezone(tz) if tz is not None else INSTANTE.replace(tzinfo=None)


class _FechaDelServidor(date):
    @classmethod
    def today(cls):
        return INSTANTE.date()


def test_hoy_es_el_dia_de_bogota_a_las_tres_utc(monkeypatch):
    monkeypatch.setattr(metrics_service, "datetime", _RelojEnUTC)
    monkeypatch.setattr(metrics_service, "date", _FechaDelServidor)

    assert metrics_service._bogota_today() == date(2026, 10, 1)
    # Y los últimos 30 días, sin fechas pedidas, terminan ese día.
    assert metrics_service._date_range(None, None) == (date(2026, 9, 1), date(2026, 10, 1))


def test_no_quedan_estadisticas_muertas():
    # Calculaban el valor p con una aproximación normal que no vale para
    # muestras pequeñas, y nadie las llamaba.
    assert not hasattr(metrics_service, "_paired_stats"), "volvió `_paired_stats`"
    assert not hasattr(metrics_service, "_normal_two_tail_p"), "volvió `_normal_two_tail_p`"
