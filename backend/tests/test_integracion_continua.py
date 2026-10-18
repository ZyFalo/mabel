"""El CI sigue verificando lo que dice verificar: pruebas estructurales de `ci.yml`.

Qué protege. Un job del CI que alguien debilita sin querer sigue en verde:
`continue-on-error` en el verificador de la documentación, una variable que se
cae del job de PostgreSQL, un paso de migración que se reordena. Ninguna de las
dos cosas rompe nada hoy; las dos quitan la red mañana. Es la misma historia de
R2-2 (el CI de backend no protegió ningún merge del 2026-09-15 al 2026-09-25 y
nadie lo vio) y la resuelve el mismo recurso que `test_dependencias_fijadas.py`:
leer `ci.yml` y fallar con un mensaje que diga qué falta.

Qué no mira. Que los jobs pasen: eso lo dice GitHub Actions. Aquí se comprueba
que la definición exige lo que tiene que exigir.

Cambio `ci-completo` (`openspec/changes/ci-completo/`), decisión 14 del diseño.
"""

from __future__ import annotations

from pathlib import Path

import pytest
import yaml

RAIZ = Path(__file__).resolve().parents[2]
CI = RAIZ / ".github" / "workflows" / "ci.yml"

pytestmark = pytest.mark.skipif(not CI.exists(), reason="sin .github: no es un checkout del repositorio")


def _flujo() -> dict:
    return yaml.safe_load(CI.read_text(encoding="utf-8"))


def _job(nombre: str) -> dict:
    jobs = _flujo()["jobs"]
    assert nombre in jobs, f"ci.yml ya no tiene el job «{nombre}» (tiene {sorted(jobs)})"
    return jobs[nombre]


def _ordenes(job: dict) -> list[str]:
    """Las órdenes `run` del job, una por paso, en orden."""
    return [paso["run"] for paso in job["steps"] if "run" in paso]


def _bloquea(valor: object) -> bool:
    """`continue-on-error` puede ser un booleano o una expresión de texto."""
    return valor in (None, False, "false")


def test_el_job_de_documentacion_bloquea():
    """Una referencia muerta en la documentación tiene que poner el CI en rojo.

    Hasta el 2026-10-17 el job llevaba `continue-on-error: true` porque el
    verificador daba 48 avisos, 45 falsos. Ya no los da, y el aviso que no
    detiene nada es el que nadie lee.
    """
    job = _job("documentacion")

    assert _bloquea(job.get("continue-on-error")), "el job «documentacion» vuelve a llevar continue-on-error"
    for paso in job["steps"]:
        nombre = paso.get("name", paso.get("uses", paso.get("run")))
        assert _bloquea(paso.get("continue-on-error")), f"el paso «{nombre}» de «documentacion» lleva continue-on-error"

    ordenes = _ordenes(job)
    verifica = [o for o in ordenes if "scripts/verify_docs.py" in o]
    assert len(verifica) == 1, f"«documentacion» tendría que correr verify_docs.py una vez; corre {len(verifica)}"
    assert "--report-only" not in verifica[0], (
        "«documentacion» corre el verificador con --report-only: nunca saldría con 1"
    )

    # Sin PyYAML el verificador sale con 2: el job tiene que instalarlo del bloqueo.
    instala = [o for o in ordenes if "pip install" in o]
    assert instala, "«documentacion» no instala nada: el verificador saldría con 2 por falta de PyYAML"
    assert all("--require-hashes" in o and "requirements-dev.lock" in o for o in instala), (
        f"«documentacion» instala fuera del bloqueo con hashes: {instala}"
    )
    assert ordenes.index(instala[0]) < ordenes.index(verifica[0]), "«documentacion» verifica antes de instalar"

    # El verificador comprueba cada commit citado con `git cat-file`, y el
    # checkout por defecto es superficial (un solo commit): con él, todo commit
    # citado que no fuera el último sería una violación inventada.
    checkout = next((p for p in job["steps"] if str(p.get("uses", "")).startswith("actions/checkout")), None)
    assert checkout is not None, "«documentacion» no hace checkout del repositorio"
    assert (checkout.get("with") or {}).get("fetch-depth") == 0, (
        "«documentacion» hace un checkout superficial: sin la historia, los commits citados en docs/ no existen"
    )
