"""Arrancar con más de un proceso deja un aviso (ARQ2-04a).

Qué protege. Los límites de R-4 (`app/core/limites.py`) y el desbloqueo al
recuperar la contraseña viven en la memoria del proceso. Producción corre uno
solo: el `Dockerfile` arranca uvicorn sin `--workers`, y el PO confirmó el
2026-09-26 que Railway no define `WEB_CONCURRENCY` ni tiene réplicas. Pero
uvicorn toma `WEB_CONCURRENCY` como número de workers cuando nadie le pasa
`--workers`, así que bastaría una variable en el panel de Railway para que cada
proceso contara por su lado —el límite real se multiplicaría— y para que
recuperar la contraseña solo desbloqueara en el proceso que atendió esa
petición. Nada fallaría. Por eso el arranque avisa, y no se niega a arrancar:
un cambio de variable no puede tumbar el servicio durante el estudio.
"""

from __future__ import annotations

import logging

import pytest

from app import main
from app.core.config import settings


@pytest.fixture(autouse=True)
def _secreto(monkeypatch):
    # El `lifespan` se niega a arrancar sin `JWT_SECRET`, y el de quien corre
    # la prueba no tiene por qué existir.
    monkeypatch.setattr(settings, "JWT_SECRET", "secreto-de-prueba-con-mas-de-32-bytes")


async def arrancar() -> None:
    async with main.lifespan(main.app):
        pass


def avisos(caplog: pytest.LogCaptureFixture) -> list[logging.LogRecord]:
    return [r for r in caplog.records if r.levelno == logging.WARNING and "WEB_CONCURRENCY" in r.getMessage()]


async def test_avisa_si_web_concurrency_pide_mas_de_un_worker(monkeypatch, caplog):
    monkeypatch.setenv("WEB_CONCURRENCY", "2")

    with caplog.at_level(logging.WARNING):
        await arrancar()  # arranca: el aviso no lo impide

    encontrados = avisos(caplog)
    assert len(encontrados) == 1, "no se avisó de que WEB_CONCURRENCY pide más de un proceso"
    texto = encontrados[0].getMessage()
    # El aviso tiene que decir qué se rompe, o parecerá ruido en los registros.
    assert "límites de intentos" in texto
    assert "desbloqueo" in texto


@pytest.mark.parametrize(
    "valor", [None, "1", "no-es-un-numero"], ids=["sin-la-variable", "un-worker", "no-es-un-numero"]
)
async def test_no_avisa_con_un_solo_proceso(valor, monkeypatch, caplog):
    # Un valor que no es un número no arranca más procesos: uvicorn se niega a
    # arrancar con él, salvo que le pasen `--workers`, y entonces lo ignora.
    if valor is None:
        monkeypatch.delenv("WEB_CONCURRENCY", raising=False)
    else:
        monkeypatch.setenv("WEB_CONCURRENCY", valor)

    with caplog.at_level(logging.WARNING):
        await arrancar()

    assert avisos(caplog) == [], "avisó de varios procesos con uno solo"
